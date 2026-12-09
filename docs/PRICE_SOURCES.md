# Price sources (C4 audit, 9 Dec 2026)

Every place a price, rate or dollar value enters Sirri, where it comes from, and what guards it.
Enforced by `tests/adversarial/price-sources.test.ts`; live evidence `evidence/c4-quote-4SMqm7SR-2.json`.

## The one way in
A price (`PricePoint`: dollars, source, time) is made in exactly one place:
`parsePriceReply` in `src/lib/coingecko/parse.ts`, from a CoinGecko `/simple/price` or
`/simple/token_price/solana` reply. It stamps the source `coingecko:<path>` and refuses a price without
CoinGecko's own time (`unpriced`, shown as "—"). The browser reaches CoinGecko only through
`/api/cg/*` (allowlist A07); the server through `src/lib/coingecko/client.ts` (`api.coingecko.com` or
`pro-api.coingecko.com`, nothing else).

The engine then accepts only those two stamps (`src/core/priceSource.ts`):
- club value (`valueClub`): any other source counts as missing, so the value is `incomplete`;
- dealer quote (`priceQuote`): refuses with `PRICE_NOT_COINGECKO`;
- shares ledger (`contributionEntry`, `redemptionEntry`): refuses with `PRICE_NOT_COINGECKO`; every
  reader's `checkLedger` rejects a stored entry with another source as `LEDGER_BROKEN`.

## Entry points

| Where | What | Source | Path in code |
|---|---|---|---|
| Club value (NAV), Clubs tab, club page | Each holding's dollar price | CoinGecko `/simple/token_price/solana` (mirrors at their real token's mint), `/simple/price` (SOL) | `loadSnapshot` → `fetchPrices` (`src/lib/club/snapshot.ts`) → `parsePriceReply` → `valueClub` |
| Dealer quote | Asset and SOL prices, units | Same two paths, server side | `/api/dealer/quote` → `priceSolanaMints`, `priceCoinIds` → `priceQuote` |
| Quote's size limit (D10) | Pool liquidity in dollars | CoinGecko onchain `tokens/multi/…?include=top_pools` | `parsePools`, `liquidityLimit` |
| Price referee | Dealer's price next to the browser's own CoinGecko read | Dealer's stored terms (the CoinGecko price it used, with path and time) + `fetchPrices` | `QuoteReferee.tsx` |
| Shares (record my payment, find my payments) | Payment's dollar value, club value after it | Snapshot's SOL price (CoinGecko) | `recordPayment.ts`, `findPayments.ts` |
| Cash-out (proposal, approver's check, preview) | Payout in SOL, club value | Snapshot's SOL price (CoinGecko) | `cashOut.ts`, `cashOutCheck.ts`, `Shares.tsx` |
| Add money estimate | "≈ $" of the SOL typed | Snapshot's SOL price; "—" if unpriced | `AddMoney.tsx` |
| Local currency (FX) | Dollar → local rate (display only; dollars stay the club's unit) | CoinGecko `/exchange_rates` | `parseFx`, `toLocalMicro` (`src/lib/coingecko/fx.ts`) |
| Before you vote (vetting) | Market price on Solana, trades, liquidity, holders, trust score | CoinGecko onchain `tokens/multi`, `info`, `top_holders` | `marketCheck.ts`, `src/core/vetting.ts` |
| Theme card, create form, Community | Category prices and 24 h change, holders' worth, trending themes | CoinGecko `/coins/markets`, `/coins/categories`, `top_holders` | `themes.ts`, `market.ts` |
| Demo club (`/demo`) | Holdings valued live | `fetchPrices` (CoinGecko); the recorded snapshot holds amounts and shares, never a price | `DemoClub.tsx`, `src/lib/demo/demo-club.json` |

## What the test checks
- Only `parse.ts` builds a `PricePoint`; only CoinGecko replies (and the dealer's CoinGecko price text)
  go through `parseUsdPrice`; `parsePriceReply` is fed only the two CoinGecko price paths.
- Every parser of prices, rates or market data outside `src/lib/coingecko` reads from `/api/cg` or
  the server's CoinGecko client.
- No other price, rate or market-data provider appears in `src/`, `scripts/` or `package.json`, and
  every external host in `src/` is on a short list (CoinGecko, Solana/Helius RPC, Solscan links).
  The only other host is the landing media CDN (the owner's own Higgsfield files), allowed in the landing media file only.
- The engine refuses a foreign source in valuation, quotes and the ledger (above).
- The demo snapshot file holds no price.
