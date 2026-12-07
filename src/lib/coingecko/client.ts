// Server-side CoinGecko client. The key never leaves the server.
// Attribution is required wherever this data is shown: <CoinGeckoAttribution />.
import "server-only";
import { accept, refuse, type Result } from "@/core/errors";
import { idKey, mintKey, parsePriceReply } from "./parse";
import type { PricePoint, Unpriced } from "@/core/nav";
import { readServerEnv } from "@/config/env";

const BASE = { pro: "https://pro-api.coingecko.com/api/v3", demo: "https://api.coingecko.com/api/v3" } as const;
const HEADER = { pro: "x-cg-pro-api-key", demo: "x-cg-demo-api-key" } as const;
const TIMEOUT_MS = 8_000;

export interface CgRaw {
  readonly status: number;
  readonly body: string;
}

/** One upstream call. `fetchImpl` is injectable for tests. */
export async function cgRequest(path: string, query: URLSearchParams, fetchImpl: typeof fetch = fetch): Promise<Result<CgRaw>> {
  const read = readServerEnv();
  if (!read.ok) return read;
  const env = read.value;
  if (env.COINGECKO_API_KEY === undefined) return refuse("CONFIG_MISSING", "COINGECKO_API_KEY is empty in .env.local; add it and restart the server");
  const url = `${BASE[env.COINGECKO_PLAN]}${path}${query.size > 0 ? `?${query.toString()}` : ""}`;
  let res: Response;
  try {
    res = await fetchImpl(url, {
      headers: { accept: "application/json", [HEADER[env.COINGECKO_PLAN]]: env.COINGECKO_API_KEY },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (e) {
    return refuse("CG_UPSTREAM", `CoinGecko unreachable: ${e instanceof Error ? e.message : String(e)}`);
  }
  return accept({ status: res.status, body: await res.text() });
}

/** Prices for Solana mints, keyed by the mint as given. */
export async function priceSolanaMints(mints: readonly string[], fetchImpl: typeof fetch = fetch): Promise<Result<Map<string, PricePoint | Unpriced>>> {
  const query = new URLSearchParams({ contract_addresses: mints.join(","), vs_currencies: "usd", include_last_updated_at: "true" });
  return pricesFrom("/simple/token_price/solana", query, mints, mintKey, fetchImpl);
}

/** Prices for CoinGecko coin ids (e.g. "solana", "usd-coin"). */
export async function priceCoinIds(ids: readonly string[], fetchImpl: typeof fetch = fetch): Promise<Result<Map<string, PricePoint | Unpriced>>> {
  const query = new URLSearchParams({ ids: ids.join(","), vs_currencies: "usd", include_last_updated_at: "true" });
  return pricesFrom("/simple/price", query, ids, idKey, fetchImpl);
}

async function pricesFrom(
  path: string,
  query: URLSearchParams,
  keys: readonly string[],
  normaliseKey: (k: string) => string,
  fetchImpl: typeof fetch,
): Promise<Result<Map<string, PricePoint | Unpriced>>> {
  const raw = await cgRequest(path, query, fetchImpl);
  if (!raw.ok) return raw;
  if (raw.value.status !== 200) return refuse("CG_UPSTREAM", `CoinGecko ${path} answered HTTP ${raw.value.status}`);
  let json: unknown;
  try {
    json = JSON.parse(raw.value.body);
  } catch {
    return refuse("CG_SCHEMA", `CoinGecko ${path} did not return JSON`);
  }
  return parsePriceReply(json, keys, normaliseKey, path);
}
