// Pure parsing of CoinGecko /simple price replies, shared by server and browser.
// A key missing from the reply, or without a timestamp, is `unpriced`: never a guessed number.
import { z } from "zod";
import { accept, refuse, type Result } from "@/core/errors";
import { parseUsdPrice } from "@/core/money";
import type { PricePoint, Unpriced } from "@/core/nav";

const PriceReply = z.record(
  z.string(),
  z.object({ usd: z.number().positive().optional(), last_updated_at: z.number().int().positive().optional() }),
);

export function parsePriceReply(
  json: unknown,
  keys: readonly string[],
  normaliseKey: (k: string) => string,
  source: string,
): Result<Map<string, PricePoint | Unpriced>> {
  const parsed = PriceReply.safeParse(json);
  if (!parsed.success) return refuse("CG_SCHEMA", `CoinGecko ${source} returned an unexpected shape`);
  const byKey = new Map(Object.entries(parsed.data).map(([k, v]) => [normaliseKey(k), v]));
  const out = new Map<string, PricePoint | Unpriced>();
  for (const key of keys) {
    const entry = byKey.get(normaliseKey(key));
    if (entry === undefined || entry.usd === undefined) {
      out.set(key, { kind: "unpriced", reason: "CoinGecko has no USD price for it" });
      continue;
    }
    if (entry.last_updated_at === undefined) {
      out.set(key, { kind: "unpriced", reason: "CoinGecko gave no price time" });
      continue;
    }
    const usd = parseUsdPrice(entry.usd);
    if (!usd.ok) {
      out.set(key, { kind: "unpriced", reason: usd.detail });
      continue;
    }
    out.set(key, { kind: "priced", usd: usd.value, source: `coingecko:${source}`, pricedAtSec: entry.last_updated_at });
  }
  return accept(out);
}

/** Solana mint keys come back lower-cased from CoinGecko. */
export const mintKey = (k: string): string => k.toLowerCase();
export const idKey = (k: string): string => k;
