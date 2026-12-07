# THREAT_MODEL

## Adversaries and defences

| ID | Adversary | Capability | Defence | Where |
|---|---|---|---|---|
| A1 | Chain observer | Reads every transaction | Holdings, amounts and assets are in Rings notes; private legs name no mint or token account (A09) | `src/lib/rings`, `scripts/verify-privacy.ts` |
| A2 | Sirri's server operator | Sees API traffic | The club key never leaves the browser (URL fragment); CoinGecko price lookups send token addresses, not balances | `src/lib/club/invite.ts`, A10 |
| A3 | A single club member | Has the club key | Can *see* the vault's private balance; cannot spend it without the Squads threshold | Squads v4 |
| A4 | Malicious client vs the dealer | Calls `/api/dealer/deliver` | Delivery only for an **approved** proposal whose decoded transfer pays the dealer exactly the quoted amount; quotes are single-use with a TTL | `src/lib/dealer/guard.ts`, `src/lib/dealer/server.ts`, A05/A06 |
| A5 | Abuse of the CoinGecko proxy | Calls arbitrary paths, burns the key | Path allowlist, per-IP rate limit | `src/app/api/cg/[...path]/route.ts`, A07 |
| A6 | Abuse of the fee relay | Gets the relayer to pay for arbitrary transactions | Gloam's relay policy (only Rings transactions of known shapes), OFAC screen, rate limits | `src/lib/solanaRings/relayPolicy.ts` (vendored) |
| A7 | Stale or poisoned prices | Wrong NAV / unfair units | Prices carry `pricedAt`; stale or missing → `incomplete`, contributions refused | `src/core/nav.ts`, `src/core/units.ts` |

## Not defended against
- Linking members to clubs: Squads membership and member→vault payments are public.
- Timing correlation between a club's buys and the dealer's public restocking when few clubs trade.
- The dealer learning every trade it fills.
- A member leaking the invite link (it grants read access).
- Helius's prover seeing transaction inputs while proving (default remote proving).
- Losing all copies of the club key (funds stay safe; read access is lost until re-shared).

## Not analysed
- Rings circuit soundness and audit status (out of scope; Helius-audited per their docs).
- Squads v4 program security (audited upstream).
- Browser extension wallet compromise.
