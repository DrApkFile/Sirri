// Read-only pre-flight for the live run: is the dealer in DEALER_SECRET ready to deliver?
//   npm run dealer:check
// Prints its public address, public SOL (fees), registry status, and private balances.
// Never prints the secret.
import { existsSync } from "node:fs";
import { z } from "zod";
import { address, createKeyPairSignerFromPrivateKeyBytes } from "@solana/kit";
import { SOL_MINT, Wallet, initializePoseidon, syncWallet } from "@heliuslabs/spr";
import { LocalKeys, SignedTeePolicy, SprClient } from "@heliuslabs/spr/client";
import { ShieldedKeypair, SigningKey, bytes32 } from "@heliuslabs/spr/keypair";
import { isWalletRegistered } from "@heliuslabs/spr/wallet";
import { TEST_MIRRORS } from "../src/lib/dealer/inventory";
import { balanceOf, PATIENT_POLL } from "../src/lib/rings/vault";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const network = process.env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK === "mainnet" ? "mainnet" : "devnet";
const key = process.env.HELIUS_API_KEY;
const secret = z.array(z.number().int().min(0).max(255)).length(64).safeParse(JSON.parse(process.env.DEALER_SECRET ?? "null"));
if (key === undefined || key === "" || !secret.success) {
  console.error("Needs HELIUS_API_KEY and DEALER_SECRET (64-number JSON array) in .env.local.");
  process.exit(2);
}

await initializePoseidon();
const seed = Uint8Array.from(secret.data.slice(0, 32));
const client = new SprClient({ solanaRpcUrl: `https://${network}.helius-rpc.com/?api-key=${key}`, proofDataSource: "prover", proverTee: SignedTeePolicy.forNetwork(network) });
const signer = await createKeyPairSignerFromPrivateKeyBytes(seed.slice());
const shielded = ShieldedKeypair.fromKeypair(SigningKey.fromEd25519Bytes(bytes32(seed.slice())));
const wallet = new Wallet({ identity: shielded.shieldedAddress() });

const publicLamports = await client.getBalance(signer.address);
const registered = await isWalletRegistered({ rpc: client, owner: signer.address });
await syncWallet({ client, wallet, keys: LocalKeys.fromKeypair(shielded, client.proofService), config: { retry: PATIENT_POLL } });

const lines = [
  `network            ${network}`,
  `dealer address     ${signer.address}`,
  `public SOL (fees)  ${publicLamports} lamports`,
  `registered         ${registered ? "yes" : "NO: the dealer can't be paid privately"}`,
  `private SOL        ${balanceOf(wallet, SOL_MINT)} lamports`,
  ...TEST_MIRRORS.map((m) => `private ${m.symbol.padEnd(10)} ${balanceOf(wallet, address(m.devnetMint))} base units (${m.decimals} decimals, test mirror)`),
];
console.log(lines.join("\n"));
