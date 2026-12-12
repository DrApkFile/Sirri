// The five club categories on /community (the owner's list): each is a CoinGecko category, so
// the theme board (src/lib/coingecko/themeBoard.ts) can show how that part of the market moved. Any other theme a club chose sits
// under "Other". Pure.

export const CLUB_CATEGORIES = [
  { id: "xstocks-ecosystem", name: "US stocks" },
  { id: "solana-ecosystem", name: "Solana tokens" },
  { id: "real-world-assets-rwa", name: "Real-world assets" },
  { id: "artificial-intelligence", name: "AI" },
  { id: "decentralized-finance-defi", name: "DeFi" },
] as const;

export type CategoryId = (typeof CLUB_CATEGORIES)[number]["id"] | "other";

/** Which of the five a club's theme falls under (clubs made before 8 Dec saved "xstocks"). */
export function categoryOf(theme: string): CategoryId {
  const id = theme === "xstocks" ? "xstocks-ecosystem" : theme;
  return CLUB_CATEGORIES.find((c) => c.id === id)?.id ?? "other";
}

export type JoinFilter = "all" | "open" | "invite";

/** The /community filters: a category (or all) and Open to join / Invite only (or both). */
export function filterClubs<T extends { theme: string; open: boolean }>(rows: readonly T[], f: { category: CategoryId | "all"; join: JoinFilter }): T[] {
  return rows.filter((r) => (f.category === "all" || categoryOf(r.theme) === f.category) && (f.join === "all" || (f.join === "open") === r.open));
}
