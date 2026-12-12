// The Research card's score (out of 100). Half is CoinGecko's GeckoTerminal score (GT Score,
// 0-100), half is Sirri's own buy bar (src/core/buyBar.ts): each of its six checks counts 1 for
// a pass, 0.5 for a warning and 0 for a failure. The words follow CoinGecko's own reading of the
// GT Score: 75 or more is what its "good score" filter keeps, 50 or less it calls a red flag.
// Pure. No GT Score means no score ("—"): it is never guessed.
import type { BuyBar } from "./buyBar";

export const SCORE_GOOD = 75;
export const SCORE_RED = 50;

export type ScoreBand = "healthy" | "mixed" | "red";

export interface ResearchScore {
  /** 0-100, or undefined when CoinGecko gives no GT Score. */
  readonly score: number | undefined;
  readonly band: ScoreBand | undefined;
  /** CoinGecko's GT Score as given, 0-100. */
  readonly gtScore: number | undefined;
  /** Sirri's bar as 0-100. */
  readonly barScore: number;
  readonly barPassed: number;
  readonly barWarned: number;
  readonly barTotal: number;
}

export function bandOf(score: number): ScoreBand {
  if (score >= SCORE_GOOD) return "healthy";
  if (score <= SCORE_RED) return "red";
  return "mixed";
}

export function researchScore(gtScore: number | null | undefined, bar: BuyBar): ResearchScore {
  const passed = bar.checks.filter((c) => c.result === "pass").length;
  const warned = bar.checks.filter((c) => c.result === "warn").length;
  const total = bar.checks.length;
  const barScore = total === 0 ? 0 : ((passed + warned / 2) / total) * 100;
  const gt = typeof gtScore === "number" && Number.isFinite(gtScore) && gtScore >= 0 && gtScore <= 100 ? gtScore : undefined;
  const score = gt === undefined ? undefined : Math.round(gt / 2 + barScore / 2);
  return { score, band: score === undefined ? undefined : bandOf(score), gtScore: gt, barScore: Math.round(barScore), barPassed: passed, barWarned: warned, barTotal: total };
}
