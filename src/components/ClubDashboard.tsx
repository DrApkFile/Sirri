"use client";
// Opens a club in this browser: reads its private balance with the club key (decrypted here,
// valued with CoinGecko prices) and keeps it fresh. The page itself is club/ClubPage.
import { useCallback, useEffect, useRef, useState } from "react";
import { findClub, type StoredClub } from "@/lib/club/store";
import { base64UrlToBytes, loadSnapshot, type ClubSnapshot } from "@/lib/club/snapshot";
import { readPulse } from "@/lib/club/pulse";
import { browserConnection } from "@/lib/solana/browser";
import { PrivacyPanel } from "@/components/PrivacyPanel";
import { ClubPage } from "@/components/club/ClubPage";

/**
 * How often an open club page checks the club. Each tick reads the pulse (votes and share
 * records, cheap); a change re-reads the votes at once and the whole club with the indexer at
 * least at the slot the change was seen at, replacing any slower read already running. With no
 * change, the club is re-read as before if no read is running (money arriving shows up there).
 */
const POLL_MS = 15_000;

type Load =
  | { kind: "loading"; step: string }
  | { kind: "not_member" }
  | { kind: "ready"; club: StoredClub; seed: Uint8Array; snap: ClubSnapshot; readAt: number; refreshError?: string }
  | { kind: "error"; club: StoredClub | undefined; message: string };

export function ClubDashboard({ multisig }: { multisig: string }) {
  const [load, setLoad] = useState<Load>({ kind: "loading", step: "Opening club…" });
  const [version, setVersion] = useState(0);
  /** Bumped when the pulse sees another member act: the votes list re-reads straight away. */
  const [pulseTick, setPulseTick] = useState(0);
  const inFlight = useRef(false);
  /** The slot the next read must reach (set by a pulse change), so it can't miss what triggered it. */
  const requireSlot = useRef<bigint | undefined>(undefined);
  /** The last pulse seen; undefined = no baseline (the next pulse only records one). */
  const lastPulse = useRef<string | undefined>(undefined);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  /** After this member's own action landed: re-read now and the votes too, and take a fresh pulse baseline. */
  const afterAction = useCallback(() => {
    lastPulse.current = undefined;
    setPulseTick((t) => t + 1);
    setVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    const found = findClub(multisig);
    if (found === undefined) return setLoad({ kind: "not_member" });
    let cancelled = false;
    inFlight.current = true;
    void (async () => {
      try {
        const freshSeed = base64UrlToBytes(found.seedB64u);
        const slot = requireSlot.current;
        // A refresh keeps showing the last view (and the cards' results) until the new read is in.
        const snap = await loadSnapshot(
          found,
          freshSeed,
          (step) => {
            if (!cancelled) setLoad((prev) => (prev.kind === "ready" ? prev : { kind: "loading", step }));
          },
          slot,
        );
        if (cancelled) return;
        if (requireSlot.current === slot) requireSlot.current = undefined;
        // Keep the same club and key objects across reads so the cards keyed on them don't restart.
        setLoad((prev) =>
          prev.kind === "ready" && prev.club.seedB64u === found.seedB64u
            ? { kind: "ready", club: prev.club, seed: prev.seed, snap, readAt: Date.now() }
            : { kind: "ready", club: found, seed: freshSeed, snap, readAt: Date.now() },
        );
      } catch (e) {
        if (cancelled) return;
        // A failed re-read keeps the last view on screen, saying when it was read; a first load shows the error.
        const message = e instanceof Error ? e.message : String(e);
        setLoad((prev) => (prev.kind === "ready" ? { ...prev, refreshError: message } : { kind: "error", club: found, message }));
      } finally {
        if (!cancelled) inFlight.current = false;
      }
    })();
    return () => {
      cancelled = true;
      inFlight.current = false;
    };
  }, [multisig, version]);

  // Gentle on the indexer: one full read at a time, none while the tab is hidden; a tab coming
  // back into view checks straight away (a covered browser window counts as hidden).
  useEffect(() => {
    const found = findClub(multisig);
    if (found === undefined) return;
    const seed = base64UrlToBytes(found.seedB64u);
    let checking = false;
    async function tick() {
      if (checking || document.visibilityState !== "visible") return;
      checking = true;
      try {
        const pulse = await readPulse(browserConnection(window.location.origin), multisig, seed);
        const changed = pulse !== undefined && lastPulse.current !== undefined && pulse.key !== lastPulse.current;
        if (pulse !== undefined) lastPulse.current = pulse.key;
        if (changed) {
          requireSlot.current = BigInt(pulse.slot);
          setPulseTick((t) => t + 1);
          setVersion((v) => v + 1); // replaces a read already running: it may predate the change
        } else if (!inFlight.current) {
          setVersion((v) => v + 1);
        }
      } finally {
        checking = false;
      }
    }
    const timer = setInterval(() => void tick(), POLL_MS);
    const onVisible = () => void tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [multisig]);

  if (load.kind === "not_member") {
    return (
      <section className="card">
        <h1>Private club</h1>
        <p>Open your invite link to see inside this club.</p>
        <p className="muted">Only members can see what a club holds: the key that opens it travels in the invite link and stays in your browser. Sirri&apos;s server doesn&apos;t have it.</p>
      </section>
    );
  }
  if (load.kind === "loading") return <p className="muted">{load.step}</p>;
  if (load.kind === "error") {
    return (
      <>
        <h1>{load.club?.name ?? "Club"}</h1>
        <p className="error">We couldn&apos;t read the club: {load.message}</p>
        {load.club === undefined ? null : <PrivacyPanel vault={load.club.vault} multisig={load.club.multisig} />}
      </>
    );
  }

  return <ClubPage club={load.club} seed={load.seed} snap={load.snap} readAt={load.readAt} refreshError={load.refreshError} reload={afterAction} pulseTick={pulseTick} />;
}
