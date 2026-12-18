"""Render a high-resolution illustrated map of Alder's Hollow from the real world.

Output: apps/web/public/assets/map/hollow-map.png (3200 x 2320) + report.json
The minimap overlays live POI markers and names on top of this image, so the
image holds terrain, water, paths and the real TRELLIS models only. The terrain
comes from the same hill/flat/water rules as the shared height function, drawn
with hillshade and contour lines so the relief is visible. Every location with
an entry in apps/web/public/assets/trellis/manifest.json is rendered from its
actual GLB with a simple orthographic top-down projection.
"""
import json
import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
import trimesh

REPO = Path(__file__).resolve().parents[2]
TOWN = json.loads((REPO / "apps/server/config/town-layout.json").read_text(encoding="utf-8"))
COLLISION = json.loads((REPO / "apps/server/config/collision-world.json").read_text(encoding="utf-8"))
MANIFEST = REPO / "apps/web/public/assets/trellis/manifest.json"
OUT = REPO / "apps/web/public/assets/map/hollow-map.png"
REPORT = OUT.with_name("report.json")

W, H = 3200, 2320
BASE_W, BASE_H = 2400, 1740
bounds = TOWN["bounds"]
MINX, MAXX, MINZ, MAXZ = bounds["minX"], bounds["maxX"], bounds["minZ"], bounds["maxZ"]
K = W / BASE_W
PAD = 60
TERRAIN = TOWN.get("terrain", {})
NEW_WAYPOINTS = {"mossy_steps", "shrine_walk", "garden_lane", "ridge_bend"}


def px(x, z):
    return (
        PAD + (x - MINX) / (MAXX - MINX) * (W - 2 * PAD),
        PAD + (z - MINZ) / (MAXZ - MINZ) * (H - 2 * PAD),
    )


def bpx(x, z):
    """World coordinates to the 2400 x 1740 base image."""
    p = px(x, z)
    return p[0] / K, p[1] / K


def scale(v):
    return v / (MAXX - MINX) * (W - 2 * PAD)


def smooth01(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def terrain_field():
    """Vectorised heightfield on the base map grid (same rules as shared/terrain.ts)."""
    pad = PAD / K
    span_x = (W - 2 * PAD) / K
    span_z = (H - 2 * PAD) / K
    xs = MINX + (np.arange(BASE_W, dtype=np.float64) - pad) / span_x * (MAXX - MINX)
    zs = MINZ + (np.arange(BASE_H, dtype=np.float64) - pad) / span_z * (MAXZ - MINZ)
    X, Y = np.meshgrid(xs, zs)
    base = float(TERRAIN.get("base", 0.55))
    Hh = np.full((BASE_H, BASE_W), base, dtype=np.float64)
    inside = (X > MINX) & (X < MAXX) & (Y > MINZ) & (Y < MAXZ)
    for hill in TERRAIN.get("hills", []):
        d = np.hypot(X - hill["x"], Y - hill["z"])
        t = np.where(d < hill["radius"], 1.0 - d / max(1e-6, hill["radius"]), 0.0)
        Hh += hill["height"] * smooth01(t)
    margin = float(TERRAIN.get("edgeMargin", 6))
    if margin > 0:
        edge = np.minimum(np.minimum(X - MINX, MAXX - X), np.minimum(Y - MINZ, MAXZ - Y))
        Hh *= smooth01(np.maximum(0.0, edge / margin))
    water_level = float(TERRAIN.get("waterLevel", 0.28))
    for water in TOWN.get("water", []):
        nx = (X - water["x"]) / max(1e-6, water["rx"])
        nz = (Y - water["z"]) / max(1e-6, water["rz"])
        d = np.hypot(nx, nz)
        w = 1.0 - smooth01((d - 0.85) / 0.6)
        Hh = np.where(w > 0, Hh * (1.0 - w) + (water_level - 0.75) * w, Hh)
    for flat in TERRAIN.get("flats", []):
        d = np.hypot(X - flat["x"], Y - flat["z"])
        w = 1.0 - smooth01((d - flat["inner"]) / max(1e-6, flat["outer"] - flat["inner"]))
        w = np.where(d < flat["outer"], w, 0.0)
        Hh = Hh * (1.0 - w) + flat["height"] * w
    Hh = np.where(inside, Hh, 0.0)
    return xs, zs, X, Y, Hh, pad, span_x, span_z


def terrain_base_image():
    """Hillshaded terrain with contour lines at the 2400 x 1740 base size."""
    xs, zs, X, Y, Hh, pad, span_x, span_z = terrain_field()
    dx_m = (MAXX - MINX) / span_x
    dz_m = (MAXZ - MINZ) / span_z
    gy, gx = np.gradient(Hh, dz_m, dx_m)
    # Light from the north-west, like the map's compass.
    lx, ly, lz = -0.56, 0.66, -0.5
    ln = math.sqrt(lx * lx + ly * ly + lz * lz)
    lx, ly, lz = lx / ln, ly / ln, lz / ln
    nx = -gx.astype(np.float32)
    ny = np.ones_like(nx)
    nz = -gy.astype(np.float32)
    nn = np.sqrt(nx * nx + ny * ny + nz * nz)
    shade = np.clip((nx * lx + ny * ly + nz * lz) / nn, 0.0, 1.0)
    hmax = max(1e-6, float(Hh.max()))
    t = np.clip(Hh / max(1e-6, hmax), 0.0, 1.0)
    stops = [
        (0.0, (14, 25, 33)),
        (0.22, (32, 49, 47)),
        (0.5, (63, 89, 66)),
        (0.78, (112, 120, 88)),
        (1.0, (158, 150, 116)),
    ]
    rgb = np.zeros((BASE_H, BASE_W, 3), dtype=np.float32)
    for i in range(3):
        rgb[:, :, i] = np.interp(t, [s[0] for s in stops], [s[1][i] for s in stops])
    # Rocky faces catch more light; flat lowland stays dark and cool.
    slope = np.clip(np.hypot(gx, gy) * 1.6, 0.0, 1.0)
    rock = np.array([78, 82, 88], dtype=np.float32)
    rgb = rgb * (1.0 - slope[:, :, None] * 0.35) + rock[None, None, :] * (slope[:, :, None] * 0.35)
    light = 0.52 + 0.82 * shade
    rgb *= light[:, :, None]
    # Contour lines every metre (and a bit stronger every 2 m).
    band = np.floor((Hh + 0.25) / 1.0)
    edge_h = band != np.roll(band, 1, axis=1)
    edge_v = band != np.roll(band, 1, axis=0)
    contour = (edge_h | edge_v) & ((Hh > 0.08) | (X < MINX))
    major_band = np.floor((Hh + 0.25) / 2.0)
    major = contour & ((major_band != np.roll(major_band, 1, axis=1)) | (major_band != np.roll(major_band, 1, axis=0)))
    inside = (X > MINX) & (X < MAXX) & (Y > MINZ) & (Y < MAXZ)
    contour &= inside
    major &= inside
    rgb[contour] = rgb[contour] * 0.68 + np.array([196, 168, 110], dtype=np.float32) * 0.32
    rgb[major] = rgb[major] * 0.52 + np.array([236, 198, 126], dtype=np.float32) * 0.48
    # Subtle grain to avoid a plastic gradient.
    rng = np.random.default_rng(1847)
    rgb += rng.normal(0.0, 2.2, size=(BASE_H, BASE_W, 1)).astype(np.float32)
    arr = np.clip(rgb, 0, 255).astype(np.uint8)
    img = Image.fromarray(arr, "RGB")
    # Dark vignette outside the world rectangle.
    draw = ImageDraw.Draw(img, "RGBA")
    pad_px = int(round(pad))
    draw.rectangle([0, 0, BASE_W, pad_px - 1], fill=(8, 13, 22, 255))
    draw.rectangle([0, BASE_H - pad_px + 1, BASE_W, BASE_H], fill=(8, 13, 22, 255))
    draw.rectangle([0, 0, pad_px - 1, BASE_H], fill=(8, 13, 22, 255))
    draw.rectangle([BASE_W - pad_px + 1, 0, BASE_W, BASE_H], fill=(8, 13, 22, 255))
    stats = {"min": round(float(Hh.min()), 3), "max": round(float(Hh.max()), 3), "hills": len(TERRAIN.get("hills", []))}
    return img, stats


def base_map():
    """Terrain, forest, paths, water, zones and border at the original 2400 x 1740."""
    random.seed(1847)
    img, terrain_stats = terrain_base_image()
    draw = ImageDraw.Draw(img, "RGBA")

    # Bosjes: transparante clusters die het reliëf niet helemaal afdekken.
    for _ in range(420):
        x = random.uniform(MINX + 3, MAXX - 3)
        z = random.uniform(MINZ + 3, MAXZ - 3)
        if math.hypot(x, z - 8) < 24:
            continue
        bx, by = bpx(x, z)
        r = random.uniform(3.0, 8.0)
        draw.ellipse([bx - r * 1.3, by - r * 0.9, bx + r * 1.3, by + r * 1.1], fill=(12, 28, 24, 95))
        draw.ellipse([bx - r, by - r * 1.4, bx + r, by + r * 0.4], fill=(26, 58, 44, 125))
        draw.ellipse([bx - r * 0.5, by - r * 1.5, bx + r * 0.2, by - r * 0.6], fill=(44, 84, 58, 120))

    draw.rounded_rectangle([15, 15, BASE_W - 15, BASE_H - 15], radius=46,
                           outline=(255, 184, 76, 90), width=4)
    draw.rounded_rectangle([27, 27, BASE_W - 27, BASE_H - 27], radius=38,
                           outline=(255, 184, 76, 36), width=2)

    for zone in TOWN.get("zones", []):
        if zone.get("unlocked"):
            continue
        cx, cy = bpx(zone["center"]["x"], zone["center"]["z"])
        rx = scale(zone["radius"]) / K
        ry = rx * (BASE_H - 2 * 45) / (BASE_W - 2 * 45) * (MAXX - MINX) / (MAXZ - MINZ)
        draw.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], outline=(167, 139, 250, 50), width=3)
        draw.ellipse([cx - rx * 0.94, cy - ry * 0.94, cx + rx * 0.94, cy + ry * 0.94],
                     fill=(167, 139, 250, 12))

    for water in TOWN.get("water", []):
        cx, cy = bpx(water["x"], water["z"])
        rx = scale(water["rx"]) / K
        ry = scale(water["rz"]) * (BASE_H - 90) / (BASE_W - 90) / K
        draw.ellipse([cx - rx - 14, cy - ry - 14, cx + rx + 14, cy + ry + 14], fill=(22, 46, 58, 140))
        draw.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=(18, 48, 72, 238))
        draw.ellipse([cx - rx * 0.92, cy - ry * 0.86, cx + rx * 0.92, cy + ry * 0.86], fill=(24, 64, 92, 236))
        for i in range(5):
            ox = cx - rx * 0.5 + i * rx * 0.25
            draw.arc([ox - rx * 0.18, cy - ry * 0.2 + i * 6, ox + rx * 0.18, cy + ry * 0.25 + i * 6],
                     200, 340, fill=(125, 211, 252, 70), width=2)
        draw.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], outline=(125, 211, 252, 110), width=4)

    points = {}
    for loc in TOWN["locations"]:
        points[loc["id"]] = (loc["position"]["x"], loc["position"]["z"])
    for wp in TOWN.get("waypoints", []):
        points[wp["id"]] = (wp["position"]["x"], wp["position"]["z"])
    edges = set()
    for a, neighbours in TOWN.get("waypoint_graph", {}).items():
        for b in neighbours:
            edges.add(tuple(sorted((a, b))))
    edge_list = sorted(edges)

    def is_new(edge):
        return edge[0] in NEW_WAYPOINTS or edge[1] in NEW_WAYPOINTS

    # Oude paden eerst, nieuwe paden daarna zodat die duidelijk opvallen.
    for fresh in (False, True):
        for a, b in edge_list:
            if is_new((a, b)) != fresh:
                continue
            if a not in points or b not in points:
                continue
            p1 = bpx(*points[a])
            p2 = bpx(*points[b])
            draw.line([p1, p2], fill=(18, 16, 15, 190), width=26 if fresh else 22)
            if fresh:
                draw.line([p1, p2], fill=(86, 68, 48, 235), width=20)
                draw.line([p1, p2], fill=(243, 198, 112, 245), width=13)
                draw.line([p1, p2], fill=(255, 238, 194, 200), width=4)
            else:
                draw.line([p1, p2], fill=(64, 48, 34, 225), width=14)
                draw.line([p1, p2], fill=(126, 101, 70, 220), width=8)
                draw.line([p1, p2], fill=(166, 138, 98, 90), width=2)

    for bridge in TOWN.get("bridges", []):
        p1 = bpx(bridge["x1"], bridge["z1"])
        p2 = bpx(bridge["x2"], bridge["z2"])
        draw.line([p1, p2], fill=(24, 20, 18, 235), width=36)
        draw.line([p1, p2], fill=(96, 82, 64, 248), width=26)
        draw.line([p1, p2], fill=(190, 160, 116, 210), width=5)

    # Kompasnaald rechtsboven.
    ccx, ccy = BASE_W - 150, 150
    draw.ellipse([ccx - 64, ccy - 64, ccx + 64, ccy + 64], fill=(8, 13, 24, 170),
                 outline=(255, 184, 76, 150), width=3)
    draw.polygon([(ccx, ccy - 52), (ccx + 14, ccy), (ccx, ccy - 12), (ccx - 14, ccy)], fill=(255, 184, 76, 235))
    draw.polygon([(ccx, ccy + 52), (ccx + 14, ccy), (ccx, ccy + 12), (ccx - 14, ccy)], fill=(124, 143, 166, 200))
    draw.polygon([(ccx - 52, ccy), (ccx, ccy - 14), (ccx - 12, ccy), (ccx, ccy + 14)], fill=(124, 143, 166, 200))
    draw.polygon([(ccx + 52, ccy), (ccx, ccy - 14), (ccx + 12, ccy), (ccx, ccy + 14)], fill=(124, 143, 166, 200))
    return img.resize((W, H), Image.LANCZOS).convert("RGBA"), terrain_stats


def load_glb(path):
    mesh = trimesh.load(str(path), force="mesh", process=False)
    if isinstance(mesh, trimesh.Scene):
        mesh = mesh.to_geometry()
    verts = np.asarray(mesh.vertices, dtype=np.float64)
    faces = np.asarray(mesh.faces, dtype=np.int64)
    normals = np.asarray(mesh.face_normals, dtype=np.float64)
    uv = getattr(mesh.visual, "uv", None)
    tex_img = None
    avg = np.array([150, 142, 130], dtype=np.float64)
    try:
        mat = mesh.visual.material
        tex = getattr(mat, "baseColorTexture", None)
        if tex is not None:
            tex_img = np.asarray(tex.convert("RGB"), dtype=np.float64)
        else:
            factor = getattr(mat, "baseColorFactor", None)
            if factor is not None:
                avg = np.array(factor[:3], dtype=np.float64)
    except Exception:
        pass
    return verts, faces, normals, uv, tex_img, avg


def render_top(glb_path, pixels_per_m, rotation=0.0, ss=2):
    """Orthographic top-down RGBA sprite (screen x = world x, screen y = world z)."""
    verts, faces, normals, uv, tex_img, avg = load_glb(glb_path)
    if rotation:
        c, s = math.cos(rotation), math.sin(rotation)
        x = verts[:, 0] * c + verts[:, 2] * s
        z = -verts[:, 0] * s + verts[:, 2] * c
        verts = verts.copy()
        verts[:, 0], verts[:, 2] = x, z
        nx = normals[:, 0] * c + normals[:, 2] * s
        nz = -normals[:, 0] * s + normals[:, 2] * c
        normals = normals.copy()
        normals[:, 0], normals[:, 2] = nx, nz

    minx, minz = verts[:, 0].min(), verts[:, 2].min()
    maxx, maxz = verts[:, 0].max(), verts[:, 2].max()
    pad_m = 0.15
    w_m, d_m = (maxx - minx) + 2 * pad_m, (maxz - minz) + 2 * pad_m
    s = pixels_per_m * ss
    sw, sh = max(4, int(math.ceil(w_m * s))), max(4, int(math.ceil(d_m * s)))
    sx = (verts[:, 0] - minx + pad_m) * s
    sz = (verts[:, 2] - minz + pad_m) * s

    if uv is not None and tex_img is not None:
        th, tw = tex_img.shape[:2]
        fu = uv[faces].mean(axis=1)
        u = np.clip(fu[:, 0], 0.0, 1.0)
        v = np.clip(fu[:, 1], 0.0, 1.0)
        cols = tex_img[np.clip(((1.0 - v) * (th - 1)).round().astype(int), 0, th - 1),
                       np.clip((u * (tw - 1)).round().astype(int), 0, tw - 1)]
    else:
        cols = np.tile(avg, (len(faces), 1))

    light = np.array([-0.45, 0.82, -0.36])
    light = light / np.linalg.norm(light)
    shade = 0.58 + 0.46 * np.clip(normals @ light, 0.0, 1.0)
    hy = (verts[:, 1] - verts[:, 1].min()) / max(1e-6, (verts[:, 1].max() - verts[:, 1].min()))
    face_h = hy[faces].mean(axis=1)
    shade = shade * (0.90 + 0.16 * face_h)
    rgb = np.clip(cols * shade[:, None], 0, 255).astype(np.uint8)

    order = np.argsort(verts[:, 1][faces].mean(axis=1))
    img = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    for fi in order:
        f = faces[fi]
        pts = list(zip(sx[f].tolist(), sz[f].tolist()))
        draw.polygon(pts, fill=(int(rgb[fi, 0]), int(rgb[fi, 1]), int(rgb[fi, 2]), 255))
    out_size = (max(2, int(round(sw / ss))), max(2, int(round(sh / ss))))
    return img.resize(out_size, Image.LANCZOS)


def location_placement(loc):
    lid = loc["id"]
    if lid == "old_bridge" and TOWN.get("bridges"):
        b = TOWN["bridges"][0]
        return (b["x1"] + b["x2"]) / 2, (b["z1"] + b["z2"]) / 2, math.atan2(b["x2"] - b["x1"], b["z2"] - b["z1"])
    fp = (COLLISION.get("buildings", {}).get(lid) or {}).get("footprint")
    if fp:
        return (fp["minX"] + fp["maxX"]) / 2, (fp["minZ"] + fp["maxZ"]) / 2, 0.0
    return loc["position"]["x"], loc["position"]["z"], 0.0


def compose_models(base):
    if not MANIFEST.exists():
        return []
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    entries = [a for a in manifest.get("assets", []) if isinstance(a, dict) and a.get("location")]
    locs = {loc["id"]: loc for loc in TOWN["locations"]}
    ppm = (W - 2 * PAD) / (MAXX - MINX)
    layers = []
    used = []
    for entry in entries:
        loc = locs.get(entry["location"])
        glb = REPO / "apps/web/public/assets/trellis" / entry.get("file", "")
        if not loc or not glb.exists():
            continue
        x, z, rot = location_placement(loc)
        try:
            sprite = render_top(glb, ppm, rotation=rot)
        except Exception as exc:  # noqa: BLE001
            print(f"skip {entry.get('id')}: {exc}")
            continue
        cx, cy = px(x, z)
        layers.append((z, cx, cy, sprite))
        used.append({"id": entry.get("id"), "file": entry.get("file"), "location": entry["location"]})
    layers.sort(key=lambda item: item[0])
    for _, cx, cy, sprite in layers:
        w, h = sprite.size
        ox, oy = int(round(cx - w / 2)), int(round(cy - h / 2))
        alpha = sprite.getchannel("A")
        shadow = Image.new("RGBA", (w + 24, h + 24), (0, 0, 0, 0))
        shadow.paste(Image.new("RGBA", (w, h), (4, 7, 12, 120)), (14, 18), alpha)
        shadow = shadow.filter(ImageFilter.GaussianBlur(5))
        shx, shy = ox - 14, oy - 18
        x0, y0 = max(0, shx), max(0, shy)
        x1, y1 = min(W, shx + shadow.width), min(H, shy + shadow.height)
        if x1 > x0 and y1 > y0:
            crop = shadow.crop((x0 - shx, y0 - shy, x1 - shx, y1 - shy))
            base.alpha_composite(crop, (x0, y0))
        px0, py0 = max(0, ox), max(0, oy)
        px1, py1 = min(W, ox + w), min(H, oy + h)
        if px1 > px0 and py1 > py0:
            base.alpha_composite(sprite.crop((px0 - ox, py0 - oy, px1 - ox, py1 - oy)), (px0, py0))
    return used


def build():
    base, terrain_stats = base_map()
    used = compose_models(base)

    vignette = Image.new("L", (W, H), 0)
    vd = ImageDraw.Draw(vignette)
    steps = 190
    for i in range(steps):
        alpha = int(110 * (i / steps) ** 2)
        vd.rectangle([i * 8, i * 5, W - i * 8, H - i * 5], outline=alpha)
    vignette = vignette.filter(ImageFilter.GaussianBlur(70))
    dark = Image.new("RGBA", (W, H), (4, 7, 14, 255))
    img = Image.composite(dark, base, vignette).convert("RGB")

    colors = 256
    for colors in (256, 192, 128, 96, 72, 64, 48, 32):
        quant = img.quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
        OUT.parent.mkdir(parents=True, exist_ok=True)
        quant.save(OUT, optimize=True)
        if OUT.stat().st_size <= 2_500_000:
            break
    edges = set()
    for a, neighbours in TOWN.get("waypoint_graph", {}).items():
        for b in neighbours:
            edges.add(tuple(sorted((a, b))))
    report = {
        "width": W,
        "height": H,
        "bytes": OUT.stat().st_size,
        "colors": colors,
        "bounds": {"minX": MINX, "maxX": MAXX, "minZ": MINZ, "maxZ": MAXZ},
        "terrain": {
            **terrain_stats,
            "flat_pads": len(TERRAIN.get("flats", [])),
            "stairs": len(TERRAIN.get("steps", [])),
            "new_waypoints": sorted(NEW_WAYPOINTS),
            "paths": {"waypoints": len(TOWN.get("waypoints", [])), "edges": len(edges)},
        },
        "models": used,
    }
    REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB, {colors} colors, {len(used)} models, terrain {terrain_stats})")


if __name__ == "__main__":
    build()
