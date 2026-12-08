# Sirri

**An investment club for friends where only the members can see what you own.**

Start a club, invite members with a link, add money privately, vote on what to buy, and see your share, valued live with CoinGecko prices. Outsiders can see that the club exists. They can't see what it holds or how much.

**Live (Solana devnet): https://sirri-ivory.vercel.app** · **Demo club, read-only, no wallet: https://sirri-ivory.vercel.app/demo**

> Status (8 Dec 2026): deployed on devnet. Proven live in the app with transaction evidence: a club's vault holding a private balance and paying only after a vote, private contributions, a private buy that settles atomically, and a private cash-out (`docs/CLAIMS.md`, `evidence/`). Not yet on mainnet. This README only states what `docs/CLAIMS.md` marks as proven.

## How CoinGecko API is used
| Endpoint | What it does in Sirri |
|---|---|
| `/simple/token_price/solana` | Prices each holding (via its mainnet mint) for the club value and every member's share |
| `/simple/price` | Prices SOL, the asset clubs pay with |
| `/onchain/networks/solana/tokens/{address}/info` | Token checks: mint and freeze authority, trust score (P1) |
| `/onchain/networks/{network}/tokens/{address}/top_holders` | Holder concentration warning (P1) |
| `/coins/categories`, `/rwas/...` | Theme discovery, tokenized stocks (P1) |
| `/coins/{id}/market_chart` | Price charts (P1) |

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
