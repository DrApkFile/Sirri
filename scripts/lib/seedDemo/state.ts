// The demo seed's two files.
// - state (~/.sirri-demo-wallets/state.json, owner-only, never in the repo): club keys, the steps
//   done, and the steps started whose outcome isn't known yet. It is what makes a rerun resume.
// - evidence (evidence/seed-demo.json, committed): every signature with its Solscan link, the clubs'
//   public addresses and when each step ran. No key, no club key, no amount of a private payment.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import { FundingRecord } from "./funding";

export const ClubState = z.strictObject({
  multisig: z.string(),
  vault: z.string(),
  /** The club key, base64url: the same secret an invite link carries. */
  seedB64u: z.string(),
  /** The Squads create key, kept until the multisig is seen on chain (a rerun adopts it). */
  createKey: z.array(z.number().int().min(0).max(255)).length(64),
  inviteUrl: z.string(),
});
export type ClubState = z.infer<typeof ClubState>;

export const Done = z.strictObject({ at: z.number().int(), signatures: z.array(z.string()) });

export const SeedState = z.strictObject({
  version: z.literal(1),
  network: z.literal("devnet"),
  origin: z.string(),
  startedAtSec: z.number().int(),
  days: z.number().int().min(1).max(7),
  clubs: z.record(z.string(), ClubState),
  done: z.record(z.string(), Done),
  /** Started and not known to be finished. A private payment here stops the run for a human. */
  started: z.record(z.string(), z.strictObject({ at: z.number().int(), signatures: z.array(z.string()) })),
  /** Data a later step needs: a payment's signature and slot, a buy's vote number and its quote. */
  notes: z.record(z.string(), z.record(z.string(), z.string())),
  /** Per wallet: the funder's transfers, one maybe in flight, and whether funding is complete. */
  funded: z.record(z.string(), FundingRecord),
  /**
   * Buys proposed again because their price ran out, keyed `<club>:buy:<n>:<k>`: the vote that was
   * ended, the new vote, and every signature sent for it (votes to end the old one, the new proposal).
   */
  repriced: z.record(z.string(), z.strictObject({ at: z.number().int(), replaced: z.string(), index: z.string(), signatures: z.array(z.string()) })).optional(),
});
export type SeedState = z.infer<typeof SeedState>;

/** The repo root (the seed refuses to keep wallets or state inside it). */
export const REPO = resolve(dirname(new URL(import.meta.url).pathname), "../../..");

export function insideRepo(path: string): boolean {
  const p = resolve(path);
  return p === REPO || p.startsWith(`${REPO}/`);
}

export function loadState(path: string): SeedState | undefined {
  if (!existsSync(path)) return undefined;
  return SeedState.parse(JSON.parse(readFileSync(path, "utf8")));
}

/** Written whole to a temp file, then renamed: a crash never leaves half a state file. */
export function saveState(path: string, s: SeedState): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(s, null, 2), { mode: 0o600 });
  renameSync(tmp, path);
}

export interface EvidenceStep {
  readonly id: string;
  readonly club: string;
  readonly kind: string;
  readonly actor: string;
  readonly at: string;
  readonly signatures: readonly string[];
  readonly solscan: readonly string[];
}

export interface Evidence {
  readonly test: "seed-demo";
  readonly class: "real (devnet)";
  readonly network: "devnet";
  readonly origin: string;
  readonly operator: string;
  readonly commit: string;
  readonly startedAt: string;
  readonly updatedAt: string;
  readonly clubs: readonly { id: string; name: string; theme: string; multisig: string; vault: string; members: readonly string[]; solscan: string }[];
  readonly funding: readonly { wallet: string; lamports: string; signature: string; solscan: string }[];
  readonly steps: readonly EvidenceStep[];
  /** Buys proposed again because their price ran out: the vote ended, the new vote, the signatures. */
  readonly repriced?: readonly { id: string; at: string; replacedVote: string; newVote: string; signatures: readonly string[]; solscan: readonly string[] }[];
}

export const solscan = (sig: string): string => `https://solscan.io/tx/${sig}?cluster=devnet`;
export const solscanAccount = (a: string): string => `https://solscan.io/account/${a}?cluster=devnet`;

export function writeEvidence(path: string, e: Evidence): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(e, null, 2)}\n`);
}
