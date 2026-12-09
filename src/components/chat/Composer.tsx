"use client";
// The chat composer: Enter sends, Shift+Enter is a new line, it grows up to about five lines,
// and Send is off while the message is empty or too long.
import { useLayoutEffect, useRef, useState } from "react";
import { checkChatText, CHAT_MAX_CHARS } from "@/lib/club/chat";
import { setTyping } from "./useFillHeight";

const MAX_LINES = 5;
/** The character count shows from here on. */
const COUNT_FROM = CHAT_MAX_CHARS - 100;

export function Composer({ onSend, onFocus }: { onSend: (text: string) => void; onFocus: () => void }) {
  const [draft, setDraft] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const chars = [...draft.trim()].length;
  const ok = checkChatText(draft).ok;

  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const style = getComputedStyle(el);
    const line = Number.parseFloat(style.lineHeight);
    const pad = Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
    el.style.height = "auto";
    const max = Number.isFinite(line) ? line * MAX_LINES + pad : 132;
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
    el.style.overflowY = el.scrollHeight > max ? "auto" : "hidden";
  }, [draft]);

  function send() {
    const checked = checkChatText(draft);
    if (!checked.ok) return;
    onSend(checked.text);
    setDraft("");
    ref.current?.focus();
  }

  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <label htmlFor="chat-draft" className="sr-only">
        Message
      </label>
      <textarea
        id="chat-draft"
        ref={ref}
        rows={1}
        value={draft}
        maxLength={CHAT_MAX_CHARS * 2}
        placeholder="Message your club"
        enterKeyHint="send"
        onChange={(e) => setDraft(e.target.value)}
        onFocus={() => {
          setTyping(true);
          onFocus();
        }}
        onBlur={() => setTyping(false)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          send();
        }}
      />
      <button className="composer-send" type="submit" disabled={!ok} aria-label="Send">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path d="M4 12l16-8-6 16-2.5-6.5L4 12z" fill="currentColor" />
        </svg>
      </button>
      {chars >= COUNT_FROM ? (
        <span className={chars > CHAT_MAX_CHARS ? "composer-count error" : "composer-count"}>
          {chars}/{CHAT_MAX_CHARS.toLocaleString("en-US")}
        </span>
      ) : null}
    </form>
  );
}
