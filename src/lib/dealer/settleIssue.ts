// The dealer's memory of atomic buys (D7): which quote is attached to which proposal, and the
// settlement it last signed for each. In memory, one `next start` process (F7, F16): a restart
// forgets attachments, so an attached buy must be started again; nothing can be filled twice
// because the proposal executes once on chain.
import "server-only";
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

type Memory = { attached: Map<string, AttachedBuy>; quoteBound: Set<string>; issued: Map<string, Issued>; terms: Map<string, QuoteTermsView> };
// On globalThis so a dev-server hot reload of one route doesn't lose the others' entries.
const memory: Memory = ((globalThis as { __sirriSettle?: Memory }).__sirriSettle ??= { attached: new Map(), quoteBound: new Set(), issued: new Map(), terms: new Map() });

export const settleStore = {
  putTerms(quoteId: string, terms: QuoteTermsView): void {
    memory.terms.set(quoteId, terms);
  },
  terms(quoteId: string): QuoteTermsView | undefined {
    return memory.terms.get(quoteId);
  },
  isQuoteBound(quoteId: string): boolean {
    return memory.quoteBound.has(quoteId);
  },
  attached(multisig: string, index: bigint): AttachedBuy | undefined {
    return memory.attached.get(proposalKey(multisig, index));
  },
  attach(buy: AttachedBuy): void {
    memory.quoteBound.add(buy.quoteId);
    memory.attached.set(proposalKey(buy.multisig, buy.transactionIndex), buy);
  },
  issued(multisig: string, index: bigint): Issued | undefined {
    return memory.issued.get(proposalKey(multisig, index));
  },
  issue(multisig: string, index: bigint, issued: Issued): void {
    memory.issued.set(proposalKey(multisig, index), issued);
  },
};
