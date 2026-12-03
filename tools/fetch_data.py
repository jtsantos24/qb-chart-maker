#!/usr/bin/env python3
"""Download free nflverse public data and write compact per-QB season stats.

Sources (all nflverse-data GitHub releases):
  pbp/play_by_play_<season>.csv.gz   play-by-play (dropbacks, sacks, scrambles, first downs, EPA)   CC-BY 4.0
  nextgen_stats/ngs_passing.csv.gz   Next Gen Stats passing, season rows (week 0) -> avg_time_to_throw
  players/players.csv                gsis_id -> full display name
  ftn_charting/ftn_charting_<season>.csv   FTN Data manual play charting (QB-fault sack, out of pocket),
                                     joined to pbp on game_id=nflverse_game_id and play_id=nflverse_play_id.
                                     CC-BY-SA 4.0, attribution "FTN Data via nflverse" (see README / data/LICENSE-DATA.txt)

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
            "pass_attempt", "first_down_pass", "first_down_rush", "epa", "play_type", "game_id", "play_id", "two_point_attempt"]
FTN_COLS = ["nflverse_game_id", "nflverse_play_id", "is_qb_out_of_pocket", "is_qb_fault_sack"]
TRUE = [True, "TRUE", "True", "true"]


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
    d["pdb"] = (d.qb_scramble != 1) & (d.two_point_attempt != 1)   # "pass dropbacks": excl. scrambles and 2-pt tries
    # --- FTN Data charting (optional): left join on game + play id ---
    fraw = get(f"{BASE}/ftn_charting/ftn_charting_{season}.csv")
    ftn_through = None
    if fraw is not None:
        f = pd.read_csv(io.BytesIO(fraw), usecols=FTN_COLS + ["week"], low_memory=False)
        f = f.drop_duplicates(["nflverse_game_id", "nflverse_play_id"])
        d = d.merge(f[FTN_COLS], left_on=["game_id", "play_id"], right_on=["nflverse_game_id", "nflverse_play_id"], how="left")
        d["ftn"] = d.nflverse_play_id.notna()
        d["oop"] = d.is_qb_out_of_pocket.isin(TRUE)
        # a "QB-fault sack" only counts on plays the play-by-play also calls a sack
        d["fault"] = d.is_qb_fault_sack.isin(TRUE) & (d.sack == 1)
        ftn_through = int(d[d.ftn].week.max()) if d.ftn.any() else None
    else:
        d["ftn"] = False; d["oop"] = False; d["fault"] = False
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
        ftn_ok = bool(g.ftn.mean() >= 0.9)   # only trust FTN fields when (nearly) every dropback was charted
        row_ftn = {"fault_sacks": None, "pass_dropbacks": None, "fault_sack_rate": None, "oop": None, "oop_rate": None, "oop_throws": None,
                   "oop_throw_fd": None, "oop_scrambles": None, "oop_scramble_fd": None, "oop_sacks": None}
        if ftn_ok:
            o = g[g.oop]
            othr = o[(o.pass_attempt == 1) & (o.sack != 1)]
            oscr = o[o.qb_scramble == 1]
            fs = int(g.fault.sum()); pdb = int(g.pdb.sum())
            row_ftn = {"fault_sacks": fs, "pass_dropbacks": pdb, "fault_sack_rate": round(100.0 * fs / pdb, 2) if pdb else None,
                       "oop": len(o), "oop_rate": round(100.0 * len(o) / db, 2),
                       "oop_throws": len(othr), "oop_throw_fd": int(othr.first_down_pass.fillna(0).sum()),
                       "oop_scrambles": len(oscr), "oop_scramble_fd": int(oscr.first_down_rush.fillna(0).sum()),
                       "oop_sacks": int((o.sack == 1).sum())}
        qbs.append({**row_ftn,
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
    out = {"through_week": through, "qbs": qbs, "ftn_through_week": ftn_through}
    if ftn_through:
        c = d[d.ftn]
        out["ftn_league"] = {"dropbacks": len(c), "pass_dropbacks": int(c.pdb.sum()), "fault_sacks": int(c.fault.sum()),
                             "fault_sack_rate": round(100.0 * c.fault.sum() / c.pdb.sum(), 2),
                             "oop": int(c.oop.sum()), "oop_rate": round(100.0 * c.oop.sum() / len(c), 2)}
    return out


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
        print(f"season {s}: {len(t['qbs'])} QBs through week {t['through_week']} (FTN through week {t['ftn_through_week']}) league {t.get('ftn_league')}")

    if not out["seasons"]:
        sys.exit("no seasons downloaded")
    out["latest"] = max(out["seasons"], key=int)
    out["data_date"] = timestamp("pbp")  # nflverse's own last-updated stamp (US Eastern)
    out["ngs_date"] = timestamp("nextgen_stats")
    out["fetched"] = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
    out["ftn_date"] = timestamp("ftn_charting")
    out["credit"] = "Data: nflverse (CC-BY 4.0) - github.com/nflverse/nflverse-data"
    out["credit_ftn"] = "QB-fault sacks and left-the-pocket: FTN Data via nflverse (CC-BY-SA 4.0)"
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
