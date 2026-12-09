// POST /api/exposure: what CoinGecko shows anyone about the wallet that signed the request
// (Solana balances and profit and loss). Only that wallet: the signature is checked before any
// lookup. Nothing is stored or logged; the reply is parsed down to what the page shows.
import { z } from "zod";
import type { RefusalCode } from "@/core/errors";
import { cgRequest } from "@/lib/coingecko/client";
import { BALANCES_QUERY, balancesPath, parseWalletBalances, parseWalletPnl, PNL_QUERY, pnlPath } from "@/lib/coingecko/wallet";
import { verifyWalletSignature } from "@/lib/community/verify";
import { checkExposureRequest } from "@/lib/exposure/request";
import { ADDRESS, jsonBody, nowSec, problem } from "@/lib/routeHelpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUS: Partial<Record<RefusalCode, number>> = { EXPOSURE_UNSIGNED: 403, EXPOSURE_STALE: 403 };

const Body = z.strictObject({
  wallet: z.string().regex(ADDRESS),
  issuedAtSec: z.number().int(),
  signature: z.base64().refine((s) => Buffer.from(s, "base64").length === 64, "64-byte signature"),
});

async function read(path: string, query: Readonly<Record<string, string>>): Promise<{ ok: true; json: unknown } | { ok: false; config: boolean }> {
  const raw = await cgRequest(path, new URLSearchParams(query));
  if (!raw.ok) return { ok: false, config: raw.code === "CONFIG_MISSING" };
  if (raw.value.status !== 200) return { ok: false, config: false };
  try {
    return { ok: true, json: JSON.parse(raw.value.body) as unknown };
  } catch {
    return { ok: false, config: false }; // not JSON: that part shows as "—"
  }
}

export async function POST(req: Request): Promise<Response> {
  const parsed = await jsonBody(req, Body, "EXPOSURE_INVALID", "{ wallet, issuedAtSec, signature }");
  if (!parsed.ok) return parsed.res;
  const request = { ...parsed.body, signature: new Uint8Array(Buffer.from(parsed.body.signature, "base64")) };
  const checked = await checkExposureRequest(request, { nowSec: nowSec(), verify: verifyWalletSignature });
  if (!checked.ok) return problem(STATUS[checked.code] ?? 400, checked.code, checked.detail);

  const [balances, pnl] = await Promise.all([read(balancesPath(checked.value), BALANCES_QUERY), read(pnlPath(checked.value), PNL_QUERY)]);
  if ((!balances.ok && balances.config) || (!pnl.ok && pnl.config)) return problem(503, "CONFIG_MISSING", "COINGECKO_API_KEY is not set");
  return Response.json(
    {
      readAtSec: nowSec(),
      balances: balances.ok ? (parseWalletBalances(balances.json) ?? null) : null,
      pnl: pnl.ok ? (parseWalletPnl(pnl.json) ?? null) : null,
    },
    { headers: { "cache-control": "no-store" } },
  );
}
