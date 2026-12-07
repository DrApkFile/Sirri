// T3 — Private basket buys: can the club trade privately with a market maker?
// Helius's working example (zolana sdk-tests/rfq) is ONE shielded-pool `transact`
// co-signed by maker and taker, SOL<->USDC, no custom program — written in Rust.
// This test checks what the published TypeScript SDK exposes for that (offline),
// and whether a maker for the club's tokens could even exist (needs T2's mint list).
import * as spr from "@heliuslabs/spr";
import * as sprWallet from "@heliuslabs/spr/wallet";
import * as sprTx from "@heliuslabs/spr/transaction";
import * as sprIx from "@heliuslabs/spr/instructions";
import { existsSync, readFileSync } from "node:fs";
import { Evidence } from "./common.js";

const ev = new Evidence("t3-rfq-capability", "Can Sirri do a private swap (RFQ with a maker) from the published TypeScript SDK?");
const all = { ...spr, ...sprWallet, ...sprTx, ...sprIx } as Record<string, unknown>;
const names = Object.keys(all);
const swapish = names.filter((n) => /swap|rfq|quote|maker|taker|exchange|cosign|counterpart/i.test(n));
const lowLevel = names.filter((n) => /transact/i.test(n));
ev.step("SDK exports mentioning swap/RFQ", { swapish });
ev.step("low-level transact builders available", { lowLevel });

let stockListed: boolean | undefined;
if (existsSync("evidence/t2-mint-support.json")) {
  const t2 = JSON.parse(readFileSync("evidence/t2-mint-support.json", "utf8"));
  const rows = t2.result?.mainnet?.mints ?? {};
  stockListed = Object.entries(rows).some(([k, v]) => /x$/.test(k) && (v as { supported?: boolean }).supported);
  ev.step("T2: any tokenized stock usable in Rings on mainnet", { stockListed });
}

if (swapish.length > 0)
  ev.finish("PASS", `The SDK exposes swap/RFQ helpers (${swapish.join(", ")}): a co-signed private trade can be built in TypeScript.`);
ev.finish("FAIL", "The published TypeScript SDK (0.9.0-alpha) has no RFQ/swap builder; a co-signed private trade needs the low-level `transact` path (as in Helius's Rust test) plus a maker holding the token in Rings"
  + (stockListed === false ? ", and no tokenized stock is listed in Rings yet." : ".") + " Treat private basket buys as a stretch goal; v1 buys stay public and labelled.");
