// The demo seed's plan (task 18 step 6): five demo clubs, the steps that make them, which day
// each runs on, and what it costs. Pure: no network, no files. Every step runs later through the
// app's own code paths (scripts/lib/seedDemo/run.ts); nothing here writes to the chain or the store.

export const WALLETS = ["operator", "ana", "ben", "chidi", "dami"] as const;
export type WalletName = (typeof WALLETS)[number];

export interface ClubPlan {
  readonly id: string;
  readonly name: string;
  /** A CoinGecko category id (checked against /coins/categories in the dry run). */
  readonly theme: string;
  /** The operator first: it creates the club and stays a member (the demo label reads that). */
  readonly members: readonly WalletName[];
  /** Each member's private contribution in lamports (0.01–0.02 SOL). */
  readonly contributions: Readonly<Partial<Record<WalletName, bigint>>>;
  /** Buys of `BUY_USD` each: who proposes and who completes. */
  readonly buys: readonly { readonly by: WalletName; readonly completeBy: WalletName }[];
  readonly cashOut?: { readonly by: WalletName; readonly percent: 25; readonly payBy: WalletName };
  readonly chat: readonly { readonly by: WalletName; readonly text: string }[];
}

/** Every demo buy is about a dollar. The dealer sells only the tSPYx test mirror on devnet. */
export const BUY_USD = "1";
const sol = (milli: number): bigint => BigInt(milli) * 1_000_000n;

export const DEMO_CLUBS: readonly ClubPlan[] = [
  {
    id: "c1",
    name: "Weekend S&P Circle",
    theme: "xstocks-ecosystem",
    members: ["operator", "ana", "ben"],
    contributions: { operator: sol(20), ana: sol(15), ben: sol(15) },
    buys: [{ by: "ana", completeBy: "ben" }],
    cashOut: { by: "ben", percent: 25, payBy: "operator" },
    chat: [
      { by: "ana", text: "Added my part. Shall we start with the S&P mirror?" },
      { by: "ben", text: "Approved and done: a dollar to start." },
      { by: "operator", text: "Buy is done, and Ben's cash-out is paid." },
    ],
  },
  {
    id: "c2",
    name: "Solana Builders Fund",
    theme: "solana-ecosystem",
    members: ["operator", "chidi"],
    contributions: { operator: sol(15), chidi: sol(15) },
    buys: [{ by: "chidi", completeBy: "operator" }],
    chat: [
      { by: "chidi", text: "Money's in. First buy this week?" },
      { by: "operator", text: "First buy done. Thanks for approving." },
    ],
  },
  {
    id: "c3",
    name: "Real Assets Reading Group",
    theme: "real-world-assets-rwa",
    members: ["operator", "ana", "chidi", "dami"],
    contributions: { operator: sol(15), ana: sol(12), chidi: sol(18), dami: sol(15) },
    buys: [
      { by: "dami", completeBy: "ana" },
      { by: "chidi", completeBy: "dami" },
    ],
    chat: [
      { by: "dami", text: "Welcome all. Read anything good on tokenized funds?" },
      { by: "ana", text: "Two small buys this month, then we review." },
      { by: "chidi", text: "Second buy is done." },
    ],
  },
  {
    id: "c4",
    name: "AI Watchers",
    theme: "artificial-intelligence",
    members: ["operator", "ben", "dami"],
    contributions: { operator: sol(12), ben: sol(15), dami: sol(13) },
    buys: [{ by: "ben", completeBy: "dami" }],
    chat: [
      { by: "ben", text: "Mirror buy for now while we pick AI names." },
      { by: "dami", text: "Approved and completed." },
    ],
  },
  {
    id: "c5",
    name: "Saturday Savers",
    theme: "decentralized-finance-defi",
    members: ["operator", "dami"],
    contributions: { operator: sol(20), dami: sol(15) },
    buys: [{ by: "dami", completeBy: "operator" }],
    chat: [
      { by: "dami", text: "Saving a little every Saturday." },
      { by: "operator", text: "First buy is in." },
    ],
  },
];

/** Majority, as the app's create form sets it. */
export const thresholdOf = (members: number): number => Math.floor(members / 2) + 1;

export type StepKind =
  | "create"
  | "setup-propose"
  | "setup-approve"
  | "setup-execute"
  | "list"
  | "pay"
  | "record"
  | "chat"
  | "buy-propose"
  | "buy-attach"
  | "buy-approve"
  | "buy-complete"
  | "cashout-propose"
  | "cashout-approve"
  | "cashout-pay";

export interface Step {
  /** Stable across runs: the resume key. */
  readonly id: string;
  readonly club: string;
  readonly kind: StepKind;
  readonly actor: WalletName;
  /** 0-based day of the seed this step runs on (capped at days − 1). */
  readonly day: number;
  /** Buy number (1-based) or chat line (0-based), where it applies. */
  readonly n?: number;
}

/** Club setup, money and the first chat line on day 0; first buys on day 1; second buys and cash-outs on day 2. Chat lines follow the day's other steps. */
export function planSteps(clubs: readonly ClubPlan[], days: number): Step[] {
  if (!Number.isInteger(days) || days < 1 || days > 7) throw new RangeError("days must be 1 to 7");
  const day = (d: number) => Math.min(d, days - 1);
  const byDay: Step[][] = [[], [], []];
  for (const c of clubs) {
    const op = c.members[0];
    if (op !== "operator") throw new Error(`${c.id}: the operator must be the first member`);
    const need = thresholdOf(c.members.length);
    const others = c.members.slice(1);
    const s = (kind: StepKind, actor: WalletName, d: number, suffix = "", n?: number): void => {
      byDay[d]?.push({ id: `${c.id}:${kind}${suffix}`, club: c.id, kind, actor, day: day(d), ...(n === undefined ? {} : { n }) });
    };
    s("create", op, 0);
    s("setup-propose", op, 0);
    for (const m of others.slice(0, need - 1)) s("setup-approve", m, 0, `:${m}`);
    s("setup-execute", op, 0);
    s("list", op, 0);
    for (const m of c.members) {
      if (c.contributions[m] === undefined) continue;
      s("pay", m, 0, `:${m}`);
      s("record", m, 0, `:${m}`);
    }
    c.buys.forEach((b, i) => {
      const d = i === 0 ? 1 : 2;
      const n = i + 1;
      s("buy-propose", b.by, d, `:${n}`, n);
      s("buy-attach", b.by, d, `:${n}`, n);
      for (const m of c.members.filter((x) => x !== b.by).slice(0, need - 1)) s("buy-approve", m, d, `:${n}:${m}`, n);
      s("buy-complete", b.completeBy, d, `:${n}`, n);
    });
    if (c.cashOut !== undefined) {
      const co = c.cashOut;
      s("cashout-propose", co.by, 2);
      for (const m of c.members.filter((x) => x !== co.by).slice(0, need - 1)) s("cashout-approve", m, 2, `:${m}`);
      s("cashout-pay", co.payBy, 2);
    }
    // Each day's chat line comes after that day's buys and cash-out: the words refer to them.
    c.chat.forEach((line, i) => s("chat", line.by, Math.min(i, 2), `:${i}`, i));
  }
  // Clubs take turns within a day, so the activity feed interleaves them as real clubs would.
  return byDay.flatMap((steps) => interleave(steps));
}

function interleave(steps: readonly Step[]): Step[] {
  const queues = new Map<string, Step[]>();
  for (const s of steps) queues.set(s.club, [...(queues.get(s.club) ?? []), s]);
  const out: Step[] = [];
  // A club's whole setup runs together (later steps need it); after that one unit per club in turn.
  // A buy (propose, attach, approvals, complete) and a cash-out are one unit each: a buy's price
  // must be attached within the quote's life and settled within the dealer's window, so other
  // clubs' steps never run in between.
  for (const q of queues.values()) while (q[0] !== undefined && isSetup(q[0].kind)) out.push(q.shift()!);
  for (let more = true; more; ) {
    more = false;
    for (const q of queues.values()) {
      const first = q.shift();
      if (first === undefined) continue;
      out.push(first);
      more = true;
      while (q[0] !== undefined && unitOf(q[0]) !== undefined && unitOf(q[0]) === unitOf(first)) out.push(q.shift()!);
    }
  }
  return out;
}

/** The unit a step belongs to: one buy (by number) or the cash-out; undefined for a step on its own. */
export function unitOf(s: Step): string | undefined {
  if (s.kind.startsWith("buy-")) return `buy:${String(s.n)}`;
  if (s.kind.startsWith("cashout-")) return "cashout";
  return undefined;
}

const isSetup = (k: StepKind): boolean => k === "create" || k.startsWith("setup-");

/** Steps whose state says done are never run again; the first not-done step due today is next. */
export function nextStep(steps: readonly Step[], done: ReadonlySet<string>, today: number): Step | "wait" | "finished" {
  const open = steps.filter((s) => !done.has(s.id));
  const first = open[0];
  if (first === undefined) return "finished";
  return first.day <= today ? first : "wait";
}

/** The seed's day number: whole days since it started (UTC). */
export const seedDay = (startedAtSec: number, nowSec: number): number => Math.floor(nowSec / 86_400) - Math.floor(startedAtSec / 86_400);

// ---- cost ----

/**
 * Lamport costs measured on devnet in live run 3 (8 Dec, docs/STATUS.md "Cost per buy" and the
 * cash-out record) and the app's own constants. The dry run reads rent for the multisig itself.
 */
export const COST = {
  /** Network fee incl. priority for a proposal (create + open + approve). */
  proposeFee: 65_000n,
  /** Squads proposal + vault transaction rent per vote; never returned (open problem 17). */
  proposalRent: 3_630_750n,
  approveFee: 25_000n,
  /** The settlement's two signatures, paid by the completing member. */
  settleFee: 10_000n,
  /** Running an approved vote (setup, cash-out payout), incl. priority. */
  executeFee: 145_000n,
  createFee: 65_000n,
  /** fundVault: the registry record's rent comes out of it, the rest pays Rings' fees per note. */
  vaultFund: 5_000_000n,
  /** Moving SOL into a member's Gloam account (the public top-up), incl. priority; with headroom. */
  topUpFee: 100_000n,
  /** One transfer from the funder to each wallet. */
  fundFee: 5_000n,
  /** Dealer: one lookup table per club on its first buy (rent 885,800 + fee), and Rings' fee per buy. */
  dealerTable: 890_800n,
  dealerPerBuy: 5_000n,
} as const;

/** Headroom per wallet for anything the measured numbers miss (Gloam's own fees, a retry). */
export const WALLET_HEADROOM = 3_000_000n;

export interface CostEstimate {
  readonly perWallet: Readonly<Record<WalletName, bigint>>;
  readonly contributions: bigint;
  readonly total: bigint;
  readonly dealerPublic: bigint;
  readonly dealerUnits: bigint;
}

/**
 * What each wallet spends (fees, rent it pays, its contributions), plus headroom, and what the
 * dealer needs: public SOL for tables and fees, and test-mirror units for the buys.
 */
export function estimateCost(clubs: readonly ClubPlan[], multisigRent: (members: number) => bigint, unitsPerBuy: bigint): CostEstimate {
  const w: Record<WalletName, bigint> = { operator: 0n, ana: 0n, ben: 0n, chidi: 0n, dami: 0n };
  let contributions = 0n;
  let dealerPublic = 0n;
  let buys = 0n;
  for (const c of clubs) {
    const need = thresholdOf(c.members.length);
    const others = c.members.slice(1);
    w.operator += COST.createFee + multisigRent(c.members.length) + COST.vaultFund;
    w.operator += COST.proposeFee + COST.proposalRent + COST.executeFee;
    for (const m of others.slice(0, need - 1)) w[m] += COST.approveFee;
    for (const m of c.members) {
      const amount = c.contributions[m];
      if (amount === undefined) continue;
      w[m] += amount + COST.topUpFee;
      contributions += amount;
    }
    for (const b of c.buys) {
      w[b.by] += COST.proposeFee + COST.proposalRent;
      for (const m of c.members.filter((x) => x !== b.by).slice(0, need - 1)) w[m] += COST.approveFee;
      w[b.completeBy] += COST.settleFee;
      dealerPublic += COST.dealerPerBuy;
      buys += 1n;
    }
    if (c.buys.length > 0) dealerPublic += COST.dealerTable;
    if (c.cashOut !== undefined) {
      const co = c.cashOut;
      w[co.by] += COST.proposeFee + COST.proposalRent;
      for (const m of c.members.filter((x) => x !== co.by).slice(0, need - 1)) w[m] += COST.approveFee;
      w[co.payBy] += COST.executeFee;
    }
  }
  for (const name of WALLETS) if (w[name] > 0n) w[name] += WALLET_HEADROOM;
  const total = WALLETS.reduce((sum, name) => sum + w[name] + (w[name] > 0n ? COST.fundFee : 0n), 0n);
  return { perWallet: w, contributions, total, dealerPublic, dealerUnits: unitsPerBuy * buys };
}

/**
 * Each club's private SOL must cover its buys (paid at the dealer's price plus spread), with
 * room left for a cash-out. Refuses a plan that would only fail on chain.
 */
export function checkClubFunds(c: ClubPlan, solMicroUsd: bigint, spreadBps: bigint): { ok: true } | { ok: false; reason: string } {
  const totalLamports = Object.values(c.contributions).reduce((a, b) => a + (b ?? 0n), 0n);
  const usdMicro = (totalLamports * solMicroUsd) / 1_000_000_000n;
  const buyMicro = BigInt(Number(BUY_USD) * 1_000_000) * BigInt(c.buys.length);
  const needMicro = (buyMicro * (10_000n + spreadBps)) / 10_000n;
  // Keep at least 20% of the club's money as SOL after the buys, so a cash-out can be paid.
  const floor = c.cashOut === undefined ? 0n : usdMicro / 5n;
  if (usdMicro - needMicro < floor) {
    return { ok: false, reason: `${c.name}: contributions are worth $${Number(usdMicro) / 1e6} but the buys need $${Number(needMicro) / 1e6}${floor > 0n ? " plus room for the cash-out" : ""}` };
  }
  return { ok: true };
}

// ---- a buy whose price ran out (pure; run.ts acts on these) ----

/** How long the dealer holds an attached price while members approve (SETTLE_WINDOW_SEC in src/lib/dealer/guard.ts). */
export type PriceVerdict = { readonly kind: "ok" } | { readonly kind: "attach" } | { readonly kind: "stale"; readonly why: string };

/**
 * Whether a buy can still settle: attached with at least `minLeftSec` of the window left (ok), not
 * attached but its kept quote still fresh enough to attach (attach), or neither (stale).
 */
export function priceVerdict(p: { readonly boundAtSec: number | undefined; readonly quoteExpiresAtSec: number | undefined; readonly nowSec: number; readonly windowSec: number; readonly minLeftSec: number; readonly quoteMinLeftSec: number }): PriceVerdict {
  if (p.boundAtSec !== undefined) {
    if (p.boundAtSec + p.windowSec - p.nowSec >= p.minLeftSec) return { kind: "ok" };
    return { kind: "stale", why: `its price was attached ${Math.floor((p.nowSec - p.boundAtSec) / 60)} min ago and holds ${p.windowSec / 60} min` };
  }
  if (p.quoteExpiresAtSec !== undefined && p.quoteExpiresAtSec - p.nowSec >= p.quoteMinLeftSec) return { kind: "attach" };
  return { kind: "stale", why: "its price expired before it was attached" };
}

/**
 * Which members end a vote, as the Votes tab's Cancel does: an open vote is rejected (Squads ends
 * it once approval can't reach the threshold: members − threshold + 1 rejections), an approved one
 * cancelled (threshold votes). Rejections come only from members who haven't approved, so no
 * approval is withdrawn. Undefined when those members can't reach the count.
 */
export function votersToEnd(p: { readonly members: readonly { readonly name: WalletName; readonly address: string }[]; readonly approved: ReadonlySet<string>; readonly voted: ReadonlySet<string>; readonly threshold: number; readonly reject: boolean }): WalletName[] | undefined {
  const need = Math.max(0, (p.reject ? p.members.length - p.threshold + 1 : p.threshold) - p.voted.size);
  const can = p.members.filter((m) => !p.voted.has(m.address) && (!p.reject || !p.approved.has(m.address))).map((m) => m.name);
  return can.length < need ? undefined : can.slice(0, need);
}

