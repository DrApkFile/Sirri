"use client";
// The club, as a member sees it: the private balance (decrypted in this browser with the
// club key), valued with CoinGecko prices, each member's share, adding money, and buys.
import { useCallback, useEffect, useState } from "react";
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

type Load =
  | { kind: "loading"; step: string }
  | { kind: "not_member" }
  | { kind: "ready"; club: StoredClub; seed: Uint8Array; snap: ClubSnapshot }
  | { kind: "error"; club: StoredClub | undefined; message: string };

export function ClubDashboard({ multisig }: { multisig: string }) {
  const [load, setLoad] = useState<Load>({ kind: "loading", step: "Opening club…" });
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    const club = findClub(multisig);
    if (club === undefined) return setLoad({ kind: "not_member" });
    let cancelled = false;
    void (async () => {
      try {
        const seed = base64UrlToBytes(club.seedB64u);
        // A refresh keeps showing the last view (and the cards' results) until the new read is in.
        const snap = await loadSnapshot(club, seed, (step) => {
          if (!cancelled) setLoad((prev) => (prev.kind === "ready" ? prev : { kind: "loading", step }));
        });
        if (!cancelled) setLoad({ kind: "ready", club, seed, snap });
      } catch (e) {
        if (!cancelled) setLoad({ kind: "error", club, message: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [multisig, version]);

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
    <>
      <h1>{club.name}</h1>
      <VaultSetup club={club} seed={seed} />
      <section className="card">
        <h2>Club value</h2>
        <p style={{ fontSize: 32, margin: 0 }}>{nav.kind === "complete" ? formatUsd(nav.navMicroUsd) : `${formatUsd(nav.partialMicroUsd)} + unpriced`}</p>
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
      <section className="card">
        <h2>Invite</h2>
        <p className="mono">{club.inviteUrl}</p>
        <button className="btn secondary" type="button" onClick={() => void navigator.clipboard.writeText(club.inviteUrl)}>
          Copy invite link
        </button>
      </section>
      <PrivacyPanel vault={club.vault} multisig={club.multisig} />
    </>
  );
}
