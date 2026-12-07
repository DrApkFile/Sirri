// Club units: each member's share. Rounding always favours the club (floor on the way in
// and on the way out), so no sequence of contributions and redemptions can extract value
// beyond price moves. `navMicroUsd` is always the value BEFORE the contribution lands.
import { accept, refuse, type Result } from "./errors";
import type { Nav } from "./nav";

export function unitsForContribution(contributionMicroUsd: bigint, nav: Nav, unitsOutstanding: bigint): Result<bigint> {
  if (contributionMicroUsd <= 0n) return refuse("AMOUNT_NOT_POSITIVE", "contribution must be above zero");
  if (nav.kind === "incomplete") {
    return refuse("NAV_INCOMPLETE", `club value unknown: no fresh price for ${nav.missing.join(", ")}`);
  }
  if (unitsOutstanding === 0n) {
    // First contribution: 1 unit = $0.000001. Value already in the vault with no units would
    // be gifted to this contributor, so refuse until it is accounted for.
    if (nav.navMicroUsd !== 0n) return refuse("NAV_WITHOUT_UNITS", "the club holds value but has no units yet");
    return accept(contributionMicroUsd);
  }
  if (nav.navMicroUsd <= 0n) return refuse("NAV_ZERO", "club value is zero while units exist");
  const units = (contributionMicroUsd * unitsOutstanding) / nav.navMicroUsd;
  if (units === 0n) return refuse("AMOUNT_TOO_SMALL", "contribution is worth less than one unit");
  return accept(units);
}

export function payoutForRedemption(units: bigint, memberUnits: bigint, nav: Nav, unitsOutstanding: bigint): Result<bigint> {
  if (units <= 0n) return refuse("AMOUNT_NOT_POSITIVE", "units to redeem must be above zero");
  if (units > memberUnits) return refuse("UNITS_EXCEED_HOLDING", "you are redeeming more units than you hold");
  if (nav.kind === "incomplete") {
    return refuse("NAV_INCOMPLETE", `club value unknown: no fresh price for ${nav.missing.join(", ")}`);
  }
  if (unitsOutstanding <= 0n || memberUnits > unitsOutstanding) {
    return refuse("NAV_WITHOUT_UNITS", "unit ledger is inconsistent");
  }
  return accept((units * nav.navMicroUsd) / unitsOutstanding);
}
