// The club's members for the chat routes, cached a minute so 5-second polling can't drive RPC load.
// A wallet missing from the cached list is re-checked on chain (at most every 5 s per club), so a
// member who was just voted in can open the chat at once instead of waiting for the cache to age.
import "server-only";
import { multisigMembers, serverConnection } from "@/lib/community/chain";

const MEMBERS_MS = 60_000;
const RECHECK_MS = 5_000;
const cache = new Map<string, { at: number; members: readonly string[] }>();

export async function cachedMembers(multisig: string, wallet?: string): Promise<readonly string[] | undefined> {
  const hit = cache.get(multisig);
  const age = hit === undefined ? Infinity : Date.now() - hit.at;
  if (hit !== undefined && age < MEMBERS_MS && (wallet === undefined || hit.members.includes(wallet) || age < RECHECK_MS)) return hit.members;
  const connection = serverConnection();
  if (connection === undefined) return undefined;
  const members = await multisigMembers(connection, multisig);
  if (members !== undefined) cache.set(multisig, { at: Date.now(), members });
  return members;
}
