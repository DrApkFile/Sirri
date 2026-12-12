"use client";
// Shows dollar amounts in the member's own currency too ("≈ ₦135,522.00"), with CoinGecko's
// exchange rates. The choice is kept in this browser only. Dollars stay the club's unit.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { apiFetch } from "@/lib/club/apiFetch";
import { FX_PATH, formatLocal, parseFx, toLocalMicro, type Currency, type FxTable } from "@/lib/coingecko/fx";
import { CoinGeckoLink } from "@/components/CoinGeckoAttribution";

const KEY = "sirri.currency";

interface Local {
  readonly fx: FxTable | undefined;
  readonly currency: Currency | undefined; // undefined: dollars only
  readonly readAtSec: number | undefined;
  readonly choose: (code: string) => void;
}

const LocalContext = createContext<Local>({ fx: undefined, currency: undefined, readAtSec: undefined, choose: () => undefined });

function savedCode(): string {
  try {
    return window.localStorage.getItem(KEY) ?? "usd";
  } catch {
    return "usd"; // storage blocked: dollars only
  }
}

export function LocalCurrencyProvider({ children }: { children: ReactNode }) {
  const [fx, setFx] = useState<FxTable | undefined>(undefined);
  const [readAtSec, setReadAtSec] = useState<number | undefined>(undefined);
  const [code, setCode] = useState("usd");

  useEffect(() => {
    setCode(savedCode());
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiFetch(`/api/cg${FX_PATH}`, { method: "GET" }, []);
        const table = res.ok ? parseFx((await res.json()) as unknown) : undefined;
        if (!cancelled) {
          setFx(table);
          setReadAtSec(Math.floor(Date.now() / 1000));
        }
      } catch {
        // no rates: dollars only, the picker says so
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const choose = (next: string) => {
    setCode(next);
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      // storage blocked: the choice lasts until the page closes
    }
  };
  const currency = code === "usd" ? undefined : fx?.fiat.find((c) => c.code === code);
  return <LocalContext.Provider value={{ fx, currency, readAtSec, choose }}>{children}</LocalContext.Provider>;
}

/** "≈ ₦135,522.00" for a micro-USD amount, or nothing when dollars are chosen or rates are missing. */
export function LocalAmount({ microUsd }: { microUsd: bigint | null | undefined }) {
  const { fx, currency } = useContext(LocalContext);
  if (fx === undefined || currency === undefined || microUsd === null || microUsd === undefined) return null;
  return <span className="muted"> ≈ {formatLocal(toLocalMicro(microUsd, fx.usd, currency), currency)}</span>;
}

export function CurrencyPicker() {
  const { fx, currency, readAtSec, choose } = useContext(LocalContext);
  return (
    <p className="muted picker">
      <label htmlFor="local-currency">Also show amounts in </label>
      <select id="local-currency" value={currency?.code ?? "usd"} onChange={(e) => choose(e.target.value)} disabled={fx === undefined}>
        <option value="usd">US dollars only</option>
        {(fx?.fiat ?? [])
          .filter((c) => c.code !== "usd")
          .map((c) => (
            <option key={c.code} value={c.code}>
              {c.name} ({c.unit})
            </option>
          ))}
      </select>
      {fx === undefined ? " (exchange rates unavailable right now)" : null}
      {currency !== undefined && readAtSec !== undefined ? (
        <>
          {" "}
          · exchange rate <CoinGeckoLink />, read {new Date(readAtSec * 1000).toLocaleTimeString()}
        </>
      ) : null}
    </p>
  );
}
