// The score out of 100 on a Research card or a shared chat card, with CoinGecko's words for it.
import { bandOf, type ResearchScore, type ScoreBand } from "@/core/researchScore";

const WORDS: Record<ScoreBand, string> = { healthy: "Healthy", mixed: "Mixed", red: "Red flags" };

export function ScoreBadge({ score, compact = false }: { score: Pick<ResearchScore, "score" | "band"> | null | undefined; compact?: boolean }) {
  const s = score?.score;
  const band = score?.band;
  return (
    <span className={`score-badge ${band ?? "none"}${compact ? " compact" : ""}`} title="Half CoinGecko's GT Score, half Sirri's buy bar">
      <span className="score-num">{s === undefined ? "—" : s}</span>
      <span className="score-of">{s === undefined ? "No score" : compact ? "/100" : `/100 · ${WORDS[band ?? "mixed"]}`}</span>
    </span>
  );
}

export const bandFor = (score: number | null): ScoreBand | undefined => (score === null ? undefined : bandOf(score));
