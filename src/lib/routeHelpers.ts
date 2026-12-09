// Generic route helpers: JSON bodies, refusals as responses, the clock. No dealer, no chain, so
// routes that don't trade (chat, community) load light.
import "server-only";
import type { z } from "zod";
import type { RefusalCode } from "@/core/errors";

export const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const INDEX = /^\d{1,19}$/;

export function problem(status: number, code: RefusalCode, detail: string): Response {
  return Response.json({ error: code, detail }, { status });
}

export async function jsonBody<T>(req: Request, schema: z.ZodType<T>, code: RefusalCode, expected: string): Promise<{ ok: true; body: T } | { ok: false; res: Response }> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return { ok: false, res: problem(400, code, "body must be JSON") };
  }
  const parsed = schema.safeParse(json);
  return parsed.success ? { ok: true, body: parsed.data } : { ok: false, res: problem(400, code, `expected ${expected}`) };
}

export const nowSec = (): number => Math.floor(Date.now() / 1000);
