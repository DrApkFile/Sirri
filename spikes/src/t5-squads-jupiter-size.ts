// T5 — Can the club vault buy a basket token through Jupiter inside Squads, within
// Solana's size limits? Read-only on mainnet: gets a real Jupiter route for the vault,
// wraps it in a Squads vault transaction, and measures the create and execute sizes.
// Nothing is sent. (Jupiter has no devnet liquidity, so the real buy demo must be mainnet.)
import * as multisig from "@sqds/multisig";
import { Connection, Keypair, PublicKey, TransactionInstruction, TransactionMessage, AddressLookupTableAccount, ComputeBudgetProgram } from "@solana/web3.js";
import { rpcUrl, Evidence, errText } from "./common.js";
import { sizeOf } from "./squads.js";

const ev = new Evidence("t5-squads-jupiter-size", "Does a Jupiter buy (USDC→SPYx) fit through a Squads vault transaction?");
const JUP = process.env.JUPITER_API || "https://lite-api.jup.ag/swap/v1";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const OUT = process.env.T5_OUTPUT_MINT || "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W"; // SPYx

type JupIx = { programId: string; accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[]; data: string };
const toIx = (i: JupIx) => new TransactionInstruction({ programId: new PublicKey(i.programId),
  keys: i.accounts.map((a) => ({ pubkey: new PublicKey(a.pubkey), isSigner: a.isSigner, isWritable: a.isWritable })), data: Buffer.from(i.data, "base64") });

try {
  const connection = new Connection(rpcUrl("mainnet"), "confirmed");
  const [multisigPda] = multisig.getMultisigPda({ createKey: Keypair.generate().publicKey });
  const [vaultPda] = multisig.getVaultPda({ multisigPda, index: 0 });
  const member = Keypair.generate().publicKey;

  const results: Record<string, unknown> = {};
  for (const maxAccounts of [64, 30, 20]) {
    const quote = await (await fetch(`${JUP}/quote?inputMint=${USDC}&outputMint=${OUT}&amount=10000000&slippageBps=100&maxAccounts=${maxAccounts}`)).json() as Record<string, unknown>;
    if (!quote.routePlan) { results[maxAccounts] = { error: JSON.stringify(quote).slice(0, 200) }; continue; }
    const si = await (await fetch(`${JUP}/swap-instructions`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ quoteResponse: quote, userPublicKey: vaultPda.toBase58(), wrapAndUnwrapSol: false, useSharedAccounts: true }) })).json() as Record<string, unknown>;
    if (si.error) { results[maxAccounts] = { error: si.error }; continue; }
    const ixs = [...((si.setupInstructions as JupIx[]) ?? []), si.swapInstruction as JupIx, ...(si.cleanupInstruction ? [si.cleanupInstruction as JupIx] : [])].map(toIx);
    const lutKeys = (si.addressLookupTableAddresses as string[]) ?? [];
    const luts: AddressLookupTableAccount[] = [];
    for (const k of lutKeys) { const r = await connection.getAddressLookupTable(new PublicKey(k)); if (r.value) luts.push(r.value); }
    const message = new TransactionMessage({ payerKey: vaultPda, recentBlockhash: PublicKey.default.toBase58(), instructions: ixs });
    const msgBytes = multisig.utils.transactionMessageToMultisigTransactionMessageBytes({ message, addressLookupTableAccounts: luts, vaultPda }).length;
    const createIx = multisig.instructions.vaultTransactionCreate({ multisigPda, transactionIndex: 1n, creator: member, vaultIndex: 0,
      ephemeralSigners: 0, transactionMessage: message, addressLookupTableAccounts: luts });
    const createSize = sizeOf(member, [createIx], 1);
    // Execute passes every account of the inner message (+ LUTs) — approximate by account count.
    const uniqueAccounts = new Set(ixs.flatMap((i) => [i.programId.toBase58(), ...i.keys.map((k) => k.pubkey.toBase58())])).size;
    const lutCovered = new Set(luts.flatMap((l) => l.state.addresses.map((a) => a.toBase58())));
    const notInLut = [...new Set(ixs.flatMap((i) => i.keys.map((k) => k.pubkey.toBase58())))].filter((a) => !lutCovered.has(a)).length;
    const execEstimate = 1 + 64 + 3 + 32 * (6 + notInLut) + 1 + luts.length * 34 + 40 + 20; // header+sig, static keys, LUT refs, ix data
    results[maxAccounts] = { route: (quote.routePlan as { swapInfo: { label: string } }[]).map((r) => r.swapInfo.label), outAmount: quote.outAmount,
      innerMessageBytes: msgBytes, createTxBytes: createSize, createFitsOneTx: createSize <= 1232, uniqueAccounts, accountsNotInLuts: notInLut,
      executeTxBytesEstimate: execEstimate, executeFits: execEstimate <= 1232, luts: luts.length };
    ev.step(`maxAccounts=${maxAccounts}`, results[maxAccounts] as Record<string, unknown>);
  }
  void ComputeBudgetProgram;
  const ok = Object.values(results).some((r) => (r as { executeFits?: boolean }).executeFits);
  const createOk = Object.values(results).some((r) => (r as { createFitsOneTx?: boolean }).createFitsOneTx);
  if (ok) ev.finish("PASS", `A Jupiter USDC→SPYx route fits a Squads execute${createOk ? " and a single create transaction" : " (create needs the transaction-buffer path, which squads.ts already handles)"}.`, { results });
  ev.finish("FAIL", "No Jupiter route kept the Squads execute under 1,232 bytes; try fewer route accounts or a direct pool.", { results });
} catch (e) { ev.finish("BLOCKED", `Stopped: ${errText(e)}`); }
