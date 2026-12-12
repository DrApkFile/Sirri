// What syncs, and how two devices' changes combine (D21). A snapshot is the browser's own storage
// values for the synced keys, as text. Each device keeps the last snapshot it agreed with the server
// (the base); a key changed on one side only takes that side, a key changed on both is merged by
// its own rule, and a key removed on one side and untouched on the other is removed. Pure.

export type Snapshot = Readonly<Record<string, string>>;

/** Keys this device keeps to itself: the sync's own state and caches the app rebuilds. */
const LOCAL_ONLY = [/^sirri\.sync\./, /^sirri:names:/];

export function isSynced(key: string): boolean {
  return /^sirri[.:]/.test(key) && !LOCAL_ONLY.some((r) => r.test(key));
}

function parse(v: string | undefined): unknown {
  if (v === undefined) return undefined;
  try {
    return JSON.parse(v);
  } catch {
    return undefined;
  }
}

/** Three-way merge of lists of items, each named by `id`: additions and removals from both sides. */
function mergeList(base: string | undefined, local: string, remote: string, id: (x: unknown) => string | undefined, cap?: number): string | undefined {
  const [b, l, r] = [parse(base) ?? [], parse(local), parse(remote)];
  if (!Array.isArray(b) || !Array.isArray(l) || !Array.isArray(r)) return undefined;
  const ids = (xs: unknown[]) => new Set(xs.map(id).filter((x): x is string => x !== undefined));
  const [bi, li, ri] = [ids(b), ids(l), ids(r)];
  const out: unknown[] = [];
  const seen = new Set<string>();
  for (const x of [...l, ...r]) {
    const k = id(x);
    if (k === undefined || seen.has(k)) continue;
    const removed = (bi.has(k) && !li.has(k)) || (bi.has(k) && !ri.has(k));
    if (removed) continue;
    seen.add(k);
    out.push(x);
  }
  return JSON.stringify(cap === undefined ? out : out.slice(-cap));
}

const field = (name: string) => (x: unknown) => (typeof x === "object" && x !== null && typeof (x as Record<string, unknown>)[name] === "string" ? ((x as Record<string, unknown>)[name] as string) : undefined);
const self = (x: unknown) => (typeof x === "string" ? x : undefined);

/** Both devices changed `key`: combine by the key's own rule. Undefined means "keep this device's". */
function both(key: string, base: string | undefined, local: string, remote: string): string | undefined {
  if (key === "sirri.clubs.v1") return mergeList(base, local, remote, field("multisig"));
  if (key === "sirri.follows.v1") return mergeList(base, local, remote, field("multisig"));
  if (key === "sirri.unrecorded.v1") return mergeList(base, local, remote, field("signature"));
  if (key === "sirri:seen-votes") return mergeList(base, local, remote, self, 500);
  if (key.startsWith("sirri:chat-seen:") && /^\d+$/.test(local) && /^\d+$/.test(remote)) return String(Math.max(Number(local), Number(remote)));
  if (key.startsWith("sirri:chat-session:")) {
    const exp = (v: string) => {
      const p = parse(v);
      return typeof p === "object" && p !== null && typeof (p as { expiresAtSec?: unknown }).expiresAtSec === "number" ? (p as { expiresAtSec: number }).expiresAtSec : 0;
    };
    return exp(remote) > exp(local) ? remote : local;
  }
  return undefined;
}

export function merge3(base: Snapshot, local: Snapshot, remote: Snapshot): Record<string, string> {
  const out: Record<string, string> = {};
  const keys = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)].filter(isSynced));
  for (const k of keys) {
    const [b, l, r] = [base[k], local[k], remote[k]];
    let v: string | undefined;
    if (l === r) v = l;
    else if (l === b) v = r; // only the other device changed it (or removed it)
    else if (r === b) v = l; // only this device changed it (or removed it)
    else if (l === undefined || r === undefined) v = l ?? r; // removed on one side, changed on the other: keep the change
    else v = both(k, b, l, r) ?? l;
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export function sameSnapshot(a: Snapshot, b: Snapshot): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}
