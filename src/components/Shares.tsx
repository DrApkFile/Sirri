"use client";
// Each member's share of the club, from the encrypted ledger (D8), checked entry by entry
// against the club's own private history. If any check fails, shares show "—".
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { formatUsd } from "@/core/money";
import { sharesOf } from "@/core/shares";
import type { Refusal } from "@/core/errors";
import { readLedger, type LedgerView } from "@/lib/club/ledgerClient";
import { forgetUnrecorded, loadUnrecorded, type Unrecorded } from "@/lib/club/contribute";
import { recordPayment } from "@/lib/club/recordPayment";
import { findMyPayments } from "@/lib/club/findPayments";
import { REFUSAL_TEXT } from "@/components/refusalText";
import { shortAddress, type ClubSnapshot } from "@/lib/club/snapshot";
import type { StoredClub } from "@/lib/club/store";
import { Refused } from "@/components/Refused";
import { LocalAmount } from "@/components/LocalCurrency";

type View = { kind: "loading" } | { kind: "ready"; ledger: LedgerView } | { kind: "error"; refusal: Refusal | { detail: string } };

const percent = (bps: bigint) => `${bps / 100n}.${(bps % 100n).toString().padStart(2, "0")}%`;

export function Shares({ club, seed, snap, onChange }: { club: StoredClub; seed: Uint8Array; snap: ClubSnapshot; onChange: () => void }) {
  const { publicKey, signMessage } = useWallet();
  const me = publicKey?.toBase58();
  const [view, setView] = useState<View>({ kind: "loading" });
  const [unrecorded, setUnrecorded] = useState<Unrecorded[]>([]);
  const [recording, setRecording] = useState<{ busy: boolean; message: ReactNode }>({ busy: false, message: null });

  useEffect(() => {
    let cancelled = false;
    setUnrecorded(loadUnrecorded(club.multisig));
    void (async () => {
      try {
        const read = await readLedger(seed, snap.history, snap.redemptions);
        if (!cancelled) setView(read.ok ? { kind: "ready", ledger: read.value } : { kind: "error", refusal: read });
      } catch (e) {
        if (!cancelled) setView({ kind: "error", refusal: { detail: e instanceof Error ? e.message : String(e) } });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [club.multisig, seed, snap]);

  const record = useCallback(
    async (u: Unrecorded) => {
      try {
        const done = await recordPayment(club, seed, u, (step) => setRecording({ busy: true, message: step }));
        if (done.ok || done.code === "QUOTE_USED") forgetUnrecorded(u.signature);
        setRecording({ busy: false, message: done.ok ? "Your share is recorded." : <Refused code={done.code} detail={done.detail} /> });
        if (done.ok) onChange();
      } catch (e) {
        setRecording({ busy: false, message: e instanceof Error ? e.message : String(e) });
      }
    },
    [club, seed, onChange],
  );

  const find = useCallback(async () => {
    if (publicKey === null || signMessage === undefined) return setRecording({ busy: false, message: "Connect your member wallet first." });
    try {
      setRecording({ busy: true, message: "Starting…" });
      const found = await findMyPayments(club, seed, { address: publicKey.toBase58(), signMessage }, (step) => setRecording({ busy: true, message: step }));
      if (!found.ok) return setRecording({ busy: false, message: <Refused code={found.code} detail={found.detail} /> });
      const { recorded, alreadyRecorded, blocked, failed } = found.value;
      for (const p of recorded) forgetUnrecorded(p.signature);
      const lines: string[] = [];
      lines.push(recorded.length === 0 ? "No missing payments of yours were found." : `Recorded ${recorded.length} payment${recorded.length === 1 ? "" : "s"} of yours.`);
      if (alreadyRecorded > 0) lines.push(`${alreadyRecorded} already counted.`);
      if (blocked.length > 0) lines.push(`${blocked.length} can't be counted yet: an earlier payment into the club isn't counted. The member who made it should use "Find my payments" first, then try again.`);
      for (const f of failed) lines.push(`One payment couldn't be recorded: ${REFUSAL_TEXT[f.code]}`);
      setRecording({ busy: false, message: lines.join(" ") });
      if (recorded.length > 0) onChange();
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      setRecording({ busy: false, message: /user rejected|rejected the request/i.test(text) ? "You cancelled in your wallet. Nothing changed." : text });
    }
  }, [club, seed, publicKey, signMessage, onChange]);

  const mine = unrecorded.filter((u) => u.member === me);
  return (
    <section className="card">
      <h2>Shares</h2>
      {view.kind === "loading" ? <p className="muted">Checking the club&apos;s share records…</p> : null}
      {view.kind === "error" ? <p className="error">Shares: — {"code" in view.refusal ? <Refused code={view.refusal.code} detail={view.refusal.detail} /> : view.refusal.detail}</p> : null}
      {view.kind === "ready" ? <ShareTable ledger={view.ledger} snap={snap} me={me} /> : null}
      {mine.map((u) => (
        <p key={u.signature} className="notice">
          A payment of yours isn&apos;t counted in the shares yet.{" "}
          <button className="btn secondary" type="button" disabled={recording.busy} onClick={() => void record(u)}>
            Record my share
          </button>
        </p>
      ))}
      {me === undefined ? null : (
        <p className="muted">
          Paid from another browser, or a share missing?{" "}
          <button className="btn secondary" type="button" disabled={recording.busy} onClick={() => void find()}>
            Find my payments
          </button>
        </p>
      )}
      {recording.message === null ? null : <p className="muted">{recording.message}</p>}
    </section>
  );
}

function ShareTable({ ledger, snap, me }: { ledger: LedgerView; snap: ClubSnapshot; me: string | undefined }) {
  if (!ledger.checked.ok) return <p className="error">Shares: — <Refused code={ledger.checked.code} detail={ledger.checked.detail} /></p>;
  const shares = sharesOf(ledger.checked.value, snap.nav);
  return (
    <>
      {shares.length === 0 ? <p className="muted">No one has added money yet.</p> : null}
      {shares.length === 0 ? null : (
        <table>
          <thead>
            <tr>
              <th>Member</th>
              <th className="num">Share</th>
              <th className="num">Worth</th>
            </tr>
          </thead>
          <tbody>
            {shares.map((s) => (
              <tr key={s.member}>
                <td className="mono">
                  {shortAddress(s.member)}
                  {s.member === me ? " (you)" : ""}
                </td>
                <td className="num">{percent(s.shareBps)}</td>
                <td className="num">
                  {s.valueMicroUsd === null ? "—" : formatUsd(s.valueMicroUsd)}
                  <LocalAmount microUsd={s.valueMicroUsd} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted">
        Every payment behind these shares was checked against the club&apos;s private balance in this browser.
        {ledger.durable ? null : " The share records are kept in this server's memory for now: a server restart loses them (the money stays safe)."}
      </p>
    </>
  );
}
