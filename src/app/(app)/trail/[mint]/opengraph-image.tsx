// The preview image chat apps show when a /trail link is shared: the token's name, price, Research
// score and whether a club can buy it, read on the server from CoinGecko (the same 10-minute bar
// cache as the Buy sheet). Nothing about any club or wallet is on it.
import { ImageResponse } from "next/og";
import { barForToken } from "@/lib/dealer/barServer";
import { isSolanaAddress } from "@/lib/trail/mint";
import { shareCard } from "@/lib/trail/shareCard";

export const runtime = "nodejs";
export const alt = "Token trail on Sirri";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const BAND_COLOUR = { healthy: "#1f8a5b", mixed: "#b7791f", red: "#c53030", none: "#666666" } as const;

export default async function Image({ params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  let report;
  if (isSolanaAddress(mint)) {
    try {
      const r = await barForToken(mint);
      report = r.ok ? r.value : undefined;
    } catch {
      report = undefined;
    }
  }
  const card = shareCard(report);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#F5F5F5", padding: "64px 72px", fontSize: 32, color: "#000" }}>
        <div style={{ display: "flex", fontSize: 30, color: "#5B4BDB", fontWeight: 700 }}>Sirri · token trail</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 76, fontWeight: 700, lineHeight: 1.1 }}>{card.title.slice(0, 40)}</div>
          <div style={{ display: "flex", fontSize: 40, color: "#555", marginTop: 12 }}>
            {card.symbol === "" ? "" : card.symbol.slice(0, 16) + " · "}
            {card.price}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", padding: "14px 28px", borderRadius: 9999, background: "#fff", color: BAND_COLOUR[card.band], fontWeight: 700, fontSize: 36 }}>{card.score}</div>
          <div style={{ display: "flex", fontSize: 30, color: "#333" }}>{card.bar}</div>
        </div>
        <div style={{ display: "flex", fontSize: 22, color: "#777" }}>Powered by CoinGecko API. Score: half CoinGecko&apos;s GT Score, half Sirri&apos;s buy bar.</div>
      </div>
    ),
    { ...size },
  );
}
