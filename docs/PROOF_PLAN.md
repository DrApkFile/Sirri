# PROOF_PLAN

## The verified real run
Devnet: one club, two members, one private contribution, one private buy, end to end, from the deployed app. Signatures are frozen in `evidence/g1-devnet-club-run.json`, written by `scripts/record-run.ts`, never by hand.
Mainnet: one small Gloam (gloam.trade) → club vault payment, in `evidence/g2-mainnet-proof.json`.

## The 60-second judge path
1. Open the live URL → "Try the demo club" (read-only link with a demo club key).
2. See holdings, NAV and member shares, each with "Priced by CoinGecko · <time>".
3. Open "What outsiders see" → the same club on Solscan: no token, no amounts.
4. Click a buy's Solscan link: accounts list, no mint, no token balance change.
5. Try to make the dealer deliver against an unapproved proposal (button in the "Try to break it" panel) → refused `PROPOSAL_NOT_APPROVED`.

## Verify-it-yourself commands
- `npm run verify:privacy -- <signature>` checks a signature for the mint and token-balance changes (A09).
- `curl <url>/api/cg/../../etc` → 400 `CG_PATH_NOT_ALLOWED` (A07).

## Live-attackable guards
| Attack | How | Expected |
|---|---|---|
| Deliver without approval | `POST /api/dealer/deliver` with a pending proposal | 409 `PROPOSAL_NOT_APPROVED` |
| Deliver for less than quoted | proposal paying 1 lamport less | 409 `PAYMENT_MISMATCH` (unit-tested; T7 proved the dealer reads the real amount; live app run pending) |
| Reuse a quote | second deliver with the same quote id | 409 `QUOTE_USED` |
| Proxy escape | `/api/cg/` + non-listed path | 400 `CG_PATH_NOT_ALLOWED` |

## Acceptance IDs
See PRD §10 (A01–A10). Test titles start with the ID.

## Demo
PRD §9. Record each act the moment it works (`demo/` folder, raw clips).
