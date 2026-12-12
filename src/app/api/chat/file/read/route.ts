// POST /api/chat/file/read: a member's session reads one sealed attachment of its own club (D19).
import { z } from "zod";
import { FILE_ID } from "@/lib/club/chatFile";
import { jsonBody, nowSec, problem } from "@/lib/routeHelpers";
import { authorize } from "@/lib/chat/session";
import { chatKeyOrProblem, refusal } from "@/lib/chat/routes";
import { cachedMembers } from "@/lib/chat/members";
import { chatFileStore } from "@/lib/chat/fileStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.strictObject({ token: z.string().max(400), id: z.string().regex(FILE_ID) });

export async function POST(req: Request): Promise<Response> {
  const key = chatKeyOrProblem();
  if (!key.ok) return key.res;
  const parsed = await jsonBody(req, Body, "CHAT_INVALID", "{ token, id }");
  if (!parsed.ok) return parsed.res;
  const session = await authorize(parsed.body.token, key.key, { nowSec: nowSec(), members: cachedMembers });
  if (!session.ok) return refusal(session.code, session.detail);
  try {
    const file = await chatFileStore.get(session.value.multisig, parsed.body.id);
    if (file === null) return problem(404, "CHAT_INVALID", "no such file in this club (it may have been removed to make room)");
    return Response.json({ sender: file.sender, atSec: file.atSec, iv: file.sealed.iv, ct: file.sealed.ct }, { headers: { "cache-control": "private, max-age=3600" } });
  } catch (e) {
    return problem(503, "STORE_UNAVAILABLE", e instanceof Error ? e.message : "the file couldn't be read");
  }
}
