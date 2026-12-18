"""Render a high-resolution illustrated map of Alder's Hollow from the real world.

Output: apps/web/public/assets/map/hollow-map.png (3200 x 2320) + report.json
The minimap overlays live POI markers and names on top of this image, so the
image holds terrain, water, paths and the real TRELLIS models only. Every
location with an entry in apps/web/public/assets/trellis/manifest.json is
rendered from its actual GLB with a simple orthographic top-down projection.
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


def px(x, z):
    return (
        PAD + (x - MINX) / (MAXX - MINX) * (W - 2 * PAD),
        PAD + (z - MINZ) / (MAXZ - MINZ) * (H - 2 * PAD),
    )


def scale(v):
    return v / (MAXX - MINX) * (W - 2 * PAD)


def base_map():
    """Terrain, forest, paths, water, zones and border at the original 2400 x 1740."""
    random.seed(1847)
    img = Image.new("RGB", (BASE_W, BASE_H), "#0b1220")
    draw = ImageDraw.Draw(img, "RGBA")

    for y in range(BASE_H):
        t = y / BASE_H
        draw.line([(0, y), (BASE_W, y)], fill=(int(14 + 12 * t), int(20 + 16 * t), int(34 + 22 * t)))

    for _ in range(900):
        cx = random.randint(0, BASE_W)
        cy = random.randint(0, BASE_H)
        rx = random.randint(18, 120)
        ry = random.randint(12, 70)
        tone = random.choice([(34, 54, 46, 26), (46, 62, 48, 22), (22, 28, 44, 34), (62, 52, 38, 18)])
        draw.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=tone)

    for _ in range(520):
        x = random.uniform(MINX, MAXX)
        z = random.uniform(MINZ, MAXZ)
        if math.hypot(x, z - 8) < 26:
            continue
        c = px(x, z)
        bx, by = c[0] / K, c[1] / K
        r = random.uniform(3.5, 9)
        draw.ellipse([bx - r * 1.3, by - r * 0.9, bx + r * 1.3, by + r * 1.1], fill=(16, 38, 34, 150))
        draw.ellipse([bx - r, by - r * 1.4, bx + r, by + r * 0.4], fill=(28, 68, 54, 170))
        draw.ellipse([bx - r * 0.5, by - r * 1.5, bx + r * 0.2, by - r * 0.6], fill=(44, 92, 66, 150))

    draw.rounded_rectangle([15, 15, BASE_W - 15, BASE_H - 15], radius=46,
                           outline=(255, 184, 76, 90), width=4)
    draw.rounded_rectangle([27, 27, BASE_W - 27, BASE_H - 27], radius=38,
                           outline=(255, 184, 76, 36), width=2)

    for zone in TOWN.get("zones", []):
        if zone.get("unlocked"):
            continue
        cx, cy = px(zone["center"]["x"], zone["center"]["z"])
        cx, cy = cx / K, cy / K
        rx = scale(zone["radius"]) / K
        ry = rx * (BASE_H - 2 * 45) / (BASE_W - 2 * 45) * (MAXX - MINX) / (MAXZ - MINZ)
        draw.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], outline=(167, 139, 250, 50), width=3)
        draw.ellipse([cx - rx * 0.94, cy - ry * 0.94, cx + rx * 0.94, cy + ry * 0.94],
                     fill=(167, 139, 250, 12))

    for water in TOWN.get("water", []):
        cx, cy = px(water["x"], water["z"])
        cx, cy = cx / K, cy / K
        rx = scale(water["rx"]) / K
        ry = scale(water["rz"]) * (BASE_H - 90) / (BASE_W - 90) / K
        draw.ellipse([cx - rx - 14, cy - ry - 14, cx + rx + 14, cy + ry + 14], fill=(30, 58, 74, 150))
        draw.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=(22, 54, 82, 235))
        draw.ellipse([cx - rx * 0.92, cy - ry * 0.86, cx + rx * 0.92, cy + ry * 0.86], fill=(28, 72, 104, 235))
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
    for a, b in edges:
        if a not in points or b not in points:
            continue
        p1 = px(*points[a])
        p2 = px(*points[b])
        p1 = (p1[0] / K, p1[1] / K)
        p2 = (p2[0] / K, p2[1] / K)
        draw.line([p1, p2], fill=(70, 50, 34, 170), width=22)
        draw.line([p1, p2], fill=(124, 92, 58, 200), width=12)
        draw.line([p1, p2], fill=(196, 148, 92, 90), width=3)

    for bridge in TOWN.get("bridges", []):
        p1 = px(bridge["x1"], bridge["z1"])
        p2 = px(bridge["x2"], bridge["z2"])
        p1 = (p1[0] / K, p1[1] / K)
        p2 = (p2[0] / K, p2[1] / K)
        draw.line([p1, p2], fill=(24, 20, 18, 230), width=34)
        draw.line([p1, p2], fill=(88, 74, 58, 245), width=24)
        draw.line([p1, p2], fill=(176, 148, 108, 200), width=5)

    ccx, ccy = BASE_W - 150, 150
    draw.ellipse([ccx - 64, ccy - 64, ccx + 64, ccy + 64], fill=(8, 13, 24, 170),
                 outline=(255, 184, 76, 150), width=3)
    draw.polygon([(ccx, ccy - 52), (ccx + 14, ccy), (ccx, ccy - 12), (ccx - 14, ccy)], fill=(255, 184, 76, 235))
    draw.polygon([(ccx, ccy + 52), (ccx + 14, ccy), (ccx, ccy + 12), (ccx - 14, ccy)], fill=(124, 143, 166, 200))
    draw.polygon([(ccx - 52, ccy), (ccx, ccy - 14), (ccx - 12, ccy), (ccx, ccy + 14)], fill=(124, 143, 166, 200))
    draw.polygon([(ccx + 52, ccy), (ccx, ccy - 14), (ccx + 12, ccy), (ccx, ccy + 14)], fill=(124, 143, 166, 200))
    return img.resize((W, H), Image.LANCZOS)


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
    base = base_map().convert("RGBA")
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
    for colors in (256, 192, 128, 96):
        quant = img.quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
        OUT.parent.mkdir(parents=True, exist_ok=True)
        quant.save(OUT, optimize=True)
        if OUT.stat().st_size <= 2_500_000:
            break
    report = {
        "width": W,
        "height": H,
        "bytes": OUT.stat().st_size,
        "colors": colors,
        "bounds": {"minX": MINX, "maxX": MAXX, "minZ": MINZ, "maxZ": MAXZ},
        "models": used,
    }
    REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB, {colors} colors, {len(used)} models)")


if __name__ == "__main__":
    build()
