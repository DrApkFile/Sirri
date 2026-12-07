// Records the devnet club run (docs/LIVE_RUN.md) as evidence/g1-devnet-club-run.json.
//   npm run record:run -- create=<sig> setup-propose=<sig> [setup-approve=<sig>] setup-execute=<sig> \
//     [topup=<sig> ...] contribute=<sig> contribute=<sig> buy-propose=<sig> [buy-propose=<sig>] \
//     [buy-approve=<sig> ...] [table-create=<sig>] settle=<sig> [--mint <asset mint>]
// (dealer-first fallback: deliver=<sig> pay-execute=<sig> in place of settle.)
// Every signature is checked on chain. Each contribution and the settlement go through A09
// (scripts/verify-privacy.ts). The settlement's size, compute and lookup table are read too:
// the table must belong to the dealer and list no mint (D7). Written by this script only.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { AddressLookupTableAccount } from "@solana/web3.js";
import { z } from "zod";
import { TEST_MIRRORS } from "../src/lib/dealer/inventory";
import { PRIVATE_LEGS, RUN_STEPS, parseRunArgs, runVerdict, tableCheck, type OnChain, type PrivacyVerdict, type RunEntry, type TableRead } from "./lib/runRecord";

const WSOL = "So11111111111111111111111111111111111111112";
/** Rings files SOL under the System program's address; it may run, but never sit in the club's table. */
const SYSTEM_PROGRAM = "11111111111111111111111111111111";
const OUT = "evidence/g1-devnet-club-run.json";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const network = process.env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK === "mainnet" ? "mainnet" : "devnet";
const key = process.env.HELIUS_API_KEY;
if (key === undefined || key === "") {
  console.error("HELIUS_API_KEY is missing (.env.local).");
  process.exit(2);
}

const argv = process.argv.slice(2);
const mintAt = argv.indexOf("--mint");
const extraMint = mintAt >= 0 ? argv[mintAt + 1] : undefined;
const stepArgs = mintAt >= 0 ? argv.filter((_, i) => i !== mintAt && i !== mintAt + 1) : argv;
const parsed = parseRunArgs(stepArgs);
if (!parsed.ok || (mintAt >= 0 && extraMint === undefined)) {
  console.error(["Can't record the run:", ...(parsed.ok ? ["--mint needs a value"] : parsed.problems)].join("\n  - "));
  const label = (s: (typeof RUN_STEPS)[number]) => ("path" in s ? (s.path === "atomic" ? " (the buy)" : " (fallback, with the other)") : s.min === 0 ? " (optional)" : s.min > 1 ? ` (${s.min}+)` : "");
  console.error(`\nSteps: ${RUN_STEPS.map((s) => `${s.step}${label(s)}`).join(", ")}`);
  process.exit(2);
}
/** Mints A09 looks for in every private leg: none may be named. */
const mints = [...new Set([...TEST_MIRRORS.map((m) => m.devnetMint), WSOL, ...(extraMint === undefined ? [] : [extraMint])])];

const rpcUrl = `https://${network}.helius-rpc.com/?api-key=${key}`;
async function rpc(method: string, params: unknown[]): Promise<unknown> {
  const res = await fetch(rpcUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  return res.json();
}

const Reply = z.object({
  result: z.object({ slot: z.number(), blockTime: z.number().nullable(), meta: z.object({ err: z.unknown() }) }).nullable(),
});

async function onChain(signature: string): Promise<OnChain> {
  const reply = Reply.safeParse(await rpc("getTransaction", [signature, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 1 }]));
  if (!reply.success || reply.data.result === null) return { kind: "not_found" };
  const r = reply.data.result;
  return r.meta.err === null ? { kind: "landed", slot: r.slot, blockTime: r.blockTime } : { kind: "failed", slot: r.slot, error: JSON.stringify(r.meta.err) };
}

function privacyOf(signature: string): PrivacyVerdict {
  spawnSync("npx", ["tsx", "scripts/verify-privacy.ts", signature, ...mints], { stdio: "inherit", env: process.env });
  const file = `evidence/a09-${signature.slice(0, 12)}.json`;
  if (!existsSync(file)) return "UNKNOWN";
  const verdict: unknown = (JSON.parse(readFileSync(file, "utf8")) as { verdict?: unknown }).verdict;
  return verdict === "PASS" || verdict === "FAIL" ? verdict : "UNKNOWN";
}

const SettleJson = z.object({
  result: z
    .object({
      transaction: z.object({
        message: z.object({
          header: z.object({ numRequiredSignatures: z.number() }),
          accountKeys: z.array(z.string()),
          addressTableLookups: z.array(z.object({ accountKey: z.string() })).optional(),
        }),
      }),
      meta: z.object({ computeUnitsConsumed: z.number().optional() }),
      version: z.union([z.literal("legacy"), z.number()]),
    })
    .nullable(),
});
const SettleWire = z.object({ result: z.object({ transaction: z.tuple([z.string(), z.literal("base64")]) }).nullable() });
const TableAccount = z.object({ result: z.object({ value: z.object({ data: z.tuple([z.string(), z.literal("base64")]) }).nullable() }) });

/** D7 facts about the settlement: version, signers, size, compute, and its lookup tables. */
async function inspectSettlement(signature: string) {
  const json = SettleJson.safeParse(await rpc("getTransaction", [signature, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 1 }]));
  const wire = SettleWire.safeParse(await rpc("getTransaction", [signature, { encoding: "base64", commitment: "confirmed", maxSupportedTransactionVersion: 1 }]));
  if (!json.success || json.data.result === null) return { readable: false as const, table: tableCheck(null, "", []) };
  const r = json.data.result;
  const signers = r.transaction.message.accountKeys.slice(0, r.transaction.message.header.numRequiredSignatures);
  const feePayer = signers[0];
  const dealer = signers[1];
  let tables: TableRead[] | null = [];
  for (const { accountKey } of r.transaction.message.addressTableLookups ?? []) {
    const acc = TableAccount.safeParse(await rpc("getAccountInfo", [accountKey, { encoding: "base64", commitment: "confirmed" }]));
    if (!acc.success || acc.data.result.value === null) {
      tables = null;
      break;
    }
    const state = AddressLookupTableAccount.deserialize(Buffer.from(acc.data.result.value.data[0], "base64"));
    tables.push({ address: accountKey, authority: state.authority?.toBase58() ?? null, addresses: state.addresses.map((a) => a.toBase58()) });
  }
  const neverListed = [...mints, SYSTEM_PROGRAM];
  const table = signers.length === 2 && dealer !== undefined ? tableCheck(tables, dealer, neverListed) : { verdict: "FAIL" as const, problems: [`expected 2 signers (member, dealer), got ${signers.length}`] };
  return {
    readable: true as const,
    version: r.version,
    feePayer,
    dealer,
    sizeBytes: wire.success && wire.data.result !== null ? Buffer.from(wire.data.result.transaction[0], "base64").length : null,
    computeUnits: r.meta.computeUnitsConsumed ?? null,
    tables,
    table,
  };
}

function commitOf(): string {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return "unknown (not a git checkout)";
  }
}

const explorer = (sig: string) => `https://solscan.io/tx/${sig}${network === "devnet" ? "?cluster=devnet" : ""}`;
const steps: (RunEntry & { chain: OnChain; solscan: string; a09?: PrivacyVerdict })[] = [];
for (const entry of parsed.entries) {
  const chain = await onChain(entry.signature);
  const a09 = PRIVATE_LEGS.includes(entry.step) ? privacyOf(entry.signature) : undefined;
  steps.push({ ...entry, chain, solscan: explorer(entry.signature), ...(a09 === undefined ? {} : { a09 }) });
  console.log(`${entry.step}: ${chain.kind}${a09 === undefined ? "" : `, A09 ${a09}`}`);
}

const settleEntry = parsed.entries.find((e) => e.step === "settle");
const settlement = settleEntry === undefined ? undefined : await inspectSettlement(settleEntry.signature);
if (settlement !== undefined) {
  if (settlement.readable) {
    console.log(`settle: version ${settlement.version}, ${settlement.sizeBytes ?? "?"} of 1232 B, ${settlement.computeUnits ?? "?"} CU, fee payer ${settlement.feePayer}, dealer ${settlement.dealer}`);
    for (const t of settlement.tables ?? []) console.log(`  table ${t.address}: authority ${t.authority ?? "none"}, ${t.addresses.length} addresses`);
  }
  console.log(`settle: lookup table ${settlement.table.verdict}${settlement.table.problems.length === 0 ? " (the dealer's, no mint listed)" : `\n  - ${settlement.table.problems.join("\n  - ")}`}`);
}

const verdict = runVerdict(
  steps.map((s) => s.chain),
  [...steps.flatMap((s) => (s.a09 === undefined ? [] : [s.a09])), ...(settlement === undefined ? [] : [settlement.table.verdict])],
);
const record = {
  test: "g1-devnet-club-run",
  class: `real (${network})`,
  network,
  verdict,
  commit: commitOf(),
  recordedAt: new Date().toISOString(),
  path: settleEntry === undefined ? "dealer-first fallback" : "atomic (D7)",
  mintsLookedFor: mints,
  steps,
  ...(settlement === undefined ? {} : { settlement }),
};
mkdirSync("evidence", { recursive: true });
writeFileSync(OUT, JSON.stringify(record, null, 2));
console.log(`\n${verdict}: ${OUT}`);
process.exit(verdict === "PASS" ? 0 : 1);
