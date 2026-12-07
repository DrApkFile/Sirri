// The dealer's live side: its Rings identity, reading a club's payment from an approved,
// unexecuted proposal (spike T7), and delivering privately to the club vault (spike T6).
// One delivery at a time (`exclusive`): the dealer's wallet and the single-use sets are
// process-local (docs/FAILURE_MODES.md F7).
import "server-only";
import { z } from "zod";
import * as multisig from "@sqds/multisig";
import { Connection, PublicKey } from "@solana/web3.js";
import {
  address,
  createKeyPairSignerFromPrivateKeyBytes,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  signTransactionWithSigners,
  type Address,
  type KeyPairSigner,
  type Signature,
} from "@solana/kit";
import { Wallet, initializePoseidon, syncWallet } from "@heliuslabs/spr";
import { LocalKeys, SignedTeePolicy, SprClient } from "@heliuslabs/spr/client";
import { ShieldedKeypair, SigningKey, bytes32 } from "@heliuslabs/spr/keypair";
import { buildTransferTransaction, isWalletRegistered } from "@heliuslabs/spr/wallet";
import { decryptTransactions, deserializeWallet, serializeWallet, type IndexedShieldedTransaction } from "@heliuslabs/spr/transaction";
import { accept, refuse, type Result } from "@/core/errors";
import type { Network } from "@/lib/network";
import { balanceOf } from "@/lib/rings/vault";
import { DecodeError, decodeTransact, type DecodedTransact } from "@/lib/rings/transactDecode";
import { proposalStatus, type ProposalStatus } from "@/lib/squads/instructions";
import type { PaymentEvidence } from "./guard";
import { onlyRingsInstruction, previewOf } from "./preview";

/** Bounded so a read plus a delivery fits the route's 300 s; the SDK default gives up sooner. */
const DEALER_SYNC_RETRY = { numRetries: 15, delayMs: 1000n, maxDelayMs: 5000n } as const;
const STATUS_POLL_MS = 1_500;

export interface Dealer {
  readonly address: Address;
  readonly signer: KeyPairSigner;
  readonly client: SprClient;
  readonly connection: Connection;
  readonly keys: LocalKeys;
  readonly wallet: Wallet;
}

export interface DealerConfig {
  readonly secret: string;
  readonly heliusApiKey: string;
  readonly network: Network;
}

const SecretKey = z.array(z.number().int().min(0).max(255)).length(64);

/** DEALER_SECRET is a Solana CLI keypair (64 numbers); the Ed25519 seed is the first 32. */
export function parseDealerSeed(secret: string): Result<Uint8Array> {
  let json: unknown;
  try {
    json = JSON.parse(secret);
  } catch {
    return refuse("CONFIG_MISSING", "DEALER_SECRET must be a JSON array of 64 numbers");
  }
  const parsed = SecretKey.safeParse(json);
  if (!parsed.success) return refuse("CONFIG_MISSING", "DEALER_SECRET must be a JSON array of 64 numbers");
  return accept(Uint8Array.from(parsed.data.slice(0, 32)));
}

async function buildDealer(seed: Uint8Array, cfg: DealerConfig): Promise<Dealer> {
  await initializePoseidon();
  const rpcUrl = `https://${cfg.network}.helius-rpc.com/?api-key=${cfg.heliusApiKey}`;
  const client = new SprClient({ solanaRpcUrl: rpcUrl, proofDataSource: "prover", proverTee: SignedTeePolicy.forNetwork(cfg.network) });
  const signer = await createKeyPairSignerFromPrivateKeyBytes(seed.slice());
  const shielded = ShieldedKeypair.fromKeypair(SigningKey.fromEd25519Bytes(bytes32(seed.slice())));
  return {
    address: signer.address,
    signer,
    client,
    connection: new Connection(rpcUrl, "confirmed"),
    keys: LocalKeys.fromKeypair(shielded, client.proofService),
    wallet: new Wallet({ identity: shielded.shieldedAddress() }),
  };
}

/** The dealer's public address, without building its Rings client. */
export async function dealerAddress(secret: string): Promise<Result<Address>> {
  const seed = parseDealerSeed(secret);
  if (!seed.ok) return seed;
  return accept((await createKeyPairSignerFromPrivateKeyBytes(seed.value.slice())).address);
}

let dealerOnce: Promise<Dealer> | undefined;

/** Built once per process. A failed build is forgotten so the next request retries it. */
export function getDealer(cfg: DealerConfig): Result<Promise<Dealer>> {
  const seed = parseDealerSeed(cfg.secret);
  if (!seed.ok) return seed;
  if (dealerOnce === undefined) {
    const building = buildDealer(seed.value, cfg);
    dealerOnce = building;
    building.catch(() => {
      dealerOnce = undefined;
    });
  }
  return accept(dealerOnce);
}

let queueTail: Promise<unknown> = Promise.resolve();

/** Runs deliveries one after another, so two requests never spend the same dealer notes or both pass the single-use checks. */
export function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const run = queueTail.then(work, work);
  queueTail = run.then(
    () => undefined,
    () => undefined, // the caller gets this rejection from `run`; the queue only needs to know the turn is over
  );
  return run;
}

export async function syncDealer(dealer: Dealer): Promise<void> {
  await syncWallet({ client: dealer.client, wallet: dealer.wallet, keys: dealer.keys, config: { retry: DEALER_SYNC_RETRY } });
}

export interface ProposalPayment {
  readonly status: ProposalStatus;
  readonly onlyRingsInstructions: boolean;
  readonly payment: PaymentEvidence;
}

const unverifiable = (status: ProposalStatus, onlyRingsInstructions: boolean, reason: string): ProposalPayment => ({
  status,
  onlyRingsInstructions,
  payment: { kind: "unverifiable", reason },
});

/** Decrypts on a throwaway copy of the dealer's wallet: the real wallet never sees an unexecuted transfer. */
async function amountSeen(dealer: Dealer, preview: IndexedShieldedTransaction, payMint: Address): Promise<bigint> {
  const copy = deserializeWallet(serializeWallet(dealer.wallet));
  const before = balanceOf(copy, payMint);
  await decryptTransactions({ wallet: copy, keys: dealer.keys, transactions: [preview] });
  return balanceOf(copy, payMint) - before;
}

/**
 * What the dealer will be paid if the club executes proposal `index`: the increase its own
 * keys decrypt from the unexecuted transfer, and when that transfer's proof expires.
 */
export async function readProposalPayment(dealer: Dealer, multisigAddr: string, index: bigint, payMint: string): Promise<ProposalPayment> {
  const multisigPda = new PublicKey(multisigAddr);
  const status = await proposalStatus(dealer.connection, multisigPda, index);
  if (status !== "approved") return unverifiable(status, false, `proposal is ${status}`);
  const [txPda] = multisig.getTransactionPda({ multisigPda, index });
  const info = await dealer.connection.getAccountInfo(txPda, "confirmed");
  if (info === null) return unverifiable(status, false, "the proposal has no vault transaction");
  const [vtx] = multisig.accounts.VaultTransaction.fromAccountInfo(info);
  const shape = onlyRingsInstruction({
    accountKeys: vtx.message.accountKeys.map((k) => k.toBase58()),
    instructions: vtx.message.instructions.map((ix) => ({ programIdIndex: ix.programIdIndex, accountIndexes: Array.from(ix.accountIndexes), data: Uint8Array.from(ix.data) })),
    addressTableLookups: vtx.message.addressTableLookups.length,
  });
  if (!shape.ok) return unverifiable(status, false, shape.detail);
  const slot = await dealer.client.getSlot();
  await syncDealer(dealer);
  let decoded: DecodedTransact;
  let preview: IndexedShieldedTransaction;
  try {
    decoded = decodeTransact(shape.value.data);
    preview = previewOf(decoded, shape.value.accounts, slot);
  } catch (e) {
    if (e instanceof DecodeError) return unverifiable(status, true, `couldn't decode the private transfer: ${e.message}`);
    throw e;
  }
  let payUnits: bigint;
  try {
    payUnits = await amountSeen(dealer, preview, address(payMint));
  } catch (e) {
    return unverifiable(status, true, `the dealer's keys couldn't read the transfer: ${e instanceof Error ? e.message : String(e)}`);
  }
  return { status, onlyRingsInstructions: true, payment: { kind: "verified", payMint, payUnits, recipient: dealer.address, expiresAtSec: decoded.expiryUnixTs } };
}

export function vaultIsRegistered(dealer: Dealer, vault: string): Promise<boolean> {
  return isWalletRegistered({ rpc: dealer.client, owner: address(vault) });
}

export type DeliveryOutcome =
  | { readonly kind: "landed"; readonly signature: Signature }
  | { readonly kind: "failed"; readonly signature: Signature; readonly error: string }
  | { readonly kind: "unknown"; readonly signature: Signature; readonly reason: string }; // check Solscan; never resend

export interface SignedDelivery {
  readonly signature: Signature;
  readonly wire: ReturnType<typeof getBase64EncodedWireTransaction>;
  readonly lastValidBlockHeight: bigint;
}

/** Builds (proves) and signs the private transfer to the vault PDA, as T6's delivery leg. Nothing is sent. */
export async function signDelivery(dealer: Dealer, vault: string, mint: string, units: bigint): Promise<SignedDelivery> {
  await syncDealer(dealer);
  const tx = await buildTransferTransaction({
    client: dealer.client,
    wallet: dealer.wallet,
    keys: dealer.keys,
    feePayer: dealer.address,
    recipient: address(vault),
    asset: address(mint),
    amount: units,
  });
  const { lastValidBlockHeight } = await dealer.client.getLatestBlockhash();
  const signed = await signTransactionWithSigners([dealer.signer], tx as Parameters<typeof signTransactionWithSigners>[1]);
  return { signature: getSignatureFromTransaction(signed), wire: getBase64EncodedWireTransaction(signed), lastValidBlockHeight };
}

/** Sends and polls. Once signed, a send that throws is `unknown`: it may still land. */
export async function sendDelivery(dealer: Dealer, delivery: SignedDelivery): Promise<DeliveryOutcome> {
  const rpc = dealer.client.solanaRpc;
  const { signature } = delivery;
  try {
    await rpc.sendTransaction(delivery.wire, { encoding: "base64", preflightCommitment: "confirmed" }).send();
  } catch (e) {
    return { kind: "unknown", signature, reason: `send threw after signing: ${e instanceof Error ? e.message : String(e)}` };
  }
  for (;;) {
    const { value } = await rpc.getSignatureStatuses([signature]).send();
    const status = value[0];
    if (status !== null && status !== undefined) {
      if (status.err !== null) return { kind: "failed", signature, error: JSON.stringify(status.err, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v)) };
      if (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized") return { kind: "landed", signature };
    }
    const height = await rpc.getBlockHeight({ commitment: "confirmed" }).send();
    if (height > delivery.lastValidBlockHeight) return { kind: "unknown", signature, reason: "blockhash expired with no status" };
    await new Promise((r) => setTimeout(r, STATUS_POLL_MS));
  }
}

