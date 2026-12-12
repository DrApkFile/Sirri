"use client";
// "Add money with Gloam" (PRD §3.2): the member pays the club privately from their Gloam
// account, then the share is recorded at the club's value just before the payment (D8). Shown
// in the club's Add money sheet.
import { useState, type FormEvent } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { formatUsd, parseTokenInput, valueMicroUsd } from "@/core/money";
import { addMoney, forgetUnrecorded, rememberUnrecorded } from "@/lib/club/contribute";
import { recordPayment } from "@/lib/club/recordPayment";
import { SOL_KEY, type ClubSnapshot } from "@/lib/club/snapshot";
import type { StoredClub } from "@/lib/club/store";
import { PAY_ASSET } from "@/lib/dealer/inventory";
import { NETWORK, solscanTx } from "@/lib/network";
import { REFUSAL_TEXT } from "@/components/refusalText";
import { Steps } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { rejectedText } from "@/components/club/walletText";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";

const STEPS = ["Amount", "Pay privately", "Done"] as const;

type Phase =
  | { kind: "form"; error?: string }
  | { kind: "working"; step: string }
  | { kind: "done"; signature: string; note: string }
  | { kind: "unknown"; signature: string };

export function AddMoney({ club, seed, snap, cashOutOpen, onDone, onBusy, onClose }: { club: StoredClub; seed: Uint8Array; snap: ClubSnapshot; cashOutOpen: boolean; onDone: () => void; onBusy: (busy: boolean) => void; onClose: () => void }) {
  const { publicKey, signMessage, signTransaction } = useWallet();
  const toast = useToast();
  const [phase, setPhase] = useState<Phase>({ kind: "form" });
  const [amount, setAmount] = useState("");
  const solPrice = snap.prices.get(SOL_KEY);
  const lamports = parseTokenInput(amount, PAY_ASSET.decimals);
  const estimate = lamports.ok && solPrice?.kind === "priced" ? formatUsd(valueMicroUsd(lamports.value, PAY_ASSET.decimals, solPrice.usd)) : "—";
  const paused = snap.nav.kind === "incomplete";
  // A payment made now couldn't be counted until the open cash-out is paid or cancelled (its
  // value is already promised), so adding money waits for it.
  const waiting = cashOutOpen;

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (publicKey === null || signMessage === undefined || signTransaction === undefined) return setPhase({ kind: "form", error: "Connect a wallet that can sign messages." });
    if (!lamports.ok) return setPhase({ kind: "form", error: REFUSAL_TEXT[lamports.code] });
    if (paused) return setPhase({ kind: "form", error: REFUSAL_TEXT.NAV_INCOMPLETE });
    if (waiting) return setPhase({ kind: "form", error: REFUSAL_TEXT.REDEMPTION_OPEN });
    const member = publicKey.toBase58();
    onBusy(true);
    try {
      const paid = await addMoney({
        wallet: { address: member, signMessage, signTransaction },
        network: NETWORK,
        origin: window.location.origin,
        vault: club.vault,
        lamports: lamports.value,
        progress: (step) => setPhase({ kind: "working", step }),
      });
      if (paid.kind === "unknown") {
        toast("Payment not confirmed yet: check Solscan before paying again", "error");
        return setPhase({ kind: "unknown", signature: paid.signature });
      }
      if (paid.kind === "failed") {
        toast(`Payment didn't go through: ${paid.error}`, "error");
        return setPhase({ kind: "form", error: `It didn't go through: ${paid.error}.` });
      }
      onDone(); // the money is in: re-read the club now, not after the share is recorded
      const payment = { multisig: club.multisig, member, signature: paid.signature, lamports: lamports.value.toString() };
      rememberUnrecorded(payment);
      const recorded = await recordPayment(club, seed, payment, (step) => setPhase({ kind: "working", step }), paid.slot);
      if (recorded.ok) forgetUnrecorded(paid.signature);
      setPhase({
        kind: "done",
        signature: paid.signature,
        note: recorded.ok ? "Your share is recorded." : `The money arrived, but your share isn't recorded yet: ${REFUSAL_TEXT[recorded.code]} Use "Record my share" on the Members tab.`,
      });
      toast(recorded.ok ? "Money added privately" : "Money added; share not recorded yet", recorded.ok ? "ok" : "error");
      onDone();
    } catch (err) {
      const text = rejectedText(err, "You cancelled in your wallet. Nothing was sent.");
      toast(text, "error");
      setPhase({ kind: "form", error: text });
    } finally {
      onBusy(false);
    }
  }

  if (phase.kind === "done" || phase.kind === "unknown") {
    return (
      <>
        <Steps steps={STEPS} at={2} />
        <div className={phase.kind === "done" ? "result ok" : "result warn"}>
          <p className="result-title">{phase.kind === "done" ? "Paid privately" : "Not confirmed yet"}</p>
          <p>{phase.kind === "done" ? phase.note : "We couldn't confirm the payment yet. Check Solscan before paying again."}</p>
          <p className="muted">
            On{" "}
            <a href={solscanTx(phase.signature)} target="_blank" rel="noreferrer">
              Solscan
            </a>{" "}
            outsiders see a private payment into the club. They don&apos;t see the token or the amount.
          </p>
        </div>
        <p className="sheet-actions">
          <button className="btn" type="button" onClick={onClose}>
            Done
          </button>
          <button className="btn secondary" type="button" onClick={() => setPhase({ kind: "form" })}>
            Add more
          </button>
        </p>
      </>
    );
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)}>
      <Steps steps={STEPS} at={phase.kind === "working" ? 1 : 0} />
      <p className="muted">You pay from your own private account (made with Gloam, a private payments app), so nobody outside the club sees how much. If it&apos;s short, your wallet tops it up first (that step is public).</p>
      <label htmlFor="add-amount">Amount (SOL)</label>
      <input id="add-amount" inputMode="decimal" disabled={phase.kind === "working"} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.05" required />
      <p className="muted">About {estimate} at CoinGecko&apos;s SOL price.</p>
      <CoinGeckoAttribution {...(solPrice?.kind === "priced" ? { pricedAtSec: solPrice.pricedAtSec } : {})} />
      {paused ? <p className="notice">{REFUSAL_TEXT.NAV_INCOMPLETE}</p> : null}
      {waiting ? <p className="notice">{REFUSAL_TEXT.REDEMPTION_OPEN}</p> : null}
      {phase.kind === "form" && phase.error !== undefined ? <p className="error">{phase.error}</p> : null}
      <p className="sheet-actions">
      <button className="btn" type="submit" disabled={phase.kind === "working" || publicKey === null || paused || waiting}>
        {phase.kind === "working" ? phase.step : publicKey === null ? "Connect a wallet to add money" : "Add money"}
      </button>
      </p>
    </form>
  );
}
