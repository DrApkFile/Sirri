"use client";
// The club's chat room (task 14, redesigned): end to end encrypted with a key from the club key,
// so only members read it. Opening it takes one wallet signature (the server checks membership;
// it moves no money). Club events (buys, money in, cash-outs) appear as lines built in this
// browser from the club's own records; nothing about them is sent to the server.
import { useEffect, useMemo, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import type { ClubEvent } from "@/lib/club/clubEvents";
import { buildRoom } from "@/lib/club/chatView";
import { lastSeen, markSeen } from "@/lib/club/chatClient";
import { namesFrom, shortAddr, type Names } from "@/lib/club/names";
import { unreadMessages } from "@/lib/club/badges";
import type { StoredClub } from "@/lib/club/store";
import { badgesChanged } from "@/components/shell/useBadges";
import { useNameOf } from "@/components/club/NamesContext";
import { Composer } from "@/components/chat/Composer";
import { NameEditor } from "@/components/chat/NameEditor";
import { RoomList } from "@/components/chat/RoomList";
import { useChat } from "@/components/chat/useChat";
import { useFillHeight } from "@/components/chat/useFillHeight";

export function ChatPanel({
  club,
  seed,
  visible,
  events,
  names,
  onUnread,
  onNames,
  onShowVote,
}: {
  club: StoredClub;
  seed: Uint8Array;
  visible: boolean;
  events: readonly ClubEvent[];
  names: Names;
  onUnread: (count: number) => void;
  /** Names read from the chat's name messages (the newest per member). */
  onNames: (names: Names) => void;
  onShowVote: (index: bigint) => void;
}) {
  const { publicKey, signMessage } = useWallet();
  const me = publicKey?.toBase58();
  const chat = useChat(club.multisig, seed, me, visible);
  const nameOf = useNameOf(me);
  const roomRef = useRef<HTMLElement>(null);
  const align = useFillHeight(roomRef, visible);
  const [unreadAfter, setUnreadAfter] = useState<number | undefined>(undefined);

  // The divider marks what arrived since this browser last looked, each time the tab opens.
  useEffect(() => {
    if (visible) setUnreadAfter(lastSeen(club.multisig));
  }, [visible, club.multisig]);

  useEffect(() => {
    if (chat.messages.some((m) => m.kind === "name")) onNames(namesFrom(chat.messages));
  }, [chat.messages, onNames]);

  useEffect(() => {
    const newest = chat.messages.at(-1)?.id;
    if (!visible) return onUnread(unreadMessages(chat.messages, lastSeen(club.multisig), me));
    onUnread(0);
    if (newest === undefined) return;
    markSeen(club.multisig, newest);
    badgesChanged();
  }, [chat.messages, visible, club.multisig, me, onUnread]);

  const items = useMemo(
    () => buildRoom({ messages: chat.messages, pending: chat.pending, events, me, unreadAfterId: chat.token === undefined ? undefined : unreadAfter, now: new Date() }),
    [chat.messages, chat.pending, events, me, unreadAfter, chat.token],
  );
  const empty = !chat.messages.some((m) => m.kind === "text") && chat.pending.length === 0;
  const myName = me === undefined ? undefined : names.get(me);

  return (
    <section className="room" ref={roomRef} aria-label="Club chat">
      <header className="room-head">
        <div>
          <h2>Chat</h2>
          <p className="room-lock">Only members can read this. Locked in your browser with the club key; Sirri&apos;s server sees only who wrote and when.</p>
        </div>
      </header>
      {chat.token !== undefined && me !== undefined ? <NameEditor current={myName ?? shortAddr(me)} hasName={myName !== undefined} onSave={chat.setName} /> : null}
      <RoomList items={items} active={visible} empty={empty} actions={{ nameOf, onShowVote, onRetry: chat.retry, onDiscard: chat.discard }} />
      {chat.notice === undefined ? null : <p className="room-notice">{chat.notice}</p>}
      {chat.token === undefined ? (
        <div className="room-open">
          <button className="btn" type="button" disabled={chat.opening} onClick={() => void chat.open(signMessage)}>
            Open the chat
          </button>
          <span className="muted">One signature shows you&apos;re a member. It moves no money.</span>
        </div>
      ) : (
        <Composer onSend={chat.send} onFocus={() => setTimeout(align, 300)} />
      )}
    </section>
  );
}
