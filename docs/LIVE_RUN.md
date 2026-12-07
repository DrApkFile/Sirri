# LIVE_RUN: devnet club run (evidence G1)

A person follows this in the browser. Each step says what you should see and which signature to save. At the end, `npm run record:run` checks every signature on chain, runs A09 on the two private buy legs, and writes `evidence/g1-devnet-club-run.json`. Never write that file by hand.

**Status of the app for this run (7 Dec):** step 1 works in the UI. Steps 2–4 need screens that aren't built yet (marked **NO UI YET**); the task queue in `STATUS.md` says which task adds each. Do step 1 now; it proves setup (C1 in the app) on its own.

Save signatures in a scratch note as `step=signature`, using the step names in bold below.

## 0. Before you start

- [ ] `.env.local` has `HELIUS_API_KEY`, `DEALER_SECRET`, `DEALER_QUOTE_SECRET`, `COINGECKO_*`, `NEXT_PUBLIC_SOLANA_RINGS_NETWORK=devnet`, `NEXT_PUBLIC_SOLANA_RINGS_ENABLED=1`.
- [ ] `npm run dealer:check` shows `registered yes`, some public SOL for fees (≥ 0.01 SOL), and private tSPYx > 0.
- [ ] Run **one** server process: `npm run build && npm start` (the single-use sets are in memory, F7). Open http://localhost:3000.
- [ ] Two browser wallets (e.g. Phantom, set to devnet), A (creator) and B (member), each with ≥ 0.1 devnet SOL (faucet.solana.com, choose Devnet).
- [ ] The relay is funded: `GET http://localhost:3000/api/solana/relay` shows `funded: true`.

## 1. Create a club (with vault registration) — works now

1. Wallet A: **Create club**. Name it, paste B's address in members. Threshold is a majority, so 2-of-2.
2. Approve in the wallet (one transaction: create the multisig and send the vault 0.005 SOL for setup rent).
   - You see: "Setting up the club's private account: approve in your wallet…". Approve again (proposal #1 + A's approval).
   - Then: "Your club is ready", the invite link, and "One more step: 1 more member must approve the club's setup".
   - Save: **create** = the "Creation on Solscan" link's signature. **setup-propose** = the second transaction (wallet history or Solscan on A's address).
3. Copy the invite link. In wallet B's browser profile, open it (join the club), then open the club page.
   - You see a "Finish setting up the club" card: "1 of 2 approvals" and **Approve setup**. Click it, approve in wallet B.
   - Save: **setup-approve**.
4. The card now shows "2 of 2 approvals" and **Finish setup**. Click it (either wallet), approve.
   - You see the card disappear after a refresh (the vault is registered). If it says "Setup ran. The registry can take a minute", wait and press **Check again**.
   - Save: **setup-execute**.
   - Check: Solscan for setup-execute shows the Squads program and the Rings user registry program (`regy3W…`), no token transfers.

If the card says "Proposal #1 doesn't register this club's private address. Don't approve it.", stop: something other than Sirri created proposal #1.

## 2. Put private SOL into the vault — NO UI YET (task "Add money with Gloam")

What it will be: a member clicks **Add money**, Gloam opens a private account through Sirri's `/api/solana/*`, the member adds devnet SOL, then pays the vault privately (as spike T4).
- You should see: the club value on the dashboard rise by the amount (after the indexer catches up, up to a minute), priced by CoinGecko.
- Save: **contribute** = the private payment's signature (not the public top-up of the Gloam account).
- Check: Solscan shows no token mint and no amount to the vault.

Put in at least $3 of SOL so a $2 buy plus the spread fits.

## 3. Get a quote, propose and approve the payment — NO UI YET (task "Private buy panel", PRD build step 8)

The API exists; the screen doesn't. What it will be:
1. A member picks tSPYx (test mirror) and $2. The app calls `POST /api/dealer/quote` `{ club, assetMint, usd: "2" }`.
   - You should see: units of tSPYx, the SOL price, spread, "Source: CoinGecko" and the price time.
2. **Propose buy**: the browser builds the vault's private transfer of exactly `payUnits` lamports to the dealer (with the club key) and makes it a Squads proposal, with the proposer's approval.
   - Save: **pay-propose**.
3. The other member approves. Save: **pay-approve** (one per approval after the proposer's).
   - The proposal must reach **Approved**. Do **not** execute yet.

## 4. Dealer delivers, then the club pays — NO UI YET (same task)

1. The app calls `POST /api/dealer/deliver` `{ quoteId, sig, multisig, transactionIndex }`.
   - You should see HTTP 200 `{ outcome: "landed", signature, solscan }`. Save: **deliver** = that signature.
   - HTTP 202 `outcome: "unknown"`: open the Solscan link and wait. Do **not** call deliver again; it will refuse with `QUOTE_USED`.
   - HTTP 409: a refusal code (e.g. `PROPOSAL_NOT_APPROVED`, `PAYMENT_MISMATCH`, `PAYMENT_EXPIRING`, `VAULT_NOT_REGISTERED`). Nothing was delivered.
2. A member executes the payment proposal. Save: **pay-execute**.
3. Dashboard: the club holds tSPYx (test mirror) and less SOL, both priced by CoinGecko.

## 5. Record the evidence

```
npm run record:run -- create=… setup-propose=… setup-approve=… setup-execute=… \
  contribute=… pay-propose=… pay-approve=… deliver=… pay-execute=…
```

- It prints each step as `landed` / `failed` / `not_found`, and `A09 PASS/FAIL` for **deliver** and **pay-execute** (no token mint named, no token balance changed).
- `PASS` only if every transaction landed and both A09 checks passed. `INCONCLUSIVE` means something couldn't be read: rerun later, don't edit the file.
- Then update `docs/CLAIMS.md` (C1, C3, C8 in the app) and `docs/STATUS.md` "Proven live" with the Solscan links.

Until steps 2–4 have screens, `record:run` refuses a partial run (it names the missing steps). Step 1's signatures can still be checked on Solscan and listed in STATUS.md.
