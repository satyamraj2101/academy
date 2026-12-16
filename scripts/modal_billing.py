#!/usr/bin/env python3
"""Reads one Modal workspace's real spend this month with `modal billing report` and prints one JSON object. Read-only.

The workspace is chosen by the MODAL_TOKEN_ID / MODAL_TOKEN_SECRET in the environment (the workflow sets them from the site, masked). Nothing here prints a token.

Modal's report returns only full intervals and refuses an hourly range of more than 7 days, so the month is read in two parts: the daily report from the 1st up to
today 00:00 UTC, and the hourly report for today. Together they are the month so far, to the most recent hour Modal has. It is cost before credits are applied.

Output: {"status": "ok" | "refused" | "error", "message": str, "periodStart": "YYYY-MM-DD", "apps": {"<app name>": usd}, "lastInterval": "ISO time" | null}
"""
import datetime
import json
import subprocess
import sys


def run_report(args):
    cmd = [sys.executable, "-X", "utf8", "-W", "ignore", "-m", "modal", "billing", "report", *args, "--json"]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=240)
    return r.returncode, r.stdout, (r.stderr or "")


def classify(stderr):
    """Plain words for why Modal would not give the report. The text of Modal's own error is passed along (it holds no secrets)."""
    s = stderr.lower()
    if any(k in s for k in ("not available", "not enabled", "enterprise", "team plan", "upgrade", "permission", "not authorized", "unauthorized", "forbidden", "plan")):
        return "refused", "Modal does not give the billing report to this workspace's plan or token. Its spend stays an estimate."
    if "token" in s and ("invalid" in s or "expired" in s or "authentication" in s):
        return "error", "Modal refused the token. Store a new one."
    return "error", "Modal's billing report could not be read."


def aggregate(chunks):
    """chunks: lists of report rows. Returns ({app: usd}, last interval start)."""
    apps, last = {}, None
    for rows in chunks:
        for row in rows:
            try:
                cost = float(row.get("cost", 0))
            except (TypeError, ValueError):
                continue
            name = str(row.get("description") or "other")[:60]
            apps[name] = apps.get(name, 0.0) + cost
            t = row.get("interval_start")
            if t and (last is None or str(t) > last):
                last = str(t)
    return {k: round(v, 6) for k, v in apps.items()}, last


def main():
    now = datetime.datetime.now(datetime.timezone.utc)
    first = now.replace(day=1).strftime("%Y-%m-%d")
    today = now.strftime("%Y-%m-%d")
    chunks = []
    if first != today:                         # on the 1st there is no full day yet
        code, out, err = run_report(["--start", first, "--end", today])
        if code != 0:
            status, message = classify(err)
            print(json.dumps({"status": status, "message": message, "periodStart": first, "apps": {}, "lastInterval": None}))
            return
        chunks.append(json.loads(out or "[]"))
    code, out, err = run_report(["--for", "today", "-r", "h"])
    if code == 0:
        chunks.append(json.loads(out or "[]"))
    elif not chunks:
        status, message = classify(err)
        print(json.dumps({"status": status, "message": message, "periodStart": first, "apps": {}, "lastInterval": None}))
        return
    apps, last = aggregate(chunks)
    print(json.dumps({"status": "ok", "message": "", "periodStart": first, "apps": apps, "lastInterval": last}))


if __name__ == "__main__":
    try:
        main()
    except Exception as e:                      # never leave the workflow without an answer
        print(json.dumps({"status": "error", "message": "The spend report could not be read.", "periodStart": "", "apps": {}, "lastInterval": None}))
