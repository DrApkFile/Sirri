// The `recentSlot` for creating a lookup table. The program accepts it only if the slot is in
// the SlotHashes sysvar of the bank that runs the transaction (the last 512 slots with blocks).
// On 8 Dec devnet's finalized slot was at the tip (`getSlot` finalized ≥ confirmed across
// load-balanced RPC nodes), so a slot read from one node could be newer than another node's
// SlotHashes and preflight refused it twice: "<slot> is not a recent slot". So we start from
// the finalized slot, step back a margin inside SlotHashes as read at `confirmed`, and retry
// once with a fresh slot if the program still says it isn't recent.

/** Entries to stay behind SlotHashes' newest: about 6 s at devnet's pace, far inside the 512-entry window. */
export const SLOT_MARGIN = 16;
/** SlotHashes data: a u64 count, then (u64 slot, 32-byte hash) entries, newest first. */
const ENTRY_BYTES = 40;
/** Bytes to read of SlotHashes: the count and enough entries to cover the margin and some lag. */
export const SLOT_HASHES_READ_BYTES = 8 + ENTRY_BYTES * 128;

/** Slots listed in (a prefix of) SlotHashes account data, newest first. */
export function parseSlotHashes(data: Uint8Array): bigint[] {
  if (data.length < 8) return [];
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const count = Number(view.getBigUint64(0, true));
  const fits = Math.floor((data.length - 8) / ENTRY_BYTES);
  const out: bigint[] = [];
  for (let i = 0; i < Math.min(count, fits); i++) out.push(view.getBigUint64(8 + i * ENTRY_BYTES, true));
  return out;
}

/**
 * The newest slot that is at most `finalized` and at least SLOT_MARGIN entries behind the newest
 * entry of SlotHashes. Falls back to `finalized` when SlotHashes has no such entry (too short, or
 * finalization lagging past the part we read); the retry below covers that case.
 */
export function chooseRecentSlot(finalized: bigint, slotHashesNewestFirst: readonly bigint[]): bigint {
  const pick = slotHashesNewestFirst.slice(SLOT_MARGIN).find((s) => s <= finalized);
  return pick ?? finalized;
}

/** True when a failed create says its slot wasn't recent (from the error text or the simulation's logs). */
export function isNotRecentSlot(err: unknown): boolean {
  const texts: string[] = [];
  if (err instanceof Error) texts.push(err.message);
  else texts.push(String(err));
  if (typeof err === "object" && err !== null) {
    for (const field of ["logs", "transactionLogs"] as const) {
      const logs: unknown = (err as Record<string, unknown>)[field];
      if (Array.isArray(logs)) texts.push(...logs.filter((l): l is string => typeof l === "string"));
    }
  }
  return texts.some((t) => /is not a recent slot/.test(t));
}

/**
 * Runs `attempt` with a slot from `readSlot`; if the program says that slot isn't recent, reads a
 * fresh slot and tries exactly once more. Any other error, or a second refusal, is thrown.
 */
export async function withRecentSlotRetry<T>(readSlot: () => Promise<bigint>, attempt: (recentSlot: bigint) => Promise<T>): Promise<T> {
  const first = await readSlot();
  try {
    return await attempt(first);
  } catch (err) {
    if (!isNotRecentSlot(err)) throw err;
    const second = await readSlot();
    try {
      return await attempt(second);
    } catch (again) {
      if (!isNotRecentSlot(again)) throw again;
      throw new Error(`the lookup table program refused slots ${first} and ${second} as not recent; nothing was created`, { cause: again });
    }
  }
}
