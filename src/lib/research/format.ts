// Plain figures for the Research cards and shared chat cards. Pure. A missing figure is "—".
const DASH = "—";

/** "$1.23", "$0.0004123": prices keep their small digits. */
export function priceText(usd: string | number | null | undefined): string {
  const n = typeof usd === "string" ? Number(usd) : usd;
  if (n === null || n === undefined || !Number.isFinite(n) || n < 0) return DASH;
  if (n === 0) return "$0";
  if (n >= 1) return `$${n.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;
  return `$${n.toLocaleString("en-US", { maximumSignificantDigits: 4 })}`;
}

/** "$12.4M": totals are compact. */
export function compactUsd(usd: string | number | null | undefined): string {
  const n = typeof usd === "string" ? Number(usd) : usd;
  if (n === null || n === undefined || !Number.isFinite(n) || n < 0) return DASH;
  return `$${n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 })}`;
}

/** "+12.3%" / "−4.0%" (a real minus sign). */
export function pctText(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return DASH;
  return `${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(1)}%`;
}

export const countText = (n: number | null | undefined): string => (n === null || n === undefined ? DASH : n.toLocaleString("en-US"));
