// POST /api/join/list: a member's chat session reads its own club's waiting join requests (D20).
// Members' browsers re-check every signature themselves before acting on one.
import { z } from "zod";
import { authorize } from "@/lib/chat/session";
import { chatKeyOrProblem, refusal } from "@/lib/chat/routes";
import { cachedMembers } from "@/lib/chat/members";
import { noStore } from "@/lib/join/routes";
import { joinStore } from "@/lib/join/store";
import { jsonBody, nowSec, problem } from "@/lib/routeHelpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.strictObject({ token: z.string().max(400) });

export async function POST(req: Request): Promise<Response> {
  const key = chatKeyOrProblem();
  if (!key.ok) return key.res;
  const parsed = await jsonBody(req, Body, "JOIN_INVALID", "{ token }");
  if (!parsed.ok) return parsed.res;
  const session = await authorize(parsed.body.token, key.key, { nowSec: nowSec(), members: cachedMembers });
  if (!session.ok) return refusal(session.code, session.detail);
  try {
    const requests = await joinStore.list(session.value.multisig, nowSec());
    return Response.json(
      {
        requests: requests.map((r) => ({
          wallet: r.wallet,
          boxKey: r.boxKey,
          ticketHash: r.ticketHash,
          issuedAtSec: r.issuedAtSec,
          signature: r.signature,
          askedAtSec: r.askedAtSec,
          keySent: r.handover !== null,
        })),
      },
      { headers: noStore },
    );
  } catch (e) {
    return problem(503, "STORE_UNAVAILABLE", e instanceof Error ? e.message : "the requests couldn't be read");
  }
}
