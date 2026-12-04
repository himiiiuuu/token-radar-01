# Token Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/himiiiuuu/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/himiiiuuu/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: 203 pre-token protocols ranked by implied value, priced by their own category's comps.

## The model (radar-2)

A flat multiple prices every protocol the same. This radar prices each category by its own live tokens: the multiple is the median market-cap / TVL of the tokenized protocols in the same category (at least 3 comps, else the global median, clamped to 0.05–3x the global median). Then:

```
implied = round(TVL x category multiple
  x (1 + clamp(change_7d, -60, 120) / 100 x 0.5)
  x (0.6 + min(age_days, 1095) / 1095 x 0.4))
```

No protocol name is special-cased. The board covers all 40 watchlist protocols plus 163 pre-token protocols below the $50M floor, each with a six-step farm plan derived from its category, chains, TVL and age. Protocols whose token already trades are set aside in a Live token view with their market caps.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

`main.ts` reads the sealed snapshot, writes `board.json`, `data.js`, the dashboard and the dossier to the output directory. The dashboard is a static page with no network: search, category and chain filters, sorting, and a detail view per protocol with the model's full breakdown and its farm plan.

Entry for the [Token Radar bounty on make.fun](https://make.fun/bounty/token-radar-01).
