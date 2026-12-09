"use client";
// On a token's trail page: Sirri's bar for a club buy (src/core/buyBar.ts), checked by the
// server from CoinGecko. A token that passes gets "Propose a buy for <club>" for each club in
// this browser; one that fails shows which checks failed, and no buy button.
import { useEffect, useState } from "react";
import Link from "next/link";
import type { BarCheck } from "@/core/buyBar";
import { loadClubs, type StoredClub } from "@/lib/club/store";
import { readBar, type BarAnswer } from "@/lib/dealer/mirrorsClient";
import { REFUSAL_TEXT } from "@/components/refusalText";

type State = { kind: "loading" } | { kind: "ready"; answer: BarAnswer } | { kind: "unreadable"; detail: string };

const MARK: Record<BarCheck["result"], string> = { pass: "Passes", fail: "Fails", warn: "Warning" };

export function BuyBarCard({ mint }: { mint: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [clubs, setClubs] = useState<StoredClub[]>([]);

  useEffect(() => {
    let cancelled = false;
    setClubs(loadClubs());
    void readBar(mint)
      .then((r) => {
        if (!cancelled) setState(r.ok ? { kind: "ready", answer: r.value } : { kind: "unreadable", detail: REFUSAL_TEXT[r.code] });
      })
      .catch((e: unknown) => {
        if (!cancelled) setState({ kind: "unreadable", detail: e instanceof Error ? e.message : String(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [mint]);

  return (
    <section className="card buy-bar">
      <h2>Can a club buy it?</h2>
      {state.kind === "loading" ? <p className="muted">Checking it against Sirri&apos;s bar…</p> : null}
      {state.kind === "unreadable" ? <p className="error">We couldn&apos;t check it: {state.detail}</p> : null}
      {state.kind === "ready" ? (
        <>
          <p className="muted">
            {state.answer.bar.pass ? "It passes Sirri's bar for a club buy." : "It doesn't pass Sirri's bar for a club buy, so there's no buy button."} These are Sirri&apos;s own checks on CoinGecko&apos;s data.
          </p>
          <ul className="bar-checks">
            {state.answer.bar.checks.map((c) => (
              <li key={c.id} className={`bar-${c.result}`}>
                <span className="bar-mark">{MARK[c.result]}</span> {c.text}
              </li>
            ))}
          </ul>
          {state.answer.bar.pass ? (
            clubs.length === 0 ? (
              <p className="muted">Join or start a club to propose buying it.</p>
            ) : (
              <>
                <p className="sheet-actions">
                  {clubs.map((c) => (
                    <Link key={c.multisig} className="btn" href={`/club/${c.multisig}?buy=${mint}`}>
                      Propose a buy for {c.name}
                    </Link>
                  ))}
                </p>
                <p className="muted">On the test network, Sirri&apos;s trading partner makes a test copy priced from the real token. On mainnet it would source the real token.</p>
              </>
            )
          ) : null}
        </>
      ) : null}
    </section>
  );
}
