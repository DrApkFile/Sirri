// POST /api/sync (D21): open a 30-day sync session with one fresh wallet signature, then read,
// replace or delete that wallet's sealed blob with the session token. The server stores
// ciphertext it has no key for; a replace names the version it read, so devices don't clobber.
import { z } from "zod";
import type { RefusalCode } from "@/core/errors";
import { readServerEnv } from "@/config/env";
import { verifyWalletSignature } from "@/lib/community/verify";
import { ADDRESS, jsonBody, nowSec, problem } from "@/lib/routeHelpers";
import { checkSyncOpen, issueSyncToken, readSyncToken, syncKey } from "@/lib/sync/session";
import { syncStore } from "@/lib/sync/store";
import { SealedVault } from "@/lib/sync/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUS: Partial<Record<RefusalCode, number>> = { SYNC_UNSIGNED: 403, SYNC_STALE: 400, SYNC_SESSION_INVALID: 401, SYNC_SESSION_EXPIRED: 401, SYNC_CONFLICT: 409 };
const noStore = { "cache-control": "no-store" };
const fail = (code: RefusalCode, detail: string) => problem(STATUS[code] ?? 400, code, detail);

const Token = z.string().max(300);
const Body = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("open"),
    wallet: z.string().regex(ADDRESS),
    issuedAtSec: z.number().int(),
    signature: z.base64().refine((s) => Buffer.from(s, "base64").length === 64, "64-byte signature"),
  }),
  z.strictObject({ action: z.literal("get"), token: Token }),
  z.strictObject({ action: z.literal("put"), token: Token, sealed: SealedVault, ifVersion: z.number().int().min(0) }),
  z.strictObject({ action: z.literal("delete"), token: Token }),
]);

export async function POST(req: Request): Promise<Response> {
  const env = readServerEnv();
  if (!env.ok) return problem(503, env.code, env.detail);
  if (env.value.DEALER_QUOTE_SECRET === undefined) return problem(503, "NOT_BUILT", "sync needs DEALER_QUOTE_SECRET on this server");
  const key = syncKey(env.value.DEALER_QUOTE_SECRET);
  const parsed = await jsonBody(req, Body, "SYNC_INVALID", "{ action, ... }");
  if (!parsed.ok) return parsed.res;
  const b = parsed.body;
  const now = nowSec();
  if (b.action === "open") {
    const checked = await checkSyncOpen({ wallet: b.wallet, issuedAtSec: b.issuedAtSec, signature: new Uint8Array(Buffer.from(b.signature, "base64")) }, { nowSec: now, verify: verifyWalletSignature });
    if (!checked.ok) return fail(checked.code, checked.detail);
    return Response.json(issueSyncToken(key, b.wallet, now), { headers: noStore });
  }
  const session = readSyncToken(key, b.token, now);
  if (!session.ok) return fail(session.code, session.detail);
  const wallet = session.value.wallet;
  try {
    if (b.action === "get") return Response.json(await syncStore.get(wallet), { headers: noStore });
    if (b.action === "delete") {
      await syncStore.remove(wallet, now);
      return Response.json({ ok: true }, { headers: noStore });
    }
    const saved = await syncStore.put(wallet, b.sealed, b.ifVersion, now);
    if (!saved.ok) return Response.json({ error: "SYNC_CONFLICT", detail: "another device saved first; read and merge again", version: saved.version }, { status: 409, headers: noStore });
    return Response.json({ version: saved.version }, { headers: noStore });
  } catch (e) {
    return problem(503, "STORE_UNAVAILABLE", e instanceof Error ? e.message : "sync storage couldn't be reached");
  }
}
