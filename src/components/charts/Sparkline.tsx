// A small line chart of a 30-day series, with its change in words. No points: "—".
import { trendOf, type ChartPoint } from "@/lib/coingecko/charts";

const W = 100;
const H = 30;

function pathOf(points: readonly ChartPoint[]): string {
  const xs = points.map((p) => p.atSec);
  const ys = points.map((p) => p.value);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const sx = (x: number) => (x1 === x0 ? 0 : ((x - x0) / (x1 - x0)) * W);
  const sy = (y: number) => (y1 === y0 ? H / 2 : H - ((y - y0) / (y1 - y0)) * H);
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.atSec).toFixed(2)},${sy(p.value).toFixed(2)}`).join(" ");
}

export function Sparkline({ points, label }: { points: readonly ChartPoint[] | undefined; label: string }) {
  const trend = trendOf(points);
  if (points === undefined || trend === undefined) return <span className="muted">—</span>;
  const up = trend.changePct >= 0;
  return (
    <span className="holding-chart">
      <svg className="spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${label}: ${trend.changePct.toFixed(1)}% over 30 days`}>
        <path className="spark-line" d={pathOf(points)} />
      </svg>
      <span className={up ? "change-up" : "change-down"}>
        {up ? "+" : "−"}
        {Math.abs(trend.changePct).toFixed(1)}%
      </span>
    </span>
  );
}
