// The club's members for the chat routes, cached a minute so 5-second polling can't drive RPC load.
import "server-only";
import { multisigMembers, serverConnection } from "@/lib/community/chain";

const MEMBERS_MS = 60_000;
const cache = new Map<string, { at: number; members: readonly string[] }>();

export async function cachedMembers(multisig: string): Promise<readonly string[] | undefined> {
  const hit = cache.get(multisig);
  if (hit !== undefined && Date.now() - hit.at < MEMBERS_MS) return hit.members;
  const connection = serverConnection();
  if (connection === undefined) return undefined;
  const members = await multisigMembers(connection, multisig);
  if (members !== undefined) cache.set(multisig, { at: Date.now(), members });
  return members;
}
