# Vendored from Gloam (MIT)

Source: github.com/gloamtrade/gloam, `app/src/lib/solanaRings/*` and `app/src/app/api/solana/{rpc,relay,spr/[...path]}`. License: `LICENSE-gloam` (kept with the code).

Changes from upstream, and nothing else:
- Import paths rewritten for this repo (`@/lib/solanaRings/...`).
- `shim/` replaces Gloam services Sirri doesn't have:
  - `rateLimit.ts`: in-memory per-IP counters, one process.
  - `screening.ts`: OFAC list only, no Chainalysis.
  - `partners.ts`: refuses partner keys.
  - `partnerAttribution.ts`: never reached.
  - `cspReport.ts`: Gloam's `readCappedBody`.
- `ofacSolana.json` is imported without the `with { type: "json" }` attribute.

This code does not follow `docs/CODE_BAR.md` (for example, its `||` defaults). We keep it as upstream wrote it so that updates can be diffed against Gloam. Don't refactor it.

Run as devnet by setting `NEXT_PUBLIC_SOLANA_RINGS_NETWORK=devnet` **before `next build`**, because Next inlines `NEXT_PUBLIC_*` at build time.
