// GET/POST /api/ledger/<id>: the club's encrypted shares ledger (D8). The server only ever
// holds ciphertext; the id is derived from the club key and names no club.
import { z } from "zod";
import type { RefusalCode } from "@/core/errors";
import { LEDGER_ID, SEALED } from "@/lib/club/ledger";
import { ledgerStore } from "@/lib/ledger/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Append = z.strictObject({ seq: z.number().int().min(0), sealed: SEALED });

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  if (!LEDGER_ID.test(id)) return problem(400, "LEDGER_BROKEN", "not a ledger id");
  return Response.json({ entries: await ledgerStore.read(id), durable: await ledgerStore.durable() });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  if (!LEDGER_ID.test(id)) return problem(400, "LEDGER_BROKEN", "not a ledger id");
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return problem(400, "LEDGER_BROKEN", "body must be JSON");
  }
  const body = Append.safeParse(json);
  if (!body.success) return problem(400, "LEDGER_BROKEN", "expected { seq, sealed: { iv, ct } }");
  const appended = await ledgerStore.append(id, body.data.seq, body.data.sealed);
  if (!appended.ok) return problem(appended.code === "LEDGER_CONFLICT" ? 409 : appended.code === "STORE_UNAVAILABLE" ? 503 : 507, appended.code, appended.detail);
  return Response.json({ seq: appended.value }, { status: 201 });
}

function problem(status: number, code: RefusalCode, detail: string): Response {
  return Response.json({ error: code, detail }, { status });
}
