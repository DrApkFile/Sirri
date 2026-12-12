"use client";
// Automatic sync (D21), mounted once in the app frame. When a wallet connects, sync turns on by
// itself the first time on a device (the wallet asks for two signatures), then runs with no
// signature: right away, whenever this browser's saved data changes, when the tab comes back into
// view, and once a minute for what other devices saved. Declined once, it waits for the Clubs tab.
import { useEffect, useRef } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { enableSync, hasLocalChanges, renewSync, syncNow, syncStatus, type SyncResult } from "@/lib/sync/client";
import { useToast } from "@/components/ui/Toast";

const CHECK_MS = 15_000;
const PULL_MS = 60_000;

export function AutoSync() {
  const { publicKey, signMessage } = useWallet();
  const wallet = publicKey?.toBase58();
  const toast = useToast();
  const asked = useRef(new Set<string>());
  const running = useRef(false);

  useEffect(() => {
    if (wallet === undefined || signMessage === undefined) return;
    let lastPull = 0;

    async function run(result: () => Promise<SyncResult>): Promise<void> {
      if (running.current) return;
      running.current = true;
      try {
        const r = await result();
        if (r.kind === "needs-signature" && !asked.current.has(`renew:${wallet}`)) {
          asked.current.add(`renew:${wallet}`);
          await renewSync(wallet!, signMessage!);
        }
        if (r.kind === "cant-open") toast("Your synced data didn't open with this wallet's signature. This browser keeps what it has.", "error");
      } catch {
        // wallet declined or the network failed: try again on the next tick, never with a prompt
      } finally {
        running.current = false;
      }
    }

    async function start() {
      const status = syncStatus(wallet!);
      if (status.kind === "on") return run(() => syncNow(wallet!));
      if (status.declined || asked.current.has(wallet!)) return;
      asked.current.add(wallet!);
      running.current = true;
      try {
        const r = await enableSync(wallet!, signMessage!);
        if (r.kind === "synced") toast("Sync is on: your clubs and settings are saved to your account, sealed so only your wallet opens them");
        else if (r.kind === "failed") toast("Sync couldn't start right now. You can turn it on from the Clubs tab.", "error");
      } catch {
        // declined in the wallet: stay off until they turn it on from the Clubs tab
      } finally {
        running.current = false;
      }
    }

    void start();
    const tick = setInterval(() => {
      if (document.visibilityState !== "visible" || syncStatus(wallet).kind !== "on") return;
      const now = Date.now();
      if (hasLocalChanges(wallet) || now - lastPull > PULL_MS) {
        lastPull = now;
        void run(() => syncNow(wallet));
      }
    }, CHECK_MS);
    const onFocus = () => {
      if (document.visibilityState === "visible" && syncStatus(wallet).kind === "on") void run(() => syncNow(wallet));
    };
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [wallet, signMessage, toast]);

  return null;
}
