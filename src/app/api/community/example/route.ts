// GET /api/community/example?multisig=<address>: was this club created by Sirri's operator?
// Read from the multisig's creation transaction on chain (the browser's RPC proxy can't list a
// signature history). Answers { example: true | false | null }; null when it can't be read.
import { readCreator, serverConnection } from "@/lib/community/chain";
import { isExampleCreator } from "@/lib/demo/operator";
import { ADDRESS, problem } from "@/lib/routeHelpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  const multisig = new URL(req.url).searchParams.get("multisig");
  if (multisig === null || !ADDRESS.test(multisig)) return problem(400, "LISTING_INVALID", "multisig must be a Solana address");
  const connection = serverConnection();
  if (connection === undefined) return problem(503, "CONFIG_MISSING", "HELIUS_API_KEY is not set");
  const example = isExampleCreator(await readCreator(connection, multisig)) ?? null;
  // A creator never changes, so a known answer may be cached; an unread one is asked again.
  return Response.json({ example }, { headers: { "cache-control": example === null ? "no-store" : "public, max-age=300" } });
}
