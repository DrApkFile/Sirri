"use client";
// A club as a member sees it once read: tabs (Home, Votes, Chat, Members) and the three action
// sheets (Add money, Buy, Cash out). Every panel stays mounted while hidden, so the votes and
// chat keep polling for their badges and a running wallet step is never cut off.
import { useCallback, useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { valueMicroUsd } from "@/core/money";
import { navNetOfOpen } from "@/core/shares";
import { readLedger, type LedgerLoad } from "@/lib/club/ledgerClient";
import { SOL_KEY, type ClubSnapshot } from "@/lib/club/snapshot";
import type { StoredClub } from "@/lib/club/store";
import { markVotesSeen, seenVotes } from "@/components/shell/useBadges";
import { VaultSetup } from "@/components/VaultSetup";
import { AddMoney } from "@/components/contribute/AddMoney";
import { BuyPanel } from "@/components/buy/BuyPanel";
import { OpenBuys } from "@/components/buy/OpenBuys";
import { ChatPanel } from "@/components/ChatPanel";
import { LocalCurrencyProvider } from "@/components/LocalCurrency";
import { Sheet } from "@/components/ui/Sheet";
import { ClubTabs, useClubTab, type ClubTab } from "./ClubTabs";
import { useSearchParams } from "next/navigation";
import { isSolanaAddress } from "@/lib/trail/mint";
import { ClubSettings } from "./ClubSettings";
import { HomeTab, type ClubAction } from "./HomeTab";
import { MembersTab } from "./MembersTab";
import { CashOutFlow } from "./CashOutFlow";
import { EXAMPLE_LABEL } from "@/lib/demo/operator";
import { readIsExample } from "@/lib/club/exampleCheck";
import { loadNames, saveNames, sameNames, type Names } from "@/lib/club/names";
import { NamesProvider } from "./NamesContext";
import { PastVotes } from "./PastVotes";
import { useClubEvents } from "./useClubEvents";

const SHEET_TITLE: Record<ClubAction, string> = { add: "Add money", buy: "Buy for the club", cashout: "Cash out" };

export function ClubPage({ club, seed, snap, readAt, refreshError, reload, pulseTick }: { club: StoredClub; seed: Uint8Array; snap: ClubSnapshot; readAt: number; refreshError: string | undefined; reload: () => void; pulseTick: number }) {
  const { publicKey } = useWallet();
  const me = publicKey?.toBase58();
  const [ledger, setLedger] = useState<LedgerLoad>({ kind: "loading" });
  const [tab, setTab] = useClubTab();
  // `?buy=<mainnet mint>`: opened from a token's trail page ("Propose a buy for …").
  const buyParam = useSearchParams().get("buy");
  const pastedMint = buyParam !== null && isSolanaAddress(buyParam) ? buyParam : undefined;
  // `?tab=chat&share=<mint>`: a token card from the Research tab, waiting to be sent to the chat.
  const shareParam = useSearchParams().get("share");
  const shareMint = shareParam !== null && isSolanaAddress(shareParam) ? shareParam : undefined;
  const [sheet, setSheet] = useState<ClubAction | undefined>(pastedMint === undefined ? undefined : "buy");
  const [busy, setBusy] = useState(false);
  const [unreadChat, setUnreadChat] = useState(0);
  const [openVotes, setOpenVotes] = useState<string[]>([]);
  const [example, setExample] = useState(false);
  const [names, setNames] = useState<Names>(() => loadNames(club.multisig));
  const entries = ledger.kind === "ready" ? ledger.ledger.entries : undefined;
  const { events, votes } = useClubEvents(club.multisig, seed, entries, pulseTick);

  // Names from the chat override this browser's cache, which keeps them for the other tabs.
  const onNames = useCallback(
    (incoming: Names) =>
      setNames((old) => {
        const merged = new Map([...old, ...incoming]);
        if (sameNames(old, merged)) return old;
        saveNames(club.multisig, merged);
        return merged;
      }),
    [club.multisig],
  );

  /** From a chat line to its vote: the Votes tab, scrolled to the vote and briefly highlighted. */
  const showVote = useCallback(
    (index: bigint) => {
      setTab("votes");
      window.setTimeout(() => {
        const el = document.getElementById(`vote-${index.toString()}`);
        if (el === null) return;
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.add("flash");
        window.setTimeout(() => el.classList.remove("flash"), 1_600);
      }, 80);
    },
    [setTab],
  );

  useEffect(() => {
    let cancelled = false;
    void readIsExample(club.multisig).then((d) => {
      if (!cancelled) setExample(d === true);
    });
    return () => {
      cancelled = true;
    };
  }, [club.multisig]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const read = await readLedger(seed, snap.history, snap.redemptions);
        if (!cancelled) setLedger(read.ok ? { kind: "ready", ledger: read.value } : { kind: "error", refusal: read });
      } catch (e) {
        if (!cancelled) setLedger({ kind: "error", refusal: { detail: e instanceof Error ? e.message : String(e) } });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [seed, snap]);

  // Votes seen on the Votes tab stop counting, here and on the app's Activity tab.
  useEffect(() => {
    if (tab === "votes" && openVotes.length > 0) markVotesSeen(openVotes);
  }, [tab, openVotes]);
  const seen = seenVotes();
  const unseenVotes = tab === "votes" ? 0 : openVotes.filter((k) => !seen.has(k)).length;
  const onOpenVotes = useCallback((keys: string[]) => setOpenVotes((old) => (old.join() === keys.join() ? old : keys)), []);

  const closeSheet = useCallback(() => setSheet(undefined), []);
  const seeVotes = useCallback(() => {
    setSheet(undefined);
    setTab("votes");
  }, [setTab]);

  // An open cash-out's payout is still in the vault but already owed: the club's value for
  // members leaves it out (its units are already burned).
  const open = ledger.kind === "ready" && ledger.ledger.checked.ok ? ledger.ledger.checked.value.open : undefined;
  const sol = snap.prices.get(SOL_KEY);
  const nav = navNetOfOpen(snap.nav, open, sol?.kind === "priced" ? sol.usd : undefined);
  const owed = open !== undefined && sol?.kind === "priced" ? valueMicroUsd(open.amountBase, open.decimals, sol.usd) : undefined;
  const panel = (t: ClubTab) => ({ id: `panel-${t}`, role: "tabpanel", "aria-labelledby": `tab-${t}`, hidden: tab !== t });

  return (
    <NamesProvider names={names}>
    <LocalCurrencyProvider>
      <div className="club-head">
        <div>
          <h1>{club.name}</h1>
          {example ? <p className="example-line">{EXAMPLE_LABEL}</p> : null}
        </div>
        <ClubSettings />
      </div>
      <ClubTabs tab={tab} onChange={setTab} badges={{ votes: unseenVotes, chat: unreadChat }} />
      {refreshError === undefined ? null : (
        <p className="notice">
          Couldn&apos;t refresh the club ({refreshError}). Showing what we read at {new Date(readAt).toLocaleTimeString()}; trying again shortly.
        </p>
      )}
      <div {...panel("home")}>
        <VaultSetup club={club} seed={seed} />
        <HomeTab snap={snap} nav={nav} ledger={ledger} me={me} open={open} owed={owed} onAction={setSheet} />
      </div>
      <div {...panel("votes")}>
        <OpenBuys club={club} seed={seed} snap={snap} entries={entries} votes={votes} pulseTick={pulseTick} onChange={reload} onOpenVotes={onOpenVotes} />
        <PastVotes events={events} votes={votes} />
      </div>
      <div {...panel("chat")}>
        <ChatPanel club={club} seed={seed} shareMint={shareMint} visible={tab === "chat"} events={events} names={names} onUnread={setUnreadChat} onNames={onNames} onShowVote={showVote} />
      </div>
      <div {...panel("members")}>
        <MembersTab club={club} seed={seed} snap={snap} ledger={ledger} nav={nav} onChange={reload} />
      </div>
      <Sheet title={sheet === undefined ? "" : SHEET_TITLE[sheet]} open={sheet !== undefined} locked={busy} onClose={closeSheet}>
        {sheet === "add" ? <AddMoney club={club} seed={seed} snap={snap} cashOutOpen={open !== undefined} onDone={reload} onBusy={setBusy} onClose={closeSheet} /> : null}
        {sheet === "buy" ? <BuyPanel pastedMint={pastedMint} club={club} seed={seed} snap={snap} cashOutOpen={open !== undefined} onProposed={reload} onBusy={setBusy} onSeeVotes={seeVotes} /> : null}
        {sheet === "cashout" ? <CashOutFlow club={club} seed={seed} snap={snap} ledger={ledger} nav={nav} onDone={reload} onBusy={setBusy} onSeeVotes={seeVotes} /> : null}
      </Sheet>
    </LocalCurrencyProvider>
    </NamesProvider>
  );
}
