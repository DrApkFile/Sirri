// GET /api/status: which settings this server has. Names and yes/no only, never values.
import { readServerEnv } from "@/config/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const has = (name: string): boolean => {
  const v = process.env[name];
  return v !== undefined && v.trim() !== "";
};

export function GET(): Response {
  const env = readServerEnv();
  return Response.json({
    settingsValid: env.ok,
    problem: env.ok ? null : env.detail,
    network: process.env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK ?? null,
    ringsEnabled: process.env.NEXT_PUBLIC_SOLANA_RINGS_ENABLED === "1",
    set: Object.fromEntries(
      ["HELIUS_API_KEY", "GLOAM_SOLANA_RELAYER_SECRET", "COINGECKO_API_KEY", "COINGECKO_PLAN", "DEALER_SECRET", "DEALER_QUOTE_SECRET"].map((n) => [n, has(n)]),
    ),
  });
}
