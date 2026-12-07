// Dev only: server side of /dev/wallet-signing (routes under /api/dev/wallet-signing).
// Every route is a 404 in production builds and refuses anything but devnet. The dealer's
// devnet key is the "other signer"; it only ever signs messages the server composed itself.
import "server-only";
import { z } from "zod";
import { createKeyPairSignerFromPrivateKeyBytes, getBase64EncodedWireTransaction, type Address, type Transaction } from "@solana/kit";
import { readServerEnv } from "@/config/env";
import { parseDealerSeed } from "@/lib/dealer/server";

export interface DevEnv {
  readonly rpcUrl: string;
  readonly dealerSecret: string | undefined;
}

/** The env the dev routes need, or the Response that refuses the request. */
export function devOnly(): { ok: true; env: DevEnv } | { ok: false; res: Response } {
  if (process.env.NODE_ENV === "production") return { ok: false, res: new Response("Not found", { status: 404 }) };
  const read = readServerEnv();
  if (!read.ok) return { ok: false, res: Response.json({ error: read.detail }, { status: 503 }) };
  const env = read.value;
  if (env.HELIUS_API_KEY === undefined) return { ok: false, res: Response.json({ error: "HELIUS_API_KEY is not set" }, { status: 503 }) };
  if (env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK !== "devnet") return { ok: false, res: Response.json({ error: "devnet only" }, { status: 403 }) };
  return { ok: true, env: { rpcUrl: `https://devnet.helius-rpc.com/?api-key=${env.HELIUS_API_KEY}`, dealerSecret: env.DEALER_SECRET } };
}

export async function dealerKeys(env: DevEnv): Promise<{ ok: true; keys: CryptoKeyPair; address: Address } | { ok: false; res: Response }> {
  if (env.dealerSecret === undefined) return { ok: false, res: Response.json({ error: "DEALER_SECRET is not set (the dealer is the funded co-signer)" }, { status: 503 }) };
  const seed = parseDealerSeed(env.dealerSecret);
  if (!seed.ok) return { ok: false, res: Response.json({ error: seed.detail }, { status: 503 }) };
  const signer = await createKeyPairSignerFromPrivateKeyBytes(seed.value.slice());
  return { ok: true, keys: signer.keyPair, address: signer.address };
}

const RpcReply = z.object({ result: z.unknown().optional(), error: z.unknown().optional() });

export async function devRpc(env: DevEnv, method: string, params: unknown[]): Promise<unknown> {
  const res = await fetch(env.rpcUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const body = RpcReply.parse(await res.json());
  if (body.error !== undefined || body.result === undefined) throw new Error(`${method}: ${JSON.stringify(body.error ?? body)}`);
  return body.result;
}

const Simulation = z.object({
  value: z.object({ err: z.unknown(), logs: z.array(z.string()).nullable().optional(), unitsConsumed: z.number().optional() }),
});
export interface SimulationSummary {
  readonly ok: boolean;
  readonly err: unknown;
  readonly unitsConsumed: number | null;
  readonly logTail: readonly string[];
}

/** Simulates with signature checks on and the transaction's own blockhash. Nothing is sent. */
export async function simulateSigned(env: DevEnv, tx: Transaction): Promise<SimulationSummary> {
  const r = Simulation.parse(
    await devRpc(env, "simulateTransaction", [getBase64EncodedWireTransaction(tx), { encoding: "base64", sigVerify: true, replaceRecentBlockhash: false, commitment: "confirmed" }]),
  );
  return { ok: r.value.err === null, err: r.value.err, unitsConsumed: r.value.unitsConsumed ?? null, logTail: (r.value.logs ?? []).slice(-4) };
}

/** A "payer-first" test between build, co-sign and send. In memory: one `next dev` process. */
export interface PayerFirst {
  readonly built: Transaction;
  readonly wallet: Address;
  readonly lastValidBlockHeight: bigint;
  readonly createdAt: number;
  cosigned?: Transaction;
  simulationOk?: boolean;
  sent?: string;
}

const TTL_MS = 5 * 60_000;
// On globalThis so a dev-server hot reload of one route doesn't lose the others' entries.
const store: Map<string, PayerFirst> = ((globalThis as { __sirriPayerFirst?: Map<string, PayerFirst> }).__sirriPayerFirst ??= new Map());

export function putPayerFirst(entry: Omit<PayerFirst, "createdAt">): string {
  const now = Date.now();
  for (const [id, e] of store) if (now - e.createdAt > TTL_MS) store.delete(id);
  const id = crypto.randomUUID();
  store.set(id, { ...entry, createdAt: now });
  return id;
}

export function getPayerFirst(id: string): PayerFirst | undefined {
  const e = store.get(id);
  if (e !== undefined && Date.now() - e.createdAt > TTL_MS) {
    store.delete(id);
    return undefined;
  }
  return e;
}
