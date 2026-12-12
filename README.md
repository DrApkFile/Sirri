# Sirri

Sirri is a social investing app where friends form private clubs and trade together on Solana, using CoinGecko data as the referee. You find tokens in Research and find people in public communities.

**Judges: [JUDGING.md](JUDGING.md)** maps each criterion to a file, a screen or a transaction.

### 60-second judge path (no wallet needed for 1 to 5)

1. **Research:** open [/app/research](https://sirri-ivory.vercel.app/app/research), scroll or use the arrow keys through trending Solana tokens, and switch the window (5 min, 1 hour, 6 hours, 24 hours). Each score is half CoinGecko's GT Score and half Sirri's own buy bar.
2. **A shared token link:** [WIF in Research](https://sirri-ivory.vercel.app/app/research?token=EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm) opens even when it isn't trending; its [token trail](https://sirri-ivory.vercel.app/trail/EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm) shows its biggest drop in 30 days.
3. **The credit:** every page carries "Powered by CoinGecko API", linked to CoinGecko's API page.
4. **A club, read-only:** [/demo](https://sirri-ivory.vercel.app/demo), valued live with CoinGecko prices.
5. **Example clubs:** [/community](https://sirri-ivory.vercel.app/community), with members and activity shown and holdings shown as "Private".
6. **Proof on chain:** the atomic settlement [2oEXgrz7…](https://solscan.io/tx/2oEXgrz7pTnfQ1vtgVWZdvT7HZBdyt41HSc4Ltd2b8QNVwU6AEiuLivxBRiTVVQN4irao9JdNKcDMKb1ThrSpcjA?cluster=devnet) on Solscan names no token. More in [Evidence](#evidence).

Needs a devnet wallet (Solflare tested): [/exposure](https://sirri-ivory.vercel.app/exposure), and creating a club, adding money, voting on a buy and cashing out.

**An investment club for friends where only the members can see what you own.**

Private trades that settle together or not at all. Privacy hides your trades from the world, so Sirri uses CoinGecko as the trusted public referee that keeps them fair.

- **Live app (Solana devnet):** https://sirri-ivory.vercel.app
- **Demo club, read-only, no wallet needed:** https://sirri-ivory.vercel.app/demo
- **What strangers can see about your wallet:** https://sirri-ivory.vercel.app/exposure
- Built for Long Tail (CoinGecko API × Superteam Earn), Consumer Apps track.

| Landing | Buy, with the CoinGecko check | A token's trail |
|---|---|---|
| ![Landing page](docs/img/landing.png) | ![Buy sheet](docs/img/buy-check.png) | ![Token trail](docs/img/exposure.png) |

## The problem

On Solana, anyone who knows your wallet can see what you hold, what you traded and whether you made money. Open `/exposure`, sign with your wallet, and CoinGecko's wallet data shows you exactly what a stranger sees. That makes investing together with friends awkward: one shared wallet would put the whole group's holdings on show.

## What Sirri does

1. **Start a club** and invite friends with a link. The link carries the club key; it never reaches Sirri's server.
2. **Add money privately.** Each member pays the club through Gloam. Shares are recorded in an encrypted ledger only members can read.
3. **Vote on a buy.** Before anyone votes, the Buy sheet shows the trading partner's price next to CoinGecko's price, and a pre-vote check of the token from CoinGecko's on-chain data (liquidity, trades, holders, developer share, freeze and mint authority).
4. **Settle atomically.** The club's private payment and the private delivery land in one transaction, or nothing moves.
5. **Chat and cash out.** Members talk in an end-to-end encrypted chat and can cash out their share privately after a vote.

Outsiders can see that a club exists and who its members are. They can't see what it holds or how much.

Around the core, CoinGecko data also powers a **Research** tab (trending Solana tokens, scored), a **token trail** for any pasted token, a **theme board**, and a **Community** page where clubs can list themselves, show activity badges and take join requests, without ever showing holdings or returns.

## How the CoinGecko API is used

CoinGecko is the referee: every price, value and pre-vote fact in Sirri comes from the CoinGecko Pro API, called only from Sirri's server through an allow-listed proxy, and a missing or stale price is shown as "—" and pauses contributions; it is never counted as zero. The devnet tokens clubs buy are test copies of real Solana tokens, so CoinGecko reads the real mainnet token behind each one.

| Endpoint | What it decides in Sirri |
|---|---|
| `/simple/token_price/solana`, `/simple/price` | The price of every holding and of SOL: the club's value, each member's share, the dealer's quote (checked against the member's own read) and cash-out amounts |
| `/exchange_rates` | Values and shares in the member's own currency |
| `/onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` | Market price next to the dealer's, buys and sells on the main pool, and pool liquidity, which also caps how big a quote the dealer will give (D10) |
| `/onchain/networks/solana/tokens/{address}/info` | Freeze and mint authority, developer holding and GT Score: part of Sirri's buy bar and the Research score |
| `/onchain/networks/solana/tokens/{address}/top_holders` | Top-10 holder share, one of the bar's checks: a token that fails Sirri's bar can't be bought |
| `/onchain/networks/solana/tokens/{address}/holders_chart` | Pre-vote warning when holders are leaving |
| `/onchain/networks/solana/trending_pools` (5m, 1h, 6h, 24h) | The Research feed: which tokens to show, one card each, scored half GT Score and half Sirri's bar (D16) |
| `/onchain/networks/solana/tokens/{address}/ohlcv/day`, `/coins/{id}/market_chart` | 30-day charts for holdings and Research cards |
| `…/ohlcv/hour`, `…/trades/range`, `/onchain/networks/solana/pools/{pool}/liquidity_events`, `…/top_traders` | The token trail (`/trail/<mint>`): the biggest drop in 30 days, who sold in its steepest hour, and liquidity pulled |
| `/coins/categories`, `/coins/markets?category=…`, `/onchain/pools/megafilter` | Club themes, the theme board and "widely held on Solana" picks |
| `/onchain/wallets/{address}/balances`, `…/pnl` | `/exposure`: what a stranger can see about the connected wallet (it must sign first; you can't type in someone else's address) |

Every screen that shows CoinGecko data carries "Powered by CoinGecko API" with a link, per CoinGecko's attribution guide; `tests/adversarial/attribution.test.ts` checks every component. `tests/adversarial/price-sources.test.ts` fails if a price is made or fetched anywhere else (claim C4).

## How Solana is used

- **Squads v4:** each club is a multisig with a vault. Every spend, cash-out and new member is a vote.
- **Helius Privacy Rings** (`@heliuslabs/spr` 0.9.0-alpha): the club's vault (a Squads PDA) owns a private balance; members read it with the club key.
- **Gloam:** members pay the club privately. Sirri runs Gloam's open-source (MIT) relay inside the app (`/api/solana/*`). This private payment is also proven on mainnet with real money (T10).
- **Atomic v0 settlement with lookup tables:** the dealer reads the club's approved, unexecuted payment, builds one v0 transaction with a per-club address lookup table and signs first; the member's wallet signs as fee payer and sends. Payment and delivery land together or not at all (D7).
- **Test mirror mints:** devnet SPL mints the dealer creates for real tokens (tSPYx, tNVDAx, tTSLAx, tQQQx; tJTO, tKMNO, tBonk, tWIF; and on-demand copies of a pasted token that passes the bar), priced from the real token on CoinGecko.
- **Wallet adapter and signed messages:** wallet signatures open the chat, ask to join a club, unlock `/exposure`, list a club on Community and seal the member's synced data. No passwords.

## What's private and what isn't

| Private (outsiders can't see) | Not private |
|---|---|
| What a club holds and how much it is worth | That the club exists, its members (Squads multisig) and when it acts |
| Which token a buy was for and how much (no mint named, no token-balance change; A09 checks) | The dealer sees every trade it fills, and is run by Sirri |
| Each member's payment and share | Who deposits into Gloam, and how much, is public at the deposit |
| Chat, attachments and the share ledger (AES-256-GCM, keys from the club key) | The number of private notes a payment spends is public, a loose hint at size |
| A member's synced data on Sirri's server (sealed with a key from their wallet signature) | The server sees chat timing and message sizes |

Encryption is symmetric AES-256-GCM. The one public-key step is joining an open club: a member seals the club key to the joiner's X25519 box key after the club has voted them in (D20). Full list: `docs/THREAT_MODEL.md`.

## Proven now / Not claimed

**Proven now** (each row has evidence below; `docs/CLAIMS.md` says what each does and doesn't establish):
- A club's vault holds a private balance and pays only after the members' vote (devnet, in the app).
- Members add money privately through Gloam (devnet in the app; mainnet with real money, T10).
- A private buy settles atomically in one v0 transaction, with no token named on chain (devnet, in the app).
- A member cashes out privately after a vote (devnet, on the deployed site).
- Every price comes from CoinGecko, with its source and time; a recorded quote recomputes exactly from CoinGecko's two prices.
- Joinable clubs, sealed sync, Research, shared token cards and chat pictures, driven by scripts with throwaway wallets against the deployed site on 12 Dec: 53 checks, 52 passed, the one failure fixed and passed on retest.

**Not claimed:**
- No real securities. On devnet, Sirri's own trading partner sells test copies priced by CoinGecko; they are not stocks or tokens you own.
- No custody, brokerage or investment advice. No real market maker: the dealer is Sirri-run software.
- No mainnet trading. On mainnet only the private payment into a club is proven; buys, settlement and cash-out are devnet only.
- Not "fully private" or "anonymous", and the dealer is not trustless: settlement is atomic, the dealer still sets prices and sees trades.
- Phantom and other wallets are untested (see below).

## Evidence

All on devnet unless marked. Files are in `evidence/`.

| What | Transaction | Evidence |
|---|---|---|
| Private payment into a club, **mainnet**, real money (T10, 9 Dec) | [4o747mmY…](https://solscan.io/tx/4o747mmYnYD5geX5XqH42w6TpLo46Vv8kYbXF6X4LHAiwvCraL7ZqiZckes8B3J4P9dyhXNt9HtC9p3q2RnDWzqz) | `spikes/t10-mainnet-proof.json`, `spikes/t10-mainnet-cost.json` |
| Full club run in the app, Solflare: create, two private payments, vote, **atomic settlement** (8 Dec) | [2oEXgrz7…](https://solscan.io/tx/2oEXgrz7pTnfQ1vtgVWZdvT7HZBdyt41HSc4Ltd2b8QNVwU6AEiuLivxBRiTVVQN4irao9JdNKcDMKb1ThrSpcjA?cluster=devnet) (v0, 1,116 of 1,232 bytes) | `g1-devnet-club-run.json`, `a09-2oEXgrz7pTnf.json` |
| That buy's price, recomputed from CoinGecko (tSPYx $719.37, SOL $59.05) | same | `c4-quote-4SMqm7SR-2.json` |
| Private cash-out on the deployed site (8 Dec) | [46cpTSXe…](https://solscan.io/tx/46cpTSXeA9boQMov7z7C6i3Myihctycv7kTGLaw1kbg8E8rXXWQNr1ghVL65wDgK3jn59hF9cBvdMnUE2HGfQToc?cluster=devnet) | `cashout-devnet-run.json`, `a09-46cpTSXeA9bo.json` |
| Tokenized-stock mirror buy, tNVDAx (9 Dec) | [5hdNDgF4…](https://solscan.io/tx/5hdNDgF4gxedqtFzmdawejbS4Cj7xtdAWdfieHMZB53tvH66UULYb7VCKbiz95SMBgunfZK3URkCKPr4VEzajx4P?cluster=devnet) | `mirror-buy-tNVDAx-record.json`, `c4-quote-2ZUfaSq6-2.json` |
| Pasted-token buy, tWIF (9 Dec) | [45woRELe…](https://solscan.io/tx/45woRELexejmW2qu7DCMpk2V2AeizwtjtVSa8HeqsLRJpCMRQLTeJGDfFBHey4pTgxDPrsJ7xR4so2BEXN9tRKUw?cluster=devnet) | `mirror-buy-tWIF-record.json` |
| Joinable club on the deployed site: created, two members voted in (12 Dec) | [5qunptcY…](https://solscan.io/tx/5qunptcYp3sZN1Jh4WHTAWVZcXLhp7UyWcaKibDBUTgbwFxvKazXdnBbRKJ8aaANabzci1xyAmPPkygTkcKzwfAg?cluster=devnet) (and 7 more in the file) | `live-test-2026-12-12.json` |
| Which mirrors pass Sirri's bar, and the token mirrors made (11 Dec) | — | `mirror-bar.json`, `token-mirrors.json` |
| Spikes T1–T9b: vault pays only after a vote, Gloam into a vault, dealer reads an unexecuted payment, atomic settlement and four attacks refused | in `docs/REALITY_SPIKES.md` | `spikes/` |

## Built during the hackathon (2–15 Dec 2026)

- **2–3 Dec:** reality spikes T1–T6 (vault-owned private balance, approval delay, Gloam into a vault, Jupiter size, private buy via a dealer).
- **7 Dec:** T7 (dealer reads an unexecuted payment), T9 and T9b (atomic settlement, member as fee payer), and the Solflare signing check (W1). The commit history starts on 7 Dec, after a repo reset; the spike kit is in `spikes/`.
- **8 Dec:** first full club run in the app, cash-out on the deployed site, Neon store, Vercel deploy.
- **9 Dec:** T10 on mainnet; more stock mirrors; token trail and pasted-token buys; CoinGecko wallet exposure.
- **11–12 Dec:** one buy bar for every mirror, token mirrors, Research tab, club profiles, badges, follow, theme board, share images, chat attachments, joinable clubs, sealed sync, Community tabs, and the live test on the deployed site.

Day-by-day detail: `docs/STATUS.md`. Decisions with reasons: `docs/DECISIONS.md` (D1–D21).

## Tested wallets

- **Solflare:** the full club run, including the atomic settlement, was signed in Solflare (W1, run 3). Solflare returns the settlement unchanged when another signature is already present, which is why the dealer signs first.
- **Phantom:** not tested. If a wallet changes the message, the app refuses it before sending (`SETTLEMENT_TX_CHANGED`) and nothing moves.

## Security

- API keys (CoinGecko, Helius) and the dealer and relayer keys stay on the server. The browser reaches CoinGecko only through `/api/cg/*`, which allows a fixed list of paths and query values; wallet endpoints aren't on it.
- The club key lives only in the invite link's `#fragment` and the browser. The server stores ciphertext (shares, chat, files, synced data) it can't open.
- The dealer refuses unless every check passes; a buy that doesn't match the approved payment exactly is refused in the browser before signing.
- The dealer and relayer keys are devnet throwaways; no mainnet key is in this project. `docs/THREAT_MODEL.md` lists what Sirri doesn't defend against.

## Run it

The live site is the quickest way to try Sirri. To run it yourself (Node 22+):

```bash
git clone https://github.com/DrApkFile/Sirri && cd Sirri
cp .env.example .env.local     # fill in your own keys; never commit this file
npm ci --legacy-peer-deps      # one optional peer dependency needs the flag; the lockfile is unchanged
npm run relay:key              # prints a devnet relayer key for .env.local; fund it at faucet.solana.com
npm run db:migrate             # creates the tables in your Neon database (DATABASE_URL)
npm run dev                    # http://localhost:3000
npm run gate                   # typecheck, tests and production build
```

`.env.example` explains every variable: Helius and CoinGecko keys, the Gloam relay, the dealer's keypair and quote secret, and the Neon connection string. The buy flow needs a dealer keypair that holds test mirrors: with your own dealer key, `npm run mirror:add -- --run` creates them on devnet and `npm run mirror:add -- --addresses` prints the mints for `src/lib/dealer/inventory.ts`. Deploying to Vercel: `docs/DEPLOY.md`.

## Repo map

- `src/core`: the pure engine (money as BigInt, valuation, quotes, shares, the buy bar).
- `src/lib`: CoinGecko client and allow-list, Squads, Rings, dealer, chat, join, sync.
- `src/lib/solanaRings` and `src/app/api/solana/*`: Gloam's relay, vendored unchanged (MIT).
- `tests/adversarial`: attack-style tests (dealer guard, proposal shape, price sources, attribution, chat, join, sync).
- `JUDGING.md`: each judging criterion mapped to evidence, and the 60-second judge path.
- `docs/`: `PRD.md`, `CLAIMS.md`, `DECISIONS.md`, `THREAT_MODEL.md`, `REALITY_SPIKES.md`, `STATUS.md`, `DEMO_SCRIPT.md`, `VIDEO_SCRIPT.md`.

## Credits

- Market and on-chain data: [Powered by CoinGecko API](https://www.coingecko.com/en/api/?utm_source=sirri&utm_medium=referral).
- Gloam relay code © Gloam, MIT licence (`src/lib/solanaRings/LICENSE-gloam`).
- Built on Squads v4, Helius Privacy Rings and the Solana wallet adapter.
- Demo video music: "Inspired" by Kevin MacLeod ([incompetech.com](https://incompetech.com)), licensed under [Creative Commons: By Attribution 4.0](http://creativecommons.org/licenses/by/4.0/).
