// On-demand test mirrors (task 22 step 3, D13): the rules, as pure functions. When a club first
// buys a pasted token on devnet, the dealer makes a devnet copy of it priced from the real token.
// The guards against someone making many: the bar (src/core/buyBar.ts), a rate limit and a floor
// on the dealer's devnet SOL. One mirror per real token: its devnet mint is derived from the
// dealer and the real mint, so a second attempt lands on the same address.
import { baseForMicroUsd, MICRO_PER_USD, type UsdPrice } from "@/core/money";
import type { MirrorAsset } from "./inventory";

export interface MirrorLimits {
  /** New mirrors per rolling hour and per rolling day, for the whole server. */
  readonly perHour: number;
  readonly perDay: number;
  /** Refuse to make one when the dealer's public devnet SOL is below this (lamports). */
  readonly minDealerLamports: bigint;
  /** A claim older than this (seconds) with no mirror is taken to have died and can be retried. */
  readonly claimTimeoutSec: number;
  /** The dealer's private inventory of a new mirror, worth about this much (USD) at creation. */
  readonly inventoryUsd: bigint;
}

export const MIRROR_LIMITS: MirrorLimits = { perHour: 3, perDay: 10, minDealerLamports: 100_000_000n, claimTimeoutSec: 600, inventoryUsd: 50_000n };

/** u64 tops out at 2^64 − 1; stay well under it. */
const MAX_UNITS = 2n ** 62n;

export interface MirrorRecord {
  readonly mainnetMint: string;
  readonly devnetMint: string;
  readonly seed: string;
  readonly symbol: string;
  readonly name: string;
  readonly decimals: number;
  readonly coingeckoId: string | null;
  readonly status: "creating" | "ready";
  readonly claimedAtSec: number;
  readonly readyAtSec?: number;
  readonly signatures: { readonly createAndMint?: string; readonly deposit?: string; readonly pendingDeposit?: string };
}

export interface MirrorRegistry {
  readonly mirrors: Record<string, MirrorRecord>;
}

export type RateCheck = { readonly ok: true } | { readonly ok: false; readonly retryAfterSec: number; readonly window: "hour" | "day" };

/** Counts every mirror claimed (made or being made) in the last hour and day. */
export function rateCheck(registry: MirrorRegistry, nowSec: number, limits: MirrorLimits): RateCheck {
  const times = Object.values(registry.mirrors)
    .map((m) => m.claimedAtSec)
    .sort((a, b) => a - b);
  const since = (sec: number) => times.filter((t) => t > nowSec - sec);
  const hour = since(3_600);
  if (hour.length >= limits.perHour) return { ok: false, window: "hour", retryAfterSec: hour[0]! + 3_600 - nowSec };
  const day = since(86_400);
  if (day.length >= limits.perDay) return { ok: false, window: "day", retryAfterSec: day[0]! + 86_400 - nowSec };
  return { ok: true };
}

export type ClaimDecision =
  | { readonly kind: "ready"; readonly record: MirrorRecord }
  | { readonly kind: "busy"; readonly sinceSec: number }
  | { readonly kind: "claim" }
  | { readonly kind: "rate_limited"; readonly check: Extract<RateCheck, { ok: false }> };

/**
 * What to do with a request for the mirror of `mainnetMint`: hand back a ready one, wait for one
 * being made, take over a claim that timed out, or claim a new one if the rate limit allows.
 */
export function decideClaim(registry: MirrorRegistry, mainnetMint: string, nowSec: number, limits: MirrorLimits): ClaimDecision {
  const existing = registry.mirrors[mainnetMint];
  if (existing?.status === "ready") return { kind: "ready", record: existing };
  if (existing?.status === "creating" && nowSec - existing.claimedAtSec < limits.claimTimeoutSec) return { kind: "busy", sinceSec: existing.claimedAtSec };
  if (existing !== undefined) return { kind: "claim" }; // a timed-out claim: the chain is read again before anything is sent
  const rate = rateCheck(registry, nowSec, limits);
  return rate.ok ? { kind: "claim" } : { kind: "rate_limited", check: rate };
}

/** Base units of the mirror for the dealer's inventory: `inventoryUsd` at the real token's price. */
export function inventoryUnits(price: UsdPrice, decimals: number, limits: Pick<MirrorLimits, "inventoryUsd">): bigint {
  const units = baseForMicroUsd(limits.inventoryUsd * MICRO_PER_USD, decimals, price);
  return units > MAX_UNITS ? MAX_UNITS : units;
}

/** "tWIF": a test mirror's symbol, from the real token's (letters and digits only, at most 10). */
export function mirrorSymbol(realSymbol: string): string {
  const clean = realSymbol.replace(/[^A-Za-z0-9]/g, "").slice(0, 10);
  return `t${clean === "" ? "TOKEN" : clean}`;
}

/** The inventory entry for a ready on-demand mirror, labelled "test mirror" like the others. */
export function mirrorAssetOf(r: MirrorRecord): MirrorAsset {
  const real = r.name.replace(/[^\p{L}\p{N} .&'()-]/gu, "").slice(0, 60).trim();
  const realSymbol = r.symbol.slice(1);
  return {
    symbol: r.symbol,
    name: `${real === "" ? realSymbol : real} (${realSymbol}), test mirror`,
    realName: `${real === "" ? realSymbol : real} (${realSymbol})`,
    devnetMint: r.devnetMint,
    decimals: r.decimals,
    pricedBy: { kind: "solana_mint", mainnetMint: r.mainnetMint },
    coingeckoId: r.coingeckoId ?? `onchain:${r.mainnetMint}`,
    mintSeed: r.seed,
    onDemand: true,
  };
}
