// GET /api/research/feed?page=<1-10>: the Research tab's cards, trending Solana tokens scored
// from CoinGecko (GT Score + Sirri's buy bar). Public market data only: no wallet, no club.
import { feedPage } from "@/lib/research/feedServer";
import { problem } from "@/lib/routeHelpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  const raw = new URL(req.url).searchParams.get("page") ?? "1";
  if (!/^\d{1,2}$/.test(raw)) return problem(400, "CG_PATH_NOT_ALLOWED", "page must be a number 1-10");
  const page = await feedPage(Number(raw));
  if (!page.ok) return problem(page.code === "CONFIG_MISSING" ? 503 : page.code === "CG_PATH_NOT_ALLOWED" ? 400 : 502, page.code, page.detail);
  return Response.json(page.value, { headers: { "cache-control": "public, max-age=60" } });
}
