// Records a live cash-out (docs/LIVE_RUN.md §8) as evidence/cashout-devnet-run.json.
//   npm run record:cashout -- --multisig <club> propose=<sig> [approve=<sig> ...] payout=<sig>
// Every signature is checked on chain and must be a Squads call on that club. The payout (the
// vault's private SOL payment, inside the Squads execute) goes through A09 (verify:privacy) and
// the public-SOL check: every public SOL change must be a fixed fee, never the amount paid out.
// Read-only: no key, nothing signed or sent. Written by this script only.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { TEST_MIRRORS } from "../src/lib/dealer/inventory";
import { SQUADS_PROGRAM_ID } from "../src/lib/squads/instructions";
import { RINGS_SHIELDED_POOL } from "../src/lib/squads/inspect";
import { chainFromEnv, explorer, feePerNote, makeRpc, onChainWithAccounts, privacyOf, solOf } from "./lib/chain";
import { CASHOUT_STEPS, parseCashOutArgs, stepShape } from "./lib/cashOutRecord";
import { runVerdict, type OnChain, type PrivacyVerdict, type SolReport } from "./lib/runRecord";

const WSOL = "So11111111111111111111111111111111111111112";
const OUT = "evidence/cashout-devnet-run.json";

const { network, rpcUrl } = chainFromEnv();
const parsed = parseCashOutArgs(process.argv.slice(2));
if (!parsed.ok) {
  console.error(["Can't record the cash-out:", ...parsed.problems].join("\n  - "));
  console.error(`\nUsage: npm run record:cashout -- --multisig <club> ${CASHOUT_STEPS.map((s) => (s.min === 0 ? `[${s.step}=<sig> ...]` : `${s.step}=<sig>`)).join(" ")}`);
  process.exit(2);
}
const rpc = makeRpc(rpcUrl);
const mints = [...new Set([...TEST_MIRRORS.map((m) => m.devnetMint), WSOL])];
const programs = { squads: SQUADS_PROGRAM_ID.toBase58(), rings: RINGS_SHIELDED_POOL };
const perNote = await feePerNote(rpc);

const steps: { step: string; signature: string; chain: OnChain; solscan: string; shape: PrivacyVerdict; shapeProblems: readonly string[]; a09?: PrivacyVerdict; publicSol?: SolReport }[] = [];
for (const entry of parsed.entries) {
  const { chain, accounts } = await onChainWithAccounts(rpc, entry.signature);
  const shape = stepShape(entry.step, chain.kind === "not_found" ? null : accounts, parsed.multisig, programs);
  const isPrivate = CASHOUT_STEPS.find((s) => s.step === entry.step)?.private === true;
  const a09 = isPrivate ? privacyOf(entry.signature, mints) : undefined;
  const publicSol = isPrivate ? await solOf(rpc, entry.signature, perNote) : undefined;
  steps.push({ ...entry, chain, solscan: explorer(network, entry.signature), shape: shape.verdict, shapeProblems: shape.problems, ...(a09 === undefined ? {} : { a09 }), ...(publicSol === undefined ? {} : { publicSol }) });
  console.log(`${entry.step}: ${chain.kind}, Squads call on the club ${shape.verdict}${a09 === undefined ? "" : `, A09 ${a09}`}${publicSol === undefined ? "" : `, public SOL ${publicSol.verdict}`}`);
  for (const p of shape.problems) console.log(`  ! ${p}`);
  for (const c of publicSol?.changes ?? []) console.log(`  ${c.account}: ${c.change} lamports (${c.role}${c.fixed ? "" : ", COULD VARY WITH THE AMOUNT"})`);
  for (const p of publicSol?.problems ?? []) console.log(`  ! ${p}`);
}

const verdict = runVerdict(
  steps.map((s) => s.chain),
  steps.flatMap((s) => [s.shape, ...(s.a09 === undefined ? [] : [s.a09]), ...(s.publicSol === undefined ? [] : [s.publicSol.verdict])]),
);
function commitOf(): string {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return "unknown (not a git checkout)";
  }
}
const record = {
  test: "cashout-devnet-run",
  class: `real (${network})`,
  network,
  verdict,
  commit: commitOf(),
  recordedAt: new Date().toISOString(),
  multisig: parsed.multisig,
  mintsLookedFor: mints,
  ringsFeePerNote: perNote === null ? null : perNote.toString(),
  steps,
};
mkdirSync("evidence", { recursive: true });
writeFileSync(OUT, JSON.stringify(record, null, 2));
console.log(`\n${verdict}: ${OUT}`);
process.exit(verdict === "PASS" ? 0 : 1);
