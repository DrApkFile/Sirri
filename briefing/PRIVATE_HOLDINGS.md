# PRIVATE_HOLDINGS — can a shared club wallet hold assets privately on Solana?

Researched: 2026-12-02
Primary sources read: github.com/helius-labs/zolana (docs/spec.md, docs/diagrams/squads_policy_program.dot, sdk-tests/{timelock-escrow, zk-program-swap, dynamic-swap, rfq}), npm @heliuslabs/spr@0.9.0-alpha (README, dist/program/*.d.ts), helius.dev/docs/privacy, MagicBlock swap API reference, Umbra SDK llms.txt, @gloamtrade/sdk@0.11.1 source.

## Verdict

- **No live product today** gives a *shared multisig* private holdings **plus** private swaps into arbitrary tokens on Solana.
- **The building blocks exist** in Helius Solana Privacy Rings (mainnet since 10 Nov 2026):
  1. Any asset: SOL, SPL and Token-2022, as long as the mint has an SPL interface in the pool.
  2. **Program-owned private balances**: the protocol has a PDA owner scheme (`0x02`, signs via CPI). The SDK exposes `ProgramOwner` / `ShieldedPda` under `@heliuslabs/spr/program`, marked **@experimental**.
  3. Helius's own spec sizes **Squads smart-account vault-signed** transactions into the privacy program (`execute_transaction_sync`), and has a "Squads policy ring" design diagram. Squads' co-founder said privacy is "coming to multisig very soon".
  4. Private swaps exist as **co-signed RFQ settlements** (one `transact`, maker + taker, no custom program; SOL↔USDC in the test), plus test-only swap programs. There is **no private route into Jupiter liquidity**.
- **Therefore:** we can build the club's **cash, contributions and member shares** as truly private (amounts and assets hidden). **Basket purchases** stay visible unless a maker quotes privately.

## Options compared

| Option | Private holdings? | Shared/multisig control? | Private swaps? | Status | Fit |
|---|---|---|---|---|---|
| **Helius Privacy Rings (direct, `@heliuslabs/spr`)** | Yes: asset + amount hidden; sender/recipient visible (default Ring) | Yes in protocol (PDA owner, Squads CPI); SDK experimental | RFQ co-signed with a counterparty only | Mainnet (default Ring); Custom Rings Q4 2026, under audit | **Best** |
| Gloam (app/SDK on Rings) | Yes, 4 assets on Solana | No: account = one wallet | No on Solana | Mainnet | Member-side only |
| Token-2022 Confidential Transfers | Amounts hidden, only for mints with the CT extension | Owner can be a PDA, but ElGamal keys are needed to build proofs | No | **Sources conflict**: re-enabled June 2026 per several outlets; a 20 Nov 2026 repo says the proof program is off on public clusters | Basket mints (xStocks etc.) likely lack the extension. Skip |
| Arcium / Umbra | Encrypted balances (ETA per wallet+mint) | Not documented for PDA/multisig | In Umbra wallet; SDK docs list deposit/withdraw/send only | Mainnet alpha | Unclear, more risk |
| MagicBlock Private Payments (TEE) | Inside TEE rollup | Permission groups exist at PER level; API is per-wallet | "Private swap" = **public Jupiter swap**, then private delayed delivery | Mainnet | Doesn't hide the trade |

## Architecture that is honestly buildable in 13 days

- **Pot & votes:** Squads smart account (vault PDA).
- **Private treasury:** the vault PDA owns a Rings private balance (`ShieldedPda.withViewingKey(vaultPda, nullifierKey, viewingKey)`). Members share the **viewing key** so they can see NAV. Spending needs the **Squads threshold** (the vault signs via CPI).
- **Contributions:** member private balance (Gloam / Solflare Private Mode / Rings) → club shielded address. Amount and asset hidden; member→club link visible. Gloam interop with a PDA recipient is unverified.
- **Basket buys (v1):** withdraw from the private treasury → Jupiter → deposit back. The **buy leg is public** (asset, amount). Label it in the UI.
- **Basket buys (stretch):** private RFQ: the club co-signs a `transact` with a maker who holds the token in Rings. Demo with our own maker bot on devnet. Honest claim: "private when a maker quotes."
- **CoinGecko:** members decrypt holdings on their own device, then price them with CoinGecko → private NAV, share %, P&L, theme discovery, junk filter.

## What stays visible (say it in the app)
Transaction hashes; the club vault and member addresses; who paid the club; deposit legs into the pool (asset + amount); public withdrawals and Jupiter swaps; that a Rings transaction happened.

## Trust notes
- Default proving goes to the RPC provider's prover (it sees inputs). Local proving is possible.
- Delegated decryption lets the provider see balances, so decrypt locally.
- `@heliuslabs/spr` is **0.9.0-alpha**, and the program API is **experimental**.

## Spike results (run by the user, 2 Dec 2026 ~06:21 UTC)

- **T2 PASS.** Mainnet and devnet protocol config: `splInterfaceCreationIsPermissionless = true`. Listed on mainnet: USDC (asset 3), USDT (19), ZEC (62). Listed on devnet: USDC (59). **Not listed: NVDAx, SPYx, TSLAx, QQQx.** Anyone can create the SPL interface, so Sirri can list the club's stocks itself (one `create_spl_interface` per mint, rent only). xStocks don't exist on devnet, so the devnet demo needs our own test mint.
- **T5 PASS.** Jupiter USDC→SPYx (10 USDC → 0.01347595 SPYx via Byreal): inner message 520 B, Squads create tx 808 B (fits one tx), execute ≈739 B (estimate), 1 LUT. Same route at maxAccounts 64/30/20.
- **T3 FAIL** (offline): no RFQ/swap builder in the TS SDK.
- **T1 BLOCKED by test-kit bugs**, both fixed and checked offline:
  1. An empty `MEMBER_KEYPAIR=` was treated as a path.
  2. `KEYPAIR_POSEIDON`: the SDK's Poseidon WASM must be loaded with `await initializePoseidon()` before any key derivation. **Gotcha for the build:** call it once at app start. The SDK's builders do it internally, but `ProgramOwner`/`ShieldedPda` don't.
  - Offline checks passed: the vault's `ShieldedPda` and `ProgramOwner` owner hashes match; the SDK's v1 registration transaction (first byte 0x81) extracts to 1 instruction for `regy3WAeRXMYuMYxr5iK3Bf9Arr3PcxGxyzAddbiqDQ` with the vault as signer.
- **T1 run 3 (07:42 local, two runs, identical): PROVEN on devnet.**
  - Squads 2-of-2 club created.
  - **Vault registered its Rings private address, signed through Squads** (direct create path, execute tx 451 bytes).
  - **Deposit of 0.02 SOL into the vault's private address landed.**
  - Stopped at `syncWallet` reading the vault balance: `WALLET_SYNC`, cause not captured. Fix 3 adds the full cause chain, ~6 min indexer polling (SDK default ≈50 s) and a control sync of an ordinary Ed25519 wallet.
- **T4:** Gloam's `isSolanaAccountRegistered` said false although the Squads registration landed. It's a plain account read via Gloam's devnet connection; fix 3 also checks via Helius RPC.
- **Run 4 (10:39 local).** Same proven steps again (club, Squads-signed registration, deposit). **The control sync of an ordinary Ed25519 wallet also failed**: `WALLET_SYNC ← CLIENT_INDEXER {method: getShieldedTransactionsByTags, retryable: false}`. So it's the devnet indexer endpoint/auth, **not the PDA design**. Inner cause not yet printed; fix 5 adds plain-object printing and `npm run diag` (raw HTTP to the indexer, devnet + mainnet, with/without key).
- **Gloam is mainnet-only through its hosted service.** `solanaRelayStatus({network:"devnet"})` reported `network: "mainnet"`; the SDK says `network` "must match what `baseUrl` serves", and gloam.trade serves mainnet. That explains `viaGloamConnection:false` and the earlier "no record of a prior credit" (mainnet payer had 0 SOL). T4 now stops with BLOCKED unless `GLOAM_BASE_URL` serves devnet.
- **Diag (3 Dec 02:55):** all 8 calls to the README's CloudFront indexer URLs returned **HTTP 403 from CloudFront** (devnet + mainnet, with/without key). **Root cause: stale endpoints.** Current (beta) endpoints per helius.dev/docs/privacy/endpoints: indexer = `https://{devnet|mainnet}.helius-rpc.com/v1/spr/{method}?api-key=KEY`; prover = same `/v1/spr` base; one key for all. SDK gotcha: pass **only** `solanaRpcUrl` (+ `proofDataSource: "prover"`, `proverTee`) and it derives `/v1/spr` itself (as in helius-labs/zolana-examples). Fix 6 applies this.
- **T1 PASS (3 Dec 03:00 local, devnet), after fix 6.** End to end, a 2-of-2 Squads vault:
  1. registered its Rings private address (Squads execute 451 B);
  2. received 0.02 SOL privately (deposit);
  3. members decrypted the vault balance with the shared viewing key (20,000,000 lamports; control wallet synced in 2 s);
  4. paid a member 0.005 SOL **privately**: SDK-built transfer (1 instruction, 614 B data, vault as signer) wrapped in a Squads vault transaction (message 791 B, direct create path, execute 484 B), executed after 2 approvals;
  5. balances after: vault 15,000,000, member 5,000,000.
  - Proof to execute: 16 s. Execute tx: devnet `3j7eRM2gE3DzC7Lf83khhcukPZWPqnR6Rk6dZLPHXaG48aNiaYbT2gqPG77Wf3JJ5ZeGWogxaysfsyfpqrGs5PaW`.
  - Diag confirms the current indexer requires the key (401 without), and its param names (`txSignature`; tags or ring program required).
  - **Still open:** proof staleness with slow approvals (run with `APPROVAL_DELAY_SECONDS`); Gloam interop only testable on mainnet.
- **Staleness PASS:** T1 with `APPROVAL_DELAY_SECONDS=120` (137 s proof→execute) and `=900` (**917 s**) both paid out correctly. Proofs survive at least 15 min of approval delay. For longer gaps, re-prove at final approval.
- **Gloam on devnet (option A, 3 Dec):** ported Gloam's MIT Solana endpoints (`app/src/app/api/solana/{rpc,spr,relay}` + `lib/solanaRings/{config,proxyPolicy,relayPolicy,landing,server}`) into `sirri-spikes/relay/`. Changes:
  - files unchanged except import paths;
  - shims: in-memory rate counts, OFAC-only screening, partner keys refused;
  - a plain Node server replaces Next.js.
  - Booted here: `GET /api/solana/relay` → `{"on":true,"network":"devnet",...}`; rpc/spr forward upstream. The Gloam SDK accepts `http://localhost` (loopback allowed).
  - Not yet run against live devnet.
- **T4 PASS (3 Dec 06:08 local, devnet, via the local Gloam relay):**
  - relay status `{on:true, funded:true, network:"devnet"}`;
  - the vault registry record is visible via both Helius and the Gloam connection;
  - payer registered a Gloam account (relay paid) and added 0.01 SOL (landed);
  - `paySolanaPrivately` to the **Squads vault address** landed: devnet tx `Z9vzZSpAmzTFMPWaTUv4Rnuj8EHyXBJ2U174Kxfv5moT3Ff43vk87fhCwSxyjRkTRuiNHSmZ8NPTfv9LCttUvgt`;
  - vault private balance read by members = 18,000,000 lamports (15,000,000 + 3,000,000).
- **T6 PASS (3 Dec 07:01 local, devnet): private basket buy via a dealer.**
  - Setup: the dealer made test token tSPYx (`DHtPJRHBmhujzbtaE623hamHHHQAGTvR4zj6761gPX1a`) and deposited 100 into Rings with `createSplInterface: true`. **Permissionless interface creation works.**
  - Quote: **UNPRICED** placeholder ($700 SPYx, $150 SOL; rerun with the CoinGecko key). $2 → 2,857 units for 13,400,000 lamports.
  - Dealer delivered privately (devnet `MYUUMh8x…`). The club paid privately after 2-of-2 Squads approval (`4KzqFm1q…`, execute 484 B).
  - Club after: 2,857 tSPYx, SOL 18.0M → 4.6M lamports. Dealer +13.4M lamports.
  - **On-chain check: neither leg names the mint or the dealer's token account, and there are zero token-balance changes** (delivery 5 accounts, payment 11).
  - Gotcha: `Wallet.balance(mint)` throws `TRANSACTION_UNKNOWN_MINT` until the wallet has seen that mint, so treat it as 0.
  - Open: dealer inventory refill (public Jupiter buys) and timing correlation; atomic co-signed RFQ remains a stretch goal.
- **T4 FAIL→BLOCKED:** the vault was never registered because T1 stopped first; it now reports BLOCKED until T1 registers.

## Reality spikes (must pass before building)
1. `@heliuslabs/spr/program`: register/derive a `ShieldedPda` for a **Squads vault PDA** on devnet; deposit into it; spend from it through a Squads `execute_transaction_sync` (or vault transaction) CPI. **Proof staleness** across multi-signer approval delays: does a proof survive the proposal→approve→execute gap?
2. Which mints have SPL interfaces on mainnet/devnet (USDC, SOL, any xStock?), and is `spl_interface_creation_is_permissionless` on?
3. Private RFQ `transact` co-signed by the vault PDA and a maker key (devnet).
4. Can Gloam `paySolanaPrivately` pay a non-Gloam (PDA) shielded address?
5. Squads + Jupiter swap from the vault in one execute (size limit 4,096-byte v1 transactions).
