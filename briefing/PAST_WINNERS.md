# PAST_WINNERS — what won, and why

Researched: 2026-12-02
Primary sources: hackathons.solana.com/hackathons/stocklana (results + project pages), github.com/Faadil1/cresco (README, CLAUDE.md), coingecko.com/en/api/mcp-hackathon, coingecko.com/learn/mcp-hackathon-winners-2025 (search snippet only; page refused fetch).

## Stocklana (Solana Foundation, Sep 2026) — the closest comparable event

One week, tokenized stocks on Solana. 1,182 registered, **604 submissions**. Main judging question: "could this be a real app that people will actually use?" plus real user/problem, working end-to-end demo, clear reason to be on Solana, execution quality. Advice given: "pick one wedge and make it excellent."

| Place | Prize | Project | One line |
|---|---|---|---|
| 1 | $35k | Roster Finance | Fully collateralized options on tokenized stocks; max loss = premium; 14 markets live |
| 2 | $20k | **Draw** (@joshua, github Nnadijoshuac) | Spend tokenized shares without selling: one-click checkout borrows USDC on Kamino against xStocks and pays the merchant |
| 3= | $15k | Neo | Non-US access to US stocks/ETFs with auto-rebalancing |
| 3= | $15k | **CRESCO** (@faadil + @0xbeni) | Family finance: guardian sets a standing limit, teen acts inside it, exceptions approved once onchain |
| 3= | $15k | Xorr Finance | AI agents trade tokenized stocks inside user rules + revocable onchain permission |

Note: the "$20k kids/stocks" project is two winners merged. The $20k one is **Draw** (payments). The kids/family one is **CRESCO** ($15k, 3rd tied).

### CRESCO — why it won (intentionality)

- **One primitive, said in one line:** "Act alone inside the rules. Ask once for the exception." Not "parental approval software" — a new authority model (standing limit + exact single-use exception).
- **Solana justified honestly:** README admits a normal backend could copy the UI; Solana is used because the limit is enforced *in the same execution path that moves the money*.
- **Canonical demo a judge can reproduce in 2 minutes:** $5 trade allowed, $12 refused, one-time $12 approval, changed to $11 → refused, replay → refused, standing limit unchanged. Each step has a named program error (`AllowanceActionMismatch`, `AllowanceAlreadyUsed`).
- **Fail-closed states:** ALLOW / REFUSE / PENDING / UNKNOWN; unprovable execution never shown as success. Stale or missing market data can block an action but can never grant authority. Learning XP can never widen a limit.
- **"Real failure > fake success":** every build keeps at least one real negative event (unfunded Devnet payer, faucet rate limit, wrong input shape) as evidence, with the lesson and mitigation.
- **Truth boundary:** explicit "Proven now" vs "Not claimed" lists (no mainnet, custody, brokerage, real securities, KYC). Receipts table links each claim to an Explorer tx.
- **Expert quote** from a founder in the same space, used with permission.
- **Process:** heavy agent guide (CLAUDE.md with gates, state files, "never self-issue a completion"), CI proofs, 142 unit tests, WebKit mobile tests. They kept building after the hackathon (Colosseum World's Fair version).
- **Takeaway:** the judges weren't rewarding the kids theme. They rewarded a sharp primitive, provable onchain enforcement, and visible honesty about limits.

### Draw — why it won

- Clear real-world wedge: rich people borrow against stock instead of selling; everyone else has to sell. Draw gives that to anyone, at checkout.
- **Didn't build what already exists:** uses Kamino for lending, builds only the checkout + risk layer.
- **Deliberate risk numbers:** 35% LTV (vs Kamino's 55% max / 65% liquidation) to survive weekend gaps; refuses loans if the token drifts >2% from the share price, using a 24/7 redemption-rate feed because equity feeds freeze when markets close (exactly when risk is highest).
- Atomic 17-instruction tx: merchant is never left unpaid. Zero-SOL wallet can pay (fee payer covers rent). Merchant integrates with one script tag.
- Tested on a mainnet fork with real reserves; 29 risk-engine tests; write-up candid about gaps (short webhook retries, synthetic-only peg tests, issuer freeze authority).

### Bounty winners — pattern

Games and terminals won sponsor bounties (PreCall weekly IPO-call game, AgarIPO, Pretape terminal, Tearsheet). Sponsor bounties reward "uses our product centrally" more than depth.

## CoinGecko MCP Hackathon (Jul–Aug 2025) — the only past CoinGecko-run event

- Criteria were Most Useful / Most Innovative / Community Love (public voting on social engagement), plus 7 extra winners. Each won a 1-yr Analyst key + Claude credits.
- Winners named in public sources: **Crypto Trading Simulator** (Most Useful — $1,000 virtual cash, trades on live CoinGecko data); **GeckoPilot** (Community Love — conversational AI analyst, 2,000+ votes); a project rendering liquidity data as an animated network; voice-driven market intelligence.
- That event was AI-chat heavy and rewarded social reach. **Long Tail is different:** no community vote, and five product criteria plus a track lens. A chat analyst wrapper would land in the most crowded cluster.

## Consumer winners at comparable Solana hackathons

- **Cypherpunk (Colosseum, Oct 2025) Consumer track:** Capitola (one place to bet across all prediction markets at the best price), Superfan (fans fund artists through a record-label token), Fora (social trading inside group chats), Toaster.trade, Nomu.
- **Frontier (Colosseum, Apr–May 2026, 2,857 entries), consumer-facing winners:** Peaks (AI theme portfolios), Alpha Group Trading (friends trade together in groups), WeLikeSports (fantasy pools that earn from interest on pooled money, not a house cut), JK Index (trading-card pricing and market data), YieldCompass (yield search showing *realized* APY and risk scores), Cesto (theme baskets across RWAs, prediction markets and perps), KinnectFi (neobank for the Philippine diaspora), Traded.gg, Mentioned, Memetic Machines.
- **Radar (2024):** Marshmallow (kids' financial literacy with onchain tools), 2nd in DAOs track.
- **Privacy Hack (Solana Foundation, Jan 2026):** Veil won Best Overall in the Aztec track ("like Venmo or Wise but private"; its builder said he leaned on existing ecosystem pieces rather than novel tech). Arcium track: Bench (private opportunity market). Others: Privacy Cash, Nova Wallet, Anoncoin, Mixoor, ShadowWire.
- **Crypto World's Fair (Sep–Oct 2026):** winners not announced yet (Colosseum says mid-December).

### Patterns in consumer winners
1. **Money with friends or groups:** group trading, group chats, pooled fantasy sports, fan-funded artists.
2. **One named population:** a diaspora (Philippines), families, non-US investors, remote founders in India.
3. **A familiar product, made fairer with crypto:** Venmo/Wise but private; borrowing against shares like private banks offer; fantasy sports with no house cut.
4. **Honest numbers for a niche market:** realized APY instead of advertised APY; collector-driven card prices. This is the closest match to "CoinGecko data drives the product."
5. **Theme baskets:** pick a theme, own it in one tap.

## Cross-event lessons for Long Tail

1. One primitive or wedge, explained in one sentence, beats a feature list.
2. Say plainly why Solana is needed, and enforce something onchain that a server couldn't.
3. A reproducible 2-minute judge path with named refusals.
4. Fail closed; show UNKNOWN instead of fake success; publish what is *not* claimed.
5. Reuse existing protocols and build only your own layer on top.
6. Risk parameters chosen on purpose and explained (Draw's LTV, peg guard).
