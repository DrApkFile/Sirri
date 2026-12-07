// Pure part of scripts/record-run.ts: which signatures a devnet club run needs, parsing
// `step=signature` arguments, and the verdict. No network, so it is unit-tested.

export const RUN_STEPS = [
  { step: "create", required: true, repeatable: false, what: "club created + vault funded for setup rent" },
  { step: "setup-propose", required: true, repeatable: false, what: "proposal #1 (vault registration) created + creator approval" },
  { step: "setup-approve", required: false, repeatable: true, what: "another member approves setup" },
  { step: "setup-execute", required: true, repeatable: false, what: "vault registration executed" },
  { step: "contribute", required: true, repeatable: false, what: "private SOL into the vault" },
  { step: "pay-propose", required: true, repeatable: false, what: "payment proposal created (vault pays dealer privately)" },
  { step: "pay-approve", required: false, repeatable: true, what: "a member approves the payment" },
  { step: "deliver", required: true, repeatable: false, what: "dealer delivers tSPYx privately (from /api/dealer/deliver)" },
  { step: "pay-execute", required: true, repeatable: false, what: "payment proposal executed" },
] as const;

export type RunStep = (typeof RUN_STEPS)[number]["step"];

/** The private buy legs that A09 (verify:privacy) must pass. */
export const PRIVATE_LEGS: readonly RunStep[] = ["deliver", "pay-execute"];

export interface RunEntry {
  readonly step: RunStep;
  readonly signature: string;
}

const SIGNATURE = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
const STEP_NAMES: ReadonlySet<string> = new Set(RUN_STEPS.map((s) => s.step));

export type Parsed = { readonly ok: true; readonly entries: readonly RunEntry[] } | { readonly ok: false; readonly problems: readonly string[] };

export function parseRunArgs(args: readonly string[]): Parsed {
  const problems: string[] = [];
  const entries: RunEntry[] = [];
  for (const arg of args) {
    const eq = arg.indexOf("=");
    const step = eq < 0 ? arg : arg.slice(0, eq);
    const signature = eq < 0 ? "" : arg.slice(eq + 1);
    if (!STEP_NAMES.has(step)) problems.push(`unknown step "${step}"`);
    else if (!SIGNATURE.test(signature)) problems.push(`${step}: "${signature}" is not a transaction signature`);
    else entries.push({ step: step as RunStep, signature });
  }
  for (const s of RUN_STEPS) {
    const n = entries.filter((e) => e.step === s.step).length;
    if (s.required && n === 0) problems.push(`missing ${s.step} (${s.what})`);
    if (!s.repeatable && n > 1) problems.push(`${s.step} given ${n} times`);
  }
  const seen = new Set<string>();
  for (const e of entries) {
    if (seen.has(e.signature)) problems.push(`signature ${e.signature.slice(0, 12)}… given twice`);
    seen.add(e.signature);
  }
  return problems.length === 0 ? { ok: true, entries } : { ok: false, problems };
}

export type OnChain =
  | { readonly kind: "landed"; readonly slot: number; readonly blockTime: number | null }
  | { readonly kind: "failed"; readonly slot: number; readonly error: string }
  | { readonly kind: "not_found" };

export type PrivacyVerdict = "PASS" | "FAIL" | "UNKNOWN";

/** PASS only if every signature landed without error and every private leg passed A09. Unknown is never PASS. */
export function runVerdict(chain: readonly OnChain[], privacy: readonly PrivacyVerdict[]): "PASS" | "FAIL" | "INCONCLUSIVE" {
  if (chain.some((c) => c.kind === "failed") || privacy.includes("FAIL")) return "FAIL";
  if (chain.some((c) => c.kind === "not_found") || privacy.includes("UNKNOWN")) return "INCONCLUSIVE";
  return "PASS";
}
