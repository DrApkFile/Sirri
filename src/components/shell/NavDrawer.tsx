"use client";
// The hamburger menu used by the landing page and the app on every screen size: a panel that
// slides in slowly from the right (55% of the screen wide, 60% on phones) over a dimmed page.
// It is portalled to <body> because the app header's backdrop-filter would otherwise become the
// containing block of a fixed panel. Escape, the backdrop, the close button or following a link
// closes it; focus moves into the panel on open and back to the button on close.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";

export function NavDrawer({ title = "Menu", badge, children }: { title?: string; badge?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const path = usePathname();

  useEffect(() => setMounted(true), []);
  useEffect(() => setOpen(false), [path]);

  useEffect(() => {
    if (!open) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.querySelector<HTMLElement>("a, button, input")?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = before;
      window.removeEventListener("keydown", onKey);
      button.current?.focus({ preventScroll: true });
    };
  }, [open]);

  // A click on any link inside the panel closes it (same-page anchors don't change the path).
  function onPanelClick(e: React.MouseEvent) {
    if ((e.target as HTMLElement).closest("a")) setOpen(false);
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        className="icon-btn menu-btn"
        aria-label={badge === undefined ? "Open menu" : `Open menu (${badge} new)`}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(true)}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
          <path d="M4 7h16M4 12h16M10 17h10" />
        </svg>
        {badge === undefined ? null : <span className="menu-dot" aria-hidden="true" />}
      </button>
      {mounted
        ? createPortal(
            <div className={open ? "drawer-root open" : "drawer-root"} inert={!open}>
              <div className="drawer-backdrop" onClick={() => setOpen(false)} aria-hidden="true" />
              <div ref={panel} id={id} className="drawer" role="dialog" aria-modal="true" aria-label={title} onClick={onPanelClick}>
                <div className="drawer-head">
                  <span className="drawer-title">{title}</span>
                  <button type="button" className="sheet-close" aria-label="Close menu" onClick={() => setOpen(false)}>
                    ×
                  </button>
                </div>
                <div className="drawer-body">{children}</div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
