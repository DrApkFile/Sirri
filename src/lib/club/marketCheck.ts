"use client";
// The "Before you vote" facts for a token, read in the browser through Sirri's CoinGecko
// proxy: token info (incl. the developer's holding), top holders, the holder count over 30 days,
// and the token with its biggest pools. For a test mirror
// these are the real token's facts (e.g. SPYx on mainnet).
import { vetToken, VETTING_LIMITS, type Vetting } from "@/core/vetting";
import { holdersPath, infoPath, parsePools, parseTokenInfo, parseTop10Pct, poolsPath, POOLS_QUERY, type PoolFacts } from "@/lib/coingecko/market";
import { holdersChartPath, parseHoldersChart, trendOf, type Trend } from "@/lib/coingecko/charts";
import { apiFetch } from "./apiFetch";

export interface MarketCheck {
  readonly pools: PoolFacts | undefined;
  /** Holders 30 days ago against now; undefined if CoinGecko's chart didn't load. */
  readonly holders: Trend | undefined;
  /** The developer's share of the supply as CoinGecko gives it; null = it names no developer. */
  readonly developerHoldingPct: string | null | undefined;
  readonly vetting: Vetting;
  readonly readAtSec: number;
}

async function readJson(path: string): Promise<unknown> {
  try {
    const res = await apiFetch(`/api/cg${path}`, { method: "GET" }, []);
    return res.ok ? ((await res.json()) as unknown) : undefined;
  } catch {
    return undefined; // network error: the facts it would give stay unknown
  }
}

export async function loadMarketCheck(mainnetMint: string): Promise<MarketCheck> {
  const [info, holders, pools, holdersChart] = await Promise.all([
    readJson(infoPath(mainnetMint)),
    readJson(holdersPath(mainnetMint)),
    readJson(`${poolsPath(mainnetMint)}?${POOLS_QUERY}`),
    readJson(holdersChartPath(mainnetMint)),
  ]);
  const tokenInfo = info === undefined ? undefined : parseTokenInfo(info);
  const holderTrend = trendOf(holdersChart === undefined ? undefined : parseHoldersChart(holdersChart));
  const poolFacts = pools === undefined ? undefined : parsePools(pools, mainnetMint);
  const reserve = poolFacts?.totalReserveUsd;
  const vetting = vetToken(
    {
      info: tokenInfo,
      top10HolderPct: holders === undefined ? undefined : parseTop10Pct(holders),
      liquidityUsd: reserve === undefined ? undefined : Number(reserve),
      last24h: poolFacts?.topPool?.h24,
      holdersChange30dPct: holderTrend?.changePct,
    },
    VETTING_LIMITS,
  );
  return { pools: poolFacts, holders: holderTrend, developerHoldingPct: tokenInfo?.developerHoldingPct, vetting, readAtSec: Math.floor(Date.now() / 1000) };
}
