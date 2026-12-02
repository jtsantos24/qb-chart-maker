#!/usr/bin/env python3
"""Download free nflverse public data and write compact per-QB season stats.

Sources (all nflverse-data GitHub releases, CC-BY 4.0):
  pbp/play_by_play_<season>.csv.gz   play-by-play (dropbacks, sacks, scrambles, first downs, EPA)
  nextgen_stats/ngs_passing.csv.gz   Next Gen Stats passing, season rows (week 0) -> avg_time_to_throw
  players/players.csv                gsis_id -> full display name

Usage:  python3 tools/fetch_data.py [--seasons 2026 2025] [--min-dropbacks 10]
Needs:  python3, pandas, requests.   Regular season only.
"""
import argparse, io, json, os, sys, datetime
import requests
import pandas as pd

BASE = "https://github.com/nflverse/nflverse-data/releases/download"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Workspace layout keeps data under app/; the GitHub Pages repo has app files at the root.
OUT = os.path.join(ROOT, "app", "data") if os.path.isdir(os.path.join(ROOT, "app")) else os.path.join(ROOT, "data")

PBP_COLS = ["season", "season_type", "week", "id", "name", "qb_dropback", "qb_scramble", "sack",
            "pass_attempt", "first_down_pass", "first_down_rush", "epa", "play_type"]


def get(url, retries=3):
    for i in range(retries):
        r = requests.get(url, timeout=300)
        if r.status_code == 200:
            return r.content
        if r.status_code == 404:
            return None
    r.raise_for_status()


def timestamp(tag):
    b = get(f"{BASE}/{tag}/timestamp.json")
    return json.loads(b)["last_updated"] if b else None


def pct(a, b):
    return round(100.0 * a / b, 1) if b else None


def season_table(season, names, ngs, min_db):
    raw = get(f"{BASE}/pbp/play_by_play_{season}.csv.gz")
    if raw is None:
        return None
    d = pd.read_csv(io.BytesIO(raw), compression="gzip", usecols=PBP_COLS, low_memory=False)
    d = d[(d.season_type == "REG") & (d.qb_dropback == 1) & d.id.notna() & d.epa.notna()]
    d = d[d.play_type.isin(["pass", "run"])]
    if d.empty:
        return None
    through = int(d.week.max())
    qbs = []
    for gid, g in d.groupby("id"):
        db = len(g)
        if db < min_db:
            continue
        sacks = int((g.sack == 1).sum())
        scr = g[g.qb_scramble == 1]
        thr = g[(g.pass_attempt == 1) & (g.sack != 1)]  # nflverse flags sacks as pass_attempt=1; exclude them
        n = ngs.get(gid, {})
        qbs.append({
            "id": gid,
            "name": names.get(gid) or g.name.iloc[0],
            "dropbacks": db,
            "sacks": sacks,
            "sack_rate": round(100.0 * sacks / db, 2),
            "scrambles": len(scr),
            "scramble_rate": round(100.0 * len(scr) / db, 2),
            "scramble_fd": int(scr.first_down_rush.fillna(0).sum()),
            "scramble_fd_pct": pct(scr.first_down_rush.fillna(0).sum(), len(scr)),
            "pass_att": len(thr),
            "pass_fd": int(thr.first_down_pass.fillna(0).sum()),
            "pass_fd_pct": pct(thr.first_down_pass.fillna(0).sum(), len(thr)),
            "epa_db": round(float(g.epa.mean()), 3),
            "ttt": round(n["ttt"], 2) if n.get("ttt") == n.get("ttt") and n.get("ttt") else None,
            "air_yds": round(n["air"], 1) if n.get("air") == n.get("air") and n.get("air") else None,
            "aggr": round(n["aggr"], 1) if n.get("aggr") == n.get("aggr") and n.get("aggr") else None,
        })
    qbs.sort(key=lambda q: -q["dropbacks"])
    return {"through_week": through, "qbs": qbs}


def main():
    ap = argparse.ArgumentParser()
    now = datetime.date.today().year
    ap.add_argument("--seasons", nargs="+", type=int, default=[now, now - 1])
    ap.add_argument("--min-dropbacks", type=int, default=10, help="store QBs with at least this many dropbacks (UI filter default is 150)")
    a = ap.parse_args()

    names_raw = get(f"{BASE}/players/players.csv")
    pl = pd.read_csv(io.BytesIO(names_raw), usecols=["gsis_id", "display_name"], low_memory=False)
    names = dict(zip(pl.gsis_id, pl.display_name))

    ngs_raw = get(f"{BASE}/nextgen_stats/ngs_passing.csv.gz")
    ngs_all = pd.read_csv(io.BytesIO(ngs_raw), compression="gzip", low_memory=False)
    ngs_all = ngs_all[(ngs_all.season_type == "REG") & (ngs_all.week == 0)]

    out = {"seasons": {}}
    for s in a.seasons:
        n = ngs_all[ngs_all.season == s]
        ngs = {r.player_gsis_id: {"ttt": r.avg_time_to_throw, "air": r.avg_intended_air_yards, "aggr": r.aggressiveness}
               for r in n.itertuples()}
        t = season_table(s, names, ngs, a.min_dropbacks)
        if t is None:
            print(f"season {s}: no data yet, skipped", file=sys.stderr)
            continue
        out["seasons"][str(s)] = t
        print(f"season {s}: {len(t['qbs'])} QBs through week {t['through_week']}")

    if not out["seasons"]:
        sys.exit("no seasons downloaded")
    out["latest"] = max(out["seasons"], key=int)
    out["data_date"] = timestamp("pbp")  # nflverse's own last-updated stamp (US Eastern)
    out["ngs_date"] = timestamp("nextgen_stats")
    out["fetched"] = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
    out["credit"] = "Data: nflverse (CC-BY 4.0) - github.com/nflverse/nflverse-data"
    os.makedirs(OUT, exist_ok=True)
    txt = json.dumps(out, separators=(",", ":"))
    with open(os.path.join(OUT, "qb.json"), "w") as f:
        f.write(txt)
    # same data as a script so the app also works when opened from a plain folder (file://)
    with open(os.path.join(OUT, "qb-data.js"), "w") as f:
        f.write("window.QB_DATA=" + txt + ";\n")
    print("wrote", os.path.normpath(os.path.join(OUT, "qb.json")), len(txt) // 1024, "KB")


if __name__ == "__main__":
    main()
