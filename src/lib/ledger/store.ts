// The shares ledgers, as the server keeps them (D8): append-only lists of ciphertexts under
// ids it can't link to a club. Saved to a JSON file until Neon (`src/lib/store/persist.ts`,
// FAILURE_MODES F18), so a restart keeps them; the API says whether the store is durable.
import "server-only";
import { z } from "zod";
import { accept, refuse, type Result } from "@/core/errors";
import { SEALED, type Sealed } from "@/lib/club/ledger";
import { serverState } from "@/lib/store/persist";

export const MAX_ENTRIES_PER_LEDGER = 500;
export const MAX_LEDGERS = 10_000;

const LedgerState = z.object({ ledgers: z.record(z.string(), z.array(SEALED)) });
type LedgerState = z.infer<typeof LedgerState>;

const state = () => serverState<LedgerState>("ledger", LedgerState, () => ({ ledgers: {} }));

export const ledgerStore = {
  get durable(): boolean {
    return state().durable;
  },
  read(id: string): readonly Sealed[] {
    return state().value.ledgers[id] ?? [];
  },
  /** Appends only at `seq` = the current length, so two writers can't both build on the same state. Saved before it answers. */
  append(id: string, seq: number, sealed: Sealed): Result<number> {
    const { ledgers } = state().value;
    const length = ledgers[id]?.length ?? 0;
    if (seq !== length) return refuse("LEDGER_CONFLICT", `the ledger has ${length} entries; this one was written for position ${seq}`);
    if (length >= MAX_ENTRIES_PER_LEDGER) return refuse("LEDGER_BROKEN", `a ledger holds at most ${MAX_ENTRIES_PER_LEDGER} entries`);
    if (length === 0 && Object.keys(ledgers).length >= MAX_LEDGERS) return refuse("DEALER_UNAVAILABLE", "the ledger store is full");
    try {
      state().update((s) => {
        s.ledgers[id] = [...(s.ledgers[id] ?? []), { ...sealed }];
      });
    } catch (e) {
      return refuse("STORE_UNAVAILABLE", `the entry wasn't saved: ${e instanceof Error ? e.message : String(e)}`);
    }
    return accept(seq);
  },
};
