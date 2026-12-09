// A token's trail (pure): the biggest price drop in CoinGecko's hourly candles, and the facts
// around it in plain words. Facts only: amounts, times and shortened addresses; never a label for
// a wallet and never a guess at why. These numbers explain a chart; they never value a club, so
// plain numbers (not BigInt money) are fine here.

export interface Candle {
  /** Start of the hour, unix seconds. */
  readonly atSec: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volumeUsd: number;
}

export interface TrailLimits {
  /** A peak and the low after it must fall within this many hours to count as one drop. */
  readonly windowHours: number;
  /** A fall of at least this much (percent) is a major drop. */
  readonly majorDropPct: number;
  /** How many of the biggest sellers in the steepest hour to name. */
  readonly topSellers: number;
}

export const TRAIL_LIMITS: TrailLimits = { windowHours: 24, majorDropPct: 30, topSellers: 3 };

export const HOUR = 3_600;

export interface Drop {
  /** Start of the candle with the peak (its high). */
  readonly fromSec: number;
  /** End of the candle with the low. */
  readonly toSec: number;
  readonly fromPrice: number;
  readonly toPrice: number;
  /** 0–100. */
  readonly pct: number;
  /** The hour inside the drop whose candle fell the most from open to close. */
  readonly steepest: { readonly atSec: number; readonly open: number; readonly close: number; readonly pct: number };
}

const usable = (c: Candle) => [c.open, c.high, c.low, c.close].every((v) => Number.isFinite(v) && v > 0) && Number.isFinite(c.atSec) && c.atSec > 0;

/**
 * The largest fall from a candle's high to the low of a later candle starting within
 * `windowHours`. The peak and the low are in different candles, so their order is known.
 * Undefined with fewer than two usable candles or no fall at all.
 */
export function biggestDrop(candles: readonly Candle[], limits: Pick<TrailLimits, "windowHours">): Drop | undefined {
  const cs = candles.filter(usable).sort((a, b) => a.atSec - b.atSec);
  let best: { i: number; j: number; pct: number } | undefined;
  for (let i = 0; i < cs.length; i++) {
    const peak = cs[i]!;
    for (let j = i + 1; j < cs.length && cs[j]!.atSec - peak.atSec <= limits.windowHours * HOUR; j++) {
      const pct = ((peak.high - cs[j]!.low) / peak.high) * 100;
      if (pct > 0 && (best === undefined || pct > best.pct)) best = { i, j, pct };
    }
  }
  if (best === undefined) return undefined;
  const peak = cs[best.i]!;
  const low = cs[best.j]!;
  let steep = peak;
  let steepPct = -Infinity;
  for (let k = best.i; k <= best.j; k++) {
    const c = cs[k]!;
    const pct = ((c.open - c.close) / c.open) * 100;
    if (pct > steepPct) {
      steep = c;
      steepPct = pct;
    }
  }
  return {
    fromSec: peak.atSec,
    toSec: low.atSec + HOUR,
    fromPrice: peak.high,
    toPrice: low.low,
    pct: best.pct,
    steepest: { atSec: steep.atSec, open: steep.open, close: steep.close, pct: steepPct },
  };
}

export const isMajor = (drop: Drop | undefined, limits: Pick<TrailLimits, "majorDropPct">): drop is Drop => drop !== undefined && drop.pct >= limits.majorDropPct;

export interface Trade {
  readonly atSec: number;
  readonly kind: "buy" | "sell";
  readonly from: string;
  readonly volumeUsd: number;
}

export interface SellerShare {
  readonly sells: number;
  readonly sellers: number;
  readonly sellUsd: number;
  readonly top: readonly { readonly address: string; readonly usd: number }[];
  /** Share of the hour's sales (USD) the named top sellers made, 0–100. */
  readonly topPct: number;
}

/** Who sold in a set of trades, by the wallet that sent each sell; undefined without sells. */
export function sellerShare(trades: readonly Trade[], topN: number): SellerShare | undefined {
  const by = new Map<string, number>();
  let sellUsd = 0;
  let sells = 0;
  for (const t of trades) {
    if (t.kind !== "sell" || !(t.volumeUsd >= 0)) continue;
    sells += 1;
    sellUsd += t.volumeUsd;
    by.set(t.from, (by.get(t.from) ?? 0) + t.volumeUsd);
  }
  if (sells === 0 || !(sellUsd > 0)) return undefined;
  const top = [...by.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, topN)
    .map(([address, usd]) => ({ address, usd }));
  return { sells, sellers: by.size, sellUsd, top, topPct: (top.reduce((s, t) => s + t.usd, 0) / sellUsd) * 100 };
}

export interface LiquidityEvent {
  readonly atSec: number;
  readonly kind: "add" | "remove";
  readonly from: string;
  readonly volumeUsd: number;
  readonly tx: string;
}

/** Removals from the main pool between an hour before the drop and its end, biggest first. */
export function removalsAround(events: readonly LiquidityEvent[], drop: Drop): LiquidityEvent[] {
  return events
    .filter((e) => e.kind === "remove" && e.atSec >= drop.fromSec - HOUR && e.atSec <= drop.toSec && e.volumeUsd > 0)
    .sort((a, b) => b.volumeUsd - a.volumeUsd || a.atSec - b.atSec);
}

export interface HolderPoint {
  readonly atSec: number;
  readonly count: number;
}

export interface HolderChange {
  readonly fromSec: number;
  readonly from: number;
  readonly toSec: number;
  readonly to: number;
  /** True when the chart reaches a full day after the drop; false = up to its latest point. */
  readonly fullDay: boolean;
}

/** Holders at the start of the drop (last point at or before it) and a day after its end (or the latest point). */
export function holdersAcross(points: readonly HolderPoint[], drop: Drop, nowSec: number): HolderChange | undefined {
  const ps = [...points].filter((p) => Number.isFinite(p.count) && p.count >= 0).sort((a, b) => a.atSec - b.atSec);
  const before = [...ps].reverse().find((p) => p.atSec <= drop.fromSec);
  const dayAfter = drop.toSec + 24 * HOUR;
  const fullDay = dayAfter <= nowSec;
  const after = [...ps].reverse().find((p) => p.atSec <= dayAfter && p.atSec >= drop.toSec);
  if (before === undefined || after === undefined) return undefined;
  return { fromSec: before.atSec, from: before.count, toSec: after.atSec, to: after.count, fullDay: fullDay && after.atSec >= dayAfter - 2 * HOUR };
}

// ---- words ----

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "8 Dec 14:00 UTC". */
export function when(sec: number): string {
  const d = new Date(sec * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} UTC`;
}

/** A price with 4 significant digits, plain decimals: "$0.0001586", "$129.1". */
export function price(usd: number): string {
  if (!(usd > 0)) return "—";
  if (usd >= 1000) return `$${Math.round(usd).toLocaleString("en-US")}`;
  return `$${Number(usd.toPrecision(4)).toLocaleString("en-US", { maximumSignificantDigits: 4, maximumFractionDigits: 20 })}`;
}

/** Whole dollars with separators, cents under $100: "$38,593", "$0.81". */
export function dollars(usd: number): string {
  if (!Number.isFinite(usd)) return "—";
  return usd >= 100 ? `$${Math.round(usd).toLocaleString("en-US")}` : `$${usd.toFixed(2)}`;
}

const pct0 = (p: number) => `${Math.round(p)}%`;
const short = (a: string) => (a.length <= 10 ? a : `${a.slice(0, 4)}…${a.slice(-4)}`);

export interface TimelineInput {
  readonly drop: Drop;
  /** Trades CoinGecko returned for the steepest hour; `complete` false = more pages exist than were read. */
  readonly steepTrades: { readonly trades: readonly Trade[]; readonly complete: boolean } | undefined;
  /** Liquidity events for the main pool; `unsupported` = CoinGecko doesn't track them for its exchange. */
  readonly liquidity: { readonly kind: "events"; readonly events: readonly LiquidityEvent[]; readonly poolName: string } | { readonly kind: "unsupported" } | undefined;
  readonly holders: readonly HolderPoint[] | undefined;
  readonly nowSec: number;
}

export interface TimelineLine {
  readonly atSec: number;
  readonly text: string;
  /** Addresses named in the line, shortened in `text`, in order (for links). */
  readonly addresses: readonly string[];
}

/** The drop as dated lines, oldest first. Missing data gives a line saying so, never a number. */
export function timeline(input: TimelineInput, limits: TrailLimits): TimelineLine[] {
  const { drop } = input;
  const lines: TimelineLine[] = [];
  lines.push({
    atSec: drop.fromSec,
    text: `Price fell ${pct0(drop.pct)} between ${when(drop.fromSec)} and ${when(drop.toSec)}, from ${price(drop.fromPrice)} to ${price(drop.toPrice)}.`,
    addresses: [],
  });
  const s = drop.steepest;
  if (s.pct > 0) lines.push({ atSec: s.atSec, text: `The steepest hour was ${when(s.atSec)}: ${price(s.open)} to ${price(s.close)} (−${pct0(s.pct)}).`, addresses: [] });

  const liq = input.liquidity;
  if (liq === undefined) lines.push({ atSec: drop.fromSec, text: "Liquidity events in the main pool: — (CoinGecko's data didn't load).", addresses: [] });
  else if (liq.kind === "unsupported") lines.push({ atSec: drop.fromSec, text: "Liquidity events: — (CoinGecko tracks them only for PumpSwap and Meteora DAMM v2 pools, from May 2026).", addresses: [] });
  else {
    const removals = removalsAround(liq.events, drop);
    if (removals.length === 0) lines.push({ atSec: drop.fromSec, text: `No liquidity was removed from the main pool (${liq.poolName}) from an hour before the drop to its end.`, addresses: [] });
    else {
      const total = removals.reduce((a, e) => a + e.volumeUsd, 0);
      const big = removals[0]!;
      lines.push({
        atSec: big.atSec,
        text: `${dollars(big.volumeUsd)} of liquidity was removed from the main pool (${liq.poolName}) at ${when(big.atSec)} (a removal event, sent by ${short(big.from)})${removals.length > 1 ? `; ${removals.length} removals in all, ${dollars(total)}` : ""}.`,
        addresses: [big.from],
      });
    }
  }

  const st = input.steepTrades;
  const share = st === undefined ? undefined : sellerShare(st.trades, limits.topSellers);
  if (st === undefined) lines.push({ atSec: s.atSec, text: "Sellers in the steepest hour: — (CoinGecko's trades didn't load).", addresses: [] });
  else if (share === undefined) lines.push({ atSec: s.atSec, text: `No sales in CoinGecko's trades for the steepest hour.`, addresses: [] });
  else {
    const n = share.top.length;
    lines.push({
      atSec: s.atSec,
      text: `In that hour, the top ${n} seller${n === 1 ? "" : "s"} (${share.top.map((t) => short(t.address)).join(", ")}) made ${pct0(share.topPct)} of sales: ${dollars(share.top.reduce((a, t) => a + t.usd, 0))} of ${dollars(share.sellUsd)}, across ${share.sells.toLocaleString("en-US")} sales by ${share.sellers.toLocaleString("en-US")} wallets${st.complete ? "" : ` (the first ${st.trades.length.toLocaleString("en-US")} trades CoinGecko returned; there were more)`}.`,
      addresses: share.top.map((t) => t.address),
    });
  }

  const h = input.holders === undefined ? undefined : holdersAcross(input.holders, drop, input.nowSec);
  if (h === undefined) lines.push({ atSec: drop.toSec, text: "Holders around the drop: — (CoinGecko's holder chart doesn't cover it).", addresses: [] });
  else {
    const verb = h.to < h.from ? "fell" : h.to > h.from ? "rose" : "stayed";
    const span = h.fullDay ? "over the next day" : `by ${when(h.toSec)}`;
    lines.push({
      atSec: h.toSec,
      text: verb === "stayed" ? `Holders stayed at ${h.from.toLocaleString("en-US")} ${span}.` : `Holders ${verb} from ${h.from.toLocaleString("en-US")} to ${h.to.toLocaleString("en-US")} ${span}.`,
      addresses: [],
    });
  }
  return lines.sort((a, b) => a.atSec - b.atSec);
}
