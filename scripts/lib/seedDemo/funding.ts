// The seed's funding step: one SOL transfer from the funder to each demo wallet, as resumable as
// every other step. The transfer is signed first (so its signature is known), kept in the state
// file as pending, then sent; confirmation is plain HTTP polling (never a WebSocket). A pending
// transfer from an earlier run is looked up on chain before anything is sent again. Only the
// shortfall is sent: a wallet already holding what it needs is marked complete with no transfer.
import { z } from "zod";
import type { ParsedTransactionWithMeta } from "@solana/web3.js";
import { pollSignature, type PollOptions, type StatusReader } from "@/lib/solana/confirm";

export const FundingRecord = z.strictObject({
  /** Transfers that landed (signature checked on chain). */
  transfers: z.array(z.strictObject({ lamports: z.string(), signature: z.string() })),
  /** Signed and maybe sent, outcome not yet seen on chain. */
  pending: z.strictObject({ lamports: z.string(), signature: z.string(), lastValidBlockHeight: z.number().int() }).optional(),
  /** The wallet held what the run needs when funding was checked: never topped up again. */
  complete: z.boolean(),
});
export type FundingRecord = z.infer<typeof FundingRecord>;

export const emptyFunding = (): FundingRecord => ({ transfers: [], complete: false });

export interface SignedTransfer {
  readonly signature: string;
  readonly lastValidBlockHeight: number;
  /** Sends it once (no retry inside). A throw is ambiguous: the chain decides. */
  readonly send: () => Promise<unknown>;
}

export interface FundingDeps {
  readonly rpc: StatusReader;
  /** The wallet's balance at "confirmed". */
  readonly balance: () => Promise<bigint>;
  /** Builds and signs a transfer of `lamports` to the wallet; sends nothing. */
  readonly sign: (lamports: bigint) => Promise<SignedTransfer>;
  readonly save: () => void;
  readonly log: (line: string) => void;
  readonly poll?: PollOptions;
}

/**
 * Brings the wallet up to `need`. Settles a pending transfer first (landed: recorded; failed:
 * stops; not on chain after its blockhash expired: dropped, safe to send again), then sends only
 * `need - balance`. Returns once the balance covers `need`; the record is saved at every change.
 */
export async function fundWallet(rec: FundingRecord, need: bigint, deps: FundingDeps): Promise<void> {
  let sendError: unknown;
  for (;;) {
    if (rec.complete) return;
    const p = rec.pending;
    if (p !== undefined) {
      const out = await pollSignature(deps.rpc, p.signature, p.lastValidBlockHeight, deps.poll);
      delete rec.pending;
      if (out.kind === "landed") rec.transfers.push({ lamports: p.lamports, signature: p.signature });
      deps.save();
      if (out.kind === "landed") deps.log(`transfer ${p.signature} landed`);
      if (out.kind === "failed") throw new Error(`the funding transfer ${p.signature} failed on chain: ${out.error}. Nothing moved; rerun to try again.`);
      if (out.kind === "unknown") {
        if (sendError !== undefined) throw new Error(`the funding transfer couldn't be sent (${sendError instanceof Error ? sendError.message : String(sendError)}); it is not on chain. Rerun to try again.`);
        deps.log(`transfer ${p.signature} never reached the chain (blockhash expired); sending again`);
      }
    }
    const have = await deps.balance();
    if (have >= need) {
      rec.complete = true;
      deps.save();
      return;
    }
    const t = await deps.sign(need - have);
    rec.pending = { lamports: (need - have).toString(), signature: t.signature, lastValidBlockHeight: t.lastValidBlockHeight };
    deps.save(); // kept before sending: a crash from here on is resolved from the chain on the next run
    try {
      await t.send();
    } catch (e) {
      sendError = e; // ambiguous (the node may have taken it): the poll above decides
    }
  }
}

/** A landed SOL transfer from `funder` to one of `wallets` in a parsed transaction, if there is exactly one. */
export function transferToWallet(tx: ParsedTransactionWithMeta | null, funder: string, wallets: ReadonlyMap<string, string>): { wallet: string; lamports: bigint } | undefined {
  if (tx === null || tx.meta === null || tx.meta.err !== null) return undefined;
  const found: { wallet: string; lamports: bigint }[] = [];
  for (const ix of tx.transaction.message.instructions) {
    if (!("parsed" in ix) || ix.program !== "system") continue;
    const parsed = ix.parsed as { type?: unknown; info?: { source?: unknown; destination?: unknown; lamports?: unknown } };
    if (parsed.type !== "transfer" || parsed.info?.source !== funder || typeof parsed.info.destination !== "string" || typeof parsed.info.lamports !== "number") continue;
    const wallet = wallets.get(parsed.info.destination);
    if (wallet !== undefined) found.push({ wallet, lamports: BigInt(parsed.info.lamports) });
  }
  return found.length === 1 ? found[0] : undefined;
}
