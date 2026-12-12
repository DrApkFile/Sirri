// The theme board on /community: how each club category moved on CoinGecko (from the
// /coins/categories reply the page reads through /api/cg), and how many listed clubs chose it. Pure.
import { CLUB_CATEGORIES } from "@/lib/community/categories";
import { parseCategories, type Category } from "./themes";

export interface BoardRow {
  readonly id: string;
  readonly name: string;
  /** CoinGecko's figures for the category; null shows "—". */
  readonly marketCapUsd: number | null;
  readonly change24hPct: number | null;
  /** Listed clubs with this theme. */
  readonly clubs: number;
}

/**
 * The theme board: the five club categories in their fixed order, then any other theme listed
 * clubs chose, most clubs first. CoinGecko's reply missing or unreadable leaves the figures null.
 */
export function themeBoard(categoriesJson: unknown, listedThemes: readonly { theme: string; clubs: number }[]): BoardRow[] {
  const all = parseCategories(categoriesJson, Number.MAX_SAFE_INTEGER) ?? [];
  const byId = new Map<string, Category>(all.map((c) => [c.id, c]));
  const clubsIn = new Map<string, number>();
  for (const t of listedThemes) {
    const id = t.theme === "xstocks" ? "xstocks-ecosystem" : t.theme;
    clubsIn.set(id, (clubsIn.get(id) ?? 0) + t.clubs);
  }
  const fixed = CLUB_CATEGORIES.map((c) => row(c.id, c.name));
  const others = [...clubsIn.keys()]
    .filter((id) => !CLUB_CATEGORIES.some((c) => c.id === id))
    .map((id) => row(id, byId.get(id)?.name ?? id.replace(/-/g, " ")))
    .sort((a, b) => b.clubs - a.clubs || a.name.localeCompare(b.name));
  return [...fixed, ...others];

  function row(id: string, name: string): BoardRow {
    const c = byId.get(id);
    return { id, name, marketCapUsd: c?.marketCapUsd ?? null, change24hPct: c?.change24hPct ?? null, clubs: clubsIn.get(id) ?? 0 };
  }
}
