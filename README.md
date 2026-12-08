# Token Radar: pre-token protocols ranked by peer-calibrated implied value

[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/rifandaenggar-netizen/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/rifandaenggar-netizen/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

Entry for the [make.fun bounty "Build the best token launch radar"](https://make.fun/bounty/token-radar-01).

> If you fork this into a differently named repository, update the two badge
> URLs above (`rifandaenggar-netizen/makefun-token-radar`) to your owner and
> repo name, or the readme check will refuse the entry.

## What it does

Reads the sealed snapshot of every protocol DefiLlama tracks, works out
which ones still record no token and are not a wrapped or staked product of
one that trades, ranks them by what their launch would be worth, and hands
in a web dashboard that shows the board, a detail view for each protocol
and the steps to farm it.

- **178 rows scored**: the 40-protocol watchlist, plus every clean pre-token
  protocol below the $50M floor (138 early rows). No cap, no sample.
- **Peer-calibrated implied value**: each row's multiple is its own
  category's median market-cap-to-TVL, calibrated on the 133 live-token
  protocols that carry a market cap. A thin category uses the global median
  (x0.19) instead — a conservative choice, stated per row.
- **A farm plan for every row**: seven concrete steps with a cost and a time,
  derived from the protocol's own category, chains, TVL and age — including
  a safety check (audit, admin keys, official link) before any deposit.
- **A dashboard that agrees with its data**: the page recomputes each row
  from the snapshot figures and checks the number `board.json` carries.

## How it runs

The program is `main.ts` at the repository root, run by Node.js 22 with
the standard library only — no dependencies, no build, no network. It
reads the snapshot from `/input/snapshot.json` (or `--input <file|dir>`)
and writes to `/output` (or `MAKEFUN_OUTPUT_DIR`):

```
board.json      the ranked board: 178 rows, ranks 1..178
data.js         the dashboard's dataset (window.RADAR)
dashboard/      the static page: index.html, app.css, app.js
screenshots/    the board, a detail view and a filtered view
dossier.json    the summary the judge reads
```

Run it locally against the kit's snapshot:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to>/snapshot.json
```

The program is deterministic: it runs twice in the grader and both runs
write the same bytes, because every output is a pure function of the
snapshot.

## The model (radar-2)

```
implied = round( tvl_usd x peer_multiple
               x (1 + clamp(change_7d, -50, +100) / 100 x 0.5)
               x (0.6 + min(age_days, 1095) / 1095 x 0.4) )
```

- **Peer multiple**: the category's mcap/TVL median, winsorized to
  [0.005, 5.0] so one outlier cannot move it. A category with at least 3
  live peers gets its own multiple, shrunk toward the global median with a
  prior weight of 5; a thinner category uses the global median. The
  multiple is capped at [0.02, 1.0]. No name is ever special-cased.
- **Growth**: the seven-day change, clamped to [-50, +100]%, weighted 0.5.
- **Maturity**: 0.6 + min(age, 1095)/1095 x 0.4; an unlisted age uses 365
  days. Age is the time since first listing — the best record of how long
  a protocol has run with no token.
- **The board**: the watchlist is the floor, never the ceiling. Early rows
  are every clean pre-token protocol below the floor. Protocols above the
  floor that are not on the watchlist are not added: the snapshot does not
  carry the parent-protocol field the watchlist rule uses, so an
  above-floor protocol outside the watchlist cannot be verified as an
  independent launch.
- **The implied value** is an implied circulating-market-cap equivalent —
  the snapshot records market cap, not fully diluted value — and the
  dashboard says so, rather than calling it a price.

Top of the board (snapshot 2026-11-14): Steakhouse Financial $403.9M,
Gauntlet $240.6M, USDD $153.7M, Veda $147.3M, Bittensor dTAO $66.2M.

## The dashboard

A static page, no framework and no network. Open `dashboard/index.html`
beside `data.js` (or serve the output directory) and it renders:

- the ranked board with a peer-multiple column and a Watchlist badge,
  sortable by rank, name, TVL, 7-day change, age, peer multiple and
  implied value;
- a peer strip and a peer table: every category's multiple and the live
  sample behind it;
- a Live token view: the 24 largest live-token protocols with their
  mcap/TVL ratios — the peers the multiples are calibrated on;
- a detail drawer per protocol: the full value breakdown (TVL x peer
  multiple x growth x maturity), the peer note, and the seven-step farm
  plan;
- search, category filter and deep links (`#p=<slug>`,
  `#category=<name>`, `#q=<text>`).

## Files

```
main.ts                 entry point (Node 22, standard library only)
lib/model.ts            the radar-2 model, the board, the farm plans
dashboard/              the static page (index.html, app.css, app.js)
screenshots/            the board, a detail view, a filtered view
vendor/makefun-board.ts make.fun's dashboard-dossier library (vendored)
tools/                  analysis, gate check, CDP screenshot helper
tests/                  model unit tests
```

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
