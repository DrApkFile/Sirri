# GLOAM — private payments SDK on Solana

Researched: 2026-12-02
Primary sources fetched: github.com/gloamtrade/gloam (packages/sdk/README.md, PRs #425 #456 #465), npm @gloamtrade/sdk (search snippets), ZCG grant #598, github.com/Olalolo22/gloam-payroll-cli.

## What it actually is

Open-source (MIT) private-payments app (gloam.trade), SDK (`@gloamtrade/sdk`) and MCP server (`@gloamtrade/mcp`) for people, teams and AI agents. On Solana (since SDK 0.9.0, ~Nov 2026) it runs on **Helius Solana Privacy Rings** (the permissionless Default Ring), at `@gloamtrade/sdk/solana`. It also runs on EVM chains (Base, Ethereum, BNB, Tempo, Robinhood Chain, Elysium); Starknet is not open yet.

## What it hides on Solana (and what it doesn't)

- **Hidden:** the asset and the amount of a private payment between two Gloam private accounts.
- **Public:** both private accounts (so **who paid whom is visible**); depositing shows the main wallet, asset and amount; cashing out shows the destination, asset and amount.
- **Trust:** proofs are made by **Helius's prover in an attested enclave that sees the payment details** while proving.
- **Not on Solana yet:** proof of funds/payment, private swaps, claim links (claim links were behind a flag pending a devnet run, PR #456; a receiver-side payment proof was added in PR #465, but there is no payer proof).

## Minimal working shape

```bash
npm i @gloamtrade/sdk @heliuslabs/spr@0.9.0-alpha @solana/kit
```
```ts
import { openSolanaAccount, solanaKeypairWallet, registerSolanaAccount, solanaBalances,
  addToSolanaPrivate, paySolanaPrivately, cashOutSolana, waitForSolanaTx } from "@gloamtrade/sdk/solana";
const wallet  = await solanaKeypairWallet(process.env.AGENT_SOLANA_KEY!);   // or any wallet with signMessage + signTransaction
const account = await openSolanaAccount({ wallet, index: 0 });               // one signature; same account as the Gloam app
await registerSolanaAccount(account);                                        // relay pays ~0.0016 SOL rent
await addToSolanaPrivate(account, { asset: "USDC", amount: 5_000_000n });   // main wallet pays this fee (public)
const paid = await paySolanaPrivately(account, { to: "<gloam private address>", asset: "USDC", amount: 1_000_000n });
await cashOutSolana(account, { to: wallet.address, asset: "USDC", amount: 1_000_000n });
```

- Assets: SOL, USDC, USDT, ZEC (bridged by NEAR Omni Bridge). Base units.
- The relay pays fees for register/pay/cash-out, so the private account never needs SOL.
- Send result is `landed | pending | failed | dropped`, with typed errors; `maybeSent` tells you whether it is safe to retry. This matches the fail-closed style the judges reward.
- MCP 0.11.0 exposes `gloam_solana_*` tools with **agent spending limits** (same as EVM agent tools).
- Devnet: `solana-devnet` is supported (payroll CLI uses `--network solana-devnet`).

## Gotchas / risks

1. **Every call goes through Gloam's servers** (`https://www.gloam.trade/api/solana/*`: RPC, indexer, prover, relay behind Gloam's Helius key). If they go down mid-judging, your demo dies. Calls from a browser on another site are **refused**: you must proxy through your own server and pass `baseUrl`.
2. `@heliuslabs/spr` is **0.9.0-alpha**, and the SDK moves fast (0.9 → 0.10 within days). Pin exact versions.
3. Privacy is partial: overclaiming ("fully private", "anonymous") would fail the honesty bar. Use the SDK's own `SOLANA_PRIVACY_NOTE` text in the UI.
4. Shared pool: balances can't be attributed (DefiLlama won't count them), and anonymity-set size depends on other users of the Default Ring.
5. **Hackathon fit risk:** CoinGecko data must stay *core*. Privacy is a strong Solana integration (real transactions), but if the product's value is mostly "private transfer", judges will see CoinGecko as decorative. Privacy has to protect something CoinGecko data is used to compute or decide.
6. Partner `apiKey` (gloam_live_) is optional; it's only for attribution.

## Unverified: confirm with a reality spike

- Devnet assets available on Default Ring (USDC devnet mint?) and relay availability on devnet.
- Latency of `paySolanaPrivately` end to end (prover time).
- Whether recipients must be pre-registered Gloam accounts (yes for pay; plan onboarding for that).
- Rate limits on Gloam's relay for a demo with many sends.
