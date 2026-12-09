// The browser's side of on-demand test mirrors (D13): load the ones made so far into the
// inventory, ask for one to be made, and read Sirri's bar for a pasted token. All through apiFetch.
import { z } from "zod";
import { accept, refuse, REFUSAL_CODES, type Result } from "@/core/errors";
import type { BuyBar } from "@/core/buyBar";
import { apiFetch } from "@/lib/club/apiFetch";
import { registerOnDemand, type MirrorAsset } from "./inventory";

const Asset = z.object({
  symbol: z.string(),
  name: z.string(),
  realName: z.string(),
  devnetMint: z.string(),
  decimals: z.number().int().min(0).max(18),
  pricedBy: z.object({ kind: z.literal("solana_mint"), mainnetMint: z.string() }),
  coingeckoId: z.string(),
  mintSeed: z.string().optional(),
  onDemand: z.literal(true),
});
const List = z.object({ mirrors: z.array(Asset) });
const Made = z.object({ mirror: Asset, made: z.boolean() });
const Check = z.object({ id: z.enum(["price", "liquidity", "holders", "freeze", "mint", "top10"]), result: z.enum(["pass", "fail", "warn"]), text: z.string() });
const BarReply = z.object({ bar: z.object({ pass: z.boolean(), checks: z.array(Check) }), symbol: z.string().nullable(), stocked: z.string().nullable() });
const Problem = z.object({ error: z.enum(REFUSAL_CODES), detail: z.string() });

async function read<T>(res: Response, schema: z.ZodType<T>): Promise<Result<T>> {
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    return refuse("DEALER_UNAVAILABLE", `the server answered HTTP ${res.status} without JSON`);
  }
  if (res.ok) {
    const parsed = schema.safeParse(json);
    return parsed.success ? accept(parsed.data) : refuse("DEALER_UNAVAILABLE", "the server answered in an unexpected way");
  }
  const p = Problem.safeParse(json);
  return p.success ? refuse(p.data.error, p.data.detail) : refuse("DEALER_UNAVAILABLE", `HTTP ${res.status}`);
}

let loading: Promise<readonly MirrorAsset[]> | undefined;

/** Loads the on-demand mirrors once per page (again after `forget`). A failure loads none and is retried next time. */
export function loadMirrors(): Promise<readonly MirrorAsset[]> {
  loading ??= apiFetch("/api/dealer/mirrors", { method: "GET" }, [])
    .then((res) => read(res, List))
    .then((r) => {
      if (!r.ok) {
        loading = undefined;
        return [];
      }
      registerOnDemand(r.value.mirrors);
      return r.value.mirrors;
    })
    .catch(() => {
      loading = undefined; // offline: the fixed mirrors still work; the next call retries
      return [];
    });
  return loading;
}

/** The test mirror of a pasted token, made now if it is the first buy. Can take a minute. */
export async function makeMirror(mainnetMint: string): Promise<Result<MirrorAsset>> {
  const made = await read(await apiFetch("/api/dealer/mirrors", { method: "POST", json: { mainnetMint } }, []), Made);
  if (!made.ok) return made;
  loading = undefined;
  await loadMirrors();
  return accept(made.value.mirror);
}

export interface BarAnswer {
  readonly bar: BuyBar;
  readonly symbol: string | null;
  /** The devnet mint of its test mirror, when the dealer already stocks one. */
  readonly stocked: string | null;
}

export async function readBar(mainnetMint: string): Promise<Result<BarAnswer>> {
  return read(await apiFetch(`/api/dealer/bar?mint=${mainnetMint}`, { method: "GET" }, []), BarReply);
}
