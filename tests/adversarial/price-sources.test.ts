// C4: every price, rate or USD value the app uses comes from CoinGecko. Two halves:
// (1) the source: a static sweep of every app and script file, which fails if a price is made,
//     parsed or fetched anywhere but the CoinGecko paths below;
// (2) the engine: valuation, quotes and the shares ledger refuse a price stamped with any
//     other source, so a price that slipped past (1) still couldn't be used.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { valueClub, type PricePoint } from "@/core/nav";
import { priceQuote } from "@/core/quote";
import { checkLedger, contributionEntry, type LedgerEntry, type PaymentCheck } from "@/core/shares";
import { COINGECKO_PRICE_SOURCES, isCoinGeckoSource } from "@/core/priceSource";
import { parsePriceReply, idKey, mintKey } from "@/lib/coingecko/parse";

const ROOT = join(__dirname, "..", "..");

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

const FILES = [...sourceFiles(join(ROOT, "src")), ...sourceFiles(join(ROOT, "scripts"))].map((path) => ({
  file: relative(ROOT, path),
  text: readFileSync(path, "utf8"),
}));

/** Files that contain a match, as repo-relative paths. */
const filesMatching = (re: RegExp): string[] => FILES.filter((f) => re.test(f.text)).map((f) => f.file).sort();

describe("C4: prices come only from CoinGecko (source sweep)", () => {
  it("C4: sweeps the app and the scripts", () => {
    expect(FILES.length).toBeGreaterThan(100);
    expect(FILES.some((f) => f.file === "src/lib/coingecko/parse.ts")).toBe(true);
  });

  it("C4: only the CoinGecko reply parser makes a price (a PricePoint with a dollar value)", () => {
    // `kind: "priced"` next to a usd/pricedAtSec field is a PricePoint being built.
    expect(filesMatching(/kind:\s*"priced"\s*,\s*(usd|source|pricedAtSec)\b/)).toEqual(["src/lib/coingecko/parse.ts"]);
  });

  it("C4: only CoinGecko replies (and the dealer's CoinGecko price text) are parsed into dollar amounts", () => {
    expect(filesMatching(/\bparseUsdPrice\(/)).toEqual([
      "scripts/record-quote.ts", // C4 evidence: re-reads the dealer's stored CoinGecko terms
      "src/components/buy/QuoteReferee.tsx", // the dealer's quote terms: the CoinGecko price it used, as text
      "src/core/money.ts", // the definition
      "src/lib/coingecko/fx.ts", // CoinGecko /exchange_rates
      "src/lib/coingecko/parse.ts", // CoinGecko /simple/price and /simple/token_price/solana
    ]);
  });

  it("C4: price replies are parsed only from the two CoinGecko price paths", () => {
    const calls = FILES.flatMap((f) => [...f.text.matchAll(/parsePriceReply\([^;]*?"(\/[^"]+)"\)/g)].map((m) => m[1]));
    expect(calls.length).toBeGreaterThan(0);
    for (const path of calls) expect(COINGECKO_PRICE_SOURCES).toContain(`coingecko:${path}`);
    // The server client passes its path through; it is called only for these two.
    const client = FILES.find((f) => f.file === "src/lib/coingecko/client.ts")?.text ?? "";
    expect([...client.matchAll(/pricesFrom\("([^"]+)"/g)].map((m) => m[1]).sort()).toEqual(["/simple/price", "/simple/token_price/solana"]);
  });

  it("C4: the browser reads prices, rates and market data only through /api/cg (the CoinGecko proxy)", () => {
    // Every price-shaped parser is fed from a /api/cg read or the server's CoinGecko client.
    for (const parser of ["parsePriceReply", "parseFx", "parseMarkets", "parsePools", "parseTokenInfo", "parseHolders", "parseCategories", "trendingCategories", "parseOhlcvCloses", "parseMarketChart", "parseHoldersChart", "parsePicks", "parseWalletBalances", "parseWalletPnl"]) {
      for (const f of FILES.filter((x) => new RegExp(`\\b${parser}\\(`).test(x.text) && !x.file.startsWith("src/lib/coingecko/"))) {
        expect(/\/api\/cg|cgRequest\(|parsePriceReply\(raw|from "@\/lib\/coingecko\/client"/.test(f.text), `${f.file} uses ${parser} without a CoinGecko read`).toBe(true);
      }
    }
  });

  it("C4: the server's CoinGecko client calls only CoinGecko's own hosts", () => {
    const client = FILES.find((f) => f.file === "src/lib/coingecko/client.ts")?.text ?? "";
    expect([...client.matchAll(/https:\/\/[a-z.-]+/g)].map((m) => m[0]).sort()).toEqual(["https://api.coingecko.com", "https://pro-api.coingecko.com"]);
  });

  it("C4: no other price or market-data provider appears anywhere in the app, the scripts or the dependencies", () => {
    const OTHER = /jup\.ag|jupiter.*price|birdeye|pyth|switchboard|chainlink|binance|coinbase|kraken|coinmarketcap|cryptocompare|dexscreener|messari|coinpaprika|api\.raydium|api\.orca|open\.er-api|exchangerate|fixer\.io|currencyapi|frankfurter/i;
    expect(filesMatching(OTHER)).toEqual([]);
    const pkg = readFileSync(join(ROOT, "package.json"), "utf8");
    expect(OTHER.test(pkg), "package.json names another price provider").toBe(false);
  });

  it("C4: every external host the app names is CoinGecko, Solana/Helius infrastructure, a link, or the landing media CDN", () => {
    const ALLOWED = new Set([
      "api.coingecko.com", "pro-api.coingecko.com", "www.coingecko.com", "brand.coingecko.com", // CoinGecko, and its attribution links
      "api.devnet.solana.com", "api.mainnet-beta.solana.com", "devnet.helius-rpc.com", "mainnet.helius-rpc.com", // chain reads
      "solscan.io", // transaction links only
      "d8j0ntlcm91z4.cloudfront.net", "images.higgs.ai", // the owner's own landing media on Higgsfield's CDN (src/components/landing/media.ts only)
      "localhost", "x", // dev default and URL-parsing placeholders
    ]);
    const hosts = new Set(FILES.filter((f) => f.file.startsWith("src/")).flatMap((f) => [...f.text.matchAll(/https?:\/\/([a-zA-Z0-9.-]+)/g)].map((m) => m[1] ?? "")));
    const unknown = [...hosts].filter((h) => !ALLOWED.has(h));
    expect(unknown).toEqual([]);
    // The media CDN appears only in the landing media file, never next to a price.
    expect(filesMatching(/cloudfront\.net|images\.higgs\.ai/)).toEqual(["src/components/landing/media.ts"]);
  });

  it("C4: the read-only demo club records holdings and shares, never a price (it prices live)", () => {
    const snap = readFileSync(join(ROOT, "src/lib/demo/demo-club.json"), "utf8");
    expect(/usd|price|rate/i.test(snap)).toBe(false);
  });
});

describe("C4: the engine refuses a price that didn't come from CoinGecko", () => {
  const NOW = 1_900_000_000;
  const priced = (source: string): PricePoint => ({ kind: "priced", usd: { mantissa: 6070n, exponent: 2 }, source, pricedAtSec: NOW });

  it("C4: the parser stamps each price with its CoinGecko path", () => {
    const r = parsePriceReply({ solana: { usd: 60.7, last_updated_at: NOW } }, ["solana"], idKey, "/simple/price");
    expect(r.ok && r.value.get("solana")).toMatchObject({ kind: "priced", source: "coingecko:/simple/price" });
    const t = parsePriceReply({ abc: { usd: 1, last_updated_at: NOW } }, ["ABC"], mintKey, "/simple/token_price/solana");
    expect(t.ok && t.value.get("ABC")).toMatchObject({ source: "coingecko:/simple/token_price/solana" });
    for (const s of COINGECKO_PRICE_SOURCES) expect(isCoinGeckoSource(s)).toBe(true);
    for (const s of ["coingecko", "jupiter:/price", "", "coingecko:/simple/price?x", "manual"]) expect(isCoinGeckoSource(s)).toBe(false);
  });

  it("C4: club value counts a foreign price as missing, never as a value", () => {
    const holdings = [{ mint: "SOL", amountBase: 1_000_000_000n, decimals: 9 }];
    expect(valueClub(holdings, new Map([["SOL", priced("coingecko:/simple/price")]]), NOW, 300)).toMatchObject({ kind: "complete", navMicroUsd: 60_700_000n });
    const nav = valueClub(holdings, new Map([["SOL", priced("jupiter:/price")]]), NOW, 300);
    expect(nav).toMatchObject({ kind: "incomplete", partialMicroUsd: 0n, missing: ["SOL"] });
  });

  it("C4: the dealer won't quote on a foreign price for either leg", () => {
    const base = { usdMicro: 2_000_000n, spreadBps: 50, nowSec: NOW, maxAgeSec: 300, ttlSec: 300 };
    const cg = priced("coingecko:/simple/price");
    expect(priceQuote({ ...base, asset: { mint: "A", decimals: 6, price: cg }, pay: { mint: "S", decimals: 9, price: cg } }).ok).toBe(true);
    const bad1 = priceQuote({ ...base, asset: { mint: "A", decimals: 6, price: priced("manual") }, pay: { mint: "S", decimals: 9, price: cg } });
    const bad2 = priceQuote({ ...base, asset: { mint: "A", decimals: 6, price: cg }, pay: { mint: "S", decimals: 9, price: priced("pyth") } });
    expect(bad1.ok ? undefined : bad1.code).toBe("PRICE_NOT_COINGECKO");
    expect(bad2.ok ? undefined : bad2.code).toBe("PRICE_NOT_COINGECKO");
  });

  it("C4: a share can't be recorded at a foreign price, and the ledger check rejects one already written", () => {
    const price = { usd: { mantissa: 6070n, exponent: 2 }, source: "coingecko:/simple/price", pricedAtSec: NOW };
    const navAfter = { kind: "complete", navMicroUsd: 60_700_000n, lines: [] } as const;
    const c = { seq: 0, member: "M", signature: "S1", payMint: "SOL", amountBase: 1_000_000_000n, decimals: 9, navAfter, unitsBefore: 0n, recordedAtSec: NOW };
    const good = contributionEntry({ ...c, price });
    expect(good.ok).toBe(true);
    const foreign = contributionEntry({ ...c, price: { ...price, source: "manual" } });
    expect(foreign.ok ? undefined : foreign.code).toBe("PRICE_NOT_COINGECKO");

    if (!good.ok) return;
    const forged: LedgerEntry = { ...good.value, price: { ...good.value.price, source: "manual" } };
    const payments = new Map<string, PaymentCheck>([["S1", { kind: "confirmed", payMint: "SOL", amountBase: 1_000_000_000n }]]);
    expect(checkLedger([good.value], payments, 300).ok).toBe(true);
    const broken = checkLedger([forged], payments, 300);
    expect(broken.ok ? undefined : broken.code).toBe("LEDGER_BROKEN");
  });
});
