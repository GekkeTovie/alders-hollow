#!/usr/bin/env python3
"""Interieurs afstemmen op de TRELLIS-gebouwen (18-12-2026).

Leest de kamerconfigs uit apps/server/config/interiors/<gebouw>.json en de
catalogus D:/alder-assets/interior_assets.json, bouwt prompts die de stijl en
materialen van het huidige TRELLIS-gebouw volgen, genereert bronbeeld + mesh
via de bestaande asset_pipeline (ComfyUI op 127.0.0.1:8188), lijnt de GLB
exact uit op de collider/room en exporteert naar
apps/web/public/assets/models/interiors/<gebouw>/<prop>.glb.

Gebruik:
  python scripts/trellis/interior-sync.py prompts [--ids a,b | --missing]
  python scripts/trellis/interior-sync.py images [--ids a,b | --missing] [--force] [--bridge landmark_shrine]
  python scripts/trellis/interior-sync.py meshes [--ids a,b | --missing] [--landmarks]
  python scripts/trellis/interior-sync.py status

De GPU wordt gedeeld met llama-server en de item-forge worker: alle prompts
worden vooraf in de ComfyUI-wachtrij gezet (zonder /free), zodat TRELLIS tussen
de opdrachten geladen blijft en er geen modelwissel per prop nodig is.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
import traceback
from pathlib import Path

os.environ.setdefault("ALDER_T2I_STEPS", "16")
os.environ.setdefault("ALDER_TRELLIS_SAMPLER", "euler")
os.environ.setdefault("ALDER_TRELLIS_KEEP_MODELS", "1")
os.environ.setdefault("ALDER_TRELLIS_TEXTURE_STEPS", "3")

REPO = Path(__file__).resolve().parents[2]
WORK = Path("D:/alder-assets")
TOOLS = WORK / "tools"
RAW = WORK / "raw"
LOGS = WORK / "logs"
INTERIOR_CATALOG = WORK / "interior_assets.json"
REVAMP_CATALOG = WORK / "revamp_buildings.json"
CONFIG_DIR = REPO / "apps/server/config/interiors"
INTERIOR_PUBLIC = REPO / "apps/web/public/assets/models/interiors"
LOG_FILE = LOGS / "interior_sync.log"

sys.path.insert(0, str(TOOLS))
try:  # alleen de generatie-opdrachten (images/meshes/...) hebben D:/alder-assets nodig
    import asset_pipeline as ap  # noqa: E402
except Exception:  # noqa: BLE001
    ap = None


def _need_ap() -> None:
    if ap is None:
        raise RuntimeError("D:/alder-assets/tools/asset_pipeline ontbreekt; prompts/status/profile werken wel, genereren niet")

BUILDINGS = ["roost", "atelier", "terminal", "archive", "watchtower", "sound_corner", "museum_newsstand"]

# Stijl per gebouw, afgeleid van het huidige TRELLIS-model (prompt, bronbeeld
# en de dominante kleuren uit de 512-texture van de gebouw-GLB).
STYLE = {
    "roost": {
        "label": "The Roost",
        "exterior": "small stone owl tower with a steep slate roof and warm copper lantern accents",
        "materials": "dark slate grey stone, warm brown timber, aged copper trim and a soft amber window glow",
        "palette": "slate grey #363832 and #615847, warm brown #44200E and #67391E, copper #C1762F and amber #FFB84C",
    },
    "atelier": {
        "label": "Alchemy Atelier",
        "exterior": "timber alchemy workshop with a crooked slate-blue tiled roof and an easel",
        "materials": "weathered timber, slate-blue roof tiles, aged copper fittings and glass flasks",
        "palette": "weathered timber #3E2B1F and #594B3F, grey-brown #706759, slate-blue #5B6563, copper #C1762F",
    },
    "terminal": {
        "label": "The Old Terminal",
        "exterior": "retro teal CRT terminal booth with a glowing green screen",
        "materials": "weathered teal painted boards, dark retro casing, aged brass and a soft green screen glow",
        "palette": "teal #486C60 and #408677, dark teal #2F4C45, weathered wood #31231A, copper #C1762F and green #5CE28D",
    },
    "archive": {
        "label": "The Ruins / Old Cellar",
        "exterior": "old mossy stone cellar ruin with an arched doorway and built-in bookshelves",
        "materials": "mossy grey stone blocks, dark oak, old parchment and soft moss",
        "palette": "moss green #303F2B and #567159, grey stone #525B43, dark shadow #18251B and copper #C1762F",
    },
    "watchtower": {
        "label": "Wooden Watchtower",
        "exterior": "wooden watchtower with cross-braced timber legs, a small lookout room and a plank roof",
        "materials": "warm weathered timber planks, dark iron straps, slate-teal roof and aged brass",
        "palette": "warm timber #5B3B29 and #75513D, pale wood #9C745E, dark wood #3F2B17 and copper #C1762F",
    },
    "sound_corner": {
        "label": "Sound Corner",
        "exterior": "little music room with an upright piano and mini synth, timber walls and a warm lamp",
        "materials": "teal painted timber, dark walnut, aged brass, ivory keys and a soft warm lamp glow",
        "palette": "teal #4E524D and #5B6563, dark walnut #403127, warm brown #533826, copper #C1762F and amber #FFB84C",
    },
    "museum_newsstand": {
        "label": "Micro-Museum & Newsstand",
        "exterior": "teal kiosk pavilion with a striped awning and a small glass display window",
        "materials": "deep teal painted boards, cream striped awning fabric, dark wood counter, aged brass and glass display",
        "palette": "deep teal #1F3838 and #495955, grey-teal #5E746E, dark wood #39342F and #543C2F, copper #C1762F",
    },
}

# Beschrijving per prop (basis voor de prompt; stijl en maat komen uit het gebouw).
DESC = {
    "roost_desk": "Small wooden writing desk with a worn top, an inkwell, a quill and a rolled parchment",
    "roost_chair": "Simple wooden chair with a curved backrest and woven seat",
    "roost_bookshelf": "Tall oak bookshelf filled with rolled parchments, old leather books and small scroll boxes",
    "roost_nest": "Round woven owl sleeping nest of twigs, dry leaves and soft moss with a folded blanket",
    "roost_lantern": "Standing brass floor lantern with a warm amber glass flame and a hooked top",
    "roost_rug": "Flat woven rectangular rug with simple geometric borders in muted rust and dusk blue, thin and lying flat",
    "atelier_workbench": "Heavy alchemist workbench with glass flasks, a mortar, small vials and a dark wooden shelf",
    "atelier_flask_rack": "Wooden shelf rack holding rows of glass potion flasks in green, amber and deep blue",
    "atelier_alembic": "Copper and glass alchemical alembic still on a small stone burner base",
    "atelier_crystal_stand": "Brass stand holding a cluster of glowing teal alchemy crystals",
    "atelier_cauldron": "Round cast-iron cauldron on three stone feet with glowing green potion inside",
    "atelier_stool": "Simple three-legged wooden workshop stool",
    "terminal_computer_desk": "Retro metal computer desk with a built-in keyboard tray and cable grommets",
    "terminal_crt_monitor": "Bulky beige-grey CRT computer monitor with a glowing green screen",
    "terminal_chair": "Retro swivel office chair with worn blue fabric seat and a round base",
    "terminal_mug": "One single ceramic coffee mug with a chipped rim, an empty mug only. Standing alone on a plain light grey studio background, full mug in frame, close product shot, no teapot, no other objects, no room, no walls, no table, no building, no scenery, no collage, no multiple views, no people, no text",
    "terminal_pinboard": "Flat rectangular cork pinboard with pinned paper notes, small cards and dangling colored cables, seen from the front",
    "terminal_plant": "Small potted houseplant in a clay pot with a few broad green leaves",
    "archive_shelf": "Tall dark wooden archive cabinet packed with labeled folders, ledgers and rolled papers, seen from the front",
    "archive_reading_table": "Long reading table with an open old book, a candle and a stack of documents",
    "archive_book_cart": "A small wooden library book cart with four black iron wheels and a handle, loaded with a few stacked old leather books. One single cart in one single view, standing alone on a plain light grey studio background, full cart in frame, product shot, no room, no walls, no floor, no building, no scenery, no collage, no multiple views, no grid, no people, no text",
    "archive_globe": "Antique celestial globe with brass meridian ring on a turned wooden stand",
    "archive_armchair": "Deep tufted reading armchair in worn burgundy leather with rolled armrests",
    "archive_floor_lamp": "Tall brass reading lamp with a pleated fabric shade and warm amber light",
    "watchtower_telescope": "Brass telescope tube mounted on a wooden tripod, angled toward the night sky",
    "watchtower_star_table": "A round wooden table with four legs, its top covered by an unrolled paper star chart with a brass compass and dividers lying on it. One single table in one single view from slightly above, standing alone on a plain light grey studio background, full table in frame, product shot, no room, no walls, no building, no scenery, no flat lay, no knolling, no collage, no multiple views, no people, no text",
    "watchtower_chest": "A sturdy wooden storage chest with iron corner straps and a brass latch, closed lid. One single chest in one single view from a slight front-side angle, standing alone on a plain light grey studio background, full chest in frame, product shot, no room, no walls, no building, no scenery, no collage, no multiple views, no grid, no people, no text",
    "watchtower_stool": "Small folding wooden stool with a canvas seat",
    "watchtower_lantern": "Compact brass storm lantern with a wire handle and warm glowing glass",
    "watchtower_chart_shelf": "Narrow wooden rack with rolled star maps and charts stacked in compartments",
    "sound_piano": "Old upright piano with worn ivory keys, dark wood panels and a brass candle holder on top, seen from the front",
    "sound_synth_rack": "Modular synth rack with rows of copper patch cables, knobs and tiny glowing amber lights",
    "sound_speaker_stack": "Stack of vintage wooden speakers with round paper cones and aged brass corners",
    "sound_stool": "Round wooden piano stool with a worn red cushion and four turned legs",
    "sound_record_cabinet": "Wooden record cabinet with slightly open doors and rows of vinyl record sleeves",
    "sound_wall_panel": "Flat rectangular acoustic wall panel of dark timber slats with soft copper trim, seen from the front, thin depth",
    "museum_display_case": "A tall glass display cabinet with a dark wooden base, framed glass top and small curiosities inside. One single cabinet in one single view from the front, standing alone on a plain light grey studio background, full cabinet in frame, product shot, no room, no walls, no building, no scenery, no collage, no multiple views, no row of cases, no people, no text",
    "museum_newsstand_rack": "Wooden newsstand rack with folded newspapers and magazine shelves",
    "museum_reading_desk": "Reading desk with an open book and a small brass lamp with warm amber glow",
    "museum_fossil_cabinet": "Glass fossil cabinet with shelves of small stone fossils and brass labels, seen from the front",
    "museum_magazine_table": "A low wooden side table with slim legs, a small stack of magazines and one tiny potted plant on top. One single piece of furniture in one single view, standing alone on a plain light grey studio background, full table in frame, product shot, no room, no walls, no building, no scenery, no shelf, no collage, no multiple views, no people, no text",
    "museum_postcard_stand": "Rotating postcard stand of dark wood and brass with rows of blank postcards",
}

LANDMARKS = ["landmark_shrine", "landmark_night_market", "landmark_payphone", "landmark_old_bridge"]


def log(msg: str) -> None:
    line = f"[{time.strftime('%Y-%m-%d %H:%M:%S')}] {msg}"
    print(line, flush=True)
    LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
    with LOG_FILE.open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def load_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def save_json(path: Path, data) -> None:
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def room_config(building: str):
    return load_json(CONFIG_DIR / f"{building}.json")


def prop_target(building: str, pid: str):
    """Collider-afmetingen (breedte, hoogte, diepte) van een prop uit de kamerconfig."""
    room = room_config(building)
    prop = next(p for p in room["props"] if p["id"] == pid)
    col = prop["collider"]
    if col["type"] == "box":
        w, h, d = float(col["width"]), float(col["height"]), float(col["depth"])
    else:
        w = d = round(float(col["radius"]) * 2, 2)
        h = float(col["height"])
    return w, h, d, prop, room


def interior_ids(catalog: dict, only_missing: bool = False):
    order = []
    for building in BUILDINGS:
        room = room_config(building)
        for prop in room["props"]:
            pid = prop["id"]
            if pid in catalog:
                order.append(pid)
            if only_missing and (INTERIOR_PUBLIC / building / f"{pid}.glb").exists():
                order = [x for x in order if x != pid]
    return order


STRICT_FIX = {
    "roost_rug": "Flat woven textile rug only, seen from a slightly raised angle, thin low profile, lies flat on the ground, not a building",
    "terminal_crt_monitor": "Old beige-grey CRT monitor with a curved green glowing screen on a small swivel base, one single small device",
    "terminal_mug": "Chipped ceramic coffee mug beside a small clear glass teapot, two small tabletop objects",
    "archive_reading_table": "Long dark wooden reading table with turned legs, an open old book, a candle and a stack of documents, one single piece of furniture",
    "archive_book_cart": "Small wooden library book cart on four iron wheels, loaded with a few stacked old books",
    "watchtower_telescope": "Antique brass refractor telescope tube on a wooden tripod, standing alone, angled upward",
    "watchtower_star_table": "Round wooden table covered with an unrolled paper star chart, a compass and small brass instruments, one single piece of furniture",
    "watchtower_chest": "Sturdy wooden chest with iron corner straps and a brass latch, closed lid, one single chest",
    "watchtower_stool": "Small low folding stool with a canvas seat and crossed wooden legs",
    "sound_piano": "Old dark-wood upright piano with worn ivory keys and a brass candle holder on top, front view, one single piano",
    "sound_synth_rack": "Rack-mounted modular synthesizer in a wooden cabinet with rows of knobs, small patch cables and tiny amber lights, front view",
    "sound_stool": "Small round wooden piano stool with a worn red cushion and four turned legs, a low stool only",
    "sound_wall_panel": "Flat thin rectangular acoustic wall panel of dark timber slats with a soft copper trim, front view, shown straight on",
    "museum_display_case": "Glass display cabinet with a dark wooden base and framed glass top showing small curiosities, one single cabinet",
    "museum_reading_desk": "Compact wooden reading desk with an open book and a small brass lamp with warm amber glow, one single piece of furniture",
    "museum_magazine_table": "Low wooden side table with a small stack of magazines and a tiny potted plant, one single piece of furniture",
}


def build_prompt(pid: str, building: str, w: float, h: float, d: float) -> str:
    st = STYLE[building]
    desc = DESC.get(pid)
    if not desc:
        room = room_config(building)
        desc = next(p["name"] for p in room["props"] if p["id"] == pid)
    if pid in STRICT_FIX:
        return (
            f"{desc}. {STRICT_FIX[pid]}. One single isolated object centered on a plain light grey studio background, "
            f"whole object in frame, product shot, no room, no walls, no floor, no building, no scenery, no people, no text. "
            f"Low-poly stylized game prop; materials: {st['materials']}; palette: {st['palette']}; about {w:.2f} m wide, "
            f"{h:.2f} m high and {d:.2f} m deep. Clean silhouette, matte hand-painted finish, grounded, game-ready 3D asset."
        )
    return (
        f"{desc}. Low-poly stylized game prop for {st['label']} interior, matching the current TRELLIS building "
        f"({st['exterior']}): made of {st['materials']}; palette of {st['palette']}; about {w:.2f} m wide, "
        f"{h:.2f} m high and {d:.2f} m deep. Clean silhouette, matte hand-painted finish, grounded, "
        f"no text, no characters, game-ready 3D asset."
    )


def prepare_catalog(ids, write=True):
    """Werkt prompts en maten in interior_assets.json bij op basis van de kamerconfigs."""
    cat = load_json(INTERIOR_CATALOG)
    changed = 0
    prefix = {"roost": "roost_", "atelier": "atelier_", "terminal": "terminal_", "archive": "archive_",
              "watchtower": "watchtower_", "sound_corner": "sound_", "museum_newsstand": "museum_"}
    for pid in ids:
        entry = cat[pid]
        building = entry.get("building_id") or next(b for b in BUILDINGS if pid.startswith(prefix[b]))
        w, h, d, prop, room = prop_target(building, pid)
        entry["building_id"] = building
        entry["width_m"], entry["height_m"], entry["depth_m"] = w, h, d
        entry["repo_path"] = f"assets/models/interiors/{building}/{pid}.glb"
        entry["prompt"] = build_prompt(pid, building, w, h, d)
        entry.setdefault("seed", 12345)
        entry.setdefault("texture_size", 512)
        changed += 1
        cat[pid] = entry
    if write:
        save_json(INTERIOR_CATALOG, cat)
    return cat


# --------------------------- ComfyUI queue helpers ---------------------------

def submit_prompt(prompt: dict, label: str) -> str:
    _need_ap()
    resp = ap.api("/prompt", {"prompt": prompt, "client_id": ap.CLIENT_ID})
    if resp.get("node_errors"):
        raise RuntimeError(f"{label} validation error: {json.dumps(resp['node_errors'])[:1500]}")
    pid = resp.get("prompt_id")
    if not pid:
        raise RuntimeError(f"{label}: no prompt_id ({resp})")
    log(f"{label}: queued {pid}")
    return pid


def wait_prompt(pid: str, label: str, timeout: int = 7200) -> dict:
    _need_ap()
    t0 = time.time()
    last = 0
    misses = 0
    while time.time() - t0 < timeout:
        try:
            hist = ap.api(f"/history/{pid}", timeout=30)
        except Exception:
            hist = {}
        entry = hist.get(pid)
        if entry:
            status = entry.get("status", {})
            if status.get("status_str") == "error":
                raise RuntimeError(f"{label} failed: {json.dumps(status.get('messages', []))[-1500:]}")
            if status.get("completed") or entry.get("outputs"):
                log(f"{label}: done in {time.time() - t0:.1f}s")
                return entry
        else:
            try:
                q = ap.api("/queue", timeout=15)
                ids = [p[1] for p in q.get("queue_running", [])] + [p[1] for p in q.get("queue_pending", [])]
            except Exception:
                ids = None
            if ids is not None and pid not in ids:
                misses += 1
                if misses >= 5:
                    raise RuntimeError(f"{label}: disappeared from queue")
            else:
                misses = 0
        if time.time() - last > 60:
            last = time.time()
            log(f"  {label}: running ({time.time() - t0:.0f}s)")
        time.sleep(1.0)
    raise RuntimeError(f"{label} timed out")


def image_from_result(entry: dict) -> Path | None:
    for out in entry.get("outputs", {}).values():
        for img in out.get("images", []):
            if img.get("type", "output") == "output":
                return ap.OUT_DIR / img.get("subfolder", "") / img["filename"]
    return None


def glb_from_result(entry: dict) -> tuple[Path | None, list[Path]]:
    _need_ap()
    found = []
    for s in ap.walk_strings(entry.get("outputs", {})):
        if isinstance(s, str) and s.lower().endswith(".glb"):
            gp = Path(s)
            if not gp.is_absolute():
                gp = ap.OUT_DIR / s
            if gp.exists() and gp not in found:
                found.append(gp)
    if not found:
        return None, []
    textured = [g for g in found if "whitemesh" not in g.name.lower()]
    return (textured or found)[0], found


def submit_t2i(pid: str, entry: dict) -> str:
    _need_ap()
    tw, th = ap.pick_canvas(entry)
    entry["canvas"] = f"{tw}x{th}"
    prompt = ap.build_t2i_prompt(entry["prompt"], int(entry.get("seed", 12345)), f"alder-assets/{pid}", tw, th)
    return submit_prompt(prompt, f"{pid} text->image")


def store_source(pid: str, entry: dict, res: dict, seconds: float) -> None:
    img = image_from_result(res)
    if img is None or not img.exists():
        raise RuntimeError(f"{pid}: no source image in outputs")
    d = RAW / pid
    d.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(img, d / "source.png")
    t2i = d / "t2i"
    t2i.mkdir(exist_ok=True)
    shutil.copyfile(img, t2i / img.name)
    entry["image_seconds"] = round(seconds, 1)
    entry["canvas"] = entry.get("canvas")
    log(f"{pid}: source image -> {d / 'source.png'}")


def input_image_for(pid: str) -> str:
    src = RAW / pid / "source.png"
    if not src.exists():
        raise FileNotFoundError(f"{pid}: missing source.png")
    ap.IN_DIR.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha1(src.read_bytes()).hexdigest()[:8]
    in_name = f"alder-{pid}_{digest}.png"
    target = ap.IN_DIR / in_name
    if not target.exists():
        shutil.copyfile(src, target)
    return in_name


def submit_mesh(pid: str, budget: int, seed: int = 12345) -> str:
    _need_ap()
    in_name = input_image_for(pid)
    big = budget >= 8000
    prompt = ap.build_trellis_prompt(
        in_name,
        f"alder_{pid}",
        int(seed),
        max(1, int(budget * 0.95)),
        texture_size=512,
        texture_steps=3,
        pre_faces=100000,
        sparse_steps=8 if big else 6,
        shape_steps=8 if big else 6,
        reconstruct_resolution=512,
    )
    prompt["194"]["inputs"]["remove_background"] = not ap.has_transparent_alpha(RAW / pid / "source.png")
    return submit_prompt(prompt, f"{pid} TRELLIS.2")


# ------------------------------ finalize/export ------------------------------

def fit_exact(name: str, w: float, h: float, d: float) -> None:
    """Lijnt een gefinaliseerde GLB exact uit op de doelmaat (binnen 0,5 cm)."""
    _need_ap()
    import trimesh
    from PIL import Image as _PImage  # noqa: F401

    glb = RAW / name / "model.glb"
    meta_p = RAW / name / "meta.json"
    meta = load_json(meta_p)
    cur = meta["dimensions_m"]
    diffs = (abs(cur["width_x"] - w), abs(cur["height_y"] - h), abs(cur["depth_z"] - d))
    if max(diffs) <= 0.005:
        return
    mesh = trimesh.load(str(glb), force="mesh")
    if isinstance(mesh, trimesh.Scene):
        mesh = mesh.dump(concatenate=True)
    ext = mesh.extents
    if min(ext) <= 1e-6:
        return
    mesh.apply_scale([w / ext[0], h / ext[1], d / ext[2]])
    bounds = mesh.bounds
    center = mesh.bounds.mean(axis=0)
    mesh.apply_translation([-center[0], -bounds[0][1], -center[2]])
    glb.write_bytes(mesh.export(file_type="glb"))
    st = ap.glb_stats(glb)
    tex = (meta.get("material") or {}).get("texture")
    meta.update({
        "triangles": st["triangles"],
        "vertices": st["vertices"],
        "bytes": st["bytes"],
        "dimensions_m": {"width_x": round(float(mesh.extents[0]), 3), "height_y": round(float(mesh.extents[1]), 3),
                         "depth_z": round(float(mesh.extents[2]), 3)},
        "bounds_min": [round(float(v), 3) for v in mesh.bounds[0]],
        "bounds_max": [round(float(v), 3) for v in mesh.bounds[1]],
    })
    save_json(meta_p, meta)
    try:
        ap.render_preview(glb, RAW / name / "preview.png")
    except Exception as exc:  # noqa: BLE001
        log(f"{name}: preview failed after fit_exact: {exc}")
    log(f"{name}: exact fit {cur} -> {meta['dimensions_m']}")


def finalize_and_export(pid: str, entry: dict) -> None:
    _need_ap()
    d = RAW / pid
    ap.finalize(
        pid,
        height_m=float(entry["height_m"]),
        width_m=float(entry["width_m"]),
        depth_m=float(entry["depth_m"]),
        budget=int(entry["budget"]),
        force=True,
    )
    fit_exact(pid, float(entry["width_m"]), float(entry["height_m"]), float(entry["depth_m"]))
    cat = load_json(INTERIOR_CATALOG)
    save_json(INTERIOR_CATALOG, cat)
    r = subprocess.run(
        [sys.executable, str(TOOLS / "interior_export.py"), "--only", pid],
        cwd=str(TOOLS), capture_output=True, text=True, timeout=600,
    )
    for line in (r.stdout or "").strip().splitlines():
        log(f"export {line}")
    if r.returncode != 0 or "SKIP" in (r.stdout or ""):
        log(f"{pid}: export failed rc={r.returncode} stderr={r.stderr[-500:]}")
        raise RuntimeError(f"{pid}: export failed")
    # controleer de geëxporteerde GLB
    target = INTERIOR_PUBLIC / entry["building_id"] / f"{pid}.glb"
    meta = load_json(d / "meta.json")
    dims = meta["dimensions_m"]
    ok = (abs(dims["width_x"] - entry["width_m"]) <= 0.02 and abs(dims["height_y"] - entry["height_m"]) <= 0.02
          and abs(dims["depth_z"] - entry["depth_m"]) <= 0.02)
    log(f"{pid}: exported {target.relative_to(REPO)} tris={meta['triangles']} dims={dims} size_ok={ok}")


def store_raw(slug: str, res: dict) -> Path:
    glb, found = glb_from_result(res)
    if glb is None:
        raise RuntimeError(f"{slug}: TRELLIS finished but no GLB; outputs={json.dumps(res.get('outputs', {}))[:500]}")
    d = RAW / slug
    d.mkdir(parents=True, exist_ok=True)
    target = d / "raw.glb"
    if glb.resolve() == target.resolve():
        pass
    else:
        shutil.move(str(glb), str(target))
    for extra in found:
        if extra.exists() and extra.resolve() != target.resolve():
            try:
                shutil.move(str(extra), str(d / extra.name))
            except OSError:
                pass
    return target


def finalize_and_export_landmark(slug: str, entry: dict) -> None:
    _need_ap()
    ap.finalize(
        slug,
        height_m=float(entry["height_m"]),
        width_m=float(entry["width_m"]),
        depth_m=float(entry["depth_m"]),
        budget=int(entry["budget"]),
        force=True,
    )
    fit_exact(slug, float(entry["width_m"]), float(entry["height_m"]), float(entry["depth_m"]))
    import revamp_buildings as rb
    rb.export(only={slug})
    log(f"{slug}: landmark finalized + exported")


# --------------------------------- commands ----------------------------------

def cmd_prompts(args):
    cat = load_json(INTERIOR_CATALOG)
    ids = args.ids.split(",") if args.ids else interior_ids(cat, only_missing=args.missing)
    cat = prepare_catalog(ids)
    for pid in ids:
        e = cat[pid]
        log(f"PROMPT {pid} [{e['building_id']}] {e['width_m']}x{e['height_m']}x{e['depth_m']} m: {e['prompt']}")


def cmd_images(args):
    cat = load_json(INTERIOR_CATALOG)
    ids = args.ids.split(",") if args.ids else interior_ids(cat, only_missing=not args.force)
    cat = prepare_catalog(ids)
    queue = []
    for pid in ids:
        src = RAW / pid / "source.png"
        if src.exists() and not args.force:
            log(f"{pid}: source.png exists, skipping")
            continue
        entry = cat[pid]
        t0 = time.time()
        pid_q = submit_t2i(pid, entry)
        queue.append((pid, pid_q, t0))
    save_json(INTERIOR_CATALOG, cat)
    bridge = None
    if args.bridge:
        rcat = load_json(REVAMP_CATALOG)
        rentry = rcat[args.bridge]
        bridge_q = submit_mesh(args.bridge, int(rentry["budget"]), int(rentry.get("seed", 12345)))
        bridge = (args.bridge, bridge_q, time.time(), rentry)
    failures = []
    for pid, qid, t0 in queue:
        try:
            res = wait_prompt(qid, f"{pid} text->image")
            entry = cat[pid]
            store_source(pid, entry, res, time.time() - t0)
            save_json(INTERIOR_CATALOG, cat)
        except Exception as exc:  # noqa: BLE001
            log(f"{pid}: IMAGE FAILED {type(exc).__name__}: {exc}")
            traceback.print_exc()
            failures.append(pid)
    if bridge:
        slug, qid, t0, rentry = bridge
        try:
            res = wait_prompt(qid, f"{slug} TRELLIS.2")
            store_raw(slug, res)
            rentry["mesh_seconds"] = round(time.time() - t0, 1)
            rcat = load_json(REVAMP_CATALOG)
            rcat[slug] = rentry
            save_json(REVAMP_CATALOG, rcat)
            finalize_and_export_landmark(slug, rentry)
        except Exception as exc:  # noqa: BLE001
            log(f"{slug}: MESH FAILED {type(exc).__name__}: {exc}")
            traceback.print_exc()
            failures.append(slug)
    log(f"images klaar: {len(queue) - len([f for f in failures if f not in (args.bridge,)])} ok, failures={failures}")
    return 1 if failures else 0


# --------------------------- gebundelde ComfyUI-prompts ---------------------------

def build_t2i_merged(ids, cat):
    """Bouwt één ComfyUI-prompt met alle T2I-beelden; het SDXL-model wordt één keer geladen."""
    _need_ap()
    base = ap.build_t2i_prompt("x", 1, "x")
    merged = {"ckpt": base["1"],
              "neg": {"class_type": base["3"]["class_type"],
                      "inputs": {"text": base["3"]["inputs"]["text"], "clip": ["ckpt", 1]}}}
    jobs = []
    for idx, pid in enumerate(ids):
        entry = cat[pid]
        tw, th = ap.pick_canvas(entry)
        entry["canvas"] = f"{tw}x{th}"
        full = ap.build_t2i_prompt(entry["prompt"], int(entry.get("seed", 12345)), f"alder-assets/{pid}", tw, th)
        mp = {"1": "ckpt", "2": f"p{idx}_pos", "3": "neg", "4": f"p{idx}_latent",
              "5": f"p{idx}_ks", "6": f"p{idx}_vae", "7": f"p{idx}_save"}
        for old, new in mp.items():
            if new in merged:
                continue
            node = json.loads(json.dumps(full[old]))
            for k, v in list(node["inputs"].items()):
                if isinstance(v, list) and len(v) == 2 and isinstance(v[0], str) and v[0] in mp and isinstance(v[1], int):
                    node["inputs"][k] = [mp[v[0]], v[1]]
            merged[new] = node
        jobs.append((pid, f"p{idx}_save"))
    return merged, jobs


def cmd_images_batch(args):
    cat = load_json(INTERIOR_CATALOG)
    ids = args.ids.split(",")
    cat = prepare_catalog(ids)
    merged, jobs = build_t2i_merged(ids, cat)
    log(f"images-batch: {len(jobs)} beelden in 1 ComfyUI-prompt ({len(merged)} nodes)")
    t0 = time.time()
    try:
        qid = submit_prompt(merged, f"batch-{len(jobs)} text->image")
    except Exception as exc:  # noqa: BLE001
        log(f"images-batch: indienen mislukt: {exc}")
        raise
    res = wait_prompt(qid, f"batch-{len(jobs)} text->image", timeout=14400)
    elapsed = time.time() - t0
    ok = 0
    fails = []
    for pid, node_id in jobs:
        out = (res.get("outputs") or {}).get(node_id) or {}
        img = None
        for im in out.get("images", []):
            if im.get("type", "output") == "output":
                img = ap.OUT_DIR / im.get("subfolder", "") / im["filename"]
                break
        if img is None or not img.exists():
            fails.append(pid)
            log(f"{pid}: geen bronbeeld in batch-output")
            continue
        d = RAW / pid
        d.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(img, d / "source.png")
        t2i = d / "t2i"
        t2i.mkdir(exist_ok=True)
        shutil.copyfile(img, t2i / img.name)
        cat[pid]["image_seconds"] = round(elapsed / len(jobs), 1)
        ok += 1
        log(f"{pid}: source image -> {d / 'source.png'}")
    save_json(INTERIOR_CATALOG, cat)
    log(f"images-batch klaar: {ok} ok, failures={fails}")
    return 1 if fails else 0


def mesh_prompt_for(pid, entry):
    _need_ap()
    in_name = input_image_for(pid)
    budget = int(entry["budget"])
    big = budget >= 8000
    prompt = ap.build_trellis_prompt(
        in_name, f"alder_{pid}", int(entry.get("seed", 12345)), max(1, int(budget * 0.95)),
        texture_size=512, texture_steps=3, pre_faces=100000,
        sparse_steps=8 if big else 6, shape_steps=8 if big else 6, reconstruct_resolution=512,
    )
    prompt["194"]["inputs"]["remove_background"] = not ap.has_transparent_alpha(RAW / pid / "source.png")
    return prompt


def build_trellis_merged(items):
    """Eén ComfyUI-prompt met meerdere TRELLIS-jobs; de model-loader (node 39) wordt gedeeld."""
    merged = {}
    jobs = []
    shared = {"39"}
    for k, (kind, pid, entry) in enumerate(items):
        full = mesh_prompt_for(pid, entry)
        mp = {old: (old if old in shared else f"j{k}_{old}") for old in full}
        for old, node in full.items():
            new = mp[old]
            if new in merged:
                continue
            node = json.loads(json.dumps(node))
            for key, v in list(node["inputs"].items()):
                if isinstance(v, list) and len(v) == 2 and isinstance(v[0], str) and v[0] in mp and isinstance(v[1], int):
                    node["inputs"][key] = [mp[v[0]], v[1]]
            merged[new] = node
        jobs.append((kind, pid, mp["262"], mp["203"]))
    return merged, jobs


def cmd_meshes_batch(args):
    cat = load_json(INTERIOR_CATALOG)
    rcat = load_json(REVAMP_CATALOG)
    ids = args.ids.split(",") if args.ids else []
    if ids:
        cat = prepare_catalog(ids)
    all_items = []
    if args.landmarks:
        for slug in args.landmarks.split(","):
            items = ("landmark", slug, rcat[slug])
            if not (RAW / slug / "source.png").exists():
                log(f"{slug}: geen source.png, overslaan")
                continue
            all_items.append(items)
    for pid in ids:
        if not (RAW / pid / "source.png").exists():
            log(f"{pid}: geen source.png, overslaan")
            continue
        all_items.append(("interior", pid, cat[pid]))
    chunk = int(getattr(args, "chunk", 0) or 0)
    chunks = [all_items[i:i + chunk] for i in range(0, len(all_items), chunk)] if chunk > 0 else [all_items]
    log(f"meshes-batch: {len(all_items)} jobs in {len(chunks)} prompt(en), chunk={chunk or len(all_items)}")
    failures = []
    for ci, items in enumerate(chunks):
        if not items:
            continue
        names = [it[1] for it in items]
        merged, jobs = build_trellis_merged(items)
        log(f"meshes-batch {ci + 1}/{len(chunks)}: {', '.join(names)} ({len(merged)} nodes)")
        t0 = time.time()
        try:
            qid = submit_prompt(merged, f"trel-batch-{ci + 1}")
            res = wait_prompt(qid, f"trel-batch-{ci + 1}", timeout=28800)
        except Exception as exc:  # noqa: BLE001
            log(f"meshes-batch {ci + 1}: prompt mislukt: {type(exc).__name__}: {exc}")
            failures.extend(names)
            continue
        elapsed = time.time() - t0
        outputs = res.get("outputs") or {}
        for kind, pid, node_t, node_w in jobs:
            try:
                sub = {"outputs": {n: outputs[n] for n in (node_t, node_w) if n in outputs}}
                glb, found = glb_from_result(sub)
                if glb is None:
                    raise RuntimeError(f"no GLB in outputs ({list(sub['outputs'])})")
                d = RAW / pid
                d.mkdir(parents=True, exist_ok=True)
                target = d / "raw.glb"
                if glb.resolve() != target.resolve():
                    shutil.move(str(glb), str(target))
                for extra in found:
                    if extra.exists() and extra.resolve() != target.resolve():
                        try:
                            shutil.move(str(extra), str(d / extra.name))
                        except OSError:
                            pass
                if kind == "landmark":
                    rc = load_json(REVAMP_CATALOG)
                    rc[pid]["mesh_seconds"] = round(elapsed / max(1, len(jobs)), 1)
                    save_json(REVAMP_CATALOG, rc)
                    finalize_and_export_landmark(pid, rc[pid])
                else:
                    ic = load_json(INTERIOR_CATALOG)
                    ic[pid]["mesh_seconds"] = round(elapsed / max(1, len(jobs)), 1)
                    ic[pid]["image_seconds"] = ic[pid].get("image_seconds", 0)
                    save_json(INTERIOR_CATALOG, ic)
                    finalize_and_export(pid, ic[pid])
                log(f"{pid}: batch-export klaar")
            except Exception as exc:  # noqa: BLE001
                log(f"{pid}: BATCH MESH FAILED {type(exc).__name__}: {exc}")
                traceback.print_exc()
                failures.append(pid)
    log(f"meshes-batch klaar: {len(all_items) - len(failures)} ok, failures={failures}")
    return 1 if failures else 0


def cmd_meshes(args):
    cat = load_json(INTERIOR_CATALOG)
    ids = args.ids.split(",") if args.ids else interior_ids(cat, only_missing=True)
    cat = prepare_catalog(ids)
    jobs = []  # (kind, id, prompt_id, t0, entry)
    if args.landmarks:
        rcat = load_json(REVAMP_CATALOG)
        for slug in LANDMARKS:
            d = RAW / slug
            if all((d / f).exists() and (d / f).stat().st_size > 100 for f in ("model.glb", "preview.png", "meta.json")):
                log(f"{slug}: already done, skipping")
                continue
            if not (d / "source.png").exists():
                log(f"{slug}: no source.png, skipping")
                continue
            t0 = time.time()
            qid = submit_mesh(slug, int(rcat[slug]["budget"]), int(rcat[slug].get("seed", 12345)))
            jobs.append(("landmark", slug, qid, t0, rcat[slug]))
    for pid in ids:
        d = RAW / pid
        if not (d / "source.png").exists():
            log(f"{pid}: no source.png yet, skipping")
            continue
        t0 = time.time()
        qid = submit_mesh(pid, int(cat[pid]["budget"]), int(cat[pid].get("seed", 12345)))
        jobs.append(("interior", pid, qid, t0, cat[pid]))
    log(f"queue: {len(jobs)} TRELLIS jobs")
    failures = []
    for kind, name, qid, t0, entry in jobs:
        try:
            res = wait_prompt(qid, f"{name} TRELLIS.2")
            store_raw(name, res)
            entry["mesh_seconds"] = round(time.time() - t0, 1)
            save_json(REVAMP_CATALOG if kind == "landmark" else INTERIOR_CATALOG,
                      {**load_json(REVAMP_CATALOG if kind == "landmark" else INTERIOR_CATALOG), name: entry})
            if kind == "landmark":
                finalize_and_export_landmark(name, entry)
            else:
                finalize_and_export(name, entry)
        except Exception as exc:  # noqa: BLE001
            log(f"{name}: MESH FAILED {type(exc).__name__}: {exc}")
            traceback.print_exc()
            failures.append(name)
    log(f"meshes klaar: {len(jobs) - len(failures)} ok, failures={failures}")
    return 1 if failures else 0


def cmd_status(args):
    cat = load_json(INTERIOR_CATALOG)
    done = 0
    for building in BUILDINGS:
        room = room_config(building)
        line = []
        for p in room["props"]:
            pid = p["id"]
            exists = (INTERIOR_PUBLIC / building / f"{pid}.glb").exists()
            raw_ok = (RAW / pid / "model.glb").exists()
            line.append(f"{pid}:{'GLB' if exists else ('raw' if raw_ok else 'new')}")
            done += 1 if exists else 0
        print(f"{building:18s} " + " ".join(line))
    print(f"totaal in repo: {done}/42")


# ------------------------------- building profile -------------------------------

EXISTING_REVIEWED = ["roost_desk", "roost_chair", "roost_bookshelf", "roost_nest", "roost_lantern", "roost_rug",
                     "atelier_workbench", "atelier_flask_rack", "atelier_alembic"]
REGENERATED = {"roost_rug"}
ORIGINAL_MEASURED = {
    "roost_desk": {"dims": [2.0, 0.95, 0.8], "triangles": 2792},
    "roost_chair": {"dims": [0.6, 0.9, 0.6], "triangles": 2735},
    "roost_bookshelf": {"dims": [1.9, 2.4, 0.5], "triangles": 4571},
    "roost_nest": {"dims": [1.8, 0.65, 1.5], "triangles": 4549},
    "roost_lantern": {"dims": [0.4, 1.7, 0.4], "triangles": 2778},
    "roost_rug": {"dims": [2.02, 0.058, 1.6], "triangles": 2807},
    "atelier_workbench": {"dims": [2.4, 1.0, 0.9], "triangles": 4516},
    "atelier_flask_rack": {"dims": [1.6, 1.8, 0.5], "triangles": 4736},
    "atelier_alembic": {"dims": [0.84, 1.6, 0.84], "triangles": 2834},
}
STYLE_REVIEW = {
    "roost_desk": "warm bruin hout (#55312A, #663F37) met koper/amber; past bij de Roost-toren (bruin hout #44200E/#67391E, koper)",
    "roost_chair": "teal-blauw zitvlak met warm hout en koper; past bij de Roost (teal leien #363832, bruin hout)",
    "roost_bookshelf": "teal kastframe, warm hout en perkament; past bij de Roost (teal leien, bruin hout, koper)",
    "roost_nest": "natuurlijke twijgen, droge bladeren en mos; past bij de stenen Roost-toren",
    "roost_lantern": "koperen lantaarn met amber gloed; past bij de koperen lantaarns van de Roost",
    "roost_rug": "oud kleed was te smal (2,02 m i.p.v. 2,40 m) en te dik (0,058 m i.p.v. 0,04 m); opnieuw gemaakt in Roost-palet",
    "atelier_workbench": "donker hout met teal/blauwe flessen; past bij het Atelier (bruin hout, leiblauwe dakpannen, glaswerk)",
    "atelier_flask_rack": "houten rek met teal/blauwe/groene flessen; past bij het Atelier",
    "atelier_alembic": "koperen destilleerketel met teal glas; past bij het Atelier (koper, leiblauw, glas)",
}
PLACEMENT_FIXES = [
    {"prop": "terminal_crt_monitor", "config": "apps/server/config/interiors/terminal.json",
     "change": "position y 0.97 -> 0.95", "reason": "monitor staat nu op het computerbureau (bureauhoogte 0.95 m) in plaats van 2 cm erboven"},
    {"prop": "terminal_mug", "config": "apps/server/config/interiors/terminal.json",
     "change": "position [1.65, 0.97, -3.78] -> [-0.75, 0.95, -3.75]; interact_point [0.8, 0, -2.55] -> [-0.75, 0, -2.85]",
     "reason": "mok zweefde op 0.97 m naast het bureau (bureau is 2.2 m breed, x -1.1..1.1); staat nu op het bureau"},
    {"prop": "sound_wall_panel", "config": "apps/server/config/interiors/sound_corner.json",
     "change": "position y 2.2 -> 1.95", "reason": "paneel stak 0.2 m door het plafond (2.2 + 1.1 = 3.3 m > wandhoogte 3.1 m); bovenkant nu 3.05 m"},
]


def _glb_json(path: Path):
    data = path.read_bytes()
    jlen = int.from_bytes(data[12:16], "little")
    j = json.loads(data[20:20 + jlen].decode("utf-8"))
    bin_off = 20 + jlen + 8
    return j, data, bin_off


def _glb_measure(path: Path):
    if not path.exists():
        return None
    try:
        j, _data, _bin = _glb_json(path)
        acc = j.get("accessors", [])
        tris = 0
        lo = [1e9, 1e9, 1e9]
        hi = [-1e9, -1e9, -1e9]
        for m in j.get("meshes", []):
            for prim in m.get("primitives", []):
                if "indices" in prim:
                    tris += acc[prim["indices"]]["count"] // 3
                pa = acc[prim["attributes"]["POSITION"]]
                for k in range(3):
                    lo[k] = min(lo[k], pa["min"][k])
                    hi[k] = max(hi[k], pa["max"][k])
        return {
            "triangles": tris,
            "dimensions_m": [round(hi[k] - lo[k], 3) for k in range(3)],
        }
    except Exception:  # noqa: BLE001
        return None


def _texture_palette(glb_path: Path, n=5):
    try:
        import io
        from PIL import Image as _Image
        j, data, bin_off = _glb_json(glb_path)
        imgs = j.get("images") or []
        bufs = j.get("bufferViews") or []
        if not imgs or "bufferView" not in imgs[0]:
            return []
        bv = bufs[imgs[0]["bufferView"]]
        start = bin_off + bv.get("byteOffset", 0)
        tex = _Image.open(io.BytesIO(data[start:start + bv["byteLength"]])).convert("RGB").resize((96, 96))
        q = tex.quantize(colors=n, method=_Image.Quantize.MEDIANCUT, dither=_Image.Dither.NONE)
        pal = q.getpalette()[:n * 3]
        out = []
        for cnt, idx in sorted(q.getcolors(), reverse=True):
            r, g, b = pal[idx * 3:idx * 3 + 3]
            out.append({"hex": f"#{r:02X}{g:02X}{b:02X}", "share": round(cnt / 9216, 3)})
        return out
    except Exception:  # noqa: BLE001
        return []


def _placement_check(prop, room):
    import math
    col = prop["collider"]
    if col["type"] == "box":
        w, d, h = float(col["width"]), float(col["depth"]), float(col["height"])
    else:
        w = d = float(col["radius"]) * 2
        h = float(col["height"])
    sc = prop.get("scale") or [1, 1, 1]
    rot = prop.get("rotation_y", (prop.get("rotation") or [0, 0, 0])[1])
    px, py, pz = prop["position"]
    ca, sa = math.cos(rot), math.sin(rot)
    xs, zs = [], []
    for sx in (-1, 1):
        for sz in (-1, 1):
            lx, lz = sx * w / 2 * sc[0], sz * d / 2 * sc[2]
            xs.append(px + lx * ca + lz * sa)
            zs.append(pz - lx * sa + lz * ca)
    rb = room["room_bounds"]
    inside = (min(xs) >= rb["minX"] - 0.001 and max(xs) <= rb["maxX"] + 0.001
              and min(zs) >= rb["minZ"] - 0.001 and max(zs) <= rb["maxZ"] + 0.001)
    wall_h = room.get("wall_height", 3.1)
    top = py + h * sc[1]
    height_ok = top <= wall_h + 0.001
    floor_ok = py == 0 or bool(prop.get("walkable"))
    door = room.get("door") or {"x": 0, "z": rb["maxZ"], "width": 1.7}
    zin = max(zs) > rb["maxZ"] - 1.2
    xoverlap = not (max(xs) <= door["x"] - door["width"] / 2 - 0.1 or min(xs) >= door["x"] + door["width"] / 2 + 0.1)
    return {
        "inside_room": bool(inside),
        "wall_clear": bool(top <= wall_h + 0.001),
        "floor_or_wall_mount_ok": bool(floor_ok),
        "door_clear": not (zin and xoverlap),
        "top_m": round(top, 2),
        "aabb": {"minX": round(min(xs), 2), "maxX": round(max(xs), 2),
                 "minZ": round(min(zs), 2), "maxZ": round(max(zs), 2)},
    }


def render_doc(P: dict) -> str:
    """Markdown-overzicht (docs/INTERIEUR-GEBOUW-AFSTEMMING.md), opgebouwd uit het profiel."""
    B = P["buildings"]
    ORDER = [b for b in BUILDINGS if b in B]

    def dims(d):
        if not d:
            return "—"
        if isinstance(d, dict):
            return f"{d['width']:.2f} × {d['height']:.2f} × {d['depth']:.2f}"
        return " × ".join(f"{v:.2f}" for v in d)

    def measured(prop):
        m = prop.get("measured_glb")
        if not m:
            return "—"
        x, y, z = m["dimensions_m"]
        return f"{x:.2f} × {y:.2f} × {z:.2f} ({m['triangles']} tris)"

    def short_prompt(txt, n=150):
        txt = " ".join(txt.split())
        return txt if len(txt) <= n else txt[: n - 1].rstrip() + "…"

    lines = []
    A = lines.append
    A("# Interieurs en TRELLIS-gebouwen op elkaar afgestemd")
    A("")
    A("Stand: 18 december 2026. Dit document beschrijft hoe de zeven gemounte TRELLIS-gebouwen en hun interieurs bij "
      "elkaar passen, wat er aan de negen bestaande interieurs is nagekeken en welke interieurs en P1-landmarks nieuw "
      "zijn gegenereerd.")
    A("")
    A("De koppeling zelf staat machineleesbaar in `apps/server/config/building-interiors.json`. Dat bestand en dit "
      "document worden samen gemaakt met `python scripts/trellis/interior-sync.py profile` en bevatten per gebouw de "
      "buitenmaten, footprint, deur, vloerhoogte, verdiepingen, kamerindeling, stijl/materialen en alle props met "
      "status, posities, maten en controle op de kamer.")
    A("")
    A("## 1. Overzicht van de gemounte gebouwen")
    A("")
    A("| Gebouw | TRELLIS-asset (tris) | Buitenmaat B×D×H (m) | Footprint wereld (x, z) | Deur B×H (m), wanddikte | Deurpositie | Vloer / plafond | Verdiepingen | Kamer lokaal |")
    A("|---|---|---|---|---|---|---|---|---|")
    for bid in ORDER:
        b = B[bid]
        a = b["building_asset"]
        e = b["exterior"]
        fp = e["footprint_world"]
        d = b["door"]
        st = b["storeys"]
        lines.append(
            f"| {b['label']} (`{bid}`) | `{a['file']}` ({a['triangles']} tris) | {e['width_m']:.1f} × {e['depth_m']:.1f} × {e['height_m']:.1f} | "
            f"x {fp['minX']:.1f}…{fp['maxX']:.1f}, z {fp['minZ']:.1f}…{fp['maxZ']:.1f} | {d['width_m']:.1f} × {d['height_m']:.2f}, {d['wall_thickness_m']:.2f} "
            f"(interieur {d['interior_wall_thickness_m']:.2f}) | x {d['x_world']:.1f}, z {d['z_world']:.1f} (zuidwand, maxZ) | "
            f"y {b['floor']['y_m']:.1f} / plafond {b['floor']['ceiling_height_m']:.1f} | {st['interior_levels']} (begane grond; buitenhoogte {st['exterior_height_m']:.1f}) | "
            f"x {b['room']['bounds']['minX']:.1f}…{b['room']['bounds']['maxX']:.1f}, z {b['room']['bounds']['minZ']:.1f}…{b['room']['bounds']['maxZ']:.1f} |"
        )
    A("")
    for bid in ORDER:
        b = B[bid]
        s = b["style"]
        pal = ", ".join(f"{c['hex']} ({round(c['share'] * 100)}%)" for c in s["measured_texture_palette"])
        r = b["floor"]
        st = b["storeys"]
        A(f"### {b['label']} (`{bid}`)")
        A("")
        A(f"- TRELLIS-model: `{b['building_asset']['file']}`, gemeten {b['building_asset']['dimensions_m']['x']:.2f} × {b['building_asset']['dimensions_m']['y']:.2f} × {b['building_asset']['dimensions_m']['z']:.2f} m (B×H×D), {b['building_asset']['triangles']} tris; live in manifest: {'ja' if b['building_asset']['live_in_manifest'] else 'nee'}.")
        A(f"- Stijl: {s['exterior']} Materialen: {s['materials']} Palet: {s['palette']}")
        A(f"- Gemeten textuurpalet van het GLB: {pal}.")
        A(f"- Bronprompt gebouw: \"{short_prompt(s['source_prompt'], 220)}\"")
        A(f"- Deur in het interieur (lokaal): x {b['door']['interior_local']['x']}, z {b['door']['interior_local']['z']:.2f}; breedte {b['room']['door']['width']} m. Binnenkomst: {r['entry_point']}; uitgang: {r['exit_trigger']} → {r['outside_door']}.")
        A(f"- Verdiepingen: {st['interior_levels']} speelbare interieurlagen (niveau 0, vloer y {st['interior_floors'][0]['y_m']:.1f}, plafond {st['interior_floors'][0]['ceiling_height_m']:.1f} m); buitenhoogte gebouw {st['exterior_height_m']:.1f} m. {st['note']}")
        A(f"- Kamerconfig: `{b['interior_config']}` met {b['counts']['props_total']} props (nagekeken {b['counts']['reviewed_ok']}, vervangen {b['counts']['replaced']}, nieuw {b['counts']['new']}); alle {b['counts']['fits_room']} passen in de kamer, onder het plafond en buiten de deurstrook. GLB's aanwezig: {b['counts']['glb_present']}/{b['counts']['props_total']}.")
        A("")
        A("| Prop | Status | Positie (x, y, z) | Rot Y | Doelmaat B×H×D (m) | Gemeten GLB |")
        A("|---|---|---|---|---|---|")
        for pr in b["props"]:
            status = {"reviewed_ok": "nagekeken, ok", "replaced": "vervangen", "new": "nieuw"}[pr["status"]]
            A(f"| `{pr['id']}` | {status} | {pr['position'][0]:.2f}, {pr['position'][1]:.2f}, {pr['position'][2]:.2f} | {pr['rotation_y']:.2f} rad | {dims(pr['dimensions_m'])} | {measured(pr)} |")
        A("")

    A("## 2. Controle van de negen bestaande interieurs")
    A("")
    A("Elk bestaand interieur is opnieuw gemeten (GLB-maten en driehoeken) en vergeleken met de collider in de kamerconfig, de kamer, de deurstrook, de vloerhoogte en de stijl/materialen van het gebouw.")
    A("")
    A("| Interieur | Gebouw | Eerste meting B×H×D (m) | Doel (collider) | Stijl | Oordeel | Actie |")
    A("|---|---|---|---|---|---|---|")
    for a in P["audit"]["existing_interiors"]:
        c = a["checks"]
        stijl = "past" if c["style_matches_building"] else "past niet"
        oordeel = "goedgekeurd" if a["verdict"] == "pass" else ("afgekeurd, opnieuw gemaakt" if a["verdict"] == "replaced" else "afgekeurd")
        A(f"| `{a['id']}` | {a['building']} | {dims(a['original_measured']['dims'])} ({a['original_measured']['triangles']} tris) | {dims(a['target_dimensions_m'])} | {stijl} | {oordeel} | {a['action']} |")
    A("")
    A("Stijlcontrole per bestaand interieur (visuele beoordeling van preview en gemeten textuurpalet):")
    A("")
    for a in P["audit"]["existing_interiors"]:
        A(f"- `{a['id']}`: {a['checks']['style_review']}.")
    A("")
    A("Extra correcties in de kamerconfigs (plaatsing van props die wel de juiste maat hadden):")
    A("")
    for f in P["audit"]["placement_fixes"]:
        A(f"- `{f['prop']}` (`{f['config']}`): {f['change']} — {f['reason']}.")
    A("")

    A("## 3. Nieuwe interieurs (33) en vier P1-landmarks")
    A("")
    A("De 33 nieuwe interieurs zijn per gebouw gegenereerd op basis van het huidige TRELLIS-gebouwmodel. Elke prompt gebruikt de materialen en het palet van dat gebouw (zie de STYLE-tabel in `scripts/trellis/interior-sync.py`), de bronbeelden zijn met de vaste Alder-stijl gemaakt en de meshes met TRELLIS.2 (reconstructie 512, 3 textuurstappen, euler). Daarna is elk GLB exact op de collidermaat geschaald (tolerantie 0,5 cm) en geëxporteerd naar `apps/web/public/assets/models/interiors/<gebouw>/<prop>.glb`.")
    A("")
    new_total = 0
    for bid in ORDER:
        b = B[bid]
        new = [pr for pr in b["props"] if pr["status"] == "new"]
        if not new:
            continue
        new_total += len(new)
        A(f"### {b['label']}")
        A("")
        A("| Nieuw interieur | Doelmaat B×H×D (m) | Gemeten GLB | GLB |")
        A("|---|---|---|---|")
        for pr in new:
            A(f"| `{pr['id']}` | {dims(pr['dimensions_m'])} | {measured(pr)} | `{pr['model']}` |")
        A("")
    A(f"Aantal nieuwe interieurs: {new_total}.")
    A("")
    A("P1-landmarks (bestaande goedgekeurde bronbeelden uit `D:/alder-assets/raw/<id>/source.png`, opnieuw door TRELLIS.2 gehaald en als landmark geëxporteerd):")
    A("")
    A("| Landmark | Locatie | Bestand | Doelmaat B×H×D (m) | Gemeten GLB | In manifest |")
    A("|---|---|---|---|---|---|")
    for slug, l in P["landmarks"].items():
        m = l["measured_glb"]
        mm = f"{m['dimensions_m'][0]:.2f} × {m['dimensions_m'][1]:.2f} × {m['dimensions_m'][2]:.2f} ({m['triangles']} tris)" if m else "—"
        dz = f"{l['dimensions_m']['width']} × {l['dimensions_m']['height']} × {l['dimensions_m']['depth']}" if l.get("dimensions_m") else "—"
        A(f"| `{slug}` | {l.get('location_id') or '—'} | `{l['file']}` | {dz} | {mm} | {'ja' if l['live_in_manifest'] else 'nee'} |")
    A("")

    A("## 4. Hoe de koppeling interieur ↔ gebouw is vastgelegd")
    A("")
    A("1. **Kamerconfig leidend voor spel en collision**: `apps/server/config/interiors/<gebouw>.json` bevat `room_bounds`, `wall_height`, `door`, de `props` met positie/rotatie/collider en de interactiepunten. De buitenkant van het gebouw staat in `apps/server/config/collision-world.json` en `trellis-buildings.json`.")
    A("2. **Koppelbestand**: `apps/server/config/building-interiors.json` legt per gebouw vast: het TRELLIS-gebouwasset (bestand, driehoeken, gemeten maten, live in manifest), de buitenmaten en footprint, de deur (breedte, hoogte, wanddikte buiten 0,35 m en binnen 0,28 m, positie wereld en lokaal), de vloerhoogte (y = 0) en plafondhoogte, de verdiepingen (`storeys`: één speelbare interieurlaag op de begane grond, plus de buitenhoogte van het gebouwmodel), de kamergrenzen, de stijl/materialen/palet en bronprompt van het gebouw, en alle props met status (`reviewed_ok`, `replaced`, `new`), positie, rotatie, doelmaat, gemeten GLB en fit-controle. Ook de audit van de negen bestaande interieurs, de plaatsingscorrecties en de vier landmarks staan erin. `apps/server/test/interiors.test.ts` controleert dit bestand tegen de kamerconfigs, het manifest en de GLB-bestanden, zodat een latere wijziging aan een gebouw of interieur meteen zichtbaar maakt wat er moet meebewegen.")
    A("3. **Assetpad**: elke prop verwijst met `model` naar `assets/models/interiors/<building_id>/<prop>.glb`; de mapnaam is dus altijd de gebouw-id uit het koppelbestand. De landmarks staan met hun `location_id` in `apps/web/public/assets/trellis/manifest.json` en verwijzen naar `assets/trellis/<slug>.glb`.")
    A("4. **Bronbestanden**: `D:/alder-assets/interior_assets.json` (42 interieurs) en `D:/alder-assets/revamp_buildings.json` (gebouwen en landmarks) houden de prompts, maten en seeds bij; `scripts/trellis/interior-sync.py` kan met subcommando's `prompts`, `images`, `meshes`, `images-batch`, `meshes-batch`, `status` en `profile` de hele keten opnieuw doorlopen. `profile` schrijft zowel het koppelbestand als dit document.")
    A("")
    A("### Stijlregel voor nieuwe interieurs")
    A("")
    A("- Prompt per prop met de materialen en het palet van het huidige TRELLIS-gebouw (STYLE-tabel in `interior-sync.py`), plus de vaste Alder-stijl voor het bronbeeld.")
    A("- Maat: breedte × hoogte × diepte exact uit de collider van de kamerconfig; oorsprong op de vloer (y = 0), gecentreerd in de voetafdruk, voorkant naar +Z (de kamer in).")
    A("- Wandgemonteerde props op hun `position.y` met de bovenkant onder `wall_height`; geen prop in de deurstrook (x = deur.x ± (deurbreedte/2 + 0,1), z = maxZ − 1,2 … maxZ).")
    A("- Props met `position.y > 0` houden `walkable: true` (testeis van `apps/server/test/interiors.test.ts`).")
    A("")
    A("## 5. Wat niet is aangeraakt en verificatie")
    A("")
    A("- Kaart, mist, hoogte en POI's (Bouwsessie 2 / `Alder Wereld Reliëf`): `scripts/trellis/make-world-map.py`, `apps/web/public/assets/map/*`, `apps/server/config/collision-world.json` en `town-layout.json` zijn niet gewijzigd. De vier nieuwe landmark-GLB's en hun manifest-entries staan klaar zodat een volgende kaartrun ze meeneemt.")
    A("- Alleen de bestaande kamerconfigs `terminal.json` en `sound_corner.json` kregen de drie plaatsingscorrecties hierboven; de overige interieurconfigs en alle tests bleven verder ongewijzigd.")
    A("- Controles: `apps/server/test/interiors.test.ts`, `apps/web/test/interiorsScale.test.ts`, `apps/web/test/trellisPlacements.test.ts` en `packages/shared/test/v21Pois.test.ts`.")
    A("")
    return "\n".join(lines)


def cmd_profile(args):
    cat = load_json(INTERIOR_CATALOG)
    revamp_cfg = load_json(REPO / "apps/server/config/trellis-buildings.json")
    collision = load_json(REPO / "apps/server/config/collision-world.json")
    manifest = load_json(REPO / "apps/web/public/assets/trellis/manifest.json")
    manifest_ids = {a.get("id"): a for a in manifest.get("assets", []) if isinstance(a, dict)}
    revamp = load_json(REVAMP_CATALOG)
    out = {
        "version": 1,
        "updated": time.strftime("%Y-%m-%d"),
        "note": "Koppeling tussen de gemounte TRELLIS-gebouwen, hun buitenmaten/deur/vloer en alle interieurprops. "
                "De kamerconfigs in apps/server/config/interiors/<gebouw>.json blijven leidend voor de collision; "
                "dit bestand legt vast welk interieur bij welk gebouw hoort en hoe het op het gebouw is afgestemd.",
        "style_rule": {
            "trellis_style_file": "apps/server/config/trellis-style.json",
            "interior_source": "prompt per prop met de materialen en het palet van het huidige TRELLIS-gebouw; "
                               "bronbeeld via dezelfde SDXL-stijl (T2I_SUFFIX) en mesh via TRELLIS.2 (512 reconstructie, 3 texture-stappen, euler)",
            "dimensions": "breedte x hoogte x diepte exact uit de collider van de kamerconfig (tolerantie 0,5 cm)",
            "orientation": "oorsprong op de vloer (y=0, midden van de voetafdruk), front naar +Z (de kamer in)",
            "floor_height": "vloer op y=0; wandgemonteerde props op hun position y met bovenkant <= wall_height",
            "door_clearance": "geen prop in de deurstrook x = deur.x +- (deur.width/2 + 0.1), z = maxZ - 1.2 .. maxZ",
        },
        "buildings": {},
        "landmarks": {},
        "audit": {
            "date": time.strftime("%Y-%m-%d"),
            "existing_interiors": [],
            "placement_fixes": PLACEMENT_FIXES,
        },
    }
    for b in BUILDINGS:
        room = room_config(b)
        rb_cfg = next(x for x in revamp_cfg["buildings"] if x["id"] == b)
        col = collision["buildings"][b]
        glb = REPO / f"apps/web/public/assets/trellis/{b_asset(b)}.glb"
        meas = _glb_measure(glb)
        fp = col["footprint"]
        entry = {
            "label": STYLE[b]["label"],
            "interior_config": f"apps/server/config/interiors/{b}.json",
            "building_asset": {
                "id": b_asset(b),
                "file": f"assets/trellis/{b_asset(b)}.glb",
                "triangles": meas["triangles"] if meas else None,
                "dimensions_m": {"x": meas["dimensions_m"][0], "y": meas["dimensions_m"][1], "z": meas["dimensions_m"][2]} if meas else None,
                "live_in_manifest": b_asset(b) in manifest_ids,
            },
            "exterior": {
                "width_m": round(fp["maxX"] - fp["minX"], 2),
                "depth_m": round(fp["maxZ"] - fp["minZ"], 2),
                "height_m": rb_cfg["height_m"],
                "footprint_world": fp,
                "footprint_glb": {"minX": -round(fp["maxX"] - fp["minX"], 2) / 2, "maxX": round(fp["maxX"] - fp["minX"], 2) / 2,
                                  "minZ": -round(fp["maxZ"] - fp["minZ"], 2) / 2, "maxZ": round(fp["maxZ"] - fp["minZ"], 2) / 2},
            },
            "door": {
                "wall": "south (maxZ)",
                "x_world": col["door"]["x"],
                "z_world": col["door"]["z"],
                "width_m": col["door"]["width"],
                "height_m": col["door"]["height"],
                "wall_thickness_m": col.get("wall_thickness", 0.35),
                "interior_wall_thickness_m": 0.28,
                "interior_local": {"x": room["door"]["x"], "z": room["door"]["z"]},
            },
            "storeys": {
                "interior_levels": 1,
                "interior_floors": [{"level": 0, "y_m": 0.0, "ceiling_height_m": room.get("wall_height", 3.1),
                                     "use": "begane grond; de speelbare interieurlaag"}],
                "exterior_height_m": rb_cfg["height_m"],
                "note": "Het TRELLIS-gebouwmodel toont ook dak/toren boven de begane grond; die bouwlagen hebben geen speelbare interieurruimte.",
            },
            "floor": {
                "y_m": 0.0,
                "ceiling_height_m": room.get("wall_height", 3.1),
                "entry_point": room["entry_point"],
                "exit_trigger": room["exit_trigger"],
                "outside_door": room["outside_door"],
            },
            "room": {
                "bounds": room["room_bounds"],
                "width_m": round(room["room_bounds"]["maxX"] - room["room_bounds"]["minX"], 2),
                "depth_m": round(room["room_bounds"]["maxZ"] - room["room_bounds"]["minZ"], 2),
                "wall_height_m": room.get("wall_height", 3.1),
                "door": room.get("door"),
                "ambience": room.get("ambience"),
                "lights": room.get("lights", []),
            },
            "style": {
                "exterior": STYLE[b]["exterior"],
                "materials": STYLE[b]["materials"],
                "palette": STYLE[b]["palette"],
                "source_prompt": rb_cfg["prompt"],
                "measured_texture_palette": _texture_palette(glb),
            },
            "props": [],
            "decor": room.get("decor", []),
        }
        counts = {"props_total": 0, "reviewed_ok": 0, "replaced": 0, "new": 0, "glb_present": 0, "fits_room": 0}
        for prop in room["props"]:
            pid = prop["id"]
            w, h, d, _, _ = prop_target(b, pid)
            model_glb = REPO / "apps/web/public" / prop["model"]
            m = _glb_measure(model_glb) if model_glb.exists() else None
            fit = _placement_check(prop, room)
            if pid in REGENERATED:
                status = "replaced"
            elif pid in EXISTING_REVIEWED:
                status = "reviewed_ok"
            else:
                status = "new"
            entry["props"].append({
                "id": pid,
                "role": "interactable",
                "status": status,
                "model": prop["model"],
                "building_id": b,
                "position": prop["position"],
                "rotation_y": prop.get("rotation_y", (prop.get("rotation") or [0, 0, 0])[1]),
                "dimensions_m": {"width": w, "height": h, "depth": d},
                "measured_glb": m,
                "fit": fit,
                "walkable": bool(prop.get("walkable")),
                "actions": [i["action"] for i in prop.get("interactions", [])],
            })
            counts["props_total"] += 1
            counts[status if status != "new" else "new"] += 1
            if model_glb.exists():
                counts["glb_present"] += 1
            if fit["inside_room"] and fit["wall_clear"] and fit["door_clear"]:
                counts["fits_room"] += 1
        entry["counts"] = counts
        out["buildings"][b] = entry

    for slug in LANDMARKS:
        r = revamp.get(slug, {})
        glb = REPO / f"apps/web/public/assets/trellis/{slug}.glb"
        m = _glb_measure(glb)
        out["landmarks"][slug] = {
            "location_id": r.get("location_id"),
            "file": f"assets/trellis/{slug}.glb",
            "dimensions_m": {"width": r.get("width_m"), "height": r.get("height_m"), "depth": r.get("depth_m")},
            "measured_glb": m,
            "live_in_manifest": slug in manifest_ids,
            "triangles_manifest": (manifest_ids.get(slug) or {}).get("triangles"),
        }

    for pid in EXISTING_REVIEWED:
        building = cat[pid]["building_id"]
        entry = cat[pid]
        room = room_config(building)
        prop = next((x for x in room["props"] if x["id"] == pid), None)
        fit = _placement_check(prop, room) if prop else None
        glb = INTERIOR_PUBLIC / building / f"{pid}.glb"
        orig = ORIGINAL_MEASURED[pid]
        target = [entry["width_m"], entry["height_m"], entry["depth_m"]]
        now = _glb_measure(glb) if glb.exists() else None
        cur_dims = now["dimensions_m"] if now else None
        dims_ok = bool(cur_dims and all(abs(a - b) <= 0.02 for a, b in zip(cur_dims, target)))
        fits_ok = bool(fit and fit["inside_room"] and fit["door_clear"] and fit["wall_clear"])
        verdict = "replaced" if pid in REGENERATED else ("pass" if dims_ok and fits_ok else "fail")
        out["audit"]["existing_interiors"].append({
            "id": pid,
            "building": building,
            "original_measured": orig,
            "current_measured": now,
            "target_dimensions_m": target,
            "checks": {
                "dimensions_match_collider": dims_ok,
                "fits_room": bool(fit and fit["inside_room"]),
                "door_clear": bool(fit and fit["door_clear"]),
                "floor_y_zero": bool(prop and (prop["position"][1] == 0 or bool(prop.get("walkable")))),
                "height_under_ceiling": bool(fit and fit["wall_clear"]),
                "style_matches_building": pid != "roost_rug",
                "style_review": STYLE_REVIEW[pid],
                "style_check": "visuele beoordeling van preview en gemeten textuurpalet; geen automatische kleurtoets",
            },
            "verdict": verdict,
            "action": "opnieuw gegenereerd met TRELLIS in Roost-palet en exact op 2.4 x 0.04 x 1.6 m" if pid in REGENERATED else "goedgekeurd, geen wijziging",
        })
    target = REPO / "apps/server/config/building-interiors.json"
    save_json(target, out)
    log(f"profile geschreven: {target.relative_to(REPO)}")
    doc = REPO / "docs/INTERIEUR-GEBOUW-AFSTEMMING.md"
    doc.write_text(render_doc(out), encoding="utf-8")
    log(f"document geschreven: {doc.relative_to(REPO)}")


def b_asset(building: str) -> str:
    return f"building_{building}"


def main():
    ap_root = argparse.ArgumentParser(description="Interieurs afstemmen op TRELLIS-gebouwen")
    sub = ap_root.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("prompts")
    p.add_argument("--ids", default=None)
    p.add_argument("--missing", action="store_true")
    p = sub.add_parser("images")
    p.add_argument("--ids", default=None)
    p.add_argument("--missing", action="store_true")
    p.add_argument("--force", action="store_true")
    p.add_argument("--bridge", default=None)
    p = sub.add_parser("images-batch")
    p.add_argument("--ids", required=True)
    p = sub.add_parser("meshes-batch")
    p.add_argument("--ids", default="")
    p.add_argument("--landmarks", default="")
    p.add_argument("--chunk", default=0)
    p = sub.add_parser("meshes")
    p.add_argument("--ids", default=None)
    p.add_argument("--missing", action="store_true")
    p.add_argument("--landmarks", action="store_true")
    sub.add_parser("status")
    sub.add_parser("profile")
    args = ap_root.parse_args()
    ap.CATALOG = INTERIOR_CATALOG
    if args.cmd == "prompts":
        cmd_prompts(args)
    elif args.cmd == "images":
        return cmd_images(args)
    elif args.cmd == "images-batch":
        return cmd_images_batch(args)
    elif args.cmd == "meshes-batch":
        return cmd_meshes_batch(args)
    elif args.cmd == "meshes":
        return cmd_meshes(args)
    elif args.cmd == "status":
        cmd_status(args)
    elif args.cmd == "profile":
        cmd_profile(args)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
