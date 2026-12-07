# FAILURE_MODES

Guards decided before the code that calls each dependency.

| ID | Dependency | Failure | Guard | Where |
|---|---|---|---|---|
| F1 | CoinGecko | 429 / 5xx / timeout (8 s) | Refusal `CG_UPSTREAM`; NAV becomes `incomplete`; contributions and quotes refused. Never cached as a value. | `lib/coingecko/client.ts`, `core/nav.ts` |
| F2 | CoinGecko | Price present without `last_updated_at` | `unpriced` ("no price time"). We never stamp our own fetch time as the price time. | `lib/coingecko/parse.ts` |
| F3 | CoinGecko | 401/403 (bad or expired key) | Proxy turns it into 502 `CG_UPSTREAM`, never passing it through as data | `app/api/cg/[...path]/route.ts` (A07 test) |
| F4 | Rings indexer (devnet) | Lags behind a confirmed tx | `syncVault` with `requireSlot` + patient retry (~6 min); UI says it can take a minute | `lib/rings/vault.ts` |
| F5 | Rings prover | Proof stale at execute | T1 proved 917 s; beyond that, re-prove at final approval (planned) | spike T1 |
| F6 | Any send | Ambiguous outcome (blockhash expired, no status) | State `unknown`, Solscan link, **no resend button** | `lib/solana/browser.ts`, `core/states.ts` |
| F7 | Dealer quote store | Server restart or multi-instance deploy loses or splits the used-set | Single `next start` process for the demo. A restart drops unfilled quotes (they expire anyway); a quote is marked used **before** delivery is sent. Multi-instance needs a shared store first. | `lib/dealer/quoteToken.ts` |
| F8 | Dealer delivery | Delivers, club never executes payment | `delivered` → `unpaid` after grace; loss recorded. Mitigation: delivery requires an already-**approved** proposal | `core/states.ts`, `lib/dealer/guard.ts` |
| F9 | Dealer | Delivers against a verified, approved payment, and the club never executes it: e.g. a member spends the same notes in another proposal first, so the payment's nullifiers are already used, or the proof expires. | Residual risk, accepted. The dealer reads the exact payment (T7), refuses proofs with < 120 s left (`PAYMENT_EXPIRING`) and delivers one proposal at a time, but nothing on chain makes the club pay after delivery. Becomes F8 `unpaid`. Only atomic settlement (RFQ, `ROADMAP.md`) removes it. | `lib/dealer/server.ts`, `lib/dealer/guard.ts` |
| F14 | Dealer delivery send | Signed, then the send throws or the blockhash expires with no status | `unknown` (HTTP 202 with Solscan link). Quote and proposal were marked used before sending, so it is never re-filled. | `lib/dealer/server.ts`, `app/api/dealer/deliver/route.ts` |
| F10 | Gloam relay | Relayer out of devnet SOL | Relay GET shows `funded:false`; the demo checklist funds it first | vendored `relay/route.ts` |
| F11 | Browser storage | localStorage blocked or cleared | Club store returns empty; UI says "keep the invite link"; the link re-adds the club | `lib/club/store.ts` |
| F12 | Invite link | Truncated by a chat app | `INVITE_MALFORMED` with "ask for the full link" | `lib/club/invite.ts` |
| F13 | Wallet | User rejects signature | Error state; nothing was sent | `CreateClubForm.tsx` |
