"use client";
// On the Clubs tab: whether this device syncs (D21), when it last did, and the controls. Sync runs
// by itself; this card is for turning it on after declining, syncing at once, or stopping.
import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { deleteSyncedCopy, enableSync, renewSync, syncNow, syncStatus, turnOffHere, SYNC_STATUS_EVENT, type SyncResult, type SyncStatus } from "@/lib/sync/client";
import { REFUSAL_TEXT } from "@/components/refusalText";
import { REFUSAL_CODES, type RefusalCode } from "@/core/errors";
import { useToast } from "@/components/ui/Toast";
import { rejectedText } from "@/components/club/walletText";

const isCode = (c: unknown): c is RefusalCode => typeof c === "string" && (REFUSAL_CODES as readonly string[]).includes(c);

function resultText(r: SyncResult): string | undefined {
  if (r.kind === "synced") return undefined;
  if (r.kind === "needs-signature") return "This device's sync pass has ended. Tap Sync now and sign once.";
  if (r.kind === "cant-open") return "Your synced data didn't open with this wallet's signature. This browser keeps what it has.";
  if (r.kind === "off") return "Sync is off on this device.";
  return isCode(r.code) ? REFUSAL_TEXT[r.code] : `Sirri's server couldn't sync right now (${r.status}). Nothing was lost; it tries again by itself.`;
}

export function SyncCard() {
  const { publicKey, signMessage } = useWallet();
  const wallet = publicKey?.toBase58();
  const toast = useToast();
  const [status, setStatus] = useState<SyncStatus | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (wallet === undefined) return setStatus(undefined);
    const read = () => setStatus(syncStatus(wallet));
    read();
    window.addEventListener(SYNC_STATUS_EVENT, read);
    return () => window.removeEventListener(SYNC_STATUS_EVENT, read);
  }, [wallet]);

  async function act(kind: "on" | "now" | "off" | "delete") {
    if (wallet === undefined || signMessage === undefined) return toast("Connect your wallet first.", "error");
    setBusy(true);
    try {
      if (kind === "off") {
        turnOffHere(wallet);
        toast("Sync is off on this device");
      } else if (kind === "delete") {
        toast((await deleteSyncedCopy(wallet)) ? "Your synced copy is deleted from Sirri's server" : "Couldn't delete it right now. Try again in a minute.", "ok");
      } else {
        let r = kind === "on" ? await enableSync(wallet, signMessage) : await syncNow(wallet);
        if (r.kind === "needs-signature") r = await renewSync(wallet, signMessage);
        const text = resultText(r);
        toast(text ?? "Synced", text === undefined ? "ok" : "error");
      }
    } catch (e) {
      toast(rejectedText(e, "You didn't sign, so sync stayed as it was."), "error");
    } finally {
      setBusy(false);
      setStatus(syncStatus(wallet));
    }
  }

  return (
    <section className="card">
      <h2>Sync across your devices</h2>
      {wallet === undefined ? <p className="muted">Connect your wallet and your clubs, chat passes and settings save to your account by themselves.</p> : null}
      {status?.kind === "on" ? (
        <>
          <p className="muted">
            On. Your clubs, their keys and your settings save to your account, sealed so only your wallet can open them; Sirri&apos;s server can&apos;t.{" "}
            {status.syncedAtSec > 0 ? `Last synced ${new Date(status.syncedAtSec * 1000).toLocaleString()}.` : null} On another device, connect the same wallet and sign twice.
          </p>
          <p>
            <button className="btn" type="button" disabled={busy} onClick={() => void act("now")}>
              Sync now
            </button>{" "}
            <button className="btn secondary" type="button" disabled={busy} onClick={() => void act("off")}>
              Turn off here
            </button>{" "}
            <button className="btn secondary" type="button" disabled={busy} onClick={() => void act("delete")}>
              Delete synced copy
            </button>
          </p>
        </>
      ) : null}
      {status?.kind === "off" ? (
        <>
          <p className="muted">Off on this device. Turn it on to save your clubs and settings to your account, sealed so only your wallet can open them. Your wallet asks you to sign twice.</p>
          <button className="btn" type="button" disabled={busy} onClick={() => void act("on")}>
            Turn on sync
          </button>
        </>
      ) : null}
    </section>
  );
}
