"use client";
// Reads, checks and appends the club's encrypted shares ledger (D8) from the browser.
import { z } from "zod";
import { accept, refuse, type Refusal, type Result } from "@/core/errors";
import type { Nav } from "@/core/nav";
import { checkLedger, contributionEntry, contributions, isRedemption, type AnyEntry, type CheckedLedger, type EntryPrice, type LedgerEntry } from "@/core/shares";
import { apiFetch } from "./apiFetch";
import { readReply } from "./buy";
import { ledgerId, openEntry, paymentChecks, sealEntry, SEALED, type HistoryRow } from "./ledger";
import type { RedemptionReader } from "./redemptions";

/** The same limit the server uses for quotes (PRICE_MAX_AGE_SEC default). */
export const ENTRY_PRICE_MAX_AGE_SEC = 300;

const Read = z.object({ entries: z.array(SEALED), durable: z.boolean() });

export interface LedgerView {
  readonly durable: boolean;
  readonly checked: Result<CheckedLedger>;
  readonly entries: readonly AnyEntry[];
}

/** The ledger as a page last read it: kept on screen while a refresh reads it again. */
export type LedgerLoad = { kind: "loading" } | { kind: "ready"; ledger: LedgerView } | { kind: "error"; refusal: Refusal | { detail: string } };

async function readEntries(seed: Uint8Array): Promise<Result<{ entries: AnyEntry[]; durable: boolean }>> {
  const id = await ledgerId(seed);
  const read = await readReply(await apiFetch(`/api/ledger/${id}`, { method: "GET" }, [seed]), Read);
  if (!read.ok) return read;
  const entries: AnyEntry[] = [];
  for (const sealed of read.value.entries) {
    const opened = await openEntry(seed, sealed);
    if (opened.kind === "unreadable") return refuse("LEDGER_BROKEN", opened.reason);
    entries.push(opened.entry);
  }
  return accept({ entries, durable: read.value.durable });
}

/**
 * The ledger, every entry checked against the vault's own decrypted history; cash-outs also
 * against their proposals on chain (`redemptionReader`).
 */
export async function readLedger(seed: Uint8Array, history: readonly HistoryRow[], redemptions: RedemptionReader): Promise<Result<LedgerView>> {
  const read = await readEntries(seed);
  if (!read.ok) return read;
  const { entries, durable } = read.value;
  const payments = paymentChecks(history, contributions(entries).map((e) => e.signature));
  const cashOuts = await redemptions(entries.filter(isRedemption));
  return accept({ durable, entries, checked: checkLedger(entries, payments, ENTRY_PRICE_MAX_AGE_SEC, cashOuts) });
}

/** Writes `entry` at its sequence number. False on a conflict (someone wrote that position first). */
export async function appendEntry(seed: Uint8Array, entry: AnyEntry): Promise<Result<boolean>> {
  const sealed = await sealEntry(seed, entry);
  const res = await apiFetch(`/api/ledger/${await ledgerId(seed)}`, { method: "POST", json: { seq: entry.seq, sealed } }, [seed]);
  if (res.status === 409) return accept(false);
  const written = await readReply(res, z.object({ seq: z.number() }));
  return written.ok ? accept(true) : written;
}

export interface ShareToRecord {
  readonly member: string;
  readonly signature: string;
  readonly payMint: string;
  readonly amountBase: bigint;
  readonly decimals: number;
}

/**
 * Writes the entry for a landed payment: units at the club's value just before it. The
 * ledger must check out first; a conflict (someone wrote meanwhile) re-reads once and retries.
 */
export async function recordShare(
  seed: Uint8Array,
  share: ShareToRecord,
  history: readonly HistoryRow[],
  redemptions: RedemptionReader,
  navAfter: Nav,
  price: EntryPrice,
): Promise<Result<LedgerEntry>> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const view = await readLedger(seed, history, redemptions);
    if (!view.ok) return view;
    if (!view.value.checked.ok) return view.value.checked;
    if (contributions(view.value.entries).some((e) => e.signature === share.signature)) return refuse("QUOTE_USED", "this payment is already recorded");
    const open = view.value.checked.value.open;
    if (open !== undefined) return refuse("REDEMPTION_OPEN", `cash-out #${open.transactionIndex} is waiting for its vote; record this payment after it`);
    const entry = contributionEntry({
      ...share,
      seq: view.value.entries.length,
      price,
      navAfter,
      unitsBefore: view.value.checked.value.totalUnits,
      recordedAtSec: Math.floor(Date.now() / 1000),
    });
    if (!entry.ok) return entry;
    const written = await appendEntry(seed, entry.value);
    if (!written.ok) return written;
    if (!written.value) continue;
    return accept(entry.value);
  }
  return refuse("LEDGER_CONFLICT", "others kept writing to the ledger; try again");
}
