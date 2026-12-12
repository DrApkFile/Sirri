import { describe, expect, it } from "vitest";
import { categoryOf } from "./categories";
import { themeBoard } from "@/lib/coingecko/themeBoard";

const reply = [
  { id: "xstocks-ecosystem", name: "xStocks", market_cap: 1_000_000_000, market_cap_change_24h: 1.5 },
  { id: "artificial-intelligence", name: "AI", market_cap: 30_000_000_000, market_cap_change_24h: -2.25 },
  { id: "meme-token", name: "Meme", market_cap: 50_000_000_000, market_cap_change_24h: 4 },
];

describe("club categories and the theme board", () => {
  it("files themes under the five categories or Other", () => {
    expect(categoryOf("xstocks")).toBe("xstocks-ecosystem");
    expect(categoryOf("decentralized-finance-defi")).toBe("decentralized-finance-defi");
    expect(categoryOf("meme-token")).toBe("other");
  });
  it("shows the five in order with CoinGecko's figures, then other listed themes", () => {
    const board = themeBoard(reply, [{ theme: "meme-token", clubs: 2 }, { theme: "xstocks", clubs: 1 }]);
    expect(board.map((r) => r.id)).toEqual(["xstocks-ecosystem", "solana-ecosystem", "real-world-assets-rwa", "artificial-intelligence", "decentralized-finance-defi", "meme-token"]);
    expect(board[0]).toEqual({ id: "xstocks-ecosystem", name: "US stocks", marketCapUsd: 1_000_000_000, change24hPct: 1.5, clubs: 1 });
    expect(board[1]?.change24hPct).toBeNull();
    expect(board[5]).toMatchObject({ name: "Meme", clubs: 2, change24hPct: 4 });
  });
  it("an unreadable reply leaves every figure empty, never made up", () => {
    expect(themeBoard({ nope: 1 }, []).every((r) => r.change24hPct === null && r.marketCapUsd === null)).toBe(true);
  });
});
