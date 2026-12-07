// T1 — Can a Squads club vault own a private (Rings) balance and spend it only with
// the members' approval? Also measures proof staleness across a slow approval.
//
// Flow (devnet): 2-of-2 Squads club → vault registers its private address (signed via Squads)
// → payer deposits SOL into the vault's private address → vault pays a member privately
// (SDK builds the transfer, Squads executes it as the vault) → both balances checked.
import { Connection, PublicKey, SystemProgram, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { address } from "@solana/kit";
import { SOL_MINT, Wallet, syncWallet, buildDepositTransaction, initializePoseidon } from "@heliuslabs/spr";
import { LocalKeys } from "@heliuslabs/spr/client";
import { ProgramOwner, ShieldedPda } from "@heliuslabs/spr/program";
import { ShieldedKeypair, SigningKey, bytes32 } from "@heliuslabs/spr/keypair";
import { buildRegistrationTransaction, buildTransferTransaction } from "@heliuslabs/spr/wallet";
import { env, rpcUrl, ringsClient, loadSecret, actor, memberActor, instructionsOf, sendKit, explorer,
  Evidence, saveState, errText, PATIENT_POLL } from "./common.js";
import { createClub, runAsVault, sendWeb3 } from "./squads.js";

const NET = "devnet" as const;
const DELAY_MS = Number(process.env.APPROVAL_DELAY_SECONDS || "0") * 1000;
const ev = new Evidence("t1-vault-private-treasury",
  "Can a Squads vault own a Rings private balance, receive into it, and pay out only after member approval?");

try {
  // The SDK hashes keys with Poseidon (WASM); load it once before deriving any private address.
  await initializePoseidon();
  const connection = new Connection(rpcUrl(NET), "confirmed");
  const client = ringsClient(NET);
  const payer = await actor("payer", loadSecret(env("PAYER_KEYPAIR")));
  const member = await memberActor();
  const payerSol = (await connection.getBalance(payer.web3.publicKey)) / LAMPORTS_PER_SOL;
  ev.step("payer devnet SOL", { address: payer.web3.publicKey.toBase58(), sol: payerSol });
  if (payerSol < 0.2) ev.finish("BLOCKED", `Payer has only ${payerSol} devnet SOL (each run needs ~0.15). Top up ${payer.web3.publicKey.toBase58()} at faucet.solana.com (Devnet) and rerun.`);

  // Fund the member so it can approve (fees only).
  const memberBal = await connection.getBalance(member.web3.publicKey);
  if (memberBal < 0.02 * LAMPORTS_PER_SOL) {
    const { signature } = await sendWeb3(connection, [SystemProgram.transfer({ fromPubkey: payer.web3.publicKey, toPubkey: member.web3.publicKey, lamports: 0.05 * LAMPORTS_PER_SOL })], [payer.web3]);
    ev.step("funded member", { tx: explorer(signature, NET) });
  }

  // 1. Club: 2-of-2 Squads multisig.
  const club = await createClub(connection, payer.web3, [payer.web3.publicKey, member.web3.publicKey], 2);
  ev.step("created Squads club (2-of-2)", { multisig: club.multisigPda.toBase58(), vault: club.vaultPda.toBase58(), tx: explorer(club.signature, NET) });
  const { signature: fundVault } = await sendWeb3(connection, [SystemProgram.transfer({ fromPubkey: payer.web3.publicKey, toPubkey: club.vaultPda, lamports: 0.05 * LAMPORTS_PER_SOL })], [payer.web3]);
  ev.step("funded vault for pool fees and rent", { tx: explorer(fundVault, NET) });

  // 2. The vault's private identity: PDA owner + a club viewing key the members share.
  // Devnet test only: the club viewing key comes from a saved seed so T4 can read the vault later.
  const clubSeed = crypto.getRandomValues(new Uint8Array(32));
  const clubViewing = ShieldedKeypair.fromKeypair(SigningKey.fromEd25519Bytes(bytes32(clubSeed.slice())));
  saveState({ multisig: club.multisigPda.toBase58(), vault: club.vaultPda.toBase58(), clubViewingSeedHex: Buffer.from(clubSeed).toString("hex") });
  const vaultAddr = address(club.vaultPda.toBase58());
  const pdaOwner = new ProgramOwner(vaultAddr);
  const shieldedPda = ShieldedPda.withViewingKey(vaultAddr, ProgramOwner.nullifierKey(), clubViewing.viewingKey().clone());
  const vaultShielded = shieldedPda.shieldedAddress();
  ev.step("derived vault private address", { ownerHash: Buffer.from(pdaOwner.ownerHash()).toString("hex").slice(0, 16) + "…" });

  // 3. Register the vault in the Rings user registry — the vault must sign, so it goes through Squads.
  try {
    const reg = await buildRegistrationTransaction({ client, owner: vaultAddr, address: vaultShielded, payer: vaultAddr });
    if (reg) {
      const run = await runAsVault(connection, club.multisigPda, club.vaultPda, instructionsOf(reg), [payer.web3, member.web3], Date.now());
      ev.step("registered vault via Squads", { createPath: run.createPath, execute: explorer(run.executeSig, NET), executeBytes: run.executeSize });
      saveState({ vaultRegistered: "yes" });
    }
  } catch (e) { ev.step("vault registration via Squads FAILED (T4 will be blocked)", { error: errText(e) }); }

  // 4. Deposit into the vault's private balance (public leg: payer, SOL, amount).
  const deposit = await buildDepositTransaction({ client, feePayer: payer.signer.address, recipient: vaultShielded, amount: 20_000_000n });
  const depositSig = await sendKit(client, deposit, [payer.signer]);
  const depositSlot = await client.confirmTransaction(depositSig as never);
  ev.step("deposited 0.02 SOL into vault private balance", { tx: explorer(depositSig, NET) });

  // 5a. Control: can an ordinary (Ed25519) private wallet sync at this slot? Separates indexer lag from PDA problems.
  const payerShielded = ShieldedKeypair.fromKeypair(SigningKey.fromEd25519Bytes(bytes32(payer.seed.slice())));
  try {
    const t0 = Date.now();
    await syncWallet({ client, wallet: new Wallet({ identity: payerShielded.shieldedAddress() }),
      keys: LocalKeys.fromKeypair(payerShielded, client.proofService), config: { requireSlot: depositSlot, retry: PATIENT_POLL } });
    ev.step("control: ordinary wallet sync OK", { seconds: Math.round((Date.now() - t0) / 1000) });
  } catch (e) { ev.step("control: ordinary wallet sync FAILED too (indexer/infra, not the vault)", { error: errText(e) }); }

  // 5b. Members read the vault balance with the shared viewing key.
  const vaultKeys = LocalKeys.fromKeys({ address: vaultShielded, viewingKeys: [clubViewing.viewingKey().clone()], nullifierKey: ProgramOwner.nullifierKey() }, client.proofService);
  const vaultWallet = new Wallet({ identity: vaultShielded });
  const t1s = Date.now();
  try {
    await syncWallet({ client, wallet: vaultWallet, keys: vaultKeys, config: { requireSlot: depositSlot, retry: PATIENT_POLL } });
  } catch (e) {
    ev.finish("BLOCKED", "Reading the vault's private balance failed; see error chain.", { stage: "vault sync", error: errText(e), secondsWaited: Math.round((Date.now() - t1s) / 1000) });
  }
  const before = vaultWallet.balance(SOL_MINT).amount;
  ev.step("vault private balance (decrypted by members)", { lamports: before });
  if (before < 20_000_000n) ev.finish("FAIL", "Deposit landed but the vault's private balance did not show it: PDA-owned notes are not discoverable with the shared viewing key.", { before });

  // 6. Member's own private account (Ed25519), registered so it can be paid.
  const memberKeys = ShieldedKeypair.fromKeypair(SigningKey.fromEd25519Bytes(bytes32(member.seed)));
  const memberReg = await buildRegistrationTransaction({ client, owner: member.signer.address, address: memberKeys.shieldedAddress() });
  if (memberReg) { const s = await sendKit(client, memberReg, [member.signer]); ev.step("registered member", { tx: explorer(s, NET) }); }

  // 7. Vault pays the member privately: SDK builds it, Squads executes it as the vault.
  const builtAt = Date.now();
  const transfer = await buildTransferTransaction({ client, wallet: vaultWallet, keys: vaultKeys,
    feePayer: vaultAddr, recipient: member.signer.address, amount: 5_000_000n });
  const ixs = instructionsOf(transfer);
  ev.step("built private transfer (proof made)", { instructions: ixs.length, dataBytes: ixs.map((i) => i.data.length),
    vaultIsSigner: ixs.some((i) => i.keys.some((k) => k.isSigner && k.pubkey.equals(club.vaultPda))) });
  const run = await runAsVault(connection, club.multisigPda, club.vaultPda, ixs, [payer.web3, member.web3], builtAt, DELAY_MS);
  ev.step("executed via Squads after 2 approvals", { createPath: run.createPath, createTxs: run.createSigs.length,
    messageBytes: run.messageBytes, executeBytes: run.executeSize, secondsFromProofToExecute: run.secondsBetweenBuildAndExecute,
    execute: explorer(run.executeSig, NET) });

  // 8. Check both sides.
  const execSlot = await client.confirmTransaction(run.executeSig as never);
  await syncWallet({ client, wallet: vaultWallet, keys: vaultKeys, config: { requireSlot: execSlot, retry: PATIENT_POLL } });
  const memberWallet = new Wallet({ identity: memberKeys.shieldedAddress() });
  await syncWallet({ client, wallet: memberWallet, keys: LocalKeys.fromKeypair(memberKeys, client.proofService), config: { requireSlot: execSlot, retry: PATIENT_POLL } });
  const after = vaultWallet.balance(SOL_MINT).amount;
  const got = memberWallet.balance(SOL_MINT).amount;
  ev.step("balances after", { vaultLamports: after, memberLamports: got });
  if (got >= 5_000_000n && after < before)
    ev.finish("PASS", `A Squads vault held a private balance and paid a member privately after 2-of-2 approval (${run.secondsBetweenBuildAndExecute}s from proof to execute, ${run.createPath} create path).`, { secondsFromProofToExecute: run.secondsBetweenBuildAndExecute });
  ev.finish("FAIL", "Squads execute landed but balances did not move as expected.", { before, after, got });
} catch (e) {
  const msg = errText(e);
  const stale = /root|stale|expired|merkle/i.test(msg);
  ev.finish(stale ? "FAIL" : "BLOCKED", stale ? `Likely proof staleness across the approval gap: ${msg}` : `Stopped: ${msg}`);
}
