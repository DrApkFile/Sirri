// In-memory replacement for Gloam's shared (KV-backed) rate counters. One process, one
// developer: the limits still apply, they just aren't shared across server instances.
export class SharedCountUnavailable extends Error {
  constructor(readonly reason: string) {
    super(`shared count unavailable: ${reason}`);
    this.name = "SharedCountUnavailable";
  }
}

export function clientIp(req: Request): string {
  const first = (name: string) => req.headers.get(name)?.split(",")[0]?.trim() || "";
  return first("x-forwarded-for") || req.headers.get("x-real-ip")?.trim() || "local";
}

const WINDOW_SEC = 60;
const counts = new Map<string, { windowStart: number; n: number }>();

export async function addRateCount(ip: string, bucket: string, delta: number, now = Date.now(),
  windowSec = WINDOW_SEC, _opts: { failClosed?: boolean } = {}): Promise<number> {
  const key = `${bucket}:${ip}`;
  const windowStart = Math.floor(now / 1000 / windowSec) * windowSec;
  const cur = counts.get(key);
  const next = cur && cur.windowStart === windowStart ? { windowStart, n: cur.n + delta } : { windowStart, n: delta };
  counts.set(key, next);
  return next.n;
}
