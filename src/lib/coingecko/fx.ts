// Local currency (Consumer track: "priced in local fiat"): CoinGecko's /exchange_rates gives
// every currency's value per 1 BTC, so 1 USD = rate[local] / rate[usd] of the local currency.
// Pure. The conversion is BigInt (rates parsed at the edge with parseUsdPrice), rounded down.
import { z } from "zod";
import { parseUsdPrice, type UsdPrice } from "@/core/money";

export const FX_PATH = "/exchange_rates";

const Reply = z.object({
  rates: z.record(z.string(), z.object({ name: z.string(), unit: z.string(), value: z.number(), type: z.string() })),
});

export interface Currency {
  readonly code: string; // "ngn"
  readonly name: string; // "Nigerian Naira"
  readonly unit: string; // "₦"
  readonly perBtc: UsdPrice;
}

export interface FxTable {
  readonly usd: Currency;
  readonly fiat: readonly Currency[];
}

/** The fiat currencies (USD included), or undefined if the reply is off-shape or has no USD. */
export function parseFx(json: unknown): FxTable | undefined {
  const p = Reply.safeParse(json);
  if (!p.success) return undefined;
  const fiat: Currency[] = [];
  for (const [code, r] of Object.entries(p.data.rates)) {
    if (r.type !== "fiat" || !/^[a-z]{3}$/.test(code)) continue;
    const perBtc = parseUsdPrice(r.value);
    if (!perBtc.ok) continue;
    fiat.push({ code, name: r.name, unit: r.unit, perBtc: perBtc.value });
  }
  const usd = fiat.find((c) => c.code === "usd");
  if (usd === undefined) return undefined;
  return { usd, fiat: fiat.sort((a, b) => a.name.localeCompare(b.name)) };
}

/** micro-USD in the local currency's micro units: micro × local/usd, rounded down. */
export function toLocalMicro(microUsd: bigint, usd: Currency, local: Currency): bigint {
  const num = microUsd * local.perBtc.mantissa * 10n ** BigInt(usd.perBtc.exponent);
  const den = usd.perBtc.mantissa * 10n ** BigInt(local.perBtc.exponent);
  return num / den;
}

/** "₦1,355,212.40", grouped, two decimals, rounded down. */
export function formatLocal(micro: bigint, c: Currency): string {
  const negative = micro < 0n;
  const cents = (negative ? -micro : micro) / 10_000n;
  const whole = (cents / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}${c.unit}${whole}.${(cents % 100n).toString().padStart(2, "0")}`;
}
