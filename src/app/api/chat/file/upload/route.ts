// POST /api/chat/file/upload: a member's session stores one sealed attachment (D19). The server
// adds who and when and returns the new file's id; it never sees the file or the key.
import { z } from "zod";
import { FILE_CT, FILE_IV } from "@/lib/club/chatFile";
import { jsonBody, nowSec, problem } from "@/lib/routeHelpers";
import { authorize } from "@/lib/chat/session";
import { chatKeyOrProblem, refusal } from "@/lib/chat/routes";
import { cachedMembers } from "@/lib/chat/members";
import { chatFileStore } from "@/lib/chat/fileStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.strictObject({ token: z.string().max(400), iv: z.string().regex(FILE_IV), ct: z.string().regex(FILE_CT) });

export async function POST(req: Request): Promise<Response> {
  const key = chatKeyOrProblem();
  if (!key.ok) return key.res;
  const parsed = await jsonBody(req, Body, "CHAT_INVALID", "{ token, iv, ct } (a sealed picture or PDF of at most 2 MB)");
  if (!parsed.ok) return parsed.res;
  const session = await authorize(parsed.body.token, key.key, { nowSec: nowSec(), members: cachedMembers });
  if (!session.ok) return refusal(session.code, session.detail);
  try {
    const id = await chatFileStore.put(session.value.multisig, session.value.member, nowSec(), { iv: parsed.body.iv, ct: parsed.body.ct });
    return Response.json({ id });
  } catch (e) {
    return problem(503, "STORE_UNAVAILABLE", e instanceof Error ? e.message : "the file couldn't be saved");
  }
}
