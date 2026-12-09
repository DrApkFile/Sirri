// The club's lookup table (D7, FAILURE_MODES F15). The dealer creates it on the club's first
// buy, pays its rent and is its authority, so nobody else can change what it lists. Found
// again after a restart by scanning the dealer's own tables for exactly these contents.
import "server-only";
import {
  AddressLookupTableAccount,
  AddressLookupTableProgram,
  PublicKey,
  SYSVAR_SLOT_HASHES_PUBKEY,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { pollSignature } from "@/lib/solana/confirm";
import type { Dealer } from "./server";
import { signAsDealer } from "./settleServer";
import { SLOT_HASHES_READ_BYTES, chooseRecentSlot, parseSlotHashes, withRecentSlotRetry } from "./recentSlot";

/** Where a table's authority sits in its account data (after type, deactivation slot, last extended slot and its start index, and the option tag). */
const AUTHORITY_OFFSET = 22;
const ACTIVE = BigInt("18446744073709551615");
const USABLE_WAIT_MS = 30_000;
const POLL_MS = 1_000;

const known = new Map<string, AddressLookupTableAccount>();

const sameSet = (a: readonly PublicKey[], b: readonly string[]) => a.length === b.length && a.every((k) => b.includes(k.toBase58()));

async function findOnChain(dealer: Dealer, contents: readonly string[]): Promise<AddressLookupTableAccount | undefined> {
  const accounts = await dealer.connection.getProgramAccounts(AddressLookupTableProgram.programId, {
    commitment: "confirmed",
    filters: [{ memcmp: { offset: AUTHORITY_OFFSET, bytes: dealer.address } }],
  });
  for (const { pubkey, account } of accounts) {
    const state = AddressLookupTableAccount.deserialize(account.data);
    if (state.deactivationSlot === ACTIVE && state.authority?.toBase58() === dealer.address && sameSet(state.addresses, contents)) {
      return new AddressLookupTableAccount({ key: pubkey, state });
    }
  }
  return undefined;
}

/** A table can be used from the slot after its last extension. */
async function waitUntilUsable(dealer: Dealer, key: PublicKey, contents: readonly string[]): Promise<AddressLookupTableAccount> {
  const until = Date.now() + USABLE_WAIT_MS;
  while (Date.now() < until) {
    const table = (await dealer.connection.getAddressLookupTable(key, { commitment: "confirmed" })).value;
    const slot = await dealer.connection.getSlot("confirmed");
    if (table !== null && sameSet(table.state.addresses, contents) && slot > table.state.lastExtendedSlot) return table;
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  throw new Error(`the club's lookup table ${key.toBase58()} wasn't usable within ${USABLE_WAIT_MS / 1000} s`);
}

/** A finalized slot, stepped back inside SlotHashes as the cluster sees it now (see recentSlot.ts). */
async function readRecentSlot(dealer: Dealer): Promise<bigint> {
  const finalized = BigInt(await dealer.connection.getSlot("finalized"));
  const sysvar = await dealer.connection.getAccountInfo(SYSVAR_SLOT_HASHES_PUBKEY, { commitment: "confirmed", dataSlice: { offset: 0, length: SLOT_HASHES_READ_BYTES } });
  return chooseRecentSlot(finalized, sysvar === null ? [] : parseSlotHashes(sysvar.data));
}

async function createWithSlot(dealer: Dealer, contents: readonly string[], recentSlot: bigint): Promise<PublicKey> {
  const authority = new PublicKey(dealer.address);
  const [createIx, key] = AddressLookupTableProgram.createLookupTable({ authority, payer: authority, recentSlot });
  const extendIx = AddressLookupTableProgram.extendLookupTable({ authority, payer: authority, lookupTable: key, addresses: contents.map((a) => new PublicKey(a)) });
  const { blockhash, lastValidBlockHeight } = await dealer.connection.getLatestBlockhash("confirmed");
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: authority, recentBlockhash: blockhash, instructions: [createIx, extendIx] }).compileToV0Message());
  await signAsDealer(dealer, tx);
  const signature = await dealer.connection.sendTransaction(tx);
  const confirmed = await pollSignature(dealer.connection, signature, lastValidBlockHeight);
  if (confirmed.kind === "failed") throw new Error(`creating the club's lookup table failed: ${confirmed.error}`);
  if (confirmed.kind === "unknown") throw new Error(`creating the club's lookup table wasn't confirmed (${signature}); its blockhash expired`);
  return key;
}

async function create(dealer: Dealer, contents: readonly string[]): Promise<AddressLookupTableAccount> {
  const key = await withRecentSlotRetry(
    () => readRecentSlot(dealer),
    (slot) => createWithSlot(dealer, contents, slot),
  );
  return waitUntilUsable(dealer, key, contents);
}

/** The usable table holding exactly `contents`, created if the dealer has none. */
export async function ensureClubTable(dealer: Dealer, contents: readonly string[]): Promise<AddressLookupTableAccount> {
  const id = contents.join(",");
  const cached = known.get(id);
  if (cached !== undefined) return cached;
  const table = (await findOnChain(dealer, contents)) ?? (await create(dealer, contents));
  known.set(id, table);
  return table;
}
