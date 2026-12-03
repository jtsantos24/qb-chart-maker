# QB chart maker

A free, static web page that draws two social-ready charts for NFL quarterbacks:

1. **Scatter** – every QB above a dropback minimum (default 150), any two stats on the axes (default: average time to throw vs QB-fault sacks per 100 pass dropbacks), median crosshair lines, quadrant notes, the chosen QB circled in blue.
2. **Funnel** – one QB's dropbacks split into *stayed and threw*, *scrambled* and *sacked*, or (default) only the plays where he **left the pocket** (FTN charting): throws on the move, runs and sacks, with first-down % and an auto-written (editable) takeaway.

Both export to PNG (1080×1350 portrait or 1080×1080 square). Titles, subtitles, axis labels, quadrant notes, branch labels and the takeaway are editable. A **Paste my own numbers** mode takes `name,x,y` CSV for the scatter and hand-entered numbers for the funnel, so stats that aren't in the free data (e.g. pressure rates) can still be charted.

Plain HTML/CSS/JS. D3 v7.9.2 is vendored in `app/vendor/` – no CDN, no build step, no network at runtime. Original styling; no NFL or team logos or marks.

## Run locally

```
cd app
python3 -m http.server 8000      # then open http://localhost:8000
```
(It also works opened straight from the folder, because the data is shipped as `data/qb-data.js` as well as `data/qb.json`.) Any static host works, including GitHub Pages: publish the contents of `app/`.

## Refresh the data

```
pip install pandas requests
python3 tools/fetch_data.py                       # current year + previous year
python3 tools/fetch_data.py --seasons 2026 2025   # or choose explicitly
```
This downloads from the public nflverse-data GitHub releases and rewrites `app/data/qb.json` and `app/data/qb-data.js` (~35 KB):

| Source (release asset) | Used for |
|---|---|
| `pbp/play_by_play_<season>.csv.gz` | dropbacks, sacks, scrambles, pass attempts, first downs, EPA |
| `nextgen_stats/ngs_passing.csv.gz` (season rows, `week == 0`) | `avg_time_to_throw`, avg intended air yards, aggressiveness |
| `players/players.csv` | full player names |

A season with no plays yet is skipped. nflverse refreshes during the season, so re-run weekly. The "data updated" date shown in the app is nflverse's own `timestamp.json` stamp (US Eastern time).

### Stat definitions (regular season only)
- **Dropbacks**: plays with `qb_dropback == 1` (passes, sacks, scrambles). 
- **Sacks / sack rate**: sacks ÷ dropbacks × 100. This is *all* sacks; for sacks charted as the QB's fault use the FTN stat (see Stat definitions).
- **Scrambles**: `qb_scramble == 1`; **scramble first-down %** uses `first_down_rush`.
- **Pass attempts**: dropbacks that are attempts and not sacks (so sacks + scrambles + attempts = dropbacks); **pass first-down %** uses `first_down_pass`.
- **EPA per dropback**: mean `epa` over his dropbacks.
- **Time to throw**: Next Gen Stats season average; empty for QBs NGS doesn't qualify (they are left off any chart that needs it).

## License and credit
nflverse-data (https://github.com/nflverse/nflverse-data) is published under **Creative Commons Attribution 4.0 (CC BY 4.0)** (shown in the repo's license metadata). Reuse is allowed with attribution, so every chart image and the page carry the credit **"Data: nflverse"**; keep it if you edit the footer. Next Gen Stats figures originate with the NFL and are redistributed by nflverse; check nflverse's data dictionary pages if you plan anything beyond free, non-commercial sharing. This project is not affiliated with the NFL or any team. D3 is ISC-licensed (`app/vendor/d3-LICENSE.txt`).

## Tests
`tools/qa.js` is a Playwright script (Chromium 1280×800 and WebKit 390×844 iPhone): both charts, controls, paste mode, PNG downloads, no console errors, no external requests. Screenshots go to `shots/`.
```
npm i playwright && npx playwright install chromium webkit
node tools/qa.js
```
On a bare Linux box WebKit may need extra system libraries (`npx playwright install-deps webkit` as root).

## Data credit and licence
- Play-by-play, Next Gen Stats and names: **nflverse**, CC-BY 4.0 (<https://github.com/nflverse/nflverse-data>).
- **QB-fault sacks and left-the-pocket** (the "(FTN)" stats and the *Left the pocket* funnel): **FTN Data via nflverse**, released under **CC-BY-SA 4.0** with attribution to "FTN Data via nflverse" (nflreadr docs: <https://nflreadr.nflverse.com/reference/load_ftn_charting.html>; licence <https://creativecommons.org/licenses/by-sa/4.0/>; charting by <https://FTNFantasy.com/data>). The credit is in the page footer and on every exported chart that uses an FTN stat.
- **Share-alike:** `app/data/qb.json` and `qb-data.js` contain numbers derived from the FTN charting, so they are shared under CC-BY-SA 4.0 (see `app/data/LICENSE-DATA.txt`). Anyone reusing those data files must keep the credit and the same licence. The app's own code is separate. This is a plain-language summary, not legal advice.
- **Data delay:** FTN charts games within ~48 hours and nflverse refreshes on its own schedule. The app shows "FTN charting through week N". Charters can revise flags later.

## Stat definitions (FTN stats)
- **QB-fault sack:** a play the play-by-play calls a sack *and* FTN flags `is_qb_fault_sack`. Joined to play-by-play on `game_id = nflverse_game_id` and `play_id = nflverse_play_id` (every dropback matched in 2025 and 2026).
- **QB-fault sacks per 100 pass dropbacks:** QB-fault sacks / pass dropbacks. Pass dropbacks = dropbacks minus scrambles and two-point tries (this is the denominator public leaderboards such as Muffed use; Darnold 2026 through wk 12 = 10 / 261 = 3.8). The old "Sacks per 100 dropbacks" stat still uses all dropbacks.
- **Left the pocket:** FTN `is_qb_out_of_pocket`. The funnel splits those plays into throws on the move (first-down rate), scrambles (first-down rate) and sacks out of the pocket.
- FTN fields are only shown for QBs where at least 90% of dropbacks were charted.
- **2026 caveat:** the 2026 QB-fault flag rate is about half the 2025 rate (1.3 vs 2.4 per 100 pass dropbacks, all QBs) and drops in later weeks while out-of-pocket rates match (about 20% both years). It may be incomplete or provisional, so compare QBs within one season and treat season-to-season changes with care.

## Limitations
- **Own-fault sacks and "left the pocket" now come from FTN Data's free charting in nflverse** (see above). Other charted stats (pressure, time to pressure, etc.) are not in the free data. Use paste mode for those.
- Scramble first-down % is based on small samples (often 5–15 scrambles) – the takeaway flags samples under 10.
- Throwaways count as pass attempts; penalties that wipe out a play are not in the data's dropback count the same way as in official stats, so totals can differ slightly from NFL.com.
- Mid-season data covers only the weeks played; the through-week is shown on the chart.
- On a phone the 1080-px chart is shrunk to fit; use **Zoom chart** to read the small labels. Some name labels are hidden when dots crowd each other (the exported image uses the same layout).
- PNG export uses the system font, so the font differs slightly between devices. On iPhone the PNG goes to Safari's Downloads.
- Not tested on a physical iPhone, only Playwright's WebKit.
