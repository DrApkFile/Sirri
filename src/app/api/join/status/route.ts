// POST /api/join/status: the joining browser reads (or withdraws) its own request with its private
// ticket (D20). Only the ticket's hash is stored, so the row alone can't be used to read it.
import { createHash } from "node:crypto";
import { z } from "zod";
import { joinRefusal, noStore } from "@/lib/join/routes";
import { joinStore } from "@/lib/join/store";
import { TICKET } from "@/lib/join/wire";
import { ADDRESS, jsonBody, problem } from "@/lib/routeHelpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.strictObject({
  action: z.enum(["read", "withdraw"]),
  multisig: z.string().regex(ADDRESS),
  wallet: z.string().regex(ADDRESS),
  ticket: z.string().regex(TICKET),
});

export async function POST(req: Request): Promise<Response> {
  const parsed = await jsonBody(req, Body, "JOIN_INVALID", "{ action, multisig, wallet, ticket }");
  if (!parsed.ok) return parsed.res;
  const b = parsed.body;
  try {
    const r = await joinStore.get(b.multisig, b.wallet);
    const hash = createHash("sha256").update(b.ticket).digest("hex");
    if (r === undefined || r.ticketHash !== hash) return joinRefusal("JOIN_NOT_FOUND", "no request from this browser is waiting");
    if (b.action === "withdraw") {
      await joinStore.remove(b.multisig, b.wallet);
      return Response.json({ ok: true }, { headers: noStore });
    }
    return Response.json({ askedAtSec: r.askedAtSec, handover: r.handover }, { headers: noStore });
  } catch (e) {
    return problem(503, "STORE_UNAVAILABLE", e instanceof Error ? e.message : "the request couldn't be read");
  }
}
