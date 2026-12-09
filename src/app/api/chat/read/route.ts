// POST /api/chat/read: a member's session reads the club's newest ciphertexts after an id.
import { z } from "zod";
import { jsonBody, nowSec, problem } from "@/lib/routeHelpers";
import { authorize } from "@/lib/chat/session";
import { chatKeyOrProblem, refusal } from "@/lib/chat/routes";
import { cachedMembers } from "@/lib/chat/members";
import { chatStore } from "@/lib/chat/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.strictObject({ token: z.string().max(400), after: z.number().int().min(0) });

export async function POST(req: Request): Promise<Response> {
  const key = chatKeyOrProblem();
  if (!key.ok) return key.res;
  const parsed = await jsonBody(req, Body, "CHAT_INVALID", "{ token, after }");
  if (!parsed.ok) return parsed.res;
  const session = await authorize(parsed.body.token, key.key, { nowSec: nowSec(), members: cachedMembers });
  if (!session.ok) return refusal(session.code, session.detail);
  try {
    return Response.json(await chatStore.read(session.value.multisig, parsed.body.after));
  } catch (e) {
    return problem(503, "STORE_UNAVAILABLE", e instanceof Error ? e.message : "the chat couldn't be read");
  }
}
