"use client";
// Ask the server what CoinGecko shows anyone about the connected wallet. The wallet signs the
// plain request message first; nothing else (no other address) can be sent.
import { apiFetch } from "@/lib/club/apiFetch";
import type { WalletBalances, WalletPnl } from "@/lib/coingecko/wallet";
import { exposureMessage } from "./request";

export interface Exposure {
  readonly readAtSec: number;
  readonly balances: WalletBalances | null;
  readonly pnl: WalletPnl | null;
}

export type ExposureReply = { ok: true; exposure: Exposure } | { ok: false; code: unknown; status: number };

export async function requestExposure(wallet: string, signMessage: (message: Uint8Array) => Promise<Uint8Array>): Promise<ExposureReply> {
  const issuedAtSec = Math.floor(Date.now() / 1000);
  const signature = await signMessage(new TextEncoder().encode(exposureMessage(wallet, issuedAtSec)));
  const res = await apiFetch("/api/exposure", { method: "POST", json: { wallet, issuedAtSec, signature: btoa(String.fromCharCode(...signature)) } }, []);
  if (res.ok) return { ok: true, exposure: (await res.json()) as Exposure };
  const body = (await res.json().catch(() => ({}))) as { error?: unknown };
  return { ok: false, code: body.error, status: res.status };
}
