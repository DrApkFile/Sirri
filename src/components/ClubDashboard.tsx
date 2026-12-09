"use client";
// The club, as a member sees it: the private balance (decrypted in this browser with the
// club key), valued with CoinGecko prices, each member's share, adding money, and buys.
import { useCallback, useEffect, useRef, useState } from "react";
import { findClub, type StoredClub } from "@/lib/club/store";
import { base64UrlToBytes, formatAmount, labelFor, loadSnapshot, SOL_KEY, type ClubSnapshot } from "@/lib/club/snapshot";
import { formatUsd, valueMicroUsd } from "@/core/money";
import { navNetOfOpen } from "@/core/shares";
import { readLedger, type LedgerLoad } from "@/lib/club/ledgerClient";
import { readPulse } from "@/lib/club/pulse";
import { browserConnection } from "@/lib/solana/browser";
import { PrivacyPanel } from "@/components/PrivacyPanel";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";
import { VaultSetup } from "@/components/VaultSetup";
import { Shares } from "@/components/Shares";
import { AddMoney } from "@/components/contribute/AddMoney";
import { BuyPanel } from "@/components/buy/BuyPanel";
import { OpenBuys } from "@/components/buy/OpenBuys";
import { ThemeCard } from "@/components/ThemeCard";
import { CommunityListing } from "@/components/CommunityListing";
import { ChatPanel } from "@/components/ChatPanel";
import { CurrencyPicker, LocalAmount, LocalCurrencyProvider } from "@/components/LocalCurrency";

/**
 * How often an open club page checks the club. Each tick reads the pulse (votes and share
 * records, cheap); a change re-reads the votes at once and the whole club with the indexer at
 * least at the slot the change was seen at, replacing any slower read already running. With no
 * change, the club is re-read as before if no read is running (money arriving shows up there).
 */
const POLL_MS = 15_000;

type Load =
  | { kind: "loading"; step: string }
  | { kind: "not_member" }
  | { kind: "ready"; club: StoredClub; seed: Uint8Array; snap: ClubSnapshot; readAt: number; refreshError?: string }
  | { kind: "error"; club: StoredClub | undefined; message: string };

export function ClubDashboard({ multisig }: { multisig: string }) {
  const [load, setLoad] = useState<Load>({ kind: "loading", step: "Opening club…" });
  const [version, setVersion] = useState(0);
  /** Bumped when the pulse sees another member act: the votes list re-reads straight away. */
  const [pulseTick, setPulseTick] = useState(0);
  const inFlight = useRef(false);
  /** The slot the next read must reach (set by a pulse change), so it can't miss what triggered it. */
  const requireSlot = useRef<bigint | undefined>(undefined);
  /** The last pulse seen; undefined = no baseline (the next pulse only records one). */
  const lastPulse = useRef<string | undefined>(undefined);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  /** After this member's own action landed: re-read now and the votes too, and take a fresh pulse baseline. */
  const afterAction = useCallback(() => {
    lastPulse.current = undefined;
    setPulseTick((t) => t + 1);
    setVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    const found = findClub(multisig);
    if (found === undefined) return setLoad({ kind: "not_member" });
    let cancelled = false;
    inFlight.current = true;
    void (async () => {
      try {
        const freshSeed = base64UrlToBytes(found.seedB64u);
        const slot = requireSlot.current;
        // A refresh keeps showing the last view (and the cards' results) until the new read is in.
        const snap = await loadSnapshot(
          found,
          freshSeed,
          (step) => {
            if (!cancelled) setLoad((prev) => (prev.kind === "ready" ? prev : { kind: "loading", step }));
          },
          slot,
        );
        if (cancelled) return;
        if (requireSlot.current === slot) requireSlot.current = undefined;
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

  // Gentle on the indexer: one full read at a time, none while the tab is hidden; a tab coming
  // back into view checks straight away (a covered browser window counts as hidden).
  useEffect(() => {
    const found = findClub(multisig);
    if (found === undefined) return;
    const seed = base64UrlToBytes(found.seedB64u);
    let checking = false;
    async function tick() {
      if (checking || document.visibilityState !== "visible") return;
      checking = true;
      try {
        const pulse = await readPulse(browserConnection(window.location.origin), multisig, seed);
        const changed = pulse !== undefined && lastPulse.current !== undefined && pulse.key !== lastPulse.current;
        if (pulse !== undefined) lastPulse.current = pulse.key;
        if (changed) {
          requireSlot.current = BigInt(pulse.slot);
          setPulseTick((t) => t + 1);
          setVersion((v) => v + 1); // replaces a read already running: it may predate the change
        } else if (!inFlight.current) {
          setVersion((v) => v + 1);
        }
      } finally {
        checking = false;
      }
    }
    const timer = setInterval(() => void tick(), POLL_MS);
    const onVisible = () => void tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [multisig]);

  if (load.kind === "not_member") {
    return (
      <section className="card">
        <h1>Private club</h1>
        <p>Open your invite link to see inside this club.</p>
        <p className="muted">Only members can see what a club holds: the key that opens it travels in the invite link and stays in your browser. Sirri&apos;s server doesn&apos;t have it.</p>
      </section>
    );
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

  return <ReadyClub club={load.club} seed={load.seed} snap={load.snap} readAt={load.readAt} refreshError={load.refreshError} reload={afterAction} pulseTick={pulseTick} />;
}


function ReadyClub({ club, seed, snap, readAt, refreshError, reload, pulseTick }: { club: StoredClub; seed: Uint8Array; snap: ClubSnapshot; readAt: number; refreshError: string | undefined; reload: () => void; pulseTick: number }) {
  const [ledger, setLedger] = useState<LedgerLoad>({ kind: "loading" });
  const [tab, setTab] = useState<"club" | "chat">("club");
  const [unread, setUnread] = useState(0);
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
      <div className="tabs club-tabs" role="tablist" aria-label="Club">
        <button type="button" role="tab" aria-selected={tab === "club"} className={tab === "club" ? "tab active" : "tab"} onClick={() => setTab("club")}>
          Club
        </button>
        <button type="button" role="tab" aria-selected={tab === "chat"} className={tab === "chat" ? "tab active" : "tab"} onClick={() => setTab("chat")}>
          Chat
          {unread > 0 ? (
            <span className="badge" aria-label={`${unread} new`}>
              {unread}
            </span>
          ) : null}
        </button>
      </div>
      <div hidden={tab !== "chat"}>
        <ChatPanel club={club} seed={seed} visible={tab === "chat"} onUnread={setUnread} />
      </div>
      <div hidden={tab !== "club"}>
      <CurrencyPicker />
      {refreshError === undefined ? null : (
        <p className="notice">
          Couldn&apos;t refresh the club ({refreshError}). Showing what we read at {new Date(readAt).toLocaleTimeString()}; trying again shortly.
        </p>
      )}
      <VaultSetup club={club} seed={seed} />
      <section className="card">
        <h2>Club value</h2>
        <p className="big-value">{nav.kind === "complete" ? formatUsd(nav.navMicroUsd) : `${formatUsd(nav.partialMicroUsd)} + unpriced`}</p>
        {nav.kind === "complete" ? <p style={{ margin: 0 }}><LocalAmount microUsd={nav.navMicroUsd} /></p> : null}
        {open === undefined ? null : (
          <p className="notice">
            {formatAmount(open.amountBase, open.decimals)} SOL{owed === undefined ? "" : ` (${formatUsd(owed)})`} is owed to cash-out #{open.transactionIndex.toString()} and left out of this value. It stays in the club&apos;s account until the club pays it out.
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
      <OpenBuys club={club} seed={seed} snap={snap} entries={ledger.kind === "ready" ? ledger.ledger.entries : undefined} pulseTick={pulseTick} onChange={reload} />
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
      </div>
    </LocalCurrencyProvider>
  );
}
