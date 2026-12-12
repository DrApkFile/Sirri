"use client";
// The Clubs tab: the clubs this browser is in, each with its value and your share, read the
// same way the club page reads them (private balance decrypted here, CoinGecko prices, the
// checked shares ledger). Clubs are read one at a time to go easy on the indexer.
import Link from "next/link";
import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { formatUsd } from "@/core/money";
import { navNetOfOpen, sharesOf } from "@/core/shares";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";
import { readLedger } from "@/lib/club/ledgerClient";
import { base64UrlToBytes, loadSnapshot, SOL_KEY } from "@/lib/club/snapshot";
import { loadClubs, type StoredClub } from "@/lib/club/store";
import { DEFAULT_THEMES } from "@/lib/coingecko/themes";
import { SyncCard } from "@/components/club/SyncCard";
import { SYNCED_EVENT } from "@/lib/sync/client";

interface Summary {
  /** Club value for members (an open cash-out left out), or null when a holding has no fresh price. */
  readonly valueMicroUsd: bigint | null;
  /** Units per member from the checked ledger; undefined when the ledger didn't check out. */
  readonly units: ReadonlyMap<string, bigint> | undefined;
  readonly totalUnits: bigint;
  readonly pricedAtSec: number | undefined;
}

type RowState = { kind: "waiting" } | { kind: "reading" } | { kind: "ready"; summary: Summary } | { kind: "failed" };

const themeName = (id: string) => DEFAULT_THEMES.find((t) => t.id === id)?.name ?? id.replace(/-/g, " ");
const percent = (bps: bigint) => `${bps / 100n}.${(bps % 100n).toString().padStart(2, "0")}%`;

async function summarise(club: StoredClub): Promise<Summary> {
  const seed = base64UrlToBytes(club.seedB64u);
  const snap = await loadSnapshot(club, seed, () => undefined);
  const read = await readLedger(seed, snap.history, snap.redemptions);
  const checked = read.ok && read.value.checked.ok ? read.value.checked.value : undefined;
  const sol = snap.prices.get(SOL_KEY);
  const nav = navNetOfOpen(snap.nav, checked?.open, sol?.kind === "priced" ? sol.usd : undefined);
  return {
    valueMicroUsd: nav.kind === "complete" ? nav.navMicroUsd : null,
    units: checked === undefined ? undefined : new Map(sharesOf(checked, nav).map((s) => [s.member, s.units])),
    totalUnits: checked?.totalUnits ?? 0n,
    pricedAtSec: snap.newestPriceSec,
  };
}

export function ClubsHome() {
  const [clubs, setClubs] = useState<StoredClub[] | null>(null);
  const [rows, setRows] = useState<ReadonlyMap<string, RowState>>(new Map());
  const { publicKey } = useWallet();
  const me = publicKey?.toBase58();

  useEffect(() => {
    setClubs(loadClubs());
    // Another device's clubs arrive by sync (D21): show them without a reload.
    const onSynced = (e: Event) => {
      if ((e as CustomEvent<string[]>).detail.includes("sirri.clubs.v1")) setClubs(loadClubs());
    };
    window.addEventListener(SYNCED_EVENT, onSynced);
    return () => window.removeEventListener(SYNCED_EVENT, onSynced);
  }, []);

  useEffect(() => {
    if (clubs === null || clubs.length === 0) return;
    let cancelled = false;
    const set = (multisig: string, state: RowState) => {
      if (!cancelled) setRows((prev) => new Map(prev).set(multisig, state));
    };
    void (async () => {
      for (const c of clubs) {
        if (cancelled) return;
        set(c.multisig, { kind: "reading" });
        try {
          set(c.multisig, { kind: "ready", summary: await summarise(c) });
        } catch (e) {
          // One unreadable club shows "—"; the others still load. Logged for the console only.
          console.warn("club summary failed", c.multisig, e);
          set(c.multisig, { kind: "failed" });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [clubs]);

  if (clubs === null) return <p className="muted">Opening your clubs…</p>;

  const pricedAt = [...rows.values()].flatMap((r) => (r.kind === "ready" && r.summary.pricedAtSec !== undefined ? [r.summary.pricedAtSec] : []));

  return (
    <>
      <div className="page-head">
        <h1>Your clubs</h1>
        <Link className="btn" href="/clubs/new">
          Start a club
        </Link>
      </div>
      {clubs.length === 0 ? (
        <section className="card">
          <h2>No clubs yet</h2>
          <p>Start a club and share its invite link, or open an invite link a friend sent you.</p>
          <ol>
            <li>Start a club and share its invite link. The link holds the key that lets members see inside.</li>
            <li>Members add money privately.</li>
            <li>Pick something to buy. Members approve it, and the club buys it privately at a CoinGecko price.</li>
            <li>Everyone sees their share, valued with live CoinGecko prices.</li>
          </ol>
          <p>
            <Link className="btn secondary" href="/demo">
              See a demo club
            </Link>
          </p>
        </section>
      ) : (
        <>
          <ul className="club-list">
            {clubs.map((c) => (
              <li key={c.multisig}>
                <ClubCard club={c} state={rows.get(c.multisig) ?? { kind: "waiting" }} me={me} />
              </li>
            ))}
          </ul>
          <CoinGeckoAttribution {...(pricedAt.length === 0 ? {} : { pricedAtSec: Math.max(...pricedAt) })} />
        </>
      )}
      <SyncCard />
    </>
  );
}

function ClubCard({ club, state, me }: { club: StoredClub; state: RowState; me: string | undefined }) {
  let value = "—";
  let share: string = "—";
  if (state.kind === "ready") {
    const s = state.summary;
    if (s.valueMicroUsd !== null) value = formatUsd(s.valueMicroUsd);
    if (me === undefined) share = "Connect wallet";
    else if (s.units !== undefined) {
      const mine = s.units.get(me) ?? 0n;
      share = s.totalUnits === 0n ? "0.00%" : percent((mine * 10_000n) / s.totalUnits);
    }
  }
  const reading = state.kind === "reading" || state.kind === "waiting";
  return (
    <Link href={`/club/${club.multisig}`} className="club-card">
      <span className="club-avatar" aria-hidden="true">
        {club.name.trim().slice(0, 1).toUpperCase()}
      </span>
      <span className="club-main">
        <span className="club-name">{club.name}</span>
        <span className="muted">{themeName(club.theme)}</span>
      </span>
      <span className="club-figures">
        <span className="club-figure">
          <span className="club-figure-label">Value</span>
          <span className="club-figure-value">{reading ? <span className="shimmer">Reading…</span> : value}</span>
        </span>
        <span className="club-figure">
          <span className="club-figure-label">Your share</span>
          <span className="club-figure-value">{reading ? <span className="shimmer">…</span> : share}</span>
        </span>
      </span>
    </Link>
  );
}
