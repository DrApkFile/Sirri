# IDEA_CHECK

Researched: 2–3 Dec 2026. Evidence is in `briefing/LANDSCAPE.md` and `briefing/PAST_WINNERS.md`.

- **One sentence a non-specialist gets:** "An investment club for friends where only the members can see what you own."
- **Hard core behind the hook:** a Squads vault that owns a *private* balance (Rings PDA ownership, T1); private contributions from Gloam (T4); private buys through a dealer with a fail-closed guard (T6 + guard); fair unit accounting over CoinGecko NAV with property tests.
- **Delete-the-model test:** there is no model in the product, so nothing is left to remove.
- **Crowding:** Consumer Apps had about 9 repos versus about 25 near-identical AI-agent scouts (day 2). No private-holdings club was found in the hackathon's repos. The Sirri name was checked for conflicts.
- **CoinGecko use is load-bearing, not decorative:**
  - every NAV, unit and quote depends on `/simple/token_price/solana` + `/simple/price`
  - vetting uses `/onchain/.../info` + `top_holders`
  - themes use `/coins/categories` and xStocks RWA endpoints
- **Solana use is meaningful:** Squads multisig, Rings private balances, Gloam private payments, and a private dealer flow.
- **Newcomer lens:** the copy is plain language with no jargon in the main flow. Test-mirror labelling is explicit.
- **Biggest risks:**
  1. The dealer's payment check (T7).
  2. Rings alpha API churn.
  3. Devnet indexer lag during the demo. Record early.
- **What would make us narrow the claim:** if T7 fails, the buy flow becomes "members verify, then the dealer delivers". The trust point is stated in the app, and C8 stays PARTIAL.
