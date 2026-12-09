"use client";
// 30-day price series for the Holdings tab, read in the browser through the CoinGecko proxy.
// It asks for every token the club could hold (SOL and every test mirror's real token), not just
// the ones it does hold, so the requests don't tell Sirri's server what the club owns. The
// series are drawn here and never leave the browser.
import { apiFetch } from "@/lib/club/apiFetch";
import { marketChartPath, ohlcvPath, parseMarketChart, parseOhlcvCloses, type ChartPoint } from "@/lib/coingecko/charts";
import { PAY_ASSET, allMirrors } from "@/lib/dealer/inventory";
import { loadMirrors } from "@/lib/dealer/mirrorsClient";
import { SOL_KEY } from "./snapshot";

async function readJson(path: string): Promise<unknown> {
  try {
    const res = await apiFetch(`/api/cg${path}`, { method: "GET" }, []);
    return res.ok ? ((await res.json()) as unknown) : undefined;
  } catch {
    return undefined; // network error: that chart shows "—"
  }
}

/** Keyed like the club's holdings: SOL_KEY, or a test mirror's devnet mint. Missing = no chart. */
export async function loadHoldingCharts(): Promise<ReadonlyMap<string, readonly ChartPoint[] | undefined>> {
  await loadMirrors();
  const mirrors_ = allMirrors();
  const [sol, ...mirrors] = await Promise.all([readJson(marketChartPath(PAY_ASSET.coingeckoId)), ...mirrors_.map((m) => readJson(ohlcvPath(m.pricedBy.mainnetMint)))]);
  const out = new Map<string, readonly ChartPoint[] | undefined>([[SOL_KEY, sol === undefined ? undefined : parseMarketChart(sol)]]);
  mirrors_.forEach((m, i) => {
    const json = mirrors[i];
    out.set(m.devnetMint, json === undefined ? undefined : parseOhlcvCloses(json));
  });
  return out;
}
