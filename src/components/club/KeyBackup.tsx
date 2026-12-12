"use client";
// "Back up your club keys": seal this browser's clubs with your wallet and keep the sealed copy on
// Sirri's server, so a new phone or a cleared browser can get them back. Sirri can't open it.
import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { backUpClubs, deleteBackup, restoreClubs, type BackupResult } from "@/lib/club/backupClient";
import { REFUSAL_TEXT } from "@/components/refusalText";
import { REFUSAL_CODES, type RefusalCode } from "@/core/errors";
import { useToast } from "@/components/ui/Toast";

const isCode = (c: unknown): c is RefusalCode => typeof c === "string" && (REFUSAL_CODES as readonly string[]).includes(c);

function failureText(r: Extract<BackupResult, { ok: false }>): string {
  if (r.reason === "no-clubs") return "There are no clubs in this browser to back up yet.";
  if (r.reason === "not-found") return "There's no backup for this wallet yet.";
  if (r.reason === "cant-open") return "This wallet's signature didn't open the backup. Use the wallet you backed up with; your invite links still work.";
  if (isCode(r.code)) return REFUSAL_TEXT[r.code];
  return `Sirri's server couldn't do that (${r.status ?? "no answer"}). Nothing changed; try again in a minute.`;
}

export function KeyBackup({ onRestored }: { onRestored?: () => void }) {
  const { publicKey, signMessage } = useWallet();
  const [state, setState] = useState<{ busy: boolean; message?: string }>({ busy: false });
  const toast = useToast();

  async function run(kind: "backup" | "restore" | "delete") {
    if (publicKey === null || signMessage === undefined) return setState({ busy: false, message: "Connect your wallet first." });
    const wallet = publicKey.toBase58();
    setState({ busy: true, message: "Your wallet asks you to sign twice: once to seal or open, once to prove it's you." });
    try {
      const r = kind === "backup" ? await backUpClubs(wallet, signMessage) : kind === "restore" ? await restoreClubs(wallet, signMessage) : await deleteBackup(wallet, signMessage);
      if (!r.ok) {
        const message = failureText(r);
        toast(message, "error");
        return setState({ busy: false, message });
      }
      const message =
        kind === "backup"
          ? `Backed up ${r.clubs === 1 ? "1 club" : `${r.clubs} clubs`}. Back up again after you join a new club.`
          : kind === "restore"
            ? r.clubs === 0
              ? "Your backup has no clubs this browser doesn't already have."
              : `Brought back ${r.clubs === 1 ? "1 club" : `${r.clubs} clubs`}.`
            : "Your backup is deleted from Sirri's server.";
      toast(message);
      setState({ busy: false, message });
      if (kind === "restore" && r.clubs > 0) onRestored?.();
    } catch (e) {
      const message = e instanceof Error && /reject/i.test(e.message) ? "You didn't sign, so nothing changed." : "Something went wrong. Nothing changed.";
      toast(message, "error");
      setState({ busy: false, message });
    }
  }

  return (
    <section className="card">
      <h2>Back up your club keys</h2>
      <p className="muted">
        Your clubs&apos; keys live only in this browser. A backup seals them with a signature only your wallet can make, and keeps the sealed copy on Sirri&apos;s server, so you can
        get them back on a new phone. Sirri can&apos;t open it. If you lose this wallet, the backup can&apos;t be opened, but your invite links still work.
      </p>
      <p>
        <button className="btn" type="button" disabled={state.busy} onClick={() => void run("backup")}>
          Back up now
        </button>{" "}
        <button className="btn secondary" type="button" disabled={state.busy} onClick={() => void run("restore")}>
          Restore from backup
        </button>{" "}
        <button className="btn secondary" type="button" disabled={state.busy} onClick={() => void run("delete")}>
          Delete backup
        </button>
      </p>
      {state.message === undefined ? null : <p className="muted">{state.message}</p>}
    </section>
  );
}
