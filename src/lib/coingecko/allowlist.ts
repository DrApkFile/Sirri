// The only CoinGecko calls the browser may make through /api/cg/*. Pure: no network.
// Each entry fixes the path shape and the exact query keys allowed (A07). Wallet endpoints
// (/onchain/wallets/…) are deliberately absent: only /api/exposure calls them, for a wallet
// that signed, so no one can look up an address they typed in.
import { accept, refuse, type Result } from "@/core/errors";

const ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const ADDR_LIST = /^[1-9A-HJ-NP-Za-km-z]{32,44}(,[1-9A-HJ-NP-Za-km-z]{32,44}){0,29}$/;
const SLUG = /^[a-z0-9-]{1,80}$/;
const NETWORK = /^[a-z0-9_-]{1,40}$/;

type Segment = string | RegExp;

interface Rule {
  readonly name: string;
  readonly segments: readonly Segment[];
  readonly query: Readonly<Record<string, RegExp>>;
}

const BOOL = /^(true|false)$/;
const CSV_SLUGS = /^[a-z0-9-]{1,80}(,[a-z0-9-]{1,80}){0,49}$/;
/** A page cursor CoinGecko returned (opaque base64 text), passed back unchanged. */
const CURSOR = /^[A-Za-z0-9+/=_-]{1,2000}$/;
const UNIX_SEC = /^\d{9,10}$/;

export const CG_RULES: readonly Rule[] = [
  { name: "simple_price", segments: ["simple", "price"], query: { ids: CSV_SLUGS, vs_currencies: /^usd$/, include_last_updated_at: BOOL, include_24hr_change: BOOL } },
  { name: "token_price_solana", segments: ["simple", "token_price", "solana"], query: { contract_addresses: ADDR_LIST, vs_currencies: /^usd$/, include_last_updated_at: BOOL, include_24hr_change: BOOL } },
  { name: "onchain_tokens_multi", segments: ["onchain", "networks", "solana", "tokens", "multi", ADDR_LIST], query: { include: /^top_pools$/ } },
  { name: "onchain_token_info", segments: ["onchain", "networks", "solana", "tokens", ADDR, "info"], query: {} },
  { name: "onchain_top_holders", segments: ["onchain", "networks", NETWORK, "tokens", ADDR, "top_holders"], query: {} },
  { name: "categories", segments: ["coins", "categories"], query: { order: /^(market_cap_desc|market_cap_change_24h_desc)$/ } },
  { name: "market_chart", segments: ["coins", SLUG, "market_chart"], query: { vs_currency: /^usd$/, days: /^(1|7|30|90|365)$/, interval: /^daily$/ } },
  { name: "rwa_issuer", segments: ["rwas", "issuers", "xstocks-ecosystem"], query: {} },
  { name: "rwa", segments: ["rwas", SLUG], query: {} },
  { name: "exchange_rates", segments: ["exchange_rates"], query: {} },
  { name: "token_ohlcv_day", segments: ["onchain", "networks", "solana", "tokens", ADDR, "ohlcv", "day"], query: { limit: /^31$/, currency: /^usd$/ } },
  { name: "holders_chart", segments: ["onchain", "networks", "solana", "tokens", ADDR, "holders_chart"], query: { days: /^30$/ } },
  // The token trail (/trail/<mint>): 30 days of hourly candles, one hour's trades, the main pool's removals, top sellers.
  { name: "token_ohlcv_hour", segments: ["onchain", "networks", "solana", "tokens", ADDR, "ohlcv", "hour"], query: { limit: /^720$/, currency: /^usd$/ } },
  { name: "token_trades_range", segments: ["onchain", "networks", "solana", "tokens", ADDR, "trades", "range"], query: { from: UNIX_SEC, to: UNIX_SEC, per_page: /^300$/, cursor: CURSOR } },
  { name: "pool_liquidity_events", segments: ["onchain", "networks", "solana", "pools", ADDR, "liquidity_events"], query: { kind: /^remove$/, per_page: /^50$/, cursor: CURSOR } },
  { name: "token_top_traders", segments: ["onchain", "networks", "solana", "tokens", ADDR, "top_traders"], query: { traders: /^10$/, sort: /^total_sell_usd_desc$/ } },
  {
    name: "pools_megafilter",
    segments: ["onchain", "pools", "megafilter"],
    query: {
      networks: /^solana$/,
      holder_count_min: /^1000$/,
      top_10_holders_percentage_max: /^50$/,
      reserve_in_usd_min: /^100000$/,
      checks: /^on_coingecko$/,
      sort: /^h24_volume_usd_desc$/,
      include: /^base_token$/,
      page: /^1$/,
    },
  },
  {
    name: "coins_markets",
    segments: ["coins", "markets"],
    query: { vs_currency: /^usd$/, category: SLUG, order: /^market_cap_desc$/, per_page: /^(5|10|20)$/, page: /^1$/, price_change_percentage: /^24h$/ },
  },
];

export interface AllowedCall {
  readonly rule: string;
  readonly path: string; // "/simple/price"
  readonly query: URLSearchParams;
}

export function allowCgCall(segments: readonly string[], search: URLSearchParams): Result<AllowedCall> {
  const rule = CG_RULES.find((r) => matches(r.segments, segments));
  if (rule === undefined) return refuse("CG_PATH_NOT_ALLOWED", `/${segments.join("/")} is not an allowed CoinGecko call`);
  const query = new URLSearchParams();
  for (const [key, value] of search) {
    const pattern = rule.query[key];
    if (pattern === undefined) return refuse("CG_PATH_NOT_ALLOWED", `query key "${key}" not allowed for ${rule.name}`);
    if (!pattern.test(value)) return refuse("CG_PATH_NOT_ALLOWED", `query value for "${key}" not allowed for ${rule.name}`);
    if (query.has(key)) return refuse("CG_PATH_NOT_ALLOWED", `query key "${key}" repeated`);
    query.set(key, value);
  }
  return accept({ rule: rule.name, path: `/${segments.join("/")}`, query });
}

function matches(rule: readonly Segment[], segments: readonly string[]): boolean {
  if (rule.length !== segments.length) return false;
  return rule.every((want, i) => {
    const got = segments[i];
    if (got === undefined) return false;
    return typeof want === "string" ? want === got : want.test(got);
  });
}
