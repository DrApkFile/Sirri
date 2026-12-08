"use client";
// Buys waiting for votes, and completing an approved one (PRD §3.3 steps 4-7, D7): the
// dealer signs first, this browser checks the transaction and what it delivers, then the
// member's wallet signs and sends. Payment and delivery land together or not at all.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { PublicKey } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { fetchAttached, openProposals, requestCheckedSettlement, type AttachedBuy, type OpenProposal } from "@/lib/club/buy";
import type { ClubSnapshot } from "@/lib/club/snapshot";
import type { StoredClub } from "@/lib/club/store";
import { browserConnection, sendSigned, signAndSend, signPresigned, type SendOutcome } from "@/lib/solana/browser";
import { buildApprove, buildCancel, buildReject } from "@/lib/squads/instructions";
import { cancelOption } from "@/lib/club/cancel";
import { SETTLE_WINDOW_SEC } from "@/lib/dealer/guard";
import { Refused } from "@/components/Refused";
import { QuoteReferee } from "./QuoteReferee";
import { MarketCheck } from "./MarketCheck";
import { SettleResult } from "./SettleResult";

interface Row {
  readonly proposal: OpenProposal;
  readonly attached: AttachedBuy | undefined;
}

type View = { kind: "loading" } | { kind: "ready"; rows: Row[] } | { kind: "error"; message: string };
type Action = { index: bigint; text: ReactNode; busy: boolean; outcome?: SendOutcome; units?: string; mint?: string };

export function OpenBuys({ club, seed, snap, onChange }: { club: StoredClub; seed: Uint8Array; snap: ClubSnapshot; onChange: () => void }) {
  const { publicKey, signTransaction } = useWallet();
  const me = publicKey?.toBase58();
  const [view, setView] = useState<View>({ kind: "loading" });
  const [action, setAction] = useState<Action | null>(null);

  const load = useCallback(async () => {
    try {
      const connection = browserConnection(window.location.origin);
      const proposals = await openProposals(connection, new PublicKey(club.multisig));
      const rows = await Promise.all(
        proposals.map(async (proposal) => {
          const attached = await fetchAttached(club.multisig, proposal.index, [seed]);
          return { proposal, attached: attached.ok ? attached.value : undefined };
        }),
      );
      setView({ kind: "ready", rows });
    } catch (e) {
      // A failed refresh keeps the last list; only a first read shows the error.
      const message = e instanceof Error ? e.message : String(e);
      setView((prev) => (prev.kind === "ready" ? prev : { kind: "error", message }));
    }
  }, [club.multisig, seed]);

  // Re-read on every club refresh (the dashboard's 15 s poll, and after any action), so a buy
  // another member completed or cancelled leaves this list.
  useEffect(() => {
    void load();
  }, [load, snap]);

  async function approve(index: bigint) {
    if (publicKey === null || signTransaction === undefined) return setAction({ index, text: "Connect a member wallet first.", busy: false });
    try {
      setAction({ index, text: "Approve in your wallet…", busy: true });
      const connection = browserConnection(window.location.origin);
      const sent = await signAndSend(connection, publicKey, [buildApprove(new PublicKey(club.multisig), index, publicKey)], signTransaction);
      setAction({ index, text: sent.kind === "landed" ? "Approved." : sent.kind === "failed" ? `It didn't go through: ${sent.error}. Nothing changed.` : "We couldn't confirm it. Check Solscan.", busy: false });
      await load();
    } catch (e) {
      setAction({ index, text: e instanceof Error ? e.message : String(e), busy: false });
    }
  }

  async function cancel(index: bigint, instruction: "reject" | "cancel") {
    if (publicKey === null || signTransaction === undefined) return setAction({ index, text: "Connect a member wallet first.", busy: false });
    try {
      setAction({ index, text: "Confirm your cancel vote in your wallet…", busy: true });
      const connection = browserConnection(window.location.origin);
      const ms = new PublicKey(club.multisig);
      const ix = instruction === "reject" ? buildReject(ms, index, publicKey) : buildCancel(ms, index, publicKey);
      const sent = await signAndSend(connection, publicKey, [ix], signTransaction);
      setAction({ index, text: sent.kind === "landed" ? "Your cancel vote is in." : sent.kind === "failed" ? `It didn't go through: ${sent.error}. Nothing changed.` : "We couldn't confirm it. Check Solscan.", busy: false });
      await load();
      if (sent.kind === "landed") onChange();
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      setAction({ index, text: /user rejected|rejected the request/i.test(text) ? "You cancelled in your wallet. Nothing was sent." : text, busy: false });
    }
  }

  async function complete(row: Row) {
    const { index } = row.proposal;
    if (publicKey === null || signTransaction === undefined || row.attached === undefined) return setAction({ index, text: "Connect a member wallet first.", busy: false });
    try {
      const connection = browserConnection(window.location.origin);
      setAction({ index, text: "The dealer is preparing the transaction (this can take a minute)…", busy: true });
      const checked = await requestCheckedSettlement(connection, snap.client, snap.view, club.multisig, index, publicKey.toBase58(), row.attached, [seed]);
      if (!checked.ok) return setAction({ index, text: <Refused code={checked.code} detail={checked.detail} />, busy: false });
      setAction({ index, text: "Checked: it pays exactly the agreed price and delivers exactly what was agreed. Approve in your wallet…", busy: true });
      const signed = await signPresigned(checked.value.tx, signTransaction);
      if (!signed.ok) return setAction({ index, text: <Refused code={signed.code} detail={signed.detail} />, busy: false });
      setAction({ index, text: "Sending…", busy: true });
      const outcome = await sendSigned(connection, signed.value, checked.value.lastValidBlockHeight);
      setAction({ index, text: "", busy: false, outcome, units: row.attached.quote.assetUnits, mint: row.attached.quote.assetMint });
      if (outcome.kind === "landed") {
        await load();
        onChange();
      }
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      setAction({ index, text: /user rejected|rejected the request/i.test(text) ? "You cancelled in your wallet. Nothing was sent." : text, busy: false });
    }
  }

  if (view.kind === "loading") return null;
  if (view.kind === "error") return <p className="error">We couldn&apos;t read the club&apos;s buys: {view.message}</p>;
  if (view.rows.length === 0 && action?.outcome === undefined) return null;
  return (
    <section className="card">
      <h2>Buys waiting</h2>
      {action?.outcome === undefined ? null : <SettleResult outcome={action.outcome} units={action.units} mint={action.mint} />}
      {view.rows.map((row) => {
        const { proposal, attached } = row;
        const mine = me !== undefined && proposal.approvedBy.includes(me);
        const busy = action?.busy === true;
        return (
          <div key={proposal.index.toString()} className="card">
            <h3>Buy #{proposal.index.toString()}</h3>
            {attached === undefined ? (
              <p className="notice">No dealer price is attached to this vote. Don&apos;t approve it unless you know what it is.</p>
            ) : (
              <>
                <QuoteReferee offer={attached} ownPrice={snap.prices.get(attached.quote.assetMint)} />
                {proposal.status === "active" ? <MarketCheck assetMint={attached.quote.assetMint} dealerUsd={attached.terms.asset.usd} /> : null}
              </>
            )}
            <p>
              {proposal.approvedBy.length} of {proposal.threshold} approvals.{" "}
              {proposal.status === "active" && !mine && attached !== undefined ? (
                <button className="btn" type="button" disabled={busy} onClick={() => void approve(proposal.index)}>
                  Approve this buy
                </button>
              ) : null}
              {proposal.status === "active" && mine ? <span className="muted">You approved. Waiting for the others.</span> : null}
              {proposal.status === "approved" && attached !== undefined ? (
                <button className="btn" type="button" disabled={busy} onClick={() => void complete(row)}>
                  Complete the buy
                </button>
              ) : null}
            </p>
            <CancelLine
              option={cancelOption({
                status: proposal.status,
                boundAtSec: attached?.boundAtSec,
                nowSec: Math.floor(Date.now() / 1000),
                windowSec: SETTLE_WINDOW_SEC,
                threshold: proposal.threshold,
                voters: proposal.voters,
                rejectedBy: proposal.rejectedBy,
                cancelledBy: proposal.cancelledBy,
                me,
              })}
              busy={busy}
              onCancel={(instruction) => void cancel(proposal.index, instruction)}
            />
            {action !== null && action.index === proposal.index && action.text !== "" ? <p className="muted">{action.text}</p> : null}
          </div>
        );
      })}
    </section>
  );
}

function CancelLine({ option, busy, onCancel }: { option: ReturnType<typeof cancelOption>; busy: boolean; onCancel: (instruction: "reject" | "cancel") => void }) {
  if (option.kind === "no") return null;
  if (option.kind === "voted") {
    return (
      <p className="muted">
        You voted to cancel this buy ({option.have} of {option.need} votes needed).
      </p>
    );
  }
  return (
    <p className="muted">
      This buy can&apos;t complete: {option.why}.{" "}
      <button className="btn secondary" type="button" disabled={busy} onClick={() => onCancel(option.instruction)}>
        Cancel this buy
      </button>{" "}
      {option.need > 1 ? `(${option.have} of ${option.need} votes needed)` : null}
    </p>
  );
}
