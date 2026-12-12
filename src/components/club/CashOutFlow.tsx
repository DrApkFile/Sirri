"use client";
// Cash out part of your share (PRD §3.4), in the Cash out sheet: paid in SOL at the club's value
// now, privately to your own Gloam account, once the club votes. Only one cash-out can be open
// at a time. The checks are the same as before; only the layout moved here from the Shares card.
import { useState, type ReactNode } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { formatUsd } from "@/core/money";
import type { Nav } from "@/core/nav";
import { redemptionPayout, type CheckedLedger } from "@/core/shares";
import { proposeCashOut } from "@/lib/club/cashOut";
import { formatAmount, SOL_KEY, type ClubSnapshot } from "@/lib/club/snapshot";
import { useNameOf } from "./NamesContext";
import type { StoredClub } from "@/lib/club/store";
import type { LedgerLoad } from "@/lib/club/ledgerClient";
import { PAY_ASSET } from "@/lib/dealer/inventory";
import { Refused } from "@/components/Refused";
import { REFUSAL_TEXT } from "@/components/refusalText";
import { Steps } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { rejectedText } from "./walletText";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";

const PERCENTS = [25, 50, 100] as const;
const STEPS = ["How much", "Propose", "Vote"] as const;

type State = { kind: "form"; message?: ReactNode } | { kind: "working"; step: string } | { kind: "proposed"; index: bigint; amount: string };

export function CashOutFlow({
  club,
  seed,
  snap,
  ledger,
  nav,
  onDone,
  onBusy,
  onSeeVotes,
}: {
  club: StoredClub;
  seed: Uint8Array;
  snap: ClubSnapshot;
  ledger: LedgerLoad;
  nav: Nav;
  onDone: () => void;
  onBusy: (busy: boolean) => void;
  onSeeVotes: () => void;
}) {
  const { publicKey, signMessage, signTransaction } = useWallet();
  const me = publicKey?.toBase58();
  const nameOf = useNameOf();
  const toast = useToast();
  const [percent, setPercent] = useState<number>(25);
  const [state, setState] = useState<State>({ kind: "form" });

  if (state.kind === "proposed") {
    return (
      <>
        <Steps steps={STEPS} at={2} />
        <div className="result ok">
          <p className="result-title">Cash-out #{state.index.toString()} is up for a vote</p>
          <p>
            With your approval: {state.amount} SOL to your private account. Once enough members approve, anyone presses &ldquo;Pay out&rdquo; on the Votes tab.
          </p>
        </div>
        <p className="sheet-actions">
          <button className="btn" type="button" onClick={onSeeVotes}>
            See the vote
          </button>
        </p>
      </>
    );
  }

  if (me === undefined || signMessage === undefined || signTransaction === undefined) return <p className="notice">Connect your member wallet to cash out.</p>;
  if (ledger.kind === "loading") return <p className="muted">Checking the club&apos;s share records…</p>;
  if (ledger.kind === "error" || !ledger.ledger.checked.ok) return <p className="error">Shares can&apos;t be read right now, so cashing out waits. The Members tab says why.</p>;
  const checked: CheckedLedger = ledger.ledger.checked.value;
  if (checked.open !== undefined) {
    const o = checked.open;
    return (
      <p className="notice">
        Cash-out #{o.transactionIndex.toString()} by {o.member === me ? "you" : nameOf(o.member)} is waiting: {formatAmount(o.amountBase, o.decimals)} SOL ({formatUsd(o.payoutMicroUsd)} when proposed). New cash-outs wait until it is paid or cancelled on the Votes tab.
      </p>
    );
  }
  const mine = checked.byMember.get(me) ?? 0n;
  if (mine === 0n) return <p className="muted">You don&apos;t have a share in this club yet. Add money first.</p>;

  const units = (mine * BigInt(percent)) / 100n;
  const sol = snap.prices.get(SOL_KEY);
  const preview = nav.kind === "complete" && sol?.kind === "priced" ? redemptionPayout(units, mine, nav.navMicroUsd, checked.totalUnits, PAY_ASSET.decimals, sol.usd) : undefined;
  const working = state.kind === "working";

  async function go() {
    if (me === undefined || signMessage === undefined || signTransaction === undefined) return;
    onBusy(true);
    try {
      setState({ kind: "working", step: "Starting…" });
      const done = await proposeCashOut(club, seed, { address: me, signMessage, signTransaction }, units, (step) => setState({ kind: "working", step }));
      if (!done.ok) {
        toast(`Not proposed: ${REFUSAL_TEXT[done.code]}`, "error");
        return setState({ kind: "form", message: <Refused code={done.code} detail={done.detail} /> });
      }
      const e = done.value.entry;
      setState({ kind: "proposed", index: e.transactionIndex, amount: formatAmount(e.amountBase, e.decimals) });
      toast(`Cash-out #${e.transactionIndex.toString()} proposed`);
      onDone();
    } catch (err) {
      const text = rejectedText(err, "You cancelled in your wallet. Nothing was sent.");
      toast(text, "error");
      setState({ kind: "form", message: text });
    } finally {
      onBusy(false);
    }
  }

  return (
    <>
      <Steps steps={STEPS} at={working ? 1 : 0} />
      <p className="muted">You get your part of the club&apos;s value now, in SOL, paid privately to your own private account (the one you add money from) after the club votes.</p>
      <fieldset className="choices" disabled={working}>
        <legend className="sr-only">How much of your share</legend>
        {PERCENTS.map((p) => (
          <label key={p} className="choice">
            <input type="radio" name="cashout-percent" checked={percent === p} onChange={() => setPercent(p)} /> {p === 100 ? "All of it" : `${p}%`}
          </label>
        ))}
      </fieldset>
      <p className="quote-line">
        You get:{" "}
        <strong>
          {preview === undefined ? "—" : preview.ok ? `${formatAmount(preview.value.amountBase, PAY_ASSET.decimals)} SOL (${formatUsd(preview.value.payoutMicroUsd)})` : <Refused code={preview.code} detail={preview.detail} />}
        </strong>
      </p>
      <CoinGeckoAttribution {...(sol?.kind === "priced" ? { pricedAtSec: sol.pricedAtSec } : {})} />
      {state.kind === "form" && state.message !== undefined ? <p className="error">{state.message}</p> : null}
      <p className="sheet-actions">
        <button className="btn" type="button" disabled={working || preview === undefined || !preview.ok} onClick={() => void go()}>
          {working ? state.step : "Propose this cash-out"}
        </button>
      </p>
    </>
  );
}
