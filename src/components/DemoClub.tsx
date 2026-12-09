"use client";
// The read-only demo club (task 11): what members of a real devnet test club see, with no
// wallet and no club key. Holdings and shares come from the owner's recorded read
// (src/lib/demo/demo-club.json); their value is worked out here with live CoinGecko prices.
// No buttons: nothing here can sign, vote or pay.
import { useEffect, useState } from "react";
import { formatUsd } from "@/core/money";
import { valueClub, type Nav } from "@/core/nav";
import { sharesOf } from "@/core/shares";
import { demoHoldings, demoLedger, type DemoSnapshot, type DemoTx } from "@/lib/demo/snapshot";
import { fetchPrices, formatAmount, labelFor, PRICE_MAX_AGE_SEC, shortAddress } from "@/lib/club/snapshot";
import { TEST_MIRRORS } from "@/lib/dealer/inventory";
import { STOCKS_CATEGORY, themeCategory } from "@/lib/coingecko/themes";
import { solscanTx } from "@/lib/network";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";
import { MarketCheck } from "@/components/buy/MarketCheck";
import { PrivacyPanel } from "@/components/PrivacyPanel";
import { ThemeCard } from "@/components/ThemeCard";
import { ThemePicks } from "@/components/ThemePicks";
import { CurrencyPicker, LocalAmount, LocalCurrencyProvider } from "@/components/LocalCurrency";

const percent = (bps: bigint) => `${bps / 100n}.${(bps % 100n).toString().padStart(2, "0")}%`;

type Valued = { kind: "loading" } | { kind: "ready"; nav: Nav; newestSec: number | undefined } | { kind: "failed"; message: string };

export function DemoClub({ snapshot, club, transactions }: { snapshot: DemoSnapshot | undefined; club: { multisig: string; vault: string; theme: string }; transactions: readonly DemoTx[] }) {
  const [valued, setValued] = useState<Valued>({ kind: "loading" });

  useEffect(() => {
    if (snapshot === undefined) return;
    let cancelled = false;
    void (async () => {
      try {
        const prices = await fetchPrices([]);
        const times = [...prices.values()].flatMap((p) => (p.kind === "priced" ? [p.pricedAtSec] : []));
        const nav = valueClub(demoHoldings(snapshot), prices, Math.floor(Date.now() / 1000), PRICE_MAX_AGE_SEC);
        if (!cancelled) setValued({ kind: "ready", nav, newestSec: times.length > 0 ? Math.max(...times) : undefined });
      } catch (e) {
        if (!cancelled) setValued({ kind: "failed", message: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [snapshot]);

  const mirror = TEST_MIRRORS[0];
  // Honest about a theme that doesn't match what the club holds (run 3's club: "Solana tokens", holds tSPYx).
  const heldMirror = snapshot === undefined ? undefined : TEST_MIRRORS.find((m) => snapshot.holdings.some((h) => h.mint === m.devnetMint));
  const heldOutsideTheme = heldMirror !== undefined && themeCategory(club.theme) !== STOCKS_CATEGORY ? heldMirror.realName : undefined;
  return (
    <LocalCurrencyProvider>
      <p className="demo-banner">
        <strong>Demo: read-only.</strong> No wallet needed, and nothing here can sign, vote or pay.
      </p>
      <h1>{snapshot?.club.name ?? "Demo club"}</h1>
      <p className="muted">
        A real club on Solana&apos;s test network (test money only), used for Sirri&apos;s recorded test runs.{" "}
        {snapshot === undefined
          ? null
          : `Its holdings and shares below are what its members saw on ${new Date(snapshot.readAt).toUTCString()}, read once with the club key by the club's owner. The key is not in this page or this link: outsiders, this page included, can't read the club. Values use live CoinGecko prices.`}
      </p>
      {snapshot === undefined ? (
        <p className="notice">The demo club&apos;s holdings and shares haven&apos;t been recorded yet. What outsiders see, the market checks and the club&apos;s real transactions are below.</p>
      ) : (
        <>
          <CurrencyPicker />
          <section className="card">
            <h2>Club value</h2>
            {valued.kind === "loading" ? <p className="muted">Getting CoinGecko prices…</p> : null}
            {valued.kind === "failed" ? <p className="error">Couldn&apos;t get prices ({valued.message}): value —</p> : null}
            {valued.kind === "ready" ? (
              <>
                <p className="big-value">{valued.nav.kind === "complete" ? formatUsd(valued.nav.navMicroUsd) : `${formatUsd(valued.nav.partialMicroUsd)} + unpriced`}</p>
                {valued.nav.kind === "complete" ? (
                  <p style={{ margin: 0 }}>
                    <LocalAmount microUsd={valued.nav.navMicroUsd} />
                  </p>
                ) : null}
              </>
            ) : null}
            <table>
              <thead>
                <tr>
                  <th>Holding</th>
                  <th className="num">Amount</th>
                  <th className="num">Value</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.holdings.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="muted">
                      Nothing held at the time of the read.
                    </td>
                  </tr>
                ) : (
                  demoHoldings(snapshot).map((h) => {
                    const line = valued.kind === "ready" ? valued.nav.lines.find((l) => l.holding.mint === h.mint) : undefined;
                    return (
                      <tr key={h.mint}>
                        <td>{labelFor(h.mint)}</td>
                        <td className="num">{formatAmount(h.amountBase, h.decimals)}</td>
                        <td className="num">{line?.value.kind === "valued" ? formatUsd(line.value.microUsd) : "—"}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
            <CoinGeckoAttribution {...(valued.kind === "ready" && valued.newestSec !== undefined ? { pricedAtSec: valued.newestSec } : {})} />
          </section>
          <section className="card">
            <h2>Shares</h2>
            <table>
              <thead>
                <tr>
                  <th>Member</th>
                  <th className="num">Share</th>
                  <th className="num">Worth</th>
                </tr>
              </thead>
              <tbody>
                {sharesOf(demoLedger(snapshot), valued.kind === "ready" ? valued.nav : { kind: "incomplete", partialMicroUsd: 0n, lines: [], missing: [] }).map((s) => (
                  <tr key={s.member}>
                    <td className="mono">{shortAddress(s.member)}</td>
                    <td className="num">{percent(s.shareBps)}</td>
                    <td className="num">
                      {s.valueMicroUsd === null ? "—" : formatUsd(s.valueMicroUsd)}
                      <LocalAmount microUsd={s.valueMicroUsd} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted">
              From {snapshot.ledger.contributions} recorded payment{snapshot.ledger.contributions === 1 ? "" : "s"} and {snapshot.ledger.cashOutsPaid} paid cash-out
              {snapshot.ledger.cashOutsPaid === 1 ? "" : "s"}, each checked against the club&apos;s private history when it was read.
            </p>
            <details>
              <summary className="muted">Details</summary>
              <p className="muted mono">
                Read on Solana {snapshot.network} at slot {snapshot.slot} · multisig {club.multisig} · vault {club.vault}
              </p>
            </details>
          </section>
        </>
      )}
      {mirror === undefined ? null : (
        <>
          <h2 style={{ marginTop: 24 }}>What members check before a buy vote</h2>
          <MarketCheck assetMint={mirror.devnetMint} />
        </>
      )}
      <ThemeCard
        theme={club.theme}
        title="This club's theme"
        {...(heldOutsideTheme === undefined
          ? {}
          : { note: `The members picked this theme when they started the club. A theme suggests what to look at; it doesn't limit what the club can buy. This club voted to buy a test mirror of ${heldOutsideTheme}, which is outside it.` })}
      />
      <ThemePicks />
      <PrivacyPanel vault={club.vault} multisig={club.multisig} />
      <section className="card">
        <h2>This club&apos;s real transactions</h2>
        <p className="muted">Open any of them on Solscan: none names the token bought or shows how much the club holds.</p>
        <ul className="tx-list">
          {transactions.map((t) => (
            <li key={t.signature}>
              {t.label}:{" "}
              <a href={solscanTx(t.signature)} target="_blank" rel="noreferrer" className="mono">
                {t.signature.slice(0, 8)}…
              </a>
            </li>
          ))}
        </ul>
      </section>
    </LocalCurrencyProvider>
  );
}
