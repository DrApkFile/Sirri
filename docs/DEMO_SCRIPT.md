# Demo script (3 minutes)

One idea: a private investment club for friends, with CoinGecko as the public referee that keeps private trades fair. Research and Community are support, shown briefly near the end.

## Before recording
- Two Solflare profiles on devnet, **A** and **B**, both members of one club that already has money in it (so no waiting on setup). Have a second club ready at the "Get a price" step in case a live step is slow.
- Tabs open: `/exposure` (A connected), the club page (A), the same club (B), and Solscan for the settlement you'll make (or run 3's: `2oEXgrz7…` in the README's evidence table).
- Hide anything private: no invite link, no seed phrase, no `.env` on screen. Wallet addresses are fine.
- Record at 1080p, screen plus voice. Cut waits for the wallet and the chain; say "cut" in the edit, not on air.

## Script

**0:00–0:25 · The problem** (screen: `/exposure`, A signs)
> "This is my Solana wallet as a stranger sees it, straight from CoinGecko's wallet data: every token I hold, every trade, my profit and loss. Now imagine investing with friends. One shared wallet puts the whole group on show."

**0:25–0:40 · The pitch** (screen: landing page)
> "Sirri is a social investing app where friends form private clubs and trade together on Solana, using CoinGecko data as the referee. You find tokens in Research and find people in public communities."

**0:40–1:00 · The club** (screen: club Home, A)
> "Here's our club. It's a Squads multisig: every spend is a vote. Its vault holds a private balance through Helius Privacy Rings, so only members, with the key from the invite link, can see this value and our shares. Every price here is CoinGecko's, with the time it was read."

**1:00–1:15 · Add money** (screen: Add money sheet, A, small amount)
> "I add money privately through Gloam. The estimate is at CoinGecko's SOL price. My share is recorded in an encrypted ledger only members can read."

**1:15–1:50 · Buy, with CoinGecko as referee** (screen: Buy sheet, A)
> "Now a buy. Sirri's trading partner quotes a price, and right next to it is CoinGecko's price for the real token and my own browser's read, with the gap. Below that, a pre-vote check from CoinGecko's on-chain data: liquidity, trades, holders, how much the developer holds. Tokens that fail Sirri's bar can't be bought at all."
- Press **Propose this buy**. Switch to B: **Approve this buy**.

**1:50–2:15 · Atomic settlement** (screen: B, **Complete the buy**)
> "Completing the buy sends one transaction: the club's private payment and the private delivery land together, or nothing moves. On devnet the club gets a test copy priced from the real token on CoinGecko."

**2:15–2:35 · What outsiders see** (screen: Solscan, the settlement)
> "And here's that buy on Solscan. No token named, no token balance changing, and the only public SOL is fixed fees. The world sees that the club did something, not what or how much."

**2:35–2:50 · Chat, cash out, Research** (screen: Chat tab, then the Cash out sheet, then a quick swipe on Research)
> "Members talk in an end-to-end encrypted chat. Anyone can cash out their share privately after a vote. And the Research tab scores trending Solana tokens from CoinGecko, so you can share one to the club or propose it."

**2:50–3:00 · Close** (screen: landing or club Home)
> "Privacy hides your trades from the world, so Sirri uses CoinGecko as the trusted public referee that keeps them fair. Sirri: an investment club for friends where only the members can see what you own."

## Lines to keep honest
- Say "devnet" and "test copy" once each; never call them real stocks.
- The private payment into a club is proven on mainnet; buys, settlement and cash-out are devnet only. Don't say "live on mainnet".
- Don't say "fully private", "anonymous" or "trustless". Membership is public and the dealer sees the trades it fills.
