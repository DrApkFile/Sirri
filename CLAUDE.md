# CLAUDE.md: agent guide for Sirri

## Every session
- **Start:** read `CLAUDE.md` and `docs/STATUS.md`, then do the **first unchecked task** in STATUS.md's task queue. Also read `docs/PRD.md` (source of truth), `docs/BUILD_CONTRACT.md`, `docs/CODE_BAR.md` and `docs/CLAIMS.md`. Briefing and research: `briefing/`.
- **End:** update `docs/STATUS.md` (Done, Proven live, Proven by spike only, Not built, Open problems, Task queue), then commit and push (see Git). Only list something as proven live when a signature or evidence file exists.

## What this is
Sirri is an investment club for friends where only the members can see what the club owns. It is built for Long Tail (CoinGecko API × Superteam Earn), Consumer Apps track, on Solana devnet. Deadline: **15 Dec 2026 23:59 UTC**.

## Invariants (never break)
1. **The club key never leaves the browser.** It lives only in the invite `#fragment` and localStorage. Every browser → API call goes through `apiFetch` (A10). Two owner-approved exceptions, both ciphertext the server can't open: automatic sync to Neon (D21, which replaced the D18 backup), sealed with a key made from the member's wallet signature, which never leaves the browser; and joining an open club (D20), where a member seals the key to the new wallet's box key, made and kept in that wallet's browser, only after the club has voted the wallet in.
2. **Never fabricate.** A missing or stale price is `unpriced`/`incomplete`, shown as `—`. Never zero, never a placeholder number. No test counts or tx hashes in docs until they exist.
3. **Fail closed.** The dealer guard refuses unless every check passes. `unknown` never resubmits; only a chain observation moves it.
4. **Money is BigInt.** Micro-USD and token base units. Floats only at the parse edge (`parseUsdPrice`). Rounding favours the club for units and the dealer for quotes.
5. **The core is pure.** `src/core/*` has no network, no framework and no `process.env`.
6. **Claims match evidence.** README, UI and pitch copy may only repeat PROVEN rows of `docs/CLAIMS.md`.

## Layout
- `src/app/(site)`: the landing page at `/` (own CSS, `landing.css`). `src/app/(app)`: the app shell (tabs Clubs `/app`, Community `/community`, Activity `/app/activity`) around every app page; club pages keep their URLs. Styling is plain CSS in `globals.css` (light theme), no Tailwind.
- `src/core`: pure engine + tests (A01–A04, A08).
- `src/lib/coingecko`: the allowlist (A07), a server client (`server-only`), and the shared reply parser.
- `src/lib/rings/vault.ts`: the vault's private balance. **Port of spikes T1/T6. Don't change the key derivation without rerunning a spike.**
- `src/lib/squads`: instruction builders (`instructions.ts`) and the programs a payment proposal may run (`inspect.ts`).
- `src/lib/dealer`: the guard (pure), proposal shape + payment preview (`preview.ts`, pure), the live dealer (`server.ts`, server-only: reads payments per T7, delivers per T6), quote signing and store, and inventory (test mirrors).
- `src/lib/rings/transactDecode.ts`: decoder for the Rings `transact` instruction (the SDK ships only the encoder). Port of the T7 spike.
- `src/lib/solanaRings` + `src/app/api/solana/*`: **vendored Gloam (MIT). Don't refactor.** See `VENDORED.md`.
- `src/lib/store/persist.ts`: the server's durable bookkeeping (shares ciphertexts, quotes, attachments, issued settlements, single-use sets) behind `StateBackend`: Neon Postgres (`DATABASE_URL`, required; tables from `migrations.ts` via `npm run db:migrate`). JSON files only in tests (`SIRRI_STORE=json`).
- `src/lib/club`: invite encode/parse, the key-leak guard, the browser club store, and vault setup (`setup.ts`: registration via proposal #1).
- `spikes/`: the reality-test kit that proved T1–T7. Use it for new spikes (T8 onwards).

## Commands
- `npm run gate`: typecheck + tests + build. It must pass before every commit.
- `npm run dev`, then http://localhost:3000.
- `npm run verify:privacy -- <sig> [mint]`: the A09 evidence file.
- `npm run db:migrate [-- --import .data]`: applies the Neon migrations (and copies old JSON stores in, never overwriting). `npm run db:restart-check`: the two-process restart test against Neon in its own table.
- `npm run relay:key`: makes the devnet relayer key and prints the `.env.local` line.
- `npm run find:run -- "<invite link>" [--buy <n>]`: rebuilds a run's signatures from the multisig's public history, the vault's private history (club key from the link, in memory only) and members' top-ups; prints a ready `record:run` command. Read-only.
- `npm run record:quote -- --multisig <a> --index <n> [--settlement <sig>] [--expect-units <n>]`: C4 evidence; reads a buy's attached quote and its CoinGecko prices from the store and recomputes the units. Read-only.
- `npm run check:delivery -- <sig> --expect <units>`: runs the browser's pre-sign delivery check on a landed settlement (club seed from the spike state). Read-only.
- `npm run check:dealer-settlement -- --multisig <a> --index <n> --member <a> --expect <units>`: asks the running server's dealer for its settlement and reads what it delivers with the dealer's keys. Nothing sent.

## Next.js 16.5 gotchas (verified from `node_modules/next/dist/docs`, 3 Dec 2026)
- `params` and `searchParams` are **Promises** in pages, layouts and route handlers: `const { id } = await params`.
- `middleware.ts` is deprecated. The file is now `proxy.ts` (function `proxy`, nodejs runtime only). We have none.
- Turbopack is the default for dev and build. Webpack config is ignored unless `--webpack` is passed.
- `NEXT_PUBLIC_*` is **inlined at build time**, so set the network before `next build`.
- `next lint` is gone (ESLint CLI with flat config, if we add it).
- `after()` comes from `next/server` (used by the vendored relay).
- No `next/font/google`: builds must work offline. Use system fonts.
- `serverExternalPackages` keeps `@heliuslabs/spr` and `@sqds/multisig` out of the server bundle.
- The hasher wasm alias in `next.config.ts` is required (see `docs/REALITY_SPIKES.md` gotcha 7).

## SDK gotchas (from the spikes)
- `await initializePoseidon()` before any Rings key derivation.
- Rings client: in the browser, use Gloam's `solanaRingsClient({ network, baseUrl: origin })`. In scripts, pass only `solanaRpcUrl` (Helius, with key) + `proofDataSource: "prover"` + `proverTee`. The CloudFront URLs in the README are stale.
- `Wallet.balance(mint)` throws `TRANSACTION_UNKNOWN_MINT` for unseen mints. Use `balanceOf` (returns 0).
- `decryptTransactions` alone never fills the wallet's asset registry: an output in a token the wallet has never held is skipped (`unknownAssetIds` in the report) and reads as 0. Only `syncWallet` backfills. When decrypting by hand, `backfillAssetRegistry` and decrypt again (`src/lib/club/delivery.ts`); still unknown = refuse.
- SDK transactions are version 1. Extract instructions with `instructionsOf` (kit decoder), not web3.js.
- Squads execute needs a 1.4M CU limit. Squads stores no memo on chain.
- Browsers have no `Buffer`. Import it from `buffer`, or use `btoa`/`atob`.
- Never confirm over a WebSocket (`sendAndConfirmTransaction`, `confirmTransaction`): our proxy has none. Send, then `pollSignature` (`src/lib/solana/confirm.ts`). Save a signature before sending and read the chain before any retry.
- The browser RPC goes through `/api/solana/rpc`. Only Gloam's allowed methods pass (no `getProgramAccounts` except the asset scan, no websockets). Poll `getSignatureStatuses`.

## Conventions
- Errors: return `Result<T>` with a `RefusalCode` from `src/core/errors.ts`. Add new codes there **and** in `src/components/refusalText.ts` (the compiler enforces this).
- Tests are named as behaviour and start with the acceptance ID when there is one (`A05: refuses one lamport short`).
- No `||` for defaults, and no empty `catch` (comment why when swallowing is correct).
- Exact version pins. Never `^`.
- Check every UI change at 390 px wide.

## Security
- Never commit `.env*`, keypair JSON or relayer keys (`.gitignore` covers the usual names). A leaked key disqualifies the entry.
- The devnet payer is a throwaway. Mainnet keys never touch this repo.

## Git
- The repo and remote (`origin`) are set up; commits use the owner's git identity only.
- `.gitignore` must cover `.env*` (except `.env.example` files), `*keypair*.json`, `relayer.json`, `payer.json`, `node_modules`, `.next`, `.data/` (the JSON store) and `spikes/evidence/state.json`.
- Before every commit: run `git status` and confirm no secret is staged (no env file, keypair, relayer or payer JSON).
- Commit after every task that passes `npm run gate`, with a plain, descriptive message. Push to `origin` after each commit.
- Never add a Co-Authored-By line, a "Generated with …" line, or any mention of an AI assistant in commit messages, PR text, branch names or code comments.
