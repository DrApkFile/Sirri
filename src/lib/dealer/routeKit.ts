// Shared by the dealer routes: configuration (and, re-exported, the generic route helpers).
import "server-only";
import { readServerEnv, type ServerEnv } from "@/config/env";
import { getDealer, type Dealer } from "./server";

export { ADDRESS, INDEX, jsonBody, nowSec, problem } from "@/lib/routeHelpers";
import { problem } from "@/lib/routeHelpers";

export type Configured = { ok: true; env: ServerEnv & { DEALER_QUOTE_SECRET: string }; dealer: Promise<Dealer> } | { ok: false; res: Response };

export function configuredDealer(): Configured {
  const read = readServerEnv();
  if (!read.ok) return { ok: false, res: problem(503, read.code, read.detail) };
  const env = read.value;
  const quoteSecret = env.DEALER_QUOTE_SECRET;
  if (quoteSecret === undefined || env.HELIUS_API_KEY === undefined || env.DEALER_SECRET === undefined) {
    return { ok: false, res: problem(503, "NOT_BUILT", "dealer is not configured on this server") };
  }
  const dealer = getDealer({ secret: env.DEALER_SECRET, heliusApiKey: env.HELIUS_API_KEY, network: env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK });
  if (!dealer.ok) return { ok: false, res: problem(503, dealer.code, dealer.detail) };
  return { ok: true, env: { ...env, DEALER_QUOTE_SECRET: quoteSecret }, dealer: dealer.value };
}

