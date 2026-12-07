# STAKEHOLDERS — who is behind Long Tail and what they want

Researched: 2026-12-02
Sources: Unchained / Yahoo Finance / Solana Compass / Bitcoin Insider coverage of the 17 Nov 2026 Breakpoint deal; Bobby Ong interviews and op-eds (Traders Magazine Jul 2026, TechFlow Nov 2026, CoinGecko Insights launch Apr 2026); Builder Kit source (cg-growth/content); track listings.

## Who

| Person / group | Role | What they're into (evidence) |
|---|---|---|
| **Bobby Ong** | CoinGecko co-founder & CEO | "Anything that can be tokenized will be tokenized"; expects 1B tokens; 39% of CoinGecko's 50M+ tokens are on Solana. Says raw data isn't enough: **context is the missing layer** (launched AI Insights linking data + news + onchain activity, Apr 2026). Writes about RWAs: what you can *actually trade* today, not hype. Bullish on stablecoins, ETFs, tokenized assets. |
| **TM Lee** | Co-founder (CS, Purdue) | Engineering side; less public. |
| **Solana Foundation** (Vibhu Norby, CPO) | Now **majority owner** of CoinGecko (17 Nov 2026) | Plans Solana-powered trading and DeFi tools inside CoinGecko, GeckoTerminal and the mobile app; wider coverage of RWAs, derivatives and equities. CoinGecko says its methodology stays public and independent. |
| **CoinGecko API Growth team** | Wrote the Builder Kit, own the listings (posted by "Abhishek"; Sean Tham is CoinGecko staff on Earn) | Likely judges. Their kit shows their taste: every number from a tool call, fail closed, your scores labelled as yours (not CoinGecko fields), attribution, server-side keys, an `xray.json` that maps every UI element to its endpoint. |
| **Superteam Earn** | Platform / co-host | Wants working products from real people ("a real person must own the entry"); kit asks you to post on X tagging @coingecko_api and @superteam. |

## What they're trying to get out of this hackathon (read from the incentives)

- **Prizes are mostly API plans** ($84k of $109k). The goal is developer adoption and paid conversion, so they want entries that *need* the paid tier: megafilter, wallet PnL/trades/balances/transfers, top holders/traders, news/insights, RWA endpoints.
- **Solana-native onchain use**, now that the Foundation owns them. They want products that make CoinGecko look like Solana's data layer: wallets, transactions, payments and programs, not just charts.
- **Long-tail coverage as the story:** 51M+ tokens and tokenized stocks/ETFs/commodities ("from Bitcoin to tokenized stocks").
- **Trust:** methodology stays public; the kit makes you label your own scores. Anything that could pass fabricated or unlabelled numbers off as CoinGecko's is a red flag to them.
- **Trading is their next product.** Tools that help people find, size and check trades on Solana match the Foundation's stated plan, so they are likely to be read favourably.

## Implications

- Use at least 2–3 Analyst-only endpoints, and use them essentially, not decoratively.
- Ship an endpoint-to-UI map like their `xray.json`; it speaks their language.
- Add **context** (why / what it means), not just numbers. That's Bobby's thesis.
- Tokenized stocks/RWAs and Solana trading flows match where the company says it's heading.
