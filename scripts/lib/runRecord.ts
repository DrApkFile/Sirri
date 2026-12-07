// Pure part of scripts/record-run.ts: which signatures a devnet club run needs, parsing
// `step=signature` arguments, the lookup-table check and the verdict. No network, so it is unit-tested.

interface StepSpec {
  readonly step: string;
  /** How many the run needs at least (0 = optional). */
  readonly min: number;
  readonly repeatable: boolean;
  /** A private leg: A09 (verify:privacy) must pass on it. */
  readonly private: boolean;
  /** Which way the buy settled: atomic (D7) or the dealer-first fallback. Exactly one path. */
  readonly path?: "atomic" | "fallback";
  readonly what: string;
}

export const RUN_STEPS = [
  { step: "create", min: 1, repeatable: false, private: false, what: "club created + vault funded for setup rent" },
  { step: "setup-propose", min: 1, repeatable: false, private: false, what: "setup vote created + creator's approval" },
  { step: "setup-approve", min: 0, repeatable: true, private: false, what: "another member approves setup" },
  { step: "setup-execute", min: 1, repeatable: false, private: false, what: "setup run: the vault's private account registered" },
  { step: "topup", min: 0, repeatable: true, private: false, what: "public top-up of a member's Gloam account (only if it was short)" },
  { step: "contribute", min: 2, repeatable: true, private: true, what: "a member's private payment into the vault (one per member)" },
  { step: "buy-propose", min: 1, repeatable: true, private: false, what: "buy vote created + proposer's approval (one or two wallet prompts)" },
  { step: "buy-approve", min: 0, repeatable: true, private: false, what: "another member approves the buy" },
  { step: "table-create", min: 0, repeatable: false, private: false, what: "the dealer creates the club's lookup table (first buy only)" },
  { step: "settle", min: 0, repeatable: false, private: true, path: "atomic", what: "the club's payment and the dealer's delivery in one transaction" },
  { step: "deliver", min: 0, repeatable: false, private: true, path: "fallback", what: "dealer-first fallback: dealer delivers privately" },
  { step: "pay-execute", min: 0, repeatable: false, private: true, path: "fallback", what: "dealer-first fallback: the club's payment executed" },
] as const satisfies readonly StepSpec[];

export type RunStep = (typeof RUN_STEPS)[number]["step"];

/** The private legs that A09 (verify:privacy) must pass. */
export const PRIVATE_LEGS: readonly RunStep[] = RUN_STEPS.filter((s) => s.private).map((s) => s.step);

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
  const count = (step: string) => entries.filter((e) => e.step === step).length;
  for (const s of RUN_STEPS) {
    const n = count(s.step);
    if (n < s.min) problems.push(s.min === 1 ? `missing ${s.step} (${s.what})` : `${s.step} needs ${s.min}, got ${n} (${s.what})`);
    if (!s.repeatable && n > 1) problems.push(`${s.step} given ${n} times`);
  }
  const atomic = count("settle") > 0;
  const fallback = count("deliver") + count("pay-execute") > 0;
  if (atomic && fallback) problems.push("give settle (atomic) or deliver + pay-execute (dealer-first fallback), not both");
  else if (fallback && (count("deliver") === 0 || count("pay-execute") === 0)) problems.push("the dealer-first fallback needs both deliver and pay-execute");
  else if (!atomic && !fallback) problems.push("missing settle (the club's payment and the dealer's delivery in one transaction)");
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

export interface TableRead {
  readonly address: string;
  readonly authority: string | null;
  readonly addresses: readonly string[];
}

/**
 * D7: the settlement uses the club's lookup table, which only the dealer can change and which
 * never lists a mint. `null` tables = couldn't read them (UNKNOWN, never PASS).
 */
export function tableCheck(tables: readonly TableRead[] | null, dealer: string, neverListed: readonly string[]): { readonly verdict: PrivacyVerdict; readonly problems: readonly string[] } {
  if (tables === null) return { verdict: "UNKNOWN", problems: ["couldn't read the settlement's lookup tables"] };
  if (tables.length === 0) return { verdict: "FAIL", problems: ["the settlement uses no lookup table"] };
  const problems: string[] = [];
  for (const t of tables) {
    if (t.authority !== dealer) problems.push(`table ${t.address}: authority ${t.authority ?? "none (frozen)"}, not the dealer ${dealer}`);
    for (const a of t.addresses.filter((x) => neverListed.includes(x))) problems.push(`table ${t.address} lists ${a}, which must never be in it`);
  }
  return { verdict: problems.length === 0 ? "PASS" : "FAIL", problems };
}

/** PASS only if every signature landed without error and every check passed. Unknown is never PASS. */
export function runVerdict(chain: readonly OnChain[], checks: readonly PrivacyVerdict[]): "PASS" | "FAIL" | "INCONCLUSIVE" {
  if (chain.some((c) => c.kind === "failed") || checks.includes("FAIL")) return "FAIL";
  if (chain.some((c) => c.kind === "not_found") || checks.includes("UNKNOWN")) return "INCONCLUSIVE";
  return "PASS";
}
