"use client";
// The club, as a member sees it: the private balance (decrypted in this browser with the
// club key), valued with CoinGecko prices, each member's share, adding money, and buys.
import { useCallback, useEffect, useRef, useState } from "react";
import { findClub, type StoredClub } from "@/lib/club/store";
import { base64UrlToBytes, formatAmount, labelFor, loadSnapshot, SOL_KEY, type ClubSnapshot } from "@/lib/club/snapshot";
import { formatUsd, valueMicroUsd } from "@/core/money";
import { navNetOfOpen } from "@/core/shares";
import { readLedger, type LedgerLoad } from "@/lib/club/ledgerClient";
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

  return <ReadyClub club={load.club} seed={load.seed} snap={load.snap} readAt={load.readAt} refreshError={load.refreshError} reload={reload} />;
}


function ReadyClub({ club, seed, snap, readAt, refreshError, reload }: { club: StoredClub; seed: Uint8Array; snap: ClubSnapshot; readAt: number; refreshError: string | undefined; reload: () => void }) {
  const [ledger, setLedger] = useState<LedgerLoad>({ kind: "loading" });
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const read = await readLedger(seed, snap.history, snap.redemptions);
        if (!cancelled) setLedger(read.ok ? { kind: "ready", ledger: read.value } : { kind: "error", refusal: read });
      } catch (e) {
        if (!cancelled) setLedger({ kind: "error", refusal: { detail: e instanceof Error ? e.message : String(e) } });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [seed, snap]);

  // An open cash-out's payout is still in the vault but already owed: the club's value for
  // members leaves it out (its units are already burned).
  const open = ledger.kind === "ready" && ledger.ledger.checked.ok ? ledger.ledger.checked.value.open : undefined;
  const sol = snap.prices.get(SOL_KEY);
  const nav = navNetOfOpen(snap.nav, open, sol?.kind === "priced" ? sol.usd : undefined);
  const owed = open !== undefined && sol?.kind === "priced" ? valueMicroUsd(open.amountBase, open.decimals, sol.usd) : undefined;
  return (
    <LocalCurrencyProvider>
      <h1>{club.name}</h1>
      <CurrencyPicker />
      {refreshError === undefined ? null : (
        <p className="notice">
          Couldn&apos;t refresh the club ({refreshError}). Showing what we read at {new Date(readAt).toLocaleTimeString()}; trying again shortly.
        </p>
      )}
      <VaultSetup club={club} seed={seed} />
      <section className="card">
        <h2>Club value</h2>
        <p style={{ fontSize: 32, margin: 0 }}>{nav.kind === "complete" ? formatUsd(nav.navMicroUsd) : `${formatUsd(nav.partialMicroUsd)} + unpriced`}</p>
        {nav.kind === "complete" ? <p style={{ margin: 0 }}><LocalAmount microUsd={nav.navMicroUsd} /></p> : null}
        {open === undefined ? null : (
          <p className="notice">
            {formatAmount(open.amountBase, open.decimals)} SOL{owed === undefined ? "" : ` (${formatUsd(owed)})`} is owed to cash-out #{open.transactionIndex.toString()} and left out of this value. It stays in the vault until the club pays it out.
          </p>
        )}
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
            {snap.nav.lines.length === 0 ? (
              <tr>
                <td colSpan={3} className="muted">
                  Nothing yet. Add money below to get the club started.
                </td>
              </tr>
            ) : (
              snap.nav.lines.map((line) => (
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
      <Shares club={club} seed={seed} snap={snap} ledger={ledger} nav={nav} onChange={reload} />
      <AddMoney club={club} seed={seed} snap={snap} cashOutOpen={open !== undefined} onDone={reload} />
      <OpenBuys club={club} seed={seed} snap={snap} entries={ledger.kind === "ready" ? ledger.ledger.entries : undefined} onChange={reload} />
      <BuyPanel club={club} seed={seed} snap={snap} cashOutOpen={open !== undefined} onProposed={reload} />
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
