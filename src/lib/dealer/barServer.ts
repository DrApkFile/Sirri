// Sirri's bar for a real token, read on the server from CoinGecko: the Buy sheet, the pasted-token
// trail, the dealer before it makes a mirror, and the Research feed all use this. Light: no Solana
// SDKs, so routes that only read (Research) don't load the dealer.
import "server-only";
import { accept, type Result } from "@/core/errors";
import { checkBuyBar, type BuyBar } from "@/core/buyBar";
import type { PricePoint } from "@/core/nav";
import { cgRequest, priceSolanaMints } from "@/lib/coingecko/client";
import { infoPath, parsePools, parseTokenInfo, poolsPath, POOLS_QUERY, type PoolFacts } from "@/lib/coingecko/market";
import { parseTokenIdentity, parseTrailInfo, type TokenIdentity, type TrailInfo } from "@/lib/coingecko/trail";
import { barInput } from "@/lib/trail/bar";
import { barLimitsFor } from "./tokenPicks";

export interface BarReport {
  readonly bar: BuyBar;
  readonly identity: TokenIdentity | undefined;
  readonly price: PricePoint | undefined;
  /** CoinGecko's GeckoTerminal score (0-100) from the same token info reply; undefined when it gives none. */
  readonly gtScore: number | undefined;
  readonly info: TrailInfo | undefined;
  readonly pools: PoolFacts | undefined;
}

/** A bar read is kept this long: the Buy sheet checks every mirror each time it opens. */
const BAR_CACHE_MS = 10 * 60_000;
const barCache = new Map<string, { at: number; report: BarReport }>();

/** Sirri's bar for the real token, from CoinGecko, checked on the server (cached for 10 minutes; `fresh` skips the cache). */
export async function barForToken(mainnetMint: string, fresh = false): Promise<Result<BarReport>> {
  const hit = barCache.get(mainnetMint);
  if (!fresh && hit !== undefined && Date.now() - hit.at < BAR_CACHE_MS) return accept(hit.report);
  const read = await readBar(mainnetMint);
  if (read.ok) barCache.set(mainnetMint, { at: Date.now(), report: read.value });
  return read;
}

async function readBar(mainnetMint: string): Promise<Result<BarReport>> {
  const [info, pools, prices] = await Promise.all([cgRequest(infoPath(mainnetMint), new URLSearchParams()), cgRequest(poolsPath(mainnetMint), new URLSearchParams(POOLS_QUERY)), priceSolanaMints([mainnetMint])]);
  const json = (r: typeof info): unknown => {
    if (!r.ok || r.value.status !== 200) return undefined;
    try {
      return JSON.parse(r.value.body) as unknown;
    } catch {
      return undefined; // not JSON: the checks it feeds fail as "couldn't see"
    }
  };
  const infoJson = json(info);
  const p = prices.ok ? prices.value.get(mainnetMint) : undefined;
  const price = p?.kind === "priced" ? p : undefined;
  const poolFacts = parsePools(json(pools), mainnetMint);
  const trailInfo = parseTrailInfo(infoJson);
  const bar = checkBuyBar(barInput(price, poolFacts, trailInfo), barLimitsFor(mainnetMint), Math.floor(Date.now() / 1000));
  const gt = parseTokenInfo(infoJson)?.gtScore;
  return accept({ bar, identity: parseTokenIdentity(infoJson, mainnetMint), price, gtScore: typeof gt === "number" ? gt : undefined, info: trailInfo, pools: poolFacts });
}

