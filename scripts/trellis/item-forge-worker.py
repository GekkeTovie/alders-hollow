#!/usr/bin/env python3
"""Alder's Hollow v2.1 — TRELLIS item forge worker.

Polls the server for queued `trellis_asset_jobs`:

    GET  /api/v1/trellis/jobs/next?worker_id=<id>       (Bearer TRELLIS_WORKER_TOKEN)
    POST /api/v1/trellis/jobs/<id>/complete            (Bearer TRELLIS_WORKER_TOKEN)

For every claimed job the worker renders a source image, builds a textured GLB
with the existing local TRELLIS.2 pipeline (`D:/alder-assets/tools/asset_pipeline.py`
+ ComfyUI on 127.0.0.1:8188), renders a studio photo, and uploads both files as
base64. It never writes into `D:/alder-assets` or `apps/web/public/assets/trellis`:
all pipeline globals are redirected to a temporary work directory under the
system temp folder (or `--work-root`). The worker also waits until ComfyUI has
no running prompt before it submits, so a running TRELLIS batch is undisturbed.

Environment variables (CLI flags override them):
    ALDER_API_BASE          default http://127.0.0.1:8787
    TRELLIS_WORKER_TOKEN    required bearer token shared with the server
    TRELLIS_WORKER_ID       default item-forge-<hostname>
    COMFYUI_URL             default http://127.0.0.1:8188
    ALDER_ASSET_PIPELINE    default D:/alder-assets/tools/asset_pipeline.py
    TRELLIS_WORKER_WORKDIR  default <system temp>/alder-item-forge
    TRELLIS_IN_DIR          default D:/trellis2/input (ComfyUI input folder)

Examples:
    python scripts/trellis/item-forge-worker.py --once
    python scripts/trellis/item-forge-worker.py --poll 5
    python scripts/trellis/item-forge-worker.py --mock --once   # no ComfyUI needed
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import importlib.util
import json
import os
import re
import shutil
import signal
import socket
import struct
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib
from pathlib import Path
from typing import Any

DEFAULT_API_BASE = "http://127.0.0.1:8787"
DEFAULT_COMFY = "http://127.0.0.1:8188"
DEFAULT_PIPELINE = "D:/alder-assets/tools/asset_pipeline.py"
DEFAULT_IN_DIR = "D:/trellis2/input"

TARGET_DIMENSIONS: dict[str, dict[str, float | int]] = {
    "item": {"max_dim_m": 0.24, "budget": 2200},
    "prop": {"max_dim_m": 1.2, "budget": 3000},
    "building": {"max_dim_m": 3.0, "budget": 4000},
}

ITEM_PROMPT_SUFFIX = (
    "single isolated hand-held item prop for a stylized nocturnal village, "
    "readable silhouette, centered, soft even studio lighting"
)


class WorkerError(RuntimeError):
    """Fatal or job-level worker error with a safe, loggable message."""


class FatalWorkerError(WorkerError):
    """Authentication or configuration error; the worker must stop."""


def log(message: str) -> None:
    stamp = time.strftime("%H:%M:%S")
    print(f"[item-forge {stamp}] {message}", file=sys.stderr, flush=True)


# --------------------------------------------------------------------------- HTTP


def http_json(
    method: str,
    url: str,
    payload: dict[str, Any] | None = None,
    *,
    token: str | None = None,
    timeout: float = 60.0,
) -> Any:
    data = None
    headers = {"Accept": "application/json", "User-Agent": "alder-item-forge/2.1"}
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read()
    except urllib.error.HTTPError as exc:
        body = ""
        try:
            body = exc.read().decode("utf-8", "replace")[:400]
        except Exception:  # noqa: BLE001 - best effort error body
            pass
        message = f"{method} {url} -> HTTP {exc.code}: {body.strip()}"
        if exc.code in (401, 403):
            raise FatalWorkerError(f"{message} (check TRELLIS_WORKER_TOKEN)") from exc
        raise WorkerError(message) from exc
    except urllib.error.URLError as exc:
        raise WorkerError(f"{method} {url} -> network error: {exc.reason}") from exc
    if not raw:
        return None
    try:
        return json.loads(raw.decode("utf-8"))
    except json.JSONDecodeError as exc:
        raise WorkerError(f"{method} {url} -> invalid JSON response") from exc


def extract_job(payload: Any) -> dict[str, Any] | None:
    """Accept `{v, at, job}` envelopes as well as bare job objects."""
    if payload is None:
        return None
    if isinstance(payload, dict):
        if "job" in payload:
            job = payload.get("job")
            return job if isinstance(job, dict) and job.get("id") is not None else None
        if payload.get("id") is not None:
            return payload
    return None


def fetch_next_job(api_base: str, token: str, worker_id: str) -> dict[str, Any] | None:
    query = urllib.parse.urlencode({"worker_id": worker_id})
    payload = http_json("GET", f"{api_base}/api/v1/trellis/jobs/next?{query}", token=token, timeout=30)
    return extract_job(payload)


def complete_job(
    api_base: str,
    token: str,
    worker_id: str,
    job_id: str,
    body: dict[str, Any],
    *,
    attempts: int = 3,
) -> Any:
    url = f"{api_base}/api/v1/trellis/jobs/{urllib.parse.quote(str(job_id), safe='')}/complete"
    payload = {"worker_id": worker_id, **body}
    last_error: Exception | None = None
    for attempt in range(1, attempts + 1):
        try:
            return http_json("POST", url, payload, token=token, timeout=120)
        except FatalWorkerError:
            raise
        except WorkerError as exc:
            last_error = exc
            if attempt < attempts:
                time.sleep(min(5.0, attempt * 1.5))
    raise WorkerError(f"could not complete job {job_id}: {last_error}")


# --------------------------------------------------------------- ComfyUI guards


def wait_for_comfy_idle(comfy_url: str, timeout: float) -> None:
    """Wait until ComfyUI has no running prompt so the active batch is untouched."""
    base = comfy_url.rstrip("/")
    deadline = time.time() + timeout
    announced = False
    while True:
        try:
            queue = http_json("GET", f"{base}/queue", timeout=10)
            running = queue.get("queue_running") if isinstance(queue, dict) else None
            if not running:
                return
            if not announced:
                log(f"ComfyUI is busy ({len(running)} running); waiting for the batch to go idle")
                announced = True
        except FatalWorkerError:
            raise
        except WorkerError as exc:
            if not announced:
                log(f"ComfyUI not reachable yet ({exc}); waiting")
                announced = True
            if time.time() >= deadline:
                raise WorkerError(f"ComfyUI not ready after {int(timeout)}s: {exc}") from exc
        if time.time() >= deadline:
            raise WorkerError(f"ComfyUI still busy after {int(timeout)}s")
        time.sleep(1.5)


# ------------------------------------------------------------- pipeline wrapper


def load_pipeline(script_path: Path) -> Any:
    if not script_path.exists():
        raise FatalWorkerError(f"asset pipeline not found: {script_path}")
    spec = importlib.util.spec_from_file_location("alder_asset_pipeline", str(script_path))
    if spec is None or spec.loader is None:
        raise FatalWorkerError(f"cannot load asset pipeline: {script_path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules["alder_asset_pipeline"] = module
    spec.loader.exec_module(module)
    return module


def redirect_pipeline(pipeline: Any, work_dir: Path, comfy_url: str) -> None:
    """Point every pipeline output at the isolated work dir; never D:/alder-assets."""
    work = work_dir.resolve()
    in_dir = Path(os.environ.get("TRELLIS_IN_DIR", DEFAULT_IN_DIR))
    pipeline.WORK = work
    pipeline.RAW = work / "raw"
    pipeline.LOG_DIR = work / "logs"
    pipeline.CATALOG = work / "assets.json"
    pipeline.OUT_DIR = work / "out"
    pipeline.SERVER = comfy_url.rstrip("/")
    if hasattr(pipeline, "IN_DIR"):
        pipeline.IN_DIR = in_dir
    for folder in (pipeline.RAW, pipeline.LOG_DIR, pipeline.OUT_DIR):
        Path(folder).mkdir(parents=True, exist_ok=True)
    if not Path(pipeline.CATALOG).exists():
        Path(pipeline.CATALOG).write_text("{}", encoding="utf-8")


def asset_name_for(slug: str) -> str:
    safe = re.sub(r"[^a-zA-Z0-9_]+", "_", slug).strip("_").lower()
    if not safe:
        safe = "item"
    return f"forge_{safe[:44]}"


def build_item_prompt(job: dict[str, Any]) -> str:
    prompt = str(job.get("prompt") or "").strip()
    slug = str(job.get("target_slug") or "item")
    if not prompt:
        prompt = f"Isolated {slug.replace('_', ' ')}"
    lowered = prompt.lower()
    if "isolated" in lowered:
        return prompt
    return f"{prompt}. {ITEM_PROMPT_SUFFIX}"


def seed_for_job(job: dict[str, Any]) -> int:
    digest = hashlib.sha1(f"{job.get('id')}:{job.get('target_slug')}".encode("utf-8")).hexdigest()
    return 1 + (int(digest[:8], 16) % 2_000_000_000)


def encode_photo(preview_png: Path, work_dir: Path) -> tuple[str, str]:
    """Convert the rendered PNG to WebP when Pillow supports it, else keep PNG."""
    try:
        from PIL import Image  # type: ignore

        with Image.open(preview_png) as image:
            rgba = image.convert("RGBA")
            webp_path = work_dir / "photo.webp"
            rgba.save(webp_path, "WEBP", quality=86, method=4)
        return base64.b64encode(webp_path.read_bytes()).decode("ascii"), "image/webp"
    except Exception as exc:  # noqa: BLE001 - fall back to the original PNG
        log(f"webp conversion skipped ({type(exc).__name__}); sending PNG")
        return base64.b64encode(preview_png.read_bytes()).decode("ascii"), "image/png"


def forge_with_pipeline(
    job: dict[str, Any],
    *,
    pipeline: Any,
    pipeline_path: Path,
    work_root: Path,
    comfy_url: str,
    comfy_timeout: float,
    keep_work: bool,
) -> dict[str, Any]:
    job_id = str(job["id"])
    slug = str(job.get("target_slug") or "item")
    target_type = str(job.get("target_type") or "item")
    dims = TARGET_DIMENSIONS.get(target_type, TARGET_DIMENSIONS["item"])
    work_dir = work_root / f"job-{re.sub(r'[^a-zA-Z0-9_-]+', '_', job_id)}"
    if work_dir.exists():
        shutil.rmtree(work_dir, ignore_errors=True)
    work_dir.mkdir(parents=True, exist_ok=True)
    try:
        wait_for_comfy_idle(comfy_url, comfy_timeout)
        redirect_pipeline(pipeline, work_dir, comfy_url)
        name = asset_name_for(slug)
        seed = seed_for_job(job)
        log(f"job {job_id}: forging {slug} ({target_type}, seed {seed})")
        source = pipeline.gen_image(name, prompt=build_item_prompt(job), seed=seed, force=True)
        if not Path(source).exists():
            raise WorkerError("pipeline did not produce source.png")
        budget = int(dims["budget"])
        pipeline.gen_mesh(name, budget_faces=budget, seed=seed, force=True)
        model_path = Path(pipeline.finalize(name, max_dim_m=float(dims["max_dim_m"]), budget=budget, force=True))
        if not model_path.exists():
            raise WorkerError("pipeline did not produce model.glb")
        d = Path(pipeline.RAW) / name
        preview_png = d / "preview.png"
        if not preview_png.exists() or preview_png.stat().st_size == 0:
            pipeline.render_preview(model_path, preview_png)
        if not preview_png.exists() or preview_png.stat().st_size == 0:
            raise WorkerError("pipeline did not produce preview.png")
        glb_bytes = model_path.read_bytes()
        if len(glb_bytes) < 20 or glb_bytes[:4] != b"glTF":
            raise WorkerError("finalized model.glb is not a valid binary GLB")
        photo_b64, photo_mime = encode_photo(preview_png, work_dir)
        log(
            f"job {job_id}: ready ({len(glb_bytes)} B glb, {preview_png.stat().st_size} B preview -> {photo_mime})"
        )
        return {
            "status": "completed",
            "glb_base64": base64.b64encode(glb_bytes).decode("ascii"),
            "photo_base64": photo_b64,
            "photo_mime": photo_mime,
        }
    finally:
        if not keep_work:
            shutil.rmtree(work_dir, ignore_errors=True)


# ------------------------------------------------------------ mock mode helpers


def _mock_png(width: int = 8, height: int = 8) -> bytes:
    raw = b"".join(b"\x00" + bytes((255, 184, 76)) * width for _ in range(height))

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


def _mock_glb() -> bytes:
    """Tiny valid glTF 2.0 binary GLB with a single triangle."""
    positions = struct.pack("<9f", 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0)
    indices = struct.pack("<3H", 0, 1, 2) + b"\x00\x00"
    while len(indices) % 4:
        indices += b"\x00"
    bin_chunk = positions + indices
    gltf = {
        "asset": {"version": "2.0", "generator": "alder-item-forge mock"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": "mock_item"}],
        "meshes": [
            {
                "name": "mock_item",
                "primitives": [{"attributes": {"POSITION": 0}, "indices": 1, "material": 0}],
            }
        ],
        "materials": [
            {
                "name": "mock_amber",
                "pbrMetallicRoughness": {
                    "baseColorFactor": [1.0, 0.7216, 0.298, 1.0],
                    "metallicFactor": 0.0,
                    "roughnessFactor": 0.9,
                },
            }
        ],
        "buffers": [{"byteLength": len(bin_chunk)}],
        "bufferViews": [
            {"buffer": 0, "byteOffset": 0, "byteLength": len(positions), "target": 34962},
            {"buffer": 0, "byteOffset": len(positions), "byteLength": 6, "target": 34963},
        ],
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": 3, "type": "VEC3", "min": [0, 0, 0], "max": [1, 1, 0]},
            {"bufferView": 1, "componentType": 5123, "count": 3, "type": "SCALAR"},
        ],
    }
    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4:
        json_bytes += b" "
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_chunk)
    return (
        struct.pack("<4sII", b"glTF", 2, total)
        + struct.pack("<I4s", len(json_bytes), b"JSON")
        + json_bytes
        + struct.pack("<I4s", len(bin_chunk), b"BIN\x00")
        + bin_chunk
    )


def forge_mock(job: dict[str, Any]) -> dict[str, Any]:
    glb = _mock_glb()
    png = _mock_png()
    log(f"job {job.get('id')}: mock forge for {job.get('target_slug')} ({len(glb)} B glb, {len(png)} B png)")
    return {
        "status": "completed",
        "glb_base64": base64.b64encode(glb).decode("ascii"),
        "photo_base64": base64.b64encode(png).decode("ascii"),
        "photo_mime": "image/png",
    }


# ------------------------------------------------------------------- job runner


def process_job(
    job: dict[str, Any],
    args: argparse.Namespace,
    pipeline_holder: dict[str, Any],
) -> str:
    job_id = str(job["id"])
    try:
        if args.mock:
            result = forge_mock(job)
        else:
            if "module" not in pipeline_holder:
                pipeline_holder["module"] = load_pipeline(Path(args.pipeline))
            result = forge_with_pipeline(
                job,
                pipeline=pipeline_holder["module"],
                pipeline_path=Path(args.pipeline),
                work_root=Path(args.work_root),
                comfy_url=args.comfy,
                comfy_timeout=args.comfy_timeout,
                keep_work=args.keep_work,
            )
        complete_job(args.api_base, args.token, args.worker_id, job_id, result)
        log(f"job {job_id}: completed and uploaded")
        return "completed"
    except FatalWorkerError:
        raise
    except Exception as exc:  # noqa: BLE001 - report every job failure to the server
        message = f"{type(exc).__name__}: {exc}"[:900]
        log(f"job {job_id}: failed ({message})")
        try:
            complete_job(
                args.api_base,
                args.token,
                args.worker_id,
                job_id,
                {"status": "failed", "error_msg": message},
            )
        except FatalWorkerError:
            raise
        except Exception as report_exc:  # noqa: BLE001
            log(f"job {job_id}: could not report failure ({report_exc})")
        return "failed"


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Alder's Hollow v2.1 TRELLIS item forge worker")
    parser.add_argument("--api-base", default=os.environ.get("ALDER_API_BASE", DEFAULT_API_BASE))
    parser.add_argument("--token", default=os.environ.get("TRELLIS_WORKER_TOKEN", ""))
    parser.add_argument(
        "--worker-id",
        default=os.environ.get("TRELLIS_WORKER_ID", f"item-forge-{socket.gethostname()}"),
    )
    parser.add_argument("--comfy", default=os.environ.get("COMFYUI_URL", DEFAULT_COMFY))
    parser.add_argument("--pipeline", default=os.environ.get("ALDER_ASSET_PIPELINE", DEFAULT_PIPELINE))
    parser.add_argument(
        "--work-root",
        default=os.environ.get(
            "TRELLIS_WORKER_WORKDIR",
            str(Path(tempfile.gettempdir()) / "alder-item-forge"),
        ),
    )
    parser.add_argument("--poll", type=float, default=5.0, help="seconds between idle polls")
    parser.add_argument("--comfy-timeout", type=float, default=7200.0, help="max seconds to wait for ComfyUI idle")
    parser.add_argument("--once", action="store_true", help="fetch and process at most one job, then exit")
    parser.add_argument("--max-jobs", type=int, default=0, help="stop after N jobs (0 = unlimited)")
    parser.add_argument("--mock", action="store_true", help="skip ComfyUI and upload a synthetic GLB/PNG")
    parser.add_argument("--keep-work", action="store_true", help="keep the temporary work directory")
    args = parser.parse_args(argv)
    args.api_base = args.api_base.rstrip("/")
    args.comfy = args.comfy.rstrip("/")
    return args


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    if not args.token:
        log("error: TRELLIS_WORKER_TOKEN (or --token) is required")
        return 2
    if not args.mock and not Path(args.work_root).exists():
        Path(args.work_root).mkdir(parents=True, exist_ok=True)
    stop = {"flag": False}

    def handle_signal(_signum: int, _frame: Any) -> None:
        stop["flag"] = True

    signal.signal(signal.SIGINT, handle_signal)
    signal.signal(signal.SIGTERM, handle_signal)
    log(f"worker {args.worker_id} -> {args.api_base} ({'mock' if args.mock else 'TRELLIS pipeline'})")
    pipeline_holder: dict[str, Any] = {}
    processed = 0
    try:
        while not stop["flag"]:
            try:
                job = fetch_next_job(args.api_base, args.token, args.worker_id)
            except FatalWorkerError:
                raise
            except WorkerError as exc:
                log(f"poll failed: {exc}")
                if args.once:
                    return 1
                time.sleep(max(0.5, args.poll))
                continue
            if job is None:
                if args.once:
                    log("no queued job")
                    return 0
                time.sleep(max(0.2, args.poll))
                continue
            process_job(job, args, pipeline_holder)
            processed += 1
            if args.once or (args.max_jobs > 0 and processed >= args.max_jobs):
                break
    except FatalWorkerError as exc:
        log(f"fatal: {exc}")
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
