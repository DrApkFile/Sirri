// Pure part of scripts/record-cashout.ts: the three signatures of a cash-out (vote created,
// approved, paid out), argument parsing and the checks on what each transaction touched.
// No network, so it is unit-tested.
import type { PrivacyVerdict } from "./runRecord";

export const CASHOUT_STEPS = [
  { step: "propose", min: 1, max: 1, private: false, what: "cash-out vote created + the member's approval" },
  { step: "approve", min: 0, max: 8, private: false, what: "another member approves after the club-key check" },
  { step: "payout", min: 1, max: 1, private: true, what: "Pay out: the vault's private SOL payment to the member's Gloam account (Squads execute)" },
] as const;

export type CashOutStep = (typeof CASHOUT_STEPS)[number]["step"];

export interface CashOutEntry {
  readonly step: CashOutStep;
  readonly signature: string;
}

const SIGNATURE = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const STEP_NAMES: ReadonlySet<string> = new Set(CASHOUT_STEPS.map((s) => s.step));

export type ParsedCashOut =
  | { readonly ok: true; readonly multisig: string; readonly entries: readonly CashOutEntry[] }
  | { readonly ok: false; readonly problems: readonly string[] };

/** `--multisig <club> propose=<sig> [approve=<sig> ...] payout=<sig>` */
export function parseCashOutArgs(args: readonly string[]): ParsedCashOut {
  const problems: string[] = [];
  const entries: CashOutEntry[] = [];
  let multisig: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg === "--multisig") {
      const value = args[i + 1];
      i += 1;
      if (value === undefined || !ADDRESS.test(value)) problems.push(`--multisig: "${value ?? ""}" is not an address`);
      else multisig = value;
      continue;
    }
    const eq = arg.indexOf("=");
    const step = eq < 0 ? arg : arg.slice(0, eq);
    const signature = eq < 0 ? "" : arg.slice(eq + 1);
    if (!STEP_NAMES.has(step)) problems.push(`unknown step "${step}"`);
    else if (!SIGNATURE.test(signature)) problems.push(`${step}: "${signature}" is not a transaction signature`);
    else entries.push({ step: step as CashOutStep, signature });
  }
  if (multisig === undefined && !problems.some((p) => p.startsWith("--multisig"))) problems.push("missing --multisig <the club's multisig address>");
  for (const s of CASHOUT_STEPS) {
    const n = entries.filter((e) => e.step === s.step).length;
    if (n < s.min) problems.push(`missing ${s.step} (${s.what})`);
    if (n > s.max) problems.push(`${s.step} given ${n} times`);
  }
  const seen = new Set<string>();
  for (const e of entries) {
    if (seen.has(e.signature)) problems.push(`signature ${e.signature.slice(0, 12)}… given twice`);
    seen.add(e.signature);
  }
  return problems.length === 0 && multisig !== undefined ? { ok: true, multisig, entries } : { ok: false, problems };
}

export interface Programs {
  readonly squads: string;
  readonly rings: string;
}

/**
 * Each step must be a Squads call on this club's multisig; the payout must also run Rings (the
 * private payment, inside the execute). Unknown accounts (unreadable tx) are UNKNOWN, never PASS.
 */
export function stepShape(step: CashOutStep, accounts: readonly string[] | null, multisig: string, programs: Programs): { readonly verdict: PrivacyVerdict; readonly problems: readonly string[] } {
  if (accounts === null) return { verdict: "UNKNOWN", problems: [`${step}: couldn't read its accounts`] };
  const problems: string[] = [];
  if (!accounts.includes(multisig)) problems.push(`${step}: doesn't touch the club's multisig ${multisig}`);
  if (!accounts.includes(programs.squads)) problems.push(`${step}: doesn't call Squads`);
  if (step === "payout" && !accounts.includes(programs.rings)) problems.push("payout: doesn't call Rings (no private payment)");
  return { verdict: problems.length === 0 ? "PASS" : "FAIL", problems };
}
