"use client";
// The club, as a member sees it: the private balance (decrypted in this browser with the
// club key), valued with CoinGecko prices, each member's share, adding money, and buys.
import { useCallback, useEffect, useRef, useState } from "react";
import { findClub, type StoredClub } from "@/lib/club/store";
import { base64UrlToBytes, formatAmount, labelFor, loadSnapshot, type ClubSnapshot } from "@/lib/club/snapshot";
import { formatUsd } from "@/core/money";
import { PrivacyPanel } from "@/components/PrivacyPanel";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";
import { VaultSetup } from "@/components/VaultSetup";
import { Shares } from "@/components/Shares";
import { AddMoney } from "@/components/contribute/AddMoney";
import { BuyPanel } from "@/components/buy/BuyPanel";
import { OpenBuys } from "@/components/buy/OpenBuys";
import { ThemeCard } from "@/components/ThemeCard";
import { CommunityListing } from "@/components/CommunityListing";
import { CurrencyPicker, LocalAmount, LocalCurrencyProvider } from "@/components/LocalCurrency";

/** How often an open club page re-reads the club, so one member sees another's money arrive. */
const POLL_MS = 15_000;

type Load =
  | { kind: "loading"; step: string }
  | { kind: "not_member" }
  | { kind: "ready"; club: StoredClub; seed: Uint8Array; snap: ClubSnapshot; readAt: number; refreshError?: string }
  | { kind: "error"; club: StoredClub | undefined; message: string };

export function ClubDashboard({ multisig }: { multisig: string }) {
  const [load, setLoad] = useState<Load>({ kind: "loading", step: "Opening club…" });
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const inFlight = useRef(false);

  useEffect(() => {
    const found = findClub(multisig);
    if (found === undefined) return setLoad({ kind: "not_member" });
    let cancelled = false;
    inFlight.current = true;
    void (async () => {
      try {
        const freshSeed = base64UrlToBytes(found.seedB64u);
        // A refresh keeps showing the last view (and the cards' results) until the new read is in.
        const snap = await loadSnapshot(found, freshSeed, (step) => {
          if (!cancelled) setLoad((prev) => (prev.kind === "ready" ? prev : { kind: "loading", step }));
        });
        if (cancelled) return;
        // Keep the same club and key objects across reads so the cards keyed on them don't restart.
        setLoad((prev) =>
          prev.kind === "ready" && prev.club.seedB64u === found.seedB64u
            ? { kind: "ready", club: prev.club, seed: prev.seed, snap, readAt: Date.now() }
            : { kind: "ready", club: found, seed: freshSeed, snap, readAt: Date.now() },
        );
      } catch (e) {
        if (cancelled) return;
        // A failed re-read keeps the last view on screen, saying when it was read; a first load shows the error.
        const message = e instanceof Error ? e.message : String(e);
        setLoad((prev) => (prev.kind === "ready" ? { ...prev, refreshError: message } : { kind: "error", club: found, message }));
      } finally {
        if (!cancelled) inFlight.current = false;
      }
    })();
    return () => {
      cancelled = true;
      inFlight.current = false;
    };
  }, [multisig, version]);

  // Gentle on the indexer: one read at a time, none while the tab is hidden.
  useEffect(() => {
    const timer = setInterval(() => {
      if (!inFlight.current && document.visibilityState === "visible") reload();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [reload]);

  if (load.kind === "not_member") {
    return <p className="notice">This browser isn&apos;t in this club. Open the club&apos;s invite link to see inside.</p>;
  }
  if (load.kind === "loading") return <p className="muted">{load.step}</p>;
  if (load.kind === "error") {
    return (
      <>
        <h1>{load.club?.name ?? "Club"}</h1>
        <p className="error">We couldn&apos;t read the club: {load.message}</p>
        {load.club === undefined ? null : <PrivacyPanel vault={load.club.vault} multisig={load.club.multisig} />}
      </>
    );
  }

  const { club, seed, snap } = load;
  const { nav } = snap;
  return (
    <LocalCurrencyProvider>
      <h1>{club.name}</h1>
      <CurrencyPicker />
      {load.refreshError === undefined ? null : (
        <p className="notice">
          Couldn&apos;t refresh the club ({load.refreshError}). Showing what we read at {new Date(load.readAt).toLocaleTimeString()}; trying again shortly.
        </p>
      )}
      <VaultSetup club={club} seed={seed} />
      <section className="card">
        <h2>Club value</h2>
        <p style={{ fontSize: 32, margin: 0 }}>{nav.kind === "complete" ? formatUsd(nav.navMicroUsd) : `${formatUsd(nav.partialMicroUsd)} + unpriced`}</p>
        {nav.kind === "complete" ? <p style={{ margin: 0 }}><LocalAmount microUsd={nav.navMicroUsd} /></p> : null}
        {nav.kind === "incomplete" ? <p className="notice">Some holdings have no fresh price, so adding money is paused until they do.</p> : null}
        <table>
          <thead>
            <tr>
              <th>Holding</th>
              <th className="num">Amount</th>
              <th className="num">Value</th>
            </tr>
          </thead>
          <tbody>
            {nav.lines.length === 0 ? (
              <tr>
                <td colSpan={3} className="muted">
                  Nothing yet. Add money below to get the club started.
                </td>
              </tr>
            ) : (
              nav.lines.map((line) => (
                <tr key={line.holding.mint}>
                  <td>{labelFor(line.holding.mint)}</td>
                  <td className="num">{formatAmount(line.holding.amountBase, line.holding.decimals)}</td>
                  <td className="num">{line.value.kind === "valued" ? formatUsd(line.value.microUsd) : "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        <CoinGeckoAttribution {...(snap.newestPriceSec === undefined ? {} : { pricedAtSec: snap.newestPriceSec })} />
      </section>
      <Shares club={club} seed={seed} snap={snap} onChange={reload} />
      <AddMoney club={club} seed={seed} snap={snap} onDone={reload} />
      <OpenBuys club={club} seed={seed} snap={snap} onChange={reload} />
      <BuyPanel club={club} seed={seed} snap={snap} onProposed={reload} />
      <ThemeCard theme={club.theme} />
      <section className="card">
        <h2>Invite</h2>
        <p className="mono">{club.inviteUrl}</p>
        <button className="btn secondary" type="button" onClick={() => void navigator.clipboard.writeText(club.inviteUrl)}>
          Copy invite link
        </button>
      </section>
      <CommunityListing club={club} seed={seed} />
      <PrivacyPanel vault={club.vault} multisig={club.multisig} />
    </LocalCurrencyProvider>
  );
}
