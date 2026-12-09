"use client";
// "Widely held on Solana": tokens from CoinGecko's pool megafilter that pass Sirri's holder
// filter (at least 1,000 holders, the 10 largest holding at most half). The reply has no
// per-token holder numbers, so the card states the filter rather than showing any.
import { useEffect, useState } from "react";
import Link from "next/link";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";
import { apiFetch } from "@/lib/club/apiFetch";
import { parsePicks, PICK_FILTER, PICKS_PATH, type ThemePick } from "@/lib/coingecko/picks";
import { TEST_MIRRORS } from "@/lib/dealer/inventory";

const LIMIT = 8;
const count = (n: number) => n.toLocaleString("en-US");
const volume = (text: string | null) => {
  if (text === null) return "—";
  const n = Number(text);
  if (!Number.isFinite(n)) return "—";
  return n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(1)}M` : `$${Math.round(n).toLocaleString("en-US")}`;
};
const change = (n: number | null) => (n === null ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(2)}%`);

export function ThemePicks() {
  const [picks, setPicks] = useState<ThemePick[] | "loading" | "failed">("loading");
  const [readAt, setReadAt] = useState<number | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiFetch(`/api/cg${PICKS_PATH}`, { method: "GET" }, []);
        const parsed = res.ok ? parsePicks((await res.json()) as unknown, LIMIT) : undefined;
        if (!cancelled) {
          setPicks(parsed ?? "failed");
          setReadAt(Math.floor(Date.now() / 1000));
        }
      } catch {
        if (!cancelled) setPicks("failed");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="card">
      <h2>Widely held on Solana</h2>
      <p className="muted">
        The most traded tokens today among those with at least {count(PICK_FILTER.holderCountMin)} holders, where the 10 largest hold at most {PICK_FILTER.top10PctMax}% and its
        pools hold at least ${count(PICK_FILTER.reserveUsdMin)}. Ideas to talk over, not advice.
      </p>
      {picks === "loading" ? <p className="muted">Asking CoinGecko…</p> : null}
      {picks === "failed" ? <p className="muted">CoinGecko&apos;s list isn&apos;t available right now: —</p> : null}
      {Array.isArray(picks) && picks.length === 0 ? <p className="muted">No token passes the filter right now.</p> : null}
      {Array.isArray(picks) && picks.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th>Token</th>
              <th className="num">Traded, 24 h</th>
              <th className="num">24 h</th>
            </tr>
          </thead>
          <tbody>
            {picks.map((p) => {
              const stocked = TEST_MIRRORS.find((m) => m.coingeckoId === p.coinId);
              return (
                <tr key={p.address}>
                  <td>
                    <Link href={`/trail/${p.address}`}>{p.symbol}</Link>
                    {stocked === undefined ? null : <span className="muted"> · the club can buy it ({stocked.symbol}, as a test mirror)</span>}
                  </td>
                  <td className="num">{volume(p.volume24hUsd)}</td>
                  <td className="num">{change(p.change24hPct)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : null}
      <CoinGeckoAttribution {...(readAt === undefined ? {} : { pricedAtSec: readAt })} />
      <details>
        <summary className="muted">Details</summary>
        <p className="muted mono">Source: /onchain/pools/megafilter (networks=solana, holder_count_min, top_10_holders_percentage_max, reserve_in_usd_min, checks=on_coingecko)</p>
      </details>
    </section>
  );
}
