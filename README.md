[![make.fun bounty](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![entry rank](https://make.fun/badge/token-radar-01/Xingli64/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![entry reward](https://make.fun/badge/token-radar-01/Xingli64/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

# Token Launch Radar

An entry for make.fun's **Build the best token launch radar** bounty (token-radar-01).

The program reads the sealed DefiLlama snapshot (`/input/snapshot.json`), ranks the protocols that
record no token yet by an implied token value, gives each one a concrete farm plan, and renders the
result as a static dashboard with a detail view for every protocol.

## Run it

```
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

Node 22 or later, standard library only — no install, no build step. The run writes `board.json`,
`data.js`, `dashboard/`, `screenshots/` and `dossier.json` into the output directory.

## The value model (peer multiples)

The house starter values every protocol at one flat multiple of TVL. This model instead derives the
multiple from the snapshot's own market evidence:

- For every tokenised protocol in the snapshot with a positive market cap, take
  `mcap_usd / tvl_usd`, winsorised into [0.02, 20] (zero/negative caps carry no market signal and
  are excluded from the peer set). When a category has at least 2 tokenised peers, its median
  multiple is smoothly shrunk in log-space toward the global median (`0.2138x`) with empirical-Bayes
  weight `w = n / (n + 4)` (`multiple = cat^w × global^(1 - w)`), clamped into [0.05, 5];
  categories with fewer than 2 tokenised peers fall back to the global median (`w = 0`). The same
  shrinkage applies to the quartile multiples and peer median TVLs used for ranges and size scaling.
  Each row displays a confidence dot: green (`8+` category peers), amber (`2–7` shrunk), or grey
  (`0–1` global fallback).
- `implied = TVL x peer multiple x growth x maturity x breadth x size factor`. The size factor,
  `(TVL / peer median TVL)^(b-1)`, discounts the multiple as a protocol outgrows its peers — market
  cap grows slower than TVL. The growth weight, maturity span and size exponent `b` are fitted
  inside the program by leave-one-out validation on the snapshot's 91 tokenised peers in categories
  with at least 4 peers (fitted: growth 0.2, maturity span 0.25, `b = 0.4`; median held-out error
  `x/2.86`, `34.1%` within 2x, against `x/4.07` and `18.7%` for the flat-multiple baseline fitted the
  same way).
- **Launch signal (10–95).** Computed from the same five snapshot-derived parts (`share` 0.30, `tvl`
  0.25, `growth` 0.20, `age` 0.15, `chains` 0.10) and stretched across the ranked board via
  empirical percentile (`10 + 85 x percentile`, mid-rank for ties). It is a heuristic score, never
  a prediction that a token will launch.

Every constant is in `lib/model.ts` and restated in the dashboard's methodology section, so any row
can be recomputed from the snapshot alone. The model is a pure function of the snapshot's fields —
no protocol is ever special-cased by name.

## The board

All 40 watchlist protocols; every pre-token protocol above the $50M floor that passes the
watchlist's own product test yet is omitted by the house rule (20 above-floor finds, labelled as
their own tier); plus the pre-token protocols below the floor passing the same test (138 early):
198 ranked rows, each with a six-step farm plan whose steps carry a cost and a time estimate, a
budget summary with capital tiers (~$500 small / ~$5,000 mid) and capital-lockup opportunity cost,
explicit institutional-vault guidance for curator/allocator categories, and a peer-quartile value
range. Protocols whose token already trades are never ranked; the dashboard shows the top 24
separately, at the market's own values, as the peer evidence.

## Layout

- `main.ts` — the entry program: snapshot in, hand-in out, dossier last.
- `lib/model.ts` — the peer-multiple model, the board builder, the farm playbooks.
- `dashboard/` — the static page (index.html, app.css, app.js): sortable, filterable, with a
  per-protocol detail view showing the model's factor breakdown and the farm plan.
- `screenshots/` — the board, a detail view, a filtered view and the methodology, rendered from the output page.
- `vendor/makefun-board.ts` — make.fun's dossier library, vendored unchanged.

## License

MIT — see LICENSE.
