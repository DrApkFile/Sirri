// The 7-day move from daily closes: the newest close against the close 7 days before it. Pure.
import type { ChartPoint } from "@/lib/coingecko/charts";

export function weekMove(points: readonly ChartPoint[] | undefined): number | undefined {
  if (points === undefined || points.length < 2) return undefined;
  const last = points[points.length - 1]!;
  const target = last.atSec - 7 * 86_400;
  const before = [...points].reverse().find((p) => p.atSec <= target);
  if (before === undefined || before.value <= 0) return undefined;
  return ((last.value - before.value) / before.value) * 100;
}
