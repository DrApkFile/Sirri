// Does CoinGecko know this token? One allowlisted call (its onchain token info) through /api/cg.
import { apiFetch } from "@/lib/club/apiFetch";
import { infoPath } from "@/lib/coingecko/market";

export type Known = { readonly kind: "known"; readonly name: string | undefined; readonly symbol: string | undefined } | { readonly kind: "unknown" } | { readonly kind: "unreachable" };

export async function coingeckoKnows(mint: string, fetchImpl: typeof fetch = fetch): Promise<Known> {
  let res: Response;
  try {
    res = await apiFetch(`/api/cg${infoPath(mint)}`, { method: "GET" }, [], fetchImpl);
  } catch {
    return { kind: "unreachable" };
  }
  if (res.status === 404) return { kind: "unknown" };
  if (res.status !== 200) return { kind: "unreachable" };
  const json: unknown = await res.json().catch(() => null);
  const a = (json as { data?: { attributes?: { address?: unknown; name?: unknown; symbol?: unknown } } } | null)?.data?.attributes;
  if (a?.address !== mint) return { kind: "unknown" };
  return { kind: "known", name: typeof a.name === "string" ? a.name : undefined, symbol: typeof a.symbol === "string" ? a.symbol : undefined };
}
