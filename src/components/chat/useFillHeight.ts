"use client";
// Sizes the chat room to fill the screen between the club's sticky tabs and the bottom (the
// phone's tab bar, or the keyboard when it is open), and scrolls the page so the room sits
// right under the tabs. Re-measures on resize, on the keyboard opening or closing, and when the
// page above it changes size.
import { useCallback, useEffect, type RefObject } from "react";

const MIN_HEIGHT = 280;
const GAP = 8;
const TYPING = "chat-typing";

/** Where the sticky tabs end once stuck, and how tall the room can be below them. */
function measure(): { height: number; top: number } {
  const tabs = document.querySelector<HTMLElement>(".seg-wrap");
  const stuckAt = tabs === null ? Number.NaN : Number.parseFloat(getComputedStyle(tabs).top);
  const top = tabs === null ? 0 : (Number.isFinite(stuckAt) ? stuckAt : 0) + tabs.offsetHeight;
  const viewHeight = window.visualViewport?.height ?? window.innerHeight;
  const bar = document.querySelector<HTMLElement>(".tabs-bottom");
  const barShown = bar !== null && getComputedStyle(bar).display !== "none" && !document.body.classList.contains(TYPING);
  const bottom = barShown ? Math.min(viewHeight, bar.getBoundingClientRect().top) : viewHeight;
  return { height: Math.max(MIN_HEIGHT, Math.floor(bottom - top - GAP)), top };
}

/** Returns `align`: scrolls the page so the room's top meets the tabs' bottom. */
export function useFillHeight(ref: RefObject<HTMLElement | null>, active: boolean): () => void {
  const align = useCallback(() => {
    const room = ref.current;
    if (room === null) return;
    const { top } = measure();
    window.scrollTo({ top: Math.max(0, room.getBoundingClientRect().top + window.scrollY - top) });
    // Once more after layout settles (fonts, the tabs sticking): nudge by whatever is left.
    requestAnimationFrame(() => {
      const tabs = document.querySelector<HTMLElement>(".seg-wrap");
      const diff = room.getBoundingClientRect().top - (tabs === null ? 0 : tabs.getBoundingClientRect().bottom);
      if (Math.abs(diff) > 1) window.scrollBy({ top: diff });
    });
  }, [ref]);

  useEffect(() => {
    const room = ref.current;
    if (!active || room === null) return;
    const size = () => {
      room.style.height = `${measure().height}px`;
    };
    size();
    align();
    const vv = window.visualViewport;
    window.addEventListener("resize", size);
    vv?.addEventListener("resize", size);
    const observer = new ResizeObserver(size);
    observer.observe(document.body);
    return () => {
      window.removeEventListener("resize", size);
      vv?.removeEventListener("resize", size);
      observer.disconnect();
      document.body.classList.remove(TYPING);
    };
  }, [ref, active, align]);

  return align;
}

/** While the composer has focus on a phone, the bottom tab bar steps aside for the keyboard. */
export function setTyping(on: boolean): void {
  document.body.classList.toggle(TYPING, on);
  window.dispatchEvent(new Event("resize"));
}
