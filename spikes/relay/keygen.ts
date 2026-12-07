// Makes the relay's devnet fee-payer key (relay/relayer.json) and prints its address to fund.
import { Keypair } from "@solana/web3.js";
import { existsSync, writeFileSync, readFileSync } from "node:fs";
const file = process.env.GLOAM_SOLANA_RELAYER_FILE || "relay/relayer.json";
let kp: Keypair;
if (existsSync(file)) kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(file, "utf8"))));
else { kp = Keypair.generate(); writeFileSync(file, JSON.stringify(Array.from(kp.secretKey))); }
console.log(`Relayer key: ${file}\nFund this address with ~0.5 devnet SOL (faucet.solana.com, Devnet):\n  ${kp.publicKey.toBase58()}`);
