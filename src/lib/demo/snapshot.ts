// The read-only demo club for judges (task 11). No club key ever reaches this page: the owner
// reads a real devnet test club once with its key (`npm run demo:snapshot`, key in memory only)
// and commits what members would see at that moment: holdings and checked shares. The page
// values those holdings with live CoinGecko prices and links the club's real transactions.
// Pure: parsing and shaping only.
import { z } from "zod";
import type { CheckedLedger } from "@/core/shares";
import type { Holding } from "@/core/nav";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SIG = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
const UINT = /^\d+$/;

const Recorded = z.strictObject({
  recorded: z.literal(true),
  network: z.enum(["devnet", "mainnet"]),
  club: z.strictObject({ name: z.string().min(1).max(80), multisig: z.string().regex(BASE58), vault: z.string().regex(BASE58), theme: z.string().max(80) }),
  /** When the owner read it, and the slot the vault was synced to. */
  readAt: z.iso.datetime(),
  slot: z.string().regex(UINT),
  holdings: z.array(z.strictObject({ mint: z.string().min(1), amountBase: z.string().regex(UINT), decimals: z.number().int().min(0).max(18) })),
  /** Members' units from the shares ledger, after every entry was checked against the vault's history. */
  shares: z.array(z.strictObject({ member: z.string().regex(BASE58), units: z.string().regex(UINT) })),
  ledger: z.strictObject({ contributions: z.number().int().min(0), cashOutsPaid: z.number().int().min(0) }),
});
const NotRecorded = z.strictObject({ recorded: z.literal(false) });
export const DEMO_SNAPSHOT = z.union([Recorded, NotRecorded]);

export type DemoSnapshot = z.infer<typeof Recorded>;
export type DemoFile = z.infer<typeof DEMO_SNAPSHOT>;

/** Undefined when the file is malformed: the page then shows no holdings rather than guess. */
export function parseDemoSnapshot(json: unknown): DemoFile | undefined {
  const p = DEMO_SNAPSHOT.safeParse(json);
  return p.success ? p.data : undefined;
}

export function demoHoldings(s: DemoSnapshot): Holding[] {
  return s.holdings.map((h) => ({ mint: h.mint, amountBase: BigInt(h.amountBase), decimals: h.decimals }));
}

/** The recorded shares as a checked ledger, for `sharesOf` (no entries, no open cash-out). */
export function demoLedger(s: DemoSnapshot): CheckedLedger {
  const byMember = new Map(s.shares.map((x) => [x.member, BigInt(x.units)] as const));
  return { totalUnits: [...byMember.values()].reduce((a, b) => a + b, 0n), byMember, entries: [], open: undefined };
}

export interface DemoTx {
  readonly label: string;
  readonly signature: string;
}

const Steps = z.object({ steps: z.array(z.object({ step: z.string(), signature: z.string().regex(SIG), chain: z.object({ kind: z.string() }) })) });
const CashOutFile = Steps.extend({ multisig: z.string().regex(BASE58) });

const LABELS: Readonly<Record<string, string>> = {
  create: "Club created",
  "setup-execute": "Private account set up (by vote)",
  contribute: "A member adds money privately",
  "buy-propose": "Buy proposed",
  "buy-approve": "Buy approved",
  settle: "Buy completed: payment and delivery in one transaction",
  propose: "Cash-out proposed",
  approve: "Cash-out approved",
  payout: "Cash-out paid privately",
};

/**
 * The club's real, landed transactions from the evidence files (`record:run`, `record:cashout`),
 * labelled in plain words. Only steps that landed; the cash-out only if it was this club's.
 */
export function demoTransactions(run: unknown, cashOut: unknown, multisig: string): DemoTx[] {
  const out: DemoTx[] = [];
  const r = Steps.safeParse(run);
  if (r.success) for (const s of r.data.steps) if (s.chain.kind === "landed" && LABELS[s.step] !== undefined) out.push({ label: LABELS[s.step] as string, signature: s.signature });
  const c = CashOutFile.safeParse(cashOut);
  if (c.success && c.data.multisig === multisig) for (const s of c.data.steps) if (s.chain.kind === "landed" && LABELS[s.step] !== undefined) out.push({ label: LABELS[s.step] as string, signature: s.signature });
  return out;
}
