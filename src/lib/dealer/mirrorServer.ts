// On-demand test mirrors, the server side (D13). The registry of mirrors lives in the server
// store ("mirrors"); making one sends devnet transactions from the dealer, so it runs in the
// dealer's queue (`exclusive`) and saves each signature before sending. A second request for the
// same token gets the same mirror: the registry has one entry per real mint, and the devnet mint
// is derived from the dealer and the real mint, so even a lost registry write finds it again.
import "server-only";
import { z } from "zod";
import { Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction, type TransactionInstruction } from "@solana/web3.js";
import {
  MINT_SIZE,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createInitializeMint2Instruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
  unpackAccount,
} from "@solana/spl-token";
import { address, getBase64EncodedWireTransaction, getSignatureFromTransaction, signTransactionWithSigners } from "@solana/kit";
import { syncWallet } from "@heliuslabs/spr";
import { buildDepositTransaction } from "@heliuslabs/spr/wallet";
import bs58 from "bs58";
import { accept, refuse, type Result } from "@/core/errors";
import { checkBuyBar, type BuyBar } from "@/core/buyBar";
import type { PricePoint } from "@/core/nav";
import { cgRequest, priceSolanaMints } from "@/lib/coingecko/client";
import { infoPath, parsePools, poolsPath, POOLS_QUERY } from "@/lib/coingecko/market";
import { parseTokenIdentity, parseTrailInfo, type TokenIdentity } from "@/lib/coingecko/trail";
import { barInput } from "@/lib/trail/bar";
import { serverState, type Persisted } from "@/lib/store/persist";
import { balanceOf, PATIENT_POLL } from "@/lib/rings/vault";
import { pollSignature } from "@/lib/solana/confirm";
import { mirrorByMainnetMint, registerOnDemand, type MirrorAsset } from "./inventory";
import { MIRROR_LIMITS, decideClaim, type ClaimDecision, inventoryUnits, mirrorAssetOf, mirrorSymbol, type MirrorLimits, type MirrorRecord } from "./onDemand";
import { exclusive, getDealer, parseDealerSeed, type Dealer, type DealerConfig } from "./server";
import { barLimitsFor } from "./tokenPicks";

const Record_ = z.object({
  mainnetMint: z.string(),
  devnetMint: z.string(),
  seed: z.string().max(32),
  symbol: z.string(),
  name: z.string(),
  decimals: z.number().int().min(0).max(18),
  coingeckoId: z.string().nullable(),
  status: z.enum(["creating", "ready"]),
  claimedAtSec: z.number().int(),
  readyAtSec: z.number().int().optional(),
  signatures: z.object({ createAndMint: z.string().optional(), deposit: z.string().optional(), pendingDeposit: z.string().optional() }),
});
const Registry = z.object({ mirrors: z.record(z.string(), Record_) });

const registry = (): Promise<Persisted<z.infer<typeof Registry>>> => serverState("mirrors", Registry, () => ({ mirrors: {} }));

/** The ready on-demand mirrors, registered with the inventory so quotes and settlements know them. */
export async function serverMirrors(): Promise<readonly MirrorAsset[]> {
  const state = await (await registry()).read();
  const ready = Object.values(state.mirrors)
    .filter((r) => r.status === "ready")
    .sort((a, b) => a.claimedAtSec - b.claimedAtSec)
    .map(mirrorAssetOf);
  registerOnDemand(ready);
  return ready;
}

/** Seed for the devnet mint account: at most 32 characters, one per real mint. */
export const seedFor = (mainnetMint: string): string => `od-${mainnetMint.slice(0, 29)}`;

export interface BarReport {
  readonly bar: BuyBar;
  readonly identity: TokenIdentity | undefined;
  readonly price: PricePoint | undefined;
}

/** A bar read is kept this long: the Buy sheet checks every mirror each time it opens. */
const BAR_CACHE_MS = 10 * 60_000;
const barCache = new Map<string, { at: number; report: BarReport }>();

/** Sirri's bar for the real token, from CoinGecko, checked on the server (cached for 10 minutes; `fresh` skips the cache). */
export async function barForToken(mainnetMint: string, fresh = false): Promise<Result<BarReport>> {
  const hit = barCache.get(mainnetMint);
  if (!fresh && hit !== undefined && Date.now() - hit.at < BAR_CACHE_MS) return accept(hit.report);
  const read = await readBar(mainnetMint);
  if (read.ok) barCache.set(mainnetMint, { at: Date.now(), report: read.value });
  return read;
}

async function readBar(mainnetMint: string): Promise<Result<BarReport>> {
  const [info, pools, prices] = await Promise.all([cgRequest(infoPath(mainnetMint), new URLSearchParams()), cgRequest(poolsPath(mainnetMint), new URLSearchParams(POOLS_QUERY)), priceSolanaMints([mainnetMint])]);
  const json = (r: typeof info): unknown => {
    if (!r.ok || r.value.status !== 200) return undefined;
    try {
      return JSON.parse(r.value.body) as unknown;
    } catch {
      return undefined; // not JSON: the checks it feeds fail as "couldn't see"
    }
  };
  const infoJson = json(info);
  const p = prices.ok ? prices.value.get(mainnetMint) : undefined;
  const price = p?.kind === "priced" ? p : undefined;
  const bar = checkBuyBar(barInput(price, parsePools(json(pools), mainnetMint), parseTrailInfo(infoJson)), barLimitsFor(mainnetMint), Math.floor(Date.now() / 1000));
  return accept({ bar, identity: parseTokenIdentity(infoJson, mainnetMint), price });
}

export type EnsureOutcome = { readonly mirror: MirrorAsset; readonly made: boolean };

/**
 * The test mirror of `mainnetMint`, made now if it doesn't exist yet. Refuses unless the token
 * passes the bar, the rate limit allows a new one and the dealer has enough devnet SOL.
 */
export async function ensureMirror(mainnetMint: string, cfg: DealerConfig, limits: MirrorLimits = MIRROR_LIMITS): Promise<Result<EnsureOutcome>> {
  if (cfg.network !== "devnet") return refuse("MIRROR_MAINNET_ONLY", "test copies are only made on devnet");
  await serverMirrors();
  const known = mirrorByMainnetMint(mainnetMint);
  if (known !== undefined) return accept({ mirror: known, made: false });

  const report = await barForToken(mainnetMint, true); // fresh: the bar is checked again right before a mirror is made
  if (!report.ok) return report;
  const { bar, identity, price } = report.value;
  if (!bar.pass) return refuse("MIRROR_BAR_FAILED", bar.checks.filter((c) => c.result === "fail").map((c) => c.text).join(" "));
  if (identity === undefined || price === undefined) return refuse("MIRROR_BAR_FAILED", "CoinGecko didn't give the token's name, decimals and price");

  const seed = parseDealerSeed(cfg.secret);
  if (!seed.ok) return seed;
  const dealerKey = Keypair.fromSeed(seed.value);
  const mirrorSeed = seedFor(mainnetMint);
  const devnetMint = (await PublicKey.createWithSeed(dealerKey.publicKey, mirrorSeed, TOKEN_PROGRAM_ID)).toBase58();

  const dealerResult = getDealer(cfg);
  if (!dealerResult.ok) return dealerResult;
  const dealer = await dealerResult.value;
  const lamports = BigInt(await dealer.connection.getBalance(dealerKey.publicKey, "confirmed"));
  if (lamports < limits.minDealerLamports) return refuse("MIRROR_DEALER_LOW", `the dealer holds ${lamports} lamports on devnet; new test copies need ${limits.minDealerLamports}`);

  const store = await registry();
  const nowSec = Math.floor(Date.now() / 1000);
  const claim = await store.transact<ClaimDecision>((draft) => {
    const decision = decideClaim(draft, mainnetMint, nowSec, limits);
    if (decision.kind !== "claim") return { result: decision, write: false };
    const prior = draft.mirrors[mainnetMint];
    draft.mirrors[mainnetMint] = {
      mainnetMint,
      devnetMint,
      seed: mirrorSeed,
      symbol: mirrorSymbol(identity.symbol),
      name: identity.name,
      decimals: identity.decimals,
      coingeckoId: identity.coingeckoId,
      status: "creating",
      claimedAtSec: nowSec,
      signatures: prior?.signatures ?? {},
    };
    return { result: decision, write: true };
  });
  if (claim.kind === "ready") return accept({ mirror: mirrorAssetOf(claim.record), made: false });
  if (claim.kind === "busy") return refuse("MIRROR_BUSY", `being made since ${new Date(claim.sinceSec * 1000).toISOString()}`);
  if (claim.kind === "rate_limited") return refuse("MIRROR_RATE_LIMITED", `the limit per ${claim.check.window} is reached; try again in ${Math.ceil(claim.check.retryAfterSec / 60)} minutes`);

  const units = inventoryUnits(price.usd, identity.decimals, limits);
  if (units <= 0n) return refuse("MIRROR_BAR_FAILED", "the token's price is too high to stock a test copy");
  try {
    const record = await exclusive(() => make(dealer, dealerKey, store, mainnetMint, units));
    registerOnDemand([...(await serverMirrors())]);
    return accept({ mirror: mirrorAssetOf(record), made: true });
  } catch (e) {
    // The claim stays "creating"; after `claimTimeoutSec` a new request reads the chain and carries on.
    return refuse("MIRROR_NOT_MADE", e instanceof Error ? e.message : String(e));
  }
}

type Store = Awaited<ReturnType<typeof registry>>;

async function saveSignatures(store: Store, mainnetMint: string, change: (s: z.infer<typeof Record_>["signatures"]) => void): Promise<void> {
  await store.update((draft) => {
    const r = draft.mirrors[mainnetMint];
    if (r === undefined) throw new Error("the mirror's claim disappeared from the registry");
    change(r.signatures);
  });
}

async function sendWeb3(dealer: Dealer, key: Keypair, instructions: TransactionInstruction[]): Promise<{ signature: string; send: () => Promise<Awaited<ReturnType<typeof pollSignature>>> }> {
  const { blockhash, lastValidBlockHeight } = await dealer.connection.getLatestBlockhash("confirmed");
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: key.publicKey, recentBlockhash: blockhash, instructions }).compileToV0Message());
  tx.sign([key]);
  const signature = bs58.encode(tx.signatures[0]!);
  return {
    signature,
    send: async () => {
      try {
        await dealer.connection.sendRawTransaction(tx.serialize(), { preflightCommitment: "confirmed", maxRetries: 5 });
      } catch {
        // A send that throws may still land: the poll below reads the chain either way.
      }
      return pollSignature(dealer.connection, signature, lastValidBlockHeight);
    },
  };
}

/** Every step reads the chain first, so a retry after a crash never mints or deposits twice. */
async function make(dealer: Dealer, key: Keypair, store: Store, mainnetMint: string, units: bigint): Promise<MirrorRecord> {
  const record = (await store.read()).mirrors[mainnetMint];
  if (record === undefined) throw new Error("the mirror's claim disappeared from the registry");
  const mint = new PublicKey(record.devnetMint);
  const ata = getAssociatedTokenAddressSync(mint, key.publicKey);
  const sync = (requireSlot?: bigint) =>
    syncWallet({ client: dealer.client, wallet: dealer.wallet, keys: dealer.keys, config: { retry: PATIENT_POLL, ...(requireSlot === undefined ? {} : { requireSlot }) } });

  // 1. The mint (dealer as authority, the real token's decimals), the dealer's token account and its stock, in one transaction.
  if ((await dealer.connection.getAccountInfo(mint, "confirmed")) === null) {
    const rent = await dealer.connection.getMinimumBalanceForRentExemption(MINT_SIZE);
    const tx = await sendWeb3(dealer, key, [
      SystemProgram.createAccountWithSeed({ fromPubkey: key.publicKey, basePubkey: key.publicKey, seed: record.seed, newAccountPubkey: mint, lamports: rent, space: MINT_SIZE, programId: TOKEN_PROGRAM_ID }),
      createInitializeMint2Instruction(mint, record.decimals, key.publicKey, null),
      createAssociatedTokenAccountIdempotentInstruction(key.publicKey, ata, key.publicKey, mint),
      createMintToInstruction(mint, ata, key.publicKey, units),
    ]);
    await saveSignatures(store, mainnetMint, (s) => {
      s.createAndMint = tx.signature;
    });
    const sent = await tx.send();
    if (sent.kind !== "landed") throw new Error(`creating the mint: ${sent.kind} (${sent.signature})`);
  }

  // 2. Into Rings: the deposit also sets up the mint's private-token support.
  if (record.signatures.pendingDeposit !== undefined) {
    const st = (await dealer.connection.getSignatureStatuses([record.signatures.pendingDeposit], { searchTransactionHistory: true })).value[0];
    if (st === null || st === undefined) throw new Error(`deposit ${record.signatures.pendingDeposit} was sent and isn't on chain yet`);
    const pending = record.signatures.pendingDeposit;
    await saveSignatures(store, mainnetMint, (s) => {
      if (st.err === null) s.deposit = pending;
      delete s.pendingDeposit;
    });
    await sync(BigInt(st.slot));
  } else {
    await sync();
  }
  const held = balanceOf(dealer.wallet, address(mint.toBase58()));
  if (held === 0n) {
    const ataAcc = await dealer.connection.getAccountInfo(ata, "confirmed");
    const onHand = ataAcc === null ? 0n : unpackAccount(ata, ataAcc).amount;
    if (onHand === 0n) throw new Error("the dealer's public account of the test copy is empty");
    const tx = await buildDepositTransaction({
      client: dealer.client,
      feePayer: dealer.signer.address,
      recipient: dealer.wallet.identity,
      asset: address(mint.toBase58()),
      amount: onHand,
      splTokenAccount: address(ata.toBase58()),
      createSplInterface: true,
    });
    const { lastValidBlockHeight } = await dealer.connection.getLatestBlockhash("confirmed");
    const signed = await signTransactionWithSigners([dealer.signer], tx as Parameters<typeof signTransactionWithSigners>[1]);
    const signature = getSignatureFromTransaction(signed);
    await saveSignatures(store, mainnetMint, (s) => {
      s.pendingDeposit = signature;
    });
    try {
      await dealer.connection.sendRawTransaction(Buffer.from(getBase64EncodedWireTransaction(signed), "base64"), { preflightCommitment: "confirmed", maxRetries: 5 });
    } catch {
      // May still land: the poll reads the chain.
    }
    const sent = await pollSignature(dealer.connection, signature, lastValidBlockHeight);
    if (sent.kind === "unknown") throw new Error(`deposit ${signature} isn't confirmed yet`);
    await saveSignatures(store, mainnetMint, (s) => {
      delete s.pendingDeposit;
      if (sent.kind === "landed") s.deposit = signature;
    });
    if (sent.kind === "failed") throw new Error(`deposit failed (${signature}): ${sent.error}`);
    const st = (await dealer.connection.getSignatureStatuses([signature])).value[0];
    await sync(st?.slot === undefined ? undefined : BigInt(st.slot));
  }
  if (balanceOf(dealer.wallet, address(mint.toBase58())) === 0n) throw new Error("the dealer's private stock of the test copy reads as empty after the deposit");

  const readyAtSec = Math.floor(Date.now() / 1000);
  let ready: MirrorRecord | undefined;
  await store.update((draft) => {
    const r = draft.mirrors[mainnetMint];
    if (r === undefined) throw new Error("the mirror's claim disappeared from the registry");
    r.status = "ready";
    r.readyAtSec = readyAtSec;
    ready = { ...r, signatures: { ...r.signatures } };
  });
  if (ready === undefined) throw new Error("the registry didn't save the ready mirror");
  return ready;
}
