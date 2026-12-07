// Quote signing (HMAC-SHA256, server secret) and the single-use store.
// The store survives a restart (JSON file until Neon, `src/lib/store/persist.ts`), but is
// still one `next start` process: a multi-instance deploy needs Neon first (FAILURE_MODES F7).
import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { serverState } from "@/lib/store/persist";
import type { SignedQuote } from "./guard";

export function newQuoteId(): string {
  return randomUUID();
}

function canonical(q: SignedQuote): string {
  return [q.id, q.club, q.assetMint, q.assetUnits.toString(), q.payMint, q.payUnits.toString(), String(q.expiresAtSec)].join("|");
}

export function signQuote(q: SignedQuote, secretHex: string): string {
  return createHmac("sha256", Buffer.from(secretHex, "hex")).update(canonical(q)).digest("base64url");
}

export function verifyQuote(q: SignedQuote, sig: string, secretHex: string): boolean {
  const want = Buffer.from(signQuote(q, secretHex));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

const QuoteRecord = z.object({
  id: z.string(),
  club: z.string(),
  assetMint: z.string(),
  assetUnits: z.bigint(),
  payMint: z.string(),
  payUnits: z.bigint(),
  expiresAtSec: z.number().int(),
});
const QuotesState = z.object({
  issued: z.record(z.string(), QuoteRecord),
  used: z.record(z.string(), z.literal(true)),
  filled: z.record(z.string(), z.literal(true)), // proposalKey(...) of proposals delivered against (dealer-first)
});
type QuotesState = z.infer<typeof QuotesState>;

/** An unused quote is dropped a day after it expired; used ones stay, so they can never be filled again. */
const KEEP_EXPIRED_SEC = 24 * 60 * 60;

const quotes = () => serverState<QuotesState>("quotes", QuotesState, () => ({ issued: {}, used: {}, filled: {} }));

export const quoteStore = {
  put(q: SignedQuote): void {
    const now = Math.floor(Date.now() / 1000);
    quotes().update((s) => {
      for (const [id, old] of Object.entries(s.issued)) {
        if (s.used[id] === undefined && old.expiresAtSec < now - KEEP_EXPIRED_SEC) delete s.issued[id];
      }
      s.issued[q.id] = { ...q };
    });
  },
  get(id: string): SignedQuote | undefined {
    return quotes().value.issued[id];
  },
  used(): ReadonlySet<string> {
    return new Set(Object.keys(quotes().value.used));
  },
  /** Marks used BEFORE delivery is sent: a crash mid-delivery leaves it used, never re-fillable. */
  markUsed(id: string): void {
    quotes().update((s) => {
      s.used[id] = true;
    });
  },
  filledProposals(): ReadonlySet<string> {
    return new Set(Object.keys(quotes().value.filled));
  },
  markFilled(key: string): void {
    quotes().update((s) => {
      s.filled[key] = true;
    });
  },
};
