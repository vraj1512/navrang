# Vendored Skills — Attribution

Source repository: <https://github.com/tradermonty/claude-trading-skills>
Pinned commit: `4080042a7863f5eeb48aabeaf60bd547efb99949` (main, 2026-11-23)
License: MIT (full text below)

Every file under this directory is copied **unmodified** from
`skills/<name>/` at the pinned commit. Integrity was verified by matching
each file's git blob SHA-1 against the repository tree at that commit
(105 files, 0 mismatches). Do not edit these files in place; if a skill
needs India-specific behavior, document the adaptation in `../SETUP.md`
("India adaptation") and in `../config/SOUL.md` instead, so upstream
updates can be re-vendored cleanly.

## Vendored skills

| Skill | Why it was chosen |
|-------|-------------------|
| `position-sizer` | Pure offline risk-based equity sizing (fixed fractional / ATR / Kelly). Stdlib only, no API keys. |
| `futures-position-sizer` | Contract-multiplier sizing with fail-closed validation; MCX symbols work via explicit `--multiplier/--tick-size/--contract-currency INR` overrides (core table is CME/USD). Stdlib only. |
| `drawdown-circuit-breaker` | Local rule engine over journal state (daily loss, losing streak, weekly/monthly drawdown). Advisory complement to server-side alert rules. Needs `pyyaml`; optional `pandas-market-calendars` (US session calendar). |
| `pre-trade-discipline-gate` | Checklist gate + approved-rule ledger before any new risk. Local JSON/YAML state, needs `pyyaml`. |
| `trader-memory-core` | Thesis lifecycle journal (idea → active → closed → postmortem). Local YAML state; needs `pyyaml` + `jsonschema`. FMP key only for optional MAE/MFE price fetch (not used here). Test fixtures omitted; all runtime files unmodified. |
| `signal-postmortem` | Records signal outcomes and generates feedback stats. Manual/offline recording path used here; optional FMP auto-lookup not used. Needs `requests` only for the unused auto path. |
| `trade-performance-coach` | Deterministic five-axis trade review from local records, with explicit Hermes integration reference. Needs `pyyaml`. |
| `weekly-performance-digest` | Pure-calculation weekly performance report from journal records. Needs `pyyaml`. |

## Rejected candidates (one-line reasons)

- `exposure-coach` — synthesizes eight upstream US-market skills (breadth/FTD/distribution/sector) that need FMP data we do not have.
- `options-strategy-advisor` — US equity options, FMP-centric pricing/vol inputs.
- `portfolio-manager` — Alpaca MCP/REST brokerage integration (US broker).
- `scenario-analyzer` — WebSearch-driven US sector sensitivity playbooks.
- `data-quality-checker` — US ticker notation / $ price-scale heuristics.
- `trade-hypothesis-ideator` — overlaps trader-memory-core's idea intake; adds little for an advisory monitor.
- Screeners/regime skills (`canslim-screener`, `vcp-screener`, `finviz-screener`, `ftd-detector`, `market-breadth-analyzer`, `us-*`, `stockbee-*`, `kanchi-*`, `cot-contrarian-detector`, etc.) — US-only data sources (FMP/Finviz/CFTC) or US-market constructs irrelevant to MCX+NSE.
- `agiprolabs/claude-trading-skills` (different repo) — skipped per owner: crypto/DeFi-first.

## MIT License (upstream LICENSE, unmodified)

```
MIT License

Copyright (c) 2026 TraderMonty

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```