// What a dealer's delivery would bring into the club vault, decrypted with the club key on a
// throwaway copy of the vault's wallet (T7's method, club side). Shared by the browser's
// pre-sign check (`buy.ts`) and `scripts/check-delivery.ts`, so both run the same code.
//
// A club's first-ever delivery of a token is the case that matters: the SDK's decrypt only
// stores outputs whose asset its registry knows, and only `syncWallet` backfills that
// registry. A vault that has only ever held SOL doesn't know tSPYx, so a bare decrypt reads
// 0 (the 8 Dec live run, step 5). The registry is filled from chain here, then decrypted again.
import { address } from "@solana/kit";
import { decryptTransactions, deserializeWallet, serializeWallet } from "@heliuslabs/spr/transaction";
import { backfillAssetRegistry } from "@heliuslabs/spr/wallet";
import type { SprClient } from "@heliuslabs/spr/client";
import { accept, refuse, type Result } from "@/core/errors";
import { previewOf } from "@/lib/dealer/preview";
import { decodeTransact } from "@/lib/rings/transactDecode";
import { balanceOf, type VaultView } from "@/lib/rings/vault";

export interface DeliveryInstruction {
  readonly data: Uint8Array;
  readonly accounts: readonly string[]; // resolved, in the instruction's own order
}

export interface DeliveryRead {
  readonly units: bigint;
  /** True when the vault's registry didn't know the token and was filled from chain first. */
  readonly registryBackfilled: boolean;
}

type RegistryRpc = Pick<SprClient, "solanaRpc" | "commitment">;

export async function deliveredToVault(view: VaultView, client: RegistryRpc, delivery: DeliveryInstruction, mint: string): Promise<Result<DeliveryRead>> {
  const preview = previewOf(decodeTransact(delivery.data), delivery.accounts, 0n);
  const copy = deserializeWallet(serializeWallet(view.wallet));
  const before = balanceOf(copy, address(mint));
  let report = await decryptTransactions({ wallet: copy, keys: view.keys, transactions: [preview] });
  let registryBackfilled = false;
  if (report.unknownAssetIds.length > 0 || report.unknownAssetFields.length > 0) {
    registryBackfilled = (await backfillAssetRegistry(copy, { solanaRpc: client.solanaRpc, commitment: client.commitment })) > 0;
    report = await decryptTransactions({ wallet: copy, keys: view.keys, transactions: [preview] });
  }
  if (report.unknownAssetIds.length > 0 || report.unknownAssetFields.length > 0) {
    return refuse("SETTLEMENT_TX_MISMATCH", `the delivery's token isn't registered with the Rings pool (asset ids ${report.unknownAssetIds.join(", ")})`);
  }
  return accept({ units: balanceOf(copy, address(mint)) - before, registryBackfilled });
}
