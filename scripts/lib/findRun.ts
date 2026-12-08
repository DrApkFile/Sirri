// Pure part of scripts/find-run.ts: turns a club's public Squads history, the vault's private
// payments and members' public top-ups into the `step=signature` list record:run takes.
// No network, so it is unit-tested.
import { parseRunArgs, type RunEntry, type RunStep } from "./runRecord";

const DISCRIMINATORS: Record<string, SquadsKind> = {
  "50,221,199,93,40,245,139,233": "create-multisig",
  "48,250,78,168,208,226,218,211": "tx-create",
  "220,60,73,224,30,108,79,159": "proposal-create",
  "144,37,164,136,188,216,42,248": "approve",
  "194,8,161,87,153,164,25,171": "execute",
  "243,62,134,156,230,106,246,135": "reject",
  "205,41,194,61,220,139,16,247": "cancel",
  "27,42,127,237,38,163,84,203": "cancel",
};

export type SquadsKind = "create-multisig" | "tx-create" | "proposal-create" | "approve" | "execute" | "reject" | "cancel" | "other";

/** Which Squads v4 instruction this is, from its 8-byte Anchor discriminator. */
export function squadsKind(data: Uint8Array): SquadsKind {
  return DISCRIMINATORS[Array.from(data.slice(0, 8)).join(",")] ?? "other";
}

export interface TxSummary {
  readonly signature: string;
  readonly slot: number;
  readonly failed: boolean;
  readonly feePayer: string;
  /** Static and loaded account addresses. */
  readonly accounts: readonly string[];
  /** Kinds of its top-level Squads instructions. */
  readonly squads: readonly SquadsKind[];
  /** A top-level Rings instruction (a private leg next to the Squads execute: the atomic settlement). */
  readonly topLevelRings: boolean;
}

export interface RunInput {
  /** Every transaction that names the multisig or one of its proposal or transaction accounts. */
  readonly clubTxs: readonly TxSummary[];
  /** Proposal and transaction account address → proposal index. */
  readonly indexOf: ReadonlyMap<string, bigint>;
  /** Private payments into the vault (from its decrypted history). */
  readonly contributions: readonly { readonly signature: string; readonly slot: number }[];
  /** Members' public deposits into their private (Gloam) accounts. */
  readonly topups: readonly { readonly signature: string; readonly slot: number }[];
  /** The transaction that created the settlement's lookup table, if it was created during the run. */
  readonly tableCreate: { readonly signature: string; readonly slot: number } | undefined;
  /** Which buy to record; default: the newest that settled. */
  readonly buy: bigint | undefined;
}

export type FoundRun =
  | { readonly ok: true; readonly entries: readonly RunEntry[]; readonly buy: bigint; readonly notes: readonly string[] }
  | { readonly ok: false; readonly problems: readonly string[]; readonly notes: readonly string[] };

const SETUP = 1n;

export function assembleRun(input: RunInput): FoundRun {
  const notes: string[] = [];
  const steps: { step: RunStep; signature: string; slot: number }[] = [];
  const landed = input.clubTxs.filter((t) => {
    if (t.failed) notes.push(`skipped failed transaction ${t.signature.slice(0, 12)}…`);
    return !t.failed;
  });
  const indexOfTx = (t: TxSummary): bigint | undefined => {
    const found = new Set(t.accounts.flatMap((a) => {
      const i = input.indexOf.get(a);
      return i === undefined ? [] : [i];
    }));
    return found.size === 1 ? [...found][0] : undefined;
  };

  const create = landed.find((t) => t.squads.includes("create-multisig"));
  if (create !== undefined) steps.push({ step: "create", signature: create.signature, slot: create.slot });

  const executed = landed.filter((t) => t.squads.includes("execute")).map((t) => ({ t, index: indexOfTx(t) }));
  const buy = input.buy ?? executed.map((e) => e.index).filter((i): i is bigint => i !== undefined && i > SETUP).sort((a, b) => (a > b ? -1 : a < b ? 1 : 0))[0];
  if (buy === undefined) return { ok: false, problems: ["no buy in this club has settled yet (pass --buy <n> to pick one)"], notes };

  let settleSlot: number | undefined;
  for (const t of landed) {
    const index = indexOfTx(t);
    if (index !== SETUP && index !== buy) continue;
    const setup = index === SETUP;
    if (t.squads.includes("execute")) {
      const step: RunStep = setup ? "setup-execute" : t.topLevelRings ? "settle" : "pay-execute";
      steps.push({ step, signature: t.signature, slot: t.slot });
      if (!setup) settleSlot = t.slot;
    } else if (t.squads.includes("tx-create") || t.squads.includes("proposal-create")) {
      steps.push({ step: setup ? "setup-propose" : "buy-propose", signature: t.signature, slot: t.slot });
    } else if (t.squads.includes("approve")) {
      steps.push({ step: setup ? "setup-approve" : "buy-approve", signature: t.signature, slot: t.slot });
    } else if (t.squads.includes("reject") || t.squads.includes("cancel")) {
      notes.push(`buy #${buy} has a reject or cancel vote (${t.signature.slice(0, 12)}…); not part of the record`);
    }
  }
  const window = (slot: number) => (create === undefined || slot >= create.slot) && (settleSlot === undefined || slot <= settleSlot);
  for (const c of input.contributions.filter((c) => window(c.slot))) steps.push({ step: "contribute", ...c });
  for (const t of input.topups.filter((t) => window(t.slot))) steps.push({ step: "topup", ...t });
  if (input.tableCreate !== undefined && window(input.tableCreate.slot)) steps.push({ step: "table-create", ...input.tableCreate });

  steps.sort((a, b) => a.slot - b.slot);
  const parsed = parseRunArgs(steps.map((s) => `${s.step}=${s.signature}`));
  return parsed.ok ? { ok: true, entries: parsed.entries, buy, notes } : { ok: false, problems: parsed.problems, notes };
}

/** The command line for record:run. */
export function recordCommand(entries: readonly RunEntry[]): string {
  return `npm run record:run -- ${entries.map((e) => `${e.step}=${e.signature}`).join(" ")}`;
}
