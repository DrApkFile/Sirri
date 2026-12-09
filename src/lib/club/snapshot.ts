"use client";
// One read of the club as a member sees it: the vault's private balance and history
// (decrypted in this browser with the club key) and CoinGecko prices.
import type { SprClient } from "@heliuslabs/spr/client";
import { valueClub, type Holding, type Nav, type PricePoint, type Unpriced } from "@/core/nav";
import { apiFetch } from "@/lib/club/apiFetch";
import type { HistoryRow } from "@/lib/club/ledger";
import type { StoredClub } from "@/lib/club/store";
import { idKey, mintKey, parsePriceReply } from "@/lib/coingecko/parse";
import { PAY_ASSET, allMirrors, mirrorByMint } from "@/lib/dealer/inventory";
import { loadMirrors } from "@/lib/dealer/mirrorsClient";
import { NETWORK } from "@/lib/network";
import type { VaultView } from "@/lib/rings/vault";
import { browserConnection } from "@/lib/solana/browser";
import { redemptionReader, type RedemptionReader } from "@/lib/club/redemptions";

export const PRICE_MAX_AGE_SEC = 300; // same default as the server's PRICE_MAX_AGE_SEC
/** The key SOL's price is filed under (mirrors are filed under their devnet mint). */
export const SOL_KEY = "SOL";

export interface ClubSnapshot {
  readonly client: SprClient;
  readonly view: VaultView;
  readonly solMint: string;
  readonly nav: Nav;
  readonly prices: ReadonlyMap<string, PricePoint | Unpriced>;
  readonly history: readonly HistoryRow[];
  readonly newestPriceSec: number | undefined;
  /** Reads what happened to the club's cash-outs on chain (for the shares ledger). */
  readonly redemptions: RedemptionReader;
}

export function base64UrlToBytes(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

export async function loadSnapshot(club: StoredClub, seed: Uint8Array, progress: (step: string) => void, requireSlot?: bigint): Promise<ClubSnapshot> {
  progress("Reading the club's private balance (this can take a minute on the test network)…");
  const rings = await import("@/lib/rings/vault");
  const client = await rings.browserRingsClient(window.location.origin, NETWORK);
  const view = await rings.vaultView(client, club.vault, seed);
  await rings.syncVault(client, view, requireSlot);
  await loadMirrors();
  const holdings: Holding[] = [
    { mint: SOL_KEY, amountBase: rings.balanceOf(view.wallet, rings.SOL_MINT), decimals: PAY_ASSET.decimals },
    ...allMirrors().map((m) => ({ mint: m.devnetMint, amountBase: rings.balanceOf(view.wallet, m.devnetMint as never), decimals: m.decimals })),
  ].filter((h) => h.amountBase > 0n);
  const history: HistoryRow[] = view.wallet.privateTransactions().map((t) => ({ signature: t.id.signature, direction: t.direction, kind: t.kind, asset: t.asset, amount: t.amount, slot: t.id.slot, index: t.id.index }));

  progress("Getting CoinGecko prices…");
  const prices = await fetchPrices([seed]);
  const nav = valueClub(holdings, prices, Math.floor(Date.now() / 1000), PRICE_MAX_AGE_SEC);
  const times = [...prices.values()].flatMap((p) => (p.kind === "priced" ? [p.pricedAtSec] : []));
  const redemptions = redemptionReader(browserConnection(window.location.origin), club.multisig, history);
  return { client, view, solMint: rings.SOL_MINT, nav, prices, history, newestPriceSec: times.length > 0 ? Math.max(...times) : undefined, redemptions };
}

export async function fetchPrices(seeds: Uint8Array[]): Promise<Map<string, PricePoint | Unpriced>> {
  const out = new Map<string, PricePoint | Unpriced>();
  const mainnetMints = allMirrors().map((m) => m.pricedBy.mainnetMint);
  const [tokRes, solRes] = await Promise.all([
    apiFetch(`/api/cg/simple/token_price/solana?contract_addresses=${mainnetMints.join(",")}&vs_currencies=usd&include_last_updated_at=true`, { method: "GET" }, seeds),
    apiFetch(`/api/cg/simple/price?ids=${PAY_ASSET.coingeckoId}&vs_currencies=usd&include_last_updated_at=true`, { method: "GET" }, seeds),
  ]);
  const tok = tokRes.ok ? parsePriceReply(await tokRes.json(), mainnetMints, mintKey, "/simple/token_price/solana") : undefined;
  const sol = solRes.ok ? parsePriceReply(await solRes.json(), [PAY_ASSET.coingeckoId], idKey, "/simple/price") : undefined;
  for (const m of allMirrors()) {
    const p = tok?.ok === true ? tok.value.get(m.pricedBy.mainnetMint) : undefined;
    out.set(m.devnetMint, p ?? { kind: "unpriced", reason: `CoinGecko request failed (HTTP ${tokRes.status})` });
  }
  const s = sol?.ok === true ? sol.value.get(PAY_ASSET.coingeckoId) : undefined;
  out.set(SOL_KEY, s ?? { kind: "unpriced", reason: `CoinGecko request failed (HTTP ${solRes.status})` });
  return out;
}

export function labelFor(mint: string): string {
  if (mint === SOL_KEY) return "SOL";
  const m = mirrorByMint(mint);
  return m === undefined ? `${mint.slice(0, 4)}…` : `${m.realName.charAt(0).toUpperCase()}${m.realName.slice(1)}, test mirror`;
}

export function formatAmount(base: bigint, decimals: number): string {
  const s = base.toString().padStart(decimals + 1, "0");
  const whole = s.slice(0, s.length - decimals);
  const frac = s.slice(s.length - decimals).replace(/0+$/, "").slice(0, 6);
  return frac === "" ? whole : `${whole}.${frac}`;
}

export const shortAddress = (a: string): string => `${a.slice(0, 4)}…${a.slice(-4)}`;
