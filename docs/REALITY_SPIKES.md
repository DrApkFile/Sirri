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
