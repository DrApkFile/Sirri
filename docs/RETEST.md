# Re-test before recording (after the redesign and tasks 14–16)

On the deployed site (https://sirri-ivory.vercel.app), devnet, two Solflare profiles **A** and **B**
(B on a phone or a 390 px window). Each flow's full steps and error texts are in `docs/LIVE_RUN.md`;
this list covers only what the redesign touched and what to look for. Tick each line, and note the
signature of anything that sends a transaction. Stop at the first ✗ and send me its Details text.

## 0. Frame (both profiles)
- [ ] `/` shows the landing page: hero, "Runs on Solana's test network" notice, Meet Sirri cards, Built with, Ways to club tabs (Friends / Family / Office switch the text). The media show the placeholders unless you added your files to `public/landing/`. No broken images, nothing loads from another site (browser devtools → Network: only this domain).
- [ ] "Open app" / "Try the app" go to `/app`; "See a demo club" to `/demo`; Community and Demo links work.
- [ ] `/app` shows the shell: Clubs / Community / Activity tabs on top (desktop) or along the bottom (phone), wallet button, test-network notice, credits footer.
- [ ] `/demo` loads the recorded club with live CoinGecko values, no wallet asked.

## 1. Create (A)
- [ ] From **Clubs** (`/app`), start a club. The form lists themes from CoinGecko; add B's address; 2-of-2.
- [ ] Both wallet approvals go through; you land on the club page (`/club/<address>`, same URL as before) with the **Club / Chat** tabs, the invite link and "Finish setting up the club" (1 of 2).
- [ ] Back on **Clubs**: the new club is listed; value "—" or "$0" until money arrives, never a made-up number.

## 2. Join (B)
- [ ] Open A's invite link: "This browser can now see inside the club." The club appears on B's **Clubs** tab.
- [ ] **Activity** tab on B shows a badge for the open setup vote (number on the tab); opening Activity clears it.
- [ ] B: **Approve setup**; then either member **Finish setup**. The setup card goes away.

## 3. Add money (A, then B)
- [ ] **Add money** `0.05`: the "About $…" estimate shows (or "—" if no price, never $0), message signature, optional top-up, private payment, "Paid privately. Your share is recorded."
- [ ] After both: **Shares** shows two rows about 50% each, same numbers in both profiles. **Clubs** tab shows the club's value and "your share".

## 4. Buy (A proposes, B approves, B completes)
- [ ] **Get a price** for `2`: the card names the CoinGecko price the trading partner used and the time, and this browser's own CoinGecko read with the gap. "Before you vote" appears.
- [ ] **Propose this buy**; B sees **Votes waiting** with the same price, a badge on B's **Activity** tab, and **Approve this buy**.
- [ ] **Complete the buy**: "Bought. … tSPYx (test mirror) is now in the club." Note the signature. Club value gains a tSPYx line; shares unchanged.
- [ ] The buy card disappears in A's page within about 15 s without a reload.

## 5. Cash out (A proposes 25%, B approves and pays out)
- [ ] **Cash out** 25%: "You get: … SOL ($…)"; propose; the owed-amount notice appears under Club value.
- [ ] B: **Approve this cash-out** (check line shown), then **Pay out**. "Paid out." Club value drops by the payout; shares back to the percentages from step 3 minus A's cashed units.

## 6. Cancel (1 buy, 1 cash-out)
- [ ] A starts a buy and lets its price lapse (or proposes without completing): **Cancel this buy** appears; B's vote ends it ("cancelled" in Activity).
- [ ] A proposes another cash-out; B **Cancel this cash-out**: the units come back to A.

## 7. New in tasks 14–16
- [ ] **Chat** (A, then B): Chat tab → **Open the chat** → wallet signs a message (no transaction). Send a message; it appears for the other member within about 5 s. While B is on the Club tab, B's **Chat** tab and **Clubs** shell tab show a badge; opening Chat clears both.
- [ ] Chat refuses 1,001 characters (counter turns red, Send disabled). A wallet that isn't a member gets "Only the club's members can read and write in its chat."
- [ ] List the club from its page, then **Community**: the live counts strip ("clubs formed this week", "private buys today", "members joined", labelled test network), the club in **Most active clubs** with members, buys, active days, age, and "Clubs are private, so we rank activity, not returns." No dollar figure anywhere for clubs.

## 8. Phone (390 px, B)
- [ ] Landing, Clubs, club page (both tabs), Add money, buy card, cash-out form, Activity, Community: nothing cut off or overlapping; the bottom tab bar doesn't cover buttons.
