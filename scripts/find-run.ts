// Rebuilds a devnet club run's signatures for record:run, from the multisig's public history
// and the vault's private history, then prints a ready record:run command. Read-only.
//   npm run find:run -- "<invite link>" [--buy <n>]
// Quote the link: its #fragment holds the club key. The key is used here in memory only, to
// read the vault's private payments; it is never printed, logged or written to disk.
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import bs58 from "bs58";
import { z } from "zod";
import * as multisig from "@sqds/multisig";
import { Connection, PublicKey } from "@solana/web3.js";
import { SignedTeePolicy, SprClient } from "@heliuslabs/spr/client";
import { parseInvite } from "../src/lib/club/invite";
import { SOL_MINT, syncVault, vaultView } from "../src/lib/rings/vault";
import { RINGS_SHIELDED_POOL } from "../src/lib/squads/inspect";
import { assembleRun, recordCommand, squadsKind, type TxSummary } from "./lib/findRun";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const { values, positionals } = parseArgs({ allowPositionals: true, options: { buy: { type: "string" } } });
const [link] = positionals;
const key = process.env.HELIUS_API_KEY;
if (link === undefined || key === undefined || key === "") {
  console.error('Usage: npm run find:run -- "<invite link>" [--buy <n>]   (quote the link; needs HELIUS_API_KEY in .env.local)');
  process.exit(2);
}
let url: URL;
try {
  url = new URL(link);
} catch {
  console.error("That isn't a link. Paste the whole invite link, in quotes.");
  process.exit(2);
}
const path = /^\/join\/([1-9A-HJ-NP-Za-km-z]{32,44})$/.exec(url.pathname);
const invite = path?.[1] === undefined ? undefined : parseInvite(path[1], url.hash);
if (invite === undefined || !invite.ok) {
  console.error(`Not a Sirri invite link: ${invite === undefined ? "expected /join/<club>#k=…" : invite.detail}`);
  process.exit(2);
}
const { multisig: club, seed } = invite.value;

const network = process.env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK === "mainnet" ? "mainnet" : "devnet";
const rpcUrl = `https://${network}.helius-rpc.com/?api-key=${key}`;
const connection = new Connection(rpcUrl, "confirmed");
const SQUADS = multisig.PROGRAM_ID.toBase58();

async function rpc(method: string, params: unknown[]): Promise<unknown> {
  const res = await fetch(rpcUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  return res.json();
}

/** Every signature that names `address`, newest first, back to `untilSlot`. */
async function signaturesFor(address: string, untilSlot = 0): Promise<{ signature: string; slot: number }[]> {
  const out: { signature: string; slot: number }[] = [];
  let before: string | undefined;
  for (;;) {
    const page = await connection.getSignaturesForAddress(new PublicKey(address), { limit: 1000, ...(before === undefined ? {} : { before }) }, "confirmed");
    for (const s of page) {
      if (s.slot < untilSlot) return out;
      out.push({ signature: s.signature, slot: s.slot });
    }
    if (page.length < 1000) return out;
    before = page[page.length - 1]?.signature;
  }
}

const TxJson = z.object({
  result: z
    .object({
      slot: z.number(),
      meta: z.object({ err: z.unknown(), loadedAddresses: z.object({ writable: z.array(z.string()), readonly: z.array(z.string()) }).optional() }),
      transaction: z.object({
        message: z.object({
          accountKeys: z.array(z.string()),
          instructions: z.array(z.object({ programIdIndex: z.number(), data: z.string() })),
          addressTableLookups: z.array(z.object({ accountKey: z.string() })).optional(),
        }),
      }),
    })
    .nullable(),
});

const summaries = new Map<string, TxSummary & { tables: readonly string[] }>();
async function summary(signature: string): Promise<(TxSummary & { tables: readonly string[] }) | undefined> {
  const cached = summaries.get(signature);
  if (cached !== undefined) return cached;
  const reply = TxJson.safeParse(await rpc("getTransaction", [signature, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 1 }]));
  if (!reply.success || reply.data.result === null) return undefined;
  const r = reply.data.result;
  const keys = r.transaction.message.accountKeys;
  const accounts = [...keys, ...(r.meta.loadedAddresses?.writable ?? []), ...(r.meta.loadedAddresses?.readonly ?? [])];
  const top = r.transaction.message.instructions.map((ix) => ({ program: accounts[ix.programIdIndex], data: bs58.decode(ix.data) }));
  const s = {
    signature,
    slot: r.slot,
    failed: r.meta.err !== null,
    feePayer: keys[0] ?? "",
    accounts,
    squads: top.filter((i) => i.program === SQUADS).map((i) => squadsKind(i.data)),
    topLevelRings: top.some((i) => i.program === RINGS_SHIELDED_POOL),
    tables: (r.transaction.message.addressTableLookups ?? []).map((l) => l.accountKey),
  };
  summaries.set(signature, s);
  return s;
}

console.log(`Club ${club} on ${network}. Reading its public history…`);
const multisigPda = new PublicKey(club);
const ms = await multisig.accounts.Multisig.fromAccountAddress(connection, multisigPda);
const last = BigInt(ms.transactionIndex.toString());
const members = ms.members.map((m) => m.key.toBase58());
const indexOf = new Map<string, bigint>();
for (let i = 1n; i <= last; i++) {
  indexOf.set(multisig.getProposalPda({ multisigPda, transactionIndex: i })[0].toBase58(), i);
  indexOf.set(multisig.getTransactionPda({ multisigPda, index: i })[0].toBase58(), i);
}
const clubSigs = new Set<string>();
for (const address of [club, ...indexOf.keys()]) for (const s of await signaturesFor(address)) clubSigs.add(s.signature);
const clubTxs: TxSummary[] = [];
for (const sig of clubSigs) {
  const s = await summary(sig);
  if (s !== undefined && (s.squads.length > 0 || s.topLevelRings)) clubTxs.push(s);
}
const createSlot = clubTxs.find((t) => t.squads.includes("create-multisig"))?.slot ?? 0;

console.log("Reading the vault's private payments with the club key (kept in memory)…");
const [vaultPda] = multisig.getVaultPda({ multisigPda, index: 0 });
const client = new SprClient({ solanaRpcUrl: rpcUrl, proofDataSource: "prover", proverTee: SignedTeePolicy.forNetwork(network) });
const view = await vaultView(client, vaultPda.toBase58(), seed);
seed.fill(0); // the key isn't needed past this point
await syncVault(client, view);
const bySig = new Map<string, number>();
for (const t of view.wallet.privateTransactions()) {
  if (t.direction === "inbound" && t.kind === "privateTransfer" && t.asset === SOL_MINT) bySig.set(t.id.signature, Number(t.id.slot));
}
const contributions = [...bySig].map(([signature, slot]) => ({ signature, slot }));

console.log("Looking for members' public top-ups into their private accounts…");
const topups: { signature: string; slot: number }[] = [];
for (const member of members) {
  for (const s of await signaturesFor(member, createSlot)) {
    const t = await summary(s.signature);
    if (t !== undefined && !t.failed && t.feePayer === member && t.topLevelRings && t.squads.length === 0) topups.push({ signature: t.signature, slot: t.slot });
  }
}

const found = assembleRun({ clubTxs, indexOf, contributions, topups, tableCreate: undefined, buy: values.buy === undefined ? undefined : BigInt(values.buy) });
let tableCreate: { signature: string; slot: number } | undefined;
if (found.ok) {
  const settle = found.entries.find((e) => e.step === "settle");
  const tables = settle === undefined ? [] : (summaries.get(settle.signature)?.tables ?? []);
  for (const table of tables) {
    const oldest = (await signaturesFor(table)).at(-1);
    if (oldest !== undefined && oldest.slot >= createSlot) tableCreate = oldest;
  }
}
const run = tableCreate === undefined ? found : assembleRun({ clubTxs, indexOf, contributions, topups, tableCreate, buy: found.ok ? found.buy : undefined });
for (const n of run.notes) console.log(`note: ${n}`);
if (!run.ok) {
  console.error(["Can't build a complete run:", ...run.problems].join("\n  - "));
  process.exit(1);
}
console.log(`\nBuy #${run.buy}: ${run.entries.length} signatures (top-ups are members' private-account deposits in the run's window; check they belong to it).\n`);
console.log(recordCommand(run.entries));
