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

- For every tokenised protocol in the snapshot, take `mcap_usd / tvl_usd`, winsorised into
  [0.02, 20]. A pre-token protocol is valued at the **median multiple of its own category** when the
  category has at least 4 tokenised peers, otherwise at the global median multiple; the result is
  clamped into [0.05, 5].
- `implied = TVL x peer multiple x growth factor x maturity factor x breadth factor`, where the
  growth factor weights the 7-day TVL change (clamped to [-50%, +100%]) at 0.6, the maturity factor
  rises from 0.75 to 1.25 over four years of tokenless operation (unknown age is neutral at 1.00),
  and the breadth factor adds 3% per extra chain, up to five.

Every constant is in `lib/model.ts` and restated in the dashboard's methodology section, so any row
can be recomputed from the snapshot alone. The model is a pure function of the snapshot's fields —
no protocol is ever special-cased by name.

## The board

All 40 watchlist protocols, plus the 160 highest-TVL pre-token protocols below the $50M floor that
pass the watchlist's own product test (not versioned, not a wrapped/staked/bridged product of a
trading token, not an exchange listing): 200 ranked rows, each with a six-step farm plan whose steps
carry a cost and a time estimate. Protocols whose token already trades are never ranked; the
dashboard shows the top 24 separately, at the market's own values, as the peer evidence.

## Layout

- `main.ts` — the entry program: snapshot in, hand-in out, dossier last.
- `lib/model.ts` — the peer-multiple model, the board builder, the farm playbooks.
- `dashboard/` — the static page (index.html, app.css, app.js): sortable, filterable, with a
  per-protocol detail view showing the model's factor breakdown and the farm plan.
- `screenshots/` — the board, a detail view, and a filtered view, rendered from the output page.
- `vendor/makefun-board.ts` — make.fun's dossier library, vendored unchanged.

## License

MIT — see LICENSE.
