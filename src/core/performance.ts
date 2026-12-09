// A member's private view of how the club has done since they joined: the club's value per
// unit when they first put money in, against its value per unit now. Pure and BigInt. Runs only
// in the member's browser, on the checked ledger and the club value they decrypted there.
// Nothing here is sent anywhere.
import type { Nav } from "./nav";
import { contributions, type CheckedLedger } from "./shares";

export type SinceJoined =
  | { readonly kind: "not_joined" }
  | { readonly kind: "unknown"; readonly reason: "value_incomplete" | "no_units" }
  | {
      readonly kind: "known";
      readonly joinedAtSec: number;
      /** Every payment this member added, in micro-USD at the price recorded with it. */
      readonly addedMicroUsd: bigint;
      /** Change in the club's value per unit since the member's first payment, in basis points (rounded down). */
      readonly changeBps: bigint;
    };

/**
 * The first payment's unit value is the club value per unit just before it (`navBefore /
 * unitsBefore`); for the club's very first payment, the value it put in per unit minted.
 */
export function sinceJoined(ledger: CheckedLedger, nav: Nav, member: string): SinceJoined {
  const mine = contributions(ledger.entries).filter((e) => e.member === member);
  const first = mine[0];
  if (first === undefined) return { kind: "not_joined" };
  if (nav.kind !== "complete") return { kind: "unknown", reason: "value_incomplete" };
  const [joinValue, joinUnits] = first.unitsBefore === 0n ? [first.microUsd, first.units] : [first.navBeforeMicroUsd, first.unitsBefore];
  if (ledger.totalUnits <= 0n || joinValue <= 0n || joinUnits <= 0n) return { kind: "unknown", reason: "no_units" };
  const changeBps = (nav.navMicroUsd * joinUnits * 10_000n) / (ledger.totalUnits * joinValue) - 10_000n;
  return { kind: "known", joinedAtSec: first.recordedAtSec, addedMicroUsd: mine.reduce((s, e) => s + e.microUsd, 0n), changeBps };
}

/** "+1.23%" / "−0.50%" from basis points. */
export function formatChangeBps(bps: bigint): string {
  const sign = bps > 0n ? "+" : bps < 0n ? "−" : "";
  const abs = bps < 0n ? -bps : bps;
  return `${sign}${abs / 100n}.${(abs % 100n).toString().padStart(2, "0")}%`;
}
