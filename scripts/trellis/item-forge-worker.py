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
    TRELLIS_IN_DIR          default D:/trellis2/input
    TRELLIS_STYLE_FILE      default <repo>/apps/server/config/trellis-style.json (ComfyUI input folder)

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
DEFAULT_STYLE_FILE = Path(__file__).resolve().parents[2] / "apps" / "server" / "config" / "trellis-style.json"

TARGET_DIMENSIONS: dict[str, dict[str, float | int]] = {
    "item": {"max_dim_m": 0.24, "budget": 2200},
    "prop": {"max_dim_m": 1.2, "budget": 3000},
    "building": {"max_dim_m": 3.0, "budget": 4000},
}

ITEM_PROMPT_SUFFIX = (
    "single isolated hand-held item prop for a stylized nocturnal village, "
    "readable silhouette, centered, soft even studio lighting"
)

STYLE_PROMPT_TEMPLATE = (
    "Low-poly stylized hand-painted game prop of {name} ({category}): {description}. "
    "Made of {materials}. {size_class}. Palette: deep night blue #0E131F, warm dusk black #0E0B08, "
    "lantern copper #FFB84C and #C1762F, with small cool cyan #38BDF8 or violet #A78BFA highlights. "
    "Matte finish, clear readable silhouette, hand-painted look that matches a nocturnal village world, "
    "no text, no letters, no logo."
)

DEFAULT_STYLE: dict[str, Any] = {
    "version": 1,
    "style_id": "alders-hollow-handpainted-v1",
    "style_suffix": "",
    "negative_prompt": "",
    "prompt_template": STYLE_PROMPT_TEMPLATE,
    "targets": {
        "item": {
            "size_class": "small hand-held item about 0.15 to 0.24 m tall",
            "max_dim_m": 0.24,
            "triangle_budget": 2200,
        }
    },
    "seed": {"strategy": "fixed", "image": 12345, "mesh": 12345},
}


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
    except (TimeoutError, OSError) as exc:
        # ComfyUI's /queue en /history kunnen tijdens zware CPU-stadia even timeout geven.
        raise WorkerError(f"{method} {url} -> network error: {type(exc).__name__}: {exc}") from exc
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


def comfy_reachable(comfy_url: str) -> bool:
    """True when ComfyUI answers. Claim no job while it is down (stuck claim risk)."""
    try:
        http_json("GET", f"{comfy_url.rstrip('/')}/system_stats", timeout=5)
        return True
    except Exception:
        return False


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


MAX_ERROR_CHARS = 480  # server-schema staat max. 500 tekens toe voor error_msg


def compact_error(exc: BaseException, limit: int = MAX_ERROR_CHARS) -> str:
    """Eén regel fouttekst die altijd binnen de 500-tekengrens van de server past."""
    text = " ".join(str(exc).split())
    message = f"{type(exc).__name__}: {text}" if text else type(exc).__name__
    return message if len(message) <= limit else message[: limit - 1] + "…"


def wait_for_comfy_resume(comfy_url: str, pause_file: str, poll: float = 5.0) -> None:
    """Wacht tot de pauze-vlag weg is en ComfyUI weer antwoordt (Merlijn weg)."""
    announced = False
    while True:
        paused = bool(pause_file and os.path.exists(pause_file))
        if not paused and comfy_reachable(comfy_url):
            return
        if not announced:
            log("ComfyUI gepauzeerd of niet bereikbaar; wacht tot hij weer klaar is")
            announced = True
        time.sleep(max(1.0, min(10.0, poll)))


def write_status(path: str, **fields: Any) -> None:
    """Werk het statusbestand bij voor de healthcheck (atomair, fouten stil negeren)."""
    if not path:
        return
    target = Path(path)
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        status: dict[str, Any] = {}
        if target.exists():
            try:
                status = json.loads(target.read_text(encoding="utf-8"))
            except Exception:  # noqa: BLE001
                status = {}
        status.update(fields)
        status["pid"] = os.getpid()
        status["updated_at"] = time.time()
        status["updated"] = time.strftime("%Y-%m-%d %H:%M:%S")
        tmp = target.with_suffix(target.suffix + ".tmp")
        tmp.write_text(json.dumps(status, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        os.replace(tmp, target)
    except OSError:
        pass


_LOCK_HANDLE: Any | None = None


def acquire_instance_lock(path: str) -> Any | None:
    """Houd een lockbestand vast zolang deze worker draait; None als er al een worker is."""
    global _LOCK_HANDLE
    if not path:
        return True
    if _LOCK_HANDLE is not None:
        return None
    lock_path = Path(path)
    try:
        lock_path.parent.mkdir(parents=True, exist_ok=True)
        handle = open(lock_path, "a+b")
    except OSError:
        return None
    try:
        handle.seek(0, os.SEEK_END)
        if handle.tell() == 0:
            handle.write(b"0")
            handle.flush()
        handle.seek(0)
        if os.name == "nt":
            import msvcrt

            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        handle.close()
        return None
    _LOCK_HANDLE = handle
    return handle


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


def load_style(path: Path | None = None) -> dict[str, Any]:
    """Load the shared style guide JSON (docs/trellis-style-guide.md)."""
    style = dict(DEFAULT_STYLE)
    candidates = [path] if path else []
    env_path = os.environ.get("TRELLIS_STYLE_FILE", "").strip()
    if env_path:
        candidates.append(Path(env_path))
    candidates.append(DEFAULT_STYLE_FILE)
    for candidate in candidates:
        try:
            if candidate is None or not candidate.exists():
                continue
            raw = json.loads(candidate.read_text(encoding="utf-8"))
            if isinstance(raw, dict) and raw.get("prompt_template"):
                merged = dict(DEFAULT_STYLE)
                merged.update(raw)
                return merged
        except Exception:  # noqa: BLE001 - keep searching or fall back
            continue
    return style


def target_dimensions(style: dict[str, Any], target_type: str) -> dict[str, float | int]:
    fallback = TARGET_DIMENSIONS.get(target_type, TARGET_DIMENSIONS["item"])
    target = (style.get("targets") or {}).get(target_type) or {}
    return {
        "max_dim_m": float(target.get("max_dim_m", fallback["max_dim_m"])),
        "budget": int(target.get("triangle_budget", target.get("budget", fallback["budget"]))),
    }


def redirect_pipeline(pipeline: Any, work_dir: Path, comfy_url: str, style: dict[str, Any] | None = None) -> None:
    """Point every pipeline output at the isolated work dir; never D:/alder-assets.

    Also pins the shared style suffix and negative prompt on the pipeline so the
    item forge renders in the same look as the 35-asset and interior batches.
    """
    work = work_dir.resolve()
    in_dir = Path(os.environ.get("TRELLIS_IN_DIR", DEFAULT_IN_DIR))
    pipeline.WORK = work
    pipeline.RAW = work / "raw"
    pipeline.LOG_DIR = work / "logs"
    pipeline.CATALOG = work / "assets.json"
    # OUT_DIR is the ComfyUI server output root (--output-directory), not a
    # pipeline write target: SaveImage/SaveGLB write there via filename_prefix
    # ("alder-assets/<name>") and gen_image/gen_mesh resolve the returned
    # relative paths against OUT_DIR. Keep it so outputs can be picked up and
    # moved into the isolated work dir; only pipeline.WORK/RAW/etc. go to temp.
    pipeline.SERVER = comfy_url.rstrip("/")
    if hasattr(pipeline, "IN_DIR"):
        pipeline.IN_DIR = in_dir
    active_style = style or load_style()
    if active_style.get("style_suffix") and hasattr(pipeline, "T2I_SUFFIX"):
        pipeline.T2I_SUFFIX = str(active_style["style_suffix"])
    if active_style.get("negative_prompt") and hasattr(pipeline, "T2I_NEGATIVE"):
        pipeline.T2I_NEGATIVE = str(active_style["negative_prompt"])
    for folder in (pipeline.RAW, pipeline.LOG_DIR, pipeline.OUT_DIR):
        Path(folder).mkdir(parents=True, exist_ok=True)
    if not Path(pipeline.CATALOG).exists():
        Path(pipeline.CATALOG).write_text("{}", encoding="utf-8")


def asset_name_for(slug: str) -> str:
    safe = re.sub(r"[^a-zA-Z0-9_]+", "_", slug).strip("_").lower()
    if not safe:
        safe = "item"
    return f"forge_{safe[:44]}"


def build_item_prompt(job: dict[str, Any], style: dict[str, Any] | None = None) -> str:
    """Use the server job brief (name, description, materials, size, style)."""
    active_style = style or load_style()
    brief = job.get("brief")
    if isinstance(brief, dict):
        prompt = str(brief.get("prompt") or "").strip()
        if prompt:
            return prompt[:1200]
        template = str(active_style.get("prompt_template") or STYLE_PROMPT_TEMPLATE)
        size = brief.get("size") if isinstance(brief.get("size"), dict) else {}
        materials = brief.get("materials") if isinstance(brief.get("materials"), list) else []
        return template.format(
            name=str(brief.get("name") or job.get("target_slug") or "item"),
            slug=str(brief.get("slug") or job.get("target_slug") or "item"),
            category=str(brief.get("category") or "item"),
            description=str(brief.get("description") or ""),
            materials=", ".join(str(m) for m in materials) or "dark wood, aged brass",
            size_class=str(size.get("size_class") or "small hand-held item"),
            style_id=str((brief.get("style") or {}).get("style_id") or active_style.get("style_id")),
        )[:1000]
    prompt = str(job.get("prompt") or "").strip()
    slug = str(job.get("target_slug") or "item")
    if not prompt:
        prompt = f"Low-poly stylized hand-painted game prop of {slug.replace('_', ' ')}"
    lowered = prompt.lower()
    if "palette:" in lowered or "isolated" in lowered:
        return prompt
    return f"{prompt}. {ITEM_PROMPT_SUFFIX}"


def seed_for_job(job: dict[str, Any], style: dict[str, Any] | None = None, kind: str = "image") -> int:
    """Fixed base seed (like the batches) or a stable per-job hash seed."""
    active_style = style or load_style()
    seed_cfg = active_style.get("seed") if isinstance(active_style.get("seed"), dict) else {}
    strategy = str(seed_cfg.get("strategy") or "fixed")
    if strategy == "fixed":
        value = seed_cfg.get(kind, seed_cfg.get("image", 12345))
        return max(1, int(value))
    digest = hashlib.sha1(f"{job.get('id')}:{job.get('target_slug')}:{kind}".encode("utf-8")).hexdigest()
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
    style: dict[str, Any] | None = None,
) -> dict[str, Any]:
    job_id = str(job["id"])
    slug = str(job.get("target_slug") or "item")
    target_type = str(job.get("target_type") or "item")
    active_style = style or load_style()
    dims = target_dimensions(active_style, target_type)
    work_dir = work_root / f"job-{re.sub(r'[^a-zA-Z0-9_-]+', '_', job_id)}"
    if work_dir.exists():
        shutil.rmtree(work_dir, ignore_errors=True)
    work_dir.mkdir(parents=True, exist_ok=True)
    try:
        wait_for_comfy_idle(comfy_url, comfy_timeout)
        redirect_pipeline(pipeline, work_dir, comfy_url, active_style)
        name = asset_name_for(slug)
        image_seed = seed_for_job(job, active_style, "image")
        mesh_seed = seed_for_job(job, active_style, "mesh")
        log(f"job {job_id}: forging {slug} ({target_type}, style {active_style.get('style_id')}, seed {image_seed})")
        source = pipeline.gen_image(name, prompt=build_item_prompt(job, active_style), seed=image_seed, force=True)
        if not Path(source).exists():
            raise WorkerError("pipeline did not produce source.png")
        budget = int(dims["budget"])
        pipeline.gen_mesh(name, budget_faces=budget, seed=mesh_seed, force=True)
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
    brief = job.get("brief") if isinstance(job.get("brief"), dict) else {}
    log(
        f"job {job.get('id')}: mock forge for {job.get('target_slug')} "
        f"(style {(brief.get('style') or {}).get('style_id', 'n/a')}, {len(glb)} B glb, {len(png)} B png)"
    )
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
            if args.mock_fail:
                raise WorkerError(args.mock_fail)
            result = forge_mock(job)
        else:
            if "module" not in pipeline_holder:
                pipeline_holder["module"] = load_pipeline(Path(args.pipeline))
            if "style" not in pipeline_holder:
                pipeline_holder["style"] = load_style(Path(args.style) if args.style else None)
            while True:
                try:
                    result = forge_with_pipeline(
                        job,
                        pipeline=pipeline_holder["module"],
                        pipeline_path=Path(args.pipeline),
                        work_root=Path(args.work_root),
                        comfy_url=args.comfy,
                        comfy_timeout=args.comfy_timeout,
                        keep_work=args.keep_work,
                        style=pipeline_holder["style"],
                    )
                    break
                except FatalWorkerError:
                    raise
                except Exception as exc:  # noqa: BLE001
                    # Een pauze (Merlijn actief) of een ComfyUI-herstart is geen jobfout:
                    # houd de claim vast en forge opnieuw zodra ComfyUI weer klaar is.
                    paused = bool(args.pause_file and os.path.exists(args.pause_file))
                    if not paused and comfy_reachable(args.comfy):
                        raise
                    log(
                        f"job {job_id}: ComfyUI weg of pauze actief ({type(exc).__name__}); "
                        "wacht en forge opnieuw"
                    )
                    write_status(args.status_file, state="waiting-comfy", job_id=job_id)
                    wait_for_comfy_resume(args.comfy, args.pause_file, args.poll)
                    log(f"job {job_id}: ComfyUI is terug; forge opnieuw")
        complete_job(args.api_base, args.token, args.worker_id, job_id, result)
        log(f"job {job_id}: completed and uploaded")
        return "completed"
    except FatalWorkerError:
        raise
    except Exception as exc:  # noqa: BLE001 - report every job failure to the server
        message = compact_error(exc)
        log(f"job {job_id}: failed ({message})")
        write_status(args.status_file, last_error=message)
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
        "--style",
        default=os.environ.get("TRELLIS_STYLE_FILE", str(DEFAULT_STYLE_FILE)),
        help="path to the shared trellis-style.json",
    )
    parser.add_argument(
        "--work-root",
        default=os.environ.get(
            "TRELLIS_WORKER_WORKDIR",
            str(Path(tempfile.gettempdir()) / "alder-item-forge"),
        ),
    )
    parser.add_argument("--poll", type=float, default=5.0, help="seconds between idle polls")
    parser.add_argument("--comfy-timeout", type=float, default=7200.0, help="max seconds to wait for ComfyUI idle")
    parser.add_argument(
        "--pause-file",
        default=os.environ.get("ALDER_ITEM_FORGE_PAUSE_FILE", ""),
        help="while this file exists, claim no new job (ComfyUI presence pause)",
    )
    parser.add_argument(
        "--status-file",
        default=os.environ.get("TRELLIS_WORKER_STATUS_FILE", ""),
        help="optional JSON file the worker updates with its state for the healthcheck",
    )
    parser.add_argument(
        "--lock-file",
        default=os.environ.get("TRELLIS_WORKER_LOCK_FILE", ""),
        help="optional lock file so only one worker runs at a time",
    )
    parser.add_argument("--once", action="store_true", help="fetch and process at most one job, then exit")
    parser.add_argument("--max-jobs", type=int, default=0, help="stop after N jobs (0 = unlimited)")
    parser.add_argument("--mock", action="store_true", help="skip ComfyUI and upload a synthetic GLB/PNG")
    parser.add_argument("--mock-fail", default="", help="with --mock: report this error to test the failure path")
    parser.add_argument("--keep-work", action="store_true", help="keep the temporary work directory")
    args = parser.parse_args(argv)
    args.api_base = args.api_base.rstrip("/")
    args.comfy = args.comfy.rstrip("/")
    return args


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    if not args.token:
        log("error: TRELLIS_WORKER_TOKEN (or --token) is required")
        write_status(args.status_file, worker_id=args.worker_id, state="fatal", last_error="TRELLIS_WORKER_TOKEN ontbreekt")
        return 2
    if not args.mock and not Path(args.work_root).exists():
        Path(args.work_root).mkdir(parents=True, exist_ok=True)
    lock = acquire_instance_lock(args.lock_file)
    if lock is None:
        log("worker draait al (lock bezet); stop")
        return 3
    stop = {"flag": False}

    def handle_signal(_signum: int, _frame: Any) -> None:
        stop["flag"] = True

    signal.signal(signal.SIGINT, handle_signal)
    signal.signal(signal.SIGTERM, handle_signal)
    log(f"worker {args.worker_id} -> {args.api_base} ({'mock' if args.mock else 'TRELLIS pipeline'})")
    pipeline_holder: dict[str, Any] = {}
    processed = 0
    pause_logged = False
    comfy_logged = False
    write_status(args.status_file, worker_id=args.worker_id, state="starting")
    try:
        while not stop["flag"]:
            if args.pause_file and os.path.exists(args.pause_file):
                # ComfyUI draait alleen als Merlijn afwezig is: claim geen nieuw werk.
                if not pause_logged:
                    log("ComfyUI alleen bij afwezigheid (pauze-vlag); wacht met nieuw werk")
                    pause_logged = True
                write_status(args.status_file, worker_id=args.worker_id, state="paused", paused=True, job_id=None)
                time.sleep(max(0.5, min(5.0, args.poll)))
                continue
            pause_logged = False
            if not args.mock and not comfy_reachable(args.comfy):
                # Eerst ComfyUI bereikbaar, dan pas claimen; anders hangt de job geclaimd vast.
                if not comfy_logged:
                    log("ComfyUI niet bereikbaar; wacht met nieuw werk (nog geen job claimen)")
                    comfy_logged = True
                write_status(
                    args.status_file,
                    worker_id=args.worker_id,
                    state="comfy-down",
                    paused=False,
                    comfy_reachable=False,
                    job_id=None,
                )
                time.sleep(max(0.5, min(5.0, args.poll)))
                continue
            comfy_logged = False
            try:
                job = fetch_next_job(args.api_base, args.token, args.worker_id)
            except FatalWorkerError:
                raise
            except WorkerError as exc:
                log(f"poll failed: {exc}")
                write_status(args.status_file, worker_id=args.worker_id, state="api-error", last_error=compact_error(exc))
                if args.once:
                    return 1
                time.sleep(max(0.5, args.poll))
                continue
            if job is None:
                write_status(
                    args.status_file,
                    worker_id=args.worker_id,
                    state="idle",
                    paused=False,
                    comfy_reachable=True,
                    job_id=None,
                    polled_at=time.time(),
                )
                if args.once:
                    log("no queued job")
                    return 0
                time.sleep(max(0.2, args.poll))
                continue
            write_status(
                args.status_file,
                worker_id=args.worker_id,
                state="forging",
                paused=False,
                comfy_reachable=True,
                job_id=job.get("id"),
                job_slug=job.get("target_slug"),
                job_started_at=time.time(),
            )
            outcome = process_job(job, args, pipeline_holder)
            processed += 1
            if outcome == "completed":
                write_status(
                    args.status_file,
                    state="idle",
                    job_id=None,
                    last_completed_at=time.time(),
                    last_completed_job=job.get("id"),
                    last_completed_slug=job.get("target_slug"),
                    last_error=None,
                )
            else:
                write_status(args.status_file, state="idle", job_id=None, last_failed_job=job.get("id"), last_failed_at=time.time())
                if not args.once:
                    # Kleine pauze na een fout: niet meteen dezelfde job opnieuw claimen.
                    time.sleep(max(1.0, args.poll))
            if args.once or (args.max_jobs > 0 and processed >= args.max_jobs):
                break
    except FatalWorkerError as exc:
        log(f"fatal: {exc}")
        write_status(args.status_file, worker_id=args.worker_id, state="fatal", last_error=compact_error(exc))
        return 2
    except KeyboardInterrupt:
        log("worker gestopt (onderbroken)")
    finally:
        try:
            if lock not in (True, None):
                lock.close()
        except OSError:
            pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
