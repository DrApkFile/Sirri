// What the preview image of a /trail link says (the picture chat apps show when the link is
// shared). Pure: built from the server's bar read; anything missing is "—" and nothing is made up.
import { usdPriceText } from "@/core/money";
import { priceText } from "@/lib/research/format";
import { researchScore } from "@/core/researchScore";
import type { BarReport } from "@/lib/dealer/barServer";

export interface ShareCard {
  readonly title: string;
  readonly symbol: string;
  readonly price: string;
  /** "Score 72 · Mixed", or "Score —". */
  readonly score: string;
  readonly bar: string;
  readonly band: "healthy" | "mixed" | "red" | "none";
}

const BAND_WORDS = { healthy: "Healthy", mixed: "Mixed", red: "Red flags" } as const;

export function shareCard(report: BarReport | undefined): ShareCard {
  // CoinGecko unreachable reads as a bar with every check failed; say "—", not "doesn't pass".
  if (report === undefined || (report.identity === undefined && report.price === undefined)) return { title: "Token trail", symbol: "", price: "—", score: "Score —", bar: "Sirri's buy bar: —", band: "none" };
  const s = researchScore(report.gtScore, report.bar);
  return {
    title: report.identity?.name ?? "Token trail",
    symbol: report.identity?.symbol ?? "",
    price: report.price === undefined ? "—" : priceText(Number(usdPriceText(report.price.usd))),
    score: s.score === undefined || s.band === undefined ? "Score —" : "Score " + String(s.score) + " · " + BAND_WORDS[s.band],
    bar: report.bar.pass ? "A club can buy it on Sirri" : "Doesn't pass Sirri's buy bar",
    band: s.band ?? "none",
  };
}
