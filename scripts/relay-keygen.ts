// Makes a devnet fee-payer key for the vendored Gloam relay and prints the .env line.
// The key is printed to YOUR terminal only: paste it into .env.local, never into a chat or commit.
import { Keypair } from "@solana/web3.js";

const kp = Keypair.generate();
console.log("Add to .env.local (keep secret):");
console.log(`GLOAM_SOLANA_RELAYER_SECRET=${JSON.stringify(Array.from(kp.secretKey))}`);
console.log(`\nThen fund ${kp.publicKey.toBase58()} with ~0.5 devnet SOL (faucet.solana.com, Devnet).`);
