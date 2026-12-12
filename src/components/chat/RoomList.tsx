"use client";
// The chat room's scrolling list. It opens at the newest message and follows new ones while
// you're at the bottom; scrolled up, a "New messages ↓" pill appears instead of moving you.
import type { FileRef } from "@/lib/club/chatFile";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RoomItem } from "@/lib/club/chatView";
import { RoomRow } from "./RoomRow";

/** Within this many pixels of the bottom counts as "at the bottom". */
const NEAR_BOTTOM = 48;

export interface RoomActions {
  readonly multisig: string;
  readonly loadFile: (ref: FileRef) => Promise<Uint8Array | undefined>;
  readonly nameOf: (address: string) => string;
  readonly onShowVote: (index: bigint) => void;
  readonly onRetry: (localId: string) => void;
  readonly onDiscard: (localId: string) => void;
}

export function RoomList({ items, active, empty, actions }: { items: readonly RoomItem[]; active: boolean; empty: boolean; actions: RoomActions }) {
  const ref = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const lastKey = useRef<string | undefined>(undefined);
  const [pill, setPill] = useState(false);
  const [shown, setShown] = useState<string | undefined>(undefined);

  const toBottom = (smooth: boolean) => {
    const el = ref.current;
    if (el === null) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    atBottom.current = true;
    setPill(false);
  };

  // Opening the tab lands on the newest message.
  useEffect(() => {
    if (active) toBottom(false);
  }, [active]);

  useLayoutEffect(() => {
    const last = items.at(-1);
    const key = last?.key;
    if (key === lastKey.current) return;
    const first = lastKey.current === undefined;
    lastKey.current = key;
    if (!active) return;
    const mineJustNow = last?.kind === "msg" && last.mine && last.state !== "sent";
    if (first || atBottom.current || mineJustNow) toBottom(false);
    else setPill(true);
  }, [items, active]);

  return (
    <div className="room-scroll-wrap">
      <div
        className="room-scroll"
        ref={ref}
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM;
          if (atBottom.current) setPill(false);
        }}
      >
        {empty ? <p className="room-empty">Say hi to your club. Only members can read this.</p> : null}
        <ol className="room-list" aria-live="polite">
          {items.map((item) => (
            <RoomRow key={item.key} item={item} actions={actions} showTime={shown === item.key} onTap={() => setShown((s) => (s === item.key ? undefined : item.key))} />
          ))}
        </ol>
      </div>
      {pill ? (
        <button className="room-pill" type="button" onClick={() => toBottom(true)}>
          New messages ↓
        </button>
      ) : null}
    </div>
  );
}
