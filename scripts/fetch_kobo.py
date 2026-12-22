#!/usr/bin/env python3
"""Fetch daily FRC submissions from KoboToolbox and write the dashboard's data files.

Reads these environment variables (set them as GitHub repository secrets / variables):
  KOBO_TOKEN      your KoboToolbox API key            (secret)
  KOBO_ASSET_UID  the form's asset UID                (secret)
  KOBO_SERVER     e.g. https://kf.kobotoolbox.org     (optional, default global server)

If KOBO_TOKEN or KOBO_ASSET_UID is missing, it writes clearly marked SAMPLE data instead,
so the site can be previewed before Kobo is connected.

Outputs (in --out, default site/data):
  frc.json  everything the dashboard needs
  frc.csv   the same records as a flat table (for Excel / Power BI)

Only the fields listed in config.json are published. Names, phone numbers, GPS and photos
in the Kobo form are never copied to the public site.
"""
import argparse
import csv
import datetime as dt
import json
import os
import re
import random
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
PAGE_SIZE = 1000  # KoboToolbox caps the data endpoint at 1000 records per request


# ---------------------------------------------------------------- helpers
def load_config(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def get_field(sub, name):
    """Return a submission value by question name, ignoring any group prefix (group/question)."""
    if not name:
        return None
    if name in sub:
        return sub[name]
    for key, val in sub.items():
        if key.rsplit("/", 1)[-1] == name:
            return val
    return None


def label(cfg, kind, raw):
    if raw is None or str(raw).strip() == "":
        return ""
    raw = str(raw).strip()
    mapping = cfg.get("labels", {}).get(kind, {})
    if raw in mapping:
        return mapping[raw]
    if raw.lower() in mapping:
        return mapping[raw.lower()]
    # Kobo choice names like "not_working" -> "Not working"; free text is kept as typed
    return raw.replace("_", " ").strip().capitalize() if raw.islower() or "_" in raw else raw


def parse_time(value, tz):
    if not value:
        return None
    s = str(value).strip().replace("Z", "+00:00")
    try:
        t = dt.datetime.fromisoformat(s)
    except ValueError:
        try:
            t = dt.datetime.strptime(s[:19], "%Y-%m-%dT%H:%M:%S")
        except ValueError:
            return None
    if t.tzinfo is None:  # Kobo's _submission_time is UTC without an offset
        t = t.replace(tzinfo=dt.timezone.utc)
    return t.astimezone(tz)


def to_float(value):
    if value is None or str(value).strip() == "":
        return None
    try:
        return round(float(str(value).replace(",", ".")), 2)
    except ValueError:
        return None


def status_of(frc, target):
    if frc is None:
        return "No reading"
    if frc < target["min"]:
        return "Under"
    if frc > target["max"]:
        return "Over"
    return "In range"


# ---------------------------------------------------------------- Kobo
class FormNotFound(Exception):
    pass


def clean_uid(value):
    """Accept a bare UID or a pasted KoboToolbox link (.../#/forms/<UID>/summary)."""
    v = (value or "").strip().strip('"').strip("'")
    m = re.search(r"/forms/([A-Za-z0-9]+)", v) or re.search(r"/assets/([A-Za-z0-9]+)", v)
    return m.group(1) if m else re.sub(r"[^A-Za-z0-9]", "", v)


def clean_server(value):
    v = (value or "").strip() or "https://kf.kobotoolbox.org"
    m = re.match(r"(https?://[^/#?]+)", v if "://" in v else "https://" + v)
    return m.group(1)


def kobo_get(url, token):
    req = urllib.request.Request(url, headers={"Authorization": f"Token {token}", "Accept": "application/json"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                sys.exit(f"KoboToolbox refused the API key (HTTP {e.code}). Check the KOBO_TOKEN secret.")
            if e.code == 404:
                raise FormNotFound()
            err = e
        except urllib.error.URLError as e:
            err = e
        time.sleep(5 * (attempt + 1))
    sys.exit(f"Could not reach KoboToolbox after several tries: {err}")


def fetch_submissions(server, uid, token, since_utc=None):
    """All submissions, or only those since since_utc."""
    # a fixed sort keeps paging stable, so no record is skipped or repeated between pages
    params = {"format": "json", "limit": PAGE_SIZE, "start": 0, "sort": json.dumps({"_id": 1})}
    if since_utc is not None:
        params["query"] = json.dumps({"_submission_time": {"$gte": since_utc.strftime("%Y-%m-%dT%H:%M:%S")}})
    params = urllib.parse.urlencode(params)
    url = f"{server.rstrip('/')}/api/v2/assets/{uid}/data/?{params}"
    out, seen, total = [], set(), None
    while url:
        page = kobo_get(url, token)
        total = page.get("count", total)
        for sub in page.get("results", []):
            if sub.get("_id") in seen:
                continue
            seen.add(sub.get("_id"))
            out.append(sub)
        url = page.get("next")
    if total is not None and total != len(out):
        print(f"Note: KoboToolbox reports {total} submissions; {len(out)} unique were downloaded.")
    return out


def normalise(subs, cfg, tz):
    f = cfg["fields"]
    fault_vals = {v.lower() for v in cfg.get("values", {}).get("chlorinator_fault", [])}
    low_vals = {v.lower() for v in cfg.get("values", {}).get("stock_low", [])}
    exclude = {str(v).strip().lower() for v in cfg.get("exclude_waterpoint_values", [])}
    rows = []
    for s in subs:
        if str(get_field(s, f.get("waterpoint")) or "").strip().lower() in exclude:
            continue  # e.g. settlement recorded as "Other": left out of the dashboard
        t = parse_time(get_field(s, f.get("submitted_at")) or s.get("_submission_time"), tz)
        if t is None:
            continue
        chl_raw = str(get_field(s, f.get("chlorinator")) or "").strip()
        stock_raw = str(get_field(s, f.get("stock")) or "").strip()
        # the day the reading is for (a date question), else the day it was taken/submitted
        day = str(get_field(s, f.get("date")) or "")[:10]
        if not re.match(r"\d{4}-\d{2}-\d{2}$", day):
            day = t.strftime("%Y-%m-%d")
        wp = str(get_field(s, f.get("waterpoint")) or "").strip()
        if wp.lower() == "other":  # "Other" choice: use the typed-in name
            wp = str(get_field(s, f.get("waterpoint_other")) or "").strip() or "Other"
        rows.append({
            "id": s.get("_id"),
            "ts": t.isoformat(timespec="minutes"),
            "date": day,
            "time": t.strftime("%H:%M"),
            "lga": label(cfg, "lga", get_field(s, f.get("lga"))) or "Unknown LGA",
            "ward": label(cfg, "ward", get_field(s, f.get("ward"))),
            "waterpoint": wp or "Unknown",
            "frc": to_float(get_field(s, f.get("frc"))),
            "chlorinator": label(cfg, "chlorinator", chl_raw),
            "fault": chl_raw.lower() in fault_vals,
            "stock": label(cfg, "stock", stock_raw),
            "stock_low": stock_raw.lower() in low_vals,
            "action": label(cfg, "action", get_field(s, f.get("action"))),
        })
    rows.sort(key=lambda r: (r["date"], r["ts"]), reverse=True)
    return rows


# ---------------------------------------------------------------- sample data
def sample_records(tz, days):
    """Clearly fake data so the site can be previewed before Kobo is connected."""
    now = dt.datetime.now(tz)
    rng = random.Random(now.strftime("%Y%m%d"))
    lgas = ["LGA 1", "LGA 2", "LGA 3", "LGA 4"]
    wps = [(l, f"WP-{i + 1}0{k}") for i, l in enumerate(lgas) for k in range(1, 4)]
    rows, n = [], 0
    for d in range(days):
        day = (now - dt.timedelta(days=d)).date()
        for lga, wp in wps:
            if d == 0 and wp in ("WP-103", "WP-403"):
                continue  # not yet reported today
            hour = rng.randint(6, 9) if d else min(now.hour, rng.randint(6, 9))
            t = dt.datetime(day.year, day.month, day.day, hour, rng.randint(0, 59), tzinfo=tz)
            if t > now:
                continue
            fault = rng.random() < 0.05
            frc = 0.0 if fault else round(min(max(rng.gauss(0.72, 0.25), 0.1), 1.8), 1)
            low = rng.random() < 0.1
            action = ("Fault reported to supervisor" if fault else
                      "Calibrated chlorinator" if not 0.5 <= frc <= 1.0 else
                      "Restock requested" if low else "None")
            n += 1
            rows.append({"id": n, "ts": t.isoformat(timespec="minutes"), "date": t.strftime("%Y-%m-%d"),
                         "time": t.strftime("%H:%M"), "lga": lga, "ward": "", "waterpoint": wp, "frc": frc,
                         "chlorinator": "Fault" if fault else "Working", "fault": fault,
                         "stock": "Low" if low else "OK", "stock_low": low, "action": action})
    rows.sort(key=lambda r: r["ts"], reverse=True)
    return rows


# ---------------------------------------------------------------- outputs
def build_registry(rows, today):
    """The list of water points: every settlement that has ever submitted (all time), newest details first."""
    reg = {}
    for r in rows:  # rows are newest first
        k = (r["lga"], r["waterpoint"])
        if k not in reg:
            reg[k] = {"lga": r["lga"], "ward": r.get("ward", ""), "waterpoint": r["waterpoint"], "name": "",
                      "last_date": r["date"], "last_frc": r["frc"], "first_date": r["date"]}
        else:
            reg[k]["first_date"] = min(reg[k]["first_date"], r["date"])
    new_since = (today - dt.timedelta(days=6)).strftime("%Y-%m-%d")
    out = sorted(reg.values(), key=lambda w: (w["lga"], w["waterpoint"]))
    for w in out:
        w["new"] = w["first_date"] >= new_since  # first submitted in the last 7 days
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", default=str(ROOT / "config.json"))
    ap.add_argument("--out", default=str(ROOT / "site" / "data"))
    args = ap.parse_args()

    cfg = load_config(args.config)
    tz = ZoneInfo(cfg.get("timezone", "UTC"))
    days = int(cfg.get("history_days", 30))
    target = cfg.get("frc_target", {"min": 0.5, "max": 1.0})
    token, uid = os.environ.get("KOBO_TOKEN", "").strip(), clean_uid(os.environ.get("KOBO_ASSET_UID", ""))
    server = clean_server(os.environ.get("KOBO_SERVER", ""))

    now = dt.datetime.now(tz)
    if token and uid:
        try:
            subs = fetch_submissions(server, uid, token)  # all time: the water point list comes from every submission
        except FormNotFound:
            sys.exit(f"KoboToolbox accepted the API key but found no form with this KOBO_ASSET_UID "
                     f"({len(uid)} characters) on {server} (HTTP 404). Set the secret to the code after "
                     f"/forms/ in your FRC form's KoboToolbox address, and make sure the form is deployed "
                     f"and owned by (or shared with) the account whose API key you used.")
        all_rows, sample = normalise(subs, cfg, tz), False
        cutoff = (now - dt.timedelta(days=days - 1)).strftime("%Y-%m-%d")
        records = [r for r in all_rows if cutoff <= r["date"] <= now.strftime("%Y-%m-%d")]
        print(f"Fetched {len(subs)} submissions from KoboToolbox (all time); {len(all_rows)} usable after "
              f"leaving out {len(subs) - len(all_rows)} (e.g. settlement recorded as 'Other'); "
              f"{len(records)} in the last {days} days are shown on the dashboard.")
    else:
        all_rows = records = sample_records(tz, min(days, 14))
        sample = True
        print("KOBO_TOKEN / KOBO_ASSET_UID not set: writing SAMPLE data.")

    # water point list: every settlement that has ever submitted, so it follows KoboCollect automatically
    registry = build_registry(all_rows, now)
    quiet = [w for w in registry if w["last_date"] < (now - dt.timedelta(days=days - 1)).strftime("%Y-%m-%d")]
    print(f"Water points (unique settlements in all submissions): {len(registry)}; "
          f"{len(registry) - len(quiet)} reported in the last {days} days.")
    for w in quiet:
        print(f"  last reported {w['last_date']}: {w['lga']} / {w['waterpoint']}")
    counts = {}
    for r in all_rows:
        counts[(r["lga"], r["waterpoint"])] = counts.get((r["lga"], r["waterpoint"]), 0) + 1
    for w in registry:
        print(f"  {w['lga']} / {w['ward']} / {w['waterpoint']}: {counts.get((w['lga'], w['waterpoint']), 0)} readings, "
              f"first {w['first_date']}, last {w['last_date']}")
    for w in registry:
        if w["new"]:
            print(f"  new this week: {w['lga']} / {w['waterpoint']} (first reported {w['first_date']})")

    # parts of the dashboard to show: only questions the form actually has
    f = cfg.get("fields", {})
    has = {k: bool(sample or f.get(k)) for k in ("ward", "chlorinator", "stock", "action")}

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    payload = {
        "title": cfg.get("title", "Daily FRC Monitoring"),
        "organisation": cfg.get("organisation", ""),
        "generated_at": dt.datetime.now(tz).isoformat(timespec="seconds"),
        "timezone": cfg.get("timezone", "UTC"),
        "sample": sample,
        "target": target,
        "history_days": days,
        "has": has,
        "waterpoint_source": "submissions",
        "bands": cfg.get("frc_bands", {}),
        "waterpoints": registry,
        "records": records,
    }
    (out / "frc.json").write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    cols = ["date", "time", "lga", "ward", "waterpoint", "frc", "status", "chlorinator", "stock", "action"]
    cols = [c for c in cols if has.get(c, True)]
    with open(out / "frc.csv", "w", newline="", encoding="utf-8-sig") as fh:
        w = csv.writer(fh)
        w.writerow(cols)
        for r in records:
            st = status_of(r["frc"], target)
            row = dict(r, frc="" if r["frc"] is None else r["frc"], status=cfg.get("frc_bands", {}).get(st, st))
            w.writerow([row[c] for c in cols])
    print(f"Wrote {len(records)} records to {out}/frc.json and frc.csv")


if __name__ == "__main__":
    main()
