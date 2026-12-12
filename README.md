# Sirri

**An investment club for friends where only the members can see what you own.**

Start a club, invite members with a link, add money privately, vote on what to buy, and see your share, valued live with CoinGecko prices. Outsiders can see that the club exists. They can't see what it holds or how much.

**Live (Solana devnet): https://sirri-ivory.vercel.app** · **Demo club, read-only, no wallet: https://sirri-ivory.vercel.app/demo**

**Proven on mainnet with real money: a member paid a Sirri club privately through Gloam** ([Solscan](https://solscan.io/tx/4o747mmYnYD5geX5XqH42w6TpLo46Vv8kYbXF6X4LHAiwvCraL7ZqiZckes8B3J4P9dyhXNt9HtC9p3q2RnDWzqz)).

> Status (9 Dec 2026): the app is deployed on devnet. Proven live in the app with transaction evidence: a club's vault holding a private balance and paying only after a vote, private contributions, a private buy that settles atomically, and a private cash-out (`docs/CLAIMS.md`, `evidence/`). On mainnet, only the private payment into a club is proven (`evidence/spikes/t10-mainnet-proof.json`); buys, settlement and cash-out are proven on devnet only. This README only states what `docs/CLAIMS.md` marks as proven.
>
> Buying (11 Dec 2026): the Buy sheet offers only mirrors that pass Sirri's bar. Tokens get one bar; tokenized stocks get their own, which allows the issuer's freeze authority and lets the 10 largest holders own up to 80% (`docs/DECISIONS.md` D15). On the 11 Dec readings, tAAPLx failed that bar and is off sale; tSPYx, tNVDAx, tTSLAx and tQQQx passed.

## How CoinGecko API is used
All calls use the Pro API from Sirri's server. Onchain data is read for the real mainnet token behind each devnet test mirror.

| Endpoint | What it does in Sirri |
|---|---|
| `/simple/token_price/solana` | Prices each holding (by its mainnet mint) for the club value and every member's share |
| `/simple/price` | Prices SOL, the asset clubs pay with |
| `/exchange_rates` | Shows the club value and shares in a member's local currency |
| `/onchain/networks/solana/tokens/{address}/info` | Pre-vote check: mint and freeze authority, trust score, and how much of the supply the developer holds (`developer_holding_percentage`) |
| `/onchain/networks/solana/tokens/{address}/top_holders` | Pre-vote check: holder concentration warning; `/community` shows a normal token's biggest holders |
| `/onchain/networks/solana/tokens/{address}/holders_chart` | Pre-vote check: holder count over 30 days, with a warning when holders are leaving |
| `/onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` | Pre-vote check: market price on Solana next to the dealer's, buys and sells on the biggest pool, and the money in its pools (also the dealer's size limit) |
| `/onchain/networks/solana/tokens/{address}/ohlcv/day` | 30-day price line for each holding, drawn in the member's browser |
| `/coins/{id}/market_chart` | 30-day price line for SOL |
| `/coins/categories`, `/coins/markets?category=…` | Theme discovery: pick a theme, see its biggest tokens today |
| `/onchain/pools/megafilter` | "Widely held on Solana": the most-traded tokens with at least 1,000 holders, where the 10 largest hold at most 50% (`holder_count_min`, `top_10_holders_percentage_max`) |
| `/onchain/networks/solana/tokens/{address}/ohlcv/hour` | Token trail (`/trail/<mint>`, open it by pasting any Solana token address): 30 days of hourly candles to find the biggest drop and its steepest hour |
| `/onchain/networks/solana/tokens/{address}/trades/range` | Token trail: every trade in the steepest hour (paged), giving the 3 biggest sellers' share of that hour's sales |
| `/onchain/networks/solana/pools/{pool}/liquidity_events?kind=remove` | Token trail: liquidity removed from the main pool around the drop (PumpSwap and Meteora DAMM v2 pools; others show "—") |
| `/onchain/networks/solana/tokens/{address}/top_traders` | Token trail: the biggest sellers of all time, as shortened addresses (CoinGecko's labels are never shown) |
| `…/info`, `…/top_holders`, `…/holders_chart`, `…/multi?include=top_pools` (above) | Token trail: authorities, developer holding, largest holders and holders a day after the drop; and Sirri's bar for buying a pasted token (price, main-pool money, holders, freeze and mint authority, top-10 share), checked again on the server before the dealer makes its devnet test copy |
| `/onchain/networks/solana/trending_pools?include=base_token,quote_token&duration=5m\|1h\|6h\|24h` | Research tab (`/app/research`): what is trending on Solana over the window the member picks (default 1 hour), one token card at a time (up to 10 pages of 20 pools, one card per token); each card is scored from the token info's GT Score and Sirri's buy bar, and its 7-day move and 30-day chart come from `…/ohlcv/day` |
| `/onchain/wallets/{address}/balances`, `/onchain/wallets/{address}/pnl` | "What strangers can see about your wallet" (`/exposure`): the connected wallet's public holdings, trades and profit and loss on Solana. The wallet must sign first, and you can't type in an address |

"Since you joined" (the club's value per share now against when you first added money) is worked out in the member's browser from the club's private records, and never sent anywhere.

Every price carries its source and CoinGecko's own timestamp. A missing or stale price is shown as "—" and pauses contributions. It is never counted as zero. The API key stays on the server, behind an allow-listed proxy (`/api/cg/*`).

## How Solana is used
- **Squads v4 multisig:** each club is a multisig, and spending needs a majority vote.
- **Helius Privacy Rings:** the club vault (a Squads PDA) owns a *private* balance. Members decrypt it with the club key from the invite link.
- **Gloam:** members pay the club privately. Sirri runs Gloam's open-source (MIT) relay on devnet.
- **Private buys:** a dealer prices with CoinGecko, delivers privately against an approved proposal, and the club pays privately.

## Run it
```bash
cp .env.example .env.local   # fill in keys; never commit
npm install
npm run relay:key            # devnet relayer key; fund it from faucet.solana.com
npm run dev
npm run gate                 # typecheck + tests + build
```

## Proof
- Spike evidence: `docs/REALITY_SPIKES.md`, `evidence/spikes/`.
- Tests: `npm test`. Acceptance IDs A01–A10 are in the test names.
- What we don't defend against: `docs/THREAT_MODEL.md`.

## Screenshots
_To add (2–4) once the flows are live._

## Credits
Gloam relay code © Gloam, MIT (`src/lib/solanaRings/LICENSE-gloam`). Prices by [CoinGecko](https://www.coingecko.com/en/api).
