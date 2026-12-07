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
| C8 | The dealer only delivers against an approved proposal that pays it exactly | PROVEN (spike); NOT YET PROVEN in the app | T7 (`evidence/spikes/t7-dealer-reads-payment.json`); `tests/adversarial/dealer.test.ts`, `tests/adversarial/proposal-shape.test.ts`, `src/lib/rings/transactDecode.test.ts` | On devnet the dealer read the exact amount from an approved, unexecuted proposal, and tampering showed 0. The app's guard, decoder and shape check pass unit tests | An end-to-end delivery by `/api/dealer/deliver` on devnet. That the club then executes: it can still fail to pay (F9) |
| C7 | Works on mainnet | NOT PROVEN | proof run pending | — | — |

## Never claim
- "Fully private" / "anonymous": who transacts with whom is visible.
- "Trustless dealer": the dealer sees trades and delivers first.
- Anything about real stocks on devnet: those are test mirrors.
