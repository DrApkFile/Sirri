"use client";
// Each member's share of the club, from the encrypted ledger (D8), checked entry by entry
// against the club's own private history. If any check fails, shares show "—". On the club's
// Members tab; cashing out is its own sheet (club/CashOutFlow).
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { formatUsd } from "@/core/money";
import type { Nav } from "@/core/nav";
import { sharesOf } from "@/core/shares";
import type { LedgerLoad, LedgerView } from "@/lib/club/ledgerClient";
import { forgetUnrecorded, loadUnrecorded, type Unrecorded } from "@/lib/club/contribute";
import { recordPayment } from "@/lib/club/recordPayment";
import { findMyPayments } from "@/lib/club/findPayments";
import { REFUSAL_TEXT } from "@/components/refusalText";
import type { ClubSnapshot } from "@/lib/club/snapshot";
import { useNameOf } from "@/components/club/NamesContext";
import type { StoredClub } from "@/lib/club/store";
import { Refused } from "@/components/Refused";
import { LocalAmount } from "@/components/LocalCurrency";
import { useToast } from "@/components/ui/Toast";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";

const percent = (bps: bigint) => `${bps / 100n}.${(bps % 100n).toString().padStart(2, "0")}%`;

export function Shares({ club, seed, snap, ledger: view, nav, onChange }: { club: StoredClub; seed: Uint8Array; snap: ClubSnapshot; ledger: LedgerLoad; nav: Nav; onChange: () => void }) {
  const { publicKey, signMessage } = useWallet();
  const toast = useToast();
  const me = publicKey?.toBase58();
  const [unrecorded, setUnrecorded] = useState<Unrecorded[]>([]);
  const [recording, setRecording] = useState<{ busy: boolean; message: ReactNode }>({ busy: false, message: null });

  useEffect(() => {
    setUnrecorded(loadUnrecorded(club.multisig));
  }, [club.multisig, snap]);

  const record = useCallback(
    async (u: Unrecorded) => {
      try {
        const done = await recordPayment(club, seed, u, (step) => setRecording({ busy: true, message: step }));
        if (done.ok || done.code === "QUOTE_USED") forgetUnrecorded(u.signature);
        setRecording({ busy: false, message: done.ok ? "Your share is recorded." : <Refused code={done.code} detail={done.detail} /> });
        toast(done.ok ? "Your share is recorded" : `Not recorded: ${REFUSAL_TEXT[done.code]}`, done.ok ? "ok" : "error");
        if (done.ok) onChange();
      } catch (e) {
        setRecording({ busy: false, message: e instanceof Error ? e.message : String(e) });
      }
    },
    [club, seed, onChange, toast],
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
      toast(lines[0] ?? "Done");
      if (recorded.length > 0) onChange();
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      setRecording({ busy: false, message: /user rejected|rejected the request/i.test(text) ? "You cancelled in your wallet. Nothing changed." : text });
    }
  }, [club, seed, publicKey, signMessage, onChange, toast]);

  const mine = unrecorded.filter((u) => u.member === me);
  return (
    <section className="card">
      <h2>Shares</h2>
      {view.kind === "loading" ? <p className="muted">Checking the club&apos;s share records…</p> : null}
      {view.kind === "error" ? <p className="error">Shares: — {"code" in view.refusal ? <Refused code={view.refusal.code} detail={view.refusal.detail} /> : view.refusal.detail}</p> : null}
      {view.kind === "ready" ? <ShareTable ledger={view.ledger} nav={nav} me={me} /> : null}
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

function ShareTable({ ledger, nav, me }: { ledger: LedgerView; nav: Nav; me: string | undefined }) {
  const nameOf = useNameOf();
  if (!ledger.checked.ok) return <p className="error">Shares: — <Refused code={ledger.checked.code} detail={ledger.checked.detail} /></p>;
  const shares = sharesOf(ledger.checked.value, nav);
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
                <td>
                  <span title={s.member}>{nameOf(s.member)}</span>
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
      {shares.length === 0 ? null : <CoinGeckoAttribution />}
      <p className="muted">
        Every payment behind these shares was checked against the club&apos;s private balance in this browser.
        {ledger.durable ? null : " The share records are kept in this server's memory for now: a server restart loses them (the money stays safe)."}
      </p>
    </>
  );
}
