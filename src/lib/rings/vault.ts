// The club vault's private balance (Helius Privacy Rings, @heliuslabs/spr 0.9.0-alpha).
// The Squads vault PDA owns the notes (ProgramOwner/ShieldedPda, marked @experimental
// upstream). The club key seed gives members the viewing key; spending needs Squads.
// Proven on devnet by spikes T1 and T6 (docs/REALITY_SPIKES.md).
import { type Address, address } from "@solana/kit";
import { SOL_MINT, Wallet, initializePoseidon, syncWallet } from "@heliuslabs/spr";
import { LocalKeys, type SprClient } from "@heliuslabs/spr/client";
import { ProgramOwner, ShieldedPda } from "@heliuslabs/spr/program";
import { ShieldedKeypair, SigningKey, bytes32 } from "@heliuslabs/spr/keypair";
import { buildTransferTransaction } from "@heliuslabs/spr/wallet";
import { solanaRingsClient } from "@gloamtrade/sdk/solana";

export { SOL_MINT };

/** Devnet indexer can lag: wait up to ~6 minutes instead of the SDK's ~50 s default. */
export const PATIENT_POLL = { numRetries: 40, delayMs: 1000n, maxDelayMs: 10000n } as const;

/** Browser: the Rings client behind Sirri's own Gloam-compatible endpoints (/api/solana/*). */
export function browserRingsClient(origin: string, network: "devnet" | "mainnet"): Promise<SprClient> {
  return solanaRingsClient({ network, baseUrl: origin });
}

export interface VaultView {
  readonly vault: Address;
  readonly shieldedAddress: ReturnType<ShieldedPda["shieldedAddress"]>;
  readonly keys: LocalKeys;
  readonly wallet: Wallet;
}

export async function vaultView(client: SprClient, vaultPda: string, clubSeed: Uint8Array): Promise<VaultView> {
  if (clubSeed.length !== 32) throw new RangeError("club key seed must be 32 bytes");
  await initializePoseidon(); // must run before any key derivation (KEYPAIR_POSEIDON otherwise)
  const vault = address(vaultPda);
  const viewing = ShieldedKeypair.fromKeypair(SigningKey.fromEd25519Bytes(bytes32(clubSeed.slice())));
  const shieldedAddress = ShieldedPda.withViewingKey(vault, ProgramOwner.nullifierKey(), viewing.viewingKey().clone()).shieldedAddress();
  const keys = LocalKeys.fromKeys(
    { address: shieldedAddress, viewingKeys: [viewing.viewingKey().clone()], nullifierKey: ProgramOwner.nullifierKey() },
    client.proofService,
  );
  return { vault, shieldedAddress, keys, wallet: new Wallet({ identity: shieldedAddress }) };
}

export async function syncVault(client: SprClient, view: VaultView, requireSlot?: bigint): Promise<void> {
  await syncWallet({
    client,
    wallet: view.wallet,
    keys: view.keys,
    config: { retry: PATIENT_POLL, ...(requireSlot === undefined ? {} : { requireSlot }) },
  });
}

/** Wallet.balance throws TRANSACTION_UNKNOWN_MINT until the wallet has seen that mint: that means 0. */
export function balanceOf(wallet: Wallet, mint: Address): bigint {
  try {
    return wallet.balance(mint).amount;
  } catch (e) {
    if (e !== null && typeof e === "object" && "code" in e && e.code === "TRANSACTION_UNKNOWN_MINT") return 0n;
    throw e;
  }
}

/**
 * The vault's private transfer, as a version-1 transaction whose instructions are then
 * wrapped in a Squads proposal (see `src/lib/squads/proposal.ts`). The proof is made now;
 * T1 showed it still executes after 917 s of approval delay.
 */
export async function buildVaultTransfer(
  client: SprClient,
  view: VaultView,
  recipient: string,
  amount: bigint,
  asset?: string,
): ReturnType<typeof buildTransferTransaction> {
  return buildTransferTransaction({
    client,
    wallet: view.wallet,
    keys: view.keys,
    feePayer: view.vault,
    recipient: address(recipient),
    amount,
    ...(asset === undefined ? {} : { asset: address(asset) }),
  });
}
