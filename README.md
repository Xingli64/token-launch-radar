[![make.fun bounty](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![entry rank](https://make.fun/badge/token-radar-01/Xingli64/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![entry reward](https://make.fun/badge/token-radar-01/Xingli64/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

# Token Launch Radar

An entry for make.fun's **Build the best token launch radar** bounty (`token-radar-01`).

Instead of valuing every pre-token protocol at one flat multiple of TVL, this radar derives
category multiples from the sealed snapshot's own `128` positive-cap tokenised peers (`758`
protocols read as of `2026-11-14`), shrinks sparse categories toward the global median (`0.2138x`)
in log-space via empirical-Bayes shrinkage (`w = n / (n + 4)`), and fits growth weight (`0.2`),
maturity span (`0.25`), and sub-linear size exponent (`b = 0.4`) inside the program by
leave-one-out validation across `91` tokenised peers (`x/2.86` median held-out error, `34.1%`
within `2x`, beating the `b = 1` flat-multiple baseline at `x/4.07` and `18.7%`). It stress-tests
rankings over `80` simultaneous `±20%` weight perturbations (`0.9934` mean Spearman `ρ`, `0.9865`
minimum, `88.5%` Top-10 retention, `101 / 198` rows stable), computes an empirical-percentile
**Launch Signal (`10–95`)** from five snapshot inputs, and pairs all `198` ranked rows with a
concrete `7`-step farm playbook, fee/time budget, and offline visual dashboard.

## Run it

```
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

Node 22 or later, standard library only — no install, no build step. The run writes `board.json`,
`data.js`, `dashboard/`, `screenshots/` and `dossier.json` into the output directory.

## The value model (peer multiples & stability)

The house starter values every protocol at one flat multiple of TVL. This model instead derives the
multiple from the snapshot's own market evidence:

- **Shrunk peer multiples.** For every tokenised protocol in the snapshot with a positive market
  cap (`128` peers), take `mcap_usd / tvl_usd`, winsorised into `[0.02, 20]` (zero/negative caps
  carry no market signal and are excluded from the peer set). Across `22` categories with at least
  `2` tokenised peers, the category median is smoothly shrunk in log-space toward the global
  median (`0.2138x`) with empirical-Bayes weight `w = n / (n + 4)` (`multiple = cat^w × global^(1 - w)`),
  clamped into `[0.05, 5]`; categories with fewer than `2` peers fall back to the global median
  (`w = 0`). The same shrinkage applies to quartile multiples and peer median TVLs used for ranges
  and size scaling. Each row carries a confidence tag: green (`8+` peers, `68` rows), amber (`2–7`
  shrunk, `65` rows), or grey (`0–1` global fallback, `65` rows).
- **Fitted size-aware formula.** `implied = TVL × peer multiple × growth × maturity × breadth × size factor`.
  The size factor, `(TVL / peer median TVL)^(b - 1)` clamped to `[0.25, 4]`, discounts the multiple
  as a protocol outgrows its category peers. Leave-one-out validation on `91` tokenised protocols in
  categories with at least `4` peers fits growth weight `0.2`, maturity span `0.25`, and `b = 0.4`
  (median held-out error `x/2.86`, `34.1%` within `2x`, vs `x/4.07` and `18.7%` for the `b = 1`
  baseline fitted the same way).
- **Rank stability (`±20%` weight shifts).** Re-ranking all `198` protocols across all `80` non-identity
  combinations of `{-20%, 0, +20%}` perturbations on growth weight, maturity span, size exponent, and
  shrinkage `k` (without changing formula structure) yields `0.9934` mean Spearman `ρ` (`0.9865`
  minimum), `88.5%` Top-10 retention, and per-row rank bands (`101` stable, `92` moderate, `5` sensitive).
- **Launch signal (`10–95`).** Computed from five snapshot-derived parts (`share` `0.30`, `tvl` `0.25`,
  `growth` `0.20`, `age` `0.15`, `chains` `0.10`) and stretched across the ranked board via empirical
  percentile (`10 + 85 × percentile`, mid-rank for ties). It is a heuristic score, never a prediction
  that a token will launch.

Every constant sits in `lib/model.ts` and is restated in the dashboard's methodology section, so any
row can be recomputed from the snapshot alone. The model is a pure function of the snapshot's fields —
no protocol is ever special-cased by name.

## The board & farm playbooks

All `40` watchlist protocols (`40 / 40` coverage); every pre-token protocol above the `$50M` floor
that passes the watchlist's own product test yet is omitted by the house rule (`20` above-floor
finds); plus the top pre-token protocols below the floor passing the same test (`138` early): `198`
ranked rows in total. Protocols whose token already trades are never ranked; the dashboard displays
the top `24` separately at the market's own values as peer reference.

Each ranked protocol includes:
- A `7`-step farm playbook (`check`, `setup`, `core`, `repeat`, `breadth`, `hold`, `exit`) derived
  strictly from snapshot fields (category, chains, TVL tier, age, `7d` TVL trend, and peer confidence)
  with explicit per-step gas/spread estimates, cost tiers (`107` low, `34` medium, `57` high overall),
  time budgets (`2.7–4.3h` total across `4–8` weeks), `~$500` / `~$5,000` capital tiers (`4.5%`
  baseline-yield lockup cost), institutional-vault guidance for curator/allocator categories, and
  snapshot-derived eligibility and risk flags.
- An offline static dashboard featuring a Top 10 Launch Spotlight, `7`-sector color coding with
  interactive legend filters, sortable/filterable `198`-row board, and a detail view with a log-scale
  Q1–Q3 valuation range track, peer multiple comparison chart, and `5`-part launch signal breakdown.

## Layout

- `main.ts` — the entry program: snapshot in, hand-in out, dossier last.
- `lib/model.ts` — the peer-multiple model, leave-one-out fitter, rank-stability audit, board builder, and `7`-step farm playbooks.
- `dashboard/` — the offline static page (`index.html`, `app.css`, `app.js`).
- `screenshots/` — `1-board.png`, `2-detail.png`, `3-filtered.png`, and `4-method.png`, rendered from the output dashboard.
- `vendor/makefun-board.ts` — make.fun's dossier library, vendored unchanged.

## License

MIT — see LICENSE.
