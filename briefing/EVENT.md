# EVENT — Long Tail: a CoinGecko API Hackathon on Solana

Researched: 2026-12-02 (day 2 of 15)
Primary sources (fetched):
- Hackathon page: https://superteam.fun/earn/hackathon/long-tail (page source: github.com/SuperteamDAO/earn `src/pages/earn/hackathon/long-tail.tsx`)
- Track API: https://superteam.fun/api/hackathon/long-tail
- 4 track listings: https://superteam.fun/earn/listing/long-tail-{ai-agents|consumer-apps|trading-and-financial-markets|analytics-data-and-media}-with-coingecko-data
- Builder Kit: https://faint-thicket-5vqq.here.now/ — source: github.com/cg-growth/content `hackathon-kits/long-tail-builder-kit` (KIT.md, start/, resources/)
- API access form: https://tally.so/r/4arjxO
- Excluded countries: https://support.coingecko.com/hc/en-us/articles/51759637961881-Excluded-Countries-List
- X: x.com blocks direct fetch; launch posts read via mirrors (OKX Orbit, Solana Compass).

## Key facts

| Item | Detail |
|---|---|
| Organisers | CoinGecko API (Growth team) × Superteam Earn |
| Build window | 1 Dec – 15 Dec 2026 |
| **Submission deadline** | **15 Dec 2026, 23:59 UTC** (= 16 Dec 00:59 Lagos time) |
| Free key form deadline | **12 Dec 2026, 23:59 UTC** — claim NOW |
| Free key | Analyst plan (normally $129/mo): 500k calls, 500 RPM, REST + WebSocket, no webhooks. Ends 31 Dec 2026 |
| Results | 22 Dec 2026 |
| Prize pool | $25,000 USDC + 1-yr API plans "worth" $84,240 → "$100k+" |
| Tracks | 4 × $27,310 (headline), 5 winners each, 20 total |
| Submit | Through the specific track listing on Superteam Earn |
| Help | Telegram https://t.me/+uEoXo_kXpe84NjM9 · support@coingecko.com · docs AI assistant |
| Eligibility | Anyone, individual or team; real person owns entry. CoinGecko excluded-country list applies — **Nigeria is NOT excluded** (list: Afghanistan, Belarus, Myanmar, CAR, Cuba, Congo, Ethiopia, Iran, Iraq, Lebanon, Libya, Mali, Nicaragua, N. Korea, Russia, Somalia, S. Sudan, Sudan, Syria, Venezuela, Yemen, Zimbabwe, Crimea/Donetsk/Luhansk) |

## Prizes per track (identical across all 4)

| Place | USDC | Plan (1 yr) | Headline |
|---|---|---|---|
| 1st | $3,000 | Lite ($5,988) | $8,988 |
| 2nd | $2,000 | Lite | $7,988 |
| 3rd | $1,250 | Lite | $7,238 |
| 4th | — | Analyst ($1,548) | $1,548 |
| 5th | — | Analyst | $1,548 |

Real cash = $6,250/track. Places 4–5 are API plans only. Plans are non-transferable, no cash-out; send account email within 14 days of 22 Dec; applied by 15 Jan 2027. Places can go unawarded. One prize per project.

## Tracks (listing slug → focus → track lens → reference recipe)

1. **AI Agents** — agents that research, monitor, decide and act on live data; every number traceable.
   Lens: *"Does it act reliably on its own, and are its answers grounded in data?"*
   Recipe: `market-agent` (24/7 brief linking news/insights/movers to a wallet's holdings).
   Ideas: token due-diligence memo · "why did it move?" · Squads treasury policy agent · new-pool scout to TG/Discord · price-check plugin for agent swaps (Solana Agent Kit / MCP).
2. **Consumer Apps** — wallet companions, payments, mobile, extensions, Blinks, widgets; clear answer, no jargon.
   Lens: *could someone new to crypto use it without help?*
   Recipe: `consumer-wallet`.
   Ideas: pre-swap token check (Blink/ext/TG) · **pay with any token, merchant priced in local fiat (NGN named explicitly), settles USDC** · weekly wallet digest · crypto tax report · tokenized stocks/RWA app.
3. **Trading & Financial Markets** — find, size, execute, manage positions; crypto + tokenized stocks/ETFs/commodities.
   Lens: *are the numbers right, and is the risk handled?* Profit NOT judged. Paper/devnet/mainnet all fine.
   Recipe: `trading-screener` (megafilter → token info/holders/top traders → Buy/Watch/Avoid log).
   Ideas: survivorship-bias-free DEX backtester (fees/slippage shown) · LP planner (fees vs IL) · funding/basis monitor · execution-quality report for a wallet · tokenized-asset premium tracker.
4. **Analytics, Data & Media** — dashboards, research, embeds, newsletters, auto reports. "The bar is insight."
   Lens: *is the insight original and accurate, and would people share it?*
   Recipe: `rwa-analytics` (tokenized stocks on Solana).
   Ideas: launchpad survival study · narrative rotation tracker · live chart embeds for writers · treasury-company risk tracker · daily recap video/X thread. A one-off article doesn't count — submit the tool + sample output.

Routing rule (kit): main thing is the agent → Agents; tool for trading/managing money → Trading; people mainly read output → Analytics; people mainly use it to do something → Consumer.

## Judging (no weights published)

1. Usefulness — a real problem for a specific user
2. CoinGecko data drives the product and is used well
3. Execution — works end to end, runs from the README
4. Meaningful Solana integration (onchain data, wallet, tx, payment, program, Actions/Blinks)
5. Design and a clear ≤3-min demo
+ the track lens above.

## Fatal gates (disqualify / "not considered")

- Leaked API key (incl. key in client-side code) · fabricated results
- Reskinned Builder Kit recipe or template
- CoinGecko mentioned but not meaningfully used
- Slides/mockups/concept video without a working build
- Same project in two tracks
- Prior work without a clearly separate new feature built from 1 Dec (described in README)

## Submission checklist

- [ ] Live app/demo link (repo if no UI) · public GitHub repo
- [ ] Demo video ≤3 min, public link (YouTube/Loom/X)
- [ ] README: setup steps, `.env.example` (no keys), **"How Coingecko API is used"**, **"How Solana is used"**, 2–4 screenshots/GIFs, (if extending) what's new since 1 Dec
- [ ] CoinGecko attribution wherever data appears: https://brand.coingecko.com/resources/attribution-guide
- [ ] UI states that computed scores/labels/decisions are yours, not CoinGecko fields
- [ ] Post on X tagging **@coingecko_api** and **@superteam** (kit "Before you submit" list)
- [ ] Submitted via the right track listing before 15 Dec 23:59 UTC

## Tooling the organisers hand you

- Base `https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key`; Solana network id `solana`
- SDKs: `@coingecko/coingecko-typescript`, `coingecko-sdk` (Python)
- `npx skills add coingecko/skills -g -y` · MCP `https://mcp.pro-api.coingecko.com/mcp` · Docs MCP `https://docs.coingecko.com/mcp`
- Key-hiding pattern: browser calls `/api/cg/<path>`, server adds key (see kit `dev/server.mjs`)
- Analyst-only endpoints worth using (most entrants stick to free ones): megafilter, top_holders/holders_chart, top_traders, wallet pnl/trades/balances/transfers, news/insights, RWA endpoints.
- Solana gotchas (kit): megafilter `no_honeypot` unsupported on Solana → use `checks=good_gt_score` + mint/freeze authority + holders; top traders only cover tokens created after 1 Sep 2023.

## Context worth knowing

- Solana Foundation took a "majority interest" in CoinGecko (announced around Breakpoint, 17 Nov 2026) — CoinGecko is now a Solana-aligned data layer and keen on onchain/Solana-native use.
- Competing event same window: Solana Foundation Perps & Prediction Markets hackathon ($51k, closes 8 Dec 4pm ET, hackathons.solana.com).

## Open questions for the Telegram group

- Exact per-criterion weights? Are judges CoinGecko-only or joint?
- Does a devnet-only transaction count as "meaningful Solana integration" for non-Trading tracks?
- Is the X post with tags required or recommended?
