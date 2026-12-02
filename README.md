# QB chart maker

Live: https://jtsantos24.github.io/qb-chart-maker/

A free, static web page that draws two social-ready charts for NFL quarterbacks:

1. **Scatter** – every QB above a dropback minimum (default 150), any two stats on the axes (default: average time to throw vs sacks per 100 dropbacks), median crosshair lines, quadrant notes, the chosen QB circled in blue.
2. **Funnel** – one QB's dropbacks split into *stayed and threw*, *scrambled* and *sacked*, with first-down % for throws and scrambles and an auto-written (editable) takeaway.

Both export to PNG (1080×1350 portrait or 1080×1080 square). Titles, subtitles, axis labels, quadrant notes, branch labels and the takeaway are editable. A **Paste my own numbers** mode takes `name,x,y` CSV for the scatter and hand-entered numbers for the funnel, so you can chart stats that aren't in the free data.

Plain HTML/CSS/JS. D3 v7.9.2 is vendored in `vendor/` – no CDN, no build step, no network at runtime. Original styling; no NFL or team logos or marks.

## Run locally

```
python3 -m http.server 8000      # then open http://localhost:8000
```
It also works opened straight from the folder, because the data is shipped as `data/qb-data.js` as well as `data/qb.json`.

## Refresh the data

```
pip install pandas requests
python3 tools/fetch_data.py                       # current year + previous year
python3 tools/fetch_data.py --seasons 2026 2025   # or choose explicitly
```
This downloads from the public nflverse-data GitHub releases and rewrites `data/qb.json` and `data/qb-data.js` (~35 KB):

| Source (release asset) | Used for |
|---|---|
| `pbp/play_by_play_<season>.csv.gz` | dropbacks, sacks, scrambles, pass attempts, first downs, EPA |
| `nextgen_stats/ngs_passing.csv.gz` (season rows, `week == 0`) | `avg_time_to_throw`, avg intended air yards, aggressiveness |
| `players/players.csv` | full player names |

A season with no plays yet is skipped. nflverse refreshes during the season, so re-run weekly. The "data updated" date shown in the app is nflverse's own `timestamp.json` stamp (US Eastern time).

### Stat definitions (regular season only)
- **Dropbacks**: plays with `qb_dropback == 1` (passes, sacks, scrambles).
- **Sacks / sack rate**: sacks ÷ dropbacks × 100. This is *all* sacks, not "own-fault" sacks (see limitations).
- **Scrambles**: `qb_scramble == 1`; **scramble first-down %** uses `first_down_rush`.
- **Pass attempts**: dropbacks that are attempts and not sacks (so sacks + scrambles + attempts = dropbacks); **pass first-down %** uses `first_down_pass`.
- **EPA per dropback**: mean `epa` over his dropbacks.
- **Time to throw**: Next Gen Stats season average; empty for QBs NGS doesn't qualify (they are left off any chart that needs it).

## License and credit
nflverse-data (https://github.com/nflverse/nflverse-data) is published under **Creative Commons Attribution 4.0 (CC BY 4.0)** (shown in the repo's license metadata). Reuse is allowed with attribution, so every chart image and the page carry the credit **"Data: nflverse"**; keep it if you edit the footer. Next Gen Stats figures originate with the NFL and are redistributed by nflverse; check nflverse's data dictionary pages if you plan anything beyond free, non-commercial sharing. This project is not affiliated with the NFL or any team. D3 is ISC-licensed (`vendor/d3-LICENSE.txt`).

## Limitations
- **"Own-fault" sacks and "left the pocket" are not in free data** – they come from paid charting services. The free charts use all sacks and scrambles instead, and the labels say so. Use paste mode for charted stats.
- Scramble first-down % is based on small samples (often 5–15 scrambles) – the takeaway flags samples under 10.
- Throwaways count as pass attempts; penalties that wipe out a play are not in the data's dropback count the same way as in official stats, so totals can differ slightly from NFL.com.
- Mid-season data covers only the weeks played; the through-week is shown on the chart.
- On a phone the chart is slightly wider than the screen so names stay readable; swipe to pan, or use **Zoom chart**. Some name labels are hidden when dots crowd each other (the exported image uses the same layout).
- PNG export uses the system font, so the font differs slightly between devices. On iPhone the PNG goes to Safari's Downloads.
- Not tested on a physical iPhone, only Playwright's WebKit.
