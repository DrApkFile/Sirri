// Theme discovery (PRD §3.1, P1): a club's theme is a CoinGecko category. The create form
// lists categories by size; the club page shows the biggest tokens in its theme today.
// Pure parsing; shapes checked against live Pro API replies on 8 Dec 2026. A missing number
// stays null and shows as "—".
import { z } from "zod";

export const CATEGORIES_PATH = "/coins/categories?order=market_cap_desc";
export const marketsPath = (category: string, perPage: 5 | 10 | 20 = 10) =>
  `/coins/markets?vs_currency=usd&category=${category}&order=market_cap_desc&per_page=${perPage}&page=1&price_change_percentage=24h`;

/** CoinGecko's category for tokenized US stocks (xStocks), where SPYx sits. */
export const STOCKS_CATEGORY = "xstocks-ecosystem";

/** Themes a club could pick before the category list loads, and for clubs made before categories. */
export const DEFAULT_THEMES = [
  { id: "xstocks-ecosystem", name: "US stocks (tokenized)" },
  { id: "solana-ecosystem", name: "Solana tokens" },
] as const;

const SLUG = /^[a-z0-9-]{1,80}$/;

/** The CoinGecko category behind a club's theme (clubs made before 8 Dec saved "xstocks"). */
export function themeCategory(theme: string): string | undefined {
  if (theme === "xstocks") return "xstocks-ecosystem";
  return SLUG.test(theme) ? theme : undefined;
}

const Num = z.number().nullable().optional();
const CategoriesReply = z.array(z.object({ id: z.string(), name: z.string(), market_cap: Num, market_cap_change_24h: Num }));
const MarketsReply = z.array(
  z.object({ id: z.string(), symbol: z.string(), name: z.string(), current_price: Num, price_change_percentage_24h: Num, market_cap: Num, last_updated: z.string().nullable().optional() }),
);

export interface Category {
  readonly id: string;
  readonly name: string;
  readonly marketCapUsd: number | null;
  readonly change24hPct: number | null;
}

export interface ThemeToken {
  readonly id: string;
  readonly symbol: string;
  readonly name: string;
  readonly priceUsd: number | null;
  readonly change24hPct: number | null;
  readonly lastUpdated: string | null;
}

/** The `limit` largest categories that have a market cap, biggest first. */
export function parseCategories(json: unknown, limit: number): Category[] | undefined {
  const p = CategoriesReply.safeParse(json);
  if (!p.success) return undefined;
  return p.data
    .filter((c) => typeof c.market_cap === "number" && c.market_cap > 0 && SLUG.test(c.id))
    .sort((a, b) => (b.market_cap ?? 0) - (a.market_cap ?? 0))
    .slice(0, limit)
    .map((c) => ({ id: c.id, name: c.name, marketCapUsd: c.market_cap ?? null, change24hPct: c.market_cap_change_24h ?? null }));
}

/** Categories of at least `minCapUsd` that moved most in 24 hours (either way), biggest move first. */
export function trendingCategories(json: unknown, limit: number, minCapUsd: number): Category[] | undefined {
  const all = parseCategories(json, Number.MAX_SAFE_INTEGER);
  if (all === undefined) return undefined;
  return all
    .filter((c) => (c.marketCapUsd ?? 0) >= minCapUsd && c.change24hPct !== null)
    .sort((a, b) => Math.abs(b.change24hPct ?? 0) - Math.abs(a.change24hPct ?? 0))
    .slice(0, limit);
}

/** One category's entry, from the same reply. */
export function findCategory(json: unknown, id: string): Category | undefined {
  const p = CategoriesReply.safeParse(json);
  const c = p.success ? p.data.find((x) => x.id === id) : undefined;
  return c === undefined ? undefined : { id: c.id, name: c.name, marketCapUsd: c.market_cap ?? null, change24hPct: c.market_cap_change_24h ?? null };
}

export function parseMarkets(json: unknown): ThemeToken[] | undefined {
  const p = MarketsReply.safeParse(json);
  if (!p.success) return undefined;
  return p.data.map((t) => ({
    id: t.id,
    symbol: t.symbol.toUpperCase(),
    name: t.name,
    priceUsd: typeof t.current_price === "number" && t.current_price > 0 ? t.current_price : null,
    change24hPct: t.price_change_percentage_24h ?? null,
    lastUpdated: t.last_updated ?? null,
  }));
}
