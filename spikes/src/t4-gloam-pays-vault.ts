// T4 — Can a member pay the club privately from Gloam? (needs T1's vault, registered)
// Gloam's paySolanaPrivately takes a Solana address and looks up its Rings registry record,
// so the vault must be registered (T1 does that through Squads).
import { address } from "@solana/kit";
import { SOL_MINT, Wallet, syncWallet, initializePoseidon } from "@heliuslabs/spr";
import { LocalKeys } from "@heliuslabs/spr/client";
import { ProgramOwner, ShieldedPda } from "@heliuslabs/spr/program";
import { ShieldedKeypair, SigningKey, bytes32 } from "@heliuslabs/spr/keypair";
import { openSolanaAccount, solanaKeypairWallet, registerSolanaAccount, addToSolanaPrivate,
  paySolanaPrivately, isSolanaAccountRegistered, solanaBalances } from "@gloamtrade/sdk/solana";
import { env, ringsClient, rpcUrl, loadSecret, actor, explorer, Evidence, loadState, errText, PATIENT_POLL } from "./common.js";
import { Connection, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { solanaRelayStatus } from "@gloamtrade/sdk/solana";
import { isWalletRegistered } from "@heliuslabs/spr/wallet";

const NET = "devnet" as const;
const ev = new Evidence("t4-gloam-pays-vault", "Can a member pay the club vault privately from a Gloam account?");
const state = loadState();
if (!state.vault || !state.clubViewingSeedHex) ev.finish("BLOCKED", "Run T1 first (needs its vault and club viewing key).");
if (state.vaultRegistered !== "yes") ev.finish("BLOCKED", "T1 has not registered the vault yet (it stopped before that step). Rerun T1 until it reaches 'registered vault via Squads', then T4.");

try {
  await initializePoseidon();
  const payer = await actor("payer", loadSecret(env("PAYER_KEYPAIR")));
  const conn = new Connection(rpcUrl(NET), "confirmed");
  const payerSol = (await conn.getBalance(payer.web3.publicKey)) / LAMPORTS_PER_SOL;
  ev.step("payer devnet SOL", { address: payer.web3.publicKey.toBase58(), sol: payerSol });
  if (payerSol < 0.05) ev.finish("BLOCKED", `Payer has only ${payerSol} devnet SOL. Top up ${payer.web3.publicKey.toBase58()} at faucet.solana.com (Devnet) and rerun.`);
  const gloamBase = process.env.GLOAM_BASE_URL || undefined;
  const relay = await solanaRelayStatus({ network: NET, ...(gloamBase ? { baseUrl: gloamBase } : {}) });
  ev.step("Gloam relay status", { ...(relay as unknown as Record<string, unknown>), baseUrl: gloamBase ?? "https://www.gloam.trade (default)" });
  if (relay.network !== NET) ev.finish("BLOCKED", `Gloam's hosted service serves ${relay.network}, not ${NET}: the SDK only uses devnet when baseUrl points at a server that serves devnet. This test needs either a Gloam devnet server (set GLOAM_BASE_URL) or a tiny real run on mainnet.`);
  const account = await openSolanaAccount({ wallet: await solanaKeypairWallet(loadSecret(env("PAYER_KEYPAIR"))), network: NET, ...(gloamBase ? { baseUrl: gloamBase } : {}) });
  ev.step("opened payer's Gloam private account", { address: account.address });
  const viaGloam = await isSolanaAccountRegistered(account, state.vault);
  const viaHelius = await isWalletRegistered({ rpc: ringsClient(NET) as never, owner: address(state.vault!) });
  ev.step("vault registry record", { viaHeliusRpc: viaHelius, viaGloamConnection: viaGloam });
  if (!viaHelius) ev.finish("FAIL", "The vault has no Rings registry record on devnet (checked via Helius RPC), so it cannot be paid by address.");
  if (!viaGloam) ev.step("Gloam's connection doesn't see the record yet; trying the payment anyway");

  const stage = async <T>(name: string, fn: () => Promise<T>): Promise<T> => {
    try { return await fn(); } catch (e) { return ev.finish("BLOCKED", `Failed at: ${name}`, { stage: name, error: errText(e) }); }
  };
  const alreadyRegistered = await stage("check payer's Gloam registration", () => isSolanaAccountRegistered(account));
  if (!alreadyRegistered) { await stage("register payer's Gloam account (Gloam relay pays)", () => registerSolanaAccount(account)); ev.step("registered payer's Gloam account"); }
  const bal = await stage("read Gloam private balance", () => solanaBalances(account));
  ev.step("payer Gloam private balance", { lamports: bal.sol ?? 0n });
  if ((bal.sol ?? 0n) < 5_000_000n) {
    const add = await stage("add 0.01 SOL to Gloam (payer wallet pays fee)", () => addToSolanaPrivate(account, { asset: "SOL", amount: 10_000_000n }));
    ev.step("added 0.01 SOL to Gloam private balance", { state: add.state, tx: explorer(add.signature, NET) });
  }
  const pay = await stage("pay vault privately (Gloam relay pays fee)", () => paySolanaPrivately(account, { to: state.vault!, asset: "SOL", amount: 3_000_000n }));
  ev.step("paid vault privately via Gloam", { state: pay.state, tx: explorer(pay.signature, NET) });

  const client = ringsClient(NET);
  const seed = Uint8Array.from(Buffer.from(state.clubViewingSeedHex!, "hex"));
  const clubViewing = ShieldedKeypair.fromKeypair(SigningKey.fromEd25519Bytes(bytes32(seed)));
  const vaultAddr = address(state.vault!);
  const shielded = ShieldedPda.withViewingKey(vaultAddr, ProgramOwner.nullifierKey(), clubViewing.viewingKey().clone()).shieldedAddress();
  const wallet = new Wallet({ identity: shielded });
  const slot = await client.confirmTransaction(pay.signature as never);
  await syncWallet({ client, wallet, keys: LocalKeys.fromKeys({ address: shielded, viewingKeys: [clubViewing.viewingKey().clone()], nullifierKey: ProgramOwner.nullifierKey() }, client.proofService), config: { requireSlot: slot, retry: PATIENT_POLL } });
  const history = wallet.balance(SOL_MINT).amount;
  ev.step("vault private balance after Gloam payment", { lamports: history });
  if (pay.state === "landed") ev.finish("PASS", "A member paid the Squads club vault privately from Gloam (amount hidden; payer and vault visible).", { vaultLamports: history });
  ev.finish("FAIL", `Gloam payment did not land (${pay.state}).`);
} catch (e) { ev.finish("BLOCKED", `Stopped: ${errText(e)}`); }
