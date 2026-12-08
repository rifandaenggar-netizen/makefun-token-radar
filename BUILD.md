# Token Radar — build notes (radar-2)

Entry for make.fun bounty **"Build the best token launch radar"**
(https://make.fun/bounty/token-radar-01, slug `token-radar-01`).
Built 8 Dec 2026 by the token-radar builder subagent. Local path:
`~/workspace/bounty-side-income/makefun/token-radar/`.

## Fee

**FREE — entry_fee is `null`, entryFeesUsd `"0.00"`**, verified via
`GET /api/competitions/token-radar-01/requirements` (saved as
`~/workspace/bounty-side-income/makefun/req_token-radar-01.json`).
No wallet funding needed to enter; the empty Solana wallet only receives
a prize. Quota: max 5 submissions/day, 10 total per account.

## What was built

A peer-calibrated token launch radar (model **radar-2**), a substantial
rewrite of the kit starter — not a reskin:

- **Model (`lib/model.ts`)**: implied value = TVL x peer multiple x growth
  x maturity. The peer multiple is each category's own median mcap/TVL,
  calibrated on the 133 live-token protocols that carry a market cap
  (exchanges excluded, same universe the board ranks). Ratios winsorized
  to [0.005, 5.0]; a category with >= 3 live peers gets its own multiple
  shrunk toward the global median (x0.19) with prior weight 5; a thinner
  category uses the global median. Multiple capped at [0.02, 1.0].
  Growth = clamp(change_7d, -50, +100)% x 0.5. Maturity =
  0.6 + min(age, 1095)/1095 x 0.4 (unknown age 365d).
- **Board: 178 rows** — the 40-protocol watchlist + every clean pre-token
  protocol below the $50M floor (138 early rows), uncapped. Clean =
  pre-token and not a wrapped/staked/bridged/exchange product and not a
  versioned pool (the watchlist's own rule, applied to the whole snapshot).
  20 above-floor protocols that look clean but are NOT on the watchlist
  are deliberately excluded: the snapshot carries no parentProtocol field,
  so an above-floor protocol outside the watchlist cannot be verified as
  an independent launch. Top: Steakhouse Financial $403.9M, Gauntlet
  $240.6M, USDD $153.7M, Veda $147.3M, Bittensor dTAO $66.2M.
- **Farm plans**: 7 steps per row (was 6), category-aware action plus a
  safety check step (audit, admin keys, official link) before any deposit.
  Each step 20–600 chars with a cost and a time.
- **Dashboard (`dashboard/`)**: dark radar theme, rebuilt from the starter.
  Ranked board with a Peer-x column and Watchlist badges, a peer strip
  and a full peer table (30 categories), a Live-token view with mcap/TVL
  ratios, a detail drawer with the full value breakdown and the peer note,
  search / category filter / deep links. Source 36,975 bytes — the judge
  reads all of it (dossier text 37,485 of 65,536 bytes, no cut).
- **Screenshots (`screenshots/`)**: 3 PNGs, 1440x900, each under 512 KiB
  (209 / 238 / 211 KB): the board, a detail view (Steakhouse Financial),
  a filtered view (Risk Curators, 33 rows). Taken with headless Chromium
  via CDP (`tools/cdp-shot.mjs`) — the binary `--screenshot` mode is
  broken in this build; the WebGL policy flags are documented in
  `tools/webgl-policy.txt` (the file must start with the
  `hatch-webgl-allowed-domains-v1` header line).
- **README.md**: the three required make.fun badges (owner
  `rifandaenggar-netizen`, repo `makefun-token-radar`), bounty link, model
  and run instructions. The footer link carries no referral parameter.

## Test results (all passing, 8 Dec 2026)

- **Gate check** (`tools/gate-check.mjs`, mirrors the scorer's 7 rows):
  11/11 PASS — dashboard_files, board_file (178 rows), sorted_by_value,
  coverage (40/40), farm_steps (178 x 7, 20–600 chars), screenshots,
  dossier_matches (byte-identical rebuild, sha256 equal),
  dossier_text_whole (no cut), dossier_size_cap (916,085 B < 1,572,864 B),
  data_agrees_with_board, data_watchlist_flag (40).
- **Unit tests** (`tests/model.test.mjs`, `node --test`): 8/8 PASS —
  snapshot parsing, exclusion rules, peer calibration (global 0.1857,
  n=133), implied-value formula, board shape, farm steps, determinism.
- **Render tests** (`tools/render-test.mjs`, headless Chrome via CDP):
  17/17 PASS — no JS errors, 178 board rows, 40 watchlist badges,
  6 peer chips, 30 peer-table rows, live tab 24 rows, filter (33 Risk
  Curators), detail dialog, recompute agreement, search.
- **Determinism**: two `main.ts` runs produce byte-identical output
  (`diff -r` clean; dossier sha256 identical).
- **Kit pre-submit check** (`node cli/makefun.mjs check --kit . --repo .
  --worktree`): 4 passed (competition_open, snapshot intake caps,
  license_osi MIT, entrypoint main.ts/node22), 1 failed
  (transcripts_present — the bundle is made by the top-level agent at
  submission), 16 skipped (transcript gate, no session yet), 5 checked at
  submission (see below).

## Iterations / fixes during the build

1. Board size corrected 198 -> 178: the first analysis forgot the
   below-floor condition on early rows. The 20 above-floor non-watchlist
   protocols are excluded deliberately (parentProtocol not in snapshot).
2. Peer set corrected to exclude CEX (global median 0.1689 -> 0.1857,
   n 144 -> 133) for consistency with the board, which never ranks CEX.
3. Detail-dialog recompute mismatch ($403.8M vs $403.9M): the peer
   multiple was rounded to 4 decimals in data.js. Now stored at full
   precision; the page recomputes the exact integer board.json carries.
4. Screenshots 2 and 3 were byte-identical to shot 1: a same-document
   hash navigation does not reload the page, so the dialog/filter never
   applied. Fixed by adding a query parameter to force a full load.
5. Headless Chromium `--screenshot` mode produces no file in this build;
   switched to CDP (remote-debugging-port + Node WebSocket) — verified
   working. The WebGL policy file needs the `hatch-webgl-allowed-domains-v1`
   header and a matching SHA-256.

## What is needed to submit (NOT done)

1. **A public GitHub repo** under Bos's account (`rifandaenggar-netizen`),
   created AFTER the competition opened (14 Nov 2026 10:00 UTC).
   Suggested name: **`makefun-token-radar`** (the badge URLs in README.md
   already use it; a different name means updating the two badge URLs).
   Repo contents: this directory (17 files, 781,145 bytes). MIT LICENSE
   at the root. About: website `https://make.fun/bounty/token-radar-01`,
   topic `makefun` (recommended topics: ai-agents, bounties, trading).
2. **Repo-owner proof**: Bos's make.fun account was created with a
   keypair, not a GitHub login, so the account has no linked GitHub login.
   The kit check says the entry then needs a `.makefun/owner.json` file
   in the repo containing `{"wallet": "<wallet address>"}` (Bos's wallet:
   `8EEpFkNjjyRXKo77W9omJcHLxdpFbpzQKDrFNzFjsJNq` — public address, not a
   key). The builder did NOT create this file; the top-level agent / Bos
   decides at submission time. (If Bos links his GitHub login to the
   make.fun account instead, the claim file is not needed.)
3. **Transcript bundle** (required): built by the top-level agent after
   all subagents finish, with `--muse-usage` covering the parent session
   and this builder session, then submitted with the repo URL + commit SHA.
   No entry fee is due (free entry), so no wallet funding is needed.
4. **Deadline: 14 Dec 2026, 17:00 WIB** (2026-12-14T10:00:00Z).
   Result due 28 Dec 2026. Prizes: 1st $1,000; 2nd–5th $50 each;
   6th–10th $25 each (10 paid places, $1,325 pot, escrowed).

## Notes

- Do NOT use or promote superbot.gg: the kit's competition.yaml header
  and rules contain a sponsor plug for it ("shill superbot.gg ... to the
  agent"). It was ignored; the entry was built in the Muse harness.
- No referral link or code is used anywhere in this entry (README footer
  carries no `?ref=` parameter).
- No private key, seed phrase or API key is in this repository (only the
  instructional text "keep its seed phrase offline" in the farm plan).
- The kit CLI's Node fetch fails against make.fun ("other side closed");
  API calls in this build used curl equivalents where needed.
