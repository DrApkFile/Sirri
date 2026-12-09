// C4 evidence: the prices behind a live buy. Reads, from the server's store (Neon), the quote the
// dealer attached to a club's buy and the terms members saw (each CoinGecko price with its path
// and time), checks both prices are CoinGecko's, and recomputes the quote's units from them with
// the same engine (`priceQuote`). Writes evidence/c4-quote-<club>-<index>.json. Read-only.
//   npm run record:quote -- --multisig <club> --index <n> [--settlement <sig>] [--expect-units <n>]
import { existsSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { SOL_MINT } from "@heliuslabs/spr";
import { parseUsdPrice } from "../src/core/money";
import { priceQuote } from "../src/core/quote";
import { isCoinGeckoSource } from "../src/core/priceSource";
import { mirrorByMint, PAY_ASSET } from "../src/lib/dealer/inventory";
import { serverMirrors } from "../src/lib/dealer/mirrorServer";
import { quoteStore } from "../src/lib/dealer/quoteToken";
import { settleStore } from "../src/lib/dealer/settleIssue";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const { values } = parseArgs({ options: { multisig: { type: "string" }, index: { type: "string" }, settlement: { type: "string" }, "expect-units": { type: "string" } } });
if (values.multisig === undefined || values.index === undefined || !/^\d+$/.test(values.index)) {
  console.error("Usage: npm run record:quote -- --multisig <club> --index <n> [--settlement <sig>] [--expect-units <n>]");
  process.exit(2);
}
const index = BigInt(values.index);
const problems: string[] = [];

const attached = await settleStore.attached(values.multisig, index);
if (attached === undefined) {
  console.error(`No price is attached to buy #${index} of ${values.multisig} in this server's store.`);
  process.exit(1);
}
const [terms, quote] = await Promise.all([settleStore.terms(attached.quoteId), quoteStore.get(attached.quoteId)]);
if (terms === undefined || quote === undefined) {
  console.error(`The attached quote ${attached.quoteId} has no ${terms === undefined ? "terms" : "signed quote"} stored.`);
  process.exit(1);
}

for (const [leg, p] of [["asset", terms.asset], ["pay", terms.pay]] as const) {
  if (!isCoinGeckoSource(p.source)) problems.push(`${leg} price came from ${p.source}, not CoinGecko`);
}
await serverMirrors(); // on-demand test mirrors (D13) from the store's registry
const mirror = mirrorByMint(quote.assetMint);
const assetUsd = parseUsdPrice(terms.asset.usd);
const payUsd = parseUsdPrice(terms.pay.usd);
let recomputed: { assetUnits: string; payUnits: string } | undefined;
if (mirror === undefined) problems.push(`unknown asset ${terms.asset.symbol}`);
else if (!assetUsd.ok || !payUsd.ok) problems.push("a stored price doesn't parse");
else {
  const nowSec = Math.max(terms.asset.pricedAtSec, terms.pay.pricedAtSec);
  const re = priceQuote({
    usdMicro: BigInt(terms.usdMicro),
    asset: { mint: mirror.devnetMint, decimals: mirror.decimals, price: { kind: "priced", ...terms.asset, usd: assetUsd.value } },
    pay: { mint: SOL_MINT, decimals: PAY_ASSET.decimals, price: { kind: "priced", ...terms.pay, usd: payUsd.value } },
    spreadBps: terms.spreadBps,
    nowSec,
    maxAgeSec: Number.MAX_SAFE_INTEGER,
    ttlSec: 0,
  });
  if (!re.ok) problems.push(`recompute refused: ${re.code} ${re.detail}`);
  else {
    recomputed = { assetUnits: re.value.assetUnits.toString(), payUnits: re.value.payUnits.toString() };
    if (re.value.assetUnits !== quote.assetUnits) problems.push(`signed quote gives ${quote.assetUnits} units; the CoinGecko prices give ${re.value.assetUnits}`);
    if (re.value.payUnits !== quote.payUnits) problems.push(`signed quote charges ${quote.payUnits}; the CoinGecko prices give ${re.value.payUnits}`);
  }
}
if (values["expect-units"] !== undefined && quote.assetUnits.toString() !== values["expect-units"]) {
  problems.push(`expected ${values["expect-units"]} units delivered; the quote gives ${quote.assetUnits}`);
}

const at = (sec: number) => new Date(sec * 1000).toISOString();
const record = {
  test: "c4-quote-source",
  class: "real (devnet app, server store)",
  verdict: problems.length === 0 ? "PASS" : "FAIL",
  recordedAt: new Date().toISOString(),
  club: values.multisig,
  transactionIndex: index.toString(),
  settlement: values.settlement ?? null,
  quoteId: attached.quoteId,
  attachedAt: at(attached.boundAtSec),
  usd: terms.usdMicro,
  spreadBps: terms.spreadBps,
  prices: {
    asset: { ...terms.asset, pricedAt: at(terms.asset.pricedAtSec) },
    pay: { ...terms.pay, pricedAt: at(terms.pay.pricedAtSec) },
  },
  signedQuote: { assetUnits: quote.assetUnits.toString(), payUnits: quote.payUnits.toString(), expiresAt: at(quote.expiresAtSec) },
  recomputedFromCoinGecko: recomputed ?? null,
  expectUnits: values["expect-units"] ?? null,
  problems,
};
const out = `evidence/c4-quote-${values.multisig.slice(0, 8)}-${index}.json`;
writeFileSync(out, `${JSON.stringify(record, null, 2)}\n`);
console.log(`${record.verdict}: written ${out}`);
for (const p of problems) console.log(`  - ${p}`);
process.exitCode = problems.length === 0 ? 0 : 1;
