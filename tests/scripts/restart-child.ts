// One "server process" for the restart test: writes an open buy and a share, or reads them
// back, through the real stores (and the ledger route). Run by tests/adversarial/store-restart.test.ts.
// The read side does not import the bind route: it pulls in @sqds/multisig, whose cold load took
// 13 s or more in a busy test run and made the test time out. The test calls that route
// in-process instead, on the folder this process wrote.
import { quoteStore } from "@/lib/dealer/quoteToken";
import { settleStore } from "@/lib/dealer/settleIssue";
import { proposalKey } from "@/lib/dealer/guard";

const [mode, ledgerId, multisig] = process.argv.slice(2);
if (ledgerId === undefined || multisig === undefined) throw new Error("usage: write|read <ledgerId> <multisig>");
const QUOTE = { id: "6f1c4c3e-6c1a-4c5e-9a43-1f2d3c4b5a69", club: multisig, assetMint: "DHtPJRHBmhujzbtaE623hamHHHQAGTvR4zj6761gPX1a", assetUnits: 2_775n, payMint: "11111111111111111111111111111111", payUnits: 33_000_000n, expiresAtSec: 2_000_000_000 };
const TERMS = { usdMicro: "2000000", spreadBps: 50, asset: { symbol: "tSPYx", label: "test mirror", usd: "723.86", source: "coingecko:/simple/price", pricedAtSec: 1_900_000_000 }, pay: { symbol: "SOL", usd: "60.70", source: "coingecko:/simple/price", pricedAtSec: 1_900_000_000 } };
const SEALED = { iv: "AAAAAAAAAAAAAAAA", ct: "c2hhcmUtb25l" };
const params = { params: Promise.resolve({ id: ledgerId }) };

if (mode === "write") {
  await quoteStore.put(QUOTE);
  await settleStore.putTerms(QUOTE.id, TERMS);
  if (!(await quoteStore.claimUse(QUOTE.id))) throw new Error("claimUse refused a fresh quote");
  if (!(await settleStore.attachOnce({ quoteId: QUOTE.id, multisig, transactionIndex: 2n, boundAtSec: 1_900_000_100, sig: "s".repeat(43) }))) throw new Error("attachOnce refused");
  await settleStore.issue(multisig, 2n, { member: "AtQpGGfHydjU877goX2fAexeDTKQYj3a1xeakgDwxrGV", transaction: "AQID", lastValidBlockHeight: 518_000_000n });
  if (!(await quoteStore.claimFill("other-quote", proposalKey(multisig, 7n)))) throw new Error("claimFill refused");
  const { POST } = await import("@/app/api/ledger/[id]/route");
  const res = await POST(new Request("http://x", { method: "POST", body: JSON.stringify({ seq: 0, sealed: SEALED }) }), params);
  if (res.status !== 201) throw new Error(`ledger append answered ${res.status}`);
  console.log(JSON.stringify({ wrote: true }));
} else {
  const ledger = await import("@/app/api/ledger/[id]/route");
  const shares = (await (await ledger.GET(new Request("http://x"), params)).json()) as unknown;
  const attachment = await settleStore.attached(multisig, 2n);
  const quote = attachment === undefined ? undefined : await quoteStore.get(attachment.quoteId);
  const issued = await settleStore.issued(multisig, 2n);
  console.log(
    JSON.stringify({
      shares,
      attached:
        attachment === undefined || quote === undefined
          ? null
          : { quoteId: attachment.quoteId, boundAtSec: attachment.boundAtSec, assetUnits: quote.assetUnits.toString(), payUnits: quote.payUnits.toString(), terms: (await settleStore.terms(attachment.quoteId)) ?? null },
      issued: issued === undefined ? null : { ...issued, lastValidBlockHeight: issued.lastValidBlockHeight.toString() },
      quoteUsed: (await quoteStore.used()).has(QUOTE.id),
      quoteBound: await settleStore.isQuoteBound(QUOTE.id),
      filled: (await quoteStore.filledProposals()).has(proposalKey(multisig, 7n)),
      claimAgain: await quoteStore.claimUse(QUOTE.id),
    }),
  );
}
