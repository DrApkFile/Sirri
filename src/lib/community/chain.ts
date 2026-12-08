// Public chain facts about listed clubs, read by the server: member count and votes from the
// Squads multisig account, age and recent activity from its signature history. Anything that
// can't be read is null (shown as "—"). Cached for a minute so the page can't drive RPC load.
import "server-only";
import * as multisig from "@sqds/multisig";
import { Connection, PublicKey } from "@solana/web3.js";
import { readServerEnv } from "@/config/env";
import type { ChainFacts, Listed } from "./listing";

const PAGE = 1000;
const CACHE_MS = 60_000;

export interface ClubChain {
  readonly facts: Map<string, ChainFacts>;
  readonly recent: Map<string, number[]>;
}

export function serverConnection(): Connection | undefined {
  const env = readServerEnv();
  if (!env.ok || env.value.HELIUS_API_KEY === undefined) return undefined;
  return new Connection(`https://${env.value.NEXT_PUBLIC_SOLANA_RINGS_NETWORK}.helius-rpc.com/?api-key=${env.value.HELIUS_API_KEY}`, "confirmed");
}

/** The multisig's member addresses, or undefined if it isn't a readable Squads multisig. */
export async function multisigMembers(connection: Connection, address: string): Promise<string[] | undefined> {
  try {
    const ms = await multisig.accounts.Multisig.fromAccountAddress(connection, new PublicKey(address));
    return ms.members.map((m) => m.key.toBase58());
  } catch {
    return undefined; // not a multisig, or the read failed: the caller refuses
  }
}

async function factsOf(connection: Connection, address: string): Promise<{ facts: ChainFacts; recent: number[] }> {
  const key = new PublicKey(address);
  const [ms, sigs] = await Promise.all([
    multisig.accounts.Multisig.fromAccountAddress(connection, key).catch(() => undefined),
    connection.getSignaturesForAddress(key, { limit: PAGE }).catch(() => undefined),
  ]);
  const times = (sigs ?? []).map((s) => s.blockTime).filter((t): t is number => typeof t === "number");
  return {
    facts: {
      members: ms === undefined ? null : ms.members.length,
      votes: ms === undefined ? null : Number(ms.transactionIndex),
      // The oldest signature is the creation only if the whole history fit in one page.
      createdAtSec: sigs !== undefined && sigs.length < PAGE && times.length > 0 ? Math.min(...times) : null,
      lastActiveSec: times.length > 0 ? Math.max(...times) : null,
    },
    recent: times.slice(0, 3),
  };
}

let cached: { at: number; key: string; value: ClubChain } | undefined;

export async function readClubChain(listed: readonly Listed[]): Promise<ClubChain> {
  const key = listed.map((l) => l.multisig).sort().join(",");
  if (cached !== undefined && cached.key === key && Date.now() - cached.at < CACHE_MS) return cached.value;
  const value: ClubChain = { facts: new Map(), recent: new Map() };
  const connection = serverConnection();
  if (connection !== undefined) {
    const read = await Promise.all(listed.map(async (l) => [l.multisig, await factsOf(connection, l.multisig)] as const));
    for (const [m, r] of read) {
      value.facts.set(m, r.facts);
      value.recent.set(m, r.recent);
    }
  }
  cached = { at: Date.now(), key, value };
  return value;
}

export function forgetClubChain(): void {
  cached = undefined;
}
