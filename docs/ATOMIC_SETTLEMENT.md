# Atomic settlement: how the app buys

Status: **decided (D7, 7 Dec 2026): option (c)**, being built into the app. Chain evidence: T9, T9 check C, T9b (`REALITY_SPIKES.md`). Wallet evidence: the owner's Solflare run of `/dev/wallet-signing` (W1). Dealer-first (`/api/dealer/deliver`) stays as the documented fallback.

This is not an RFQ swap: the dealer builds one transaction that holds the club's already-approved Squads execute plus its own Rings delivery, signs it first, and a member's wallet signs it last and sends it.

## The decision (D7)
- **Shape:** version 0, compressed with **the club's own lookup table** (never a mint, never anything asset-specific), **the member is the fee payer**, a ComputeBudget `SetComputeUnitLimit`, then Squads `vaultTransactionExecute` (the member executes), then the dealer's Rings delivery exactly as the SDK built it.
- **Order:** the dealer signs **first**, on the server. The member's wallet signs **last**, through the wallet adapter (`signTransaction`, web3.js `VersionedTransaction`, the club-creation path), and the browser sends it.
- **Why not the flipped order** (wallet first, dealer after): Solflare changes a message when it is the only signer (W1), so the bytes the dealer would co-sign are not the bytes it agreed to.
- **The dealer's pre-signature locks the message.** Any wallet edit after the dealer signed voids the dealer's signature, so an edited transaction cannot land. The browser also compares the wallet's returned message with the one it sent, byte for byte, and refuses to send a changed one.
- **Why not (a):** v1 can't pass through web3.js 1.99 or the wallet adapter (W1).
- **Why not (b)** (dealer pays the fee): it also passed in the wallet, but (c) leaves the dealer paying nothing for a buy that never gets sent, and T9b proved it on chain.
- **The table:** one per club, created by the dealer (dealer pays rent, dealer is the authority) lazily on the club's first buy. It holds only accounts that are the same for every buy of that club: the multisig, the vault and the Rings pool accounts the transaction already names. Never the two per-buy proposal PDAs, never a mint, and never any address the app knows as a mint, which includes the System program (Rings files SOL under its address). T9b measured its table (which did hold the System program) at 1,085 of 1,232 B; leaving the System program out costs about 31 B more, an estimate until the app's first settlement is measured. **Measured 8 Dec (live run 3, `2oEXgrz7…`): 1,116 of 1,232 B**, 304,668 CU, the top of the ≈1,085–1,116 B estimate, with a 5-address table. But that table also listed the two Rings record accounts the settlement creates, which are new on every buy (see STATUS, cost per buy), so the next buy would have needed a new table. Fixed: the table leaves out accounts that don't exist yet; that costs 2 × 31 B, so expect ≈1,178 B (56 B under the limit).

## In the app (built 7 Dec, not yet run end to end)
| Step | Where |
|---|---|
| Price with CoinGecko as referee | `POST /api/dealer/quote` (now also returns the dealer's address and the CoinGecko prices), `src/components/buy/QuoteReferee.tsx` |
| Propose the club's private payment + the proposer's approval (one or two wallet prompts), then attach the quote | `src/lib/club/buy.ts` (`buildBuyProposal`, `attachQuote`), `POST /api/dealer/bind`, guard `checkBinding` |
| Other members see the attached terms and approve | `GET /api/dealer/bind`, `src/components/buy/OpenBuys.tsx` |
| Dealer: guard (`checkSettlement`), T7 read, delivery, execute, club table, compose, simulate, sign first | `POST /api/dealer/settle`, `src/lib/dealer/settle.ts`, `settleServer.ts`, `table.ts`, `settleIssue.ts` |
| Browser check before the wallet (A11), including the delivery decrypted with the club key to exactly the quoted units | `src/lib/dealer/settleCheck.ts`, `src/lib/club/buy.ts` (`requestCheckedSettlement`) |
| Wallet signs through the adapter; a changed message is refused; send and poll | `src/lib/solana/browser.ts` (`signPresigned`, `sendSigned`) |
| Result with Solscan link and what outsiders see | `src/components/buy/SettleResult.tsx` |

The dealer runs its own composition through the member's check before returning it. While a signed settlement's blockhash is live, the same member gets the same transaction back and anyone else gets `SETTLEMENT_PENDING`. Attachments and issued settlements are in memory (F7, F16).

## What T9 showed (devnet, 7 Dec 2026)
- One version 1 transaction: compute limit in the message config, Squads `vaultTransactionExecute` (a member executes), then the dealer's Rings delivery. Fee payer: the dealer. **1,208 B of 4,096. 304,460 CU used. Fee 10,000 lamports (two signatures).** No mint in the account list; 0 token-balance changes. Private balance deltas correct on both sides. [Combined tx](https://solscan.io/tx/5NPnuM9xBTpQB7BkboBAnG3nX7oXVjutbADdGTVmvWMes4iwNHAGvvRdypiSZSQ8uki76oakVdN2YYTkNs1kWJLP?cluster=devnet)
- Stripping either half voids the dealer's signature (A1, A2 refused).
- If the club spends the payment's notes first, the whole transaction fails on chain (Rings `Custom 7043` inside the Squads execute) and the dealer keeps its tSPYx (B). [Failed tx](https://solscan.io/tx/2BgfxtCLm5eNpc75UossVPHzFjDFHQrcgiVwm2euimtkXJ5gnn96RpiULXdyYiyr1HjyUosY4UeqWq6mLyKa26nn?cluster=devnet)
- **C passed (`T9_ONLY=C`):** the member receives the dealer-signed transaction and can read the dealer's delivery (with its proof) out of it, but can't send it alone. With the dealer left in as a non-signer the Rings program refuses it (`Custom 20009`); with the member put in the dealer's place the proof fails (`Custom 7008`, the proof binds the payer). The dealer-signed control simulated cleanly, and the dealer kept its tSPYx. `evidence/spikes/t9c-delivery-without-dealer.json`

## Build plan (all options shared this)
For (c), read "the dealer is the fee payer" in steps 1 and 4 as "the member is the fee payer, and the dealer signs only through its delivery".
1. **Pure composition, `src/lib/dealer/settle.ts` (+ tests).** Input: the quote, the T7 payment read, the delivery instructions, the execute instruction, a lifetime. Output: the compiled message. Tests: the execute targets exactly the quoted `(multisig, transactionIndex)` and names the member as executor; the only other instructions are the dealer's Rings delivery (and, for (b), one ComputeBudget instruction); the dealer is the fee payer; the delivery goes to the quoted vault for the quoted units; the dealer signs only a message this function composed.
2. **`src/lib/squads/instructions.ts`:** add the `vaultTransactionExecute` builder (the T9 spike's call, `member` = the signing member).
3. **Dealer route `POST /api/dealer/settle`** (replaces "deliver" for atomic clubs). Same guard and T7 read as today (`server.ts`), plus: the member's address must be a club member with execute permission. It returns the dealer-signed transaction (base64) and its `lastValidBlockHeight`. It sends nothing and moves nothing, so a refusal or a timeout costs nobody anything.
4. **Browser, before the wallet sees it:** decode the returned transaction and re-check items in step 1 (the member must not trust the dealer either): right multisig and index, right recipient vault, only the expected programs, the dealer pays the fee. Any mismatch is a refusal with a `RefusalCode`; nothing is signed.
5. **Send:** the member's signed transaction goes through `/api/solana/rpc` `sendTransaction`; poll `getSignatureStatuses`. Not seen by `lastValidBlockHeight`: state `unknown` until the chain answers (invariant 3); never resend blindly. The dealer re-signs a new blockhash only after the old one has provably expired (`isBlockhashValid` false), so two valid copies never exist at once.
6. **States:** `quoted → approved → settling → settled | failed | unknown`. A `failed` settlement spent nothing on either side, so the quote can be released and re-used for the same proposal (open problem 5 goes away for atomic buys).
7. **Docs:** FAILURE_MODES F9 closes for atomic buys; THREAT_MODEL gains "member lifts the delivery" (answered by C) and "dealer composes a hostile message" (answered by step 4); CLAIMS gets a row only when the app's own settle transaction has landed and has an evidence file.
8. **Buy screen:** the last step becomes one "Settle" button (quote shown → approve → settle).

## Option (a): the version 1 transaction as built
**Use it if** Phantom and Solflare both co-sign a v1 transaction and hand back the message unchanged (check below).

- The dealer composes exactly what T9 sent: v1, `computeUnitLimit` 1,400,000 and `loadedAccountsDataSizeLimit` 64 MiB in the message config, execute + delivery. 1,208 B leaves about 2.9 KB of room (a second delivery leg or an SPL asset's extra accounts fit).
- The wallet must be called through Wallet Standard `solana:signTransaction` with the raw wire bytes. Our current `signAndSend` (`src/lib/solana/browser.ts`) and the wallet adapter go through web3.js `VersionedTransaction`, which can't parse v1, so settlement gets its own signing path: `adapter.wallet.features["solana:signTransaction"].signTransaction({ account, transaction: bytes, chain })`.
- Decode with kit (`getTransactionDecoder`) and compare the returned message byte for byte with the one sent; keep the dealer's signature.
- No lookup table, nothing to create or maintain on chain.

## Option (b): fallback, v0 with a lookup table + ComputeBudget
**Use it if** either wallet refuses v1, rewrites it, or drops the dealer's signature.

- Measured by T9: v0 **without** a table is 1,237 B, 5 B over the 1,232 limit, so the table is required. With a table of the 7 Squads execute accounts: 1,054 B; of all 8 non-signer accounts: 1,023 B. The compute limit moves from the message config to a ComputeBudget `SetComputeUnitLimit` instruction (1,400,000 as in T9; tighten once the app's simulation numbers are in).
- Every wallet signs v0 today, through the existing adapter path (`VersionedTransaction.deserialize`, `signTransaction`).
- **The table.** T9's tables held every account of the transaction, including the two that change per buy (the proposal's transaction and proposal PDAs). In the app the dealer keeps one table per club: static Rings pool accounts, the Squads program config, the multisig and the vault, added at club setup. Leaving the two per-buy PDAs out costs about 2 × 31 B, so **≈1,085–1,116 B (estimate; measured 1,116 B on 8 Dec, see above)**. If it no longer fits, the dealer extends the table with the two PDAs per buy and waits one slot before using it (one more dealer-paid transaction per buy).
- **Privacy rule for the table:** it must never hold a mint or anything asset-specific. T9's transaction names no mint, so this holds as long as the table is built only from the transaction's own accounts. Add a test that the table contents equal a fixed list plus club addresses.
- The browser check in step 4 must also resolve the table and check its contents, because the table's addresses aren't in the signed message.
- Costs over (a): a table to create (dealer pays rent), one more failure mode (table not yet active, `AddressLookupTableNotFound`/stale), and a little more browser code.

## Option (c): v0, the member pays the fee (spike T9b, PASS 7 Dec)
**T9b passed** (`evidence/spikes/t9b-member-pays-fee.json`): v0, member as fee payer, table without the mint, 1,085/1,232 B, 308,325 CU. Variant to note: the wallet test page also has "wallet signs FIRST, server co-signs after", for a wallet that won't sign after someone else.

**Use it if** T9b passes and the wallets sign the "v0, wallet is fee payer, another key already signed" row but not a co-signer row (Solflare hung on both co-signer rows in the first page version, 7 Dec; see `REALITY_SPIKES.md`).

- As (b), but the member's wallet is the fee payer; the dealer is a signer only through its Rings delivery, used exactly as the SDK built it. Dealer signs first, the member last.
- The member pays about 10,000 lamports per settlement instead of the dealer.
- Step 4's browser check changes: the member is the fee payer, and the dealer's only role is inside its delivery.
- Not usable until T9b has passed **and** the fixed wallet page shows ✓ for that row. The app's buy flow does not change before both.

## How it was chosen (kept for the record)
**Note (7 Dec):** option (a) is v1, and v1 can't go through the wallet adapter the app uses today: web3.js 1.99 can't serialize a v1 message, so the adapter fails before the wallet sees it. (a) would need the raw Wallet Standard call, which is the path that hung in Solflare. (b) and (c) are v0 and use the club-creation path unchanged.
1. Run the dev page `/dev/wallet-signing` (dev server only) with Phantom, then Solflare. The deciding row is "v1, co-signer after a fee payer": it must show ✓ (`messageUnchanged`, `walletSigned`, `walletSignatureValid`, `earlierSignaturesKept`). Also note what each wallet declares for `supportedTransactionVersions`.
2. Both ✓ → (a). Either ✗ → (b), and record which wallet failed and how in `REALITY_SPIKES.md`. Co-signer rows ✗ (or timed out) but "v0, wallet is fee payer, another key already signed" ✓ in both → (c), if T9b passed.
3. Neither shape works in a wallet → keep dealer-first with the per-buy cap (`DEALER_MAX_BUY_USD`), as written in the T9 FAIL plan.
