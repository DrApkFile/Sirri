# LANDSCAPE — what other Long Tail entrants are building

Researched: 2026-12-02 (day 2). Method: GitHub search for repos created since 28 Nov mentioning Long Tail / CoinGecko + Solana. **62 public repos already** — expect several hundred by 15 Dec.

## Saturation map

| Cluster | Count (approx) | Examples | Verdict |
|---|---|---|---|
| Long-tail token scout / radar / due-diligence / risk-score agent | ~22 | tailscout (×4 forks of the name), TailGuard, long-tail-due-diligence-agent, poolscout (×2), long-tail-radar (×4), geckoscout, memo-agent | **Red ocean.** This is the obvious read of "long tail"; judges will see dozens. Avoid unless radically different. |
| Daily recap / morning brief / narrative rotation | ~8 | solana-daily-recap, long-tail-daily (×2), seeker-brief-agent, narrative-rotation-tracker, solpulse | Crowded (copies the listing's ideas verbatim). |
| LP planner / IL / backtester | ~6 | lp-lens, poolpulse, solyield-lab, tailguard-quant, tailproof, longtail-edge | Getting crowded in Trading. |
| Pre-swap safety checker (consumer) | ~4 | solshield, clearsol, cek-token, soltail-guardian | Crowded. |
| Tokenized stocks / RWA (premium, gaps, arb, index DCA) | ~5 | stocksplit, ATOMIQ, longtail-radar (overnight gap), indexor, ZhangHaozhi001 longtail-radar (Drift funding/basis) | Moderate — still room, needs depth. |
| Payments / local-fiat checkout | 3 | **kobotill (naira checkout — Nigerian builder)**, sendrpay, solsplit | Light, but the NGN idea is already taken once. |
| Wallet year-in-review / copy-trading truth / proof of funds | 3 | solana-wrapped, decoy, avowry | Light, distinctive. |
| Agent price-check plugin | 1 | quoteguard-solana | Light. |
| Treasury guardian (Squads) | 1 | squadguard | Light. |

## Gaps (listing ideas with ≤1 visible entrant)

- **Crypto tax / gains report** (Consumer) — 0 seen. Uses wallet trades + historical price at exact timestamp; real user pain; Nigeria/Africa angle (local currency gains) is distinctive.
- **Execution-quality report** (Trading) — 0 seen. Wallet trades vs OHLCV at fill time → hidden slippage cost. Numbers-are-right lens fits perfectly; uses Analyst-only wallet endpoints.
- **Treasury-company risk tracker** (Analytics) — only bundled in one kitchen-sink repo.
- **Live chart embeds for writers** (Analytics) — only bundled in kitchen-sink repos.
- **Funding/basis monitor** (Trading) — 1.

## Observed house style (what to beat)

- Most READMEs already follow the kit rules (How CoinGecko / How Solana / env.example) — compliance is table stakes, not a differentiator.
- Many lean on free GeckoTerminal endpoints only; few use Analyst-only wallet/top-trader/megafilter data. Deep, correct use of paid endpoints is a cheap differentiator on criterion 2.
- Many "Solana integration" claims are read-only RPC checks. A real wallet connect + signed tx / Solana Pay / Blink scores higher on criterion 4.
- Several repos show AI-generated kitchen-sink scope ("Stress Monitor, Studio, Survival Study & Embeddable Charts…"). One sharp product with a 60-second judge path will stand out.
