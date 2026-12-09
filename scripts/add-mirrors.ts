// Devnet test mirrors for the dealer (D6): for each mirror in inventory.ts made by this script,
// checks the real mainnet token and its CoinGecko price, creates the devnet mint (the dealer as
// mint authority, classic SPL Token, the mainnet token's decimals), mints the dealer's inventory
// and brings part of it into Rings (which creates the mint's private-token support if missing).
//   npm run mirror:add                 dry run: checks and prints, sends nothing
//   npm run mirror:add -- --addresses  prints each mirror's devnet mint address (for inventory.ts)
//   npm run mirror:add -- --run        sends what's missing
// Devnet only. Rerunnable: every step reads the chain first. A mirror whose mainnet token
// CoinGecko doesn't price (or whose coin id differs) is skipped, never stocked.
// Writes evidence/mirrors-devnet.json (addresses, signatures, the CoinGecko check). Never prints a key.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import {
  MINT_SIZE,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createInitializeMint2Instruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
  unpackAccount,
} from "@solana/spl-token";
import { address, createKeyPairSignerFromPrivateKeyBytes, getBase64EncodedWireTransaction, getSignatureFromTransaction, signTransactionWithSigners } from "@solana/kit";
import { Wallet, initializePoseidon, syncWallet } from "@heliuslabs/spr";
import { LocalKeys, SignedTeePolicy, SprClient } from "@heliuslabs/spr/client";
import { ShieldedKeypair, SigningKey, bytes32 } from "@heliuslabs/spr/keypair";
import { getSplAssetRegistryAddress } from "@heliuslabs/spr/addresses";
import { buildDepositTransaction } from "@heliuslabs/spr/wallet";
import bs58 from "bs58";
import { TEST_MIRRORS, mirrorSeed, type MirrorAsset } from "../src/lib/dealer/inventory";
import { balanceOf, PATIENT_POLL } from "../src/lib/rings/vault";
import { pollSignature, type SendOutcome } from "../src/lib/solana/confirm";

const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const EVIDENCE = "evidence/mirrors-devnet.json";
/** Whole tokens minted to the dealer's public account, and the part kept privately in Rings. */
const MINT_TOKENS = 1_000n;
const PRIVATE_TOKENS = 100n;
/** A CoinGecko price older than this doesn't count as priced. */
const PRICE_MAX_AGE_SEC = 3_600;

const args = process.argv.slice(2);
const run = args.includes("--run");
const fail: (why: string) => never = (why) => {
  console.error(`Refused: ${why}`);
  process.exit(2);
};

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
if (process.env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK !== "devnet") fail("NEXT_PUBLIC_SOLANA_RINGS_NETWORK must be devnet");
const heliusKey = process.env.HELIUS_API_KEY ?? fail("HELIUS_API_KEY is missing (.env.local)");
const cgKey = process.env.COINGECKO_API_KEY ?? fail("COINGECKO_API_KEY is missing (.env.local)");
const secret = z.array(z.number().int().min(0).max(255)).length(64).safeParse(JSON.parse(process.env.DEALER_SECRET ?? "null"));
if (!secret.success) fail("DEALER_SECRET must be a 64-number JSON array (.env.local)");
const dealerKey = Keypair.fromSecretKey(Uint8Array.from(secret.data));
const dealer = dealerKey.publicKey;

/** The mirror's devnet mint: an account derived from the dealer and the mirror's seed, so a rerun finds it. */
const mintOf = (_m: MirrorAsset, seed: string) => PublicKey.createWithSeed(dealer, seed, TOKEN_PROGRAM_ID);

const made = TEST_MIRRORS.flatMap((m) => {
  const seed = mirrorSeed(m);
  return seed === undefined ? [] : [{ m, seed }];
});
if (args.includes("--addresses")) {
  for (const { m, seed } of made) console.log(`${m.symbol.padEnd(8)} seed "${seed}" → ${(await mintOf(m, seed)).toBase58()}`);
  process.exit(0);
}

const rpcUrl = `https://devnet.helius-rpc.com/?api-key=${heliusKey}`;
const connection = new Connection(rpcUrl, "confirmed");
if ((await connection.getGenesisHash()) !== DEVNET_GENESIS) fail("the Helius endpoint isn't devnet");
const pro = process.env.COINGECKO_PLAN === "pro";
const cgBase = pro ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";
const cgHeaders = { [pro ? "x-cg-pro-api-key" : "x-cg-demo-api-key"]: cgKey };
const mainnet = new Connection(`https://mainnet.helius-rpc.com/?api-key=${heliusKey}`, "confirmed");

interface Check {
  readonly ok: boolean;
  readonly why?: string;
  readonly coingeckoName?: string;
  readonly coingeckoId?: string;
  readonly usd?: number;
  readonly priceUpdatedAt?: string;
  readonly mainnetDecimals?: number;
  readonly mainnetProgram?: string;
}

/** The real token: it exists on mainnet with these decimals, CoinGecko knows it under this coin id and prices it now. */
async function checkMainnet(m: MirrorAsset): Promise<Check> {
  const mint = m.pricedBy.mainnetMint;
  const acc = await mainnet.getParsedAccountInfo(new PublicKey(mint));
  const parsed = acc.value?.data;
  const decimals = parsed !== undefined && "parsed" in parsed ? (parsed.parsed as { info?: { decimals?: number } }).info?.decimals : undefined;
  const program = acc.value?.owner.toBase58();
  if (decimals === undefined) return { ok: false, why: "not a mint on mainnet" };
  const info = (await (await fetch(`${cgBase}/onchain/networks/solana/tokens/${mint}/info`, { headers: cgHeaders })).json()) as { data?: { attributes?: { name?: string; coingecko_coin_id?: string | null } } };
  const name = info.data?.attributes?.name;
  const coinId = info.data?.attributes?.coingecko_coin_id ?? undefined;
  const priceReply = (await (await fetch(`${cgBase}/simple/token_price/solana?contract_addresses=${mint}&vs_currencies=usd&include_last_updated_at=true`, { headers: cgHeaders })).json()) as Record<string, { usd?: number; last_updated_at?: number }>;
  const p = priceReply[mint] ?? priceReply[mint.toLowerCase()];
  const base = { coingeckoName: name, coingeckoId: coinId, mainnetDecimals: decimals, mainnetProgram: program };
  if (coinId !== m.coingeckoId) return { ok: false, why: `CoinGecko's coin id is ${String(coinId)}, inventory says ${m.coingeckoId}`, ...base };
  if (decimals !== m.decimals) return { ok: false, why: `mainnet has ${decimals} decimals, inventory says ${m.decimals}`, ...base };
  if (p?.usd === undefined || !(p.usd > 0) || p.last_updated_at === undefined) return { ok: false, why: "CoinGecko gives no price", ...base };
  const age = Math.floor(Date.now() / 1000) - p.last_updated_at;
  const at = new Date(p.last_updated_at * 1000).toISOString();
  if (age > PRICE_MAX_AGE_SEC) return { ok: false, why: `CoinGecko's price is ${age} s old`, usd: p.usd, priceUpdatedAt: at, ...base };
  return { ok: true, usd: p.usd, priceUpdatedAt: at, ...base };
}

async function sendWeb3(instructions: TransactionInstruction[]): Promise<SendOutcome> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: dealer, recentBlockhash: blockhash, instructions }).compileToV0Message());
  tx.sign([dealerKey]);
  const signature = bs58.encode(tx.signatures[0]!);
  try {
    await connection.sendRawTransaction(tx.serialize(), { preflightCommitment: "confirmed", maxRetries: 5 });
  } catch (e) {
    console.log(`   send threw (${e instanceof Error ? e.message : String(e)}); reading the chain`);
  }
  return pollSignature(connection, signature, lastValidBlockHeight);
}

// ---- evidence (public facts only) ----
const Evidence = z.object({
  mirrors: z.record(z.string(), z.object({ devnetMint: z.string(), signatures: z.record(z.string(), z.string()), pendingDeposit: z.string().optional() }).passthrough()),
}).passthrough();
const evidence: z.infer<typeof Evidence> = existsSync(EVIDENCE) ? Evidence.parse(JSON.parse(readFileSync(EVIDENCE, "utf8"))) : { mirrors: {} };
const saveEvidence = () =>
  writeFileSync(EVIDENCE, `${JSON.stringify({ ...evidence, test: "mirrors-devnet", class: "real (devnet)", network: "devnet", dealer: dealer.toBase58(), updatedAt: new Date().toISOString() }, null, 2)}\n`);

// ---- the dealer's private side ----
await initializePoseidon();
const client = new SprClient({ solanaRpcUrl: rpcUrl, proofDataSource: "prover", proverTee: SignedTeePolicy.forNetwork("devnet") });
const signer = await createKeyPairSignerFromPrivateKeyBytes(Uint8Array.from(secret.data.slice(0, 32)));
const shielded = ShieldedKeypair.fromKeypair(SigningKey.fromEd25519Bytes(bytes32(Uint8Array.from(secret.data.slice(0, 32)))));
const keys = LocalKeys.fromKeypair(shielded, client.proofService);
const wallet = new Wallet({ identity: shielded.shieldedAddress() });
const sync = (requireSlot?: bigint) => syncWallet({ client, wallet, keys, config: { retry: PATIENT_POLL, ...(requireSlot === undefined ? {} : { requireSlot }) } });
await sync();

console.log(`mirror:add ${run ? "RUN" : "dry run (nothing is sent)"} · devnet (genesis checked) · dealer ${dealer.toBase58()} · public ${(await connection.getBalance(dealer)) / 1e9} SOL`);
let problems = 0;
for (const { m, seed } of made) {
  const mint = await mintOf(m, seed);
  console.log(`\n${m.symbol} (${m.realName}), devnet mint ${mint.toBase58()}`);
  if (mint.toBase58() !== m.devnetMint) fail(`inventory.ts says ${m.devnetMint}; the dealer's seed "${seed}" gives ${mint.toBase58()} (another DEALER_SECRET?)`);
  const check = await checkMainnet(m);
  const rec = (evidence.mirrors[m.symbol] ??= { devnetMint: mint.toBase58(), signatures: {} });
  Object.assign(rec, { mainnetMint: m.pricedBy.mainnetMint, coingeckoCheck: { at: new Date().toISOString(), ...check } });
  console.log(`   mainnet ${m.pricedBy.mainnetMint}: ${check.ok ? `CoinGecko "${String(check.coingeckoName)}" (${String(check.coingeckoId)}) $${String(check.usd)} at ${String(check.priceUpdatedAt)}, ${String(check.mainnetDecimals)} decimals` : `SKIPPED: ${String(check.why)}`}`);
  if (!check.ok) {
    problems += 1;
    continue;
  }

  // 1. The mint, the dealer's token account and its public inventory, in one transaction.
  const ata = getAssociatedTokenAddressSync(mint, dealer);
  const exists = (await connection.getAccountInfo(mint, "confirmed")) !== null;
  if (!exists) {
    console.log(`   mint missing: create it (dealer authority, ${m.decimals} decimals), mint ${MINT_TOKENS} to the dealer`);
    if (run) {
      const lamports = await connection.getMinimumBalanceForRentExemption(MINT_SIZE);
      const sent = await sendWeb3([
        SystemProgram.createAccountWithSeed({ fromPubkey: dealer, basePubkey: dealer, seed, newAccountPubkey: mint, lamports, space: MINT_SIZE, programId: TOKEN_PROGRAM_ID }),
        createInitializeMint2Instruction(mint, m.decimals, dealer, null),
        createAssociatedTokenAccountIdempotentInstruction(dealer, ata, dealer, mint),
        createMintToInstruction(mint, ata, dealer, MINT_TOKENS * 10n ** BigInt(m.decimals)),
      ]);
      if (sent.kind !== "landed") fail(`creating ${m.symbol}: ${sent.kind} (${sent.signature})${sent.kind === "failed" ? `: ${sent.error}` : ""}. Rerun: the chain is read first.`);
      rec.signatures.createAndMint = sent.signature;
      saveEvidence();
      console.log(`   created: https://solscan.io/tx/${sent.signature}?cluster=devnet`);
    }
  }

  // 2. Part of it into Rings: the deposit also creates the mint's private-token support when missing.
  const registry = await getSplAssetRegistryAddress(address(mint.toBase58()) as never);
  const supported = (await connection.getAccountInfo(new PublicKey(registry), "confirmed")) !== null;
  const want = PRIVATE_TOKENS * 10n ** BigInt(m.decimals);
  if (rec.pendingDeposit !== undefined) {
    const st = (await connection.getSignatureStatuses([rec.pendingDeposit], { searchTransactionHistory: true })).value[0];
    if (st === null || st === undefined) fail(`${m.symbol}: deposit ${rec.pendingDeposit} was sent earlier and isn't on chain yet. Check Solscan; remove pendingDeposit from ${EVIDENCE} once it's known to have failed.`);
    if (st.err === null) rec.signatures.deposit = rec.pendingDeposit;
    delete rec.pendingDeposit;
    saveEvidence();
    await sync(BigInt(st.slot));
  }
  const have = balanceOf(wallet, address(mint.toBase58()));
  console.log(`   Rings support ${supported ? "exists" : "missing (the deposit creates it)"}; dealer holds ${have} base units privately`);
  if (have >= want) continue;
  if (!exists && !run) {
    console.log(`   would deposit ${PRIVATE_TOKENS} ${m.symbol} into Rings`);
    continue;
  }
  const ataAcc = await connection.getAccountInfo(ata, "confirmed");
  const ataAmount = ataAcc === null ? 0n : unpackAccount(ata, ataAcc).amount;
  const amount = want - have;
  if (ataAmount < amount) fail(`${m.symbol}: the dealer's public account holds ${ataAmount}, needs ${amount}`);
  console.log(`   deposit ${amount} base units into Rings`);
  if (!run) continue;
  const tx = await buildDepositTransaction({ client, feePayer: signer.address, recipient: shielded.shieldedAddress(), asset: address(mint.toBase58()), amount, splTokenAccount: address(ata.toBase58()), createSplInterface: true });
  const { lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const signed = await signTransactionWithSigners([signer], tx as Parameters<typeof signTransactionWithSigners>[1]);
  const signature = getSignatureFromTransaction(signed);
  rec.pendingDeposit = signature; // kept before sending: a rerun reads the chain instead of depositing twice
  saveEvidence();
  try {
    await connection.sendRawTransaction(Buffer.from(getBase64EncodedWireTransaction(signed), "base64"), { preflightCommitment: "confirmed", maxRetries: 5 });
  } catch (e) {
    console.log(`   send threw (${e instanceof Error ? e.message : String(e)}); reading the chain`);
  }
  const sent = await pollSignature(connection, signature, lastValidBlockHeight);
  if (sent.kind === "unknown") fail(`${m.symbol}: deposit ${signature} not confirmed; rerun reads the chain first`);
  delete rec.pendingDeposit;
  if (sent.kind === "failed") {
    saveEvidence();
    fail(`${m.symbol}: deposit failed (${signature}): ${sent.error}`);
  }
  rec.signatures.deposit = signature;
  saveEvidence();
  const st = (await connection.getSignatureStatuses([signature])).value[0];
  await sync(st?.slot === undefined ? undefined : BigInt(st.slot));
  console.log(`   deposited: https://solscan.io/tx/${signature}?cluster=devnet; dealer now holds ${balanceOf(wallet, address(mint.toBase58()))} privately`);
}
if (run) saveEvidence();
console.log(problems === 0 ? "\nAll mirrors checked." : `\n${problems} mirror(s) skipped (see above).`);
if (!run) console.log("Dry run: nothing was sent. Add --run to send.");
process.exit(0);
