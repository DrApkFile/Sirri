// The shares ledgers, as the server keeps them (D8): append-only lists of ciphertexts under
// ids it can't link to a club. In memory until the Neon task (FAILURE_MODES F18): a restart
// loses them, and the API says so (`durable: false`).
import "server-only";
import { accept, refuse, type Result } from "@/core/errors";
import type { Sealed } from "@/lib/club/ledger";

export const MAX_ENTRIES_PER_LEDGER = 500;
export const MAX_LEDGERS = 10_000;

// On globalThis so a dev-server hot reload of the route doesn't drop every ledger.
const ledgers: Map<string, Sealed[]> = ((globalThis as { __sirriLedgers?: Map<string, Sealed[]> }).__sirriLedgers ??= new Map());

export const ledgerStore = {
  durable: false as const,
  read(id: string): readonly Sealed[] {
    return ledgers.get(id) ?? [];
  },
  /** Appends only at `seq` = the current length, so two writers can't both build on the same state. */
  append(id: string, seq: number, sealed: Sealed): Result<number> {
    const list = ledgers.get(id);
    const length = list?.length ?? 0;
    if (seq !== length) return refuse("LEDGER_CONFLICT", `the ledger has ${length} entries; this one was written for position ${seq}`);
    if (length >= MAX_ENTRIES_PER_LEDGER) return refuse("LEDGER_BROKEN", `a ledger holds at most ${MAX_ENTRIES_PER_LEDGER} entries`);
    if (list === undefined) {
      if (ledgers.size >= MAX_LEDGERS) return refuse("DEALER_UNAVAILABLE", "the ledger store is full");
      ledgers.set(id, [sealed]);
    } else list.push(sealed);
    return accept(seq);
  },
};
