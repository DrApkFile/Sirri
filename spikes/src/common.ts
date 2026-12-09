// Shared setup for the Sirri reality tests. Every test writes evidence/<name>.json
// with a PASS / FAIL / BLOCKED verdict, what happened, and explorer links.
import "dotenv/config";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { createKeyPairSignerFromPrivateKeyBytes, getCompiledTransactionMessageDecoder,
  getInstructionsFromCompiledTransactionMessage, AccountRole, signTransactionWithSigners,
  sendAndConfirmTransactionFactory, getSignatureFromTransaction, type Transaction,
  type KeyPairSigner, type Address } from "@solana/kit";
import { SprClient, SignedTeePolicy } from "@heliuslabs/spr/client";
import { Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";

export type Verdict = "PASS" | "FAIL" | "BLOCKED";
export type Network = "devnet" | "mainnet";

export function env(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === "") throw new Error(`Missing ${name} in .env (see .env.example)`);
  return v;
}

export function rpcUrl(network: Network): string {
  const key = env("HELIUS_API_KEY");
  return network === "devnet"
    ? `https://devnet.helius-rpc.com/?api-key=${key}`
    : `https://mainnet.helius-rpc.com/?api-key=${key}`;
}

// Per helius.dev/docs/privacy/endpoints (beta): give only the Helius RPC URL with the key; the SDK
// then uses <rpc host>/v1/spr for both the indexer and the prover (same key). This mirrors
// helius-labs/zolana-examples/typescript-client. The CloudFront URLs in the npm README are stale (HTTP 403).
export function ringsClient(network: Network): SprClient {
  const indexerUrl = process.env[`RINGS_INDEXER_${network.toUpperCase()}`] || undefined;
  const proverUrl = process.env[`RINGS_PROVER_${network.toUpperCase()}`] || undefined;
  return new SprClient({
    solanaRpcUrl: rpcUrl(network),
    proofDataSource: "prover",
    proverTee: SignedTeePolicy.forNetwork(network),
    ...(indexerUrl ? { indexerUrl } : {}),
    ...(proverUrl ? { proverUrl } : {}),
  });
}

/** Solana CLI keypair file (JSON array of 64 numbers). */
export function loadSecret(path: string): Uint8Array {
  return Uint8Array.from(JSON.parse(readFileSync(path, "utf8")) as number[]);
}

export interface Actor { name: string; secret: Uint8Array; seed: Uint8Array; web3: Keypair; signer: KeyPairSigner; }

export async function actor(name: string, secret: Uint8Array): Promise<Actor> {
  const seed = secret.slice(0, 32);
  return { name, secret, seed, web3: Keypair.fromSecretKey(secret), signer: await createKeyPairSignerFromPrivateKeyBytes(seed) };
}

/** Loads MEMBER_KEYPAIR if set, else makes one and saves it so reruns reuse it. */
export async function memberActor(): Promise<Actor> {
  // `||` not `??`: an empty MEMBER_KEYPAIR= line in .env must also fall back.
  const path = process.env.MEMBER_KEYPAIR || "evidence/member-keypair.json";
  if (!existsSync(path)) {
    mkdirSync("evidence", { recursive: true });
    writeFileSync(path, JSON.stringify(Array.from(Keypair.generate().secretKey)));
  }
  return actor("member", loadSecret(path));
}

/** Pulls the instructions out of a transaction an SDK built, so Squads can run them. */
export function instructionsOf(tx: Transaction): TransactionInstruction[] {
  const compiled = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
  return getInstructionsFromCompiledTransactionMessage(compiled).map((ix) => new TransactionInstruction({
    programId: new PublicKey(ix.programAddress),
    keys: (ix.accounts ?? []).map((a) => ({
      pubkey: new PublicKey(a.address),
      isSigner: a.role === AccountRole.READONLY_SIGNER || a.role === AccountRole.WRITABLE_SIGNER,
      isWritable: a.role === AccountRole.WRITABLE || a.role === AccountRole.WRITABLE_SIGNER,
    })),
    data: Buffer.from(ix.data ?? new Uint8Array()),
  }));
}

/**
 * Confirms a web3.js send over plain HTTP: polls getSignatureStatuses until confirmed, failed, or
 * the blockhash expires (then one last full-history read). Never a WebSocket subscription.
 */
export async function confirmByPolling(
  connection: { getSignatureStatuses(s: string[], c?: { searchTransactionHistory: boolean }): Promise<{ value: ({ err: unknown; confirmationStatus?: string } | null)[] }>; getBlockHeight(c: "confirmed"): Promise<number> },
  signature: string,
  lastValidBlockHeight: number,
): Promise<{ err: unknown }> {
  for (;;) {
    let st = (await connection.getSignatureStatuses([signature])).value[0];
    if (st == null && (await connection.getBlockHeight("confirmed")) > lastValidBlockHeight) {
      st = (await connection.getSignatureStatuses([signature], { searchTransactionHistory: true })).value[0];
      if (st == null) throw new Error(`tx ${signature} not on chain and its blockhash expired; check before sending again`);
    }
    if (st != null && st.err !== null) return { err: st.err };
    if (st != null && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return { err: null };
    await new Promise((r) => setTimeout(r, 1_500));
  }
}

/** Signs a kit transaction with kit signers and waits for confirmation. */
export async function sendKit(client: SprClient, tx: Transaction, signers: KeyPairSigner[]): Promise<string> {
  const signed = await signTransactionWithSigners(signers, tx);
  const send = sendAndConfirmTransactionFactory({ rpc: client.solanaRpc as never, rpcSubscriptions: client.solanaRpcSubscriptions as never });
  await send(signed as never, { commitment: "confirmed" });
  return getSignatureFromTransaction(signed);
}

export function explorer(sig: string, network: Network): string {
  return `https://solscan.io/tx/${sig}${network === "devnet" ? "?cluster=devnet" : ""}`;
}

export class Evidence {
  readonly steps: Record<string, unknown>[] = [];
  readonly started = new Date().toISOString();
  constructor(readonly test: string, readonly question: string) {}
  step(name: string, detail: Record<string, unknown> = {}): void {
    const entry = { at: new Date().toISOString(), step: name, ...detail };
    this.steps.push(entry);
    console.log(`  • ${name}`, Object.keys(detail).length ? JSON.stringify(detail, (_k, v) => (typeof v === "bigint" ? v.toString() : v)) : "");
  }
  finish(verdict: Verdict, finding: string, extra: Record<string, unknown> = {}): never {
    mkdirSync("evidence", { recursive: true });
    const record = { test: this.test, question: this.question, verdict, finding, started: this.started,
      finished: new Date().toISOString(), sdk: { spr: "0.9.0-alpha", gloam: "0.11.1", squads: "2.1.4" }, ...extra, steps: this.steps };
    writeFileSync(`evidence/${this.test}.json`, JSON.stringify(record, (_k, v) => typeof v === "bigint" ? v.toString() : v, 2));
    console.log(`\n${verdict}: ${this.test}\n  ${finding}\n  evidence/${this.test}.json`);
    process.exit(verdict === "PASS" ? 0 : 1);
  }
}

/** Shared state between tests (T4 reuses T1's vault). */
export function saveState(state: Record<string, unknown>): void {
  mkdirSync("evidence", { recursive: true });
  const prev = existsSync("evidence/state.json") ? JSON.parse(readFileSync("evidence/state.json", "utf8")) : {};
  writeFileSync("evidence/state.json", JSON.stringify({ ...prev, ...state }, null, 2));
}
export function loadState(): Record<string, string> {
  return existsSync("evidence/state.json") ? JSON.parse(readFileSync("evidence/state.json", "utf8")) : {};
}
/** Error with its whole cause chain (SDK errors wrap the real reason in `cause`, codes in `causeCodes`/`details`). */
export function errText(e: unknown, depth = 0): string {
  if (!(e instanceof Error)) {
    if (e !== null && typeof e === "object") {
      const o = e as Record<string, unknown>;
      const plain = JSON.stringify(o, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
      const nested = o.cause !== undefined && depth < 6 ? `\n    ↳ caused by ${errText(o.cause, depth + 1)}` : "";
      return `${String(o.name ?? "object")}: ${plain.slice(0, 1500)}${nested}`;
    }
    return String(e);
  }
  const x = e as Error & { code?: unknown; causeCode?: unknown; causeCodes?: unknown; details?: unknown };
  const extra = { code: x.code, causeCodes: x.causeCodes, details: x.details };
  const meta = JSON.stringify(extra, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  const head = `${e.name}: ${e.message}${meta !== "{}" ? " " + meta : ""}`;
  return depth < 6 && x.cause !== undefined ? `${head}\n    ↳ caused by ${errText(x.cause, depth + 1)}` : head;
}
/** Devnet indexer can lag: wait up to ~6 minutes instead of the SDK's ~50 s default. */
export const PATIENT_POLL = { numRetries: 40, delayMs: 1000n, maxDelayMs: 10000n } as const;
export type { Address };
