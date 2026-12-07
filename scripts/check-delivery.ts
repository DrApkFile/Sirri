// Runs the browser's pre-sign delivery check (A11 + the club-side decrypt) on a landed
// settlement, to tell a wrong delivery from a wrong check. Read-only: nothing is signed or sent.
//   npm run check:delivery -- <signature> [--state <spike state.json>] [--index <n>] [--expect <units>] [--allow-in-table <addr>]
// --allow-in-table lifts the "never in a lookup table" rule for one address, and says so: T9b's
// spike table lists the System program (the SDK's SOL_MINT), which the app's tables never do.
// The club seed and vault come from the spike state (default ~/Downloads/sirri-spikes/evidence/state.json).
// The vault's wallet is a fresh one, as for a club that has never held the token: the check
// must still read the exact units the transaction delivered.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import * as multisig from "@sqds/multisig";
import { Connection, PublicKey, VersionedTransaction } from "@solana/web3.js";
import { SignedTeePolicy, SprClient } from "@heliuslabs/spr/client";
import { checkSettlementTransaction } from "../src/lib/dealer/settleCheck";
import { TEST_MIRRORS } from "../src/lib/dealer/inventory";
import { deliveredToVault } from "../src/lib/club/delivery";
import { SOL_MINT, vaultView } from "../src/lib/rings/vault";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { "allow-in-table": { type: "string", multiple: true }, state: { type: "string" }, index: { type: "string" }, mint: { type: "string" }, expect: { type: "string" } },
});
const [signature] = positionals;
const key = process.env.HELIUS_API_KEY;
if (signature === undefined || key === undefined || key === "") {
  console.error("Usage: npm run check:delivery -- <signature> [--state path] [--index n] [--mint m] [--expect units] [--allow-in-table addr]. Needs HELIUS_API_KEY in .env.local.");
  process.exit(2);
}
const statePath = values.state ?? join(homedir(), "Downloads/sirri-spikes/evidence/state.json");
const State = z.object({ multisig: z.string(), vault: z.string(), clubViewingSeedHex: z.string().regex(/^[0-9a-f]{64}$/), testStockMint: z.string() });
const state = State.parse(JSON.parse(readFileSync(statePath, "utf8")));
const mint = values.mint ?? state.testStockMint;

const network = process.env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK === "mainnet" ? "mainnet" : "devnet";
const rpcUrl = `https://${network}.helius-rpc.com/?api-key=${key}`;
const connection = new Connection(rpcUrl, "confirmed");
const client = new SprClient({ solanaRpcUrl: rpcUrl, proofDataSource: "prover", proverTee: SignedTeePolicy.forNetwork(network) });

const res = await fetch(rpcUrl, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: [signature, { encoding: "base64", maxSupportedTransactionVersion: 0, commitment: "confirmed" }] }),
});
const Reply = z.object({ result: z.object({ transaction: z.tuple([z.string(), z.literal("base64")]) }).nullable() });
const reply = Reply.parse(await res.json());
if (reply.result === null) {
  console.error(`${signature} isn't on ${network}.`);
  process.exit(1);
}
const landed = VersionedTransaction.deserialize(Buffer.from(reply.result.transaction[0], "base64"));
// As the browser receives it: the member's slot still empty. The message (and the dealer's signature over it) is unchanged.
const asReceived = new VersionedTransaction(landed.message, [new Uint8Array(64), ...landed.signatures.slice(1)]);
const signers = landed.message.staticAccountKeys.slice(0, landed.message.header.numRequiredSignatures).map((k) => k.toBase58());
const [member, dealer] = signers;
if (member === undefined || dealer === undefined) throw new Error("expected two signers");

const multisigPda = new PublicKey(state.multisig);
let transactionIndex: bigint | undefined = values.index === undefined ? undefined : BigInt(values.index);
if (transactionIndex === undefined) {
  const keys = landed.message.staticAccountKeys.map((k) => k.toBase58());
  for (let i = 1n; i <= 256n && transactionIndex === undefined; i++) {
    if (keys.includes(multisig.getProposalPda({ multisigPda, transactionIndex: i })[0].toBase58())) transactionIndex = i;
  }
}
if (transactionIndex === undefined) throw new Error("couldn't find the proposal index; pass --index");

const allowed = new Set(values["allow-in-table"] ?? []);
const tables = [];
for (const lookup of landed.message.addressTableLookups) {
  const table = (await connection.getAddressLookupTable(lookup.accountKey, { commitment: "confirmed" })).value;
  if (table === null) throw new Error(`lookup table ${lookup.accountKey.toBase58()} isn't on chain`);
  tables.push(table);
}

const checked = await checkSettlementTransaction(asReceived, tables, {
  member,
  dealer,
  multisig: state.multisig,
  transactionIndex,
  neverInTable: [SOL_MINT, ...TEST_MIRRORS.map((m) => m.devnetMint)].filter((a) => !allowed.has(a)),
});
console.log(`transaction        ${signature}`);
console.log(`member / dealer    ${member} / ${dealer}`);
console.log(`proposal           #${transactionIndex} of ${state.multisig}`);
if (allowed.size > 0) console.log(`ALLOWED IN TABLE   ${[...allowed].join(", ")} (reproduction only; the app refuses these)`);
console.log(`tables             ${tables.map((t) => `${t.key.toBase58()} (${t.state.addresses.length})`).join(", ")}`);
if (!checked.ok) {
  console.log(`A11 check          REFUSED ${checked.code}: ${checked.detail}`);
  process.exit(1);
}
console.log(`A11 check          passed`);
console.log(`delivery accounts  ${checked.value.delivery.accounts.length} (${checked.value.delivery.accounts.includes(state.vault) ? "vault named" : "vault not named"})`);

const view = await vaultView(client, state.vault, Buffer.from(state.clubViewingSeedHex, "hex"));
const read = await deliveredToVault(view, client, checked.value.delivery, mint);
if (!read.ok) {
  console.log(`delivered          REFUSED ${read.code}: ${read.detail}`);
  process.exit(1);
}
console.log(`registry           ${read.value.registryBackfilled ? "didn't know the token; filled from chain" : "already knew the token"}`);
console.log(`delivered          ${read.value.units} base units of ${mint}`);
if (values.expect !== undefined && read.value.units !== BigInt(values.expect)) {
  console.log(`expected           ${values.expect}: MISMATCH`);
  process.exit(1);
}
