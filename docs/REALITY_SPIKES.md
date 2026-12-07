# REALITY_SPIKES

Runs on devnet unless stated. The test kit is in `spikes/` (from `sirri-spikes`); full history, including failed runs and kit bugs, is in `briefing/PRIVATE_HOLDINGS.md`.

| ID | Question | Result | Date (Lagos) | Evidence |
|---|---|---|---|---|
| T1 | Can a Squads vault own a Rings private balance, receive into it, and pay out only after member approval? | **PASS** | 3 Dec 03:00 | Execute tx `3j7eRM2gE3DzC7Lf83khhcukPZWPqnR6Rk6dZLPHXaG48aNiaYbT2gqPG77Wf3JJ5ZeGWogxaysfsyfpqrGs5PaW`: vault 20M → 15M lamports; member +5M |
| T1-delay | Does the proof survive a slow approval? | **PASS** at 137 s and 917 s | 3 Dec ~03:20–03:55 | Executes `2S22QDS6…`, `BKuFt1iZePTXTjqoGBYLxA8qADAmUkcsAAaGtZkVbwgas5ZMnu3dmchNtdzqzkkmb83XFmFzSAevNM6kcGGFHTi` |
| T2 | Can a club hold tokenized stocks privately? | **PASS**: no xStock listed yet, but SPL interface creation is permissionless (mainnet + devnet); USDC/USDT/ZEC listed on mainnet | 2 Dec ~07:20 | `evidence/spikes/t2-mint-support.json` |
| T3 | Can the TypeScript SDK build a co-signed private trade (RFQ)? | **FAIL**: no builder in 0.9.0-alpha (low-level pieces exist) | 2 Dec | offline |
| T4 | Can a member pay the club vault privately from Gloam (devnet via own relay)? | **PASS** | 3 Dec 06:08 | Pay tx `Z9vzZSpAmzTFMPWaTUv4Rnuj8EHyXBJ2U174Kxfv5moT3Ff43vk87fhCwSxyjRkTRuiNHSmZ8NPTfv9LCttUvgt`; vault 15M → 18M |
| T5 | Does a Jupiter buy fit through a Squads vault transaction? | **PASS** (mainnet read-only): create 808 B, execute ≈739 B (estimate) | 2 Dec ~07:20 | `evidence/spikes/t5-squads-jupiter-size.json` |
| T7 | Can the dealer read what it will be paid from an approved, **unexecuted** Squads proposal before it delivers? | **PASS**: decoded the vault transaction's Rings `transact` instruction (own decoder; the SDK ships none), built an indexed-transaction preview, and decrypted it with the dealer's keys on a throwaway wallet copy: exactly 1,000,000 lamports. Corrupting the dealer's output slot, every slot, or the commitment showed 0. The preview matched the indexer's record of the execution field by field. The dealer's real balance rose by the same amount | 7 Dec 08:08 | Execute tx `4ReQYGkF6MsnsW35TtBKzjMdB9MwBgygYTTskuoxJcxn1b8HtwLUZVJd5QoF4Es2s2DuHY7ni3pxJjozcV3uaTAj`; `evidence/spikes/t7-dealer-reads-payment.json` |
| T6 | Private basket buy via dealer (delivers first, club pays after vote) | **PASS with UNPRICED placeholder prices**; neither leg names the token or changes token balances | 3 Dec 07:01 | Delivery `MYUUMh8xP24pBDq5NTd1JP48GdceTPLxGTSPx8XMLk81tRKerBkRt2PKATNGuLeJeU9ySYfThqzTVRPcTTfZNsb`, payment `4KzqFm1q3fBuX2Wu9nGVRtUskJvVDGCTXVtXWU4jQ2mWDs8mDKichQ1EjBka5t2KYdie8PAiTxhz3XE55PCfFXSp` |
| T9 | Can the club's approved payment and the dealer's private delivery settle atomically in ONE transaction? | **NOT RUN YET**: script ready (`spikes/src/t9-atomic-settlement.ts`); plan for each outcome below | n/a | will be `evidence/spikes/t9-atomic-settlement.json` |

## T9: atomic private settlement (to run)
**Method.** T1's club proposes a private SOL payment to the T6/T7 dealer; both members approve; it is not executed. The dealer reads the payment as in T7. It then builds one transaction: a compute limit, Squads `vaultTransactionExecute` (the second member executes), and its own Rings `buildTransferTransaction` delivery of tSPYx to the vault. The dealer is the fee payer and partially signs; the member co-signs; send. Balance changes are checked through private syncs of both wallets at the landing slot.

**Measured.** Serialized size against each version's limit: v1 (the SDK's format; compute limit in the message config; limit 4096 B), v0 with a ComputeBudget instruction (limit 1232 B), and v0 with a lookup table (Squads execute accounts only, and every non-signer account). v1 with a lookup table can't be built: version 1 messages carry no address table lookups. The spike sends the first variant that fits without a table. It also records simulated compute units for the combined transaction, the delivery alone and the execute alone, plus the landed transaction's compute units and whether it names the mint.

**Attacks (each must fail).** A1: remove the delivery and reuse the dealer's signature. A2: remove the execute and reuse it (a club taking delivery without paying). B: the club spends the notes behind its payment (a vault → vault transfer through its own proposal, checked by nullifier) before the signed combined transaction is sent. The combined transaction is then sent without preflight, so the failure lands on chain, and the dealer's tSPYx must be unchanged. C: the dealer's Rings delivery instruction with a member as fee payer and no dealer signature. C is only sent if that instruction doesn't already list the dealer as a signer.

**PASS** = it lands with both legs (vault +tSPYx, dealer +SOL exactly), and A1, A2, B and C all fail.

**If PASS: switch the app to atomic settlement.**
1. `src/lib/dealer/server.ts`: replace "deliver, then the club executes" with "settle". The dealer runs the same guard and T7 read, builds the delivery and the member's `vaultTransactionExecute` in one v1 transaction, partially signs it, and returns the base64 transaction. Pure composition goes in a new `src/lib/dealer/settle.ts` with tests: the dealer signs only the message it composed, and the execute targets exactly the quoted `(multisig, transactionIndex)`.
2. `src/lib/squads/instructions.ts`: add the execute builder. The buy screen's last step becomes one "Settle" button: the member's wallet co-signs and sends it through `/api/solana/rpc`, then polls `getSignatureStatuses`.
3. States: a settlement not seen by `lastValidBlockHeight` stays `unknown` until the chain says otherwise (invariant 3). The dealer re-signs only after the old blockhash has provably expired.
4. F9 closes. Open problem 5 (a `failed` delivery keeps the quote) mostly goes away, because a failed settlement spends nothing. Update FAILURE_MODES F9, THREAT_MODEL and CLAIMS.
5. Check first: does the member's browser wallet sign **version 1** transactions? If not, the member signs through an in-app path or the app falls back to dealer-first.

**If FAIL: keep dealer-first.** Record the exact reason (size: bytes against the limit per variant; compute: CU used against 1.4M; or the other error). Add a per-buy cap: the dealer refuses quotes above `DEALER_MAX_BUY_USD`, because it carries the risk that the club never executes after delivery (F9). Show the cap on the quote screen.

## Open
- T8: which programs does `buildTransferTransaction` emit? T7's real proposal held only the Rings pool instruction (no compute budget), which `onlyRingsInstruction` (`src/lib/dealer/preview.ts`) accepts. Still to confirm for an SPL-asset transfer.
- T7 in the app: run `/api/dealer/deliver` end to end on devnet against a real club proposal (C8 stays spike-only until then).
- T6 rerun with a real CoinGecko key (priced).
- Mainnet proof run (Gloam on gloam.trade → club vault, small amount).
- Proof staleness beyond 15 min: re-prove at final approval (design, not a blocker).

## Gotchas found (carried into `CLAUDE.md`)
1. `@heliuslabs/spr`: call `await initializePoseidon()` before `ProgramOwner`/`ShieldedPda`/key derivation.
2. Rings endpoints: give `SprClient` **only** `solanaRpcUrl` (Helius URL with key) + `proofDataSource: "prover"` + `proverTee`. The CloudFront URLs in the npm README return 403.
3. `Wallet.balance(mint)` throws `TRANSACTION_UNKNOWN_MINT` until the wallet has seen that mint, so treat it as 0.
4. Gloam's hosted service is mainnet-only. `network` must match what `baseUrl` serves.
5. Empty `.env` values are `""`, not undefined (use the env schema, never `??`).
7. Turbopack build fails on `@lightprotocol/hasher.rs` (dep of spr): dead `new URL("*.wasm", import.meta.url)` fallback. Fixed with `turbopack.resolveAlias` in `next.config.ts` (3 Dec, build verified).
8. Squads v4 does not store a vault transaction's memo on chain, so a quote can't be bound by memo. It is bound by `(multisig, transactionIndex)`, single-use.
9. T7: `@heliuslabs/spr` 0.9.0-alpha ships only the `transact` **encoder**; `src/lib/rings/transactDecode.ts` mirrors it and refuses trailing bytes. An `account` owner tag means the instruction's own account at that index. The payment proof T7 saw had expiry u64 max (none); the dealer still refuses one with under 120 s left (`PAYMENT_EXPIRING`).
6. SDK transactions are **version 1** (first message byte 0x81). Decode with kit, not web3.js v1.
