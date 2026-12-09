// Records the devnet club run (docs/LIVE_RUN.md) as evidence/g1-devnet-club-run.json.
//   npm run record:run -- create=<sig> setup-propose=<sig> [setup-approve=<sig>] setup-execute=<sig> \
//     [topup=<sig> ...] contribute=<sig> contribute=<sig> buy-propose=<sig> [buy-propose=<sig>] \
//     [buy-approve=<sig> ...] [table-create=<sig>] settle=<sig> [--mint <asset mint>] [--out <file>]
// (--out: another evidence file, for a run other than live run 3; default as above.)
// (dealer-first fallback: deliver=<sig> pay-execute=<sig> in place of settle.)
// Every signature is checked on chain. Each contribution and the settlement go through A09
// (scripts/verify-privacy.ts). The settlement's size, compute and lookup table are read too:
// the table must belong to the dealer and list no mint (D7). Every private leg's public SOL
// changes are explained by fixed fees or flagged as possibly trade-dependent. Written by this script only.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { AddressLookupTableAccount } from "@solana/web3.js";
import { z } from "zod";
import { TEST_MIRRORS } from "../src/lib/dealer/inventory";
import { SYSTEM_PROGRAM, chainFromEnv, explorer as explorerOn, feePerNote as readFeePerNote, makeRpc, onChain as readOnChain, privacyOf as runA09, solOf as readSol } from "./lib/chain";
import { PRIVATE_LEGS, RUN_STEPS, parseRunArgs, runVerdict, tableCheck, type OnChain, type PrivacyVerdict, type RunEntry, type SolReport, type TableRead } from "./lib/runRecord";

const WSOL = "So11111111111111111111111111111111111111112";
const { network, rpcUrl } = chainFromEnv();

const allArgs = process.argv.slice(2);
const outAt = allArgs.indexOf("--out");
const OUT = outAt >= 0 ? allArgs[outAt + 1] : "evidence/g1-devnet-club-run.json";
if (OUT === undefined || !OUT.startsWith("evidence/") || !OUT.endsWith(".json")) {
  console.error("--out needs a file under evidence/ ending in .json");
  process.exit(2);
}
const argv = outAt >= 0 ? allArgs.filter((_, i) => i !== outAt && i !== outAt + 1) : allArgs;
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

const rpc = makeRpc(rpcUrl);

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

const explorer = (sig: string) => explorerOn(network, sig);
const onChain = (sig: string) => readOnChain(rpc, sig);
const privacyOf = (sig: string) => runA09(sig, mints);
const solOf = (sig: string, perNote: bigint | null) => readSol(rpc, sig, perNote);
const perNote = await readFeePerNote(rpc);
const steps: (RunEntry & { chain: OnChain; solscan: string; a09?: PrivacyVerdict; publicSol?: SolReport })[] = [];
for (const entry of parsed.entries) {
  const chain = await onChain(entry.signature);
  const isPrivate = PRIVATE_LEGS.includes(entry.step);
  const a09 = isPrivate ? privacyOf(entry.signature) : undefined;
  const publicSol = isPrivate ? await solOf(entry.signature, perNote) : undefined;
  steps.push({ ...entry, chain, solscan: explorer(entry.signature), ...(a09 === undefined ? {} : { a09 }), ...(publicSol === undefined ? {} : { publicSol }) });
  console.log(`${entry.step}: ${chain.kind}${a09 === undefined ? "" : `, A09 ${a09}`}${publicSol === undefined ? "" : `, public SOL ${publicSol.verdict}`}`);
  for (const c of publicSol?.changes ?? []) console.log(`  ${c.account}: ${c.change} lamports (${c.role}${c.fixed ? "" : ", COULD VARY WITH THE TRADE"})`);
  for (const p of publicSol?.problems ?? []) console.log(`  ! ${p}`);
  for (const n of publicSol?.notes ?? []) console.log(`  note: ${n}`);
}
/** Every record account Rings created in the run got the same amount (it doesn't scale with the trade). */
const recordAmounts = new Set(steps.flatMap((s) => (s.publicSol?.changes ?? []).filter((c) => c.role === "rings record").map((c) => c.change)));
const recordsConsistent: PrivacyVerdict = recordAmounts.size <= 1 ? "PASS" : "FAIL";
if (recordsConsistent === "FAIL") console.log(`! Rings record accounts were funded with different amounts across the run: ${[...recordAmounts].join(", ")}`);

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
  [
    ...steps.flatMap((s) => (s.a09 === undefined ? [] : [s.a09])),
    ...steps.flatMap((s) => (s.publicSol === undefined ? [] : [s.publicSol.verdict])),
    recordsConsistent,
    ...(settlement === undefined ? [] : [settlement.table.verdict]),
  ],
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
  ringsFeePerNote: perNote === null ? null : perNote.toString(),
  steps,
  ...(settlement === undefined ? {} : { settlement }),
};
mkdirSync("evidence", { recursive: true });
writeFileSync(OUT, JSON.stringify(record, null, 2));
console.log(`\n${verdict}: ${OUT}`);
process.exit(verdict === "PASS" ? 0 : 1);
