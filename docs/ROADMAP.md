# ROADMAP

New ideas go here, not into the build.

- One co-signed Rings transact (club vault + dealer in a single proof). Buys are already atomic another way (D7: Squads execute + dealer delivery in one transaction); this would also hide that two parties settled. Pieces exist in `@heliuslabs/spr` (multi-owner `SppProofInputs`, `proveTransact` with several keys).
- Multiple dealers competing on quotes.
- Custom Ring (when Helius ships them) to hide sender/recipient too.
- Encrypted club metadata onchain (name, theme, target weights) so links can be re-derived.
- Mainnet launch with real xStocks (create their Rings SPL interfaces; permissionless per T2).
- Mobile (Solana Mobile / Seeker).
- Mainnet sourcing for pasted tokens (D13): instead of a devnet test mirror, the dealer buys the real token (e.g. a Jupiter swap within the D10 size limit) before settling the club's buy, keeping the same bar, quote, referee and atomic settlement.
