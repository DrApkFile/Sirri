# CLAIMS

README, UI and submission copy may repeat only **PROVEN** claims. Each row says what the evidence establishes and what it does not.

| ID | Claim | Status | Evidence | Establishes | Does not establish |
|---|---|---|---|---|---|
| C1 | A Squads multisig vault can own a private balance and pay it out only after the members' vote | PROVEN (spike) | `docs/REALITY_SPIKES.md` T1 | Works on devnet with Helius Rings 0.9.0-alpha and Squads v4 2-of-2 | That it works in the Sirri app (pending P0 step 4–8) or on mainnet |
| C2 | Members contribute privately from Gloam | PROVEN (spike) | T4 | A Gloam private payment to a Squads vault address lands on devnet via Sirri's relay | Mainnet via gloam.trade (pending proof run) |
| C3 | Basket buys are private: the chain doesn't show which token or how much | PROVEN (spike, unpriced) | T6 | Two legs with no mint, no token account, no token-balance change | CoinGecko-priced (rerun pending); dealer restocking unlinkability |
| C4 | Every price comes from CoinGecko with its source and time | NOT PROVEN | — | — | — |
| C5 | Shares are fair across contributions at different prices | NOT PROVEN | A02 property test (to write) | — | — |
| C6 | Sirri's server never sees a club key | NOT PROVEN | A10 (to write) | — | — |
| C8 | The dealer only delivers against an approved proposal that pays it exactly | PROVEN (spike); NOT YET PROVEN in the app | T7 (`evidence/spikes/t7-dealer-reads-payment.json`); `tests/adversarial/dealer.test.ts`, `tests/adversarial/proposal-shape.test.ts`, `src/lib/rings/transactDecode.test.ts` | On devnet the dealer read the exact amount from an approved, unexecuted proposal, and tampering showed 0. The app's guard, decoder and shape check pass unit tests | An end-to-end settlement by `/api/dealer/settle` on devnet. For the dealer-first fallback: that the club then executes (F9) |
| C9 | A buy settles atomically: the club's payment and the dealer's private delivery land in one transaction or not at all, and a member can't take the delivery without paying | PROVEN (spike); NOT YET PROVEN in the app | T9 (`evidence/spikes/t9-atomic-settlement.json`, `t9c-delivery-without-dealer.json`), T9b (`evidence/spikes/t9b-member-pays-fee.json`) | On devnet: one v1 tx (dealer pays) and one v0 tx with a lookup table (member pays) landed with both private legs correct and no mint named; stripping either half voids the dealer's signature; if the club spends the payment's notes first, nothing moves; the member can't send the delivery alone | That the Sirri app's own settle transaction lands (needs task 4's run and an evidence file). Phantom (untested) |
| C10 | A member's wallet signs the settlement without changing it | PROVEN for Solflare (owner's run); NOT PROVEN for Phantom | `docs/REALITY_SPIKES.md` W1 | With the dealer's signature already present, Solflare returned the message unchanged | Phantom or other wallets; the app refuses a changed message either way |
| C7 | Works on mainnet | NOT PROVEN | proof run pending | — | — |

## Never claim
- "Fully private" / "anonymous": who transacts with whom is visible.
- "Trustless dealer": the dealer sets prices and sees every trade it fills. (Settlement is atomic, C9, but say exactly that, not "trustless".)
- Anything about real stocks on devnet: those are test mirrors.
