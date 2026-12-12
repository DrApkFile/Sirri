# Re-test before recording (after the redesign and tasks 14–16)

On the deployed site (https://sirri-ivory.vercel.app), devnet, two Solflare profiles **A** and **B**
(B on a phone or a 390 px window). Each flow's full steps and error texts are in `docs/LIVE_RUN.md`;
this list covers only what the redesign touched and what to look for. Tick each line, and note the
signature of anything that sends a transaction. Stop at the first ✗ and send me its Details text.

## 0. Frame (both profiles)
- [ ] `/` shows the landing page: hero, no network pill in the top bar ("Running on Solana devnet" is in the footer only), Meet Sirri cards, Built with, Ways to club tabs (Friends / Family / Office switch the text). The media show the placeholders unless you added your files to `public/landing/`. No broken images, nothing loads from another site (browser devtools → Network: only this domain).
- [ ] "Open app" / "Try the app" go to `/app`; "See a demo club" to `/demo`; Community and Demo links work.
- [ ] `/app` shows the shell: Clubs / Community / Activity tabs on top (desktop) or along the bottom (phone), wallet button, test-network notice, credits footer.
- [ ] `/demo` loads the recorded club with live CoinGecko values, no wallet asked.

## 1. Create (A)
- [ ] From **Clubs** (`/app`), start a club. The form lists themes from CoinGecko; add B's address; 2-of-2.
- [ ] Both wallet approvals go through; you land on the club page (`/club/<address>`, same URL as before) with the **Home / Votes / Chat / Members** tabs and "Finish setting up the club" (1 of 2) on Home; the invite link is on **Members** (**Copy invite link** shows "Invite link copied").
- [ ] Back on **Clubs**: the new club is listed; value "—" or "$0" until money arrives, never a made-up number.

## 2. Join (B)
- [ ] Open A's invite link: "This browser can now see inside the club." The club appears on B's **Clubs** tab.
- [ ] **Activity** tab on B shows a badge for the open setup vote (number on the tab); opening Activity clears it.
- [ ] B: **Approve setup**; then either member **Finish setup**. The setup card goes away.

## 3. Add money (A, then B)
- [ ] Home → **Add money** opens a sheet (bottom sheet on a phone) with steps Amount → Pay privately → Done. `0.05`: the "About $…" estimate shows (or "—" if no price, never $0), message signature, optional top-up, private payment, result "Paid privately … Your share is recorded." and a toast. The sheet can't be closed while the wallet step runs.
- [ ] After both: **Members** → Shares shows two rows about 50% each, same numbers in both profiles; Home's "Your share" matches. **Clubs** tab shows the club's value and "your share".

## 4. Buy (A proposes, B approves, B completes)
- [ ] Home → **Buy**: the picker groups "Fits your club's theme", "Stocks" and "Tokens"; a mirror that fails Sirri's bar is greyed and listed under **Off sale** with the failed checks, and **Get a price** stays off for it (on 11 Dec's readings: tAAPLx off sale; tSPYx on sale with the issuer's freeze authority shown as a warning).
- [ ] Home → **Buy** opens a sheet with the theme card under the form. **Get a price** for `2`: the card names the CoinGecko price the trading partner used and the time, and this browser's own CoinGecko read with the gap. "Before you vote" appears.
- [ ] **Propose this buy**: result screen with **See the vote** (goes to the Votes tab). B sees a badge on the club's **Votes** tab and on **Activity**, and on Votes the same price and **Approve this buy** ("Approved" toast).
- [ ] **Complete the buy** (Votes tab): "Buy completed" toast and "Bought. … tSPYx (test mirror) is now in the club." Note the signature. Club value gains a tSPYx line; shares unchanged.
- [ ] The buy card disappears in A's page within about 15 s without a reload.

## 5. Cash out (A proposes 25%, B approves and pays out)
- [ ] Home → **Cash out** sheet, 25%: "You get: … SOL ($…)"; propose; the owed-amount notice appears under Club value.
- [ ] B, Votes tab: **Approve this cash-out** (check line shown), then **Pay out**. "Paid out." Club value drops by the payout; shares back to the percentages from step 3 minus A's cashed units.

## 6. Cancel (1 buy, 1 cash-out)
- [ ] A starts a buy and lets its price lapse (or proposes without completing): **Cancel this buy** appears; B's vote ends it ("cancelled" in Activity).
- [ ] A proposes another cash-out; B **Cancel this cash-out**: the units come back to A.

## 7. New in tasks 14–16
- [ ] **Chat** (A, then B): Chat tab → **Open the chat** → wallet signs a message (no transaction). Send a message; it appears for the other member within about 5 s. While B is on another club tab, B's **Chat** tab and **Clubs** shell tab show a badge; opening Chat clears both.
- [ ] **Chat room** (phone, 390 px, and desktop): the chat fills the screen under the club tabs, opens at the newest message, and the composer stays at the bottom with the keyboard open. Enter sends, Shift+Enter makes a new line, the box grows to about 5 lines, Send is off while empty. B's messages on the left with a coloured initial, A's on the right; consecutive messages grouped; "Today"/"Yesterday" separators; a red "New" divider before what arrived since you last looked; tap a message to see its time. Scroll up, have B send: a "New messages ↓" pill appears instead of jumping.
- [ ] **Names**: "Set your name" (24 characters max) → the name shows in Chat, on Members, on the Votes cards ("proposed by", approvals) and in Activity ("Vote #n by …"); the other member sees it after their next chat read.
- [ ] **Club events in chat**: "X added money", "X proposed a $1 buy of tokenized S&P 500 (SPYx, test mirror)", "Buy completed", "X proposed a 25% cash-out", "Cash-out paid". Each vote line opens the Votes tab at that vote (open votes, or **Past votes** once finished).
- [ ] Turn the network off and send: the message shows "Not sent. Retry · Delete"; Retry with the network back sends it once.
- [ ] Chat refuses 1,001 characters (counter turns red, Send disabled). A wallet that isn't a member gets "Only the club's members can read and write in its chat."
- [ ] List the club from its **Members** tab, then **Community**: the live counts strip ("clubs formed this week", "private buys today", "members joined", labelled test network), the club in **Most active clubs** with members, buys, active days, age, and "Clubs are private, so we rank activity, not returns." No dollar figure anywhere for clubs. Example clubs (created by Sirri's operator wallet) sit only in their own "Example clubs" section under "Run by the Sirri team to show how clubs work", never in Most active clubs or the counts; no "Demo club" labels on any card. Latest activity (here and on the Activity tab) has one line per club, "Last active 3 h ago", never a bare repeated name or a blank row. An example club's own page shows one small "Example club" line.
- [ ] **Community**: four tabs, Discover, Themes, Following and Exposure; the tab stays in the address (`?tab=`) and Back returns to the previous tab. Exposure shows your wallet's exposure and the holders table; at 390 px the tabs fit without overlapping.

## 9. Already covered by the scripted live test (12 Dec)
`evidence/live-test-2026-12-12.json` passed these through the deployed site's API with throwaway keypairs, so only the screens and the wallet app are left to check by hand:
Research timeframe feeds and shared token links (trending and no longer trending), the trail share image, sealed sync between two devices, listing a club, asking to join, voting a member in, sending the key, opening the club, the chat pass right after joining, a sealed chat picture, and an outsider refused.

## 8. Phone (390 px, B)
- [ ] Landing, Clubs, club page (all four tabs; the tab bar stays under the top bar when scrolling), the three sheets, the settings (gear) menu, Activity, Community: nothing cut off or overlapping; the bottom tab bar doesn't cover buttons.
