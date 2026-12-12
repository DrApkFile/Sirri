"use client";
// In the Members tab: wallets that asked to join from /community (D20). A member proposes adding
// one (a Squads vote that also needs the other members' approvals in the Votes tab), and once the
// wallet is a member on chain, sends it the club key sealed so only its browser can open it.
import { useCallback, useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import * as multisigSdk from "@sqds/multisig";
import { useWallet } from "@solana/wallet-adapter-react";
import type { StoredClub } from "@/lib/club/store";
import { anySavedSession, openChatSession, savedSession } from "@/lib/club/chatClient";
import { openProposals } from "@/lib/club/buy";
import { listJoinRequests, sendKey, type JoinRequestRow } from "@/lib/join/client";
import { buildAddMemberProposal } from "@/lib/squads/instructions";
import { browserConnection, signAndSend } from "@/lib/solana/browser";
import { REFUSAL_TEXT } from "@/components/refusalText";
import { REFUSAL_CODES, type RefusalCode } from "@/core/errors";
import { useToast } from "@/components/ui/Toast";
import { rejectedText } from "@/components/club/walletText";
import { useNameOf } from "@/components/club/NamesContext";

const isCode = (c: unknown): c is RefusalCode => typeof c === "string" && (REFUSAL_CODES as readonly string[]).includes(c);
const short = (w: string) => `${w.slice(0, 4)}…${w.slice(-4)}`;

type View = { kind: "locked" } | { kind: "loading" } | { kind: "ready"; rows: JoinRequestRow[]; members: string[]; voting: string[] } | { kind: "error"; message: string };

export function JoinRequests({ club, seed }: { club: StoredClub; seed: Uint8Array }) {
  const { publicKey, signMessage, signTransaction } = useWallet();
  const me = publicKey?.toBase58();
  const nameOf = useNameOf(me);
  const toast = useToast();
  const [view, setView] = useState<View>({ kind: "locked" });
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(
    async (token: string) => {
      setView((v) => (v.kind === "ready" ? v : { kind: "loading" }));
      const r = await listJoinRequests(club.multisig, token, seed);
      if (!r.ok) return setView({ kind: "error", message: REFUSAL_TEXT[r.code] });
      const connection = browserConnection(window.location.origin);
      const ms = await multisigSdk.accounts.Multisig.fromAccountAddress(connection, new PublicKey(club.multisig));
      const votes = r.value.length === 0 ? [] : await openProposals(connection, new PublicKey(club.multisig));
      setView({ kind: "ready", rows: r.value, members: ms.members.map((m) => m.key.toBase58()), voting: votes.flatMap((v) => v.addsMembers ?? []) });
    },
    [club.multisig, seed],
  );

  useEffect(() => {
    const token = me === undefined ? anySavedSession(club.multisig) : (savedSession(club.multisig, me) ?? anySavedSession(club.multisig));
    if (token !== undefined) void load(token).catch((e: unknown) => setView({ kind: "error", message: e instanceof Error ? e.message : String(e) }));
  }, [club.multisig, me, load]);

  async function unlock() {
    if (me === undefined || signMessage === undefined) return toast("Connect your member wallet first.", "error");
    try {
      const s = await openChatSession(club.multisig, me, signMessage, seed);
      if (!s.ok) return setView({ kind: "error", message: isCode(s.code) ? REFUSAL_TEXT[s.code] : "The server didn't accept that. Try again." });
      await load(s.value);
    } catch (e) {
      toast(rejectedText(e, "You didn't sign, so nothing was read."), "error");
    }
  }

  async function propose(row: JoinRequestRow) {
    if (publicKey === null || signTransaction === undefined) return toast("Connect your member wallet first.", "error");
    setBusy(row.wallet);
    try {
      const connection = browserConnection(window.location.origin);
      const p = await buildAddMemberProposal(connection, new PublicKey(club.multisig), publicKey, new PublicKey(row.wallet));
      const sent = await signAndSend(connection, publicKey, p.instructions, signTransaction);
      if (sent.kind === "landed") {
        toast(`Vote #${p.transactionIndex.toString()} opened. The others approve it in the Votes tab.`);
        const token = me === undefined ? undefined : (savedSession(club.multisig, me) ?? anySavedSession(club.multisig));
        if (token !== undefined) await load(token);
      }
      else toast(sent.kind === "failed" ? `It didn't go through: ${sent.error}. Nothing changed.` : "We couldn't confirm it. Check Solscan.", "error");
    } catch (e) {
      toast(rejectedText(e, "You cancelled in your wallet. Nothing was sent."), "error");
    } finally {
      setBusy(null);
    }
  }

  async function send(row: JoinRequestRow) {
    if (me === undefined || signMessage === undefined) return toast("Connect your member wallet first.", "error");
    setBusy(row.wallet);
    try {
      const r = await sendKey(browserConnection(window.location.origin), club, seed, row, me, signMessage);
      toast(r.ok ? "Key sent. Their browser opens the club the next time they check." : REFUSAL_TEXT[r.code], r.ok ? "ok" : "error");
      const token = savedSession(club.multisig, me) ?? anySavedSession(club.multisig);
      if (token !== undefined) await load(token);
    } catch (e) {
      toast(rejectedText(e, "You didn't sign, so nothing was sent."), "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card">
      <h2>Join requests</h2>
      <p className="muted">Wallets that asked to join from the Community page. Requests come in only while the club is listed as open to join.</p>
      {view.kind === "locked" ? (
        <p>
          <button className="btn secondary" type="button" onClick={() => void unlock()}>
            Show join requests
          </button>{" "}
          <span className="muted">Your wallet signs once to prove you&apos;re a member.</span>
        </p>
      ) : null}
      {view.kind === "loading" ? <p className="muted">Reading requests…</p> : null}
      {view.kind === "error" ? <p className="error">{view.message}</p> : null}
      {view.kind === "ready" && view.rows.length === 0 ? <p className="muted">No one is waiting.</p> : null}
      {view.kind === "ready" && view.rows.length > 0 ? (
        <>
          <p className="muted">Adding a member is a club vote. When it runs, any other vote still waiting for approvals closes and has to be proposed again.</p>
          <ul className="join-requests">
            {view.rows.map((row) => {
              const member = view.members.includes(row.wallet);
              return (
                <li key={row.wallet}>
                  <p>
                    <strong>{member ? nameOf(row.wallet) : short(row.wallet)}</strong>{" "}
                    <span className="muted">asked {new Date(row.askedAtSec * 1000).toLocaleDateString()}. Their wallet signed the request.</span>
                  </p>
                  {member ? (
                    row.keySent ? (
                      <p className="muted">Voted in, and the key is on its way. Their browser opens the club the next time they check.</p>
                    ) : (
                      <button className="btn small" type="button" disabled={busy !== null} onClick={() => void send(row)}>
                        Send them the club key
                      </button>
                    )
                  ) : view.voting.includes(row.wallet) ? (
                    <p className="muted">A vote to add them is open in the Votes tab.</p>
                  ) : (
                    <button className="btn small" type="button" disabled={busy !== null} onClick={() => void propose(row)}>
                      Propose adding them
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </section>
  );
}
