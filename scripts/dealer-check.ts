// Read-only pre-flight for the live run: is the dealer in DEALER_SECRET ready to deliver?
//   npm run dealer:check
// Prints its public address, public SOL (fees), registry status, and private balances.
// Never prints the secret.
import { existsSync } from "node:fs";
import { TEST_MIRRORS } from "../src/lib/dealer/inventory";
import { readDealer } from "./lib/dealerRead";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const dealer = await readDealer();
if ("error" in dealer) {
  console.error(`Needs ${dealer.error}.`);
  process.exit(2);
}
const lines = [
  `network            ${dealer.network}`,
  `dealer address     ${dealer.address}`,
  `public SOL (fees)  ${dealer.publicLamports} lamports`,
  `registered         ${dealer.registered ? "yes" : "NO: the dealer can't be paid privately"}`,
  `private SOL        ${dealer.privateLamports} lamports`,
  ...TEST_MIRRORS.map((m) => `private ${m.symbol.padEnd(10)} ${dealer.privateUnits.get(m.devnetMint) ?? 0n} base units (${m.decimals} decimals, test mirror)`),
];
console.log(lines.join("\n"));
