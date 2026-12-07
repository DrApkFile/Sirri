# STATUS

Updated: 7 Dec 2026 (T9b PASS recorded; wallet test page moved onto the club-creation signing path, flipped-order row added). Deadline: 15 Dec 2026 23:59 UTC.
Every session: read `CLAUDE.md` + this file, do the first unchecked task in the queue, then update this file, commit and push.

## Done
In code, `npm run gate` passing (typecheck, tests, `next build`).

- Core engine: money, units, NAV, quote maths, state machines, refusal codes (A01–A04, A08). `src/core`
- CoinGecko proxy with allowlist and strict schemas (A07). `src/lib/coingecko`, `src/app/api/cg`
- Vendored Gloam relay routes in Next. `src/lib/solanaRings`, `src/app/api/solana/*`
- Create club: Squads multisig, club key, invite link, vault funded for setup rent, vault registration via proposal #1 (create form + `VaultSetup` card on the club page, which checks proposal #1 is exactly this club's registration). `src/lib/club/setup.ts`
- Join by invite; club key kept in the browser only (A10 test). `src/lib/club`
- Dashboard: vault private balance decrypted in the browser, valued with CoinGecko, attribution. No shares yet.
- Dealer: signed single-use quotes; delivery reads the payment from the approved, unexecuted proposal (T7 port: `transactDecode.ts`, `preview.ts`, `server.ts`), guard incl. `PAYMENT_EXPIRING` and `VAULT_NOT_REGISTERED`, delivers privately, 200/202/502 (A05, A06 tests).
- Evidence tooling: `verify:privacy` (A09), `record:run` (G1 record, checks every signature on chain), `dealer:check` (read-only dealer pre-flight).
- Live-run checklist: `docs/LIVE_RUN.md`.
- Spike T9 (atomic settlement): PASS on devnet, check C included (see below). Check C rewritten: it lifts the delivery out of the already-built combined message (no new builds from a stale wallet), with a dealer-signed control that is only simulated; `T9_ONLY=C` reruns only C, with no proposals and no spending. Spike kit: `proposeAndApprove` split out of `runAsVault`, T7's dealer read shared as `spikes/src/dealer-read.ts`.
- Plan for switching the app to atomic settlement, with signing options (a) v1 as built and (b) v0 + lookup table + ComputeBudget: `docs/ATOMIC_SETTLEMENT.md`.
- Dev-only wallet signing check, `/dev/wallet-signing` (404 in production builds): asks the connected wallet to sign v1 and v0 memo transactions, as fee payer, as co-signer after a fee payer, and (new) "v0, wallet is fee payer, another key already signed", and reports whether the message came back unchanged and correctly signed. Nothing is sent. **Fixed 7 Dec** after Solflare hung on both co-signer rows: the server (`/api/dev/wallet-signing`, dev + devnet only) builds each row on a real blockhash, and the other signer is the funded dealer key (the server composes the memo; the dealer never signs browser bytes). Per row: "Simulate first" through our RPC, a 60 s timeout ("✗ timed out"), and a signed-result simulation. Server-side check: the four dealer-signed rows simulate with `err: null`. Logic in `src/lib/solana/walletSigningCheck.ts` (tests).
- Spike T9b (`spikes/src/t9b-member-pays-fee.ts`, `npm run t9b`): **PASS**, recorded (see below). Option (c) in `docs/ATOMIC_SETTLEMENT.md`.
- **Wallet test page fixed again (7 Dec):** Solflare hung even on the plain wallet-pays row while club creation signs fine, so the page's signing path was the bug. Differences found and written down in `REALITY_SPIKES.md` (old page: raw Wallet Standard call **with `chain: "solana:devnet"`**, kit bytes, v1 rows; club creation: adapter `signTransaction`, no `chain`, web3.js `VersionedTransaction`, v0; blockhash commitment and lookup tables the same). Every row now signs exactly as club creation does, plus a browser-built control row identical to `signAndSend`. **Found:** web3.js 1.99 can't serialize v1, so v1 can't go through the adapter at all (test). New row "v0, wallet signs FIRST as fee payer, server co-signs after": server builds unsigned and keeps it, wallet signs via the adapter, `/api/dev/wallet-signing/cosign` checks the message bytes equal what it built and the wallet signature, dealer signs, simulates; **Send on devnet** (`/send`) sends once, only after a clean simulation. Server-side smoke test passed (unfunded throwaway wallet); not yet run in a wallet.

## Proven live (with tx links)
Nothing has run live **through the Sirri app** yet.

Read-only checks run against devnet from this repo:
- A09 on spike T7's private payment leg: PASS, no token named, no token balance change (`evidence/a09-4ReQYGkF6Msn.json`) — [tx](https://solscan.io/tx/4ReQYGkF6MsnsW35TtBKzjMdB9MwBgygYTTskuoxJcxn1b8HtwLUZVJd5QoF4Es2s2DuHY7ni3pxJjozcV3uaTAj?cluster=devnet)
- `dealer:check` (7 Dec): dealer `H1GBciCKUpcA2qM92wHDaFLvtAqU2Fov3EuXNeCJqyLz` is registered, holds 99,997,143 tSPYx base units and 15,400,000 lamports privately, 146,870,000 lamports public. This is the T6/T7 dealer.

## Proven by spike only
Devnet unless stated; details in `docs/REALITY_SPIKES.md`.

| Spike | What | Tx |
|---|---|---|
| T1 | Squads vault owns a Rings balance; pays out only after the vote | [execute](https://solscan.io/tx/3j7eRM2gE3DzC7Lf83khhcukPZWPqnR6Rk6dZLPHXaG48aNiaYbT2gqPG77Wf3JJ5ZeGWogxaysfsyfpqrGs5PaW?cluster=devnet) |
| T1-delay | Proof survives 917 s of approval delay | [execute](https://solscan.io/tx/BKuFt1iZePTXTjqoGBYLxA8qADAmUkcsAAaGtZkVbwgas5ZMnu3dmchNtdzqzkkmb83XFmFzSAevNM6kcGGFHTi?cluster=devnet) |
| T2 | SPL interface creation is permissionless | `evidence/spikes/t2-mint-support.json` |
| T4 | Gloam pays a club vault privately via Sirri's relay | [pay](https://solscan.io/tx/Z9vzZSpAmzTFMPWaTUv4Rnuj8EHyXBJ2U174Kxfv5moT3Ff43vk87fhCwSxyjRkTRuiNHSmZ8NPTfv9LCttUvgt?cluster=devnet) |
| T5 | Jupiter-size buy fits a Squads vault tx (mainnet, read-only) | `evidence/spikes/t5-squads-jupiter-size.json` |
| T6 | Private buy via dealer, both legs private (**unpriced placeholders**) | [delivery](https://solscan.io/tx/MYUUMh8xP24pBDq5NTd1JP48GdceTPLxGTSPx8XMLk81tRKerBkRt2PKATNGuLeJeU9ySYfThqzTVRPcTTfZNsb?cluster=devnet), [payment](https://solscan.io/tx/4KzqFm1q3fBuX2Wu9nGVRtUskJvVDGCTXVtXWU4jQ2mWDs8mDKichQ1EjBka5t2KYdie8PAiTxhz3XE55PCfFXSp?cluster=devnet) |
| T9 | **PASS.** Payment and delivery landed in one v1 tx (1,208 B, 304,460 CU), both private legs correct, no mint named; A1, A2 refused; B (notes spent first) failed on chain, dealer kept its tSPYx; C (member sends the dealer's delivery alone) refused in both forms | [combined](https://solscan.io/tx/5NPnuM9xBTpQB7BkboBAnG3nX7oXVjutbADdGTVmvWMes4iwNHAGvvRdypiSZSQ8uki76oakVdN2YYTkNs1kWJLP?cluster=devnet), [B failed](https://solscan.io/tx/2BgfxtCLm5eNpc75UossVPHzFjDFHQrcgiVwm2euimtkXJ5gnn96RpiULXdyYiyr1HjyUosY4UeqWq6mLyKa26nn?cluster=devnet); `evidence/spikes/t9-atomic-settlement.json`, `t9c-delivery-without-dealer.json` |
| T9b | **PASS.** v0, member as fee payer, lookup table (no mint), 1,085/1,232 B, 308,325 CU; vault +1,000 tSPYx, dealer +500,000 lamports privately; A2 refused | [combined](https://solscan.io/tx/2RgS4asyXzUyYiZnSpNdMsARcjp9dbxHVNfzeJ1EodB5RkYbJnwpz87nXUuT8YwBoHEVTRAgSsMvgNvJSLzsZZ7p?cluster=devnet), table `Aiw4h1gQQZMfnu9KJYuPUwooJF6LRrzWYqe4DzsKy91L`; `evidence/spikes/t9b-member-pays-fee.json` |
| T7 | Dealer reads its exact payment from an approved, unexecuted proposal | [execute](https://solscan.io/tx/4ReQYGkF6MsnsW35TtBKzjMdB9MwBgygYTTskuoxJcxn1b8HtwLUZVJd5QoF4Es2s2DuHY7ni3pxJjozcV3uaTAj?cluster=devnet), `evidence/spikes/t7-dealer-reads-payment.json` |

## Not built
- Contribute ("Add money with Gloam") and member shares (units ledger).
- Private buy screen: quote display, propose payment, approve, call deliver, execute.
- Generic proposal approve/execute UI (only setup has one).
- CoinGecko P0s: fair-price referee, pre-vote vetting with liquidity cap, theme discovery.
- Shared store for single-use sets (Neon Postgres).
- `/community` page.
- Cash-out; mainnet proof run.
- README, screenshots, submission.

## Open problems
1. **SECRETS LEAKED (7 Dec):** `.env.local.` (trailing dot, which the old `.gitignore` missed) was committed in `debe3df` and pushed to the public repo. It holds `HELIUS_API_KEY`, `GLOAM_SOLANA_RELAYER_SECRET`, `COINGECKO_API_KEY`, `DEALER_SECRET`, `DEALER_QUOTE_SECRET`. Untracked and `.gitignore` fixed locally; **history still contains it, and every one of these must be rotated.** Rotating the dealer means a new dealer that must be registered, funded and given tSPYx inventory.
2. The live run (task 4) can only do step 1 until the contribute and buy screens (task 3) exist.
3. F9 residual risk: the club can fail to execute after delivery (e.g. spends the same notes first). Atomic settlement removes it, and T9 passed in full (C included), but the app is still dealer-first until the switch (task 2, `docs/ATOMIC_SETTLEMENT.md`).
11. **Owner decision:** `PRD.md` ("Never in this build: atomic RFQ") and `BUILD_CONTRACT.md` ("No atomic RFQ in v1") rule out the atomic switch. The PRD and contract must be changed by the owner before app code moves to atomic settlement (`docs/ATOMIC_SETTLEMENT.md`).
12. The T9 spike kit runs from `~/Downloads/sirri-spikes` (state, keys, `.env`), not the repo's `spikes/`; the repo copy of `t9-atomic-settlement.ts` is the source, keep the two in step. Both T9 evidence files are in `evidence/spikes/`.
14. **Wallet signing (7 Dec):** in Solflare the old test page hung on "Estimated balance changes" on every row, even wallet-pays; club creation signs fine. Cause: the page's signing path (raw Wallet Standard call with `chain`, kit bytes, v1), not the wallet. Page now uses the club-creation path; **rerun pending** (Solflare, Phantom). v1 can't use that path (web3.js 1.99 can't serialize v1), which counts against option (a). **Don't change the app's buy flow until the rerun passes.**
13. Fixed: `tests/adversarial/cg-proxy.test.ts` timed out twice in the gate (cold route import of 6–9 s against the 5 s per-test limit); the route is now loaded once in a `beforeAll` with a 30 s limit.
4. Setup is stuck if proposal #1 is rejected or cancelled; the UI says it needs a human.
5. A `failed` delivery keeps the quote and proposal used; the club must cancel and re-propose.
6. Single-use sets are in memory: one `next start` process only (F7) until task 6.
7. T8: an SPL-asset transfer's proposal shape is unconfirmed against the dealer's shape check.
8. The dashboard hides the setup card when loading fails (e.g. CoinGecko down).
9. UI not checked at 390 px since the setup screens were added.
10. `/api/dealer/deliver` sets `maxDuration = 300`; the Vercel plan's limit is unchecked (task 10).

## Task queue
- [x] 1. Write `docs/LIVE_RUN.md` and `scripts/record-run.ts` (plus `dealer:check`).
- [ ] 2. **Choose the atomic signing path.** T9 and T9b are PASS (7 Dec). **Owner:** (i) restart `npm run dev`, open `/dev/wallet-signing` in Solflare (Devnet) and Phantom; on every row press "Simulate first", then "Ask the wallet to sign", and note ✓/✗/timed out/error. Start with the control row: if it doesn't sign, the page still differs from club creation. On the "wallet signs FIRST" row also press "Server: check, co-sign, simulate", then "Send on devnet", and note the signature. The v1 rows should fail before the wallet (serialization error); (ii) decide on the PRD/BUILD_CONTRACT change (open problem 11). Then: record the wallet results in `REALITY_SPIKES.md`, and pick (b), (c), (c) flipped, or dealer-first per `docs/ATOMIC_SETTLEMENT.md`. The buy flow does not change before the wallet rerun passes.
- [ ] 3. **"Add money with Gloam", member shares, and the buy screen.** Contribute with `@gloamtrade/sdk` against our `/api/solana/*` (see `spikes/src/t4-gloam-pays-vault.ts`), shares (units) via `src/core/units.ts`. Buy screen: propose a buy with the CoinGecko quote shown, approve, dealer delivers, execute. Build it for whichever way T9 lands (atomic: one "settle" step that the dealer builds and a member co-signs, per `docs/ATOMIC_SETTLEMENT.md`; dealer-first: deliver then execute, with the per-buy cap).
- [ ] 4. **Full live devnet run (owner in the browser)**, all steps of `docs/LIVE_RUN.md`: create a club with vault registration; private SOL into the vault; quote, propose, approve; settle (or deliver then execute). Record with `npm run record:run`; A09 on the buy legs.
- [ ] 5. **CoinGecko P0s.** Fair-price referee (quote shows CoinGecko source, price time, spread % next to the live CoinGecko price before members approve). Pre-vote check with `src/core/vetting.ts` using onchain info, top_holders and token pools liquidity (missing = "unknown", never "safe"); dealer refuses quotes over a set share of pool liquidity. Theme discovery from the xStocks/RWA endpoints and `/coins/categories`. Verify each endpoint's path and response shape against CoinGecko's docs first, allowlist the new paths, add tests.
- [ ] 6. **Neon Postgres** (Vercel integration, `DATABASE_URL` server-only): used-quote and filled-proposal sets with unique constraints; only bookkeeping and opt-in public data, never keys or holdings. Update DECISIONS, THREAT_MODEL, FAILURE_MODES F7.
- [ ] 7. **`/community` page**: exposed top holders of a normal token (CoinGecko, shortened addresses, attribution); opt-in listed clubs (signed message from a member wallet; store only multisig, name, theme; show name, theme, member count, age, number of private txs; holdings always "Private"; no performance); live activity feed without assets or amounts; trending themes and new clubs. Tests: never renders a holdings figure; unsigned or non-member listing refused; data errors show "—".
- [ ] 8. **Cash-out** (redeem units at NAV) and the **mainnet proof payment** from gloam.trade into a club vault.
- [ ] 9. **Submission**: README sections, 2–4 screenshots, demo script, every page at 390 px, pre-submit audit.
- [ ] 10. **Before deploying to Vercel**: confirm the plan's max function duration covers the deliver route (300 s); if not, change delivery to start-then-poll.
