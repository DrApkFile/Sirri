// The dealer's memory of atomic buys (D7): which quote is attached to which proposal, the
// terms members see, and the settlement it last signed for each. Survives a restart and is shared
// by every instance (Neon Postgres, or a JSON file without DATABASE_URL: `src/lib/store/persist.ts`, F7, F16).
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
  async putTerms(quoteId: string, terms: QuoteTermsView): Promise<void> {
    const now = Math.floor(Date.now() / 1000);
    await (await state()).update((s) => {
      for (const [id, old] of Object.entries(s.terms)) {
        if (s.quoteBound[id] === undefined && old.asset.pricedAtSec < now - KEEP_UNBOUND_TERMS_SEC) delete s.terms[id];
      }
      s.terms[quoteId] = structuredClone(terms);
    });
  },
  async terms(quoteId: string): Promise<QuoteTermsView | undefined> {
    return (await (await state()).read()).terms[quoteId];
  },
  async isQuoteBound(quoteId: string): Promise<boolean> {
    return (await (await state()).read()).quoteBound[quoteId] !== undefined;
  },
  /** Every buy with a price attached, with when it was attached (for the live counts). */
  async pricedBuys(): Promise<{ multisig: string; transactionIndex: bigint; boundAtSec: number }[]> {
    return Object.values((await (await state()).read()).attached).map((a) => ({ multisig: a.multisig, transactionIndex: a.transactionIndex, boundAtSec: a.boundAtSec }));
  },
  /** Every buy with a price attached, as transaction indices per club (for the activity board). */
  async attachedIndices(): Promise<Map<string, bigint[]>> {
    const out = new Map<string, bigint[]>();
    for (const a of Object.values((await (await state()).read()).attached)) out.set(a.multisig, [...(out.get(a.multisig) ?? []), a.transactionIndex]);
    return out;
  },
  async attached(multisig: string, index: bigint): Promise<AttachedBuy | undefined> {
    return (await (await state()).read()).attached[proposalKey(multisig, index)];
  },
  /** Attaches the quote to the proposal only if neither is attached yet: false means someone got there first. */
  async attachOnce(buy: AttachedBuy): Promise<boolean> {
    const key = proposalKey(buy.multisig, buy.transactionIndex);
    return (await state()).transact((s) => {
      if (s.quoteBound[buy.quoteId] !== undefined || s.attached[key] !== undefined) return { result: false, write: false };
      s.quoteBound[buy.quoteId] = true;
      s.attached[key] = { ...buy };
      return { result: true, write: true };
    });
  },
  async issued(multisig: string, index: bigint): Promise<Issued | undefined> {
    return (await (await state()).read()).issued[proposalKey(multisig, index)];
  },
  async issue(multisig: string, index: bigint, issued: Issued): Promise<void> {
    await (await state()).update((s) => {
      s.issued[proposalKey(multisig, index)] = { ...issued };
    });
  },
};
