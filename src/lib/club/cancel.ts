// Cancelling a buy that can't settle any more (task 4d): no price attached (e.g. the server
// lost it), or the attached price's window has passed. Pure. An open vote is rejected (Squads
// `proposalReject`); an approved one is cancelled (`proposalCancelV2`). Both are votes: the buy
// only ends when enough members vote, as Squads counts them.
import type { ProposalStatus } from "@/lib/squads/instructions";

export interface CancelInput {
  readonly status: ProposalStatus;
  /** When the price was attached, or undefined if none is. */
  readonly boundAtSec: number | undefined;
  readonly nowSec: number;
  readonly windowSec: number;
  readonly threshold: number;
  /** Members who can vote. */
  readonly voters: number;
  readonly rejectedBy: readonly string[];
  readonly cancelledBy: readonly string[];
  readonly me: string | undefined;
  /** A cash-out: any member may vote to call it off at any time; this is the reason shown. */
  readonly anytime?: string;
}

export type CancelOption =
  | { readonly kind: "no"; readonly why: string }
  | { readonly kind: "voted"; readonly have: number; readonly need: number }
  | { readonly kind: "can"; readonly instruction: "reject" | "cancel"; readonly have: number; readonly need: number; readonly why: string };

export function cancelOption(c: CancelInput): CancelOption {
  if (c.status !== "active" && c.status !== "approved") return { kind: "no", why: "this buy isn't open" };
  let why: string;
  if (c.anytime !== undefined) why = c.anytime;
  else if (c.boundAtSec === undefined) why = "no dealer price is attached to it";
  else if (c.nowSec > c.boundAtSec + c.windowSec) why = "its price ran out";
  else return { kind: "no", why: `its price holds for ${Math.ceil((c.boundAtSec + c.windowSec - c.nowSec) / 60)} more minutes` };
  const instruction = c.status === "active" ? "reject" : "cancel";
  const votes = instruction === "reject" ? c.rejectedBy : c.cancelledBy;
  // Squads: an open vote fails once approval can no longer reach the threshold; an approved one needs `threshold` cancel votes.
  const need = instruction === "reject" ? Math.max(1, c.voters - c.threshold + 1) : c.threshold;
  if (c.me !== undefined && votes.includes(c.me)) return { kind: "voted", have: votes.length, need };
  return { kind: "can", instruction, have: votes.length, need, why };
}
