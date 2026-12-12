// The Research feed, server side: one page of CoinGecko's trending Solana pools, one card per
// token, each scored with CoinGecko's GT Score and Sirri's buy bar (both from CoinGecko, read here
// with the server's key), over the window the member picked (5m, 1h, 6h or 24h). Pages are kept
// per window, shorter for the short windows; each token's bar read is cached by barServer.
import "server-only";
import { accept, refuse, type Result } from "@/core/errors";
import type { BuyBar } from "@/core/buyBar";
import { researchScore, type ResearchScore } from "@/core/researchScore";
import { cgRequest } from "@/lib/coingecko/client";
import { DEFAULT_WINDOW, isTrendingWindow, parseTrending, TRENDING_PAGES, trendingPath, type TrendingToken, type TrendingWindow } from "@/lib/coingecko/trending";
import { barForToken } from "@/lib/dealer/barServer";

export interface ResearchCard extends TrendingToken {
  readonly holders: number | null;
  readonly top10Pct: number | null;
  readonly score: ResearchScore | null;
  /** Sirri's bar; null when CoinGecko couldn't be read for it. */
  readonly bar: BuyBar | null;
}

export interface FeedPage {
  readonly page: number;
  readonly window: TrendingWindow;
  readonly cards: readonly ResearchCard[];
  readonly hasMore: boolean;
  readonly readAtSec: number;
}

/** How long a page is kept: a 5-minute list goes stale fast, a 24-hour one barely moves. */
export const PAGE_CACHE_MS: Readonly<Record<TrendingWindow, number>> = { "5m": 60_000, "1h": 2 * 60_000, "6h": 5 * 60_000, "24h": 5 * 60_000 };
const CONCURRENCY = 6;
const cache = new Map<string, { at: number; page: FeedPage }>();
const cacheKey = (window: TrendingWindow, page: number) => `${window}:${page}`;

async function mapLimited<T, R>(items: readonly T[], limit: number, f: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await f(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Tokens that trended on the pages before `page`, so a token shows once across the feed. */
async function seenBefore(window: TrendingWindow, page: number): Promise<Set<string>> {
  const seen = new Set<string>();
  for (let p = 1; p < page; p++) {
    const hit = cache.get(cacheKey(window, p));
    if (hit !== undefined) for (const c of hit.page.cards) seen.add(c.mint);
  }
  return seen;
}

export async function feedPage(page: number, window: TrendingWindow = DEFAULT_WINDOW): Promise<Result<FeedPage>> {
  if (!Number.isInteger(page) || page < 1 || page > TRENDING_PAGES) return refuse("CG_PATH_NOT_ALLOWED", `page must be 1-${TRENDING_PAGES}`);
  if (!isTrendingWindow(window)) return refuse("CG_PATH_NOT_ALLOWED", "window must be 5m, 1h, 6h or 24h");
  const key = cacheKey(window, page);
  const hit = cache.get(key);
  if (hit !== undefined && Date.now() - hit.at < PAGE_CACHE_MS[window]) return accept(hit.page);
  const [path, query] = trendingPath(page, window).split("?");
  const raw = await cgRequest(path!, new URLSearchParams(query));
  if (!raw.ok) return raw;
  if (raw.value.status !== 200) return refuse("CG_UPSTREAM", `CoinGecko trending pools answered HTTP ${raw.value.status}`);
  let json: unknown;
  try {
    json = JSON.parse(raw.value.body);
  } catch {
    return refuse("CG_SCHEMA", "CoinGecko trending pools did not return JSON");
  }
  const tokens = parseTrending(json, await seenBefore(window, page));
  if (tokens === undefined) return refuse("CG_SCHEMA", "CoinGecko trending pools changed shape");
  const cards = await mapLimited(tokens, CONCURRENCY, async (t): Promise<ResearchCard> => {
    const r = await barForToken(t.mint);
    if (!r.ok) return { ...t, holders: null, top10Pct: null, score: null, bar: null };
    return { ...t, holders: r.value.info?.holders ?? null, top10Pct: r.value.info?.top10Pct ?? null, score: researchScore(r.value.gtScore, r.value.bar), bar: r.value.bar };
  });
  const out: FeedPage = { page, window, cards, hasMore: page < TRENDING_PAGES && tokens.length > 0, readAtSec: Math.floor(Date.now() / 1000) };
  cache.set(key, { at: Date.now(), page: out });
  return accept(out);
}

const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** Every token on CoinGecko's trending list for one window (no bar reads), kept like a page. */
const trendingSets = new Map<TrendingWindow, { at: number; mints: ReadonlySet<string> }>();

async function trendingMints(window: TrendingWindow): Promise<Result<ReadonlySet<string>>> {
  const hit = trendingSets.get(window);
  if (hit !== undefined && Date.now() - hit.at < PAGE_CACHE_MS[window]) return accept(hit.mints);
  const seen = new Set<string>();
  for (let page = 1; page <= TRENDING_PAGES; page++) {
    const [path, query] = trendingPath(page, window).split("?");
    const raw = await cgRequest(path!, new URLSearchParams(query));
    if (!raw.ok) return raw;
    if (raw.value.status !== 200) return refuse("CG_UPSTREAM", `CoinGecko trending pools answered HTTP ${raw.value.status}`);
    let json: unknown;
    try {
      json = JSON.parse(raw.value.body);
    } catch {
      return refuse("CG_SCHEMA", "CoinGecko trending pools did not return JSON");
    }
    const tokens = parseTrending(json, seen);
    if (tokens === undefined) return refuse("CG_SCHEMA", "CoinGecko trending pools changed shape");
    if (tokens.length === 0) break;
  }
  trendingSets.set(window, { at: Date.now(), mints: seen });
  return accept(seen);
}

export interface SharedCard {
  readonly card: ResearchCard;
  /** On CoinGecko's trending list for the window now; null when that list couldn't be read. */
  readonly trending: boolean | null;
}

/**
 * One token's card, for a card shared in a club's chat that a member opens on Research, whether
 * or not it still trends (the page labels it when it doesn't). A token still trending uses its
 * cached trending card; otherwise the card is built from a bar read, and what that read doesn't
 * carry (market cap, FDV, 24 h volume, price moves, image) is null and shows as "—".
 */
export async function tokenCard(mint: string, window: TrendingWindow = DEFAULT_WINDOW): Promise<Result<SharedCard>> {
  if (!MINT.test(mint)) return refuse("CG_PATH_NOT_ALLOWED", "token must be a Solana mint address");
  if (!isTrendingWindow(window)) return refuse("CG_PATH_NOT_ALLOWED", "window must be 5m, 1h, 6h or 24h");
  const set = await trendingMints(window);
  const trending = set.ok ? set.value.has(mint) : null;
  const card = await cardFor(mint, trending === true);
  return card.ok ? accept({ card: card.value, trending }) : card;
}

async function cardFor(mint: string, trending: boolean): Promise<Result<ResearchCard>> {
  let best: { at: number; card: ResearchCard } | undefined;
  if (trending) for (const hit of cache.values()) {
    const card = hit.page.cards.find((c) => c.mint === mint);
    if (card !== undefined && Date.now() - hit.at < PAGE_CACHE_MS["24h"] && (best === undefined || hit.at > best.at)) best = { at: hit.at, card };
  }
  if (best !== undefined) return accept(best.card);
  const r = await barForToken(mint);
  if (!r.ok) return r;
  const { identity, pools, info } = r.value;
  if (identity === undefined) return refuse("CG_UPSTREAM", "CoinGecko has no details for this token");
  const top = pools?.topPool;
  return accept({
    mint,
    symbol: identity.symbol,
    name: identity.name === "" ? identity.symbol : identity.name,
    imageUrl: null,
    coinId: identity.coingeckoId,
    pool: { address: top?.address ?? "", name: top?.name ?? "", createdAt: null },
    priceUsd: pools?.priceUsd ?? top?.priceUsd ?? null,
    marketCapUsd: null,
    fdvUsd: null,
    volume24hUsd: null,
    poolReserveUsd: top?.reserveUsd ?? pools?.totalReserveUsd ?? null,
    change24hPct: null,
    change1hPct: null,
    buys24h: top?.h24?.buys ?? null,
    sells24h: top?.h24?.sells ?? null,
    holders: info?.holders ?? null,
    top10Pct: info?.top10Pct ?? null,
    score: researchScore(r.value.gtScore, r.value.bar),
    bar: r.value.bar,
  });
}
