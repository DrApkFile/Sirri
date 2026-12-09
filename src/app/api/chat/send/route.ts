// POST /api/chat/send: a member's session stores one ciphertext. The server adds who and when;
// it never sees the text or the key (D11).
import { z } from "zod";
import { CHAT_CT, CHAT_IV } from "@/lib/club/chat";
import { jsonBody, nowSec, problem } from "@/lib/routeHelpers";
import { authorize } from "@/lib/chat/session";
import { chatKeyOrProblem, refusal } from "@/lib/chat/routes";
import { cachedMembers } from "@/lib/chat/members";
import { chatStore } from "@/lib/chat/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.strictObject({ token: z.string().max(400), iv: z.string().regex(CHAT_IV), ct: z.string().regex(CHAT_CT) });

export async function POST(req: Request): Promise<Response> {
  const key = chatKeyOrProblem();
  if (!key.ok) return key.res;
  const parsed = await jsonBody(req, Body, "CHAT_INVALID", "{ token, iv, ct } (a sealed message of at most 1,000 characters)");
  if (!parsed.ok) return parsed.res;
  const session = await authorize(parsed.body.token, key.key, { nowSec: nowSec(), members: cachedMembers });
  if (!session.ok) return refusal(session.code, session.detail);
  try {
    const message = await chatStore.append(session.value.multisig, session.value.member, nowSec(), { iv: parsed.body.iv, ct: parsed.body.ct });
    return Response.json({ message });
  } catch (e) {
    return problem(503, "STORE_UNAVAILABLE", e instanceof Error ? e.message : "the message couldn't be saved");
  }
}
