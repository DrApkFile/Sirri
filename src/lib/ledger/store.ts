// The shares ledgers, as the server keeps them (D8): append-only lists of ciphertexts under
// ids it can't link to a club. Saved in Neon Postgres, or a JSON file without DATABASE_URL (`src/lib/store/persist.ts`,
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
  async durable(): Promise<boolean> {
    return (await state()).durable;
  },
  async read(id: string): Promise<readonly Sealed[]> {
    return (await (await state()).read()).ledgers[id] ?? [];
  },
  /**
   * Appends only at `seq` = the current length, decided and written in one compare-and-set, so
   * two writers (or two server instances) can't both build on the same state. Saved before it answers.
   */
  async append(id: string, seq: number, sealed: Sealed): Promise<Result<number>> {
    try {
      return await (await state()).transact((s) => {
        const length = s.ledgers[id]?.length ?? 0;
        const no = (r: Result<number>) => ({ result: r, write: false });
        if (seq !== length) return no(refuse("LEDGER_CONFLICT", `the ledger has ${length} entries; this one was written for position ${seq}`));
        if (length >= MAX_ENTRIES_PER_LEDGER) return no(refuse("LEDGER_BROKEN", `a ledger holds at most ${MAX_ENTRIES_PER_LEDGER} entries`));
        if (length === 0 && Object.keys(s.ledgers).length >= MAX_LEDGERS) return no(refuse("DEALER_UNAVAILABLE", "the ledger store is full"));
        s.ledgers[id] = [...(s.ledgers[id] ?? []), { ...sealed }];
        return { result: accept(seq), write: true };
      });
    } catch (e) {
      return refuse("STORE_UNAVAILABLE", `the entry wasn't saved: ${e instanceof Error ? e.message : String(e)}`);
    }
  },
};
