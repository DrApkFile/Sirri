# LIVE_RUN: devnet club run (evidence G1)

You follow this in two browser profiles. Each step says what to click, what you should see, which signature to save, and what to do if it fails. At the end, `npm run record:run` checks every signature on chain, runs A09 on both contributions and on the settlement, reads the settlement's size and lookup table, and writes `evidence/g1-devnet-club-run.json`. Never write that file by hand.

**Status (7 Dec):** every step has a screen. None has run in a wallet yet; this run is the first.

Save signatures in a scratch note as `step=signature`, using the step names in **bold** (`contribute` twice, once per member). A signature is the long string at the end of a Solscan `/tx/` link.

**Restarting the server is safe (since 8 Dec).** Share records, quotes, attached prices and issued settlements are saved in Neon Postgres (`DATABASE_URL` in `.env.local`, then `npm run db:migrate` once; without it the server refuses to record anything), and come back after a restart (F7, F16, F18). Don't wipe the database during a run: that wipes the shares while the money stays in the vault. Records from the old `.data/` files can be copied in once with `npm run db:migrate -- --import .data` (existing rows are never overwritten).

## 0. Before you start

- [ ] `.env.local` has `HELIUS_API_KEY`, `DEALER_SECRET`, `DEALER_QUOTE_SECRET`, `COINGECKO_*`, `NEXT_PUBLIC_SOLANA_RINGS_NETWORK=devnet`, `NEXT_PUBLIC_SOLANA_RINGS_ENABLED=1`, the relay key, and **`QUOTE_TTL_SEC=300`** (60 is too short: the price must last while the browser builds the payment and you approve in the wallet).
- [ ] `npm run dealer:check` shows `registered yes`, ≥ 0.02 public SOL (it pays fees and, on the club's first buy, about 0.005 SOL rent for the club's lookup table), and private tSPYx > 0.
- [ ] One server process: `npm run build && npm start`. Open http://localhost:3000.
- [ ] The relay is funded: http://localhost:3000/api/solana/relay shows `"funded": true` (it pays for each member's Gloam account setup).

### The two wallets

- **A (creator):** your Solflare, network set to Devnet (Settings → Network → Devnet).
- **B (second member):** the spike member key in a second browser profile.
  1. Create a new browser profile (Chrome: profile icon → Add). Install Solflare there and choose **I already have a wallet → Private key**.
  2. The key is `~/Downloads/sirri-spikes/evidence/member-keypair.json` (address `Gnck4QmYYz9gKG442MP5KbcdGniwmUKiS7dYKsC3g9BE`, the member from T9b). Paste the file's contents (the `[12,34,…]` list). If Solflare wants a base58 key instead, print one with
     `node -e "const b=require('bs58');console.log((b.default??b).encode(Uint8Array.from(require(process.argv[1]))))" ~/Downloads/sirri-spikes/evidence/member-keypair.json`
     and paste that. It is a devnet throwaway: don't paste it anywhere else, don't save the output in a file.
  3. Set B's Solflare to Devnet. Check the address matches the one above.
- Each wallet needs ≥ 0.2 devnet SOL (faucet.solana.com, choose Devnet): 0.05 SOL to add, plus fees and the Gloam account top-up.

## 1. Create the club (with vault registration)

1. **A**: open http://localhost:3000, connect Solflare, **Create club**. Name it, pick a theme, paste B's address (`Gnck4Q…3g9BE`) under "Members' wallet addresses". Two members, majority, so 2-of-2.
2. Approve in the wallet (creates the club and sends the vault 0.005 SOL of setup rent, which is public).
   - You see "Setting up the club's private account: approve in your wallet…". Approve again (the setup vote + A's approval).
   - Then "Your club is ready", the invite link, and a "Finish setting up the club" card with "1 of 2 approvals".
   - Save **create** = the signature in the "Creation on Solscan" link. **setup-propose** = the second transaction (Solflare activity, or Solscan on A's address).
3. Copy the invite link. **B**: open it in B's profile. You see "This browser can now see inside the club." Open the club page and connect B's Solflare.
   - The "Finish setting up the club" card shows **Approve setup**. Click it, approve in the wallet. Save **setup-approve** (B's Solflare activity).
4. The card shows "2 of 2 approvals" and **Finish setup**. Click it (A or B), approve.
   - The card disappears on refresh. If it says "Setup ran. The registry can take a minute to show it", wait and press **Check again**.
   - Save **setup-execute**. On Solscan it shows the Squads program and the Rings user registry (`regy3W…`), no token transfers.

If it fails:
- "This wallet has no SOL on devnet": use the faucet, try again.
- "The setup vote isn't the one Sirri builds, so it wasn't run": stop. Something other than Sirri made the first vote.
- "We couldn't confirm it. Check Solscan before trying again": look the transaction up on Solscan first; press again only if it isn't there.

## 2. Add money with Gloam (both members)

The club page now shows **Club value** ("Nothing yet"), **Shares** ("No one has added money yet") and **Add money**.

1. **A**: under **Add money**, type `0.05`. Below it: "About $… at CoinGecko's SOL price". Click **Add money**. The button shows each step:
   - "Opening your private Gloam account: sign the message in your wallet…": Solflare asks to **sign a message** (not a transaction). Approve.
   - "Setting up your private account (the relay pays)…": first time only, no wallet prompt.
   - "Moving SOL into your private account: approve in your wallet…": only if A's Gloam account has less than 0.05 SOL. Approve the transaction. This top-up is public. Save it as **topup** (Solflare activity).
   - "Paying the club privately…", then the share is recorded.
2. You see "Paid privately. Your share is recorded." and a **Solscan** link. Save **contribute** = that signature.
   - On Solscan: a private transaction to the Rings program; no token named, no amount to the vault.
3. After the page refreshes, **Club value** shows SOL ≈ 0.05 and about $3, priced by CoinGecko, with the attribution line. The indexer can take up to a minute; reload if it still says "Nothing yet".
4. **B**: same steps in B's profile, also `0.05`. Save B's **contribute** (and **topup** if there was one).

If it fails:
- "You cancelled in your wallet. Nothing was sent.": try again.
- "It didn't go through: the top-up into your private account didn't land, so nothing was paid to the club": nothing reached the club. Try again.
- "We couldn't confirm the payment yet. Check Solscan before paying again.": open the link. If it landed, reload the club page: **Shares** offers **Record my share**. Don't pay again.
- "The money arrived, but your share isn't recorded yet…": click **Record my share** under Shares (only shown in the browser that paid). If it keeps failing with "We couldn't confirm that payment on Solana", wait a minute (the club's private history lags) and press it again.
- "Some holdings have no fresh price, so adding money is paused until they do.": wait a minute and reload.

## 3. Check shares

In **both** profiles, under **Shares**:
- Two rows: A's address and B's address (yours says "(you)"). Each about **50.00%**, worth about $3. They differ slightly if SOL's price moved between the two payments: B's share is counted at the club's value just before B paid.
- The line "Every payment behind these shares was checked against the club's private balance in this browser." (no "kept in server memory" note any more: the store is durable).
- Both profiles must show the same numbers. Note them.

If it shows "Shares: —" with "The club's share records don't add up", open **Details** and note the text; that is a bug, stop and report it.

## 4. Get a price, propose and approve the buy

1. **A**: under **Buy for the club**, pick "S&P 500 (test mirror of SPYx)", amount `2`, **Get a price** ("Asking the dealer…").
2. You see what the club gets (≈ 0.0027 tSPYx at SPYx ≈ $724) and pays (SOL), the dealer's fee, **CoinGecko price the dealer used** with its time, **CoinGecko price this browser read** with the gap, and "Start the vote within … s. Then the price holds for 30 minutes while members approve." Check the gap is small (under 1%).
3. Click **Propose this buy**. "Preparing the club's private payment (this can take a minute)…", then "Approve in your wallet (1 of N)…" one or two times, then "Attaching the price to the buy…".
   - You see "Buy #N is up for a vote, with your approval." Save each wallet transaction as **buy-propose** (one or two; Solflare activity).
4. **B**: reload the club page. **Votes waiting** shows "Buy #N" with the same price card, "1 of 2 approvals" and **Approve this buy**. Check the price matches what A saw. Click it, approve. Save **buy-approve**. You see "Approved." and the card shows "2 of 2 approvals" and **Complete the buy**.

Steps 3 and 4 must happen within 30 minutes of step 3.

If it fails:
- "The price expired. Get a new one.": you waited past the price's time. Get a new price.
- A wallet prompt failed partway ("It didn't go through…" with a Solscan link): if it was the second of two prompts, the vote exists but has no price attached. Start a new buy; don't approve the old one.
- "Buy #N was proposed, but its price couldn't be attached… Don't approve it; start a new buy.": do that.
- B sees "No dealer price is attached to this vote. Don't approve it unless you know what it is.": the server lost the attachment (database wiped, or a different database). Don't approve it; start a new buy.

## 5. Complete the buy (atomic)

1. **B** (either member works; whoever clicks pays the ~0.00001 SOL fee): click **Complete the buy**.
   - "The dealer is preparing the transaction (this can take a minute)…". On the club's first buy the dealer also creates the club's lookup table here, up to 30 s more.
   - "Checked: it pays exactly the agreed price and delivers exactly what was agreed. Approve in your wallet…": the browser checked the dealer's transaction and decrypted the delivery with the club key before asking. Approve in Solflare.
   - "Sending…".
2. You see "Bought. 0.00… tSPYx (test mirror) is now in the club. The club's payment and the dealer's delivery landed in one transaction." with a **Solscan** link, and "What outsiders see on Solscan: your club and the dealer took part in one private transaction. They don't see which token was bought or how much."
   - Save **settle** = that signature.
   - On Solscan: one transaction, version 0, two signers (B, the dealer), an address lookup table, no token transfers.
   - Optional: on Solscan open the lookup table the transaction used; its first transaction is the dealer creating it. Save it as **table-create**.

If it fails (each says nothing moved unless stated):
- "The buy would fail on Solana right now, so nothing was signed.": note the time, press again once. If it repeats, keep the server log (`npm start` output) and stop.
- "Your wallet changed the transaction, so we didn't send it.": Solflare edited it, which W1 says it doesn't do when the dealer has signed first. Note it under **Details**, and stop: that is a finding for `REALITY_SPIKES.md`.
- "The dealer's transaction doesn't match this buy, so we didn't ask your wallet to sign it.": note **Details** and stop; that is a bug or a hostile dealer.
- "A transaction for this buy is already out there. Wait a minute…": another member pressed first. Wait 1–2 minutes and reload.
- "This buy waited too long for approval, so its price no longer holds.": more than 30 minutes passed. Start a new buy (the old vote stays approved but nothing can run it; task 6b).
- "The buy didn't go through on Solana (…). Nothing moved on either side…": press **Complete the buy** again; a failed settlement can be signed again.
- "We couldn't confirm the buy yet. Check Solscan before trying again; it can only land once.": by now the transaction's time to land has passed. If Solscan has it, it landed: save **settle** and reload. If Solscan doesn't, nothing moved: press again.
- "The dealer couldn't reach Solana or fill this right now. Nothing was delivered." (under **Details**: the lookup table wasn't usable within 30 s, or an RPC error): wait a minute and press again; the dealer finds the table it already made.

## 6. Check holdings, shares and the privacy panel

Reload the club page in both profiles.
- **Club value**: SOL lower by what the club paid, a new line "tSPYx (test mirror)" with its amount and value, both priced by CoinGecko. The total is about the same as before minus the dealer's fee (and SOL/SPYx price moves).
- **Shares**: the same percentages as in step 3 (a buy doesn't change who owns what); the worth follows the club's value.
- **Votes waiting**: gone (or only other open buys).
- **What outsiders see** (privacy panel): members see the tokens, amounts and shares; everyone else sees that the club exists, who its members are, and that members sent it private payments. Open "the club vault on Solscan": no tSPYx account, no token balance.
- Optional while you're here: narrow the window to 390 px and note anything that breaks (STATUS open problem 9).

## 7. Record the evidence

```
npm run record:run -- create=… setup-propose=… setup-approve=… setup-execute=… \
  contribute=… contribute=… buy-propose=… buy-approve=… settle=… \
  [topup=… …] [table-create=…]
```

- Each step prints `landed` / `failed` / `not_found`. Each **contribute** and the **settle** print `A09 PASS/FAIL` (no token mint named, wSOL or tSPYx, and no token balance changed).
- For **settle** it also prints the version, size (of 1,232 B), compute units, fee payer and dealer, and checks the lookup table: it must belong to the dealer and list no mint (not tSPYx, not wSOL, not the System program that Rings uses for SOL).
- `PASS` only if every transaction landed and every check passed. `INCONCLUSIVE` means something couldn't be read: rerun later, don't edit the file. It refuses a run with fewer than two contributions or no settlement, and names what's missing.
- Then: `docs/CLAIMS.md` (C1, C3, C8 and C9 in the app), `docs/STATUS.md` "Proven live" with the Solscan links, the settlement's size against the ≈1,116 B estimate in `ATOMIC_SETTLEMENT.md`, and W1 in `REALITY_SPIKES.md` (Solflare signed a real settlement unchanged).

## 8. Cash out (task 8)

Use run 3's club (`4SMqm7SR…`, both members already hold shares) or any club that finished step 3. Before you start: `DATABASE_URL` in `.env.local`, `npm run db:migrate -- --import .data` once (copies run 3's share records into Neon; rows already there are never overwritten), then `npm run build` and `npm run start`. Without the import, run 3's club shows no shares, so there is nothing to cash out.

What happens: a member redeems part of their units at the club's value now and is paid that much **SOL**, privately, from the vault to their own Gloam account, after the club votes. The units are burned while the vote is open; they come back if it's cancelled.

1. **A**: on the club page, the **Shares** card now has **Cash out** under the table. Pick `25%`. "You get: 0.0… SOL ($…)" appears: A's share of the club's value × 25%, in SOL at CoinGecko's price, rounded down. Check it's about a quarter of A's "Worth".
2. Click **Propose this cash-out**. The steps: "Sign the message in your wallet to find your Gloam account (where the money goes)…" (a message signature, nothing sent), "Reading the club's private balance…", "Checking the club's share records…", "Preparing the club's private payment to you (this can take a minute)…", "Approve in your wallet (1 of N)…" one or two times, "Recording the cash-out in the club's share records…". Save **cashout-propose** (the wallet's signature; Solscan shows a Squads vault transaction + proposal + approval).
3. You see "Cash-out #N is up for a vote with your approval: 0.0… SOL to your Gloam account…". After the page refreshes:
   - **Club value** is lower by the payout, with a notice "0.0… SOL ($…) is owed to cash-out #N and left out of this value. It stays in the vault until the club pays it out." The holdings table still shows the vault's real balance.
   - **Shares**: A's share is lower (its cash-out units are burned), B's higher; the shares card says "Cash-out #N by you is waiting…". **Add money** and **Buy for the club** say they wait for the cash-out.
   - **Votes waiting** shows "Cash-out #N": who, how much SOL, and "Checked in this browser with the club key: the vault pays exactly this amount, only to that account. Pay out before …". A sees "You approved. Waiting for the others."
4. **B**: reload. B sees the same card, the same check line and **Approve this cash-out**. Click it ("Checking the payment with the club key…", then the wallet). Save **cashout-approve**. "Approved." and **Pay out** appears.
   - If the card says "Don't approve: This cash-out doesn't pay what its record says…" (`REDEMPTION_MISMATCH`), stop and note the Details: the check found a different amount, token or recipient. Cancel it instead.
5. **B** (or A): click **Pay out**. The check runs again, then the wallet (1.4M compute units, like setup's run). Save **cashout-pay**. "Paid out: the money is in the member's Gloam account."
6. After the refresh:
   - **Club value**: SOL lower by exactly the payout, no notice any more. The value is the same as in step 3 (give or take price moves).
   - **Shares**: the same percentages as in step 3; the shares card no longer mentions a waiting cash-out. If it shows "We couldn't confirm a cash-out on Solana yet" (`REDEMPTION_UNCONFIRMED`), the indexer hasn't caught up: reload in a minute.
   - Optional: open gloam.trade with A's wallet (devnet): the private SOL balance is higher by the payout.
7. **Privacy check**: `npm run verify:privacy -- <cashout-pay>`. Expect `PASS`: no token named, no token balance changed. On Solscan the pay-out shows the vault running a private Rings transfer; the amount and the recipient aren't there. Public SOL: the vault pays Rings' 5,000-lamport fee per spent note, and B pays the network fee.
8. **Cancel path** (optional, 2 more votes): A proposes another 25% cash-out; on its card **B** clicks **Cancel this cash-out** (A already approved it) ("Any member can call it off before it is paid, and the units come back"). In a 2-of-2, an open vote ends with one reject vote. After the refresh A's units are back, and the club value has no "owed" notice. Save **cashout-cancel**.

Write down: the three (or four) signatures, the payout in lamports and dollars, A's share before and after, and anything that looked wrong. Then `docs/STATUS.md` "Proven live" and `docs/CLAIMS.md` (cash-out) can move.

## Fallback: dealer-first

Only if atomic settlement is blocked by something outside the app (D7 keeps it as the documented fallback). There is no screen for it: `POST /api/dealer/deliver` with the quote and the approved buy, then a member runs the approved vote. Record with `deliver=… pay-execute=…` in place of `settle=…`; both go through A09.
