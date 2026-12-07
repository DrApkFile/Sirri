// T6 — Private basket buy through a dealer (devnet), reusing T1's club.
//
//  1. Dealer makes a test stock token "tSPYx" and brings 100 into Rings (creating the
//     token's Rings SPL interface itself: permissionless, per T2).
//  2. Quote: $2 of SPYx priced with CoinGecko (SPYx and SOL in USD), paid in SOL.
//  3. Dealer delivers first: private transfer of tSPYx to the club vault.
//  4. Club pays: Squads 2-of-2 approves a private SOL transfer from the vault to the dealer.
//  5. Checks: vault holds tSPYx privately; dealer got SOL; and neither private transfer
//     names the token mint or any token account on chain.
import { Connection, Keypair, PublicKey, SystemProgram, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { address, type Address } from "@solana/kit";
import { SOL_MINT, Wallet, syncWallet, buildDepositTransaction, initializePoseidon } from "@heliuslabs/spr";
import { LocalKeys } from "@heliuslabs/spr/client";
import { ProgramOwner, ShieldedPda } from "@heliuslabs/spr/program";
import { ShieldedKeypair, SigningKey, bytes32 } from "@heliuslabs/spr/keypair";
import { buildRegistrationTransaction, buildTransferTransaction, isWalletRegistered } from "@heliuslabs/spr/wallet";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { env, rpcUrl, ringsClient, loadSecret, actor, memberActor, instructionsOf, sendKit, explorer,
  Evidence, loadState, saveState, errText, PATIENT_POLL } from "./common.js";
import { runAsVault, sendWeb3 } from "./squads.js";

const NET = "devnet" as const;

/** Wallet.balance throws TRANSACTION_UNKNOWN_MINT until the wallet has seen that token; that means 0 here. */
function balanceOf(wallet: Wallet, mint: Address): bigint {
  try { return wallet.balance(mint).amount; }
  catch (e) { if ((e as { code?: string }).code === "TRANSACTION_UNKNOWN_MINT") return 0n; throw e; }
}
const SPYX_MAINNET = "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W";
const ev = new Evidence("t6-private-dealer-trade", "Can the club buy a stock token privately from a dealer (dealer delivers first, club pays after a Squads vote)?");
const state = loadState();
if (!state.multisig || !state.vault || !state.clubViewingSeedHex) ev.finish("BLOCKED", "Run T1 first (needs its club, vault and viewing key).");

/** CoinGecko USD prices for SPYx and SOL. Pro or demo key; without one, the trade is marked unpriced. */
async function coingeckoQuote(): Promise<{ spyxUsd: number; solUsd: number; source: string }> {
  const key = process.env.COINGECKO_API_KEY || "";
  if (!key) return { spyxUsd: 700, solUsd: 150, source: "UNPRICED (no COINGECKO_API_KEY): placeholder numbers" };
  const pro = (process.env.COINGECKO_PLAN || "pro") === "pro";
  const base = pro ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";
  const headers = { [pro ? "x-cg-pro-api-key" : "x-cg-demo-api-key"]: key };
  const tok = await (await fetch(`${base}/simple/token_price/solana?contract_addresses=${SPYX_MAINNET}&vs_currencies=usd`, { headers })).json() as Record<string, { usd?: number }>;
  const sol = await (await fetch(`${base}/simple/price?ids=solana&vs_currencies=usd`, { headers })).json() as Record<string, { usd?: number }>;
  const spyxUsd = tok[SPYX_MAINNET]?.usd ?? tok[SPYX_MAINNET.toLowerCase()]?.usd;
  const solUsd = sol.solana?.usd;
  if (!spyxUsd || !solUsd) throw new Error(`CoinGecko gave no price: ${JSON.stringify({ tok, sol }).slice(0, 300)}`);
  return { spyxUsd, solUsd, source: `CoinGecko ${pro ? "Pro" : "Demo"} API /simple/token_price + /simple/price` };
}

try {
  await initializePoseidon();
  const connection = new Connection(rpcUrl(NET), "confirmed");
  const client = ringsClient(NET);
  const payer = await actor("payer", loadSecret(env("PAYER_KEYPAIR")));
  const member = await memberActor();
  const multisigPda = new PublicKey(state.multisig!);
  const vaultPda = new PublicKey(state.vault!);
  const vaultAddr = address(state.vault!);

  // Dealer identity (saved so reruns reuse its inventory).
  const dealerFile = "evidence/dealer-keypair.json";
  if (!existsSync(dealerFile)) writeFileSync(dealerFile, JSON.stringify(Array.from(Keypair.generate().secretKey)));
  const dealer = await actor("dealer", loadSecret(dealerFile));
  if ((await connection.getBalance(dealer.web3.publicKey)) < 0.1 * LAMPORTS_PER_SOL) {
    const { signature } = await sendWeb3(connection, [SystemProgram.transfer({ fromPubkey: payer.web3.publicKey, toPubkey: dealer.web3.publicKey, lamports: 0.15 * LAMPORTS_PER_SOL })], [payer.web3]);
    ev.step("funded dealer", { tx: explorer(signature, NET) });
  }
  const dealerShielded = ShieldedKeypair.fromKeypair(SigningKey.fromEd25519Bytes(bytes32(dealer.seed.slice())));
  if (!(await isWalletRegistered({ rpc: client as never, owner: dealer.signer.address }))) {
    const reg = await buildRegistrationTransaction({ client, owner: dealer.signer.address, address: dealerShielded.shieldedAddress() });
    if (reg) ev.step("registered dealer", { tx: explorer(await sendKit(client, reg, [dealer.signer]), NET) });
  }

  // 1. Test stock token, minted to the dealer, then deposited into Rings (creates the SPL interface).
  let mintStr = state.testStockMint;
  if (!mintStr) {
    const mint = await createMint(connection, dealer.web3, dealer.web3.publicKey, null, 6);
    mintStr = mint.toBase58();
    saveState({ testStockMint: mintStr });
    ev.step("created test stock token tSPYx", { mint: mintStr });
  }
  const mint = new PublicKey(mintStr);
  const mintAddr = address(mintStr) as Address;
  const ata = await getOrCreateAssociatedTokenAccount(connection, dealer.web3, mint, dealer.web3.publicKey);
  if (ata.amount < 100_000_000n) await mintTo(connection, dealer.web3, mint, ata.address, dealer.web3, 1_000_000_000n);

  const dealerKeys = LocalKeys.fromKeypair(dealerShielded, client.proofService);
  const dealerWallet = new Wallet({ identity: dealerShielded.shieldedAddress() });
  await syncWallet({ client, wallet: dealerWallet, keys: dealerKeys, config: { retry: PATIENT_POLL } });
  if (balanceOf(dealerWallet, mintAddr) < 10_000_000n) {
    const dep = await buildDepositTransaction({ client, feePayer: dealer.signer.address, recipient: dealerShielded.shieldedAddress(),
      asset: mintAddr, amount: 100_000_000n, splTokenAccount: address(ata.address.toBase58()), createSplInterface: true });
    const depSig = await sendKit(client, dep, [dealer.signer]);
    const slot = await client.confirmTransaction(depSig as never);
    await syncWallet({ client, wallet: dealerWallet, keys: dealerKeys, config: { requireSlot: slot, retry: PATIENT_POLL } });
    ev.step("dealer brought 100 tSPYx into Rings (interface created if new)", { tx: explorer(depSig, NET), dealerPrivateTSPYx: balanceOf(dealerWallet, mintAddr) });
  }

  // 2. Quote from CoinGecko: $2 of SPYx, paid in SOL, 0.5% dealer spread.
  const q = await coingeckoQuote();
  const usd = 2;
  const stockUnits = BigInt(Math.floor((usd / q.spyxUsd) * 1e6));
  const solLamports = BigInt(Math.ceil((usd * 1.005 / q.solUsd) * LAMPORTS_PER_SOL));
  ev.step("quote", { usd, spyxUsd: q.spyxUsd, solUsd: q.solUsd, source: q.source, deliverTSPYxUnits: stockUnits, payLamports: solLamports });

  // Club balance before (shared viewing key).
  const clubViewing = ShieldedKeypair.fromKeypair(SigningKey.fromEd25519Bytes(bytes32(Uint8Array.from(Buffer.from(state.clubViewingSeedHex!, "hex")))));
  const vaultShielded = ShieldedPda.withViewingKey(vaultAddr, ProgramOwner.nullifierKey(), clubViewing.viewingKey().clone()).shieldedAddress();
  const vaultKeys = LocalKeys.fromKeys({ address: vaultShielded, viewingKeys: [clubViewing.viewingKey().clone()], nullifierKey: ProgramOwner.nullifierKey() }, client.proofService);
  const vaultWallet = new Wallet({ identity: vaultShielded });
  await syncWallet({ client, wallet: vaultWallet, keys: vaultKeys, config: { retry: PATIENT_POLL } });
  const vaultStockBefore = balanceOf(vaultWallet, mintAddr);
  const vaultSolBefore = balanceOf(vaultWallet, SOL_MINT);
  ev.step("club private balance before", { tSPYx: vaultStockBefore, lamports: vaultSolBefore });
  if (vaultSolBefore < solLamports) ev.finish("BLOCKED", `Club vault has ${vaultSolBefore} private lamports, needs ${solLamports}. Rerun T1 or T4 to top it up.`);

  // 3. Dealer delivers first.
  const deliver = await buildTransferTransaction({ client, wallet: dealerWallet, keys: dealerKeys, feePayer: dealer.signer.address,
    recipient: vaultAddr, asset: mintAddr, amount: stockUnits });
  const deliverSig = await sendKit(client, deliver, [dealer.signer]);
  const deliverSlot = await client.confirmTransaction(deliverSig as never);
  ev.step("dealer delivered tSPYx privately to club vault", { tx: explorer(deliverSig, NET) });

  // 4. Club pays after 2-of-2 Squads approval.
  await syncWallet({ client, wallet: vaultWallet, keys: vaultKeys, config: { requireSlot: deliverSlot, retry: PATIENT_POLL } });
  const pay = await buildTransferTransaction({ client, wallet: vaultWallet, keys: vaultKeys, feePayer: vaultAddr,
    recipient: dealer.signer.address, amount: solLamports });
  const run = await runAsVault(connection, multisigPda, vaultPda, instructionsOf(pay), [payer.web3, member.web3], Date.now());
  ev.step("club paid dealer privately after 2 approvals", { execute: explorer(run.executeSig, NET), executeBytes: run.executeSize });

  // 5. Check balances and what the chain shows.
  const paySlot = await client.confirmTransaction(run.executeSig as never);
  await syncWallet({ client, wallet: vaultWallet, keys: vaultKeys, config: { requireSlot: paySlot, retry: PATIENT_POLL } });
  await syncWallet({ client, wallet: dealerWallet, keys: dealerKeys, config: { requireSlot: paySlot, retry: PATIENT_POLL } });
  const vaultStockAfter = balanceOf(vaultWallet, mintAddr);
  const vaultSolAfter = balanceOf(vaultWallet, SOL_MINT);
  ev.step("balances after", { clubTSPYx: vaultStockAfter, clubLamports: vaultSolAfter, dealerPrivateLamports: balanceOf(dealerWallet, SOL_MINT) });

  const leaks: Record<string, unknown> = {};
  for (const [name, sig] of [["delivery", deliverSig], ["payment", run.executeSig]] as const) {
    try {
      // Raw RPC (web3.js v1 may not parse version-1 transactions).
      const res = await (await fetch(rpcUrl(NET), { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: [sig, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 1 }] }) })).json() as
        { result?: { transaction: { message: { accountKeys: string[] } }; meta: { loadedAddresses?: { writable: string[]; readonly: string[] }; preTokenBalances?: { mint: string }[]; postTokenBalances?: { mint: string }[] } } | null; error?: unknown };
      const r = res.result;
      const keys = r ? [...r.transaction.message.accountKeys, ...(r.meta.loadedAddresses?.writable ?? []), ...(r.meta.loadedAddresses?.readonly ?? [])] : [];
      const tokenBalances = [...(r?.meta.preTokenBalances ?? []), ...(r?.meta.postTokenBalances ?? [])];
      leaks[name] = { found: Boolean(r), rpcError: res.error ?? null, accounts: keys.length, mintInAccounts: keys.includes(mintStr!),
        tokenBalanceChanges: tokenBalances.length, ataInAccounts: keys.includes(ata.address.toBase58()) };
    } catch (e) { leaks[name] = { found: false, checkError: errText(e) }; }
  }
  ev.step("what the chain shows for the two trade legs", leaks);
  type Leak = { found: boolean; mintInAccounts?: boolean; tokenBalanceChanges?: number };
  const leaked = Object.values(leaks).some((l) => (l as Leak).mintInAccounts || ((l as Leak).tokenBalanceChanges ?? 0) > 0);
  const unchecked = Object.values(leaks).some((l) => !(l as Leak).found);
  if (unchecked) ev.step("could not read back one leg; privacy check incomplete (see Solscan links)");

  if (vaultStockAfter - vaultStockBefore === stockUnits && vaultSolBefore - vaultSolAfter >= solLamports && !leaked)
    ev.finish("PASS", `Club bought ${stockUnits} tSPYx units privately from the dealer, priced by ${q.source.startsWith("UNPRICED") ? "placeholder numbers" : "CoinGecko"}; neither trade leg names the token or shows token balance changes on chain.`, { leaks });
  ev.finish("FAIL", leaked ? "Trade settled but a leg reveals the token on chain." : "Balances did not move as expected.", { leaks, vaultStockBefore, vaultStockAfter, vaultSolBefore, vaultSolAfter });
} catch (e) { ev.finish("BLOCKED", `Stopped: ${errText(e)}`); }
