#!/usr/bin/env python3
"""TRELLIS healthcheck voor DESKTOP-9GPI2BJ: item-forge worker, ComfyUI, watcher en queue.

Controleert:
  * item-forge worker-proces + statusbestand (state, laatste job, laatste levering)
  * ComfyUI (poort 8188) en de aanwezigheidswatcher: primair game_watcher.py
    in de WacOS-telemetriedienst (wacos-telemetrie.py), anders de standalone
    game_watcher.py
  * pauze-vlag (ComfyUI draait alleen als Merlijn afwezig is)
  * live queue via GET /api/v1/trellis/jobs (Bearer TRELLIS_WORKER_TOKEN)
  * HTTP-status van het laatst geleverde item-model en de preview
  * open Maker-verzoeken via GET /api/v1/wants

Met --guard start hij een gestopte worker, de WacOS-telemetrie of (als die
ontbreekt) de standalone watcher opnieuw (verborgen).
Schrijft %LOCALAPPDATA%/AldersHollow/trellis-health.json en een regel per run naar
%LOCALAPPDATA%/AldersHollow/trellis-health.log.
Exitcode: 0 = ok, 1 = waarschuwing, 2 = fout.
"""

from __future__ import annotations

import argparse
import datetime
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

try:
    import psutil
except Exception:  # noqa: BLE001 - healthcheck mag zonder psutil nog steeds de API zien
    psutil = None

REPO = Path(__file__).resolve().parents[2]
COMFY = "http://127.0.0.1:8188"
TRELLIS_LOGS = Path(r"D:\trellis2\logs")
PAUSE_FILE = TRELLIS_LOGS / "comfyui-pause.flag"
STATUS_FILE = TRELLIS_LOGS / "item-forge-status.json"
WATCHER_LOG = TRELLIS_LOGS / "game-watcher.log"
LOCAL = Path(os.environ.get("LOCALAPPDATA", r"C:\Users\TovieIT\AppData\Local")) / "AldersHollow"
WORKER_LOG = LOCAL / "item-forge-worker.log"
HEALTH_JSON = LOCAL / "trellis-health.json"
HEALTH_LOG = LOCAL / "trellis-health.log"
APPDATA = os.environ.get("APPDATA", r"C:\Users\TovieIT\AppData\Roaming")
WORKER_LAUNCHER = Path(APPDATA) / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Startup" / "AldersHollowItemForge.vbs"
WATCHER_LAUNCHER = LOCAL / "trellis-presence-watcher.vbs"
WACOS_BIN = LOCAL.parent / "Programs" / "WacOS" / "bin"
WACOS_TELEMETRY = WACOS_BIN / "wacos-telemetrie.py"
WACOS_STATUS = WACOS_BIN / "telemetria.json"
WACOS_TELEMETRY_MARK = "wacos-telemetrie.py"
WACOS_PY = Path(r"D:\trellis2\venv\Scripts\python.exe")


def now_iso() -> str:
    return datetime.datetime.now().astimezone().isoformat(timespec="seconds")


def worker_token() -> str:
    token = (os.environ.get("TRELLIS_WORKER_TOKEN") or "").strip()
    if token:
        return token
    try:
        import winreg

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as key:
            value, _ = winreg.QueryValueEx(key, "TRELLIS_WORKER_TOKEN")
            return str(value).strip()
    except Exception:  # noqa: BLE001
        return ""


def api_base() -> str:
    return (os.environ.get("ALDER_API_BASE") or "https://alder.tovie.it.com").strip().rstrip("/")


def http_json(url: str, token: str = "", timeout: float = 15.0) -> Any:
    headers = {"Accept": "application/json", "User-Agent": "alder-trellis-health/1"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"HTTP {exc.code} voor {url}") from exc
    except Exception as exc:  # noqa: BLE001
        raise RuntimeError(f"{type(exc).__name__}: {exc} ({url})") from exc


def asset_http(url: str) -> int | None:
    """Kleine Range-GET: geeft de HTTP-status van een live asset (200/206 = geleverd)."""
    request = urllib.request.Request(url, headers={"Range": "bytes=0-15", "User-Agent": "alder-trellis-health/1"})
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            response.read(16)
            return int(response.status)
    except urllib.error.HTTPError as exc:
        return int(exc.code)
    except Exception:  # noqa: BLE001
        return None


def comfy_reachable() -> bool:
    try:
        http_json(f"{COMFY}/system_stats", timeout=5)
        return True
    except Exception:  # noqa: BLE001
        return False


def comfy_booting() -> bool:
    """ComfyUI is aan het opstarten: de starter (trellis.py server) of main.py leeft."""
    if psutil is None:
        return False
    for proc in psutil.process_iter(["pid", "name", "cmdline"]):
        try:
            name = (proc.info.get("name") or "").lower()
            if not name.startswith("python"):
                continue
            cmd = " ".join(proc.info.get("cmdline") or [])
            if "trellis.py server" in cmd or ("main.py" in cmd and "--port 8188" in cmd):
                return True
        except (psutil.Error, OSError):
            continue
    return False


def matching_pids(pattern: str) -> list[int]:
    if psutil is None:
        return []
    pids: list[int] = []
    for proc in psutil.process_iter(["pid", "name", "cmdline"]):
        try:
            name = (proc.info.get("name") or "").lower()
            if not name.startswith("python"):
                continue
            cmd = " ".join(proc.info.get("cmdline") or [])
            if pattern.lower() in cmd.lower():
                pids.append(int(proc.info["pid"]))
        except (psutil.Error, OSError):
            continue
    return pids


def file_age(path: Path) -> int | None:
    try:
        return max(0, int(time.time() - path.stat().st_mtime))
    except OSError:
        return None


def read_json(path: Path) -> dict[str, Any]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:  # noqa: BLE001
        return {}


def launch_hidden(vbs: Path) -> bool:
    if not vbs.exists():
        return False
    try:
        subprocess.Popen(
            ["wscript.exe", "//B", "//Nologo", str(vbs)],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        return True
    except OSError:
        return False


def watcher_info() -> dict[str, Any]:
    standalone = matching_pids("game_watcher.py")
    wacos = matching_pids(WACOS_TELEMETRY_MARK)
    wacos_status = read_json(WACOS_STATUS)
    daemon = wacos_status.get("daemon") if isinstance(wacos_status.get("daemon"), dict) else {}
    idle = wacos_status.get("idle") if isinstance(wacos_status.get("idle"), dict) else {}
    updated_ms = daemon.get("updated_at")
    status_age = max(0, int(time.time() - float(updated_ms) / 1000.0)) if updated_ms else None
    return {
        "pids": standalone,
        "provider": "standalone" if standalone else ("wacos-telemetrie" if wacos else None),
        "wacos_pids": wacos,
        "wacos_state": idle.get("state"),
        "wacos_idle_s": idle.get("idle_s"),
        "wacos_status_age_s": status_age,
        "log_age_s": file_age(WATCHER_LOG),
    }


def launch_wacos_telemetrie() -> bool:
    """Start de WacOS-telemetriedienst (draait game_watcher in-process) en controleer dat hij leeft."""
    if not (WACOS_TELEMETRY.exists() and WACOS_PY.exists()):
        return False
    try:
        flags = (
            getattr(subprocess, "CREATE_NO_WINDOW", 0)
            | getattr(subprocess, "DETACHED_PROCESS", 0)
            | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        )
        subprocess.Popen(
            [str(WACOS_PY), str(WACOS_TELEMETRY)],
            cwd=str(WACOS_TELEMETRY.parent),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=flags,
            close_fds=True,
        )
    except OSError:
        return False
    for _ in range(10):
        time.sleep(1)
        if matching_pids(WACOS_TELEMETRY_MARK):
            return True
    return False


def collect(queue_limit: int = 200) -> dict[str, Any]:
    base = api_base()
    token = worker_token()
    paused = PAUSE_FILE.exists()
    pause_text = ""
    if paused:
        try:
            pause_text = PAUSE_FILE.read_text(encoding="utf-8", errors="replace").strip()[:120]
        except OSError:
            pause_text = ""
    status = read_json(STATUS_FILE)
    comfy_up = comfy_reachable()
    result: dict[str, Any] = {
        "at": now_iso(),
        "api_base": base,
        "worker": {
            "pids": matching_pids("item-forge-worker.py"),
            "state": status.get("state"),
            "job_id": status.get("job_id"),
            "job_slug": status.get("job_slug"),
            "status_age_s": int(time.time() - float(status["updated_at"])) if status.get("updated_at") else None,
            "last_completed_job": status.get("last_completed_job"),
            "last_completed_slug": status.get("last_completed_slug"),
            "last_completed_age_s": int(time.time() - float(status["last_completed_at"])) if status.get("last_completed_at") else None,
            "last_error": status.get("last_error"),
            "log_age_s": file_age(WORKER_LOG),
        },
        "watcher": watcher_info(),
        "comfy": {"reachable": comfy_up, "booting": (not comfy_up) and comfy_booting()},
        "paused": {"active": paused, "text": pause_text},
        "queue": {"ok": False, "error": None, "counts": {}, "claimed": [], "failed": [], "oldest_queued_id": None},
        "last_delivery": None,
        "wants": {"pending": None, "error": None},
    }
    if not token:
        result["queue"]["error"] = "TRELLIS_WORKER_TOKEN ontbreekt (gebruikersvariabele)"
    else:
        try:
            payload = http_json(f"{base}/api/v1/trellis/jobs?limit={queue_limit}", token)
            jobs = payload.get("jobs") or []
            counts = payload.get("counts") or {}
            queued = sorted((j for j in jobs if j.get("status") == "queued"), key=lambda j: int(j.get("id", 0)))
            claimed = sorted((j for j in jobs if j.get("status") in ("claimed", "processing")), key=lambda j: int(j.get("id", 0)))
            failed = sorted((j for j in jobs if j.get("status") == "failed"), key=lambda j: int(j.get("id", 0)))
            completed = [j for j in jobs if j.get("status") == "completed"]
            completed.sort(key=lambda j: str(j.get("completed_at") or ""), reverse=True)
            result["queue"].update(
                {
                    "ok": True,
                    "counts": counts,
                    "claimed": [{"id": j.get("id"), "slug": j.get("target_slug"), "claimed_by": j.get("claimed_by")} for j in claimed],
                    "failed": [{"id": j.get("id"), "slug": j.get("target_slug")} for j in failed],
                    "oldest_queued_id": queued[0].get("id") if queued else None,
                    "oldest_queued_slug": queued[0].get("target_slug") if queued else None,
                    "queued": len(queued),
                }
            )
            if completed:
                last = completed[0]
                delivery: dict[str, Any] = {
                    "job_id": last.get("id"),
                    "slug": last.get("target_slug"),
                    "completed_at": last.get("completed_at"),
                    "glb_path": last.get("glb_path"),
                    "photo_path": last.get("photo_path"),
                    "glb_http": None,
                    "photo_http": None,
                }
                if delivery["glb_path"]:
                    delivery["glb_http"] = asset_http(base + str(delivery["glb_path"]))
                if delivery["photo_path"]:
                    delivery["photo_http"] = asset_http(base + str(delivery["photo_path"]))
                result["last_delivery"] = delivery
        except Exception as exc:  # noqa: BLE001
            result["queue"]["error"] = str(exc)
    try:
        wants = http_json(f"{base}/api/v1/wants")
        result["wants"]["pending"] = wants.get("pending_count")
    except Exception as exc:  # noqa: BLE001
        result["wants"]["error"] = str(exc)
    return result


def evaluate(data: dict[str, Any]) -> tuple[str, list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    worker = data["worker"]
    paused = data["paused"]["active"]
    comfy_up = data["comfy"]["reachable"]
    booting = bool(data["comfy"].get("booting"))
    queue = data["queue"]

    if not worker["pids"]:
        errors.append("item-forge worker draait niet")
    elif worker["state"] == "fatal":
        errors.append(f"worker staat op fatal: {worker.get('last_error')}")
    elif worker["status_age_s"] is not None and worker["status_age_s"] > 180 and worker["state"] in ("idle", "paused", "comfy-down"):
        warnings.append(f"worker-status is {worker['status_age_s']}s oud (worker hangt?)")
    watcher = data["watcher"]
    stuck_watcher = False
    if not watcher["pids"] and not watcher.get("wacos_pids"):
        errors.append("aanwezigheidswatcher draait niet (game_watcher.py of WacOS-telemetrie)")
    else:
        if watcher["pids"] and watcher.get("wacos_pids"):
            warnings.append("twee watchers actief (standalone game_watcher + WacOS-telemetrie); houd er één aan")
        if watcher.get("provider") == "wacos-telemetrie" and not booting:
            if watcher.get("wacos_status_age_s") is not None and watcher["wacos_status_age_s"] > 180:
                warnings.append(f"WacOS-telemetrie-status is {watcher['wacos_status_age_s']}s oud")
            if paused and not comfy_up and int(watcher.get("wacos_idle_s") or 0) >= 180 and int(queue.get("queued") or 0) > 0:
                stuck_watcher = True
                warnings.append("pauze-vlag actief terwijl WacOS-telemetrie IDLE meldt; game_watcher kan vastzitten")
    if not paused and not comfy_up and not booting:
        errors.append("ComfyUI is niet bereikbaar terwijl de pauze-vlag niet actief is")
    if not queue["ok"]:
        errors.append(f"queue niet leesbaar: {queue.get('error')}")
    else:
        if queue.get("claimed"):
            active_job = worker.get("job_id") if worker.get("state") in ("forging", "waiting-comfy") else None
            stuck = [c for c in queue["claimed"] if c.get("id") != active_job]
            if stuck:
                warnings.append("jobs staan op claimed zonder actieve forge: " + ", ".join(f"#{c['id']} {c['slug']}" for c in stuck))
        if queue.get("failed"):
            warnings.append("mislukte jobs wachten op requeue: " + ", ".join(f"#{f['id']} {f['slug']}" for f in queue["failed"]))
        if paused and int(queue.get("queued") or 0) > 0 and not booting and not stuck_watcher:
            warnings.append(f"gepauzeerd (Merlijn actief): {queue.get('queued')} jobs wachten")
        delivery = data.get("last_delivery") or {}
        if delivery and delivery.get("glb_path") and delivery.get("glb_http") not in (200, 206):
            errors.append(f"laatste model {delivery.get('slug')} geeft HTTP {delivery.get('glb_http')}")
        if delivery and delivery.get("photo_path") and delivery.get("photo_http") not in (200, 206):
            errors.append(f"laatste preview {delivery.get('slug')} geeft HTTP {delivery.get('photo_http')}")
    if data["wants"].get("pending"):
        warnings.append(f"{data['wants']['pending']} Maker-verzoek(en) open")
    if errors:
        return "error", errors, warnings
    if warnings:
        return "warn", errors, warnings
    return "ok", errors, warnings


def summary_line(data: dict[str, Any], status: str, errors: list[str], warnings: list[str]) -> str:
    worker = data["worker"]
    queue = data["queue"]
    delivery = data.get("last_delivery") or {}
    parts = [
        f"TRELLIS health {data['at']}: {status}",
        f"worker={'aan' if worker['pids'] else 'UIT'} ({worker.get('state') or '-'}"
        + (f" job {worker['job_id']} {worker.get('job_slug') or ''}".rstrip() if worker.get("job_id") else "")
        + ")",
        "watcher=" + {"standalone": "aan (standalone)", "wacos-telemetrie": "aan (WacOS)"}.get(str(data["watcher"].get("provider")), "UIT"),
        f"ComfyUI={'aan' if data['comfy']['reachable'] else 'uit'}",
        f"pauze={'ja' if data['paused']['active'] else 'nee'}",
    ]
    if queue["ok"]:
        counts = queue.get("counts") or {}
        parts.append(
            "queue="
            + f"{counts.get('queued', 0)} queued, {counts.get('claimed', 0)} claimed, {counts.get('failed', 0)} failed, {counts.get('completed', 0)} klaar"
        )
    else:
        parts.append("queue=niet leesbaar")
    if delivery:
        parts.append(
            f"laatst=job {delivery.get('job_id')} {delivery.get('slug')} om {delivery.get('completed_at')} (GLB HTTP {delivery.get('glb_http')})"
        )
    if data["wants"].get("pending") is not None:
        parts.append(f"Maker-verzoeken open={data['wants']['pending']}")
    if errors:
        parts.append("FOUT: " + "; ".join(errors))
    if warnings:
        parts.append("LET OP: " + "; ".join(warnings))
    return " | ".join(parts)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="TRELLIS healthcheck en guard")
    parser.add_argument("--guard", action="store_true", help="start een gestopte worker of watcher opnieuw")
    parser.add_argument("--quiet", action="store_true", help="geen samenvatting op stdout")
    args = parser.parse_args(argv)

    actions: list[str] = []
    data = collect()
    if args.guard:
        if not data["worker"]["pids"]:
            if launch_hidden(WORKER_LAUNCHER):
                actions.append("worker opnieuw gestart")
                time.sleep(3)
            else:
                actions.append(f"worker niet gestart: launcher ontbreekt ({WORKER_LAUNCHER})")
        if not data["watcher"]["pids"] and not data["watcher"].get("wacos_pids"):
            if launch_wacos_telemetrie():
                actions.append("WacOS-telemetrie (met game_watcher) opnieuw gestart")
                time.sleep(2)
            elif launch_hidden(WATCHER_LAUNCHER):
                actions.append("watcher (standalone) opnieuw gestart")
                time.sleep(3)
            else:
                actions.append(f"watcher niet gestart: WacOS-telemetrie en launcher ontbreken ({WATCHER_LAUNCHER})")
        if actions:
            data = collect()
    status, errors, warnings = evaluate(data)
    line = summary_line(data, status, errors, warnings)
    if actions:
        line += " | guard: " + "; ".join(actions)
    data["status"] = status
    data["errors"] = errors
    data["warnings"] = warnings
    data["guard_actions"] = actions
    data["message"] = line
    try:
        HEALTH_JSON.parent.mkdir(parents=True, exist_ok=True)
        tmp = HEALTH_JSON.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        os.replace(tmp, HEALTH_JSON)
        with open(HEALTH_LOG, "a", encoding="utf-8") as handle:
            handle.write(line + "\n")
    except OSError:
        pass
    if not args.quiet:
        print(line)
    return 0 if status == "ok" else (1 if status == "warn" else 2)


if __name__ == "__main__":
    raise SystemExit(main())
