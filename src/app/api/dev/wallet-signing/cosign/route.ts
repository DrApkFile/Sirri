// Dev only (404 in production builds): the "payer-first" row's second step. The browser
// posts what the wallet signed (not sent). The server checks the message bytes equal the
// ones it built and the wallet's signature verifies, then the dealer signs the server's
// own message and the result is simulated with signature checks on. Nothing is sent here.
import { z } from "zod";
import { cosignAfterWallet } from "@/lib/solana/walletSigningCheck";
import { dealerKeys, devOnly, getPayerFirst, simulateSigned } from "@/lib/solana/walletSigningServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.strictObject({ id: z.uuid(), signed: z.base64().max(4096) });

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
  if (!body.success) return Response.json({ error: "expected { id, signed: base64 }" }, { status: 400 });
  const entry = getPayerFirst(body.data.id);
  if (entry === undefined) return Response.json({ error: "unknown or expired test: build it again" }, { status: 404 });
  if (entry.sent !== undefined) return Response.json({ error: "already sent", signature: entry.sent }, { status: 409 });
  const dealer = await dealerKeys(dev.env);
  if (!dealer.ok) return dealer.res;

  const out = await cosignAfterWallet(entry.built, Uint8Array.from(Buffer.from(body.data.signed, "base64")), entry.wallet, dealer.keys);
  if (!out.ok) return Response.json({ error: out.reason }, { status: 422 });
  const simulation = await simulateSigned(dev.env, out.tx);
  entry.cosigned = out.tx;
  entry.simulationOk = simulation.ok;
  return Response.json({ messageMatches: true, walletSignatureValid: true, dealerSigned: true, simulation });
}
