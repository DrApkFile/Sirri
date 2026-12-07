"use client";
// The club, as a member sees it: the private balance (decrypted in this browser with the
// club key), valued with CoinGecko prices. Shares (units) need the unit ledger: build step 6.
import { useEffect, useState } from "react";
import { findClub, type StoredClub } from "@/lib/club/store";
import { apiFetch } from "@/lib/club/apiFetch";
import { parsePriceReply, idKey, mintKey } from "@/lib/coingecko/parse";
import { valueClub, type Holding, type Nav, type PricePoint, type Unpriced } from "@/core/nav";
import { formatUsd } from "@/core/money";
import { TEST_MIRRORS, PAY_ASSET } from "@/lib/dealer/inventory";
import { NETWORK } from "@/lib/network";
import { PrivacyPanel } from "@/components/PrivacyPanel";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";
import { VaultSetup } from "@/components/VaultSetup";

const PRICE_MAX_AGE_SEC = 300; // same default as the server's PRICE_MAX_AGE_SEC
const SOL_KEY = "SOL";

type Load =
  | { kind: "loading"; step: string }
  | { kind: "not_member" }
  | { kind: "ready"; club: StoredClub; seed: Uint8Array; nav: Nav; newestPriceSec: number | undefined }
  | { kind: "error"; club: StoredClub | undefined; message: string };

export function ClubDashboard({ multisig }: { multisig: string }) {
  const [load, setLoad] = useState<Load>({ kind: "loading", step: "Opening club…" });

  useEffect(() => {
    const club = findClub(multisig);
    if (club === undefined) return setLoad({ kind: "not_member" });
    let cancelled = false;
    void (async () => {
      try {
        const seed = base64UrlToBytes(club.seedB64u);
        setLoad({ kind: "loading", step: "Reading the club's private balance (this can take a minute on devnet)…" });
        const rings = await import("@/lib/rings/vault");
        const client = await rings.browserRingsClient(window.location.origin, NETWORK);
        const view = await rings.vaultView(client, club.vault, seed);
        await rings.syncVault(client, view);
        const holdings: Holding[] = [
          { mint: SOL_KEY, amountBase: rings.balanceOf(view.wallet, rings.SOL_MINT), decimals: PAY_ASSET.decimals },
          ...TEST_MIRRORS.map((m) => ({ mint: m.devnetMint, amountBase: rings.balanceOf(view.wallet, m.devnetMint as never), decimals: m.decimals })),
        ].filter((h) => h.amountBase > 0n);

        setLoad({ kind: "loading", step: "Getting CoinGecko prices…" });
        const prices = await fetchPrices([seed]);
        const nav = valueClub(holdings, prices, Math.floor(Date.now() / 1000), PRICE_MAX_AGE_SEC);
        const times = [...prices.values()].flatMap((p) => (p.kind === "priced" ? [p.pricedAtSec] : []));
        if (!cancelled) setLoad({ kind: "ready", club, seed, nav, newestPriceSec: times.length > 0 ? Math.max(...times) : undefined });
      } catch (e) {
        if (!cancelled) setLoad({ kind: "error", club, message: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [multisig]);

  if (load.kind === "not_member") {
    return <p className="notice">This browser isn&apos;t in this club. Open the club&apos;s invite link to see inside.</p>;
  }
  if (load.kind === "loading") return <p className="muted">{load.step}</p>;
  if (load.kind === "error") {
    return (
      <>
        <h1>{load.club?.name ?? "Club"}</h1>
        <p className="error">We couldn&apos;t read the club: {load.message}</p>
        {load.club === undefined ? null : <PrivacyPanel vault={load.club.vault} multisig={load.club.multisig} />}
      </>
    );
  }

  const { club, nav } = load;
  return (
    <>
      <h1>{club.name}</h1>
      <VaultSetup club={club} seed={load.seed} />
      <section className="card">
        <h2>Club value</h2>
        <p style={{ fontSize: 32, margin: 0 }}>
          {nav.kind === "complete" ? formatUsd(nav.navMicroUsd) : `${formatUsd(nav.partialMicroUsd)} + unpriced`}
        </p>
        {nav.kind === "incomplete" ? <p className="notice">Some holdings have no fresh price, so contributions are paused until they do.</p> : null}
        <table>
          <thead>
            <tr>
              <th>Holding</th>
              <th className="num">Amount</th>
              <th className="num">Value</th>
            </tr>
          </thead>
          <tbody>
            {nav.lines.length === 0 ? (
              <tr>
                <td colSpan={3} className="muted">
                  Nothing yet. Members add money privately from Gloam (build step 5).
                </td>
              </tr>
            ) : (
              nav.lines.map((line) => (
                <tr key={line.holding.mint}>
                  <td>{labelFor(line.holding.mint)}</td>
                  <td className="num">{formatAmount(line.holding.amountBase, line.holding.decimals)}</td>
                  <td className="num">{line.value.kind === "valued" ? formatUsd(line.value.microUsd) : "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        <CoinGeckoAttribution {...(load.newestPriceSec === undefined ? {} : { pricedAtSec: load.newestPriceSec })} />
      </section>
      <section className="card">
        <h2>Shares</h2>
        <p className="muted">Member shares aren&apos;t built yet (build step 6).</p>
      </section>
      <section className="card">
        <h2>Invite</h2>
        <p className="mono">{club.inviteUrl}</p>
        <button className="btn secondary" type="button" onClick={() => void navigator.clipboard.writeText(club.inviteUrl)}>
          Copy invite link
        </button>
      </section>
      <PrivacyPanel vault={club.vault} multisig={club.multisig} />
    </>
  );
}

async function fetchPrices(seeds: Uint8Array[]): Promise<Map<string, PricePoint | Unpriced>> {
  const out = new Map<string, PricePoint | Unpriced>();
  const mainnetMints = TEST_MIRRORS.map((m) => m.pricedBy.mainnetMint);
  const [tokRes, solRes] = await Promise.all([
    apiFetch(`/api/cg/simple/token_price/solana?contract_addresses=${mainnetMints.join(",")}&vs_currencies=usd&include_last_updated_at=true`, { method: "GET" }, seeds),
    apiFetch(`/api/cg/simple/price?ids=${PAY_ASSET.coingeckoId}&vs_currencies=usd&include_last_updated_at=true`, { method: "GET" }, seeds),
  ]);
  const tok = tokRes.ok ? parsePriceReply(await tokRes.json(), mainnetMints, mintKey, "/simple/token_price/solana") : undefined;
  const sol = solRes.ok ? parsePriceReply(await solRes.json(), [PAY_ASSET.coingeckoId], idKey, "/simple/price") : undefined;
  for (const m of TEST_MIRRORS) {
    const p = tok?.ok === true ? tok.value.get(m.pricedBy.mainnetMint) : undefined;
    out.set(m.devnetMint, p ?? { kind: "unpriced", reason: `CoinGecko request failed (HTTP ${tokRes.status})` });
  }
  const s = sol?.ok === true ? sol.value.get(PAY_ASSET.coingeckoId) : undefined;
  out.set(SOL_KEY, s ?? { kind: "unpriced", reason: `CoinGecko request failed (HTTP ${solRes.status})` });
  return out;
}

function labelFor(mint: string): string {
  if (mint === SOL_KEY) return "SOL";
  const m = TEST_MIRRORS.find((x) => x.devnetMint === mint);
  return m === undefined ? `${mint.slice(0, 4)}…` : `${m.symbol} (test mirror)`;
}

function formatAmount(base: bigint, decimals: number): string {
  const s = base.toString().padStart(decimals + 1, "0");
  const whole = s.slice(0, s.length - decimals);
  const frac = s.slice(s.length - decimals).replace(/0+$/, "").slice(0, 6);
  return frac === "" ? whole : `${whole}.${frac}`;
}

function base64UrlToBytes(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}
