// The dealer's memory of atomic buys (D7): which quote is attached to which proposal, the
// terms members see, and the settlement it last signed for each. Survives a restart (JSON
// file until Neon, `src/lib/store/persist.ts`); still one `next start` process (F7, F16).
// Nothing can be filled twice: the proposal executes once on chain.
import "server-only";
import { z } from "zod";
import { serverState } from "@/lib/store/persist";
import { proposalKey, type Binding } from "./guard";

export interface QuoteTermsView {
  readonly usdMicro: string;
  readonly spreadBps: number;
  readonly asset: { readonly symbol: string; readonly label: string; readonly usd: string; readonly source: string; readonly pricedAtSec: number };
  readonly pay: { readonly symbol: string; readonly usd: string; readonly source: string; readonly pricedAtSec: number };
}

export interface AttachedBuy extends Binding {
  readonly sig: string;
}

export interface Issued {
  readonly member: string;
  readonly transaction: string; // base64, dealer-signed
  readonly lastValidBlockHeight: bigint;
}

const Text = z.string();
const Price = z.object({ symbol: Text, usd: Text, source: Text, pricedAtSec: z.number().int() });
const TermsRecord = z.object({ usdMicro: Text, spreadBps: z.number().int(), asset: Price.extend({ label: Text }), pay: Price });
const SettleState = z.object({
  attached: z.record(Text, z.object({ quoteId: Text, multisig: Text, transactionIndex: z.bigint(), boundAtSec: z.number().int(), sig: Text })),
  quoteBound: z.record(Text, z.literal(true)),
  issued: z.record(Text, z.object({ member: Text, transaction: Text, lastValidBlockHeight: z.bigint() })),
  terms: z.record(Text, TermsRecord),
});
type SettleState = z.infer<typeof SettleState>;

/** Terms of a quote nobody attached are dropped a day after they were priced. */
const KEEP_UNBOUND_TERMS_SEC = 24 * 60 * 60;

const state = () => serverState<SettleState>("settle", SettleState, () => ({ attached: {}, quoteBound: {}, issued: {}, terms: {} }));

export const settleStore = {
  putTerms(quoteId: string, terms: QuoteTermsView): void {
    const now = Math.floor(Date.now() / 1000);
    state().update((s) => {
      for (const [id, old] of Object.entries(s.terms)) {
        if (s.quoteBound[id] === undefined && old.asset.pricedAtSec < now - KEEP_UNBOUND_TERMS_SEC) delete s.terms[id];
      }
      s.terms[quoteId] = structuredClone(terms);
    });
  },
  terms(quoteId: string): QuoteTermsView | undefined {
    return state().value.terms[quoteId];
  },
  isQuoteBound(quoteId: string): boolean {
    return state().value.quoteBound[quoteId] !== undefined;
  },
  attached(multisig: string, index: bigint): AttachedBuy | undefined {
    return state().value.attached[proposalKey(multisig, index)];
  },
  attach(buy: AttachedBuy): void {
    state().update((s) => {
      s.quoteBound[buy.quoteId] = true;
      s.attached[proposalKey(buy.multisig, buy.transactionIndex)] = { ...buy };
    });
  },
  issued(multisig: string, index: bigint): Issued | undefined {
    return state().value.issued[proposalKey(multisig, index)];
  },
  issue(multisig: string, index: bigint, issued: Issued): void {
    state().update((s) => {
      s.issued[proposalKey(multisig, index)] = { ...issued };
    });
  },
};
