// Member shares from the club's ledger (D8). Each entry is one contribution: the private
// payment it claims, its USD value at a recorded CoinGecko price, the club value and units
// just before it, and the units it minted. Readers check every entry before showing shares:
// the chain must confirm the payment's amount, the arithmetic must chain, and no payment may
// be claimed twice. Anything else is a refusal, never a best guess.
import { accept, refuse, type Result } from "./errors";
import { valueMicroUsd, type UsdPrice } from "./money";
import type { Nav } from "./nav";
import { unitsForContribution } from "./units";

export interface EntryPrice {
  readonly usd: UsdPrice;
  readonly source: string;
  readonly pricedAtSec: number;
}

export interface LedgerEntry {
  readonly seq: number;
  readonly member: string;
  readonly signature: string;
  readonly payMint: string;
  readonly amountBase: bigint;
  readonly decimals: number;
  readonly price: EntryPrice;
  readonly microUsd: bigint;
  readonly navBeforeMicroUsd: bigint;
  readonly unitsBefore: bigint;
  readonly units: bigint;
  readonly recordedAtSec: number;
}

/** What the chain says a claimed payment brought into the vault, read with the club key. */
export type PaymentCheck =
  | { readonly kind: "confirmed"; readonly payMint: string; readonly amountBase: bigint }
  | { readonly kind: "unconfirmed"; readonly reason: string };

export interface CheckedLedger {
  readonly totalUnits: bigint;
  readonly byMember: ReadonlyMap<string, bigint>;
  readonly entries: readonly LedgerEntry[];
}

const asComplete = (navMicroUsd: bigint): Nav => ({ kind: "complete", navMicroUsd, lines: [] });

function checkEntry(entry: LedgerEntry, index: number, unitsSoFar: bigint, payment: PaymentCheck | undefined, maxPriceAgeSec: number): Result<true> {
  const where = `entry ${index}`;
  if (entry.seq !== index) return refuse("LEDGER_BROKEN", `${where} has sequence ${entry.seq}`);
  if (payment === undefined || payment.kind === "unconfirmed") {
    return refuse("CONTRIBUTION_UNCONFIRMED", `${where}: ${payment === undefined ? "payment not checked" : payment.reason}`);
  }
  if (payment.payMint !== entry.payMint || payment.amountBase !== entry.amountBase) {
    return refuse("LEDGER_BROKEN", `${where} claims ${entry.amountBase} of ${entry.payMint}; the chain shows ${payment.amountBase} of ${payment.payMint}`);
  }
  const age = entry.recordedAtSec - entry.price.pricedAtSec;
  if (age < 0 || age > maxPriceAgeSec) return refuse("LEDGER_BROKEN", `${where} used a price ${age}s old`);
  if (entry.microUsd !== valueMicroUsd(entry.amountBase, entry.decimals, entry.price.usd)) {
    return refuse("LEDGER_BROKEN", `${where}'s dollar value doesn't follow from its amount and price`);
  }
  if (entry.unitsBefore !== unitsSoFar) return refuse("LEDGER_BROKEN", `${where} says ${entry.unitsBefore} units before it; the entries before it add up to ${unitsSoFar}`);
  const units = unitsForContribution(entry.microUsd, asComplete(entry.navBeforeMicroUsd), entry.unitsBefore);
  if (!units.ok) return refuse("LEDGER_BROKEN", `${where}: ${units.detail}`);
  if (units.value !== entry.units) return refuse("LEDGER_BROKEN", `${where} minted ${entry.units} units; the formula gives ${units.value}`);
  return accept(true);
}

/** Every entry checked in order. `payments` maps a payment signature to what the chain shows. */
export function checkLedger(entries: readonly LedgerEntry[], payments: ReadonlyMap<string, PaymentCheck>, maxPriceAgeSec: number): Result<CheckedLedger> {
  const claimed = new Set<string>();
  const byMember = new Map<string, bigint>();
  let total = 0n;
  for (const [index, entry] of entries.entries()) {
    if (claimed.has(entry.signature)) return refuse("LEDGER_BROKEN", `payment ${entry.signature} is claimed twice`);
    claimed.add(entry.signature);
    const ok = checkEntry(entry, index, total, payments.get(entry.signature), maxPriceAgeSec);
    if (!ok.ok) return ok;
    total += entry.units;
    byMember.set(entry.member, (byMember.get(entry.member) ?? 0n) + entry.units);
  }
  return accept({ totalUnits: total, byMember, entries });
}

export interface NewContribution {
  readonly seq: number;
  readonly member: string;
  readonly signature: string;
  readonly payMint: string;
  readonly amountBase: bigint;
  readonly decimals: number;
  readonly price: EntryPrice;
  readonly navAfter: Nav; // the club's value read AFTER the payment landed
  readonly unitsBefore: bigint;
  readonly recordedAtSec: number;
}

/**
 * The entry for a payment that has landed. The club value before it is the value after it
 * minus its own value at the same price: floor(a + b) - floor(b) >= floor(a), so any rounding
 * makes the club look larger and mints fewer units (it favours the club).
 */
export function contributionEntry(c: NewContribution): Result<LedgerEntry> {
  if (c.navAfter.kind === "incomplete") return refuse("NAV_INCOMPLETE", `club value unknown: no fresh price for ${c.navAfter.missing.join(", ")}`);
  const microUsd = valueMicroUsd(c.amountBase, c.decimals, c.price.usd);
  const navBefore = c.navAfter.navMicroUsd - microUsd;
  if (navBefore < 0n) return refuse("CONTRIBUTION_UNCONFIRMED", "the club's balance doesn't include this payment yet; try again in a minute");
  const units = unitsForContribution(microUsd, asComplete(navBefore), c.unitsBefore);
  if (!units.ok) return units;
  return accept({
    seq: c.seq,
    member: c.member,
    signature: c.signature,
    payMint: c.payMint,
    amountBase: c.amountBase,
    decimals: c.decimals,
    price: c.price,
    microUsd,
    navBeforeMicroUsd: navBefore,
    unitsBefore: c.unitsBefore,
    units: units.value,
    recordedAtSec: c.recordedAtSec,
  });
}

export interface MemberShare {
  readonly member: string;
  readonly units: bigint;
  readonly shareBps: bigint; // floor, so the shown shares never add up to more than 100%
  readonly valueMicroUsd: bigint | null; // null while the club's value is incomplete
}

export function sharesOf(ledger: CheckedLedger, nav: Nav): MemberShare[] {
  if (ledger.totalUnits === 0n) return [];
  return [...ledger.byMember.entries()]
    .map(([member, units]) => ({
      member,
      units,
      shareBps: (units * 10_000n) / ledger.totalUnits,
      valueMicroUsd: nav.kind === "complete" ? (units * nav.navMicroUsd) / ledger.totalUnits : null,
    }))
    .sort((a, b) => (b.units > a.units ? 1 : b.units < a.units ? -1 : a.member.localeCompare(b.member)));
}
