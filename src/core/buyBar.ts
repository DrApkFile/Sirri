// The bar a pasted token must clear before a club can propose buying it (task 22, step 3).
// Sirri's own thresholds, applied to CoinGecko's data for the real (mainnet) token. Pure.
// Missing data fails the check it belongs to: never assumed fine.

export interface BuyBarLimits {
  /** CoinGecko's price may be at most this old (seconds). */
  readonly maxPriceAgeSec: number;
  /** Money in the token's main pool (both sides, USD) at least this. */
  readonly minMainPoolUsd: number;
  readonly minHolders: number;
  /** The 10 largest holders may own at most this share of the supply (percent). */
  readonly maxTop10Pct: number;
}

export const BUY_BAR: BuyBarLimits = { maxPriceAgeSec: 3_600, minMainPoolUsd: 100_000, minHolders: 1_000, maxTop10Pct: 60 };

export type AuthorityAnswer = "yes" | "no" | "unknown";

export interface BuyBarInput {
  readonly price: { readonly usd: number; readonly pricedAtSec: number } | undefined;
  readonly mainPoolUsd: number | undefined;
  readonly holders: number | undefined;
  readonly freezeAuthority: AuthorityAnswer;
  readonly mintAuthority: AuthorityAnswer;
  readonly top10Pct: number | undefined;
}

export type BarCheckId = "price" | "liquidity" | "holders" | "freeze" | "mint" | "top10";

export interface BarCheck {
  readonly id: BarCheckId;
  /** "pass", "fail", or "warn" (allowed, shown as a warning: only the mint authority). */
  readonly result: "pass" | "fail" | "warn";
  readonly text: string;
}

export interface BuyBar {
  readonly pass: boolean;
  readonly checks: readonly BarCheck[];
}

const money = (usd: number) => `$${Math.round(usd).toLocaleString("en-US")}`;

export function checkBuyBar(input: BuyBarInput, limits: BuyBarLimits, nowSec: number): BuyBar {
  const checks: BarCheck[] = [];
  const add = (id: BarCheckId, result: BarCheck["result"], text: string) => checks.push({ id, result, text });

  const p = input.price;
  if (p === undefined || !(p.usd > 0)) add("price", "fail", "CoinGecko gives no price for it.");
  else if (nowSec - p.pricedAtSec > limits.maxPriceAgeSec) add("price", "fail", `CoinGecko's price is more than ${Math.round(limits.maxPriceAgeSec / 60)} minutes old.`);
  else add("price", "pass", "CoinGecko prices it.");

  if (input.mainPoolUsd === undefined) add("liquidity", "fail", "We couldn't see how much money is in its main pool.");
  else if (input.mainPoolUsd < limits.minMainPoolUsd) add("liquidity", "fail", `Its main pool holds ${money(input.mainPoolUsd)}; the bar is ${money(limits.minMainPoolUsd)}.`);
  else add("liquidity", "pass", `Its main pool holds ${money(input.mainPoolUsd)}.`);

  if (input.holders === undefined) add("holders", "fail", "We couldn't see how many holders it has.");
  else if (input.holders < limits.minHolders) add("holders", "fail", `${input.holders.toLocaleString("en-US")} holders; the bar is ${limits.minHolders.toLocaleString("en-US")}.`);
  else add("holders", "pass", `${input.holders.toLocaleString("en-US")} holders.`);

  if (input.freezeAuthority === "no") add("freeze", "pass", "No one can freeze holders' tokens.");
  else if (input.freezeAuthority === "yes") add("freeze", "fail", "Someone can freeze holders' tokens.");
  else add("freeze", "fail", "We couldn't check whether someone can freeze holders' tokens.");

  if (input.mintAuthority === "no") add("mint", "pass", "No one can create more of it.");
  else if (input.mintAuthority === "yes") add("mint", "warn", "Someone can still create more of it.");
  else add("mint", "warn", "We couldn't check whether someone can create more of it.");

  if (input.top10Pct === undefined) add("top10", "fail", "We couldn't see how much its 10 largest holders own.");
  else if (input.top10Pct > limits.maxTop10Pct) add("top10", "fail", `Its 10 largest holders own ${input.top10Pct.toFixed(1)}%; the bar is ${limits.maxTop10Pct}%.`);
  else add("top10", "pass", `Its 10 largest holders own ${input.top10Pct.toFixed(1)}%.`);

  return { pass: checks.every((c) => c.result !== "fail"), checks };
}
