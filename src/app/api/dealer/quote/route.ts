// POST /api/dealer/quote: a signed, single-use, short-lived price for a private buy.
// Prices come only from CoinGecko; a missing or stale price is a refusal, never a guess.
import { z } from "zod";
import { SOL_MINT } from "@heliuslabs/spr";
import { readServerEnv } from "@/config/env";
import { priceQuote } from "@/core/quote";
import { parseUsdInput, usdPriceText } from "@/core/money";
import { cgRequest, priceCoinIds, priceSolanaMints } from "@/lib/coingecko/client";
import { POOLS_QUERY, formatMicroUsdPlain, liquidityLimit, parsePools, poolsPath } from "@/lib/coingecko/market";
import { mirrorByMint, PAY_ASSET } from "@/lib/dealer/inventory";
import { serverMirrors } from "@/lib/dealer/mirrorServer";
import { newQuoteId, quoteStore, signQuote } from "@/lib/dealer/quoteToken";
import { SETTLE_WINDOW_SEC, type SignedQuote } from "@/lib/dealer/guard";
import { dealerAddress } from "@/lib/dealer/server";
import { settleStore, type QuoteTermsView } from "@/lib/dealer/settleIssue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.strictObject({
  club: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  assetMint: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  usd: z.string().max(20),
});

export async function POST(req: Request): Promise<Response> {
  const read = readServerEnv();
  if (!read.ok) return problem(503, read.code, read.detail);
  const env = read.value;
  if (env.DEALER_QUOTE_SECRET === undefined || env.DEALER_SECRET === undefined) return problem(503, "NOT_BUILT", "dealer is not configured on this server (DEALER_QUOTE_SECRET, DEALER_SECRET)");
  const dealer = await dealerAddress(env.DEALER_SECRET);
  if (!dealer.ok) return problem(503, dealer.code, dealer.detail);

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return problem(400, "AMOUNT_NOT_POSITIVE", "body must be JSON");
  }
  const body = Body.safeParse(json);
  if (!body.success) return problem(400, "AMOUNT_NOT_POSITIVE", "expected { club, assetMint, usd }");
  const usd = parseUsdInput(body.data.usd);
  if (!usd.ok) return problem(400, usd.code, usd.detail);
  try {
    await serverMirrors(); // on-demand mirrors (D13) made by this or another server instance
  } catch (e) {
    return problem(503, "STORE_UNAVAILABLE", e instanceof Error ? e.message : String(e));
  }
  const mirror = mirrorByMint(body.data.assetMint);
  if (mirror === undefined) return problem(400, "PRICE_MISSING", "the dealer doesn't sell this token");

  const [assetPrices, payPrices, market] = await Promise.all([
    priceSolanaMints([mirror.pricedBy.mainnetMint]),
    priceCoinIds([PAY_ASSET.coingeckoId]),
    cgRequest(poolsPath(mirror.pricedBy.mainnetMint), new URLSearchParams(POOLS_QUERY)),
  ]);
  // D10: never quote more than a small share of the real token's market (CoinGecko onchain).
  let reserve: string | undefined;
  if (market.ok && market.value.status === 200) {
    try {
      reserve = parsePools(JSON.parse(market.value.body), mirror.pricedBy.mainnetMint)?.totalReserveUsd;
    } catch {
      reserve = undefined; // not JSON: liquidity unknown, refused below
    }
  }
  const sized = liquidityLimit(usd.value, reserve, env.DEALER_MAX_POOL_SHARE_BPS);
  if (!sized.ok) {
    return sized.reason === "unknown"
      ? problem(409, "LIQUIDITY_UNKNOWN", "CoinGecko gave no pool liquidity for this token")
      : problem(409, "QUOTE_TOO_LARGE", `the most the dealer quotes now is $${formatMicroUsdPlain(sized.capMicro)} (${env.DEALER_MAX_POOL_SHARE_BPS / 100}% of the money in its pools)`);
  }
  if (!assetPrices.ok) return problem(502, assetPrices.code, assetPrices.detail);
  if (!payPrices.ok) return problem(502, payPrices.code, payPrices.detail);

  const nowSec = Math.floor(Date.now() / 1000);
  const terms = priceQuote({
    usdMicro: usd.value,
    asset: { mint: mirror.devnetMint, decimals: mirror.decimals, price: assetPrices.value.get(mirror.pricedBy.mainnetMint) },
    pay: { mint: SOL_MINT, decimals: PAY_ASSET.decimals, price: payPrices.value.get(PAY_ASSET.coingeckoId) },
    spreadBps: env.DEALER_SPREAD_BPS,
    nowSec,
    maxAgeSec: env.PRICE_MAX_AGE_SEC,
    ttlSec: env.QUOTE_TTL_SEC,
  });
  if (!terms.ok) return problem(409, terms.code, terms.detail);

  const quote: SignedQuote = {
    id: newQuoteId(),
    club: body.data.club,
    assetMint: terms.value.assetMint,
    assetUnits: terms.value.assetUnits,
    payMint: terms.value.payMint,
    payUnits: terms.value.payUnits,
    expiresAtSec: terms.value.expiresAtSec,
  };
  const view: QuoteTermsView = {
    usdMicro: terms.value.usdMicro.toString(),
    spreadBps: terms.value.spreadBps,
    asset: { symbol: mirror.symbol, label: "test mirror", usd: usdPriceText(terms.value.assetPrice.usd), source: terms.value.assetPrice.source, pricedAtSec: terms.value.assetPrice.pricedAtSec },
    pay: { symbol: PAY_ASSET.symbol, usd: usdPriceText(terms.value.payPrice.usd), source: terms.value.payPrice.source, pricedAtSec: terms.value.payPrice.pricedAtSec },
  };
  try {
    await quoteStore.put(quote);
    await settleStore.putTerms(quote.id, view);
  } catch (e) {
    return problem(503, "STORE_UNAVAILABLE", `the quote wasn't saved, so it can't be used: ${e instanceof Error ? e.message : String(e)}`);
  }
  return Response.json({
    quote: { ...quote, assetUnits: quote.assetUnits.toString(), payUnits: quote.payUnits.toString() },
    sig: signQuote(quote, env.DEALER_QUOTE_SECRET),
    dealer: dealer.value,
    settleWindowSec: SETTLE_WINDOW_SEC,
    terms: view,
  });
}

function problem(status: number, code: string, detail: string): Response {
  return Response.json({ error: code, detail }, { status });
}
