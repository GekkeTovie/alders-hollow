"""Render a high-resolution illustrated map of Alder's Hollow from the real layout.

Output: apps/web/public/assets/map/hollow-map.png (2400 x 1740)
The minimap overlays live POI markers and names on top of this image, so the
image holds terrain, water, paths, buildings and forests only.
"""
import json
import math
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

REPO = Path(__file__).resolve().parents[2]
TOWN = json.loads((REPO / "apps/server/config/town-layout.json").read_text(encoding="utf-8"))
COLLISION = json.loads((REPO / "apps/server/config/collision-world.json").read_text(encoding="utf-8"))
OUT = REPO / "apps/web/public/assets/map/hollow-map.png"

W, H = 2400, 1740
PAD = 60
bounds = TOWN["bounds"]
MINX, MAXX, MINZ, MAXZ = bounds["minX"], bounds["maxX"], bounds["minZ"], bounds["maxZ"]


def px(x, z):
    return (
        PAD + (x - MINX) / (MAXX - MINX) * (W - 2 * PAD),
        PAD + (z - MINZ) / (MAXZ - MINZ) * (H - 2 * PAD),
    )


def scale(v):
    return v / (MAXX - MINX) * (W - 2 * PAD)


def build():
    random.seed(1847)
    img = Image.new("RGB", (W, H), "#0b1220")
    draw = ImageDraw.Draw(img, "RGBA")

    # Deep night ground gradient bands.
    for y in range(H):
        t = y / H
        r = int(14 + 12 * t)
        g = int(20 + 16 * t)
        b = int(34 + 22 * t)
        draw.line([(0, y), (W, y)], fill=(r, g, b))

    # Mottled moss and soil patches.
    for _ in range(900):
        cx = random.randint(0, W)
        cy = random.randint(0, H)
        rx = random.randint(18, 120)
        ry = random.randint(12, 70)
        tone = random.choice([(34, 54, 46, 26), (46, 62, 48, 22), (22, 28, 44, 34), (62, 52, 38, 18)])
        draw.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=tone)

    # Soft forest clusters away from the centre paths.
    for _ in range(520):
        x = random.uniform(MINX, MAXX)
        z = random.uniform(MINZ, MAXZ)
        # keep the central village clearer
        if math.hypot(x, z - 8) < 26:
            continue
        c = px(x, z)
        r = random.uniform(3.5, 9)
        draw.ellipse([c[0] - r * 1.3, c[1] - r * 0.9, c[0] + r * 1.3, c[1] + r * 1.1], fill=(16, 38, 34, 150))
        draw.ellipse([c[0] - r, c[1] - r * 1.4, c[0] + r, c[1] + r * 0.4], fill=(28, 68, 54, 170))
        draw.ellipse([c[0] - r * 0.5, c[1] - r * 1.5, c[0] + r * 0.2, c[1] - r * 0.6], fill=(44, 92, 66, 150))

    # World border.
    draw.rounded_rectangle([PAD * 0.5, PAD * 0.5, W - PAD * 0.5, H - PAD * 0.5], radius=46,
                           outline=(255, 184, 76, 70), width=4)
    draw.rounded_rectangle([PAD * 0.5 + 12, PAD * 0.5 + 12, W - PAD * 0.5 - 12, H - PAD * 0.5 - 12], radius=38,
                           outline=(255, 184, 76, 28), width=2)

    # Locked future zones (faint dashed circles).
    for zone in TOWN.get("zones", []):
        if zone.get("unlocked"):
            continue
        cx, cy = px(zone["center"]["x"], zone["center"]["z"])
        rx = scale(zone["radius"])
        ry = rx * (H - 2 * PAD) / (W - 2 * PAD) * (MAXX - MINX) / (MAXZ - MINZ)
        draw.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], outline=(167, 139, 250, 40), width=3)
        draw.ellipse([cx - rx * 0.94, cy - ry * 0.94, cx + rx * 0.94, cy + ry * 0.94],
                     fill=(167, 139, 250, 10))

    # Water pond with shoreline.
    for water in TOWN.get("water", []):
        cx, cy = px(water["x"], water["z"])
        rx = scale(water["rx"])
        ry = scale(water["rz"]) * (H - 2 * PAD) / (W - 2 * PAD)
        draw.ellipse([cx - rx - 14, cy - ry - 14, cx + rx + 14, cy + ry + 14], fill=(30, 58, 74, 150))
        draw.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=(22, 54, 82, 235))
        draw.ellipse([cx - rx * 0.92, cy - ry * 0.86, cx + rx * 0.92, cy + ry * 0.86], fill=(28, 72, 104, 235))
        for i in range(5):
            ox = cx - rx * 0.5 + i * rx * 0.25
            draw.arc([ox - rx * 0.18, cy - ry * 0.2 + i * 6, ox + rx * 0.18, cy + ry * 0.25 + i * 6],
                     200, 340, fill=(125, 211, 252, 70), width=2)
        draw.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], outline=(125, 211, 252, 110), width=4)

    # Paths from the waypoint graph.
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
        draw.line([p1, p2], fill=(70, 50, 34, 170), width=22)
        draw.line([p1, p2], fill=(124, 92, 58, 200), width=12)
        draw.line([p1, p2], fill=(196, 148, 92, 90), width=3)

    # Bridges on top of paths.
    for bridge in TOWN.get("bridges", []):
        p1 = px(bridge["x1"], bridge["z1"])
        p2 = px(bridge["x2"], bridge["z2"])
        draw.line([p1, p2], fill=(24, 20, 18, 230), width=34)
        draw.line([p1, p2], fill=(88, 74, 58, 245), width=24)
        draw.line([p1, p2], fill=(176, 148, 108, 200), width=5)

    # Building roofs from the collision footprints.
    for bid, b in COLLISION.get("buildings", {}).items():
        fp = b.get("footprint")
        if not fp:
            continue
        x1, y1 = px(fp["minX"], fp["minZ"])
        x2, y2 = px(fp["maxX"], fp["maxZ"])
        draw.rounded_rectangle([x1 + 8, y1 + 10, x2 + 8, y2 + 10], radius=10, fill=(0, 0, 0, 90))
        draw.rounded_rectangle([x1, y1, x2, y2], radius=8, fill=(96, 60, 38, 245), outline=(230, 170, 92, 230), width=4)
        # Roof ridge lines.
        draw.line([(x1 + 18, y1 + (y2 - y1) * 0.5), (x2 - 18, y1 + (y2 - y1) * 0.5)],
                  fill=(140, 92, 54, 220), width=5)
        draw.line([(x1 + 18, y1 + 16), (x2 - 18, y1 + 16)], fill=(198, 128, 70, 120), width=3)
        # Door notch on the south wall.
        if b.get("door"):
            dx, _ = px(b["door"]["x"], 0)
            dz = y2
            draw.rectangle([dx - 22, dz - 10, dx + 22, dz + 8], fill=(255, 184, 76, 235))

    # Outdoor landmarks: stall, altar, lookout, garden beds.
    for loc in TOWN["locations"]:
        if loc["id"] in COLLISION.get("buildings", {}):
            continue
        cx, cy = px(loc["position"]["x"], loc["position"]["z"])
        if loc["id"] == "night_market":
            draw.rounded_rectangle([cx - 66, cy - 34, cx + 66, cy + 34], radius=10,
                                   fill=(92, 58, 44, 245), outline=(255, 184, 76, 220), width=4)
            for i in range(-2, 3):
                draw.line([(cx + i * 24, cy - 34), (cx + i * 24, cy + 34)], fill=(170, 96, 62, 180), width=6)
        elif loc["id"] == "kitchen_garden":
            for i in range(3):
                yy = cy - 40 + i * 36
                draw.rounded_rectangle([cx - 58, yy - 12, cx + 58, yy + 12], radius=6,
                                       fill=(40, 84, 52, 235), outline=(120, 180, 110, 170), width=3)
        elif loc["id"] == "shrine":
            draw.ellipse([cx - 34, cy - 34, cx + 34, cy + 34], fill=(92, 70, 48, 245),
                         outline=(255, 184, 76, 240), width=5)
            draw.ellipse([cx - 14, cy - 14, cx + 14, cy + 14], fill=(255, 184, 76, 220))
        elif loc["id"] == "lookout":
            draw.polygon([(cx, cy - 34), (cx + 34, cy + 20), (cx - 34, cy + 20)],
                         fill=(74, 58, 46, 235), outline=(230, 170, 92, 220))
        elif loc["id"] == "payphone":
            draw.rounded_rectangle([cx - 24, cy - 30, cx + 24, cy + 30], radius=6,
                                   fill=(70, 64, 92, 245), outline=(56, 189, 248, 220), width=4)
        elif loc["id"] in ("pond", "old_bridge"):
            continue
        elif loc["id"] == "dark_grove":
            for i in range(7):
                ang = i / 7 * math.pi * 2
                gx = cx + math.cos(ang) * 60
                gy = cy + math.sin(ang) * 46
                draw.ellipse([gx - 24, gy - 34, gx + 24, gy + 24], fill=(20, 46, 40, 230))
        else:
            draw.ellipse([cx - 22, cy - 22, cx + 22, cy + 22], fill=(74, 58, 46, 230),
                         outline=(255, 184, 76, 200), width=3)

    # Compass rose in the top-right corner.
    ccx, ccy = W - 150, 150
    draw.ellipse([ccx - 64, ccy - 64, ccx + 64, ccy + 64], fill=(8, 13, 24, 170), outline=(255, 184, 76, 150), width=3)
    draw.polygon([(ccx, ccy - 52), (ccx + 14, ccy), (ccx, ccy - 12), (ccx - 14, ccy)], fill=(255, 184, 76, 235))
    draw.polygon([(ccx, ccy + 52), (ccx + 14, ccy), (ccx, ccy + 12), (ccx - 14, ccy)], fill=(124, 143, 166, 200))
    draw.polygon([(ccx - 52, ccy), (ccx, ccy - 14), (ccx - 12, ccy), (ccx, ccy + 14)], fill=(124, 143, 166, 200))
    draw.polygon([(ccx + 52, ccy), (ccx, ccy - 14), (ccx + 12, ccy), (ccx, ccy + 14)], fill=(124, 143, 166, 200))

    # Vignette.
    vignette = Image.new("L", (W, H), 0)
    vd = ImageDraw.Draw(vignette)
    for i in range(140):
        alpha = int(120 * (i / 140) ** 2)
        vd.rectangle([i * 8, i * 6, W - i * 8, H - i * 6], outline=alpha)
    vignette = vignette.filter(ImageFilter.GaussianBlur(60))
    dark = Image.new("RGB", (W, H), (4, 7, 14))
    img = Image.composite(dark, img, vignette)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    img.save(OUT, optimize=True)
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    build()
