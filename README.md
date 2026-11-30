# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/joylouise/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/joylouise/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Falcon Token Launch Radar, by Vivid Falcon Labs: a ranked board of 201 pre-token protocols priced from the market's own comparables, each with a concrete farm plan. It reads the sealed DefiLlama snapshot, covers the whole 40-protocol watchlist, and renders a static dashboard — the board, a detail view for every protocol, and filters — that runs with no network.

## How the board is priced

No flat TVL multiple, and no hand-picked names. For every category, the protocols whose token already trades reveal what the market pays per dollar of TVL; a pre-token protocol is priced off that evidence:

```
implied = TVL × category multiple × growth factor × maturity factor × reach factor
```

- **Category multiple** — the median market-cap / TVL of the category's live peers, winsorised to ×0.10–×15 and shrunk toward the market-wide median when a category has few peers. Categories that name the same business (curators and on-chain allocators; yield and its aggregators) share one peer pool.
- **Growth factor** — the snapshot's seven-day TVL change, clamped to −50%…+100%, weight 0.6.
- **Maturity factor** — ×0.75 on day one rising to ×1.25 over four tokenless years.
- **Reach factor** — +3% per additional chain, up to ten.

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
