// Records the read-only demo club (task 11) as src/lib/demo/demo-club.json: what a member of a
// devnet test club sees right now, its holdings and checked shares, without the club key.
//   npm run demo:snapshot -- "<invite link>" [--base-url https://sirri-ivory.vercel.app]
// Quote the link: its #fragment holds the club key. The key is used here in memory only (vault
// read, opening the share records) and zeroed afterwards; the file it writes can't hold one
// (its schema refuses any field it doesn't name). Refuses if the shares don't check out or a
// cash-out is still open. Read-only on chain: nothing signed or sent.
import { existsSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { z } from "zod";
import * as multisig from "@sqds/multisig";
import { Connection, PublicKey } from "@solana/web3.js";
import { SignedTeePolicy, SprClient } from "@heliuslabs/spr/client";
import { checkLedger, contributions, isRedemption, redemptionKey, type AnyEntry } from "../src/core/shares";
import { parseInvite } from "../src/lib/club/invite";
import { ledgerId, openEntry, paymentChecks, SEALED, type HistoryRow } from "../src/lib/club/ledger";
import { ENTRY_PRICE_MAX_AGE_SEC } from "../src/lib/club/ledgerClient";
import { redemptionReader } from "../src/lib/club/redemptions";
import { PAY_ASSET, TEST_MIRRORS } from "../src/lib/dealer/inventory";
import { balanceOf, SOL_MINT, syncVault, vaultView } from "../src/lib/rings/vault";
import { parseDemoSnapshot, type DemoSnapshot } from "../src/lib/demo/snapshot";

const OUT = "src/lib/demo/demo-club.json";
const SOL_KEY = "SOL"; // as src/lib/club/snapshot.ts files SOL's price

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const { values, positionals } = parseArgs({ allowPositionals: true, options: { "base-url": { type: "string" } } });
const [link] = positionals;
const key = process.env.HELIUS_API_KEY;
if (link === undefined || key === undefined || key === "") {
  console.error('Usage: npm run demo:snapshot -- "<invite link>" [--base-url <deployed site>]   (quote the link; needs HELIUS_API_KEY in .env.local)');
  process.exit(2);
}
let url: URL;
try {
  url = new URL(link);
} catch {
  console.error("That isn't a link. Paste the whole invite link, in quotes.");
  process.exit(2);
}
const path = /^\/join\/([1-9A-HJ-NP-Za-km-z]{32,44})$/.exec(url.pathname);
const invite = path?.[1] === undefined ? undefined : parseInvite(path[1], url.hash);
if (invite === undefined || !invite.ok) {
  console.error(`Not a Sirri invite link: ${invite === undefined ? "expected /join/<club>#k=…" : invite.detail}`);
  process.exit(2);
}
const { multisig: club, seed, name, theme } = invite.value;
const base = values["base-url"] ?? url.origin;
const network = process.env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK === "mainnet" ? "mainnet" : "devnet";
const rpcUrl = `https://${network}.helius-rpc.com/?api-key=${key}`;
const connection = new Connection(rpcUrl, "confirmed");

try {
  const [vaultPda] = multisig.getVaultPda({ multisigPda: new PublicKey(club), index: 0 });
  const vault = vaultPda.toBase58();
  console.log(`Club "${name}" (${club}) on ${network}. Reading the vault's private balance with the club key (kept in memory)…`);
  const slot = await connection.getSlot("confirmed");
  const client = new SprClient({ solanaRpcUrl: rpcUrl, proofDataSource: "prover", proverTee: SignedTeePolicy.forNetwork(network) });
  const view = await vaultView(client, vault, seed);
  await syncVault(client, view, BigInt(slot));
  const holdings = [
    { mint: SOL_KEY, amountBase: balanceOf(view.wallet, SOL_MINT), decimals: PAY_ASSET.decimals },
    ...TEST_MIRRORS.map((m) => ({ mint: m.devnetMint, amountBase: balanceOf(view.wallet, m.devnetMint as never), decimals: m.decimals })),
  ].filter((h) => h.amountBase > 0n);
  const history: HistoryRow[] = view.wallet.privateTransactions().map((t) => ({ signature: t.id.signature, direction: t.direction, kind: t.kind, asset: t.asset, amount: t.amount, slot: t.id.slot, index: t.id.index }));

  console.log(`Reading the share records from ${base} and checking each against the vault's history…`);
  const res = await fetch(`${base}/api/ledger/${await ledgerId(seed)}`);
  const read = z.object({ entries: z.array(SEALED) }).safeParse(await res.json());
  if (!res.ok || !read.success) throw new Error(`couldn't read the share records (HTTP ${res.status})`);
  const entries: AnyEntry[] = [];
  for (const sealed of read.data.entries) {
    const opened = await openEntry(seed, sealed);
    if (opened.kind === "unreadable") throw new Error(`a share record can't be opened: ${opened.reason}`);
    entries.push(opened.entry);
  }
  const payments = paymentChecks(history, contributions(entries).map((e) => e.signature));
  const cashOuts = await redemptionReader(connection, club, history)(entries.filter(isRedemption));
  const checked = checkLedger(entries, payments, ENTRY_PRICE_MAX_AGE_SEC, cashOuts);
  if (!checked.ok) throw new Error(`the shares don't check out (${checked.code}: ${checked.detail}); nothing written`);
  if (checked.value.open !== undefined) throw new Error(`cash-out #${checked.value.open.transactionIndex} is still open; pay it out or cancel it first, then record`);

  const snapshot: DemoSnapshot = {
    recorded: true,
    network,
    club: { name, multisig: club, vault, theme },
    readAt: new Date().toISOString(),
    slot: String(slot),
    holdings: holdings.map((h) => ({ mint: h.mint, amountBase: h.amountBase.toString(), decimals: h.decimals })),
    shares: [...checked.value.byMember].map(([member, units]) => ({ member, units: units.toString() })),
    ledger: { contributions: contributions(entries).length, cashOutsPaid: entries.filter(isRedemption).filter((e) => cashOuts.get(redemptionKey(e.transactionIndex))?.kind === "paid").length },
  };
  // The schema is strict: a field it doesn't name (a key, a link) can't be written.
  if (parseDemoSnapshot(snapshot) === undefined) throw new Error("the snapshot doesn't match its schema; nothing written");
  writeFileSync(OUT, `${JSON.stringify(snapshot, null, 2)}\n`);
  console.log(`\nWritten ${OUT}: ${holdings.length} holding(s), ${snapshot.shares.length} member share(s), read at slot ${slot}. Check it, then gate, commit and push.`);
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
} finally {
  seed.fill(0);
}
