// GET  /api/dealer/mirrors: the on-demand test mirrors made so far (D13), for the browser's inventory.
// POST /api/dealer/mirrors { mainnetMint }: the test mirror of a pasted token, made now on its
// first buy. Refused unless the token passes Sirri's bar, the rate limit allows a new one and the
// dealer has enough devnet SOL (src/lib/dealer/mirrorServer.ts).
import { z } from "zod";
import { readServerEnv } from "@/config/env";
import { ensureMirror, serverMirrors } from "@/lib/dealer/mirrorServer";
import { jsonBody, problem } from "@/lib/dealer/routeKit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const STATUS: Record<string, number> = {
  MIRROR_BAR_FAILED: 409,
  MIRROR_RATE_LIMITED: 429,
  MIRROR_BUSY: 409,
  MIRROR_DEALER_LOW: 503,
  MIRROR_MAINNET_ONLY: 409,
  MIRROR_NOT_MADE: 502,
};

export async function GET(): Promise<Response> {
  try {
    return Response.json({ mirrors: await serverMirrors() });
  } catch (e) {
    return problem(503, "STORE_UNAVAILABLE", e instanceof Error ? e.message : String(e));
  }
}

const Body = z.strictObject({ mainnetMint: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/) });

export async function POST(req: Request): Promise<Response> {
  const read = readServerEnv();
  if (!read.ok) return problem(503, read.code, read.detail);
  const env = read.value;
  if (env.DEALER_SECRET === undefined || env.HELIUS_API_KEY === undefined) return problem(503, "NOT_BUILT", "dealer is not configured on this server");
  const body = await jsonBody(req, Body, "MIRROR_BAR_FAILED", "{ mainnetMint }");
  if (!body.ok) return body.res;
  try {
    const made = await ensureMirror(body.body.mainnetMint, { secret: env.DEALER_SECRET, heliusApiKey: env.HELIUS_API_KEY, network: env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK });
    if (!made.ok) return problem(STATUS[made.code] ?? 409, made.code, made.detail);
    return Response.json(made.value);
  } catch (e) {
    return problem(503, "STORE_UNAVAILABLE", e instanceof Error ? e.message : String(e));
  }
}
