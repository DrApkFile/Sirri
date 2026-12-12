// Waiting join requests (D20): one row per club, named from a hash of the club. A row holds each
// joiner's wallet, box public key, ticket hash and signature, and, once a member has sent it, the
// sealed key that only the joiner's browser can open. Never a club key.
import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { serverState } from "@/lib/store/persist";
import { MAX_REQUESTS, REQUEST_KEEP_SEC, SealedKey } from "./wire";

const Request = z.object({
  boxKey: z.string(),
  ticketHash: z.string(),
  issuedAtSec: z.number().int(),
  signature: z.string(),
  askedAtSec: z.number().int(),
  handover: z.object({ sealed: SealedKey, by: z.string(), issuedAtSec: z.number().int(), signature: z.string() }).nullable(),
});
export type StoredRequest = z.infer<typeof Request>;

const Row = z.object({ requests: z.record(z.string(), Request) });
type Row = z.infer<typeof Row>;

const rowName = (multisig: string) => `join-${createHash("sha256").update(`sirri-join|${multisig}`).digest("hex").slice(0, 32)}`;
const row = (multisig: string) => serverState<Row>(rowName(multisig), Row, () => ({ requests: {} }));

function prune(s: Row, nowSec: number): boolean {
  let changed = false;
  for (const [wallet, r] of Object.entries(s.requests)) {
    if (nowSec - r.askedAtSec > REQUEST_KEEP_SEC) {
      delete s.requests[wallet];
      changed = true;
    }
  }
  return changed;
}

export const joinStore = {
  /** "full" when the club already has MAX_REQUESTS others waiting. A new ask from the same wallet replaces its old one. */
  async ask(multisig: string, wallet: string, r: Omit<StoredRequest, "handover">): Promise<"saved" | "full"> {
    return (await row(multisig)).transact((s) => {
      prune(s, r.askedAtSec);
      if (s.requests[wallet] === undefined && Object.keys(s.requests).length >= MAX_REQUESTS) return { result: "full" as const, write: true };
      s.requests[wallet] = { ...r, handover: null };
      return { result: "saved" as const, write: true };
    });
  },
  async list(multisig: string, nowSec: number): Promise<Array<StoredRequest & { wallet: string }>> {
    const s = await (await row(multisig)).read();
    prune(s, nowSec);
    return Object.entries(s.requests).map(([wallet, r]) => ({ wallet, ...r }));
  },
  async get(multisig: string, wallet: string): Promise<StoredRequest | undefined> {
    return (await (await row(multisig)).read()).requests[wallet];
  },
  /** False when there's no request from that wallet to answer. */
  async handOver(multisig: string, wallet: string, handover: NonNullable<StoredRequest["handover"]>): Promise<boolean> {
    return (await row(multisig)).transact((s) => {
      const r = s.requests[wallet];
      if (r === undefined) return { result: false, write: false };
      r.handover = handover;
      return { result: true, write: true };
    });
  },
  async remove(multisig: string, wallet: string): Promise<void> {
    await (await row(multisig)).update((s) => {
      delete s.requests[wallet];
    });
  },
};
