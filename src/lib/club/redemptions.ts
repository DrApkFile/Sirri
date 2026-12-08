// What happened to each cash-out on chain (PRD §3.4), for the shares ledger check. The
// proposal's status is public; the payment is the vault's own outbound private transfer, found
// in its decrypted history and tied to the proposal by the execute transaction, which names
// the proposal's vault-transaction account (read with getTransaction, which our RPC proxy allows).
import * as multisig from "@sqds/multisig";
import { PublicKey, type Connection } from "@solana/web3.js";
import { redemptionKey, type RedemptionCheck, type RedemptionEntry } from "@/core/shares";
import { proposalStatus, type ProposalStatus } from "@/lib/squads/instructions";
import type { HistoryRow } from "./ledger";

export type RedemptionReader = (entries: readonly RedemptionEntry[]) => Promise<ReadonlyMap<string, RedemptionCheck>>;

/** Pure: a proposal status that isn't executed, as a ledger check. */
export function checkForStatus(status: ProposalStatus): RedemptionCheck | "executed" {
  switch (status) {
    case "executed":
      return "executed";
    case "cancelled":
    case "rejected":
      return { kind: "void" };
    case "draft":
    case "active":
    case "approved":
    case "executing":
      return { kind: "open" };
    case "missing":
      return { kind: "unconfirmed", reason: "the cash-out's proposal isn't on chain" };
  }
}

/** Pure: what the vault's history shows leaving in one transaction, per token. */
export function outboundBySignature(history: readonly HistoryRow[]): Map<string, Map<string, bigint>> {
  const out = new Map<string, Map<string, bigint>>();
  for (const r of history) {
    if (r.direction !== "outbound") continue;
    const byAsset = out.get(r.signature) ?? new Map<string, bigint>();
    byAsset.set(r.asset, (byAsset.get(r.asset) ?? 0n) + r.amount);
    out.set(r.signature, byAsset);
  }
  return out;
}

/** Pure: the paid check for one executed cash-out, from its execute signature's outbound rows. */
export function paidCheck(entry: RedemptionEntry, outbound: ReadonlyMap<string, bigint> | undefined): RedemptionCheck {
  if (outbound === undefined) return { kind: "unconfirmed", reason: "the vault's private history doesn't show this cash-out's payment yet" };
  if (outbound.size !== 1) return { kind: "unconfirmed", reason: "the cash-out's transaction moved more than one token out of the vault" };
  const [[payMint, amountBase]] = [...outbound.entries()] as [[string, bigint]];
  return { kind: "paid", payMint, amountBase };
}

export function redemptionReader(connection: Connection, multisigAddr: string, history: readonly HistoryRow[]): RedemptionReader {
  return async (entries) => {
    const out = new Map<string, RedemptionCheck>();
    if (entries.length === 0) return out;
    const multisigPda = new PublicKey(multisigAddr);
    const outbound = outboundBySignature(history);
    const accountsOf = new Map<string, Set<string> | null>();
    async function accounts(signature: string): Promise<Set<string> | null> {
      if (!accountsOf.has(signature)) {
        const tx = await connection.getTransaction(signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
        const keys = tx === null ? null : tx.transaction.message.getAccountKeys(tx.meta?.loadedAddresses === undefined ? undefined : { accountKeysFromLookups: tx.meta.loadedAddresses });
        accountsOf.set(signature, keys === null ? null : new Set(keys.staticAccountKeys.concat(keys.accountKeysFromLookups?.writable ?? [], keys.accountKeysFromLookups?.readonly ?? []).map((k) => k.toBase58())));
      }
      return accountsOf.get(signature) ?? null;
    }
    for (const entry of entries) {
      const status = checkForStatus(await proposalStatus(connection, multisigPda, entry.transactionIndex));
      if (status !== "executed") {
        out.set(redemptionKey(entry.transactionIndex), status);
        continue;
      }
      const [txPda] = multisig.getTransactionPda({ multisigPda, index: entry.transactionIndex });
      let found: string | undefined;
      for (const signature of outbound.keys()) {
        const keys = await accounts(signature);
        if (keys?.has(txPda.toBase58()) === true && keys.has(multisig.PROGRAM_ID.toBase58())) {
          found = signature;
          break;
        }
      }
      out.set(redemptionKey(entry.transactionIndex), paidCheck(entry, found === undefined ? undefined : outbound.get(found)));
    }
    return out;
  };
}
