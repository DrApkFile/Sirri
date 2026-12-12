"use client";
// Votes waiting (buys and cash-outs), and completing an approved buy (PRD §3.3 steps 4-7, D7): the
// dealer signs first, this browser checks the transaction and what it delivers, then the
// member's wallet signs and sends. Payment and delivery land together or not at all.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { PublicKey } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { fetchAttached, openProposals, requestCheckedSettlement, type AttachedBuy, type OpenProposal } from "@/lib/club/buy";
import type { ClubSnapshot } from "@/lib/club/snapshot";
import type { StoredClub } from "@/lib/club/store";
import { browserConnection, sendSigned, signAndSend, signPresigned, type SendOutcome } from "@/lib/solana/browser";
import { buildApprove, buildCancel, buildConfigExecute, buildReject } from "@/lib/squads/instructions";
import { cancelOption } from "@/lib/club/cancel";
import { SETTLE_WINDOW_SEC } from "@/lib/dealer/guard";
import { Refused } from "@/components/Refused";
import type { Result } from "@/core/errors";
import { formatUsd } from "@/core/money";
import { isRedemption, type AnyEntry, type RedemptionEntry } from "@/core/shares";
import { approveCashOut, checkCashOutVote, payOutCashOut } from "@/lib/club/cashOut";
import type { CashOutVerdict } from "@/lib/club/cashOutCheck";
import { formatAmount } from "@/lib/club/snapshot";
import type { VoteRecord } from "@/lib/club/clubEvents";
import { useNameOf } from "@/components/club/NamesContext";
import { QuoteReferee } from "./QuoteReferee";
import { MarketCheck } from "./MarketCheck";
import { SettleResult } from "./SettleResult";
import { voteKey } from "@/lib/club/badges";
import { REFUSAL_TEXT } from "@/components/refusalText";
import { useToast } from "@/components/ui/Toast";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";
import { rejectedText } from "@/components/club/walletText";

interface Row {
  readonly proposal: OpenProposal;
  readonly attached: AttachedBuy | undefined;
  /** Set when the club's share records name this vote as a cash-out: its record and this browser's check. */
  readonly cashOut: { readonly entry: RedemptionEntry; readonly check: Result<CashOutVerdict> } | undefined;
}

type View = { kind: "loading" } | { kind: "ready"; rows: Row[] } | { kind: "error"; message: string };
type Action = { index: bigint; text: ReactNode; busy: boolean; outcome?: SendOutcome; units?: string; mint?: string };

export function OpenBuys({
  club,
  seed,
  snap,
  entries,
  votes,
  pulseTick,
  onChange,
  onOpenVotes,
}: {
  club: StoredClub;
  seed: Uint8Array;
  snap: ClubSnapshot;
  entries: readonly AnyEntry[] | undefined;
  /** The club's votes as read for its events: who created each one. */
  votes: readonly VoteRecord[];
  pulseTick: number;
  onChange: () => void;
  /** The votes still waiting on members (for the Votes tab's badge), after every read. */
  onOpenVotes: (keys: string[]) => void;
}) {
  const { publicKey, signTransaction } = useWallet();
  const toast = useToast();
  const me = publicKey?.toBase58();
  const nameOf = useNameOf(me);
  const creatorOf = (index: bigint) => votes.find((v) => v.index === index)?.creator;
  const [view, setView] = useState<View>({ kind: "loading" });
  const [action, setAction] = useState<Action | null>(null);

  const load = useCallback(async () => {
    try {
      const connection = browserConnection(window.location.origin);
      const proposals = await openProposals(connection, new PublicKey(club.multisig));
      const rows = await Promise.all(
        proposals.map(async (proposal): Promise<Row> => {
          if (proposal.addsMembers !== undefined) return { proposal, attached: undefined, cashOut: undefined };
          const entry = entries?.find((e): e is RedemptionEntry => isRedemption(e) && e.transactionIndex === proposal.index);
          if (entry !== undefined) {
            const check = await checkCashOutVote(connection, snap.client, snap.view, club.multisig, entry);
            return { proposal, attached: undefined, cashOut: { entry, check } };
          }
          const attached = await fetchAttached(club.multisig, proposal.index, [seed]);
          return { proposal, attached: attached.ok ? attached.value : undefined, cashOut: undefined };
        }),
      );
      setView({ kind: "ready", rows });
      onOpenVotes(rows.filter((r) => r.proposal.status === "active" && r.proposal.index > 0n).map((r) => voteKey({ club: club.multisig, index: r.proposal.index })));
    } catch (e) {
      // A failed refresh keeps the last list; only a first read shows the error.
      const message = e instanceof Error ? e.message : String(e);
      setView((prev) => (prev.kind === "ready" ? prev : { kind: "error", message }));
    }
    // pulseTick: another member voted, proposed, cancelled or ran a vote; re-read without waiting for the club read.
  }, [club.multisig, seed, snap, entries, pulseTick, onOpenVotes]);

  // Re-read on every club refresh (the dashboard's 15 s poll, and after any action), and at once
  // when the pulse sees a vote change, so a vote another member created, approved, cancelled or
  // ran shows here within one poll.
  useEffect(() => {
    void load();
  }, [load]);

  async function approve(index: bigint) {
    if (publicKey === null || signTransaction === undefined) return setAction({ index, text: "Connect a member wallet first.", busy: false });
    try {
      setAction({ index, text: "Approve in your wallet…", busy: true });
      const connection = browserConnection(window.location.origin);
      const sent = await signAndSend(connection, publicKey, [buildApprove(new PublicKey(club.multisig), index, publicKey)], signTransaction);
      const text = sent.kind === "landed" ? "Approved." : sent.kind === "failed" ? `It didn't go through: ${sent.error}. Nothing changed.` : "We couldn't confirm it. Check Solscan.";
      setAction({ index, text, busy: false });
      toast(sent.kind === "landed" ? "Approved" : text, sent.kind === "landed" ? "ok" : "error");
      await load();
      if (sent.kind === "landed") onChange();
    } catch (e) {
      const text = rejectedText(e, "You cancelled in your wallet. Nothing was sent.");
      toast(text, "error");
      setAction({ index, text, busy: false });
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
      const text = sent.kind === "landed" ? "Your cancel vote is in." : sent.kind === "failed" ? `It didn't go through: ${sent.error}. Nothing changed.` : "We couldn't confirm it. Check Solscan.";
      setAction({ index, text, busy: false });
      toast(sent.kind === "landed" ? "Cancel vote sent" : text, sent.kind === "landed" ? "ok" : "error");
      await load();
      if (sent.kind === "landed") onChange();
    } catch (e) {
      const text = rejectedText(e, "You cancelled in your wallet. Nothing was sent.");
      toast(text, "error");
      setAction({ index, text, busy: false });
    }
  }

  /** Approve or pay out a cash-out: both re-run the approver's check in this browser first. */
  async function cashOutStep(entry: RedemptionEntry, step: "approve" | "pay") {
    const index = entry.transactionIndex;
    if (publicKey === null || signTransaction === undefined) return setAction({ index, text: "Connect a member wallet first.", busy: false });
    try {
      setAction({ index, text: "Checking the payment with the club key…", busy: true });
      const run = step === "approve" ? approveCashOut : payOutCashOut;
      const sent = await run(snap, club.multisig, entry, publicKey, (tx) => {
        setAction({ index, text: step === "approve" ? "Checked. Approve in your wallet…" : "Checked. Confirm the pay-out in your wallet…", busy: true });
        return signTransaction(tx);
      });
      if (!sent.ok) {
        toast(`Refused: ${REFUSAL_TEXT[sent.code]}`, "error");
        return setAction({ index, text: <Refused code={sent.code} detail={sent.detail} />, busy: false });
      }
      const o = sent.value;
      const done = step === "approve" ? "Approved." : "Paid out: the money is in the member's private account.";
      const text = o.kind === "landed" ? done : o.kind === "failed" ? `It didn't go through: ${o.error}. Nothing moved.` : `We couldn't confirm it (${o.signature}). Check Solscan before trying again.`;
      setAction({ index, text, busy: false });
      toast(o.kind === "landed" ? (step === "approve" ? "Approved" : "Cash-out paid") : text, o.kind === "landed" ? "ok" : "error");
      await load();
      if (o.kind === "landed") onChange();
    } catch (e) {
      const text = rejectedText(e, "You cancelled in your wallet. Nothing was sent.");
      toast(text, "error");
      setAction({ index, text, busy: false });
    }
  }

  /** Runs an approved add-member vote (D20). After it lands, a member sends the key from the Members tab. */
  async function addMember(index: bigint) {
    if (publicKey === null || signTransaction === undefined) return setAction({ index, text: "Connect a member wallet first.", busy: false });
    try {
      setAction({ index, text: "Confirm adding the member in your wallet…", busy: true });
      const connection = browserConnection(window.location.origin);
      const sent = await signAndSend(connection, publicKey, [buildConfigExecute(new PublicKey(club.multisig), index, publicKey)], signTransaction);
      const text =
        sent.kind === "landed"
          ? "Added. Now send them the club key from the Members tab, under Join requests."
          : sent.kind === "failed"
            ? `It didn't go through: ${sent.error}. Nothing changed.`
            : "We couldn't confirm it. Check Solscan.";
      setAction({ index, text, busy: false });
      toast(sent.kind === "landed" ? "Member added" : text, sent.kind === "landed" ? "ok" : "error");
      await load();
      if (sent.kind === "landed") onChange();
    } catch (e) {
      const text = rejectedText(e, "You cancelled in your wallet. Nothing was sent.");
      toast(text, "error");
      setAction({ index, text, busy: false });
    }
  }

  async function complete(row: Row) {
    const { index } = row.proposal;
    if (publicKey === null || signTransaction === undefined || row.attached === undefined) return setAction({ index, text: "Connect a member wallet first.", busy: false });
    try {
      const connection = browserConnection(window.location.origin);
      setAction({ index, text: "The trading partner is preparing the transaction (this can take a minute)…", busy: true });
      const checked = await requestCheckedSettlement(connection, snap.client, snap.view, club.multisig, index, publicKey.toBase58(), row.attached, [seed]);
      if (!checked.ok) {
        toast(`Refused: ${REFUSAL_TEXT[checked.code]}`, "error");
        return setAction({ index, text: <Refused code={checked.code} detail={checked.detail} />, busy: false });
      }
      setAction({ index, text: "Checked: it pays exactly the agreed price and delivers exactly what was agreed. Approve in your wallet…", busy: true });
      const signed = await signPresigned(checked.value.tx, signTransaction);
      if (!signed.ok) {
        toast(`Refused: ${REFUSAL_TEXT[signed.code]}`, "error");
        return setAction({ index, text: <Refused code={signed.code} detail={signed.detail} />, busy: false });
      }
      setAction({ index, text: "Sending…", busy: true });
      const outcome = await sendSigned(connection, signed.value, checked.value.lastValidBlockHeight);
      setAction({ index, text: "", busy: false, outcome, units: row.attached.quote.assetUnits, mint: row.attached.quote.assetMint });
      toast(outcome.kind === "landed" ? "Buy completed" : outcome.kind === "failed" ? "Buy didn't go through. Nothing moved." : "Buy not confirmed yet: check Solscan", outcome.kind === "landed" ? "ok" : "error");
      if (outcome.kind === "landed") {
        await load();
        onChange();
      }
    } catch (e) {
      const text = rejectedText(e, "You cancelled in your wallet. Nothing was sent.");
      toast(text, "error");
      setAction({ index, text, busy: false });
    }
  }

  if (view.kind === "loading") return <p className="muted">Reading the club&apos;s votes…</p>;
  if (view.kind === "error") return <p className="error">We couldn&apos;t read the club&apos;s votes: {view.message}</p>;
  if (view.rows.length === 0 && action?.outcome === undefined) {
    return (
      <section className="card empty">
        <h2>No votes open</h2>
        <p className="muted">Buys and cash-outs show up here for members to approve. Start one from the Home tab.</p>
      </section>
    );
  }
  return (
    <section className="card">
      <h2>Votes waiting</h2>
      {action?.outcome === undefined ? null : <SettleResult outcome={action.outcome} units={action.units} mint={action.mint} />}
      {view.rows.map((row) => {
        const { proposal, attached } = row;
        const mine = me !== undefined && proposal.approvedBy.includes(me);
        const busy = action?.busy === true;
        const cashOut = row.cashOut;
        const adds = proposal.addsMembers;
        if (adds !== undefined) {
          return (
            <div key={proposal.index.toString()} id={`vote-${proposal.index.toString()}`} className="card">
              <h3>
                Add a member #{proposal.index.toString()}
                <ProposedBy creator={creatorOf(proposal.index)} nameOf={nameOf} />
              </h3>
              <p>
                Adds {adds.map((w) => nameOf(w)).join(" and ")} to the club with a full vote. They asked to join from the Community page.
              </p>
              <p className="muted">When this runs, any other vote still waiting for approvals closes and has to be proposed again. Approved buys can still be completed.</p>
              <p>
                <Approvals proposal={proposal} nameOf={nameOf} />{" "}
                {proposal.status === "active" && !mine ? (
                  <button className="btn" type="button" disabled={busy} onClick={() => void approve(proposal.index)}>
                    Approve adding them
                  </button>
                ) : null}
                {proposal.status === "active" && mine ? <span className="muted">You approved. Waiting for the others.</span> : null}
                {proposal.status === "approved" ? (
                  <button className="btn" type="button" disabled={busy} onClick={() => void addMember(proposal.index)}>
                    Add them now
                  </button>
                ) : null}
              </p>
              {proposal.status === "active" && !proposal.rejectedBy.includes(me ?? "") ? (
                <p>
                  <button className="btn secondary" type="button" disabled={busy} onClick={() => void cancel(proposal.index, "reject")}>
                    Vote no
                  </button>
                </p>
              ) : null}
              {action !== null && action.index === proposal.index && action.text !== "" ? <p className="muted">{action.text}</p> : null}
            </div>
          );
        }
        if (cashOut !== undefined) {
          return (
            <CashOutVote
              key={proposal.index.toString()}
              proposal={proposal}
              entry={cashOut.entry}
              check={cashOut.check}
              me={me}
              nameOf={nameOf}
              busy={busy}
              onApprove={() => void cashOutStep(cashOut.entry, "approve")}
              onPay={() => void cashOutStep(cashOut.entry, "pay")}
              onCancel={(instruction) => void cancel(proposal.index, instruction)}
              message={action !== null && action.index === proposal.index && action.text !== "" ? action.text : null}
            />
          );
        }
        return (
          <div key={proposal.index.toString()} id={`vote-${proposal.index.toString()}`} className="card">
            <h3>
              Buy #{proposal.index.toString()}
              <ProposedBy creator={creatorOf(proposal.index)} nameOf={nameOf} />
            </h3>
            {attached === undefined ? (
              <p className="notice">No price from the trading partner is attached to this vote. Don&apos;t approve it unless you know what it is.</p>
            ) : (
              <>
                <QuoteReferee offer={attached} ownPrice={snap.prices.get(attached.quote.assetMint)} />
                {proposal.status === "active" ? <MarketCheck assetMint={attached.quote.assetMint} dealerUsd={attached.terms.asset.usd} /> : null}
              </>
            )}
            <p>
              <Approvals proposal={proposal} nameOf={nameOf} />{" "}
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

function CashOutVote({
  proposal,
  entry,
  check,
  me,
  nameOf,
  busy,
  onApprove,
  onPay,
  onCancel,
  message,
}: {
  proposal: OpenProposal;
  entry: RedemptionEntry;
  check: Result<CashOutVerdict>;
  me: string | undefined;
  nameOf: (address: string) => string;
  busy: boolean;
  onApprove: () => void;
  onPay: () => void;
  onCancel: (instruction: "reject" | "cancel") => void;
  message: ReactNode;
}) {
  const mine = me !== undefined && proposal.approvedBy.includes(me);
  return (
    <div className="card" id={`vote-${proposal.index.toString()}`}>
      <h3>Cash-out #{proposal.index.toString()}</h3>
      <p>
        {nameOf(entry.member)} cash{entry.member === me ? "" : "es"} out {formatAmount(entry.amountBase, entry.decimals)} SOL ({formatUsd(entry.payoutMicroUsd)} at the club&apos;s value when proposed), paid privately to {entry.member === me ? "your" : "their"} private account.
      </p>
      <CoinGeckoAttribution />
      {check.ok ? (
        <p className="muted">
          Checked in this browser with the club key: the club&apos;s account pays exactly this amount, only to that account. Pay out before {new Date(check.value.expiresAtSec * 1000).toLocaleString()}.
        </p>
      ) : (
        <p className="error">
          Don&apos;t approve: <Refused code={check.code} detail={check.detail} />
        </p>
      )}
      <p>
        <Approvals proposal={proposal} nameOf={nameOf} />{" "}
        {proposal.status === "active" && !mine && check.ok ? (
          <button className="btn" type="button" disabled={busy} onClick={onApprove}>
            Approve this cash-out
          </button>
        ) : null}
        {proposal.status === "active" && mine ? <span className="muted">You approved. Waiting for the others.</span> : null}
        {proposal.status === "approved" && check.ok ? (
          <button className="btn" type="button" disabled={busy} onClick={onPay}>
            Pay out
          </button>
        ) : null}
      </p>
      <CancelLine
        option={cancelOption({
          status: proposal.status,
          boundAtSec: undefined,
          nowSec: Math.floor(Date.now() / 1000),
          windowSec: SETTLE_WINDOW_SEC,
          threshold: proposal.threshold,
          voters: proposal.voters,
          rejectedBy: proposal.rejectedBy,
          cancelledBy: proposal.cancelledBy,
          me,
          anytime: "Any member can call it off before it is paid, and the units come back",
        })}
        busy={busy}
        onCancel={onCancel}
        what="cash-out"
      />
      {message === null ? null : <p className="muted">{message}</p>}
    </div>
  );
}

function CancelLine({ option, busy, onCancel, what = "buy" }: { option: ReturnType<typeof cancelOption>; busy: boolean; onCancel: (instruction: "reject" | "cancel") => void; what?: "buy" | "cash-out" }) {
  if (option.kind === "no") return null;
  if (option.kind === "voted") {
    return (
      <p className="muted">
        You voted to cancel this {what} ({option.have} of {option.need} votes needed).
      </p>
    );
  }
  return (
    <p className="muted">
      {what === "buy" ? <>This buy can&apos;t complete: {option.why}.</> : <>{option.why}.</>}{" "}
      <button className="btn secondary" type="button" disabled={busy} onClick={() => onCancel(option.instruction)}>
        Cancel this {what}
      </button>{" "}
      {option.need > 1 ? `(${option.have} of ${option.need} votes needed)` : null}
    </p>
  );
}

function ProposedBy({ creator, nameOf }: { creator: string | undefined; nameOf: (address: string) => string }) {
  if (creator === undefined) return null;
  return <span className="muted"> · proposed by {nameOf(creator)}</span>;
}

/** "1 of 2 approvals (Ana)." */
function Approvals({ proposal, nameOf }: { proposal: OpenProposal; nameOf: (address: string) => string }) {
  const who = proposal.approvedBy.map(nameOf).join(", ");
  return (
    <>
      {proposal.approvedBy.length} of {proposal.threshold} approvals{who === "" ? "" : ` (${who})`}.
    </>
  );
}
