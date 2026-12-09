// Member shares from the club's ledger (D8). Each entry is one contribution: the private
// payment it claims, its USD value at a recorded CoinGecko price, the club value and units
// just before it, and the units it minted. Readers check every entry before showing shares:
// the chain must confirm the payment's amount, the arithmetic must chain, and no payment may
// be claimed twice. Anything else is a refusal, never a best guess.
import { accept, refuse, type Result } from "./errors";
import { baseForMicroUsd, valueMicroUsd, type UsdPrice } from "./money";
import type { Nav } from "./nav";
import { isCoinGeckoSource } from "./priceSource";
import { payoutForRedemption, unitsForContribution } from "./units";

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

/**
 * A cash-out (PRD §3.4): `units` of `member` redeemed at the club's value, paid privately from
 * the vault in `payMint` by Squads proposal `transactionIndex` to the member's private account
 * `recipient`. The units are burned while the proposal is open or once it paid, and come back
 * if it is cancelled or rejected. Only one can be open at a time, and nothing is recorded after
 * an open one, so a cash-out never changes the entries before or after it.
 */
export interface RedemptionEntry {
  readonly kind: "redemption";
  readonly seq: number;
  readonly member: string;
  readonly recipient: string;
  readonly transactionIndex: bigint;
  readonly payMint: string;
  readonly amountBase: bigint;
  readonly decimals: number;
  readonly price: EntryPrice;
  readonly payoutMicroUsd: bigint;
  readonly navBeforeMicroUsd: bigint;
  readonly unitsBefore: bigint;
  readonly units: bigint;
  readonly recordedAtSec: number;
}

export type AnyEntry = LedgerEntry | RedemptionEntry;

export const isRedemption = (e: AnyEntry): e is RedemptionEntry => "kind" in e && e.kind === "redemption";
export const contributions = (entries: readonly AnyEntry[]): LedgerEntry[] => entries.filter((e): e is LedgerEntry => !isRedemption(e));

/** What the chain says about a cash-out's proposal and payment, read with the club key. */
export type RedemptionCheck =
  | { readonly kind: "open" } // proposal still being voted on, approved or executing: units stay burned
  | { readonly kind: "void" } // cancelled or rejected: nothing was paid, the units come back
  | { readonly kind: "paid"; readonly payMint: string; readonly amountBase: bigint }
  | { readonly kind: "unconfirmed"; readonly reason: string };

export const redemptionKey = (transactionIndex: bigint): string => transactionIndex.toString();

export interface CheckedLedger {
  readonly totalUnits: bigint;
  readonly byMember: ReadonlyMap<string, bigint>;
  readonly entries: readonly AnyEntry[];
  /** The cash-out still waiting for its vote, if any. Its payout is still in the vault. */
  readonly open: RedemptionEntry | undefined;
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
  if (!isCoinGeckoSource(entry.price.source)) return refuse("LEDGER_BROKEN", `${where} used a price from ${entry.price.source}, not CoinGecko`);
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

/** The payout a cash-out of `units` is owed, and its amount in `price`'s token (both rounded down). */
export function redemptionPayout(units: bigint, memberUnits: bigint, navMicroUsd: bigint, unitsOutstanding: bigint, decimals: number, price: UsdPrice): Result<{ payoutMicroUsd: bigint; amountBase: bigint }> {
  const payout = payoutForRedemption(units, memberUnits, { kind: "complete", navMicroUsd, lines: [] }, unitsOutstanding);
  if (!payout.ok) return payout;
  const amountBase = baseForMicroUsd(payout.value, decimals, price);
  if (amountBase <= 0n) return refuse("AMOUNT_TOO_SMALL", "these units are worth less than the smallest amount that can be paid");
  return accept({ payoutMicroUsd: payout.value, amountBase });
}

/** Units burned by this cash-out (0 if void), or a refusal. */
function checkRedemption(entry: RedemptionEntry, index: number, last: boolean, unitsSoFar: bigint, memberUnits: bigint, check: RedemptionCheck | undefined, maxPriceAgeSec: number): Result<bigint> {
  const where = `entry ${index} (cash-out)`;
  if (entry.seq !== index) return refuse("LEDGER_BROKEN", `${where} has sequence ${entry.seq}`);
  if (!isCoinGeckoSource(entry.price.source)) return refuse("LEDGER_BROKEN", `${where} used a price from ${entry.price.source}, not CoinGecko`);
  const age = entry.recordedAtSec - entry.price.pricedAtSec;
  if (age < 0 || age > maxPriceAgeSec) return refuse("LEDGER_BROKEN", `${where} used a price ${age}s old`);
  if (entry.unitsBefore !== unitsSoFar) return refuse("LEDGER_BROKEN", `${where} says ${entry.unitsBefore} units before it; the entries before it add up to ${unitsSoFar}`);
  const owed = redemptionPayout(entry.units, memberUnits, entry.navBeforeMicroUsd, entry.unitsBefore, entry.decimals, entry.price.usd);
  if (!owed.ok) return refuse("LEDGER_BROKEN", `${where}: ${owed.detail}`);
  if (owed.value.payoutMicroUsd !== entry.payoutMicroUsd || owed.value.amountBase !== entry.amountBase) {
    return refuse("LEDGER_BROKEN", `${where} pays ${entry.amountBase}; the formula gives ${owed.value.amountBase}`);
  }
  if (check === undefined || check.kind === "unconfirmed") {
    return refuse("REDEMPTION_UNCONFIRMED", `${where}: ${check === undefined ? "its proposal wasn't checked" : check.reason}`);
  }
  if (check.kind === "void") return accept(0n);
  if (check.kind === "open") {
    if (!last) return refuse("LEDGER_BROKEN", `${where} is still open, yet entries were recorded after it`);
    return accept(entry.units);
  }
  if (check.payMint !== entry.payMint || check.amountBase !== entry.amountBase) {
    return refuse("LEDGER_BROKEN", `${where} should pay ${entry.amountBase} of ${entry.payMint}; the vault paid ${check.amountBase} of ${check.payMint}`);
  }
  return accept(entry.units);
}

/**
 * Every entry checked in order. `payments` maps a payment signature to what the chain shows;
 * `redemptions` maps a cash-out's proposal index (`redemptionKey`) to what happened to it.
 */
export function checkLedger(
  entries: readonly AnyEntry[],
  payments: ReadonlyMap<string, PaymentCheck>,
  maxPriceAgeSec: number,
  redemptions: ReadonlyMap<string, RedemptionCheck> = new Map(),
): Result<CheckedLedger> {
  const claimed = new Set<string>();
  const proposals = new Set<string>();
  const byMember = new Map<string, bigint>();
  let total = 0n;
  let open: RedemptionEntry | undefined;
  for (const [index, entry] of entries.entries()) {
    if (isRedemption(entry)) {
      const key = redemptionKey(entry.transactionIndex);
      if (proposals.has(key)) return refuse("LEDGER_BROKEN", `proposal ${key} is claimed by two cash-outs`);
      proposals.add(key);
      const check = redemptions.get(key);
      const burned = checkRedemption(entry, index, index === entries.length - 1, total, byMember.get(entry.member) ?? 0n, check, maxPriceAgeSec);
      if (!burned.ok) return burned;
      total -= burned.value;
      byMember.set(entry.member, (byMember.get(entry.member) ?? 0n) - burned.value);
      if (check?.kind === "open") open = entry;
      continue;
    }
    if (claimed.has(entry.signature)) return refuse("LEDGER_BROKEN", `payment ${entry.signature} is claimed twice`);
    claimed.add(entry.signature);
    const ok = checkEntry(entry, index, total, payments.get(entry.signature), maxPriceAgeSec);
    if (!ok.ok) return ok;
    total += entry.units;
    byMember.set(entry.member, (byMember.get(entry.member) ?? 0n) + entry.units);
  }
  for (const [member, units] of byMember) if (units === 0n) byMember.delete(member);
  return accept({ totalUnits: total, byMember, entries, open });
}

export interface NewRedemption {
  readonly seq: number;
  readonly member: string;
  readonly recipient: string;
  readonly transactionIndex: bigint;
  readonly payMint: string;
  readonly decimals: number;
  readonly price: EntryPrice;
  readonly nav: Nav; // the club's value now (no cash-out open)
  readonly units: bigint;
  readonly ledger: CheckedLedger;
  /** The vault's private balance of `payMint`. */
  readonly available: bigint;
  readonly recordedAtSec: number;
}

/** The entry for a cash-out about to be proposed. Refuses while another one is open. */
export function redemptionEntry(r: NewRedemption): Result<RedemptionEntry> {
  if (r.ledger.open !== undefined) return refuse("REDEMPTION_OPEN", `cash-out #${r.ledger.open.transactionIndex} is still waiting for its vote`);
  if (r.nav.kind === "incomplete") return refuse("NAV_INCOMPLETE", `club value unknown: no fresh price for ${r.nav.missing.join(", ")}`);
  if (!isCoinGeckoSource(r.price.source)) return refuse("PRICE_NOT_COINGECKO", `the payout price came from ${r.price.source}`);
  const memberUnits = r.ledger.byMember.get(r.member) ?? 0n;
  const owed = redemptionPayout(r.units, memberUnits, r.nav.navMicroUsd, r.ledger.totalUnits, r.decimals, r.price.usd);
  if (!owed.ok) return owed;
  if (owed.value.amountBase > r.available) {
    return refuse("REDEMPTION_NEEDS_CASH", `the payout is ${owed.value.amountBase} base units; the vault holds ${r.available} privately`);
  }
  return accept({
    kind: "redemption",
    seq: r.seq,
    member: r.member,
    recipient: r.recipient,
    transactionIndex: r.transactionIndex,
    payMint: r.payMint,
    amountBase: owed.value.amountBase,
    decimals: r.decimals,
    price: r.price,
    payoutMicroUsd: owed.value.payoutMicroUsd,
    navBeforeMicroUsd: r.nav.navMicroUsd,
    unitsBefore: r.ledger.totalUnits,
    units: r.units,
    recordedAtSec: r.recordedAtSec,
  });
}

/**
 * The club's value for members while a cash-out is open: its payout is still in the vault but
 * already owed. Valued at today's price of the payout token; no price means incomplete.
 */
export function navNetOfOpen(nav: Nav, open: RedemptionEntry | undefined, price: UsdPrice | undefined): Nav {
  if (open === undefined) return nav;
  if (price === undefined) {
    const partial = nav.kind === "complete" ? nav.navMicroUsd : nav.partialMicroUsd;
    return { kind: "incomplete", partialMicroUsd: partial, missing: [...(nav.kind === "incomplete" ? nav.missing : []), open.payMint], lines: nav.lines };
  }
  if (nav.kind === "incomplete") return nav;
  const owed = valueMicroUsd(open.amountBase, open.decimals, price);
  return { kind: "complete", navMicroUsd: nav.navMicroUsd > owed ? nav.navMicroUsd - owed : 0n, lines: nav.lines };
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
  if (!isCoinGeckoSource(c.price.source)) return refuse("PRICE_NOT_COINGECKO", `the payment's price came from ${c.price.source}`);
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
