"use client";
// "Your theme today": the biggest tokens in the club's CoinGecko category, with price and 24 h
// change, and which of them the dealer can sell the club (as a devnet test mirror).
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";
import { apiFetch } from "@/lib/club/apiFetch";
import { DEFAULT_THEMES, marketsPath, parseMarkets, themeCategory, type ThemeToken } from "@/lib/coingecko/themes";
import { TEST_MIRRORS } from "@/lib/dealer/inventory";

const price = (n: number | null) => (n === null ? "—" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 6 : 2 })}`);
const change = (n: number | null) => (n === null ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(2)}%`);

/** `title` and `note` let a page that isn't a member's (the demo) say whose theme it is. */
export function ThemeCard({ theme, title = "Your theme today", note }: { theme: string; title?: string; note?: ReactNode }) {
  const category = themeCategory(theme);
  const [tokens, setTokens] = useState<ThemeToken[] | "loading" | "failed">("loading");
  const [readAt, setReadAt] = useState<number | undefined>(undefined);

  useEffect(() => {
    if (category === undefined) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiFetch(`/api/cg${marketsPath(category)}`, { method: "GET" }, []);
        const parsed = res.ok ? parseMarkets((await res.json()) as unknown) : undefined;
        if (!cancelled) {
          setTokens(parsed ?? "failed");
          setReadAt(Math.floor(Date.now() / 1000));
        }
      } catch {
        if (!cancelled) setTokens("failed");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [category]);

  if (category === undefined) return null;
  const name = DEFAULT_THEMES.find((t) => t.id === category)?.name ?? category.replace(/-/g, " ");
  return (
    <section className="card">
      <h2>
        {title}: {name}
      </h2>
      {note === undefined ? null : <p className="muted">{note}</p>}
      {tokens === "loading" ? <p className="muted">Asking CoinGecko for the biggest names in this theme…</p> : null}
      {tokens === "failed" ? <p className="muted">CoinGecko&apos;s list for this theme isn&apos;t available right now: —</p> : null}
      {Array.isArray(tokens) ? (
        <table>
          <thead>
            <tr>
              <th>Biggest by value</th>
              <th className="num">Price</th>
              <th className="num">24 h</th>
            </tr>
          </thead>
          <tbody>
            {tokens.map((t) => {
              const stocked = TEST_MIRRORS.find((m) => m.coingeckoId === t.id);
              return (
                <tr key={t.id}>
                  <td>
                    {t.name}
                    {stocked === undefined ? null : (
                      <span className="muted">
                        {" "}
                        · the club can buy it ({stocked.symbol}, as a test mirror) · <Link href={`/trail/${stocked.pricedBy.mainnetMint}`}>trail</Link>
                      </span>
                    )}
                  </td>
                  <td className="num">{price(t.priceUsd)}</td>
                  <td className="num">{change(t.change24hPct)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : null}
      <CoinGeckoAttribution {...(readAt === undefined ? {} : { pricedAtSec: readAt })} />
    </section>
  );
}
