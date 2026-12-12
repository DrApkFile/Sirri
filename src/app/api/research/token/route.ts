// GET /api/research/token?mint=<address>&window=<5m|1h|6h|24h>: one token's Research card, for a card shared in a club's
// chat that a member opens on the Research tab. Public market data only: no wallet, no club.
import { DEFAULT_WINDOW, isTrendingWindow } from "@/lib/coingecko/trending";
import { tokenCard } from "@/lib/research/feedServer";
import { problem } from "@/lib/routeHelpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  const q = new URL(req.url).searchParams;
  const mint = q.get("mint") ?? "";
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) return problem(400, "CG_PATH_NOT_ALLOWED", "mint must be a Solana mint address");
  const span = q.get("window") ?? DEFAULT_WINDOW;
  if (!isTrendingWindow(span)) return problem(400, "CG_PATH_NOT_ALLOWED", "window must be 5m, 1h, 6h or 24h");
  const card = await tokenCard(mint, span);
  if (!card.ok) return problem(card.code === "CONFIG_MISSING" ? 503 : card.code === "CG_PATH_NOT_ALLOWED" ? 400 : 502, card.code, card.detail);
  return Response.json({ card: card.value.card, trending: card.value.trending, readAtSec: Math.floor(Date.now() / 1000) }, { headers: { "cache-control": "public, max-age=60" } });
}
