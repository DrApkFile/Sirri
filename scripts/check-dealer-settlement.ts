// Asks the running Sirri server's dealer for its settlement of one club buy and decodes it,
// to check the dealer side of A11 without the club key. Nothing is sent; the member never signs.
//   npm run check:dealer-settlement -- --multisig <addr> --index <n> --member <addr> [--expect <units>] [--base-url http://localhost:3000]
// Reads with the dealer's own keys (DEALER_SECRET): its outbound private transfer in the
// delivery (token, net amount, recipient's viewing key), compared with the vault's on-chain
// Rings registration, and the recipient output's view tag against the vault's.
// If the server still holds a live transaction for this buy it returns that one; otherwise the
// dealer builds, simulates and signs a fresh one (the stored one is replaced).
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { z } from "zod";
import * as multisig from "@sqds/multisig";
import { Connection, PublicKey, VersionedTransaction } from "@solana/web3.js";
import { address } from "@solana/kit";
import { SOL_MINT, Wallet, initializePoseidon, syncWallet } from "@heliuslabs/spr";
import { LocalKeys, SignedTeePolicy, SprClient } from "@heliuslabs/spr/client";
import { ShieldedKeypair, SigningKey, bytes32 } from "@heliuslabs/spr/keypair";
import { decryptTransactions, deserializeWallet, serializeWallet } from "@heliuslabs/spr/transaction";
import { fetchUserRecord, recipientConfidentialViewTag } from "@heliuslabs/spr/wallet";
import { checkSettlementTransaction } from "../src/lib/dealer/settleCheck";
import { TEST_MIRRORS } from "../src/lib/dealer/inventory";
import { previewOf } from "../src/lib/dealer/preview";
import { decodeTransact } from "../src/lib/rings/transactDecode";
import { PATIENT_POLL } from "../src/lib/rings/vault";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const { values } = parseArgs({
  options: { multisig: { type: "string" }, index: { type: "string" }, member: { type: "string" }, expect: { type: "string" }, "base-url": { type: "string" } },
});
const key = process.env.HELIUS_API_KEY;
const secret = z.array(z.number().int().min(0).max(255)).length(64).safeParse(JSON.parse(process.env.DEALER_SECRET ?? "null"));
if (values.multisig === undefined || values.index === undefined || values.member === undefined || key === undefined || key === "" || !secret.success) {
  console.error("Usage: npm run check:dealer-settlement -- --multisig <addr> --index <n> --member <addr> [--expect units] [--base-url url]. Needs HELIUS_API_KEY and DEALER_SECRET in .env.local.");
  process.exit(2);
}
const baseUrl = values["base-url"] ?? "http://localhost:3000";
const network = process.env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK === "mainnet" ? "mainnet" : "devnet";
const rpcUrl = `https://${network}.helius-rpc.com/?api-key=${key}`;
const connection = new Connection(rpcUrl, "confirmed");

const res = await fetch(`${baseUrl}/api/dealer/settle`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ multisig: values.multisig, transactionIndex: values.index, member: values.member }),
});
const body: unknown = await res.json();
const Reply = z.object({ transaction: z.string(), dealer: z.string(), reused: z.boolean(), simulation: z.string().optional() });
const reply = Reply.safeParse(body);
if (!res.ok || !reply.success) {
  console.log(`settle              HTTP ${res.status}: ${JSON.stringify(body)}`);
  process.exit(1);
}
const tx = VersionedTransaction.deserialize(Buffer.from(reply.data.transaction, "base64"));
console.log(`settle              ${reply.data.reused ? "the live transaction already issued" : "freshly built and signed"}${reply.data.simulation === undefined ? "" : `, simulated: ${reply.data.simulation}`}`);
console.log(`size                ${tx.serialize().length} B`);

const tables = [];
for (const lookup of tx.message.addressTableLookups) {
  const table = (await connection.getAddressLookupTable(lookup.accountKey, { commitment: "confirmed" })).value;
  if (table === null) throw new Error(`lookup table ${lookup.accountKey.toBase58()} isn't on chain`);
  tables.push(table);
}
const transactionIndex = BigInt(values.index);
const checked = await checkSettlementTransaction(tx, tables, {
  member: values.member,
  dealer: reply.data.dealer,
  multisig: values.multisig,
  transactionIndex,
  neverInTable: [SOL_MINT, ...TEST_MIRRORS.map((m) => m.devnetMint)],
});
if (!checked.ok) {
  console.log(`A11 check           REFUSED ${checked.code}: ${checked.detail}`);
  process.exit(1);
}
console.log(`A11 check           passed (table ${tables.map((t) => t.key.toBase58()).join(", ")})`);

const [vaultPda] = multisig.getVaultPda({ multisigPda: new PublicKey(values.multisig), index: 0 });
const vault = address(vaultPda.toBase58());
const decoded = decodeTransact(checked.value.delivery.data);
const preview = previewOf(decoded, checked.value.delivery.accounts, 0n);

await initializePoseidon();
const client = new SprClient({ solanaRpcUrl: rpcUrl, proofDataSource: "prover", proverTee: SignedTeePolicy.forNetwork(network) });
const shielded = ShieldedKeypair.fromKeypair(SigningKey.fromEd25519Bytes(bytes32(Uint8Array.from(secret.data.slice(0, 32)))));
const keys = LocalKeys.fromKeypair(shielded, client.proofService);
const wallet = new Wallet({ identity: shielded.shieldedAddress() });
await syncWallet({ client, wallet, keys, config: { retry: PATIENT_POLL } });
const copy = deserializeWallet(serializeWallet(wallet));
await decryptTransactions({ wallet: copy, keys, transactions: [preview] });
const rows = copy.privateTransactions().filter((r) => r.id.signature === preview.txSignature);

const record = await fetchUserRecord({ rpc: client, owner: vault });
const vaultTag = await recipientConfidentialViewTag({ rpc: client, recipient: vault });
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const tagged = preview.outputSlots.filter((s) => hex(s.viewTag) === hex(vaultTag)).length;

console.log(`club vault          ${vault} (${record === undefined ? "NOT registered" : "registered"})`);
console.log(`outputs to vault    ${tagged} of ${preview.outputSlots.length} carry the vault's view tag`);
let delivered: bigint | undefined;
for (const r of rows) {
  const mirror = TEST_MIRRORS.find((m) => m.devnetMint === r.asset);
  const toVault = record !== undefined && r.counterpartyViewingPublicKey !== undefined && hex(r.counterpartyViewingPublicKey.toBytes()) === hex(record.viewingPublicKey);
  console.log(`dealer's row        ${r.kind} ${r.direction}: ${r.amount} base units of ${mirror?.symbol ?? r.asset} to ${toVault ? "this club's vault" : "SOMEONE ELSE"}`);
  if (toVault && r.direction === "outbound" && r.kind === "privateTransfer") delivered = (delivered ?? 0n) + r.amount;
}
console.log(`delivered to vault  ${delivered ?? "nothing readable"}`);
if (values.expect !== undefined && delivered !== BigInt(values.expect)) {
  console.log(`expected            ${values.expect}: MISMATCH`);
  process.exit(1);
}
