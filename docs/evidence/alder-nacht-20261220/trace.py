"""Read-only live observation trace for Alder's night round (Golf 1 baseline).

Samples the public API every 45 seconds and appends one compact JSON line to
trace.jsonl next to this file. No writes to the live site or database.
"""
import json
import pathlib
import time
import urllib.request
from datetime import datetime, timezone

BASE = "https://alder.tovie.it.com"
OUT = pathlib.Path(__file__).with_name("trace.jsonl")
STOP = pathlib.Path(__file__).with_name("trace.stop")


def get(path, timeout=12):
    req = urllib.request.Request(BASE + path, headers={"user-agent": "alder-night-trace/1"})
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return json.loads(res.read().decode("utf-8"))


def main():
    while not STOP.exists():
        ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        row = {"at": ts}
        try:
            now = get("/api/v1/now")
            doing = now.get("doing") or {}
            row["action"] = doing.get("action")
            row["label"] = doing.get("label")
            row["location"] = doing.get("location")
            row["mode"] = doing.get("mode")
            row["thought"] = now.get("thought")
            row["speech"] = now.get("speech")
            row["needs"] = now.get("needs")
            row["need_meta"] = now.get("need_meta")
            tempo = now.get("tempo") or {}
            row["tempo"] = tempo.get("profile")
            row["actions_last_hour"] = tempo.get("actions_last_hour")
            row["rest_due"] = tempo.get("rest_due")
            focus = now.get("focus")
            row["focus"] = focus.get("action") if isinstance(focus, dict) else focus
            world = now.get("world") or {}
            row["world_day"] = world.get("day")
            row["world_minute"] = world.get("minute")
        except Exception as exc:  # keep sampling even when one call fails
            row["now_error"] = str(exc)[:180]
        try:
            mri = get("/api/v1/brain/mri")
            parts = mri.get("memory_partitions") or []
            row["mri"] = {
                "mind_fullness": mri.get("mind_fullness"),
                "evictions": mri.get("evictions"),
                "partitions": [
                    {"kind": p.get("kind"), "count": p.get("count"), "limit": p.get("limit")}
                    for p in parts
                    if isinstance(p, dict)
                ],
            }
        except Exception as exc:
            row["mri_error"] = str(exc)[:180]
        with OUT.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(row, separators=(",", ":")) + "\n")
        time.sleep(45)


if __name__ == "__main__":
    main()
