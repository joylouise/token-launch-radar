# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/joylouise/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/joylouise/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Falcon Token Launch Radar, by Vivid Falcon Labs: a ranked board of 201 pre-token protocols priced from the market's own comparables, each with a concrete farm plan. It reads the sealed DefiLlama snapshot, covers the whole 40-protocol watchlist, and renders a static dashboard — the board, a detail view for every protocol, and filters — that runs with no network.

## How the board is priced

No flat TVL multiple, and no hand-picked names. The protocols whose token already trades reveal what the market pays at each size; a pre-token protocol is priced off that evidence, on a curve fitted freely to the snapshot's 128 priced peers:

```
implied = 10^(3.025 + 0.522 × log10 TVL)        (least-squares fit;
                                                 Huber-robust reference
                                                 2.807 + 0.552, LOO ×3.51)
```

Market cap does not grow in proportion to TVL — the fitted slope is 0.52, not 1 — so the fair cap/TVL multiple falls as TVL grows. Every candidate adjustment (category effects, growth, age, reach, a placebo) had to earn its place in a forward-selection tournament scored out-of-fold, leave-one-out and walk-forward; none survived, so the curve alone is the price and the dashboard prints the losing table. The price this replaces — a category-median multiple with growth, maturity and reach factors — is still computed and printed as the baseline the curve had to beat (held-out miss ×4.60 against the curve's ×3.40). Least squares leads because it won the same tournament on both folds against the Huber-robust fit (leave-one-out ×3.40 vs ×3.51, walk-forward ×3.01 vs ×3.18); Huber stays on the page as the printed robust reference, with its own numbers.

Each row also carries a value range (the P25–P75 and P10–P90 bands of the fit's held-out residuals, with their measured coverage printed on the page), a token-launch odds figure from a second tournament-selected model (five-fold Brier 0.179, AUC 0.81), and a costed farm plan with a Farm / Marginal / Skip verdict. The odds model is also shown calibrated: its out-of-fold predictions, bucketed by predicted decile against the share that actually launched, with the small-sample caveat printed alongside. A farm verdict needs the plan's cash net after the capital carry to be positive; the farmer's time valued at $25 an hour is shown as a separate screen on every row — a stated assumption, not a market figure — and the cash net is printed next to the net after time, so the hurdle's effect on every row is visible. On this snapshot 10 rows are cash-positive and none of them clear the full hurdle, and the board says so: 10 of 201 farm, 7 marginal, 184 skip. The accounting names the two sets the board is not: the 416 protocols that already trade (the pricing evidence, never ranked) and the 20 ranked rows above the $50M floor that are not on the watchlist, badged OFF-LIST. The dashboard refits the curve in the browser from the peer data shipped with the page and reports how closely it reproduces the build's board.

Every row of the dashboard shows its own arithmetic, and the live peers the prices come from are listed on the page, set aside from the board they priced.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <kit>/input/snapshot.json
```

`main.ts` (Node 22, standard library only) reads the snapshot, writes `board.json` and `data.js` to the output directory, copies `dashboard/` and `screenshots/` across, and builds `dossier.json` last with `vendor/makefun-board.ts`. Open `out/dashboard/index.html` to read the radar. The program is deterministic: the same snapshot writes the same bytes on every run.

## Layout

- `main.ts` — the entrypoint the grader runs
- `lib/model.ts` — the comparables model, the board builder and the farm-plan generator
- `vendor/makefun-board.ts` — make.fun's dossier library, vendored from the competition kit
- `dashboard/` — the static page (index.html, app.css, app.js; no framework, no network)
- `screenshots/` — the board, a protocol's detail view, and a filtered view
- `.makefun/owner.json` — the claim file naming the entrant wallet

## License

MIT — see `LICENSE`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=fvtffejh&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
