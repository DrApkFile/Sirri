// Quote signing (HMAC-SHA256, server secret) and the single-use store.
// The store is in memory: one `next start` process. A multi-instance deploy needs a shared
// store first (docs/FAILURE_MODES.md F7).
import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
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

const issued = new Map<string, SignedQuote>();
const used = new Set<string>();

export const quoteStore = {
  put(q: SignedQuote): void {
    issued.set(q.id, q);
  },
  get(id: string): SignedQuote | undefined {
    return issued.get(id);
  },
  used(): ReadonlySet<string> {
    return used;
  },
  /** Marks used BEFORE delivery is sent: a crash mid-delivery leaves it used, never re-fillable. */
  markUsed(id: string): void {
    used.add(id);
  },
};
