// Browser → CoinGecko, through an allowlist (A07). The key is added here, server-side.
import { allowCgCall } from "@/lib/coingecko/allowlist";
import { cgRequest } from "@/lib/coingecko/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PASS_STATUSES = new Set([200, 400, 404, 429]);

export async function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const { path } = await ctx.params;
  const allowed = allowCgCall(path, new URL(req.url).searchParams);
  if (!allowed.ok) return Response.json({ error: allowed.code, detail: allowed.detail }, { status: 400 });

  const raw = await cgRequest(allowed.value.path, allowed.value.query);
  if (!raw.ok) return Response.json({ error: raw.code, detail: raw.detail }, { status: raw.code === "CONFIG_MISSING" ? 503 : 502 });
  // Unexpected upstream statuses (401/403/5xx) become 502 so a key problem is never shown as data.
  const status = PASS_STATUSES.has(raw.value.status) ? raw.value.status : 502;
  return new Response(status === 502 ? JSON.stringify({ error: "CG_UPSTREAM", detail: `HTTP ${raw.value.status}` }) : raw.value.body, {
    status,
    headers: { "content-type": "application/json", "cache-control": "private, max-age=30" },
  });
}
