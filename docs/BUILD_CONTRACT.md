# BUILD_CONTRACT

## Frozen decisions
Changing one needs a `DECISIONS.md` entry first.
- Network: **devnet** for the app; one mainnet proof run at the end.
- Privacy layer: Helius Privacy Rings via `@heliuslabs/spr` **0.9.0-alpha** (exact pin).
- Club = Squads v4 multisig (`@sqds/multisig` **2.1.4**); the vault PDA owns the private balance (ProgramOwner/ShieldedPda).
- Members' private accounts: Gloam SDK **0.11.1**, pointed at Sirri's own `/api/solana/*` (vendored Gloam routes, MIT).
- Private buys: **atomic settlement (D7)**, CoinGecko-priced: v0 with the club's lookup table (never a mint), the member as fee payer, the dealer signs first on the server, the member's wallet signs last through the adapter and sends. Dealer-delivers-first (D4) stays as the documented fallback. No RFQ swap inside one Rings proof.
- The club key lives only in invite-link fragments and members' browsers. No club database the server can read; the shares ledger reaches the server only as ciphertext (D8).
- All money in integer base units (BigInt). USD in integer micro-USD.

## Never fabricate
- No placeholder data shown as real. Show `—` until a real value exists.
- An unpriced holding is **incomplete**, never `$0`.
- No fallback that returns fake success. If CoinGecko, Helius or the relay fails, the UI says so and nothing is changed.
- Devnet stock tokens are labelled **test mirror** wherever they appear.
- No test counts, metrics or transaction claims in docs before they exist in `evidence/`.

## No silent fallback
- Config validated at startup (`src/config/env.ts`, zod). No `process.env.X || ''` outside it.
- No empty `catch`. Every caught error is mapped to a closed error code (`src/core/errors.ts`) or rethrown.
- Unknown transaction outcomes are `unknown`, never `landed`.

## Traceable numbers
Every price shown carries `{source endpoint, pricedAt}`. Every evidence record carries network, signatures, commit and date, and is classed real (devnet), real (mainnet) or simulated.

## Failures stay on record
Spike failures in `briefing/PRIVATE_HOLDINGS.md` stay. Claims that stop replicating are demoted in `CLAIMS.md`, not deleted.

## Protected critical path
- `src/core/**` (units, NAV, quote, states)
- `src/lib/rings/vault.ts`, `src/lib/squads/run-as-vault.ts`
- `src/lib/dealer/guard.ts` (delivery guard), `src/lib/dealer/server.ts` + `src/lib/rings/transactDecode.ts` (payment read)
- `src/lib/dealer/settle.ts` (what the dealer signs), `src/lib/dealer/settleCheck.ts` (what the member's browser accepts)
- `src/core/shares.ts` (ledger checks and shares)
- `src/app/api/cg/[...path]/route.ts` (allowlist)
- `src/lib/solanaRings/relayPolicy.ts` (vendored; don't edit)

No change to these merges unless `npm run gate` passes.

## Code bar
`docs/CODE_BAR.md`. Planning quality does not excuse code quality.

## Gate
`npm run gate`: typecheck, lint, unit + adversarial tests, `next build`, claims check.

## Proof priority
1. A09: private legs name no token / change no token balance (devnet, Solscan).
2. T1-style: vault-owned private balance paid out only after the vote (devnet).
3. CoinGecko-priced quote with source and time, attributed.
4. Mainnet proof run (small, real).
