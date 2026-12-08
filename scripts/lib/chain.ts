// Chain reads shared by the evidence recorders (record:run, record:cashout): did a signature land,
// A09 through scripts/verify-privacy.ts, and every public SOL change of a private leg explained.
// Network only; the judging logic is in runRecord.ts (pure, tested).
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";
import { RINGS_TREE } from "../../src/lib/solanaRings/landing";
import { RINGS_SHIELDED_POOL } from "../../src/lib/squads/inspect";
import { solChanges, type OnChain, type PrivacyVerdict, type SolReport, type SystemMove } from "./runRecord";

export const SYSTEM_PROGRAM = "11111111111111111111111111111111";

export type Network = "devnet" | "mainnet";

/** Reads `.env.local` (as every script does) and returns the network and the Helius RPC URL, or exits. */
export function chainFromEnv(): { network: Network; rpcUrl: string } {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  const network: Network = process.env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK === "mainnet" ? "mainnet" : "devnet";
  const key = process.env.HELIUS_API_KEY;
  if (key === undefined || key === "") {
    console.error("HELIUS_API_KEY is missing (.env.local).");
    process.exit(2);
  }
  return { network, rpcUrl: `https://${network}.helius-rpc.com/?api-key=${key}` };
}

export const explorer = (network: Network, sig: string) => `https://solscan.io/tx/${sig}${network === "devnet" ? "?cluster=devnet" : ""}`;

export function makeRpc(rpcUrl: string) {
  return async function rpc(method: string, params: unknown[]): Promise<unknown> {
    const res = await fetch(rpcUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    return res.json();
  };
}
export type Rpc = ReturnType<typeof makeRpc>;

const Reply = z.object({
  result: z
    .object({
      slot: z.number(),
      blockTime: z.number().nullable(),
      transaction: z.object({ message: z.object({ accountKeys: z.array(z.string()) }) }),
      meta: z.object({ err: z.unknown(), loadedAddresses: z.object({ writable: z.array(z.string()), readonly: z.array(z.string()) }).optional() }),
    })
    .nullable(),
});

/** Whether the signature landed, failed or can't be found, and every account it touched (tables included). */
export async function onChainWithAccounts(rpc: Rpc, signature: string): Promise<{ chain: OnChain; accounts: readonly string[] }> {
  const reply = Reply.safeParse(await rpc("getTransaction", [signature, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 1 }]));
  if (!reply.success || reply.data.result === null) return { chain: { kind: "not_found" }, accounts: [] };
  const r = reply.data.result;
  const accounts = [...r.transaction.message.accountKeys, ...(r.meta.loadedAddresses?.writable ?? []), ...(r.meta.loadedAddresses?.readonly ?? [])];
  const chain: OnChain = r.meta.err === null ? { kind: "landed", slot: r.slot, blockTime: r.blockTime } : { kind: "failed", slot: r.slot, error: JSON.stringify(r.meta.err) };
  return { chain, accounts };
}

export async function onChain(rpc: Rpc, signature: string): Promise<OnChain> {
  return (await onChainWithAccounts(rpc, signature)).chain;
}

/** Runs A09 (writes evidence/a09-<prefix>.json) and reads its verdict back. */
export function privacyOf(signature: string, mints: readonly string[]): PrivacyVerdict {
  spawnSync("npx", ["tsx", "scripts/verify-privacy.ts", signature, ...mints], { stdio: "inherit", env: process.env });
  const file = `evidence/a09-${signature.slice(0, 12)}.json`;
  if (!existsSync(file)) return "UNKNOWN";
  const verdict: unknown = (JSON.parse(readFileSync(file, "utf8")) as { verdict?: unknown }).verdict;
  return verdict === "PASS" || verdict === "FAIL" ? verdict : "UNKNOWN";
}

const ParsedTx = z.object({
  result: z
    .object({
      transaction: z.object({ message: z.object({ accountKeys: z.array(z.object({ pubkey: z.string() })) }) }),
      meta: z.object({
        fee: z.number(),
        preBalances: z.array(z.number()),
        postBalances: z.array(z.number()),
        innerInstructions: z.array(z.object({ instructions: z.array(z.object({ programId: z.string(), parsed: z.unknown().optional() })) })).nullable().optional(),
      }),
    })
    .nullable(),
});
const SystemParsed = z.union([
  z.object({ type: z.literal("transfer"), info: z.object({ source: z.string(), destination: z.string(), lamports: z.number() }) }),
  z.object({ type: z.literal("assign"), info: z.object({ account: z.string(), owner: z.string() }) }),
]);
const TreeAccount = z.object({ result: z.object({ value: z.object({ data: z.tuple([z.string(), z.literal("base64")]) }).nullable() }) });

/** Rings' fee per spent note, from tree 0's fee schedule (`TREE_FEES_OFFSET` 8, `feePerNullifier` first). */
export async function feePerNote(rpc: Rpc): Promise<bigint | null> {
  const acc = TreeAccount.safeParse(await rpc("getAccountInfo", [RINGS_TREE, { encoding: "base64", commitment: "confirmed", dataSlice: { offset: 8, length: 8 } }]));
  if (!acc.success || acc.data.result.value === null) return null;
  const bytes = Buffer.from(acc.data.result.value.data[0], "base64");
  return bytes.length === 8 ? bytes.readBigUInt64LE(0) : null;
}

/** Every public SOL change of a private leg, explained or flagged (could vary with the trade). */
export async function solOf(rpc: Rpc, signature: string, perNote: bigint | null): Promise<SolReport> {
  const unknown = (why: string): SolReport => ({ verdict: "UNKNOWN", notesSpent: 0, changes: [], problems: [why] });
  if (perNote === null) return unknown("couldn't read Rings' fee schedule");
  const reply = ParsedTx.safeParse(await rpc("getTransaction", [signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 1 }]));
  if (!reply.success || reply.data.result === null) return unknown("couldn't read the transaction");
  const r = reply.data.result;
  const accounts = r.transaction.message.accountKeys.map((k) => k.pubkey);
  const moves: SystemMove[] = [];
  for (const ix of (r.meta.innerInstructions ?? []).flatMap((g) => g.instructions)) {
    if (ix.programId !== SYSTEM_PROGRAM) continue;
    const p = SystemParsed.safeParse(ix.parsed);
    if (!p.success) return unknown("a System instruction it couldn't read");
    moves.push(p.data.type === "transfer" ? { kind: "transfer", source: p.data.info.source, destination: p.data.info.destination, lamports: BigInt(p.data.info.lamports) } : { kind: "assign", account: p.data.info.account, owner: p.data.info.owner });
  }
  return solChanges({
    accounts,
    pre: r.meta.preBalances.map(BigInt),
    post: r.meta.postBalances.map(BigInt),
    fee: BigInt(r.meta.fee),
    feePayer: accounts[0] ?? "",
    moves,
    tree: RINGS_TREE,
    ringsProgram: RINGS_SHIELDED_POOL,
    feePerNote: perNote,
  });
}
