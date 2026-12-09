"use client";
// Short confirmations and errors ("Invite link copied", "Approved", "Not sent: …"). One at a
// time: a new toast replaces the one showing. Read out by screen readers (aria-live) and hidden
// after a few seconds; errors stay a little longer. Details stay on the card that caused them.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { shortReason } from "./toastText";

export type ToastKind = "ok" | "error";
interface ToastItem {
  readonly id: number;
  readonly kind: ToastKind;
  readonly text: string;
}
type Show = (text: string, kind?: ToastKind) => void;

const SHOW_MS: Record<ToastKind, number> = { ok: 3_500, error: 6_000 };
const ToastContext = createContext<Show>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastItem | undefined>(undefined);
  const next = useRef(1);
  const show = useCallback<Show>((text, kind = "ok") => setToast({ id: next.current++, kind, text: shortReason(text) }), []);

  useEffect(() => {
    if (toast === undefined) return;
    const timer = setTimeout(() => setToast((t) => (t?.id === toast.id ? undefined : t)), SHOW_MS[toast.kind]);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toast-region" role="status" aria-live="polite" aria-atomic="true">
        {toast === undefined ? null : (
          <div key={toast.id} className={toast.kind === "error" ? "toast toast-error" : "toast"}>
            <span>{toast.text}</span>
            <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => setToast(undefined)}>
              ×
            </button>
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = (): Show => useContext(ToastContext);
