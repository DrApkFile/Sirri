# Judging guide

Sirri is a social investing app where friends form private clubs and trade together on Solana, using CoinGecko data as the referee. You find tokens in Research and find people in public communities.

This page maps each Long Tail judging criterion to where Sirri meets it, with a file, a screen or a transaction you can check. Everything runs on **Solana devnet** unless marked. The tokens clubs buy are test copies of real Solana tokens, priced from the real token on CoinGecko; they are not real stocks or tokens.

## 60-second judge path

No wallet needed for steps 1 to 5.

1. **Research feed** · open https://sirri-ivory.vercel.app/app/research. Scroll, or use the arrow keys, through trending Solana tokens from CoinGecko. Switch the window between 5 min, 1 hour, 6 hours and 24 hours. Each card's score is half CoinGecko's GT Score and half Sirri's own buy bar, and says so.
2. **A shared token link** · open https://sirri-ivory.vercel.app/app/research?token=EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm (WIF). A shared link opens even when the token isn't trending. Then open its trail at https://sirri-ivory.vercel.app/trail/EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm.
3. **The CoinGecko credit** · every page above carries "Powered by CoinGecko API", linking to CoinGecko's API page, in the footer and next to the prices.
4. **A club, read-only** · open https://sirri-ivory.vercel.app/demo: a recorded club, valued live with CoinGecko prices.
5. **Example clubs** · open https://sirri-ivory.vercel.app/community: example clubs Sirri runs on devnet, with members and activity but holdings shown as "Private", plus the Themes tab.
6. **Proof on chain** · open the atomic settlement [2oEXgrz7…](https://solscan.io/tx/2oEXgrz7pTnfQ1vtgVWZdvT7HZBdyt41HSc4Ltd2b8QNVwU6AEiuLivxBRiTVVQN4irao9JdNKcDMKb1ThrSpcjA?cluster=devnet) on Solscan: one transaction, the club's payment and the delivery together, and no token named.

**Needs a devnet wallet (Solflare tested):** `/exposure` (sign a message to see what strangers can see about your wallet), and creating a club, adding money, voting on a buy and cashing out.

## 1. Usefulness: a real problem for a specific user

**User:** friends who want to invest together on Solana without putting the group's holdings on show.

**Problem:** on Solana anyone who knows your wallet can see what you hold, what you traded and whether you made money. One shared wallet would show the whole group.

| Where to check | What it shows |
|---|---|
| `/exposure` (wallet needed) | CoinGecko's wallet data for your own wallet: the holdings and profit a stranger can see |
| `/demo`, club screens | What a club looks like to its members: value and shares only members can read |
| `README.md`, "What's private and what isn't" | Exactly what outsiders can and can't see |

## 2. CoinGecko data drives the product and is used well

CoinGecko is the referee. Every price, value and pre-vote fact comes from the CoinGecko Pro API, called only from Sirri's server. A missing or stale price shows as "—" and pauses contributions; it is never counted as zero.

| Where to check | What it shows |
|---|---|
| `README.md`, "How the CoinGecko API is used" | Each endpoint and the decision it drives (prices, buy bar, Research, trail, themes, exposure) |
| `evidence/c4-quote-4SMqm7SR-2.json` | A live buy's quote recomputes exactly from CoinGecko's two prices (tSPYx $719.37, SOL $59.05) |
| `evidence/c4-quote-2ZUfaSq6-2.json` | The same for the tNVDAx buy |
| `evidence/mirror-bar.json` | Which tokens pass Sirri's buy bar, built from CoinGecko's on-chain data |
| `src/lib/coingecko/` | The client and the server-side allow-list |
| `tests/adversarial/price-sources.test.ts` | Fails if a price is made or fetched anywhere else |
| `tests/adversarial/attribution.test.ts` | Fails if a screen shows CoinGecko data without "Powered by CoinGecko API" |
| `docs/PRICE_SOURCES.md` | Audit of every price source |

No API key reaches the browser: the client calls only `/api/cg/*`, which allows a fixed list of paths, and a search of the built client bundle finds no key names or CoinGecko Pro host.

## 3. Execution: works end to end, runs from the README

| Where to check | What it shows |
|---|---|
| `evidence/g1-devnet-club-run.json` | A full club run in the app with Solflare: create, two private payments, vote, atomic settlement (8 Dec) |
| `evidence/cashout-devnet-run.json` | A private cash-out on the deployed site (8 Dec) |
| `evidence/live-test-2026-12-12.json` | Scripts with throwaway wallets against the deployed site: 53 checks, 52 passed, the one failure fixed and passed on retest |
| `README.md`, "Run it" | Clone, install, migrate, run, and `npm run gate` (typecheck, tests, production build) |

The repo was checked from a clean clone on 12 Dec: install, gate (602 tests) and a production start with no keys all worked.

## 4. Meaningful Solana integration

| Where to check | What it shows |
|---|---|
| Squads v4 | Each club is a multisig; every spend, cash-out and new member is a vote |
| Helius Privacy Rings | The club's vault owns a private balance; `evidence/a09-*.json` show buys with no mint named and no token-balance change |
| Gloam | Private payments into a club; also proven once on **mainnet** with real money: [4o747mmY…](https://solscan.io/tx/4o747mmYnYD5geX5XqH42w6TpLo46Vv8kYbXF6X4LHAiwvCraL7ZqiZckes8B3J4P9dyhXNt9HtC9p3q2RnDWzqz) (`evidence/spikes/t10-mainnet-proof.json`) |
| Atomic v0 settlement with a lookup table | Payment and delivery in one transaction or not at all: [2oEXgrz7…](https://solscan.io/tx/2oEXgrz7pTnfQ1vtgVWZdvT7HZBdyt41HSc4Ltd2b8QNVwU6AEiuLivxBRiTVVQN4irao9JdNKcDMKb1ThrSpcjA?cluster=devnet) |
| Test mirror mints | Devnet SPL mints for real tokens: [5hdNDgF4…](https://solscan.io/tx/5hdNDgF4gxedqtFzmdawejbS4Cj7xtdAWdfieHMZB53tvH66UULYb7VCKbiz95SMBgunfZK3URkCKPr4VEzajx4P?cluster=devnet) (tNVDAx), [45woRELe…](https://solscan.io/tx/45woRELexejmW2qu7DCMpk2V2AeizwtjtVSa8HeqsLRJpCMRQLTeJGDfFBHey4pTgxDPrsJ7xR4so2BEXN9tRKUw?cluster=devnet) (tWIF) |
| Wallet signatures | Open chat, join a club, unlock `/exposure`, seal synced data; no passwords |
| `docs/REALITY_SPIKES.md`, `evidence/spikes/` | Spikes T1 to T10, including four attacks on settlement refused |

## 5. Design and a clear demo of 3 minutes or less

| Where to check | What it shows |
|---|---|
| `docs/DEMO_SCRIPT.md` | The 3-minute script: problem, pitch, club, buy with the CoinGecko check, settlement, cash-out, Research and Community |
| The live site | Landing, club home, buy sheet and Research feed |

## Consumer Apps lens: could someone new to crypto use it without help?

What Sirri does for that user:
- Plain words on screen: "Add money", "Cash out", "Vote", with no token jargon in the main flow.
- Values and shares in the member's own currency, from CoinGecko's exchange rates.
- Before a vote, the buy sheet explains the CoinGecko check in plain sentences, and a token that fails Sirri's bar can't be bought.
- Sign-in is a wallet signature; there are no passwords or seed phrases inside Sirri.

It still needs a Solana wallet and devnet SOL to do anything beyond the read-only pages.

## Not claimed

- No real securities. On devnet, Sirri's own trading partner sells test copies priced by CoinGecko; they are not stocks or tokens you own.
- No custody, brokerage or investment advice. No real market maker: the dealer is Sirri-run software.
- No mainnet trading. On mainnet only the private payment into a club is proven; buys, settlement and cash-out are devnet only.
- Not "fully private" or "anonymous", and the dealer is not trustless: settlement is atomic, but the dealer still sets prices and sees trades.
- Phantom and other wallets are untested.
- No study with people new to crypto: the lens above describes the design, not a user test.

Full claims, with what each does and doesn't establish: `docs/CLAIMS.md`.
