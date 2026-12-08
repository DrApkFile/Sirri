// Exact money arithmetic. No floats past the parsing edge.
//
// A price is a decimal held exactly: `mantissa × 10^-exponent` USD per one whole token.
// Values are integer micro-USD (1 = $0.000001). Token amounts are integer base units.
import { accept, refuse, type Result } from "./errors";

export const MICRO_PER_USD = 1_000_000n;

export interface UsdPrice {
  readonly mantissa: bigint; // > 0
  readonly exponent: number; // >= 0
}

const DECIMAL = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/;

/** Parses a positive decimal price ("512.34", "1.2e-7", or a JS number) exactly. */
export function parseUsdPrice(raw: string | number): Result<UsdPrice> {
  const text = typeof raw === "number" ? numberToPlain(raw) : raw.trim();
  if (text === null) return refuse("PRICE_MALFORMED", `not a finite number: ${String(raw)}`);
  const m = DECIMAL.exec(text);
  if (m === null) return refuse("PRICE_MALFORMED", `not a decimal: ${text}`);
  const whole = m[1] ?? "0";
  const frac = m[2] ?? "";
  const exp10 = m[3] === undefined ? 0 : Number(m[3]);
  let mantissa = BigInt(whole + frac);
  let exponent = frac.length - exp10;
  if (exponent < 0) {
    mantissa *= 10n ** BigInt(-exponent);
    exponent = 0;
  }
  if (mantissa <= 0n) return refuse("PRICE_MALFORMED", `price must be positive: ${text}`);
  return accept(normalise({ mantissa, exponent }));
}

function numberToPlain(n: number): string | null {
  if (!Number.isFinite(n)) return null;
  // String() gives the shortest round-trip form, possibly "1.2e-7": the regex handles it.
  return String(n);
}

function normalise(p: UsdPrice): UsdPrice {
  let { mantissa, exponent } = p;
  while (exponent > 0 && mantissa % 10n === 0n) {
    mantissa /= 10n;
    exponent -= 1;
  }
  return { mantissa, exponent };
}

/** Value in micro-USD of `amountBase` base units of a token with `decimals`, rounded down. */
export function valueMicroUsd(amountBase: bigint, decimals: number, price: UsdPrice): bigint {
  const num = amountBase * price.mantissa * MICRO_PER_USD;
  const den = 10n ** BigInt(decimals) * 10n ** BigInt(price.exponent);
  return num / den;
}

/**
 * Base units of a token worth at most `microUsd` at `price`, rounded down (a payout from the
 * club: rounding keeps the remainder in the club). valueMicroUsd(result) <= microUsd.
 */
export function baseForMicroUsd(microUsd: bigint, decimals: number, price: UsdPrice): bigint {
  if (microUsd <= 0n) return 0n;
  return (microUsd * 10n ** BigInt(decimals) * 10n ** BigInt(price.exponent)) / (price.mantissa * MICRO_PER_USD);
}

export function ceilDiv(a: bigint, b: bigint): bigint {
  if (b <= 0n) throw new RangeError("ceilDiv: divisor must be positive");
  if (a <= 0n) return a / b; // truncation toward zero is the ceiling for non-positive a
  return (a + b - 1n) / b;
}

/** "$1,234.56" from micro-USD, rounded down to cents. Display only. */
export function formatUsd(micro: bigint): string {
  const negative = micro < 0n;
  const abs = negative ? -micro : micro;
  const cents = abs / 10_000n;
  const dollars = cents / 100n;
  const rest = (cents % 100n).toString().padStart(2, "0");
  const grouped = dollars.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}$${grouped}.${rest}`;
}

/** Micro-USD from a user-typed dollar string ("25", "25.5"). Refuses more than 6 decimals. */
export function parseUsdInput(text: string): Result<bigint> {
  const m = /^(\d{1,12})(?:\.(\d{1,6}))?$/.exec(text.trim());
  if (m === null) return refuse("AMOUNT_NOT_POSITIVE", `not a dollar amount: ${text}`);
  const micro = BigInt(m[1] ?? "0") * MICRO_PER_USD + BigInt((m[2] ?? "").padEnd(6, "0"));
  if (micro <= 0n) return refuse("AMOUNT_NOT_POSITIVE", "amount must be above zero");
  return accept(micro);
}

/** The exact decimal text of a price ("150.12"). Display only. */
export function usdPriceText(p: UsdPrice): string {
  if (p.exponent === 0) return p.mantissa.toString();
  const digits = p.mantissa.toString().padStart(p.exponent + 1, "0");
  return `${digits.slice(0, digits.length - p.exponent)}.${digits.slice(digits.length - p.exponent)}`;
}

/** Base units from a user-typed token amount ("0.25" SOL → 250000000). Refuses more decimals than the token has. */
export function parseTokenInput(text: string, decimals: number): Result<bigint> {
  const m = /^(\d{1,12})(?:\.(\d+))?$/.exec(text.trim());
  if (m === null) return refuse("AMOUNT_NOT_POSITIVE", `not an amount: ${text}`);
  const frac = m[2] ?? "";
  if (frac.length > decimals) return refuse("AMOUNT_TOO_SMALL", `at most ${decimals} decimal places`);
  const base = BigInt(m[1] ?? "0") * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, "0"));
  if (base <= 0n) return refuse("AMOUNT_NOT_POSITIVE", "amount must be above zero");
  return accept(base);
}
