// Server-side configuration, parsed once. An empty `KEY=` line counts as missing.
// Server only: never import this from a "use client" file.
import { z } from "zod";
import { accept, refuse, type Result } from "@/core/errors";

const blankIsMissing = (v: unknown): unknown => (typeof v === "string" && v.trim() === "" ? undefined : v);
const optionalText = z.preprocess(blankIsMissing, z.string().optional());
const intFromText = (min: number, max: number) => z.preprocess(blankIsMissing, z.coerce.number().int().min(min).max(max));

const ServerEnv = z.object({
  HELIUS_API_KEY: optionalText,
  NEXT_PUBLIC_SOLANA_RINGS_NETWORK: z.preprocess(blankIsMissing, z.enum(["devnet", "mainnet"])),
  COINGECKO_PLAN: z.preprocess(blankIsMissing, z.enum(["pro", "demo"])),
  COINGECKO_API_KEY: optionalText,
  DEALER_SECRET: optionalText,
  DEALER_QUOTE_SECRET: z.preprocess(blankIsMissing, z.string().regex(/^[0-9a-f]{64,}$/i).optional()),
  DEALER_SPREAD_BPS: intFromText(0, 2_000),
  QUOTE_TTL_SEC: intFromText(10, 600),
  PRICE_MAX_AGE_SEC: intFromText(30, 3_600),
  /** D10: the largest quote, as a share of the money in the token's pools (basis points). Default 1%. */
  DEALER_MAX_POOL_SHARE_BPS: z.preprocess(blankIsMissing, z.coerce.number().int().min(1).max(10_000).default(100)),
});

export type ServerEnv = z.infer<typeof ServerEnv>;

let cached: ServerEnv | undefined;

/**
 * Parsed settings, or CONFIG_MISSING naming every bad variable (names only, never values).
 * Routes turn a refusal into a 503 so a missing setting never shows up as a bare 500.
 */
export function readServerEnv(source: Record<string, string | undefined> = process.env): Result<ServerEnv> {
  if (source === process.env && cached !== undefined) return accept(cached);
  const parsed = ServerEnv.safeParse(source);
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((i) => i.path.join(".")))].join(", ");
    return refuse("CONFIG_MISSING", `missing or invalid in .env.local: ${names} (see .env.example), then restart the server`);
  }
  if (source === process.env) cached = parsed.data;
  return accept(parsed.data);
}
