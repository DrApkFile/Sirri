// Every browser → Sirri API call goes through here, so the club key can't ride along
// by accident (A10). Calls that don't belong to a club pass `seeds: []`.
import { assertNoClubKey } from "./invite";

export async function apiFetch(
  url: string,
  init: { method: "GET" | "POST"; json?: unknown },
  seeds: readonly Uint8Array[],
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const body = init.json === undefined ? undefined : JSON.stringify(init.json, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v));
  for (const seed of seeds) {
    assertNoClubKey(url, seed);
    if (body !== undefined) assertNoClubKey(body, seed);
  }
  return fetchImpl(url, {
    method: init.method,
    ...(body === undefined ? {} : { body, headers: { "content-type": "application/json" } }),
  });
}
