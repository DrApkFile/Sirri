// Club events shown in the chat room and on the Votes tab ("Ana proposed a $2 buy of …", "Buy
// completed", "Ben added money", "Dami proposed a 25% cash-out", "Cash-out paid"). Built in the
// browser from the club's own data only: the share records (opened with the club key), the votes
// on chain (Squads status, its time, and who created it) and each buy's attached price. Nothing
// new is stored anywhere. Pure: the reading is in clubEventsRead.ts.
import { formatUsd } from "@/core/money";
import { contributions, isRedemption, type AnyEntry, type RedemptionEntry } from "@/core/shares";
import { mirrorByMint } from "@/lib/dealer/inventory";

/** A vote as the chain shows it. */
export interface VoteRecord {
  readonly index: bigint;
  /** Squads status kind (Draft, Active, Approved, Executing, Executed, Rejected, Cancelled). */
  readonly status: string;
  /** Unix seconds of the status change; null when Squads keeps none. */
  readonly atSec: number | null;
  /** The member who created the vote, when its transaction account could be read. */
  readonly creator: string | undefined;
}

/** A buy's attached price: what the vote pays and for what, and when it was attached. */
export interface BuyTerms {
  readonly usdMicro: bigint;
  readonly assetMint: string;
  /** The dealer's label for the asset, used when it isn't one of ours. */
  readonly label: string;
  readonly boundAtSec: number;
}

export interface ClubEvent {
  readonly key: string;
  readonly atSec: number;
  /** Shown as the member's name before `text`; without one, `text` stands alone. */
  readonly actor: string | undefined;
  readonly text: string;
  /** The vote this event belongs to (for its link). */
  readonly vote: bigint | undefined;
  readonly kind: "money" | "buy" | "cashout";
}

/** "$2" for whole dollars, "$2.50" otherwise. */
export function usdShort(micro: bigint): string {
  const s = formatUsd(micro);
  return s.endsWith(".00") ? s.slice(0, -3) : s;
}

/** The asset in plain words, always saying "test mirror" for ours (D6). */
export function assetWords(assetMint: string, label: string): string {
  const m = mirrorByMint(assetMint);
  if (m === undefined) return label;
  return m.realName.endsWith(")") ? `${m.realName.slice(0, -1)}, test mirror)` : `${m.realName} (test mirror)`;
}

/** "25%", or "about 33%" when the share isn't a whole percent. */
function percentText(units: bigint, of: bigint): string | undefined {
  if (of <= 0n || units <= 0n || units > of) return undefined;
  const tenths = (units * 1000n + of / 2n) / of; // percent × 10, rounded
  const whole = (tenths + 5n) / 10n;
  return tenths % 10n === 0n ? `${whole}%` : `about ${whole}%`;
}

/**
 * The share of their units a cash-out redeemed: units / the member's units just before it.
 * Undefined (no percent shown) when an earlier cash-out of theirs has an outcome we can't see.
 */
function cashOutPercent(entry: RedemptionEntry, entries: readonly AnyEntry[], votes: ReadonlyMap<string, VoteRecord>): string | undefined {
  let before = 0n;
  for (const e of entries) {
    if (e.seq >= entry.seq || e.member !== entry.member) continue;
    if (!isRedemption(e)) {
      before += e.units;
      continue;
    }
    const v = votes.get(e.transactionIndex.toString());
    if (v === undefined) return undefined;
    if (v.status !== "Cancelled" && v.status !== "Rejected") before -= e.units;
  }
  return percentText(entry.units, before);
}

const ENDED: Readonly<Record<string, { buy: string; cashout: string }>> = {
  Executed: { buy: "Buy completed", cashout: "Cash-out paid" },
  Cancelled: { buy: "Buy cancelled", cashout: "Cash-out cancelled" },
  Rejected: { buy: "Buy turned down", cashout: "Cash-out turned down" },
};

/** Every event, oldest first. Votes that are neither a priced buy nor a recorded cash-out are left out. */
export function buildClubEvents(entries: readonly AnyEntry[], votes: readonly VoteRecord[], buys: ReadonlyMap<string, BuyTerms>): ClubEvent[] {
  const out: ClubEvent[] = [];
  const byIndex = new Map(votes.map((v) => [v.index.toString(), v]));
  for (const e of contributions(entries)) {
    out.push({ key: `pay:${e.signature}`, atSec: e.recordedAtSec, actor: e.member, text: "added money", vote: undefined, kind: "money" });
  }
  const cashOuts = new Set<string>();
  for (const e of entries.filter(isRedemption)) {
    cashOuts.add(e.transactionIndex.toString());
    const pct = cashOutPercent(e, entries, byIndex);
    out.push({ key: `cashout:${e.transactionIndex}`, atSec: e.recordedAtSec, actor: e.member, text: pct === undefined ? "proposed a cash-out" : pct.startsWith("about") ? `proposed a cash-out of ${pct}` : `proposed a ${pct} cash-out`, vote: e.transactionIndex, kind: "cashout" });
  }
  for (const v of votes) {
    const i = v.index.toString();
    const ended = ENDED[v.status];
    if (cashOuts.has(i)) {
      if (ended !== undefined && v.atSec !== null) out.push({ key: `cashout-end:${i}`, atSec: v.atSec, actor: undefined, text: ended.cashout, vote: v.index, kind: "cashout" });
      continue;
    }
    const buy = buys.get(i);
    if (buy === undefined) continue;
    const what = `a ${usdShort(buy.usdMicro)} buy of ${assetWords(buy.assetMint, buy.label)}`;
    out.push(
      v.creator === undefined
        ? { key: `buy:${i}`, atSec: buy.boundAtSec, actor: undefined, text: `${what[0]!.toUpperCase()}${what.slice(1)} was proposed`, vote: v.index, kind: "buy" }
        : { key: `buy:${i}`, atSec: buy.boundAtSec, actor: v.creator, text: `proposed ${what}`, vote: v.index, kind: "buy" },
    );
    if (ended !== undefined && v.atSec !== null) out.push({ key: `buy-end:${i}`, atSec: v.atSec, actor: undefined, text: ended.buy, vote: v.index, kind: "buy" });
  }
  const ends = (e: ClubEvent) => (e.key.includes("-end:") ? 1 : 0); // at the same second, a vote's start comes before its end
  return out.sort((a, b) => a.atSec - b.atSec || ends(a) - ends(b) || a.key.localeCompare(b.key));
}
