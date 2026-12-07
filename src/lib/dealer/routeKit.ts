// Shared by the dealer routes: configuration, JSON bodies and refusals as responses.
import "server-only";
import type { z } from "zod";
import { readServerEnv, type ServerEnv } from "@/config/env";
import type { RefusalCode } from "@/core/errors";
import { getDealer, type Dealer } from "./server";

export const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const INDEX = /^\d{1,19}$/;

export function problem(status: number, code: RefusalCode, detail: string): Response {
  return Response.json({ error: code, detail }, { status });
}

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

export async function jsonBody<T>(req: Request, schema: z.ZodType<T>, code: RefusalCode, expected: string): Promise<{ ok: true; body: T } | { ok: false; res: Response }> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return { ok: false, res: problem(400, code, "body must be JSON") };
  }
  const parsed = schema.safeParse(json);
  return parsed.success ? { ok: true, body: parsed.data } : { ok: false, res: problem(400, code, `expected ${expected}`) };
}

export const nowSec = (): number => Math.floor(Date.now() / 1000);
