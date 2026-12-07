// Records the devnet club run (docs/LIVE_RUN.md) as evidence/g1-devnet-club-run.json.
//   npm run record:run -- create=<sig> setup-propose=<sig> setup-execute=<sig> contribute=<sig> \
//     pay-propose=<sig> [pay-approve=<sig> ...] deliver=<sig> pay-execute=<sig> [--mint <tSPYx mint>]
// Every signature is checked on chain; the two private buy legs also go through A09
// (scripts/verify-privacy.ts). The file is written by this script only, never by hand.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { PRIVATE_LEGS, RUN_STEPS, parseRunArgs, runVerdict, type OnChain, type PrivacyVerdict, type RunEntry } from "./lib/runRecord";

const TSPYX_DEVNET = "DHtPJRHBmhujzbtaE623hamHHHQAGTvR4zj6761gPX1a";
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
const mint = mintAt >= 0 ? argv[mintAt + 1] : TSPYX_DEVNET;
const stepArgs = mintAt >= 0 ? argv.filter((_, i) => i !== mintAt && i !== mintAt + 1) : argv;
const parsed = parseRunArgs(stepArgs);
if (!parsed.ok || mint === undefined) {
  console.error(["Can't record the run:", ...(parsed.ok ? ["--mint needs a value"] : parsed.problems)].join("\n  - "));
  console.error(`\nSteps: ${RUN_STEPS.map((s) => `${s.step}${s.required ? "" : " (optional)"}`).join(", ")}`);
  process.exit(2);
}

const Reply = z.object({
  result: z.object({ slot: z.number(), blockTime: z.number().nullable(), meta: z.object({ err: z.unknown() }) }).nullable(),
});

async function onChain(signature: string): Promise<OnChain> {
  const res = await fetch(`https://${network}.helius-rpc.com/?api-key=${key}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: [signature, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 1 }] }),
  });
  const reply = Reply.safeParse(await res.json());
  if (!reply.success || reply.data.result === null) return { kind: "not_found" };
  const r = reply.data.result;
  return r.meta.err === null ? { kind: "landed", slot: r.slot, blockTime: r.blockTime } : { kind: "failed", slot: r.slot, error: JSON.stringify(r.meta.err) };
}

function privacyOf(signature: string, mintToFind: string): PrivacyVerdict {
  spawnSync("npx", ["tsx", "scripts/verify-privacy.ts", signature, mintToFind], { stdio: "inherit", env: process.env });
  const file = `evidence/a09-${signature.slice(0, 12)}.json`;
  if (!existsSync(file)) return "UNKNOWN";
  const verdict: unknown = (JSON.parse(readFileSync(file, "utf8")) as { verdict?: unknown }).verdict;
  return verdict === "PASS" || verdict === "FAIL" ? verdict : "UNKNOWN";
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
  const a09 = PRIVATE_LEGS.includes(entry.step) ? privacyOf(entry.signature, mint) : undefined;
  steps.push({ ...entry, chain, solscan: explorer(entry.signature), ...(a09 === undefined ? {} : { a09 }) });
  console.log(`${entry.step}: ${chain.kind}${a09 === undefined ? "" : `, A09 ${a09}`}`);
}

const verdict = runVerdict(
  steps.map((s) => s.chain),
  steps.flatMap((s) => (s.a09 === undefined ? [] : [s.a09])),
);
const record = { test: "g1-devnet-club-run", class: `real (${network})`, network, verdict, commit: commitOf(), recordedAt: new Date().toISOString(), mintLookedFor: mint, steps };
mkdirSync("evidence", { recursive: true });
writeFileSync(OUT, JSON.stringify(record, null, 2));
console.log(`\n${verdict}: ${OUT}`);
process.exit(verdict === "PASS" ? 0 : 1);
