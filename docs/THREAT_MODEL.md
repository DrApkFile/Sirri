# THREAT_MODEL

## Adversaries and defences

| ID | Adversary | Capability | Defence | Where |
|---|---|---|---|---|
| A1 | Chain observer | Reads every transaction | Holdings, amounts and assets are in Rings notes; private legs name no mint or token account (A09) | `src/lib/rings`, `scripts/verify-privacy.ts` |
| A2 | Sirri's server operator | Sees API traffic | The club key never leaves the browser (URL fragment); CoinGecko price lookups send token addresses, not balances; 30-day charts are fetched for every token the club could hold, not only the ones it holds; `/api/exposure` sees the wallet address that signed (and passes it to CoinGecko) but stores nothing | `src/lib/club/invite.ts`, A10 |
| A3 | A single club member | Has the club key | Can *see* the vault's private balance; cannot spend it without the Squads threshold | Squads v4 |
| A4 | Malicious client vs the dealer | Calls `/api/dealer/deliver` | Delivery only for an **approved** proposal whose decoded transfer pays the dealer exactly the quoted amount; quotes are single-use with a TTL | `src/lib/dealer/guard.ts`, `src/lib/dealer/server.ts`, A05/A06 |
| A5 | Abuse of the CoinGecko proxy | Calls arbitrary paths, burns the key | Path allowlist, per-IP rate limit | `src/app/api/cg/[...path]/route.ts`, A07 |
| A6 | Abuse of the fee relay | Gets the relayer to pay for arbitrary transactions | Gloam's relay policy (only Rings transactions of known shapes), OFAC screen, rate limits | `src/lib/solanaRings/relayPolicy.ts` (vendored) |
| A7 | Stale or poisoned prices | Wrong NAV / unfair units | Prices carry `pricedAt`; stale or missing → `incomplete`, contributions refused | `src/core/nav.ts`, `src/core/units.ts` |
| A8 | A member lifts the dealer's delivery | Receives the dealer-signed settlement and tries to send the delivery without the club's payment | The delivery's proof binds the dealer as payer and the dealer's signature covers the whole message: alone it is refused in both forms (T9 check C); with the execute stripped the dealer's signature doesn't verify (T9/T9b A2) | T9, T9b evidence |
| A9 | The dealer composes a hostile settlement | Returns a transaction that charges the member, runs another program, executes another proposal or under-delivers | The member's browser checks it before the wallet sees it: v0, member pays the fee, only a ComputeBudget limit (no price), this proposal's execute and the Rings pool; the member appears in no other instruction; no known mint in the table; the dealer's signature is valid; the delivery decrypts with the club key to exactly the quoted units (A11) | `src/lib/dealer/settleCheck.ts`, `src/components/buy/*` |
| A10 | The member's wallet edits the message | Adds priority fees or compute settings (Solflare does this when it is the only signer, W1) | The dealer signs first, so an edited message voids its signature and can't land; the browser compares the returned message byte for byte and refuses to send a changed one | `src/lib/solana/browser.ts` (`signPresigned`) |
| A11 | The ledger server | Stores the encrypted shares ledger | It holds ciphertext under an id derived from the club key: no multisig, amounts or members. Forging or reordering entries breaks the readers' checks (A12). It **can** withhold the newest entries | `src/app/api/ledger/[id]/route.ts`, `src/core/shares.ts` |
| A12 | A member writes a false ledger entry | Claims a payment that isn't theirs, or units that don't follow | Readers decrypt each claimed payment with the club key (amount must match), check the arithmetic chain and refuse a payment claimed twice. A member **can** claim another member's payment first; every entry names its wallet, so the club sees it |  `src/core/shares.ts`, `src/lib/club/ledger.ts` |

## Not defended against
- Linking members to clubs: Squads membership and member→vault payments are public.
- Timing correlation between a club's buys and the dealer's public restocking when few clubs trade.
- The dealer learning every trade it fills.
- The dealer's lookup table: it lists the club's multisig and vault next to the dealer as authority, so it links that club to the dealer (already public through the settlement itself). It never holds a mint.
- The ledger server withholding the newest entries, and a member claiming another member's payment first (A11, A12).
- A member leaking the invite link (it grants read access).
- Helius's prover seeing transaction inputs while proving (default remote proving).
- Losing all copies of the club key (funds stay safe; read access is lost until re-shared).

## Server database (D9)
- Holds: ledger ciphertexts under unlinkable ids, quotes, attached prices, issued (dealer-signed, member-unsigned) settlements, used-quote and filled-proposal sets. A database reader learns which clubs (multisigs) traded with the dealer, when, and at what quoted units, as the dealer itself does. Not: club keys, members' shares or holdings.
- A database writer could withhold or delete ledger entries (shares show `—` or lose entries; money stays in the vault), or delete a used-quote mark (the on-chain proposal still executes once, so an atomic buy can't be filled twice).
- `DATABASE_URL` lives in server env only; it never reaches the browser.

## Community listings (task 7)
- Opt-in only. A listing links a club's public multisig to a name and a theme chosen by a member; anyone could already see the multisig, its members and its vote times on chain, so a listing adds the name and makes the club easy to find. Holdings, value and performance are never stored or shown; the response type has no field for them (tested).
- Who can list: a wallet that is a member of the multisig on chain, with a fresh (10 min) signature over a message naming the club, name and theme. Unlisting needs its own message, so a captured listing signature can't take a club down, and a replayed one within 10 minutes only re-lists the same name.
- Abuse: any member can rename or unlist the club (members are trusted with the club). The list is capped at 200 and chain reads are cached 60 s.

## Club chat (task 14, D11)
- The server sees who wrote and when, not what: it stores per club {id, sender, time, nonce, ciphertext} and nothing else (the routes have no plaintext field; tested). The key is HKDF-SHA256 from the club key (label `sirri/chat-key/v1`, separate from the ledger key) and never leaves the browser; messages are AES-256-GCM with a random 96-bit nonce.
- Club and sender are associated data: the server can't move a message to another club or relabel its sender without it showing as unreadable. It can delete, withhold or replay a stored message (a replay shows the same text again with a new id). It also sees message lengths (padded only by JSON framing) and how often each member writes.
- Who can read or write: a wallet that signed a fresh message naming the club and is a member of the Squads multisig on chain. The server then issues a 12-hour HMAC session token (key: its own label over `DEALER_QUOTE_SECRET`); every read and send re-checks the token and membership (cached 60 s), so a removed member is cut off within a minute. The token is kept in the member's browser; a stolen token reads ciphertext only, since reading text needs the club key.
- Anyone with the club key (any member, or anyone given the invite link) can read every message; a member could write as another member only through the server, which stamps the sender from the session. Messages are kept per club up to 300 (older ones drop off); a member can flood the chat.
- Quantum note: the content is symmetric (AES-256-GCM, HKDF-SHA256) with no public-key exchange, so Shor's algorithm doesn't apply; Grover leaves about 128-bit security. The club key itself travels in the invite link, so its secrecy is what matters. The wallet signature (Ed25519) only gates access to ciphertext.

## On-demand test mirrors (task 22, D13)
- Abuse: someone asks for many mirrors to drain the dealer's devnet SOL or fill the inventory with junk. Defences: only a token that passes Sirri's bar (checked again on the server from CoinGecko, not trusted from the browser) gets one; one mirror per real token (registry entry plus a mint address derived from the real mint, so repeats cost nothing); at most 3 new mirrors an hour and 10 a day for the whole server, counting ones still being made; none while the dealer's public devnet SOL is under 0.1. Each costs about 0.01 SOL of rent and fees.
- The routes don't ask who is calling: anyone can make the server check a token's bar (three CoinGecko calls) or start a mirror within the limits above. The per-IP CoinGecko rate limit doesn't cover them; the hour/day limit and the bar bound the cost.
- A token's data can change: the bar is checked when the mirror is made and shown again before each vote (pre-vote check), never cached as "approved".

## Automatic sync (task 24, D21; replaced the D18 backup)
- The server keeps one blob per wallet (row named from a hash of the address) and a version number. The blob is AES-256-GCM over gzipped JSON, with the wallet address as associated data. It holds the club keys, chat passes, waiting join requests' box keys and the rest of the app's browser data; the server can't open it.
- The sealing key is HKDF-SHA256 over the wallet's Ed25519 signature of a fixed text, unchanged from D18. Ed25519 signatures are deterministic (RFC 8032), so the same wallet makes the same key on any device. That signature is never sent; apiFetch refuses any request containing the sealing key or a club key.
- Reading or replacing the blob needs a 30-day sync pass: an HMAC token naming the wallet, issued only for a fresh signature (10 minutes) of a different, timestamped text. A pass can't be edited to name another wallet or used after it ends (tested). Someone holding a device's pass could replace or delete that wallet's blob (losing synced data, not keys the browsers still hold) but can't read it.
- A save names the version it read; an older one is refused, so two devices can't blindly overwrite each other (tested). Merging combines both devices' changes; a club is never dropped unless one device removed it and the other didn't change it.
- The device keeps the sealing key and the pass in localStorage, beside the club keys it already keeps there, so script running in Sirri's page could read all three; that was already true of the club keys.
- Phishing: a page that gets the wallet to sign the exact unlock text could open a stolen blob. The text says to sign it only on Sirri.

## Chat attachments (task 24, D19)
- A picture (PNG, JPEG, GIF, WebP) or PDF of up to 2 MB is sealed in the browser with the chat key (AES-256-GCM, club and uploader as associated data) and uploaded as ciphertext to its own row (`chatf-` + a hash of club and file id); the message that points to it carries the file's id, name, type and size inside the sealed message. The server sees that a member uploaded a file of about so many bytes, and when; not what it is or what it's called.
- Same session check as messages: only a member's chat session can upload or read, and a file id opens only within its own club (the row name includes the club). A file from another club or uploader doesn't open (tested).
- The type comes from the file's first bytes, checked when it is sealed and again when it is opened; SVG and HTML are refused. Pictures show in an `<img>` from a blob address; a PDF is saved to the device, not opened in a tab.
- Abuse: a member can fill the club's space; each club keeps 40 files and 40 MB of ciphertext, oldest emptied first, so older attachments can disappear ("removed to make room").

## Joining an open club (task 24, D20)
- The server stores, per club, each joiner's wallet, X25519 box public key, the SHA-256 of a private ticket, and the wallet's signature over those; later, the sealed box. It never holds the club key or the box private key, which stays in the joiner's browser.
- A dishonest server can't swap in its own box key (the joiner's signature covers it, and members' browsers re-check it before proposing or sealing), and can't hand the joiner a key of its own making (the joiner's browser opens a box only if a current member on chain signed that exact box, and only once its own wallet is a member). Both are tested.
- Members' browsers seal the key only to a wallet that is a member on chain, so a request alone never gets a key; the club's own Squads vote decides.
- What a request reveals: that a wallet asked to join a listed club. The list is shown only to members' chat sessions; the ticket lets only the joining browser read or withdraw its request.
- Side effect: running an add-member vote makes Squads close every vote still waiting for approvals; the UI says so before anyone proposes or runs it.
- Abuse: anyone can sign requests from fresh wallets; each club keeps 50 waiting for 14 days, and members simply ignore ones they don't know.

## Not analysed
- Rings circuit soundness and audit status (out of scope; Helius-audited per their docs).
- Squads v4 program security (audited upstream).
- Browser extension wallet compromise.
