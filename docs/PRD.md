# Sirri: PRD

Status: draft 2, 7 Dec 2026 (D7: atomic settlement; D8: shares ledger). Single source of truth. When evidence contradicts it, record the change in `DECISIONS.md`, update this file, and withdraw dead claims in `CLAIMS.md`.

Event: Long Tail (CoinGecko API × Superteam), **Consumer Apps** track. Deadline **15 Dec 2026 23:59 UTC**. See `briefing/EVENT.md`.

## 1. Goals and non-goals

**Goals**
1. Friends start an investment club on Solana, chip in, buy a theme basket together, and see their share, **without the world seeing what the club holds or how much anyone put in.**
2. Every number a member sees is priced by CoinGecko and labelled with its source and time.
3. Someone new to crypto can create a club, join one, contribute, vote and read their share without help.
4. A judge can verify the privacy claims on Solscan in 60 seconds.

**Non-goals (v1)**
- Mainnet launch with real users' money. Devnet only, plus one small mainnet proof run.
- An RFQ swap inside one Rings transaction (several owners in one proof). Buys settle atomically another way (D7, §3.3).
- Hiding who is in a club or that a club exists (Squads membership is public).
- Custody, KYC, brokerage, real securities. Devnet stock tokens are **test mirrors** priced by CoinGecko.
- Yield, leverage, lending.
- An AI chat assistant.

## 2. Hook, loop, boundary

- **Hook (one sentence):** "An investment club for friends where only the members can see what you own."
- **Loop:** create club → invite friends (link) → each contributes privately → propose a buy → club approves → one transaction pays the dealer and delivers privately → everyone sees their share, priced by CoinGecko → repeat or cash out.
- **Hard core:**
  1. A Squads multisig vault that **owns a Privacy Rings private balance** (proven T1).
  2. Private contributions from members' Gloam accounts (T4).
  3. Private basket buys through a CoinGecko-priced dealer, settled atomically (T6, T9, T9b).
  4. Fund-unit accounting so shares stay fair across contributions at different prices.
- **Boundary statement:** Sirri hides *what* and *how much*. It does not hide *who*: that a vault exists, its members, and that the vault transacted with a member or the dealer are public. The dealer sees every trade it fills.

## 3. Flow and wire formats

### 3.1 Create club
1. Creator connects a wallet (devnet).
2. Picks name, theme (CoinGecko category or xStocks), threshold (default: majority), members (wallet addresses or "invite later").
3. App creates the Squads v4 multisig (`multisigCreateV2`, timeLock 0) and generates a 32-byte **club key seed** in the browser.
4. Vault private address = `ShieldedPda.withViewingKey(vaultPda, ProgramOwner.nullifierKey(), clubViewingKey(seed))`.
5. Vault registers its private address in the Rings user registry **via a Squads proposal** the creator approves (1st action of every club, proposal #1). The create transaction also sends the vault 0.005 SOL for the registry record's rent. A club needing one signature finishes setup at once; otherwise members approve and execute it from the club page, which first checks that proposal #1 registers exactly the address the club key derives.
6. Invite link: `https://<host>/join/<multisigAddress>#k=<seed base64url>&n=<name>&t=<theme>`. The fragment never reaches any server.

### 3.2 Join and contribute
1. Member opens the link and connects a wallet. The app stores the club in the member's browser (localStorage; per-viewer convenience, re-derivable from the link).
2. Member opens a Gloam private account (`openSolanaAccount`, `baseUrl` = Sirri's own `/api/solana/*`, network devnet).
3. Member adds SOL/USDC to Gloam (public deposit leg), then `paySolanaPrivately({ to: vault, asset, amount })` (private).
4. The contribution mints **club units** at the club's value just before it (§6). The browser writes one ledger entry, encrypted with the club key (D8): the payment's signature, the member's wallet, the amount, its USD value with the CoinGecko price, source and time, the club value and units before, and the units minted. Every member's browser checks every entry against the chain before showing shares.

### 3.3 Private buy (atomic settlement, D7)
1. Member picks an asset (CoinGecko-vetted, §6.3) and an amount in USD.
2. `POST /api/dealer/quote` `{ club, assetMint, usd }` → signed quote `{ id, assetMint, assetUnits, payMint, payUnits, expiresAtSec, sig }` plus `terms` (CoinGecko prices with source and time, spread) and the dealer's address. The screen shows it as the referee: the CoinGecko price, its time, the spread, what the club pays and gets.
3. Member creates a Squads proposal containing the vault's **private transfer of `payUnits` to the dealer** (built in the browser with the club key) and approves it, then attaches the quote: `POST /api/dealer/bind` `{ quoteId, sig, multisig, transactionIndex }`. Binding is single-use on both sides and must happen before the quote expires. Other members read the attached terms with `GET /api/dealer/bind?multisig=&index=`.
4. Members approve until the threshold. The buy must settle within `SETTLE_WINDOW_SEC` of binding (the dealer's price risk).
5. Any member: `POST /api/dealer/settle` `{ multisig, transactionIndex, member }`. The dealer runs the delivery guard (approved proposal, only the Rings pool, pays the dealer exactly `payUnits` of `payMint` read with its own keys (T7), proof not expiring, vault registered, the member may execute). It builds one **version 0** transaction: fee payer the member, ComputeBudget limit, Squads `vaultTransactionExecute` (the member executes), its Rings delivery to the vault; compressed with the club's lookup table (created by the dealer on the first buy; never a mint). It simulates it, **signs first**, and returns it. It sends nothing.
6. The browser checks the transaction before the wallet sees it: v0, the member pays, only ComputeBudget limit + this proposal's execute + the Rings pool, the member appears nowhere else, the dealer's signature is valid, the table holds no known mint, and the delivery decrypts with the club key to exactly the quoted units of the quoted asset. Any mismatch: nothing is signed.
7. The member's wallet signs through the adapter; the browser refuses a changed message, sends through `/api/solana/rpc` and polls: landed, failed (nothing moved on either side) or unknown (check Solscan; never resent blindly).
8. Holdings update from the vault's decrypted balance.

**Fallback (dealer-first, D4):** `POST /api/dealer/deliver` delivers against the approved proposal and the club executes after. Kept in the code and documented; the app's buy screen uses settlement.

### 3.4 Cash out (P1)
A member's units are redeemed at NAV. The vault pays the member privately (Squads proposal). Units burn.

## 4. Architecture and owners

| Layer | Where | Owns |
|---|---|---|
| UI | `src/app/(ui)`, `src/components` | Screens, wallet connect, plain-language copy |
| Pure core | `src/core` | Money, units, NAV, quote maths, state machines, error codes. **No network, no framework imports.** |
| CoinGecko | `src/lib/coingecko` + `src/app/api/cg/[...path]` | Allow-listed proxy, strict schemas, key server-side |
| Rings | `src/lib/rings` | Vault keys, sync, transfer builders (`@heliuslabs/spr` 0.9.0-alpha) |
| Squads | `src/lib/squads` | Create club, propose, approve, execute (`@sqds/multisig` 2.1.4) |
| Gloam relay | `src/app/api/solana/*` + `src/lib/solanaRings` (vendored, MIT) | Devnet RPC/indexer proxy and fee relay for the Gloam SDK |
| Dealer | `src/lib/dealer` + `src/app/api/dealer/*` | Quotes (CoinGecko), delivery guard, inventory |

## 5. Vocabulary

- **Club**: a Squads multisig plus its vault PDA.
- **Club key**: the 32-byte seed shared via the invite fragment. It lets you *see* the vault's private balance, not spend it.
- **Private balance**: Rings notes owned by the vault PDA.
- **Unit**: a member's share of the club. NAV per unit = club value / units outstanding.
- **Dealer**: Sirri's market maker. It holds inventory in Rings and quotes from CoinGecko.
- **Test mirror**: a devnet token standing in for a mainnet asset (e.g. tSPYx ↔ SPYx), priced with the mainnet asset's CoinGecko price, and labelled "test mirror" everywhere.

## 6. Core engine

### 6.1 Valuation (`core/nav.ts`)
1. Inputs: holdings `{mint, amountBaseUnits, decimals}`, prices `{mint → {usd, source, pricedAt} | UNPRICED}`, `now`.
2. Each holding is valued in integer micro-USD (BigInt).
3. Any holding without a price, or with a price older than `PRICE_MAX_AGE_SEC`, makes the NAV **`incomplete`**. It is listed with `—`, never zero.
4. Result: `{ kind: "complete", navMicroUsd, lines } | { kind: "incomplete", partialMicroUsd, missing: mint[], lines }`.

### 6.2 Units (`core/units.ts`)
1. First contribution: units = contribution micro-USD (1 unit = $0.000001 at start).
2. Later: units = contribution × unitsOutstanding / NAV (floor). **Refuses** if NAV is incomplete (`NAV_INCOMPLETE`) or zero.
3. Redemption: payout = units × NAV / unitsOutstanding (floor).
4. Invariant (property-tested): no sequence of contributions and redemptions lets a member extract more value than they put in, beyond price moves. Rounding always favours the club.

### 6.3 Vetting (`core/vetting.ts`, P1)
From CoinGecko onchain `tokens/{address}/info` and `top_holders`:
- mint or freeze authority present → warn
- top-10 holders above `CONCENTRATION_WARN_PCT` → warn
- GeckoTerminal score below `GT_SCORE_WARN` → warn
- missing data → `unknown`, never "safe"

Output is plain-language reasons with the endpoint each came from.

### 6.4 Quote (`core/quote.ts`)
`units = floor(usd / assetUsd × 10^decimals)`; `pay = ceil(usd × (1 + spreadBps/10⁴) / payUsd × 10^payDecimals)`. Refuses if either price is missing or stale. TTL `QUOTE_TTL_SEC`.

## 7. State machines (`core/states.ts`)

- **Settlement (atomic buys, D7)**: `quoted → bound → approved → signed → settled | failed | unknown` | `expired` | `refused(code)`.
  - `failed` moved nothing on either side. `unknown` has **no resubmit edge**: only a chain observation (settled, or blockhash expired and absent) moves it.
- **Trade (dealer-first fallback)**: `quoted → proposal_created → approved → delivered → paid` | `expired` | `refused(code)` | `unknown`.
  - `unknown` has **no resubmit edge**: it needs a human to check Solscan.
  - `delivered` without `paid` after `PAYMENT_GRACE_SEC` → `unpaid` (dealer loss, recorded).
- **Contribution**: `building → sent → landed | failed | unknown`.
- **Club setup**: `multisig_created → vault_funded → vault_registered`.

## 8. Security model

See `THREAT_MODEL.md`. Key guards:
- The dealer signs a settlement only for an **approved** proposal whose decoded transfer exactly matches the quote, and signs only messages it composed. The member's browser checks the dealer's transaction before signing.
- Quote ids are single-use.
- The CoinGecko proxy only allows listed paths.
- The relay enforces Gloam's own relay policy.
- No server ever sees a club key. The shares ledger reaches the server only as ciphertext (D8).

## 9. Demo script (≤ 3 min)

| t | Act | Shows |
|---|---|---|
| 0:00 | Problem: friends investing together today means one person's wallet, or a group chat and trust | Hook |
| 0:20 | Ada creates "Tech Ten" (theme from CoinGecko categories), invites Tunde by link | Create, invite |
| 0:45 | Tunde contributes $5 privately from Gloam; dashboard shows units and share | Private contribution, units |
| 1:10 | Propose "buy $2 of SPYx": CoinGecko-priced quote with source and time | CoinGecko as price source |
| 1:30 | Both approve; Tunde completes the buy: one transaction pays the dealer and delivers | Squads vote, atomic private buy |
| 1:55 | Dashboard: holdings, NAV, each member's share, all CoinGecko-priced and attributed | Consumer clarity |
| 2:15 | "What outsiders see" panel and Solscan side by side: no token, no amounts | Privacy proof |
| 2:40 | Honest limits; mainnet proof run link | Trust |

## 10. Test list (mirrors the demo claims)

| ID | Claim | Test |
|---|---|---|
| A01 | NAV never counts an unpriced holding as zero | `core/nav.test.ts` |
| A02 | Units are fair: property test, no extraction beyond price moves | `core/units.test.ts` |
| A03 | Contribution refused while NAV is incomplete | `core/units.test.ts` |
| A04 | Quote refuses stale or missing prices | `core/quote.test.ts` |
| A05 | Dealer refuses delivery unless the proposal is approved and its transfer matches the quote exactly | `tests/adversarial/dealer.test.ts` |
| A06 | Quote ids are single-use | `tests/adversarial/dealer.test.ts` |
| A07 | CoinGecko proxy refuses paths outside the allowlist | `tests/adversarial/cg-proxy.test.ts` |
| A08 | Trade state `unknown` has no resubmit edge | `core/states.test.ts` |
| A09 | The private legs name no token and change no token balances (live, devnet) | `scripts/verify-privacy.ts` → `evidence/` |
| A10 | Club key never leaves the browser (no request body or URL contains it) | `tests/adversarial/club-key.test.ts` |
| A11 | The member's browser refuses a settlement transaction that differs from the buy (other proposal, extra program or price instruction, the member charged elsewhere, a mint in the table, a bad dealer signature, a delivery that isn't the quoted units) | `tests/adversarial/settle-check.test.ts` |
| A12 | Shares refuse a ledger that doesn't chain, claims a payment twice, or holds an entry the chain doesn't confirm | `src/core/shares.test.ts` |

## 11. Priorities

- **P0:** create club; invite link; Gloam contribution; dashboard with CoinGecko NAV and units; private buy via dealer; privacy panel; attribution; A01–A10.
- **P1:** theme discovery (categories, xStocks); vetting; cash-out; price charts; mobile polish at 390 px.
- **Never in this build:** an RFQ swap inside one Rings proof, mainnet for users, AI chat, notifications, yield.

## 12. Build order

Record each demo act the moment it works.
1. Core + tests (A01–A04, A08).
2. CoinGecko proxy + schemas (A07).
3. Vendored relay routes running inside Next.
4. Create club + vault registration.
5. Gloam contribution.
6. Dashboard.
7. Dealer quote/deliver (A05, A06).
8. Private buy end to end (atomic settlement, D7).
9. Privacy panel + `verify-privacy` (A09).
10. P1 items.
11. Mainnet proof run.
12. README / submission.

## 13. Definition of finished

- `npm run gate` passes from a clean clone.
- Every demo act was recorded from the real app on devnet.
- `CLAIMS.md` has no PROVEN claim without an evidence file or test.
- The README's judge path works on the deployed URL.
- The X post is live (tags @coingecko_api, @superteam). Submitted before 15 Dec 23:59 UTC.

## 14. Submission mapping

| Field / criterion | Where |
|---|---|
| Live app / demo | Vercel URL (devnet) |
| Repo | public GitHub |
| Video ≤ 3 min | §9 |
| README "How Coingecko API is used" | endpoint table generated from `src/lib/coingecko/endpoints.ts` |
| README "How Solana is used" | Squads, Rings (vault-owned private balance), Gloam relay, dealer legs, with Solscan links |
| Screenshots | dashboard, quote, privacy panel, Solscan |
| Attribution | `components/CoinGeckoAttribution.tsx` on every priced screen |
| Usefulness | friends' clubs, plain language (§2) |
| CoinGecko used well | Analyst endpoints: onchain multi-token prices, token info, top holders, RWA/xStocks, categories |
| Execution | gate + judge path |
| Solana integration | Squads + Rings + Gloam + dealer |
| Design + demo | §9 |

## 15. Judge Q&A

- *"Isn't this just a multisig?"* The multisig only votes. The money sits in a Rings private balance **owned by the multisig's vault**, a combination we proved on devnet (T1), and buys settle privately (T6).
- *"Who can see holdings?"* Anyone with the club key (members). Not Sirri's server, not the public. Spending still needs the vote.
- *"Is the dealer a trust point?"* For prices and privacy, yes: it sees every trade it fills. Not for settlement: the club's payment and the dealer's delivery land in one transaction or not at all (T9, T9b). Stated in the app.
- *"Why devnet?"* Tokenized stocks don't exist on devnet. We use labelled test mirrors priced by the real asset's CoinGecko price, plus one real mainnet proof run.
- *"Is Gloam endorsing this?"* No. We run Gloam's MIT-licensed relay code ourselves.
