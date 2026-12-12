# DECISIONS

## D1: Consumer Apps track
Context: 62 Long Tail repos by day 2; AI Agents has ~25, mostly near-identical token-scout agents; Consumer has ~9.
Decision: enter Consumer Apps.
Rejected: AI Agents (crowded, same idea repeated); Trading (good fit for correctness, but private trading is our wedge only as a consumer product).
Consequence: judged on usefulness to newcomers, so plain language is a requirement.
Where: `briefing/LANDSCAPE.md`.

## D2: Privacy via Helius Rings, vault-owned
Context: the user wants holdings private, not just contributions. Gloam accounts belong to one wallet.
Decision: the Squads vault PDA owns Rings notes directly (ProgramOwner/ShieldedPda).
Rejected: a treasurer-held Gloam account (trust in one person); Token-2022 confidential transfers (status disputed, stock mints lack the extension); Arcium/Umbra (no documented PDA ownership); MagicBlock (its "private swap" is a public Jupiter swap).
Consequence: experimental SDK API; pinned versions; proof staleness bounded (≥ 15 min proven).
Where: `src/lib/rings/vault.ts`; spike T1.

## D3: Run Gloam's relay ourselves on devnet
Context: gloam.trade serves mainnet only.
Decision: vendor Gloam's MIT `/api/solana/{rpc,spr,relay}` into Sirri, set to devnet.
Rejected: Rings SDK only (loses Gloam); mainnet-only Gloam (costs real money for every demo).
Consequence: we fund a devnet relayer; label "Gloam-compatible, using Gloam's open-source relay", never "endorsed by".
Where: `src/app/api/solana/*`, `src/lib/solanaRings/*`; spike T4.

## D4: Dealer-delivers-first private buys
Context: no TypeScript RFQ builder (T3); co-signing inside a Squads transaction is unproven.
Decision: the dealer delivers privately against an approved payment proposal; members then execute the payment.
Rejected: public Jupiter buys (breaks the product's promise); atomic RFQ (stretch).
Consequence: the dealer is a trust point and takes the non-payment risk; stated in the app.
Where: `src/lib/dealer/*`; spike T6.

## D5: No club database
Context: a server holding club keys would see every club's holdings.
Decision: the club key travels only in the invite URL fragment and lives in members' browsers.
Rejected: server DB (central honeypot); onchain encrypted metadata (time).
Consequence: losing every member's browser data plus the link loses read access (not funds). The app offers "copy invite link" as backup.
Where: `src/lib/club/invite.ts`.

## D6: Devnet with labelled test mirrors
Context: xStocks and Jupiter don't exist on devnet.
Decision: dealer-minted devnet mirrors (tSPYx…) priced by the mainnet asset's CoinGecko price, labelled "test mirror".
Rejected: mainnet for the demo (real money; Gloam/xStocks interface setup costs); a mainnet fork (Rings indexer/prover don't follow forks).
Where: `src/lib/dealer/inventory.ts`. 9 Dec: four more, tNVDAx, tTSLAx, tAAPLx, tQQQx (`npm run mirror:add`): classic SPL Token mints at the dealer's seed-derived addresses (`mirror-<symbol>`), dealer as mint authority, 8 decimals like the mainnet xStocks (Token-2022 there); each added only after its mainnet mint, CoinGecko coin id and a fresh CoinGecko price were checked. tSPYx stays first: the demo seed buys the first mirror.

## D7: Atomic settlement replaces dealer-first for buys (7 Dec 2026)
Context: T9 (v1, dealer pays), T9 check C and T9b (v0, member pays) passed on devnet: the club's approved payment and the dealer's private delivery land in one transaction or not at all, and the member can't lift the delivery out. The owner's Solflare run of `/dev/wallet-signing` (W1): with another signature already present the wallet hands the message back unchanged; as the only signer it changes it. v1 can't go through web3.js 1.99 or the wallet adapter.
Decision: buys settle atomically, option (c) of `docs/ATOMIC_SETTLEMENT.md`: v0 with the club's own lookup table (never a mint), the member as fee payer, the dealer signs first on the server, then the member's wallet signs through the adapter and sends. Each club gets its own table, created by the dealer on the club's first buy.
Rejected: (a) v1 (can't reach the wallet); the flipped order, wallet first (Solflare edits sole-signer messages, so the dealer would be co-signing bytes it never agreed to); (b) dealer pays the fee (works, but the dealer would pay for buys that are never sent); keeping dealer-first (F9: the club can fail to pay after delivery).
Consequence: F9 closes for atomic buys. The dealer's pre-signature also locks the message against wallet edits: an edited transaction can't land, and the browser refuses to send one. Phantom is untested. A settlement that isn't seen by its blockhash's expiry is `unknown` until the chain answers. Dealer-first (`/api/dealer/deliver`) stays as the documented fallback. Supersedes D4 for buys; replaces the PRD's "never: atomic RFQ" (this isn't an RFQ swap, see `ATOMIC_SETTLEMENT.md`).
Where: `src/lib/dealer/settle.ts`, `src/lib/dealer/settleCheck.ts`, `src/app/api/dealer/settle`; evidence `evidence/spikes/t9-*.json`, `t9b-member-pays-fee.json`.

## D8: Member shares in an encrypted ledger the server can't read (7 Dec 2026)
Context: units (PRD §6.2) need a record every member can read: who put in how much, at what club value. D5 rules out a club database the server can read. The browser RPC proxy (vendored, not to be changed) has no `getSignaturesForAddress`, so an on-chain ledger can't be listed from the browser.
Decision: each contribution becomes one ledger entry, encrypted in the browser with AES-GCM under a key derived from the club key, and stored by the server under an id that is also derived from the club key. The server sees ciphertext, entry sizes and timing only, never the multisig, amounts or members. Every reader decrypts the entries and checks each one: the contribution's private payment is looked up by signature and decrypted with the club key (the amount must match), the arithmetic must chain (units before = the sum so far, units = the formula), and no payment is claimed twice. Any failed check shows shares as `—`.
Rejected: shares in each browser only (members can't see totals); a readable server table (D5); memo transactions (can't be listed through the proxy).
Consequence: the price used for an entry is the contributor's CoinGecko read, recorded with its source and time but not re-checkable later. The server can withhold the newest entries (it can't forge or reorder them unnoticed). The store was in memory at first; since 8 Dec it is Neon Postgres when `DATABASE_URL` is set (one versioned row per store, compare-and-set writes), else a JSON file in `.data/`, so a restart keeps the ledger and several instances share it. The UI warns only if the store reports it isn't durable.
Where: `src/core/shares.ts`, `src/lib/club/ledger.ts`, `src/app/api/ledger/[id]/route.ts`.

## D9: Server bookkeeping in Neon Postgres (8 Dec)
Context: Vercel has a read-only disk and runs several instances; the JSON files allowed one process only (F7, F16, F18).
Decision: the same small store interface, now async, with a Postgres backend (Neon's HTTP driver, `@neondatabase/serverless`) required (`DATABASE_URL`; since 8 Dec night the app has no file fallback, JSON files are for tests only, `SIRRI_STORE=json`). The table comes from numbered migrations (`npm run db:migrate`, `src/lib/store/migrations.ts`), never created on the fly. One row per store (`sirri_state`: name, version, state as JSON text). Every change reads the state and version, decides, and writes only `WHERE version = <read>`; a lost race reads again and decides again (up to 8 times, then `STORE_UNAVAILABLE`). The decisions that must be single-use are made inside that step: `claimUse` (quote), `attachOnce` (quote ↔ buy), `claimFill` (dealer-first), and the ledger's next-position append.
Rejected: interactive transactions over WebSockets (more moving parts on serverless); per-store tables (the whole states are small: a club's ledger is ≤500 ciphertexts).
Consequence: what the database holds is what the JSON files held: ciphertext, quotes, attachments, issued settlements and used sets. Never a club key or a holding. `DATABASE_URL` is server-only. Tested against a real Postgres (PGlite) with racing instances; against Neon itself by `npm run db:restart-check` (two processes, own table, dropped after).
Where: `src/lib/store/persist.ts`, `tests/adversarial/store-postgres.test.ts`.

## D10: The dealer's size limit from CoinGecko liquidity (8 Dec)
Context: the dealer prices test mirrors with the real token's CoinGecko price. A quote far larger than the real token's market could never be hedged, and members should see when a token is thin or being sold off.
Decision: `/api/dealer/quote` reads `/onchain/networks/solana/tokens/multi/{mint}?include=top_pools` and refuses a quote above `DEALER_MAX_POOL_SHARE_BPS` (default 100 = 1%) of `total_reserve_in_usd` (`QUOTE_TOO_LARGE`); no liquidity figure refuses (`LIQUIDITY_UNKNOWN`), never a guess. The buy screen shows the same data to every member before they vote ("Before you vote"): the market price on Solana next to the dealer's, buys and sells on the biggest pool in the last hour and 24 hours, money in its pools, and Sirri's own warnings (authorities, trust score, top-10 holders, small market under $100,000, heavy selling at 2× more sells than buys), each marked unknown when data is missing.
Consequence: one more CoinGecko call per quote. The warnings are labelled as Sirri's checks on CoinGecko data, not CoinGecko ratings.
Where: `src/lib/coingecko/market.ts`, `src/core/vetting.ts`, `src/app/api/dealer/quote/route.ts`, `src/components/buy/MarketCheck.tsx`.

## D11: Club chat, end to end encrypted, members only (9 Dec)
Context: clubs need to talk about what to buy without that talk reaching Sirri's server or outsiders (redesign step 3).
Decision: a Chat tab on the club page. Key = HKDF-SHA256(club key, salt `sirri/chat/v1`, info `sirri/chat-key/v1`), separate from the shares ledger's key; AES-256-GCM, random 96-bit nonce per message, associated data = club + sender. Text only, 1–1,000 characters. Ciphertext only in Neon, one row per club (named by a hash of the multisig), last 300 kept. Access: one wallet signature over a plain message naming the club opens a 12-hour session token (HMAC under its own label over `DEALER_QUOTE_SECRET`, so no new secret to deploy); the server checks the signature and Squads membership on chain at opening and membership again on every read and send (cached 60 s). The page polls every 5 s while the chat shows (15 s otherwise, for the unread badge).
Rejected: a wallet signature per message (a wallet popup per line); per-member public-key encryption (the club key already is the members' shared secret, and adds a public-key layer for no gain within a club); websockets (the RPC proxy and Vercel functions are request-based).
Consequence: the server learns who writes, when and roughly how long, never what. Without `DEALER_QUOTE_SECRET` the chat answers `NOT_BUILT`.
Where: `src/lib/club/chat.ts`, `src/lib/chat/*`, `src/app/api/chat/*`, `src/components/ChatPanel.tsx`, `tests/adversarial/chat.test.ts`.

## D12: Display names and club events in the chat room (9 Dec)
Context: the chat should read like a real club room: names instead of addresses, and the club's own activity (buys, money in, cash-outs) between the messages, with no new server data.
Decision: a display name is a chat message of its own kind (`{v:1, name}` instead of `{v:1, text}`), sealed with the same key, nonce and sender-bound associated data, through the same routes and checks; the newest per sender wins, so nobody can set another member's name. 1–24 characters, no control or text-direction characters. Opened names are cached in this browser per club (`sirri:names:<multisig>`, next to the club key) for the Members, Votes and Activity tabs. Club events are built in the browser from the opened share records, the votes on chain (Squads status, its time, the vault transaction's creator) and each buy's attached price; nothing about them is sent or stored. A cash-out's percentage is left out when an earlier cash-out of the same member has an outcome we can't read.
Rejected: a names table on the server (new server data, and it would see names); posting events as chat messages (the server would learn when buys happen, and the text would duplicate what the chain and ledger already say).
Consequence: the server learns that a member sent something short, not that it was a name. A name set before this browser opened the chat shows after the next full chat read. Old ciphertext rows are unchanged.
Where: `src/lib/club/chat.ts`, `src/lib/club/names.ts`, `src/lib/club/clubEvents.ts`, `src/lib/club/clubEventsRead.ts`, `src/lib/club/chatView.ts`, `src/components/chat/*`, `tests/adversarial/chat-room.test.ts`.

## D13: Test mirrors made on demand for a pasted token (9 Dec)
Context: a member can paste any Solana token (task 22). On devnet the real token doesn't exist, so a club can only buy a test mirror of it, and the fixed list (D6) can't cover every token.
Decision: on the first buy of a pasted token, the dealer makes its devnet test mirror: a classic SPL Token mint at an address derived from the dealer and the real mint (`createWithSeed`, seed `od-` + the first 29 characters of the real mint), the dealer as mint authority, the real token's decimals; about $50,000 worth (at CoinGecko's price then) minted to the dealer and put into Rings, which also sets up the mint's private-token support. It is listed in the server store's `mirrors` registry and joins the inventory labelled "test mirror", priced from the real token's CoinGecko data, under the same liquidity cap (D10) and referee as the fixed mirrors. Only a token that passes Sirri's bar gets one (`src/core/buyBar.ts`: CoinGecko prices it within the hour; its main pool holds at least $100,000; at least 1,000 holders; no freeze authority; mint authority revoked, or shown as a warning; the 10 largest holders own at most 60%; missing data fails). One per real token: the registry has one entry per real mint and the mint address is deterministic, so a retry after a crash reads the chain and carries on (each signature is saved before sending). At most 3 new mirrors an hour and 10 a day for the whole server, and none while the dealer's public devnet SOL is under 0.1.
Rejected: a mainnet swap for the real token (no real money in the demo; on mainnet the dealer would source the real token, ROADMAP); letting any member trigger a mirror without the bar (cost and junk tokens); one mirror per club (more SOL for nothing).
Consequence: the dealer holds a new mint's whole supply; the mirror's price is only ever the real token's CoinGecko price. A pasted token that passes the bar today may fail it later; an existing mirror stays buyable, with the pre-vote check showing the current numbers.
Where: `src/core/buyBar.ts`, `src/lib/dealer/onDemand.ts`, `src/lib/dealer/mirrorServer.ts`, `src/app/api/dealer/mirrors/route.ts`, `src/app/api/dealer/bar/route.ts`, `src/lib/dealer/mirrorsClient.ts`, `src/components/trail/BuyBarCard.tsx`.

## D14: One bar for every mirror on sale (11 Dec)
Context: pasted tokens had to pass Sirri's bar (D13), but the fixed xStock mirrors (D6) were offered without it. The owner asked for one bar: a curated mirror passes the same bar as a pasted token, or comes off sale with a reason.
Decision: the Buy sheet reads `/api/dealer/bar` for every mirror's real token (cached 10 minutes on the server; making a mirror always checks fresh) and offers only the mirrors that pass. The others stay in the picker, greyed, with the failed checks listed under "Off sale". A mirror whose bar can't be read is off sale too (fail closed). The picker groups mirrors as "Fits your club's theme", "Stocks" and "Tokens". No separate xStock thresholds: the xStocks get exactly `BUY_BAR`. Token mirrors: seven real Solana tokens are candidates (`src/lib/dealer/tokenPicks.ts`; JUP left out, 64.7% top-10 on 8 Dec); `npm run mirror:tokens` checks them all and, with `--run`, has the dealer make the first three that pass, at least one DeFi.
Rejected: enforcing the bar in `/api/dealer/quote` for now (the demo seed buys tSPYx through the routes; if tSPYx fails the bar the seed would break, so that waits for the owner after the seed run); looser thresholds for xStocks (none were documented, and inventing them would make "one bar" untrue).
Consequence: replaces D13's "an existing mirror stays buyable": in the app it doesn't while it fails the bar. A buy built outside the Buy sheet can still get a quote for a mirror that fails. If fewer than three picks pass, no token mirror is made and the script says why.
Where: `src/lib/dealer/tokenPicks.ts`, `src/components/buy/BuyPanel.tsx`, `src/lib/dealer/mirrorServer.ts`, `scripts/token-mirrors.ts`.
Update (11 Dec): the "no separate xStock thresholds" part is replaced by D15.

## D15: A separate bar for tokenized stocks (11 Dec)
Context: the first `npm run mirror:tokens` run (11 Dec, `evidence/mirror-bar.json`) failed all five xStock mirrors on the token bar, on two checks only: the freeze authority (set on tNVDAx, tTSLAx and tAAPLx; unread on tSPYx and tQQQx) and the 10 largest holders (63.8% to 94.6% against 60%). Both follow from how tokenized stocks are issued: the issuer keeps the mint and freeze authority to issue and redeem tokens against the shares it holds, and we read the high concentration as supply held by the issuer, custodians and exchanges. We haven't checked whose the largest wallets are. The owner chose a separate bar for them over keeping stocks off sale.
Decision: `XSTOCK_BAR` in `src/core/buyBar.ts` keeps every token-bar check the same (CoinGecko price at most 1 hour old, main pool at least $100,000, at least 1,000 holders, missing data fails). Two things change. The issuer's freeze authority, set or unread, is a warning instead of a failure. The 10 largest holders may own up to 80% instead of 60%. It applies only to the real mints of the fixed xStock mirrors (`XSTOCK_MAINNET_MINTS`); every other token, pasted or picked, keeps `BUY_BAR`.
Why 80%: the cap was set on 11 Dec after seeing those readings, so it is a judgement, not an industry figure. It allows the concentration that comes from issuance and custody, and it still blocks a stock where a handful of wallets hold nearly everything. On the 11 Dec readings, tSPYx (63.8%), tNVDAx (67.0%), tTSLAx (66.6%) and tQQQx (76.2%) pass and tAAPLx (94.6%) stays off sale.
Rejected: dropping the holder check for stocks (it is the one check that would catch a stock held almost entirely by one party); leaving out wallets we believe are the issuer's or exchanges' (we can't verify whose they are from CoinGecko's data); the stock bar for pasted tokens that look like stocks (anyone can name a token "SPYx").
Consequence: the Buy sheet offers four stocks and shows tAAPLx off sale with its reason, as long as the live readings stay where they were. A tokenized stock's warnings now include the issuer's freeze power, so members see it before a vote. The demo seed's tSPYx buy and the re-test's buy step use a mirror that passes.
Where: `src/core/buyBar.ts`, `src/lib/dealer/inventory.ts`, `src/lib/dealer/tokenPicks.ts` (`barLimitsFor`), `src/lib/dealer/mirrorServer.ts`.

## D16: The Research score (12 Dec)
Context: the owner asked for a Research tab of token cards, each with a score, starting from what's trending, and asked what CoinGecko would want the score built on.
Decision: the feed starts from CoinGecko's Trending Pools by Network for Solana (24 hours, include base and quote tokens, pages 1-10, one card per token; SOL, USDC and USDT are never a card). Each card's score out of 100 is half CoinGecko's GeckoTerminal score (GT Score, from the token info reply) and half Sirri's own buy bar (D14/D15), where each of the bar's six checks counts 1 for a pass, 0.5 for a warning and 0 for a failure. The words follow CoinGecko's own reading of the GT Score: 75 or more "Healthy" (what its "good score" filter keeps), 50 or less "Red flags", between "Mixed". No GT Score: no score, shown as "—", with the bar still shown.
Why: CoinGecko's own quality signal carries half the weight, and Sirri's bar is what decides whether a club can actually buy it, so the score and the "Propose to club" button agree. Half and half is a judgement, not a CoinGecko figure.
Rejected: filtering the feed with the megafilter's `good_gt_score` (the owner asked to start from trending; low scores stay visible, marked "Red flags"); a score from price moves (it would reward pumps).
Consequence: "Propose to club" is enabled only when the bar passes, and opens the club's Buy sheet for the token, so the normal quote and vote follow (the dealer makes the devnet test copy on the first buy, D13). "Share to club" sends the card's figures, sealed with the chat key, into the club's chat; the card says when the figures were read.
Where: `src/core/researchScore.ts`, `src/lib/coingecko/trending.ts`, `src/lib/research/`, `src/app/api/research/feed/route.ts`, `src/components/research/`, `src/components/chat/ChatTokenCard.tsx`.

## D17: Profiles, badges and follows stay public-only (12 Dec)
Context: the owner approved club profiles, activity badges and following a club.
Decision: a club's description is part of the signed listing message, so only a member's wallet can set it. Badges are computed from the same public chain facts and Sirri's count of completed buys that the community page already shows, never from holdings, value or returns. Following is kept in the follower's browser only; the server never learns who follows whom, and a followed club's facts come from the same public `/api/community` reply everyone reads.
Why: the privacy promise is that a club shows that it exists, never what it owns; a server-side follow list would be a new record of who is interested in which club.
Rejected: follows stored in Neon (would reveal interest and need sign-in); badges for "best performer" (needs returns, which are private).
Consequence: follows don't carry over to another browser or device. Signed listings without a description sign exactly the old text, so older clients keep working.
Where: `src/lib/community/listing.ts` (`listingMessage`, `badgesFor`), `src/lib/community/follows.ts`, `src/components/community/ClubCards.tsx`, `src/components/shell/ActivityFeed.tsx`.

## D18: Club-key backup sealed with the member's wallet (12 Dec)
Context: club keys live only in the browser, so a cleared browser or a new phone loses them unless the invite link was kept. The owner asked for a backup in Neon that the server can't read.
Decision: the Clubs tab's "Back up your club keys" seals this browser's club list with AES-256-GCM under a key made by HKDF-SHA256 from the wallet's signature of a fixed unlock text (Ed25519 is deterministic, so the same wallet recreates it anywhere), bound to the wallet address. The server stores the ciphertext in one row per wallet; save, read and delete each need a fresh, separate signature (a save's covers the blob's hash). Restore adds only clubs the browser doesn't have.
Why: wallets can sign but not encrypt, and a signature over fixed text is the only secret a wallet can reproduce; keeping that signature in the browser means the server never has the key.
Rejected: a password (another secret to lose, and typed passwords are weak); storing the keys unsealed or sealed with a server key (breaks the promise that only members can read a club).
Consequence: a phishing page that gets the wallet to sign the same unlock text could open a stolen copy; the text says to sign it only on Sirri. Two signatures per backup or restore. CLAUDE.md's first invariant now names this exception.
Where: `src/lib/club/backup.ts`, `backupWire.ts`, `backupClient.ts`, `src/lib/backup/`, `src/app/api/backup/route.ts`, `src/components/club/KeyBackup.tsx`; tests `tests/adversarial/backup.test.ts`.

## D19: Chat attachments, sealed like messages (12 Dec)
Context: the owner asked for attachments in club chat. The chat row holds 300 small messages, so files can't live there.
Decision: pictures and PDFs up to 2 MB, sealed in the browser with the same chat key, each stored in its own server row; the chat message (sealed) points to it by a random id the server assigns. Type read from the bytes. Each club keeps 40 files / 40 MB.
Why: same promise as the chat (D11): the server holds ciphertext only. Own rows keep the chat row small and reads fast.
Rejected: a file store like Vercel Blob (a new service and package, and public URLs by default); larger files (Vercel's 4.5 MB request limit, and Neon rows); opening PDFs in a tab (a saved file avoids rendering untrusted content on Sirri's origin).
Consequence: old attachments drop off once a club passes its cap; the message stays and says the file was removed.
Where: `src/lib/club/chatFile.ts`, `src/lib/chat/fileStore.ts`, `src/app/api/chat/file/`, `src/components/chat/ChatAttachment.tsx`, `Composer.tsx`; tests `tests/adversarial/chat-file*.test.ts`.

## D20: Joining an open club: request, vote, sealed key hand-over (12 Dec)
Context: the owner asked for public clubs that strangers can join, not only look at, filtered by category and by "Open to join" / "Invite only". A new member needs the club key, and the server must never hold one.
Decision: a listed club can say it takes requests (the signed listing's "open" flag). On /community the joiner's browser makes an X25519 key pair and a random ticket, keeps both in its own storage, and the wallet signs a request naming the club, the wallet, the box public key and the ticket's hash (`POST /api/join/request`; the server checks the signature, that the club is listed as open and that the wallet isn't a member yet, and keeps at most 50 waiting per club for 14 days). Members see the requests in the Members tab (behind their chat session) after their own browser re-checks each signature. **Propose adding them** opens a Squads config vote (AddMember with full permissions, proposed and approved by the proposer in one transaction); the others approve in the Votes tab, and any member runs it with **Add them now**. Once the wallet is a member on chain, a member's browser seals the invite fragment to the joiner's box key (fresh X25519 key, ECDH, HKDF-SHA256, AES-256-GCM with club, wallet and both public keys as associated data), signs the exact box with their wallet and sends it (`POST /api/join/key`; the server re-checks both wallets on chain and the signature). The joiner's browser reads its answer with the ticket (`POST /api/join/status`), checks that a member on chain signed that exact box and that it is now a member, opens it, saves the club and withdraws the request.
Why: the server stores only a public box key, a ticket hash and a box it can't open. Binding the box key into the joiner's signature stops a server swapping in its own; the member's signature over the box stops a server handing the joiner a key of its own making. WebCrypto only, no new package.
Rejected: the server passing the key (breaks invariant 1); an invite link in a direct message (needs another channel and puts the key in a URL); adding members without a vote (the club decides who joins).
Consequence: running an add-member vote makes Squads close every vote still waiting for approvals (they must be proposed again); the vote and the Members tab say so, and stale votes are no longer listed. A browser without X25519 in WebCrypto (older Safari) can't ask to join. Joining takes the joiner's signature, a member's proposal, enough approvals, a run and a member's hand-over.
Where: `src/lib/join/` (wire, box, check, store, client, routes), `src/app/api/join/`, `buildAddMemberProposal` / `buildConfigExecute` / `addedMembers` in `src/lib/squads/instructions.ts`, `src/components/community/JoinButton.tsx`, `src/components/club/JoinRequests.tsx`, add-member rows in `src/components/buy/OpenBuys.tsx`; tests `tests/adversarial/join.test.ts`.
