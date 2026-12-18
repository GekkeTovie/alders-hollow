"""Extend D:/alder-assets/interior_assets.json with the sound_corner and museum_newsstand props.

Keeps existing entries untouched. Safe to run again: existing ids are skipped.
Uses the room config for dimensions, placeholder kind and repo path.
"""
import json
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
CATALOG = Path("D:/alder-assets/interior_assets.json")

PROMPTS = {
    "sound_piano": "Low-poly old upright piano with worn ivory keys, dark wood panels and a brass candle holder on top",
    "sound_synth_rack": "Low-poly modular synth rack with rows of copper patch cables, knobs and tiny glowing amber lights",
    "sound_speaker_stack": "Low-poly stack of vintage wooden speakers with round paper cones and aged brass corners",
    "sound_stool": "Low-poly round wooden piano stool with a worn red cushion and four turned legs",
    "sound_record_cabinet": "Low-poly wooden record cabinet with slightly open doors and rows of vinyl record sleeves",
    "sound_wall_panel": "Low-poly acoustic wall panel of dark timber slats with soft copper trim",
    "museum_display_case": "Low-poly glass curiosity display case on a dark wooden base with small oddities inside",
    "museum_newsstand_rack": "Low-poly wooden newsstand rack with folded newspapers and magazine shelves",
    "museum_reading_desk": "Low-poly reading desk with an open book and a small brass lamp with warm amber glow",
    "museum_fossil_cabinet": "Low-poly glass fossil cabinet with shelves of small stone fossils and brass labels",
    "museum_magazine_table": "Low-poly low wooden magazine table with a few stacked magazines and a small potted plant",
    "museum_postcard_stand": "Low-poly rotating postcard stand of dark wood and brass with rows of blank postcards",
}

STYLE_SUFFIX = (
    "Low-poly stylized game prop, matte hand-painted look, muted dark-fantasy palette of warm wood, "
    "dusk purple, aged brass and soft amber (#FFB84C) accents, clean silhouette, grounded, no text, "
    "no characters, game-ready 3D asset."
)


def dims_from_collider(prop):
    col = prop.get("collider") or {}
    if col.get("type") == "cylinder":
        w = d = round(col.get("radius", 0.4) * 2, 2)
    elif col.get("type") == "box":
        w = round(col.get("width", 1.0), 2)
        d = round(col.get("depth", 1.0), 2)
    else:
        w = d = 1.0
    h = round(col.get("height", 1.0), 2)
    return w, h, d


def main():
    catalog = json.loads(CATALOG.read_text(encoding="utf-8"))
    added = []
    for building in ("sound_corner", "museum_newsstand"):
        cfg = json.loads((REPO / f"apps/server/config/interiors/{building}.json").read_text(encoding="utf-8"))
        for prop in cfg["props"]:
            pid = prop["id"]
            if pid in catalog:
                continue
            w, h, d = dims_from_collider(prop)
            budget = 3000 if max(w, h, d) <= 1.6 else 5000
            prompt = PROMPTS.get(pid, prop["name"])
            catalog[pid] = {
                "id": pid,
                "name": prop["name"],
                "group": "interieur",
                "building_id": building,
                "placeholder": prop.get("placeholder", "table"),
                "priority": "P1",
                "budget": budget,
                "width_m": w,
                "height_m": h,
                "depth_m": d,
                "dims_estimated": False,
                "texture_size": 512,
                "seed": 12345,
                "repo_path": prop["model"],
                "prompt": f"{prompt}. {STYLE_SUFFIX}",
            }
            added.append(pid)
    CATALOG.write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"added {len(added)} interior assets: {', '.join(added) if added else 'none'}")
    print(f"catalog now has {len(catalog)} assets")


if __name__ == "__main__":
    main()
