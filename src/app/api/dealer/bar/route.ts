// GET /api/dealer/bar?mint=<mainnet mint>: Sirri's bar for buying a pasted token, checked on the
// server from CoinGecko (the same check runs again before a test mirror is made), and whether
// the dealer already stocks its test mirror.
import { isSolanaAddress } from "@/lib/trail/mint";
import { barForToken, serverMirrors } from "@/lib/dealer/mirrorServer";
import { mirrorByMainnetMint } from "@/lib/dealer/inventory";
import { problem } from "@/lib/dealer/routeKit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  const mint = new URL(req.url).searchParams.get("mint") ?? "";
  if (!isSolanaAddress(mint)) return problem(400, "MIRROR_BAR_FAILED", "mint must be a Solana address");
  const report = await barForToken(mint);
  if (!report.ok) return problem(502, report.code, report.detail);
  let stocked: string | null = null;
  try {
    await serverMirrors();
    stocked = mirrorByMainnetMint(mint)?.devnetMint ?? null;
  } catch {
    stocked = null; // store unreachable: the buy itself will say so
  }
  return Response.json({ bar: report.value.bar, symbol: report.value.identity?.symbol ?? null, stocked });
}
