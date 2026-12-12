"use client";
// The Research tab in the browser: pages of the feed from /api/research/feed, each card's 30-day
// daily closes through the CoinGecko proxy (/api/cg, allowlisted), and the hand-off to a club's
// chat (the card's figures wait in this tab's sessionStorage until the member sends them there).
import { TokenCardData as CardSchema, type TokenCardData } from "@/lib/club/chat";
import { apiFetch } from "@/lib/club/apiFetch";
import { ohlcvPath, parseOhlcvCloses, type ChartPoint } from "@/lib/coingecko/charts";
import { DEFAULT_WINDOW, isTrendingWindow, type TrendingWindow } from "@/lib/coingecko/trending";
import type { FeedPage, ResearchCard } from "./feedServer";
import { weekMove } from "./week";

export type { FeedPage, ResearchCard };
export { weekMove };

export type FeedRead = { ok: true; page: FeedPage } | { ok: false; status: number; detail: string };

export async function readFeed(page: number, window: TrendingWindow = DEFAULT_WINDOW): Promise<FeedRead> {
  try {
    const res = await apiFetch(`/api/research/feed?page=${page}&window=${window}`, { method: "GET" }, []);
    const body = (await res.json()) as unknown;
    if (!res.ok) {
      const detail = (body as { detail?: unknown }).detail;
      return { ok: false, status: res.status, detail: typeof detail === "string" ? detail : `HTTP ${res.status}` };
    }
    return { ok: true, page: body as FeedPage };
  } catch (e) {
    return { ok: false, status: 0, detail: e instanceof Error ? e.message : String(e) };
  }
}

export const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export type TokenRead = { ok: true; card: ResearchCard; trending: boolean | null; readAtSec: number } | { ok: false; status: number; detail: string };

/** One token's card, for a card shared in a club's chat (/app/research?token=<mint>). */
export async function readToken(mint: string, window: TrendingWindow = DEFAULT_WINDOW): Promise<TokenRead> {
  if (!MINT.test(mint)) return { ok: false, status: 400, detail: "not a Solana mint address" };
  try {
    const res = await apiFetch(`/api/research/token?mint=${mint}&window=${window}`, { method: "GET" }, []);
    const body = (await res.json()) as { card?: ResearchCard; trending?: unknown; readAtSec?: number; detail?: unknown };
    if (!res.ok || body.card === undefined || typeof body.readAtSec !== "number") {
      return { ok: false, status: res.status, detail: typeof body.detail === "string" ? body.detail : `HTTP ${res.status}` };
    }
    return { ok: true, card: body.card, trending: typeof body.trending === "boolean" ? body.trending : null, readAtSec: body.readAtSec };
  } catch (e) {
    return { ok: false, status: 0, detail: e instanceof Error ? e.message : String(e) };
  }
}

/** The Research address that opens on one token's card. */
export const researchLink = (mint: string) => `/app/research?token=${mint}`;

/** 30 days of daily closes for the card's chart; undefined if CoinGecko has none. */
export async function readCloses(mint: string): Promise<ChartPoint[] | undefined> {
  try {
    const res = await apiFetch(`/api/cg${ohlcvPath(mint)}`, { method: "GET" }, []);
    return res.ok ? parseOhlcvCloses(await res.json()) : undefined;
  } catch {
    return undefined; // the chart shows "—"
  }
}

const DECIMAL = /^\d+(\.\d+)?([eE][-+]?\d+)?$/;

export function cardData(c: ResearchCard, readAtSec: number): TokenCardData {
  return {
    t: "token",
    mint: c.mint,
    symbol: c.symbol.slice(0, 24),
    name: c.name.slice(0, 64),
    score: c.score?.score ?? null,
    priceUsd: c.priceUsd !== null && DECIMAL.test(c.priceUsd) && c.priceUsd.length <= 40 ? c.priceUsd : null,
    change24hPct: c.change24hPct,
    buyable: c.bar?.pass === true,
    readAtSec,
  };
}

const shareKey = (mint: string) => `sirri:share-card:${mint}`;

/** Keeps the card for the club page this tab opens next. */
export function stashShare(card: TokenCardData): void {
  try {
    sessionStorage.setItem(shareKey(card.mint), JSON.stringify(card));
  } catch {
    // storage blocked: the club page shows nothing to share, and the member can share again
  }
}

/** The card waiting to be shared; undefined if none or it doesn't check. */
export function peekShare(mint: string): TokenCardData | undefined {
  try {
    const raw = sessionStorage.getItem(shareKey(mint));
    if (raw === null) return undefined;
    const p = CardSchema.safeParse(JSON.parse(raw));
    return p.success ? p.data : undefined;
  } catch {
    return undefined; // unreadable: nothing to share
  }
}

export function clearShare(mint: string): void {
  try {
    sessionStorage.setItem(shareKey(mint), "null");
  } catch {
    // storage blocked: nothing was kept
  }
}

/** The member's trending window. A plain preference under sirri., so it syncs with the wallet (D21) like the currency. */
export const WINDOW_KEY = "sirri.research.window.v1";

export function loadWindow(): TrendingWindow {
  try {
    const v = localStorage.getItem(WINDOW_KEY);
    return isTrendingWindow(v) ? v : DEFAULT_WINDOW;
  } catch {
    return DEFAULT_WINDOW; // storage blocked: the default
  }
}

export function saveWindow(w: TrendingWindow): void {
  try {
    localStorage.setItem(WINDOW_KEY, w);
  } catch {
    // storage blocked: the pick lasts this visit only
  }
}
