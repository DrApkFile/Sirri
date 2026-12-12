"use client";
// On an open club's card: ask to join, then wait. The club votes the wallet in; a member sends the
// club key sealed so only this browser can open it; this card then saves the club here (D20).
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { loadClubs } from "@/lib/club/store";
import { askToJoin, checkMyJoin, savedJoin, withdrawJoin, type JoinState } from "@/lib/join/client";
import { browserConnection } from "@/lib/solana/browser";
import { REFUSAL_TEXT } from "@/components/refusalText";
import { useToast } from "@/components/ui/Toast";
import { rejectedText } from "@/components/club/walletText";

const POLL_MS = 30_000;

export function JoinButton({ multisig }: { multisig: string }) {
  const { publicKey, signMessage } = useWallet();
  const wallet = publicKey?.toBase58();
  const toast = useToast();
  const [state, setState] = useState<JoinState | { kind: "member" }>({ kind: "none" });
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    if (loadClubs().some((c) => c.multisig === multisig)) return setState({ kind: "member" });
    if (wallet === undefined || savedJoin(multisig, wallet) === undefined) return setState({ kind: "none" });
    try {
      setState(await checkMyJoin(browserConnection(window.location.origin), multisig, wallet, window.location.origin));
    } catch {
      // A failed read keeps what was shown; the next poll tries again.
    }
  }, [multisig, wallet]);

  useEffect(() => {
    void check();
  }, [check]);

  useEffect(() => {
    if (state.kind !== "waiting") return;
    const t = setInterval(() => void check(), POLL_MS);
    return () => clearInterval(t);
  }, [state.kind, check]);

  async function ask() {
    if (wallet === undefined || signMessage === undefined) return toast("Connect your wallet first.", "error");
    setBusy(true);
    try {
      const r = await askToJoin(multisig, wallet, signMessage);
      if (!r.ok) {
        toast(REFUSAL_TEXT[r.code], "error");
        setState({ kind: "refused", code: r.code, detail: r.detail });
      } else {
        toast("Request sent");
        await check();
      }
    } catch (e) {
      toast(rejectedText(e, "You didn't sign, so nothing was sent."), "error");
    } finally {
      setBusy(false);
    }
  }

  async function withdraw() {
    if (wallet === undefined) return;
    setBusy(true);
    await withdrawJoin(multisig, wallet);
    setBusy(false);
    setState({ kind: "none" });
    toast("Request withdrawn");
  }

  if (state.kind === "member" || state.kind === "joined") {
    return (
      <p className="join-line">
        {state.kind === "joined" ? `You're in ${state.name}. ` : "You're a member. "}
        <Link className="btn small" href={`/club/${multisig}`}>
          Open the club
        </Link>
      </p>
    );
  }
  if (state.kind === "waiting") {
    return (
      <div className="join-line">
        <p className="muted">
          Request sent {new Date(state.askedAtSec * 1000).toLocaleDateString()}. The club votes on it. Once they add you, a member sends the club key and this page opens the club for you.
        </p>
        <button className="btn small" type="button" disabled={busy} onClick={() => void check()}>
          Check now
        </button>{" "}
        <button className="btn secondary small" type="button" disabled={busy} onClick={() => void withdraw()}>
          Withdraw
        </button>
      </div>
    );
  }
  return (
    <div className="join-line">
      {state.kind === "refused" ? <p className="error">{REFUSAL_TEXT[state.code]}</p> : null}
      <button className="btn small" type="button" disabled={busy || wallet === undefined} onClick={() => void ask()}>
        Ask to join
      </button>
      {wallet === undefined ? <span className="muted"> Connect your wallet to ask.</span> : null}
    </div>
  );
}
