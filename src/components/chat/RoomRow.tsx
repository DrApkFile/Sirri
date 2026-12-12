"use client";
// One line of the chat room: a day separator, the unread divider, a club event (linking to its
// vote), a name change, or a message (mine on the right; others on the left with their avatar).
import { avatarColor, avatarInitial, type RoomItem } from "@/lib/club/chatView";
import { shortAddr } from "@/lib/club/names";
import type { RoomActions } from "./RoomList";
import { ChatTokenCard } from "./ChatTokenCard";
import { ChatAttachment } from "./ChatAttachment";

const clock = (sec: number) => new Date(sec * 1000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
const full = (sec: number) => new Date(sec * 1000).toLocaleString();

function Avatar({ address, name }: { address: string; name: string }) {
  return (
    <span className="avatar" style={{ background: avatarColor(address) }} aria-hidden="true">
      {avatarInitial(name, address)}
    </span>
  );
}

export function RoomRow({ item, actions, showTime, onTap }: { item: RoomItem; actions: RoomActions; showTime: boolean; onTap: () => void }) {
  switch (item.kind) {
    case "day":
      return (
        <li className="room-day">
          <span>{item.label}</span>
        </li>
      );
    case "unread":
      return (
        <li className="room-unread">
          <span>New</span>
        </li>
      );
    case "name":
      return (
        <li className="room-system">
          {actions.nameOf(item.sender) === "You" ? "You" : shortAddr(item.sender)} set {actions.nameOf(item.sender) === "You" ? "your" : "their"} name to {item.name} · <time dateTime={new Date(item.atSec * 1000).toISOString()}>{clock(item.atSec)}</time>
        </li>
      );
    case "event": {
      const e = item.event;
      const who = e.actor === undefined ? undefined : actions.nameOf(e.actor);
      const text = who === undefined ? e.text : `${who} ${e.text}`;
      const vote = e.vote;
      return (
        <li className={`room-system room-event ${e.kind}`}>
          {vote === undefined ? (
            text
          ) : (
            <a
              href={`?tab=votes#vote-${vote.toString()}`}
              onClick={(ev) => {
                ev.preventDefault();
                actions.onShowVote(vote);
              }}
            >
              {text}
            </a>
          )}{" "}
          · <time dateTime={new Date(e.atSec * 1000).toISOString()} title={full(e.atSec)}>{clock(e.atSec)}</time>
        </li>
      );
    }
    case "msg": {
      const localId = item.localId;
      const name = item.mine ? "You" : actions.nameOf(item.sender);
      const classes = ["room-msg", item.mine ? "mine" : "theirs", item.first ? "first" : "", item.last ? "last" : "", showTime || item.state !== "sent" ? "show-time" : ""].filter((c) => c !== "").join(" ");
      return (
        <li className={classes}>
          {item.mine ? null : item.first ? <Avatar address={item.sender} name={name} /> : <span className="avatar-space" aria-hidden="true" />}
          <div className="room-col">
            {!item.mine && item.first ? <span className="room-who">{name}</span> : null}
            {item.card === undefined ? (
              <div className={item.text === undefined ? "bubble unreadable" : item.state === "failed" ? "bubble failed" : "bubble"} onClick={onTap}>
                {item.file === undefined ? null : <ChatAttachment file={item.file} load={actions.loadFile} />}
                {item.text ?? "This message can't be opened (it was changed or isn't for this club)."}
              </div>
            ) : (
              <div className={item.state === "failed" ? "bubble bubble-card failed" : "bubble bubble-card"} onClick={onTap}>
                <ChatTokenCard card={item.card} multisig={actions.multisig} />
              </div>
            )}
            <span className="room-time">
              {item.state === "sending" ? "Sending…" : null}
              {item.state === "failed" && localId !== undefined ? (
                <>
                  Not sent.{" "}
                  <button className="link-btn" type="button" onClick={() => actions.onRetry(localId)}>
                    Retry
                  </button>{" "}
                  ·{" "}
                  <button className="link-btn" type="button" onClick={() => actions.onDiscard(localId)}>
                    Delete
                  </button>
                </>
              ) : null}
              {item.state === "sent" ? <time dateTime={new Date(item.atSec * 1000).toISOString()} title={full(item.atSec)}>{clock(item.atSec)}</time> : null}
            </span>
          </div>
        </li>
      );
    }
  }
}
