// POST /api/chat/session: a member opens the club chat with one signed message. Returns a
// 12-hour session token for this club and wallet (task 14).
import { z } from "zod";
import { verifyWalletSignature } from "@/lib/community/verify";
import { ADDRESS, jsonBody, nowSec } from "@/lib/routeHelpers";
import { openSession } from "@/lib/chat/session";
import { chatKeyOrProblem, refusal } from "@/lib/chat/routes";
import { cachedMembers } from "@/lib/chat/members";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.strictObject({
  multisig: z.string().regex(ADDRESS),
  member: z.string().regex(ADDRESS),
  issuedAtSec: z.number().int(),
  signature: z.base64().refine((s) => Buffer.from(s, "base64").length === 64, "64-byte signature"),
});

export async function POST(req: Request): Promise<Response> {
  const key = chatKeyOrProblem();
  if (!key.ok) return key.res;
  const parsed = await jsonBody(req, Body, "CHAT_INVALID", "{ multisig, member, issuedAtSec, signature }");
  if (!parsed.ok) return parsed.res;
  const request = { ...parsed.body, signature: new Uint8Array(Buffer.from(parsed.body.signature, "base64")) };
  const opened = await openSession(request, key.key, { nowSec: nowSec(), verify: verifyWalletSignature, members: cachedMembers });
  if (!opened.ok) return refusal(opened.code, opened.detail);
  return Response.json({ token: opened.value.token, expiresAtSec: opened.value.session.expiresAtSec });
}
