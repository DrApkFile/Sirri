"use client";
// Start a buy (PRD §3.3 steps 1-3): get the dealer's price with CoinGecko as referee, then
// propose the club's private payment, approve it, and attach the price to it. Shown in the club's
// Buy sheet, with the theme card (step 1) and the pre-vote cards (step 2).
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { PublicKey } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { attachQuote, buildBuyProposal, requestQuote, type QuoteOffer } from "@/lib/club/buy";
import type { ClubSnapshot } from "@/lib/club/snapshot";
import type { StoredClub } from "@/lib/club/store";
import { TEST_MIRRORS, allMirrors, type MirrorAsset } from "@/lib/dealer/inventory";
import { loadMirrors, makeMirror, readBar, type BarAnswer } from "@/lib/dealer/mirrorsClient";
import { firstOnSale, pickerGroups, standingOf, type BarStanding } from "@/lib/dealer/tokenPicks";
import { browserConnection, signAndSend } from "@/lib/solana/browser";
import { proposalStatus } from "@/lib/squads/instructions";
import { solscanTx } from "@/lib/network";
import { REFUSAL_TEXT } from "@/components/refusalText";
import { Refused } from "@/components/Refused";
import { QuoteReferee } from "./QuoteReferee";
import { MarketCheck } from "./MarketCheck";
import { ThemeCard } from "@/components/ThemeCard";
import { ThemePicks } from "@/components/ThemePicks";
import { TokenSearch } from "@/components/trail/TokenSearch";
import { Steps } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { rejectedText } from "@/components/club/walletText";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";

const STEPS = ["Choose", "Check the price", "Propose", "Vote"] as const;

type Phase =
  | { kind: "form"; error?: ReactNode; signature?: string }
  | { kind: "pricing"; step?: string }
  | { kind: "priced"; offer: QuoteOffer; error?: ReactNode }
  | { kind: "working"; step: string }
  | { kind: "proposed"; index: bigint; attached: boolean; note?: ReactNode };

/** Leave a little time for the wallet before the price runs out. */
const PROPOSE_MARGIN_SEC = 5;

/** The select's value for a pasted token whose test copy isn't made yet. */
const PASTED = "pasted";

export function BuyPanel({ pastedMint, club, seed, snap, cashOutOpen, onProposed, onBusy, onSeeVotes }: { pastedMint?: string; club: StoredClub; seed: Uint8Array; snap: ClubSnapshot; cashOutOpen: boolean; onProposed: () => void; onBusy: (busy: boolean) => void; onSeeVotes: () => void }) {
  const { publicKey, signTransaction } = useWallet();
  const toast = useToast();
  const [phase, setPhase] = useState<Phase>({ kind: "form" });
  const [assetMint, setAssetMint] = useState(TEST_MIRRORS[0]?.devnetMint ?? "");
  const [usd, setUsd] = useState("");
  const [mirrors, setMirrors] = useState<readonly MirrorAsset[]>(allMirrors());
  // One bar (task 23): every mirror is offered only while it passes the same bar as a pasted token.
  const [bars, setBars] = useState<ReadonlyMap<string, BarStanding>>(new Map());
  const [pasted, setPasted] = useState<{ kind: "loading" } | { kind: "ready"; answer: BarAnswer } | { kind: "unreadable"; detail: string } | undefined>(pastedMint === undefined ? undefined : { kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    void loadMirrors().then(() => {
      if (!cancelled) setMirrors(allMirrors());
    });
    if (pastedMint !== undefined) {
      void readBar(pastedMint)
        .then((r) => {
          if (cancelled) return;
          setPasted(r.ok ? { kind: "ready", answer: r.value } : { kind: "unreadable", detail: REFUSAL_TEXT[r.code] });
          if (r.ok && r.value.stocked !== null) setAssetMint(r.value.stocked);
          else if (r.ok && r.value.bar.pass) setAssetMint(PASTED);
        })
        .catch((err: unknown) => {
          if (!cancelled) setPasted({ kind: "unreadable", detail: err instanceof Error ? err.message : String(err) });
        });
    }
    return () => {
      cancelled = true;
    };
  }, [pastedMint]);

  // Check every listed mirror against the bar (the server caches each read for 10 minutes).
  const mirrorKey = mirrors.map((m) => m.devnetMint).join(",");
  useEffect(() => {
    let cancelled = false;
    for (const m of mirrors) {
      if (bars.has(m.devnetMint)) continue;
      void readBar(m.pricedBy.mainnetMint)
        .then((r) => standingOf(r.ok ? r.value.bar : undefined))
        .catch(() => standingOf(undefined))
        .then((st) => {
          if (!cancelled) setBars((old) => new Map(old).set(m.devnetMint, st));
        });
    }
    return () => {
      cancelled = true;
    };
    // Keyed on the list of mirrors only: a standing already read isn't read again while the sheet is open.
  }, [mirrorKey]);
  const standing = (m: MirrorAsset): BarStanding => bars.get(m.devnetMint) ?? { kind: "checking" };
  const groups = pickerGroups(mirrors, club.theme);
  const chosen = mirrors.find((m) => m.devnetMint === assetMint);
  const chosenStanding = chosen === undefined ? undefined : standing(chosen);
  const offSale = mirrors.flatMap((m) => {
    const st = standing(m);
    return st.kind === "off-sale" ? [{ m, reasons: st.reasons }] : [];
  });
  // Move off a mirror that turned out to be off sale, to the first one on sale.
  useEffect(() => {
    if (chosenStanding?.kind !== "off-sale") return;
    const next = firstOnSale(groups, standing);
    if (next !== undefined) setAssetMint(next.devnetMint);
    // Follows the chosen mirror's standing only.
  }, [chosenStanding?.kind]);

  async function getPrice(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPhase({ kind: "pricing" });
    try {
      let mint = assetMint;
      if (mint === PASTED && pastedMint !== undefined) {
        setPhase({ kind: "pricing", step: "Sirri's trading partner is making the test copy (about a minute)…" });
        const made = await makeMirror(pastedMint);
        if (!made.ok) {
          toast(`No test copy: ${REFUSAL_TEXT[made.code]}`, "error");
          return setPhase({ kind: "form", error: <Refused code={made.code} detail={made.detail} /> });
        }
        mint = made.value.devnetMint;
        setMirrors(allMirrors());
        setAssetMint(mint);
        setPhase({ kind: "pricing" });
      }
      const offer = await requestQuote(club.multisig, mint, usd, [seed]);
      if (!offer.ok) toast(`No price: ${REFUSAL_TEXT[offer.code]}`, "error");
      setPhase(offer.ok ? { kind: "priced", offer: offer.value } : { kind: "form", error: <Refused code={offer.code} detail={offer.detail} /> });
    } catch (err) {
      setPhase({ kind: "form", error: err instanceof Error ? err.message : String(err) });
    }
  }

  async function propose(offer: QuoteOffer) {
    if (publicKey === null || signTransaction === undefined) return setPhase({ kind: "priced", offer, error: "Connect a member wallet first." });
    if (Date.now() / 1000 > offer.quote.expiresAtSec - PROPOSE_MARGIN_SEC) return setPhase({ kind: "form", error: REFUSAL_TEXT.QUOTE_EXPIRED });
    onBusy(true);
    try {
      const connection = browserConnection(window.location.origin);
      setPhase({ kind: "working", step: "Preparing the club's private payment (this can take a minute)…" });
      const built = await buildBuyProposal(connection, snap.client, snap.view, new PublicKey(club.multisig), publicKey, offer);
      for (const [i, batch] of built.batches.entries()) {
        setPhase({ kind: "working", step: `Approve in your wallet (${i + 1} of ${built.batches.length})…` });
        const sent = await signAndSend(connection, publicKey, batch, signTransaction);
        if (sent.kind !== "landed") {
          const why = sent.kind === "failed" ? `It didn't go through: ${sent.error}.` : "We couldn't confirm it. Check Solscan before trying again.";
          toast(why, "error");
          return setPhase({ kind: "form", error: why, signature: sent.signature });
        }
      }
      setPhase({ kind: "working", step: "Attaching the price to the buy…" });
      const attached = await attachQuote(offer, club.multisig, built.transactionIndex, [seed]);
      setPhase({ kind: "proposed", index: built.transactionIndex, attached: attached.ok, ...(attached.ok ? {} : { note: <Refused code={attached.code} detail={attached.detail} /> }) });
      toast(attached.ok ? `Buy #${built.transactionIndex.toString()} proposed` : "Proposed, but the price couldn't be attached", attached.ok ? "ok" : "error");
      onProposed();
    } catch (err) {
      const text = rejectedText(err, "You cancelled in your wallet. Nothing was sent.");
      toast(text, "error");
      setPhase({ kind: "priced", offer, error: text });
    } finally {
      onBusy(false);
    }
  }

  // The vote moves on in other browsers too: once this buy is done or cancelled, this note goes
  // (re-checked on every club refresh: the 15 s poll and after each action).
  const proposedIndex = phase.kind === "proposed" ? phase.index : undefined;
  useEffect(() => {
    if (proposedIndex === undefined) return;
    let cancelled = false;
    void proposalStatus(browserConnection(window.location.origin), new PublicKey(club.multisig), proposedIndex)
      .then((status) => {
        if (!cancelled && (status === "executed" || status === "cancelled" || status === "rejected")) setPhase({ kind: "form" });
      })
      .catch(() => {
        // A failed read keeps the note; the next refresh tries again.
      });
    return () => {
      cancelled = true;
    };
  }, [proposedIndex, club.multisig, snap]);

  if (phase.kind === "proposed") {
    return (
      <>
        <Steps steps={STEPS} at={3} />
        {phase.attached ? (
          <div className="result ok">
            <p className="result-title">Buy #{phase.index.toString()} is up for a vote</p>
            <p>With your approval. Once enough members approve on the Votes tab, anyone can complete it there.</p>
          </div>
        ) : (
          <p className="error">Buy #{phase.index.toString()} was proposed, but its price couldn&apos;t be attached: {phase.note} Don&apos;t approve it; start a new buy.</p>
        )}
        <p className="sheet-actions">
          <button className="btn" type="button" onClick={onSeeVotes}>
            See the vote
          </button>
          <button className="btn secondary" type="button" onClick={() => setPhase({ kind: "form" })}>
            Start another buy
          </button>
        </p>
      </>
    );
  }

  if (phase.kind === "priced" || phase.kind === "working") {
    const offer = phase.kind === "priced" ? phase.offer : undefined;
    return (
      <>
        <Steps steps={STEPS} at={phase.kind === "priced" ? 1 : 2} />
        {offer === undefined ? null : <QuoteReferee offer={offer} ownPrice={snap.prices.get(offer.quote.assetMint)} />}
        {offer === undefined ? null : <MarketCheck assetMint={offer.quote.assetMint} dealerUsd={offer.terms.asset.usd} />}
        {offer === undefined ? null : (
          <p className="muted">
            Start the vote within {Math.max(0, offer.quote.expiresAtSec - Math.floor(Date.now() / 1000))} s. Then the price holds for {offer.settleWindowSec / 60} minutes while members approve.
          </p>
        )}
        {phase.kind === "priced" && phase.error !== undefined ? <p className="error">{phase.error}</p> : null}
        <p className="sheet-actions">
          <button className="btn" type="button" disabled={offer === undefined} onClick={() => offer !== undefined && void propose(offer)}>
            {phase.kind === "working" ? phase.step : "Propose this buy"}
          </button>{" "}
          <button className="btn secondary" type="button" disabled={phase.kind === "working"} onClick={() => setPhase({ kind: "form" })}>
            Back
          </button>
        </p>
      </>
    );
  }

  // A buy's payment would likely pick the same private notes as the open cash-out's, so one of
  // the two would fail on Solana: new buys wait until the cash-out is paid or cancelled.
  if (cashOutOpen) {
    return (
      <section>
        <p className="notice">A cash-out is waiting for its vote. New buys wait until it is paid out or cancelled.</p>
      </section>
    );
  }

  return (
    <>
    <form onSubmit={(e) => void getPrice(e)}>
      <Steps steps={STEPS} at={0} />
      <p className="muted">The club buys from its trading partner: a seller run by Sirri that charges the CoinGecko price plus a small fee, shown before anyone votes.</p>
      <p className="muted">On the test network, Sirri&apos;s trading partner makes a test copy priced from the real token. On mainnet it would source the real token.</p>
      {pasted === undefined ? null : <PastedNote pasted={pasted} mint={pastedMint} />}
      <label htmlFor="buy-asset">What to buy</label>
      <select id="buy-asset" value={assetMint} onChange={(e) => setAssetMint(e.target.value)}>
        {groups.map((g) => (
          <optgroup key={g.label} label={g.label}>
            {g.mirrors.map((m) => {
              const st = standing(m);
              return (
                <option key={m.devnetMint} value={m.devnetMint} disabled={st.kind === "off-sale"}>
                  {m.name}
                  {st.kind === "off-sale" ? " (off sale: fails Sirri's bar)" : st.kind === "checking" ? " (checking Sirri's bar…)" : ""}
                </option>
              );
            })}
          </optgroup>
        ))}
        {pasted?.kind === "ready" && pasted.answer.stocked === null && pasted.answer.bar.pass ? (
          <option value={PASTED}>{pasted.answer.symbol ?? "Pasted token"}, test copy made on this first buy</option>
        ) : null}
      </select>
      {assetMint !== PASTED && chosenStanding?.kind === "checking" ? <p className="muted">Checking it against Sirri&apos;s bar…</p> : null}
      {offSale.length === 0 ? null : (
        <details className="off-sale">
          <summary className="muted">
            {offSale.length === 1 ? "1 test mirror is" : `${offSale.length} test mirrors are`} off sale: they fail the same bar as a pasted token
          </summary>
          <ul>
            {offSale.map(({ m, reasons }) => (
              <li key={m.devnetMint}>
                {m.realName}: {reasons.join(" ")}
              </li>
            ))}
          </ul>
          <CoinGeckoAttribution />
        </details>
      )}
      <label htmlFor="buy-usd">How much (US dollars)</label>
      <input id="buy-usd" inputMode="decimal" value={usd} onChange={(e) => setUsd(e.target.value)} placeholder="2" required />
      {phase.kind === "form" && phase.error !== undefined ? (
        <p className="error">
          {phase.error}{" "}
          {phase.signature === undefined ? null : (
            <a href={solscanTx(phase.signature)} target="_blank" rel="noreferrer">
              Solscan
            </a>
          )}
        </p>
      ) : null}
      <p className="sheet-actions">
        <button className="btn" type="submit" disabled={phase.kind === "pricing" || (assetMint !== PASTED && chosenStanding?.kind !== "on-sale")}>
          {phase.kind === "pricing" ? (phase.step ?? "Asking the trading partner…") : "Get a price"}
        </button>
      </p>
      <ThemeCard theme={club.theme} />
      <ThemePicks />
    </form>
    <section className="card buy-paste">
      <h2>Look up any token</h2>
      <p className="muted">Paste a Solana token address to see what CoinGecko&apos;s data shows about it.</p>
      <TokenSearch label="Token address" />
    </section>
    </>
  );
}

function PastedNote({ pasted, mint }: { pasted: { kind: "loading" } | { kind: "ready"; answer: BarAnswer } | { kind: "unreadable"; detail: string }; mint: string | undefined }) {
  if (pasted.kind === "loading") return <p className="muted">Checking the pasted token against Sirri&apos;s bar…</p>;
  if (pasted.kind === "unreadable") return <p className="error">We couldn&apos;t check the pasted token: {pasted.detail}</p>;
  const { answer } = pasted;
  if (answer.bar.pass) return null;
  const failed = answer.bar.checks.filter((c) => c.result === "fail");
  return (
    <div className="notice">
      <p>
        {answer.symbol ?? "The pasted token"} doesn&apos;t pass Sirri&apos;s bar for a club buy, so it can&apos;t be bought here:
      </p>
      <ul>
        {failed.map((c) => (
          <li key={c.id}>{c.text}</li>
        ))}
      </ul>
      {mint === undefined ? null : <a href={`/trail/${mint}`}>See its trail</a>}
      <CoinGeckoAttribution />
    </div>
  );
}
