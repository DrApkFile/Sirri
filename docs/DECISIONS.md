# DECISIONS

## D1: Consumer Apps track
Context: 62 Long Tail repos by day 2; AI Agents has ~25, mostly near-identical token-scout agents; Consumer has ~9.
Decision: enter Consumer Apps.
Rejected: AI Agents (crowded, same idea repeated); Trading (good fit for correctness, but private trading is our wedge only as a consumer product).
Consequence: judged on usefulness to newcomers, so plain language is a requirement.
Where: `briefing/LANDSCAPE.md`.

## D2: Privacy via Helius Rings, vault-owned
Context: the user wants holdings private, not just contributions. Gloam accounts belong to one wallet.
Decision: the Squads vault PDA owns Rings notes directly (ProgramOwner/ShieldedPda).
Rejected: a treasurer-held Gloam account (trust in one person); Token-2022 confidential transfers (status disputed, stock mints lack the extension); Arcium/Umbra (no documented PDA ownership); MagicBlock (its "private swap" is a public Jupiter swap).
Consequence: experimental SDK API; pinned versions; proof staleness bounded (≥ 15 min proven).
Where: `src/lib/rings/vault.ts`; spike T1.

## D3: Run Gloam's relay ourselves on devnet
Context: gloam.trade serves mainnet only.
Decision: vendor Gloam's MIT `/api/solana/{rpc,spr,relay}` into Sirri, set to devnet.
Rejected: Rings SDK only (loses Gloam); mainnet-only Gloam (costs real money for every demo).
Consequence: we fund a devnet relayer; label "Gloam-compatible, using Gloam's open-source relay", never "endorsed by".
Where: `src/app/api/solana/*`, `src/lib/solanaRings/*`; spike T4.

## D4: Dealer-delivers-first private buys
Context: no TypeScript RFQ builder (T3); co-signing inside a Squads transaction is unproven.
Decision: the dealer delivers privately against an approved payment proposal; members then execute the payment.
Rejected: public Jupiter buys (breaks the product's promise); atomic RFQ (stretch).
Consequence: the dealer is a trust point and takes the non-payment risk; stated in the app.
Where: `src/lib/dealer/*`; spike T6.

## D5: No club database
Context: a server holding club keys would see every club's holdings.
Decision: the club key travels only in the invite URL fragment and lives in members' browsers.
Rejected: server DB (central honeypot); onchain encrypted metadata (time).
Consequence: losing every member's browser data plus the link loses read access (not funds). The app offers "copy invite link" as backup.
Where: `src/lib/club/invite.ts`.

## D6: Devnet with labelled test mirrors
Context: xStocks and Jupiter don't exist on devnet.
Decision: dealer-minted devnet mirrors (tSPYx…) priced by the mainnet asset's CoinGecko price, labelled "test mirror".
Rejected: mainnet for the demo (real money; Gloam/xStocks interface setup costs); a mainnet fork (Rings indexer/prover don't follow forks).
Where: `src/lib/dealer/inventory.ts`.
