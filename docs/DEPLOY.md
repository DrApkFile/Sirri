# DEPLOY: Sirri on Vercel (devnet)

Written 8 Dec 2026. **Deployed 8 Dec: https://sirri-ivory.vercel.app** (production branch `master`, devnet). `/api/status` all valid, relay on and funded, CoinGecko live, Neon migrated and restart-checked, and a cash-out run live on it (`evidence/cashout-devnet-run.json`). This is the checklist it was set up from.

## 1. Project

1. Vercel → **Add New → Project** → import the GitHub repo, branch `master`.
2. Framework preset: **Next.js** (detected). Build command `npm run build`, install command `npm ci`, output default. Node.js version: 22.x or newer (Project → Settings → General).
3. **Function region:** Project → Settings → Functions → Region: **Washington, D.C. (iad1)** or **Cleveland (cle1)**. The Neon database is in `us-east-2` (Ohio): keep the dealer and the store next to it.
4. Fluid compute: on (the default for new projects). It's what gives Hobby a 300 s function limit (see §5).
5. Don't deploy before §2 and §3 are done: `NEXT_PUBLIC_*` values are baked into the build.

## 2. Neon via the Vercel integration

1. Project → **Storage → Create Database → Neon** (or connect the existing Neon project `ep-withered-darkness…`, `us-east-2`). Connect it to the **Production** and **Preview** environments.
2. The integration adds `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED`, plus some `PG*` and `POSTGRES_*` variables. Sirri reads only **`DATABASE_URL`** (Neon's HTTP driver; the pooled URL is fine).
3. Run the migrations **once from your machine** before the first deploy, against the same database:
   ```
   # DATABASE_URL in .env.local = the same value as in Vercel
   npm run db:migrate -- --import .data     # creates sirri_state; copies run 3's records once
   npm run db:restart-check                 # expect "Neon restart check: PASS"
   ```
   The app never creates tables itself: an unmigrated database answers `STORE_UNAVAILABLE` ("run npm run db:migrate").
4. Without `DATABASE_URL` the deployed app refuses to record anything (no file fallback since 8 Dec).

## 3. Environment variables

Project → Settings → **Environment Variables**. Set each for **Production** (and Preview if you use preview URLs). Mark every secret **Sensitive** (Vercel encrypts all variables at rest; Sensitive ones can't be read back in the dashboard or by `vercel env pull`).

| Variable | Value | Sensitive | Notes |
|---|---|---|---|
| `NEXT_PUBLIC_SOLANA_RINGS_ENABLED` | `1` | no | **Build time.** Inlined into the browser bundle by `next build`. Change it → redeploy. |
| `NEXT_PUBLIC_SOLANA_RINGS_NETWORK` | `devnet` | no | **Build time**, as above. Mainnet is a separate project (task 12), never this one. |
| `HELIUS_API_KEY` | your key | **yes** | Server only: RPC proxy, Gloam relay, dealer. |
| `GLOAM_SOLANA_RELAYER_SECRET` | from `npm run relay:key` | **yes** | Devnet relayer fee payer (throwaway; keep it funded from faucet.solana.com). |
| `GLOAM_SOLANA_REBROADCAST_RPC` | `https://api.devnet.solana.com` | no | |
| `DEALER_SECRET` | 64-number JSON array | **yes** | The dealer's devnet keypair (holds test-mirror inventory). Paste the array as one line. |
| `DEALER_QUOTE_SECRET` | `openssl rand -hex 32` | **yes** | Signs quotes. Must be the same on every instance (it is: one project value). |
| `DEALER_SPREAD_BPS` | `50` | no | |
| `DEALER_MAX_POOL_SHARE_BPS` | `100` | no | D10 size limit (1% of pool liquidity). |
| `QUOTE_TTL_SEC` | `300` | no | |
| `PRICE_MAX_AGE_SEC` | `300` | no | |
| `COINGECKO_PLAN` | `pro` or `demo` | no | |
| `COINGECKO_API_KEY` | your key | **yes** | Server only. |
| `DATABASE_URL` | set by the Neon integration | **yes** | §2. |

Not to set on Vercel: `SIRRI_STORE`, `SIRRI_DATA_DIR`, `SIRRI_STATE_TABLE` (tests and the restart check only).

Rules:
- Never paste a key into a file in the repo, a commit, an issue or a PR. A leaked key disqualifies the entry.
- The relayer and dealer keys are devnet throwaways. Mainnet keys never go into this project.
- After changing any `NEXT_PUBLIC_*`, **redeploy** (Deployments → … → Redeploy, without the build cache).

## 4. First deploy and smoke test

1. Deploy. The build must pass the same way `npm run gate` does locally (no Google fonts, Turbopack, the hasher wasm alias in `next.config.ts`).
2. Read-only checks on the deployed URL:
   - `/api/status` answers.
   - `/dev/wallet-signing` is a 404 (dev only).
   - Open a club page from an invite link in a fresh browser: the private balance loads through `/api/solana/*`, prices show "Prices by CoinGecko".
   - **Get a price** on the buy card returns a quote with the dealer's address (dealer key and quote secret are read).
   - The Shares card loads (Neon is read).
3. Then a short live run on the deployed URL: Add money from one member, then LIVE_RUN §8 (cash-out) or a buy. Note the time **Complete the buy** takes (§5).

## 5. Function time limits (checked 8 Dec)

Vercel's limits page: with Fluid compute, **Hobby's maximum duration is 300 s** (also the default); Pro and Enterprise go to 800 s. A function past its limit returns 504. Hobby gets 1 vCPU / 2 GB. Source: https://vercel.com/docs/functions/limitations and https://vercel.com/docs/functions/configuring-functions/duration.

| Route | `maxDuration` | Fits Hobby? | What it waits on |
|---|---|---|---|
| `/api/dealer/settle` | 300 | at the limit | dealer wallet sync (retry budget ≈ 60 s; a **cold instance syncs the dealer's whole history**), the delivery's proof from the Rings prover, the club's lookup table on a first buy (≤ 30 s, retried once), simulation, Neon writes. Requests run one at a time per instance (`exclusive`), so a second settle on the same instance waits for the first. |
| `/api/dealer/deliver` | 300 | at the limit | fallback only (dealer-first): sync, proof, send and confirm. |
| `/api/solana/relay` | 200 | yes | vendored Gloam relay. |
| `/api/solana/spr/[...path]` | 60 | yes | vendored prover/indexer proxy. |
| `/api/solana/rpc` | 30 | yes | RPC proxy. |
| `/api/dev/wallet-signing/send` | 120 | n/a | 404 in production. |

**Verdict:** the settle route was never timed. Each wait has its own bound and their sum fits, but the worst case (cold instance + full dealer sync + new lookup table + a queued second settle) can approach or pass 300 s, and the dealer-first fallback (`deliver`) is in the same position. A 504 on settle is safe (it sends nothing; the member presses **Complete the buy** again, which returns the stored settlement if the first run finished, or starts over), so this doesn't block deploying. **Start-then-poll** (POST starts the work and returns `202 { job }`, the browser polls `GET /api/dealer/settle?job=…`, the job's state in Neon) is the fix if the first deployed buys show settle times above ~120 s or any 504. Measure first: the Vercel function log shows each settle's duration.

## 6. After deploying

- Put the URL in `docs/STATUS.md` (Proven live only with a landed transaction from it) and the README.
- Keep the relayer and dealer funded on devnet (`npm run dealer:check`).
- Rotate any key that was ever shown in a terminal you shared or a screenshot.
