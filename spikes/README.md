# Sirri: reality tests

Five tests that decide whether **Sirri** (friends' investment club with private holdings, Long Tail hackathon, Consumer track) is buildable as designed. Each prints **PASS / FAIL / BLOCKED** and writes `evidence/<test>.json` with explorer links.

## Setup (about 10 minutes)

1. Node 20+.
2. A free Helius API key: https://dashboard.helius.dev
3. A Solana keypair with **~1 devnet SOL**:
   ```bash
   solana-keygen new -o payer.json        # skip if you have one
   solana airdrop 1 $(solana-keygen pubkey payer.json) --url devnet
   ```
   (or the Helius devnet faucet). Mainnet is only read (T2, T5), so no real funds are needed.
4. Install and configure:
   ```bash
   npm install
   cp .env.example .env    # fill in HELIUS_API_KEY and PAYER_KEYPAIR
   npm run typecheck
   ```

## Run

Run in this order: T2 and T5 are read-only; T1 creates a devnet club; T4 reuses it.

```bash
npm run t2   # which tokens can be held privately (mainnet + devnet, read-only)
npm run t3   # private-swap capability of the TS SDK (offline)
npm run t5   # Jupiter buy inside a Squads vault: size check (mainnet, read-only)
npm run t1   # Squads vault owns a private balance; pays a member after 2-of-2 approval (devnet)
APPROVAL_DELAY_SECONDS=120 npm run t1   # same, with a 2-minute gap before the 2nd approval (proof staleness)
npm run t4   # member pays the club privately from Gloam (devnet, after T1; needs the local relay below)
```

Send back the whole `evidence/` folder except `member-keypair.json` (it's a throwaway devnet key, but keep keys out of chats anyway).

## What each test decides

| Test | Question | If it fails |
|---|---|---|
| **T1** | Can a Squads vault own a Privacy Rings balance and spend it only with member approval? Does the proof survive a slow approval? | Fall back: club holdings public; contributions and buyouts private via Gloam. |
| **T2** | Do tokenized stocks (xStocks) have a Rings SPL interface, or can we add one? | Private treasury limited to SOL/USDC/USDT/ZEC; stocks stay public. |
| **T3** | Can we build a private trade with a maker from the TypeScript SDK? | Private buys become a stretch goal; v1 buys are public and labelled. |
| **T4** | Can a member pay the club privately from Gloam? | Members deposit through Rings directly instead of Gloam. |
| **T5** | Does a Jupiter buy fit through a Squads vault transaction? | Use simpler routes (`maxAccounts`) or a direct pool. |

## Already known (run here offline, 2 Dec 2026)

- **T3: FAIL.** `@heliuslabs/spr@0.9.0-alpha` exports no swap/RFQ builder. Helius's co-signed private trade exists only as a Rust test (`zolana/sdk-tests/rfq`).
- All five typecheck against the real SDK types (`@heliuslabs/spr` 0.9.0-alpha, `@gloamtrade/sdk` 0.11.1, `@sqds/multisig` 2.1.4).

## Known risks in the test code itself

- The PDA-owner API (`@heliuslabs/spr/program`) is marked **@experimental** by Helius.
- The Squads transaction-buffer PDA seeds in `src/squads.ts` follow the v4 program source as I recall it and are not checked against the IDL. They are only used if the wrapped message exceeds one transaction.
- Rings devnet endpoints are taken from the SDK README; override them with `RINGS_INDEXER_DEVNET` / `RINGS_PROVER_DEVNET` if Helius has moved them.

## T4 on devnet: the local Gloam relay

Gloam's hosted service is mainnet-only, so T4 uses Gloam's own open-source relay running on your machine (see `relay/README.md`):
```bash
npm run relay:key        # once; fund the printed address with ~0.5 devnet SOL
npm run relay            # terminal 1, leave running
npm run t4               # terminal 2 (.env must have GLOAM_BASE_URL=http://localhost:8787)
```

## T6: private basket buy through a dealer (devnet)

After T1 (it reuses T1's club). The dealer makes a test stock token, brings it into Rings, delivers it privately to the club vault, and the club pays privately after a 2-of-2 Squads vote. The price comes from CoinGecko if `COINGECKO_API_KEY` is set.
```bash
npm install     # adds @solana/spl-token
npm run t6
```
