#!/usr/bin/env python3
"""Alder's Hollow - ontdek de Raspberry Pi en zijn inference-server.

Gebruik:
  PI_SSH_PASSWORD='...' python scripts/pi-discovery.py --host aipi --scan
  python scripts/pi-discovery.py --host aipi --probe-only --json

Het wachtwoord wordt NOOIT hardcoded of geprint. Geef het mee via de omgeving
(PI_SSH_PASSWORD) of via --password-env met de naam van een env-variabele.
Paramiko is optioneel: `pip install paramiko`. Zonder paramiko doet het script
alleen DNS-/poortverkenning en print het .env-advies niet.
"""
from __future__ import annotations

import argparse
import concurrent.futures
import getpass
import json
import os
import re
import socket
import sys
import time
import urllib.error
import urllib.request
from typing import Any

DEFAULT_USERS = ["pi", "tovieit", "merlijn", "admin", "ubuntu", "alder"]
PROBE_PORTS = [22, 80, 443, 8080, 8000, 8001, 11434]
SAFE_MODEL = re.compile(r"^[A-Za-z0-9._:/-]+$")


def resolve_host(host: str) -> list[str]:
    """Los host op; probeer ook <host>.local voor mDNS-netwerken."""
    names = [host]
    if "." not in host:
        names.append(f"{host}.local")
    ips: list[str] = []
    for name in names:
        try:
            infos = socket.getaddrinfo(name, None, socket.AF_INET, socket.SOCK_STREAM)
            for info in infos:
                ip = info[4][0]
                if ip not in ips:
                    ips.append(ip)
        except OSError:
            continue
    return ips


def local_ipv4() -> str | None:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect(("192.0.2.1", 80))
            return s.getsockname()[0]
        finally:
            s.close()
    except OSError:
        try:
            return socket.gethostbyname(socket.gethostname())
        except OSError:
            return None


def tcp_open(ip: str, port: int, timeout: float = 0.5) -> tuple[bool, str]:
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.settimeout(timeout)
    try:
        s.connect((ip, port))
        banner = ""
        if port == 22:
            s.settimeout(timeout)
            try:
                banner = s.recv(96).decode(errors="replace").strip()
            except OSError:
                pass
        return True, banner
    except OSError:
        return False, ""
    finally:
        s.close()


def scan_lan(prefix: str, timeout: float = 0.4) -> list[dict[str, Any]]:
    """Scan een /24 op SSH-poort 22 en een paar bekende inference-poorten."""
    results: list[dict[str, Any]] = []
    targets = [(f"{prefix}.{i}", p) for i in range(1, 255) for p in PROBE_PORTS]

    def check(target: tuple[str, int]) -> tuple[str, int, bool, str] | None:
        ip, port = target
        ok, banner = tcp_open(ip, port, timeout)
        if ok:
            return ip, port, ok, banner
        return None

    per_host: dict[str, list[dict[str, Any]]] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=160) as ex:
        for res in ex.map(check, targets):
            if not res:
                continue
            ip, port, _, banner = res
            per_host.setdefault(ip, []).append({"port": port, "banner": banner})
    for ip in sorted(per_host, key=lambda x: tuple(int(p) for p in x.split("."))):
        results.append({"ip": ip, "open": per_host[ip]})
    return results


def parse_models(payload: Any) -> list[str]:
    models: list[str] = []
    if isinstance(payload, dict):
        for key in ("data", "models"):
            items = payload.get(key)
            if isinstance(items, list):
                for item in items:
                    if isinstance(item, dict):
                        name = item.get("id") or item.get("name") or item.get("model")
                        if isinstance(name, str) and name not in models:
                            models.append(name)
    return models


def connect_ssh(ip: str, port: int, users: list[str], password: str, timeout: float = 6.0) -> Any | None:
    try:
        import paramiko  # type: ignore
    except ImportError:
        return None
    for user in users:
        client = paramiko.SSHClient()
        client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
        try:
            client.connect(
                ip,
                port=port,
                username=user,
                password=password,
                timeout=timeout,
                banner_timeout=timeout,
                auth_timeout=timeout,
                look_for_keys=False,
                allow_agent=False,
            )
            return client
        except paramiko.AuthenticationException:
            client.close()
            continue
        except Exception:
            client.close()
            continue
    return None


def run_remote(client: Any, command: str, timeout: float = 20.0) -> str:
    try:
        _, stdout, stderr = client.exec_command(command, timeout=timeout)
        out = stdout.read().decode("utf-8", errors="replace")
        err = stderr.read().decode("utf-8", errors="replace")
        return (out + (("\n" + err) if err.strip() else "")).strip()
    except Exception as exc:  # nooit wachtwoord of traceback lekken
        return f"[fout: {type(exc).__name__}]"


def pick_model(models: list[str]) -> str | None:
    if not models:
        return None
    local = [m for m in models if ":cloud" not in m.lower()]
    pool = local or models
    for pref in ("qwen", "llama", "gemma", "mistral", "phi"):
        for model in pool:
            if pref in model.lower():
                return model
    return pool[0]


def measure_remote_latency(client: Any, model: str, port: int = 11434) -> dict[str, Any]:
    if not SAFE_MODEL.match(model):
        return {"ok": False, "error": "modelnaam bevat onveilige tekens"}
    payload = json.dumps(
        {
            "model": model,
            "messages": [{"role": "user", "content": "Antwoord met exact: OK"}],
            "max_tokens": 16,
            "stream": False,
        }
    )
    cmd = (
        f"curl -sS -m 60 -o /tmp/alder_pi_chat.json -w '%{{http_code}} %{{time_total}}' "
        f"http://127.0.0.1:{port}/v1/chat/completions -H 'Content-Type: application/json' "
        f"-d '{payload}'; echo; head -c 400 /tmp/alder_pi_chat.json; rm -f /tmp/alder_pi_chat.json"
    )
    raw = run_remote(client, cmd, timeout=70)
    lines = raw.splitlines()
    status = lines[0].split() if lines else []
    code = status[0] if status else "?"
    seconds = status[1] if len(status) > 1 else "?"
    try:
        ok = 200 <= int(code) < 300
    except ValueError:
        ok = False
    return {"ok": ok, "http_status": code, "latency_seconds": seconds, "sample": "\n".join(lines[1:])[:300]}


def discover(client: Any, aliases: list[str], port: int = 11434) -> dict[str, Any]:
    info: dict[str, Any] = {}
    info["ssh_id"] = run_remote(client, "id; hostname; pwd; cat /etc/hostname; hostname -I")
    info["os"] = run_remote(client, "cat /etc/os-release 2>/dev/null | head -8; uname -a")
    info["disk"] = run_remote(client, "df -h / 2>/dev/null | tail -2")
    info["tools"] = run_remote(
        client,
        "for c in node pnpm npm docker sqlite3 curl python3; do printf '%s: ' \"$c\"; command -v \"$c\" || echo nee; done; "
        "node -v 2>/dev/null; pnpm -v 2>/dev/null; docker --version 2>/dev/null",
    )
    info["services"] = run_remote(
        client,
        "systemctl is-active ollama 2>/dev/null | sed 's/^/ollama-service: /'; "
        "ps aux 2>/dev/null | grep -Ei 'ollama|llama-server|llama\\.cpp|vllm|text-generation|localai' | grep -v grep | head -8; "
        "ss -ltn 2>/dev/null | grep -E ':(11434|8080|8000|8001|1234)\\b' | head -12",
    )
    tags = None
    for endpoint in (f"http://127.0.0.1:{port}/api/tags", "http://127.0.0.1:8080/v1/models", "http://127.0.0.1:8000/v1/models"):
        raw = run_remote(client, f"curl -sS -m 4 {endpoint} 2>/dev/null | head -c 12000", timeout=10)
        try:
            parsed = json.loads(raw) if raw.strip().startswith(("{", "[")) else None
        except ValueError:
            parsed = None
        models = parse_models(parsed)
        if models:
            tags = {"endpoint": endpoint, "models": models}
            break
    info["models"] = tags
    if tags:
        chosen = pick_model(tags["models"])
        info["chosen_model"] = chosen
        if chosen:
            model_port = 11434 if ":11434" in tags["endpoint"] else (8080 if ":8080" in tags["endpoint"] else 8000)
            info["latency"] = measure_remote_latency(client, chosen, model_port)
    info["uname"] = run_remote(client, "uname -a")
    return info


def env_advice(host: str, info: dict[str, Any]) -> list[str]:
    tags = info.get("models") or {}
    models = tags.get("models") or []
    model = info.get("chosen_model") or ""
    if not model:
        return ["# Geen model gevonden. Controleer handmatig: curl http://<pi>:11434/api/tags"]
    endpoint = "http://aipi:11434/v1"
    if tags.get("endpoint") and ":8080" in tags["endpoint"]:
        endpoint = f"http://{host}:8080/v1"
    elif tags.get("endpoint") and ":8000" in tags["endpoint"]:
        endpoint = f"http://{host}:8000/v1"
    lines = [
        f"LLM_SMALL_BASE_URL={endpoint}",
        f"LLM_SMALL_MODEL={model}",
        "LLM_SMALL_TIMEOUT_MS=35000",
    ]
    if len(models) > 1:
        others = [m for m in models if m != model]
        lines.append(f"# Beschikbare modellen: {', '.join(others[:8])}")
    return lines


def main() -> int:
    parser = argparse.ArgumentParser(description="Ontdek de Raspberry Pi inference-server voor Alder's Hollow")
    parser.add_argument("--host", default="aipi", help="SSH-hostnaam of IP (standaard: aipi)")
    parser.add_argument("--port", type=int, default=22, help="SSH-poort")
    parser.add_argument("--user", action="append", default=[], help="SSH-gebruiker (herhaalbaar; anders kandidaten)")
    parser.add_argument("--scan", action="store_true", help="Scan het lokale /24 op poorten als de host niet resolveert")
    parser.add_argument("--probe-only", action="store_true", help="Alleen DNS en TCP-poorten; geen SSH-login")
    parser.add_argument("--password-env", default="PI_SSH_PASSWORD", help="Naam van env-variabele met SSH-wachtwoord")
    parser.add_argument("--json", action="store_true", help="Print machineleesbare JSON")
    parser.add_argument("--timeout", type=float, default=0.4, help="TCP-timeout in seconden")
    args = parser.parse_args()

    report: dict[str, Any] = {"host": args.host, "checked_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "reachable": False}
    ips = resolve_host(args.host)
    report["resolved"] = ips
    if not args.json:
        print(f"Host: {args.host}")
        print(f"DNS: {', '.join(ips) if ips else 'niet gevonden'}")

    probe_hosts: list[str] = list(ips)
    if not ips and args.scan:
        local = local_ipv4()
        if local and local.startswith(("192.168.", "10.", "172.")):
            prefix = ".".join(local.split(".")[:3])
            if not args.json:
                print(f"Host niet gevonden; scan {prefix}.0/24 op poorten {PROBE_PORTS}...")
            lan = scan_lan(prefix, args.timeout)
            report["lan_scan"] = lan
            probe_hosts = [entry["ip"] for entry in lan]
            if not args.json:
                if lan:
                    for entry in lan:
                        ports = ", ".join(str(p["port"]) + (f" ({p['banner']})" if p["banner"] else "") for p in entry["open"])
                        print(f"  {entry['ip']}: {ports}")
                else:
                    print("  Geen open hosts gevonden.")

    port_results: list[dict[str, Any]] = []
    for ip in probe_hosts:
        for port in PROBE_PORTS:
            ok, banner = tcp_open(ip, port, max(args.timeout, 0.8))
            if ok:
                port_results.append({"ip": ip, "port": port, "banner": banner})
    report["ports"] = port_results
    if not args.json:
        print("Open poorten:", ", ".join(f"{r['ip']}:{r['port']}" for r in port_results) or "geen")

    ssh_targets = [(r["ip"], r["port"]) for r in port_results if r["port"] == 22]
    if not ssh_targets:
        report["error"] = f"Geen SSH-poort bereikbaar voor {args.host}."
        if args.json:
            print(json.dumps(report, ensure_ascii=False, indent=2))
        else:
            print("Conclusie: host is niet bereikbaar via SSH. Controleer voeding/netwerk of voeg een juiste hosts/DNS-regel toe.")
        return 1

    report["ssh_targets"] = [{"ip": ip, "port": port} for ip, port in ssh_targets]
    if args.probe_only:
        report["note"] = "probe-only: SSH-poorten gevonden, niet ingelogd."
        if args.json:
            print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0

    password = os.environ.get(args.password_env, "")
    if not password:
        report["error"] = f"Env-variabele {args.password_env} is niet gezet; SSH-login overgeslagen."
        if args.json:
            print(json.dumps(report, ensure_ascii=False, indent=2))
        else:
            print(f"SSH-poort open, maar {args.password_env} is niet gezet. Zet het wachtwoord in de omgeving en probeer opnieuw.")
        return 2

    try:
        import paramiko  # type: ignore  # noqa: F401
    except ImportError:
        report["error"] = "Python-pakket paramiko ontbreekt. Installeer met: pip install paramiko"
        if args.json:
            print(json.dumps(report, ensure_ascii=False, indent=2))
        else:
            print(report["error"])
        return 3

    users = args.user or [getpass.getuser()] + [u for u in DEFAULT_USERS if u != getpass.getuser()]
    last_error = ""
    for ip, ssh_port in ssh_targets:
        client = connect_ssh(ip, ssh_port, users, password)
        if client is None:
            last_error = "geen enkele gebruiker geaccepteerd of SSH niet bereikbaar"
            continue
        try:
            info = discover(client, ips)
            report["reachable"] = True
            report["ssh"] = {"ip": ip, "port": ssh_port}
            report["discovery"] = info
            report["env_advice"] = env_advice(args.host, info)
            if args.json:
                print(json.dumps(report, ensure_ascii=False, indent=2))
            else:
                print("\n=== Pi-verkenning ===")
                for key, value in info.items():
                    if key in ("ssh_id", "os", "disk", "tools", "services", "uname", "latency"):
                        print(f"\n[{key}]\n{value if not isinstance(value, dict) else json.dumps(value, ensure_ascii=False)}")
                    elif key in ("models", "chosen_model"):
                        print(f"\n[{key}]\n{json.dumps(value, ensure_ascii=False, indent=2)}")
                print("\n=== .env-advies ===")
                print("\n".join(report["env_advice"]))
            return 0
        finally:
            client.close()
    report["error"] = last_error or "SSH-login mislukt"
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(f"SSH-login mislukt: {report['error']}")
    return 4


if __name__ == "__main__":
    sys.exit(main())
