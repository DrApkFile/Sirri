// Read-only: the dealer in DEALER_SECRET, its public SOL (fees, tables), registry status and
// private balances. Used by `npm run dealer:check` and the seed:demo dry run. Never prints the secret.
import { z } from "zod";
import { address, createKeyPairSignerFromPrivateKeyBytes } from "@solana/kit";
import { SOL_MINT, Wallet, initializePoseidon, syncWallet } from "@heliuslabs/spr";
import { LocalKeys, SignedTeePolicy, SprClient } from "@heliuslabs/spr/client";
import { ShieldedKeypair, SigningKey, bytes32 } from "@heliuslabs/spr/keypair";
import { isWalletRegistered } from "@heliuslabs/spr/wallet";
import { TEST_MIRRORS } from "../../src/lib/dealer/inventory";
import { balanceOf, PATIENT_POLL } from "../../src/lib/rings/vault";

export interface DealerState {
  readonly network: "devnet" | "mainnet";
  readonly address: string;
  readonly publicLamports: bigint;
  readonly registered: boolean;
  readonly privateLamports: bigint;
  /** Private balance per test mirror, by devnet mint. */
  readonly privateUnits: ReadonlyMap<string, bigint>;
}

export async function readDealer(env: Record<string, string | undefined> = process.env): Promise<DealerState | { error: string }> {
  const network = env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK === "mainnet" ? "mainnet" : "devnet";
  const key = env.HELIUS_API_KEY;
  const secret = z.array(z.number().int().min(0).max(255)).length(64).safeParse(JSON.parse(env.DEALER_SECRET ?? "null"));
  if (key === undefined || key === "" || !secret.success) return { error: "needs HELIUS_API_KEY and DEALER_SECRET (64-number JSON array) in .env.local" };
  await initializePoseidon();
  const seed = Uint8Array.from(secret.data.slice(0, 32));
  const client = new SprClient({ solanaRpcUrl: `https://${network}.helius-rpc.com/?api-key=${key}`, proofDataSource: "prover", proverTee: SignedTeePolicy.forNetwork(network) });
  const signer = await createKeyPairSignerFromPrivateKeyBytes(seed.slice());
  const shielded = ShieldedKeypair.fromKeypair(SigningKey.fromEd25519Bytes(bytes32(seed.slice())));
  const wallet = new Wallet({ identity: shielded.shieldedAddress() });
  const publicLamports = await client.getBalance(signer.address);
  const registered = await isWalletRegistered({ rpc: client, owner: signer.address });
  await syncWallet({ client, wallet, keys: LocalKeys.fromKeypair(shielded, client.proofService), config: { retry: PATIENT_POLL } });
  return {
    network,
    address: signer.address,
    publicLamports: BigInt(publicLamports),
    registered,
    privateLamports: balanceOf(wallet, SOL_MINT),
    privateUnits: new Map(TEST_MIRRORS.map((m) => [m.devnetMint, balanceOf(wallet, address(m.devnetMint))])),
  };
}
