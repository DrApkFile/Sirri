"use client";
// Each member's share of the club, from the encrypted ledger (D8), checked entry by entry
// against the club's own private history. If any check fails, shares show "—".
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { Result } from "@/core/errors";
import type { ProposedCashOut } from "@/lib/club/cashOut";
import { useWallet } from "@solana/wallet-adapter-react";
import { formatUsd } from "@/core/money";
import type { Nav } from "@/core/nav";
import { redemptionPayout, sharesOf, type CheckedLedger } from "@/core/shares";
import type { LedgerLoad, LedgerView } from "@/lib/club/ledgerClient";
import { proposeCashOut } from "@/lib/club/cashOut";
import { forgetUnrecorded, loadUnrecorded, type Unrecorded } from "@/lib/club/contribute";
import { recordPayment } from "@/lib/club/recordPayment";
import { findMyPayments } from "@/lib/club/findPayments";
import { REFUSAL_TEXT } from "@/components/refusalText";
import { formatAmount, SOL_KEY, shortAddress, type ClubSnapshot } from "@/lib/club/snapshot";
import { PAY_ASSET } from "@/lib/dealer/inventory";
import type { StoredClub } from "@/lib/club/store";
import { Refused } from "@/components/Refused";
import { LocalAmount } from "@/components/LocalCurrency";

const percent = (bps: bigint) => `${bps / 100n}.${(bps % 100n).toString().padStart(2, "0")}%`;

export function Shares({ club, seed, snap, ledger: view, nav, onChange }: { club: StoredClub; seed: Uint8Array; snap: ClubSnapshot; ledger: LedgerLoad; nav: Nav; onChange: () => void }) {
  const { publicKey, signMessage, signTransaction } = useWallet();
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
      {view.kind === "ready" ? <ShareTable ledger={view.ledger} nav={nav} me={me} /> : null}
      {view.kind === "ready" && view.ledger.checked.ok && me !== undefined && signMessage !== undefined && signTransaction !== undefined ? (
        <CashOut
          ledger={view.ledger.checked.value}
          nav={nav}
          snap={snap}
          me={me}
          busy={recording.busy}
          onPropose={async (units, progress) => proposeCashOut(club, seed, { address: me, signMessage, signTransaction }, units, progress)}
          onDone={onChange}
        />
      ) : null}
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

const PERCENTS = [25, 50, 100] as const;

/**
 * Cash out part of your share (PRD §3.4): paid in SOL at the club's value now, privately to your
 * own Gloam account, once the club votes. Only one cash-out can be open at a time.
 */
function CashOut({
  ledger,
  nav,
  snap,
  me,
  busy,
  onPropose,
  onDone,
}: {
  ledger: CheckedLedger;
  nav: Nav;
  snap: ClubSnapshot;
  me: string;
  busy: boolean;
  onPropose: (units: bigint, progress: (step: string) => void) => Promise<Result<ProposedCashOut>>;
  onDone: () => void;
}) {
  const [percent, setPercent] = useState<number>(25);
  const [state, setState] = useState<{ working: boolean; message: ReactNode }>({ working: false, message: null });
  const mine = ledger.byMember.get(me) ?? 0n;
  if (ledger.open !== undefined) {
    const o = ledger.open;
    return (
      <p className="muted">
        Cash-out #{o.transactionIndex.toString()} by {o.member === me ? "you" : shortAddress(o.member)} is waiting: {formatAmount(o.amountBase, o.decimals)} SOL ({formatUsd(o.payoutMicroUsd)} when proposed). Its vote is in the list below. New cash-outs and shares wait until it is paid or cancelled.
      </p>
    );
  }
  if (mine === 0n) return null;
  const units = (mine * BigInt(percent)) / 100n;
  const sol = snap.prices.get(SOL_KEY);
  const preview =
    nav.kind === "complete" && sol?.kind === "priced" ? redemptionPayout(units, mine, nav.navMicroUsd, ledger.totalUnits, PAY_ASSET.decimals, sol.usd) : undefined;

  async function go() {
    try {
      setState({ working: true, message: "Starting…" });
      const done = await onPropose(units, (step) => setState({ working: true, message: step }));
      if (!done.ok) return setState({ working: false, message: <Refused code={done.code} detail={done.detail} /> });
      setState({
        working: false,
        message: `Cash-out #${done.value.entry.transactionIndex.toString()} is up for a vote with your approval: ${formatAmount(done.value.entry.amountBase, done.value.entry.decimals)} SOL to your private account. Once the others approve, anyone presses "Pay out".`,
      });
      onDone();
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      setState({ working: false, message: /user rejected|rejected the request/i.test(text) ? "You cancelled in your wallet. Nothing was sent." : text });
    }
  }

  return (
    <div className="card">
      <h3>Cash out</h3>
      <p className="muted">You get your part of the club&apos;s value now, in SOL, paid privately to your own private account (the one you add money from) after the club votes.</p>
      <p className="choices">
        {PERCENTS.map((p) => (
          <label key={p} className="choice">
            <input type="radio" name="cashout-percent" checked={percent === p} disabled={state.working || busy} onChange={() => setPercent(p)} /> {p === 100 ? "All of it" : `${p}%`}
          </label>
        ))}
      </p>
      <p>
        You get:{" "}
        {preview === undefined ? "—" : preview.ok ? `${formatAmount(preview.value.amountBase, PAY_ASSET.decimals)} SOL (${formatUsd(preview.value.payoutMicroUsd)})` : <Refused code={preview.code} detail={preview.detail} />}
      </p>
      <button className="btn" type="button" disabled={state.working || busy || preview === undefined || !preview.ok} onClick={() => void go()}>
        Propose this cash-out
      </button>
      {state.message === null ? null : <p className="muted">{state.message}</p>}
    </div>
  );
}
