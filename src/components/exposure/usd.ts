// CoinGecko's decimal text as dollars, for display only (never used in arithmetic). Missing is "—".
export function usdText(text: string | null, signed = false): string {
  if (text === null) return "—";
  const n = Number(text);
  if (!Number.isFinite(n)) return "—";
  const abs = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (!signed) return `${n < 0 ? "−" : ""}$${abs}`;
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}$${abs}`;
}

export function amountText(text: string | null): string {
  if (text === null) return "—";
  const n = Number(text);
  return Number.isFinite(n) ? n.toLocaleString("en-US", { maximumFractionDigits: n < 1 ? 6 : 2 }) : "—";
}
