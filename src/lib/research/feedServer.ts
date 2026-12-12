// The Research feed, server side: one page of CoinGecko's trending Solana pools, one card per
// token, each scored with CoinGecko's GT Score and Sirri's buy bar (both from CoinGecko, read here
// with the server's key). Pages are kept 5 minutes; each token's bar read is cached by barServer.
import "server-only";
import { accept, refuse, type Result } from "@/core/errors";
import type { BuyBar } from "@/core/buyBar";
import { researchScore, type ResearchScore } from "@/core/researchScore";
import { cgRequest } from "@/lib/coingecko/client";
import { parseTrending, TRENDING_PAGES, trendingPath, type TrendingToken } from "@/lib/coingecko/trending";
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
  readonly cards: readonly ResearchCard[];
  readonly hasMore: boolean;
  readonly readAtSec: number;
}

const PAGE_CACHE_MS = 5 * 60_000;
const CONCURRENCY = 6;
const cache = new Map<number, { at: number; page: FeedPage }>();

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
async function seenBefore(page: number): Promise<Set<string>> {
  const seen = new Set<string>();
  for (let p = 1; p < page; p++) {
    const hit = cache.get(p);
    if (hit !== undefined) for (const c of hit.page.cards) seen.add(c.mint);
  }
  return seen;
}

export async function feedPage(page: number): Promise<Result<FeedPage>> {
  if (!Number.isInteger(page) || page < 1 || page > TRENDING_PAGES) return refuse("CG_PATH_NOT_ALLOWED", `page must be 1-${TRENDING_PAGES}`);
  const hit = cache.get(page);
  if (hit !== undefined && Date.now() - hit.at < PAGE_CACHE_MS) return accept(hit.page);
  const raw = await cgRequest(trendingPath(page).split("?")[0]!, new URLSearchParams(trendingPath(page).split("?")[1]));
  if (!raw.ok) return raw;
  if (raw.value.status !== 200) return refuse("CG_UPSTREAM", `CoinGecko trending pools answered HTTP ${raw.value.status}`);
  let json: unknown;
  try {
    json = JSON.parse(raw.value.body);
  } catch {
    return refuse("CG_SCHEMA", "CoinGecko trending pools did not return JSON");
  }
  const tokens = parseTrending(json, await seenBefore(page));
  if (tokens === undefined) return refuse("CG_SCHEMA", "CoinGecko trending pools changed shape");
  const cards = await mapLimited(tokens, CONCURRENCY, async (t): Promise<ResearchCard> => {
    const r = await barForToken(t.mint);
    if (!r.ok) return { ...t, holders: null, top10Pct: null, score: null, bar: null };
    return { ...t, holders: r.value.info?.holders ?? null, top10Pct: r.value.info?.top10Pct ?? null, score: researchScore(r.value.gtScore, r.value.bar), bar: r.value.bar };
  });
  const out: FeedPage = { page, cards, hasMore: page < TRENDING_PAGES && tokens.length > 0, readAtSec: Math.floor(Date.now() / 1000) };
  cache.set(page, { at: Date.now(), page: out });
  return accept(out);
}
