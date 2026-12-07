// Dev only (404 in production builds): the "payer-first" row's last step, on a button press.
// Sends the server's co-signed transaction (never bytes from the browser), once, and only
// if its signed simulation succeeded. Polls until it lands, fails, or its blockhash expires
// ("unknown": check Solscan, never resend blindly).
import { z } from "zod";
import { getBase64EncodedWireTransaction } from "@solana/kit";
import { devOnly, devRpc, getPayerFirst } from "@/lib/solana/walletSigningServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const Body = z.strictObject({ id: z.uuid() });
const Statuses = z.object({ value: z.array(z.object({ err: z.unknown(), confirmationStatus: z.string().nullable().optional() }).nullable()) });

export async function POST(req: Request): Promise<Response> {
  const dev = devOnly();
  if (!dev.ok) return dev.res;
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return Response.json({ error: "body must be JSON" }, { status: 400 });
  }
  const body = Body.safeParse(json);
  if (!body.success) return Response.json({ error: "expected { id }" }, { status: 400 });
  const entry = getPayerFirst(body.data.id);
  if (entry === undefined) return Response.json({ error: "unknown or expired test: build it again" }, { status: 404 });
  if (entry.sent !== undefined) return Response.json({ error: "already sent", signature: entry.sent }, { status: 409 });
  if (entry.cosigned === undefined || entry.simulationOk !== true) return Response.json({ error: "co-sign it first, with a successful simulation" }, { status: 409 });

  const env = dev.env;
  let signature: string;
  try {
    signature = z.string().parse(await devRpc(env, "sendTransaction", [getBase64EncodedWireTransaction(entry.cosigned), { encoding: "base64", preflightCommitment: "confirmed" }]));
  } catch (e) {
    return Response.json({ outcome: "refused", error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
  entry.sent = signature;
  for (;;) {
    const st = Statuses.parse(await devRpc(env, "getSignatureStatuses", [[signature]])).value[0];
    if (st !== null && st !== undefined) {
      if (st.err !== null) return Response.json({ outcome: "failed", signature, error: JSON.stringify(st.err) });
      if (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized") return Response.json({ outcome: "landed", signature });
    }
    const height = BigInt(z.number().parse(await devRpc(env, "getBlockHeight", [{ commitment: "confirmed" }])));
    if (height > entry.lastValidBlockHeight) return Response.json({ outcome: "unknown", signature });
    await new Promise((r) => setTimeout(r, 1_500));
  }
}
