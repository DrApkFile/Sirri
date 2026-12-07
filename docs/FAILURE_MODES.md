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
| F9 | Dealer | Delivers against a verified, approved payment, and the club never executes it: e.g. a member spends the same notes in another proposal first, so the payment's nullifiers are already used, or the proof expires. | **Closed for atomic buys (D7):** payment and delivery land together or not at all; if the notes were spent first the whole transaction fails and the dealer keeps its asset (T9 attack B). Still the residual risk of the dealer-first fallback (`/api/dealer/deliver`): becomes F8 `unpaid` there. | `lib/dealer/settle.ts`; fallback `lib/dealer/server.ts`, `lib/dealer/guard.ts` |
| F14 | Dealer delivery send | Signed, then the send throws or the blockhash expires with no status | `unknown` (HTTP 202 with Solscan link). Quote and proposal were marked used before sending, so it is never re-filled. | `lib/dealer/server.ts`, `app/api/dealer/deliver/route.ts` |
| F15 | Club lookup table | Not created yet, or not yet usable (a table is usable from the slot after its last extension) | The dealer creates it on the club's first buy and waits until it is usable (30 s bound) before composing; past that, `DEALER_UNAVAILABLE` and nothing is signed. A table whose contents don't match is never used: the dealer makes a new one | `lib/dealer/table.ts` |
| F16 | Settlement send | The member's signed settlement isn't seen by its blockhash's expiry | `unknown` with a Solscan link and no resend button. The dealer won't sign a new one for the same buy until the old blockhash has expired (`SETTLEMENT_PENDING`), so two valid copies never exist; even then only one can land (the proposal executes once) | `lib/dealer/settleIssue.ts`, `components/buy/*` |
| F17 | Dealer notes | Two settlements for different clubs, signed close together, pick the same dealer notes | At most one lands; the other fails on chain and moves nothing (the member loses its fee). The dealer syncs before every build | `lib/dealer/server.ts` |
| F18 | Shares ledger store | Server restart (memory store until task 6) | The ledger is lost and shares show "no entries"; the vault's money is untouched. The page says the ledger is kept in memory on this server | `app/api/ledger/[id]/route.ts` |
| F19 | Contribution landed, ledger entry not written (price stale, tab closed, store conflict) | Units missing for a real payment | The browser keeps the unrecorded payment and offers "Record my share" again; the entry is checked against the chain like any other. A conflict re-reads the ledger and recomputes | `components/contribute/*`, `lib/club/ledger.ts` |
| F10 | Gloam relay | Relayer out of devnet SOL | Relay GET shows `funded:false`; the demo checklist funds it first | vendored `relay/route.ts` |
| F11 | Browser storage | localStorage blocked or cleared | Club store returns empty; UI says "keep the invite link"; the link re-adds the club | `lib/club/store.ts` |
| F12 | Invite link | Truncated by a chat app | `INVITE_MALFORMED` with "ask for the full link" | `lib/club/invite.ts` |
| F13 | Wallet | User rejects signature | Error state; nothing was sent | `CreateClubForm.tsx` |
