# STATUS

Updated: 7 Dec 2026 (T9 script ready, not run). Deadline: 15 Dec 2026 23:59 UTC.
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
- Spike T9 script (atomic settlement), typechecked, offline-smoke-tested; **not yet run on devnet**. Spike kit: `proposeAndApprove` split out of `runAsVault`, T7's dealer read shared as `spikes/src/dealer-read.ts`.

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
3. F9 residual risk: the club can fail to execute after delivery (e.g. spends the same notes first). Only atomic settlement (T9, task 2) removes it; the T9 script is written but not yet run.
4. Setup is stuck if proposal #1 is rejected or cancelled; the UI says it needs a human.
5. A `failed` delivery keeps the quote and proposal used; the club must cancel and re-propose.
6. Single-use sets are in memory: one `next start` process only (F7) until task 6.
7. T8: an SPL-asset transfer's proposal shape is unconfirmed against the dealer's shape check.
8. The dashboard hides the setup card when loading fails (e.g. CoinGecko down).
9. UI not checked at 390 px since the setup screens were added.
10. `/api/dealer/deliver` sets `maxDuration = 300`; the Vercel plan's limit is unchecked (task 10).

## Task queue
- [x] 1. Write `docs/LIVE_RUN.md` and `scripts/record-run.ts` (plus `dealer:check`).
- [ ] 2. **Spike T9: atomic private settlement.** Script written and typechecked: `spikes/src/t9-atomic-settlement.ts` (`npm run t9` in `spikes/`). **Waiting for the owner's devnet run** (needs the T1 club, T6 dealer and keypairs). Then: copy the evidence to `evidence/spikes/`, record the result in `REALITY_SPIKES.md`, and pick the PASS or FAIL plan written there.
- [ ] 3. **"Add money with Gloam", member shares, and the buy screen.** Contribute with `@gloamtrade/sdk` against our `/api/solana/*` (see `spikes/src/t4-gloam-pays-vault.ts`), shares (units) via `src/core/units.ts`. Buy screen: propose a buy with the CoinGecko quote shown, approve, dealer delivers, execute. Build it for whichever way T9 lands (atomic: one "settle" step that the dealer builds and a member co-signs; dealer-first: deliver then execute, with the per-buy cap).
- [ ] 4. **Full live devnet run (owner in the browser)**, all steps of `docs/LIVE_RUN.md`: create a club with vault registration; private SOL into the vault; quote, propose, approve; settle (or deliver then execute). Record with `npm run record:run`; A09 on the buy legs.
- [ ] 5. **CoinGecko P0s.** Fair-price referee (quote shows CoinGecko source, price time, spread % next to the live CoinGecko price before members approve). Pre-vote check with `src/core/vetting.ts` using onchain info, top_holders and token pools liquidity (missing = "unknown", never "safe"); dealer refuses quotes over a set share of pool liquidity. Theme discovery from the xStocks/RWA endpoints and `/coins/categories`. Verify each endpoint's path and response shape against CoinGecko's docs first, allowlist the new paths, add tests.
- [ ] 6. **Neon Postgres** (Vercel integration, `DATABASE_URL` server-only): used-quote and filled-proposal sets with unique constraints; only bookkeeping and opt-in public data, never keys or holdings. Update DECISIONS, THREAT_MODEL, FAILURE_MODES F7.
- [ ] 7. **`/community` page**: exposed top holders of a normal token (CoinGecko, shortened addresses, attribution); opt-in listed clubs (signed message from a member wallet; store only multisig, name, theme; show name, theme, member count, age, number of private txs; holdings always "Private"; no performance); live activity feed without assets or amounts; trending themes and new clubs. Tests: never renders a holdings figure; unsigned or non-member listing refused; data errors show "—".
- [ ] 8. **Cash-out** (redeem units at NAV) and the **mainnet proof payment** from gloam.trade into a club vault.
- [ ] 9. **Submission**: README sections, 2–4 screenshots, demo script, every page at 390 px, pre-submit audit.
- [ ] 10. **Before deploying to Vercel**: confirm the plan's max function duration covers the deliver route (300 s); if not, change delivery to start-then-poll.
