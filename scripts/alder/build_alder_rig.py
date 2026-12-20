"""Build rigged low-poly Alder owl and export GLB with animation clips.

Run (headless, CPU only):
  blender --background --python scripts/alder/build_alder_rig.py
Optional preview PNGs (Cycles CPU, low samples, temp folder):
  blender --background --python scripts/alder/build_alder_rig.py -- --preview /tmp/alder-preview

Blender axes: Z up, front is -Y. The glTF exporter turns that into +Y up, front +Z.
Authored at scale 1.0 (about 1.8 m wide x 3.58 m tall x 1.84 m deep); the scene
applies root scale 1.18 like the procedural rig.
"""
import math
import os
import sys

import bpy
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "apps", "web", "public", "assets", "alder", "alder_rigged.glb")

# Palette from apps/server/config/character-core.json visuals.
COLORS = {
    "primary": "#4A3B32",
    "primary_dark": "#342922",
    "belly": "#E9D6B2",
    "face": "#E2CCA4",
    "hat": "#2C2E43",
    "hat_band": "#8A6A3C",
    "accent": "#D49B54",
    "beak": "#DDA24C",
    "beak_lower": "#A9763A",
    "leather": "#6A472A",
    "leather_dark": "#4B3222",
    "brass": "#B57B3D",
    "gold": "#D8A84F",
    "monocle": "#FFB84C",
    "eye_white": "#F7E9CD",
    "iris": "#B8792E",
    "pupil": "#17110C",
    "glint": "#FFFFFF",
    "claw": "#3A2A1E",
}


def rgb(hex_color):
    h = hex_color.lstrip("#")
    srgb = [int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb)


def make_material(name, color_key, roughness=0.75, metallic=0.0, emission=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    col = rgb(COLORS[color_key])
    bsdf.inputs["Base Color"].default_value = (*col, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission > 0:
        bsdf.inputs["Emission Color"].default_value = (*col, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission
    return mat


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 24
    scene.unit_settings.system = "METRIC"
    return scene


MATS = {}


def build_materials():
    MATS["primary"] = make_material("AlderPrimary", "primary", 0.82)
    MATS["primary_dark"] = make_material("AlderPrimaryDark", "primary_dark", 0.85)
    MATS["belly"] = make_material("AlderBelly", "belly", 0.85)
    MATS["face"] = make_material("AlderFace", "face", 0.85)
    MATS["hat"] = make_material("AlderHat", "hat", 0.88)
    MATS["hat_band"] = make_material("AlderHatBand", "hat_band", 0.7)
    MATS["accent"] = make_material("AlderAccent", "accent", 0.72)
    MATS["beak"] = make_material("AlderBeak", "beak", 0.55)
    MATS["beak_lower"] = make_material("AlderBeakLower", "beak_lower", 0.55)
    MATS["leather"] = make_material("AlderLeather", "leather", 0.8)
    MATS["leather_dark"] = make_material("AlderLeatherDark", "leather_dark", 0.8)
    MATS["brass"] = make_material("AlderBrass", "brass", 0.35, 0.65, 0.35)
    MATS["gold"] = make_material("AlderGold", "gold", 0.4, 0.45, 0.25)
    MATS["monocle"] = make_material("AlderMonocle", "monocle", 0.25, 0.3, 1.4)
    MATS["eye_white"] = make_material("AlderEyeWhite", "eye_white", 0.35, 0.0, 0.12)
    MATS["iris"] = make_material("AlderIris", "iris", 0.4)
    MATS["pupil"] = make_material("AlderPupil", "pupil", 0.3)
    MATS["glint"] = make_material("AlderGlint", "glint", 0.2, 0.0, 0.6)
    MATS["claw"] = make_material("AlderClaw", "claw", 0.6)


PARTS = []


def register(obj, bone, material):
    obj.data.materials.append(MATS[material])
    vg = obj.vertex_groups.new(name=bone)
    vg.add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")
    PARTS.append(obj)
    return obj


def sphere(name, loc, radii, bone, material, segs=16, rings=10, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=1.0, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = radii
    obj.rotation_euler = rot
    return register(obj, bone, material)


def cone(name, loc, radius1, radius2, depth, bone, material, verts=12, rot=(0, 0, 0), scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_cone_add(
        vertices=verts, radius1=radius1, radius2=radius2, depth=depth, location=loc
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_euler = rot
    obj.scale = scale
    return register(obj, bone, material)


def cylinder(name, loc, radius, depth, bone, material, verts=12, rot=(0, 0, 0), scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=verts, radius=radius, depth=depth, location=loc
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_euler = rot
    obj.scale = scale
    return register(obj, bone, material)


def box(name, loc, size, bone, material, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    obj.rotation_euler = rot
    return register(obj, bone, material)


def torus(name, loc, major, minor, bone, material, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major, minor_radius=minor, major_segments=18, minor_segments=6, location=loc
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_euler = rot
    return register(obj, bone, material)


def build_geometry():
    # Body and belly.
    sphere("body", (0, 0, 1.05), (0.68, 0.62, 0.74), "chest", "primary", 20, 12)
    sphere("belly", (0, -0.36, 0.93), (0.44, 0.24, 0.50), "chest", "belly", 18, 10)

    # Head, face discs and eyes (front is -Y).
    sphere("head", (0, -0.02, 1.66), (0.60, 0.56, 0.55), "head", "primary", 20, 12)
    for side, label in ((-1, "L"), (1, "R")):
        sphere(f"face_disc_{label}", (side * 0.23, -0.44, 1.68), (0.24, 0.10, 0.25), "head", "face", 16, 10)
        sphere(f"eye_white_{label}", (side * 0.23, -0.52, 1.70), (0.145, 0.075, 0.145), "head", "eye_white", 16, 10)
        sphere(f"iris_{label}", (side * 0.23, -0.578, 1.70), (0.105, 0.028, 0.105), "head", "iris", 14, 8)
        sphere(f"pupil_{label}", (side * 0.23, -0.596, 1.70), (0.060, 0.018, 0.060), "head", "pupil", 12, 8)
        sphere(f"glint_{label}", (side * 0.255, -0.610, 1.735), (0.021, 0.010, 0.021), "head", "glint", 8, 6)
        # Brow feathers.
        sphere(
            f"brow_{label}",
            (side * 0.24, -0.50, 1.87),
            (0.19, 0.06, 0.055),
            "head",
            "primary_dark",
            12,
            6,
            rot=(0, side * -0.25, 0),
        )
        # Ear tufts low on the sides, below the brim.
        cone(
            f"tuft_{label}",
            (side * 0.58, -0.08, 1.84),
            0.07,
            0.0,
            0.36,
            "head",
            "primary_dark",
            8,
            rot=(0.2, side * 1.05, 0),
        )

    # Beak.
    cone("beak_upper", (0, -0.66, 1.61), 0.13, 0.0, 0.34, "head", "beak", 10, rot=(math.radians(96), 0, 0))
    cone(
        "beak_lower",
        (0, -0.62, 1.53),
        0.09,
        0.0,
        0.24,
        "beak_lower",
        "beak_lower",
        8,
        rot=(math.radians(104), 0, 0),
    )

    # Monocle on the right eye (+X): brass ring, glowing lens, chain.
    torus("monocle_ring", (0.25, -0.60, 1.70), 0.165, 0.022, "head", "brass", rot=(math.radians(90), 0, 0))
    sphere("monocle_lens", (0.25, -0.59, 1.70), (0.15, 0.025, 0.15), "head", "monocle", 14, 8)
    for i in range(4):
        t = i / 3.0
        sphere(
            f"monocle_chain_{i}",
            (0.25 + t * 0.22, -0.56 + t * 0.04, 1.70 - t * 0.30),
            (0.022, 0.022, 0.022),
            "head",
            "gold",
            8,
            6,
        )

    # Hat: brim with crown and bent tip, slightly tilted.
    cylinder("hat_brim", (0, 0.02, 2.10), 0.72, 0.10, "hat", "hat", 20, rot=(0.05, -0.10, 0))
    cone("hat_crown", (0.05, 0.06, 2.66), 0.50, 0.20, 1.25, "hat", "hat", 16, rot=(0.06, -0.10, 0))
    cone("hat_tip", (0.17, 0.10, 3.36), 0.20, 0.0, 0.55, "hat", "hat", 12, rot=(0.08, -0.22, 0))
    torus("hat_band", (0.02, 0.03, 2.17), 0.455, 0.045, "hat", "hat_band", rot=(0.05, -0.10, 0))
    box("hat_buckle", (0.02, -0.44, 2.17), (0.12, 0.06, 0.12), "hat", "gold", rot=(0.05, -0.10, 0))
    sphere("hat_star", (0.32, 0.13, 3.63), (0.09, 0.09, 0.09), "hat", "gold", 8, 6)

    # Wings (pivot at shoulders); L is -X, matching the procedural model.
    for side, label in ((-1, "L"), (1, "R")):
        bone = f"wing_{label}"
        sphere(
            f"wing_{label}",
            (side * 0.68, 0.04, 0.96),
            (0.17, 0.30, 0.50),
            bone,
            "primary_dark",
            14,
            8,
            rot=(0, side * 0.16, 0),
        )
        for i in (-1, 0, 1):
            sphere(
                f"wing_{label}_feather_{i}",
                (side * (0.70 + i * 0.03), 0.06 + i * 0.05, 0.48 - abs(i) * 0.02),
                (0.085, 0.09, 0.24),
                bone,
                "primary_dark",
                10,
                6,
                rot=(0, side * 0.18, side * i * 0.12),
            )

    # Tail fan.
    for i, spread in enumerate((-0.30, 0.0, 0.30)):
        cone(
            f"tail_feather_{i}",
            (spread * 0.55, 0.66, 0.80),
            0.12,
            0.0,
            0.55,
            "tail",
            "primary_dark",
            8,
            rot=(math.radians(96), 0, spread),
        )

    # Legs and feet.
    for side, label in ((-1, "L"), (1, "R")):
        leg = f"leg_{label}"
        foot = f"foot_{label}"
        sphere(f"thigh_{label}", (side * 0.26, 0.0, 0.48), (0.16, 0.16, 0.22), leg, "primary", 12, 8)
        cylinder(f"tarsus_{label}", (side * 0.26, 0.01, 0.24), 0.045, 0.30, leg, "accent", 10)
        box(f"foot_{label}_pad", (side * 0.26, -0.05, 0.05), (0.20, 0.24, 0.08), foot, "accent")
        for toe in (-0.08, 0.0, 0.08):
            cone(
                f"toe_{label}_{toe}",
                (side * 0.26 + toe, -0.20, 0.045),
                0.045,
                0.0,
                0.20,
                foot,
                "accent",
                8,
                rot=(math.radians(90), 0, 0),
            )
            cone(
                f"claw_{label}_{toe}",
                (side * 0.26 + toe * 1.3, -0.32, 0.04),
                0.022,
                0.0,
                0.09,
                foot,
                "claw",
                6,
                rot=(math.radians(90), 0, 0),
            )
        cone(
            f"back_toe_{label}",
            (side * 0.26, 0.09, 0.04),
            0.035,
            0.0,
            0.14,
            foot,
            "accent",
            6,
            rot=(math.radians(-90), 0, 0),
        )

    # Satchel on left hip with strap across the chest.
    box("satchel_body", (-0.60, -0.24, 0.84), (0.34, 0.20, 0.38), "satchel", "leather", rot=(0.08, 0.0, 0.30))
    box("satchel_flap", (-0.61, -0.26, 1.00), (0.36, 0.22, 0.16), "satchel", "leather_dark", rot=(0.08, 0.0, 0.30))
    box("satchel_buckle", (-0.62, -0.37, 0.95), (0.08, 0.04, 0.08), "satchel", "gold")
    for i in range(9):
        t = i / 8.0
        x = 0.34 - t * 0.88
        y = -0.47 - math.sin(t * math.pi) * 0.13
        z = 1.50 - t * 0.58
        box(f"strap_{i}", (x, y, z), (0.12, 0.035, 0.16), "chest", "leather", rot=(0, 0.42, 0.12))

    # The viewer draws its own ground shadow (alder-shadow); a disc baked into the
    # single skinned mesh could not be hidden there and doubled the shadow.
    return None


def build_armature():
    arm_data = bpy.data.armatures.new("AlderArmature")
    arm = bpy.data.objects.new("AlderArmature", arm_data)
    bpy.context.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    bones = {}

    def add(name, head, tail, parent=None, connect=False):
        b = arm_data.edit_bones.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if parent:
            b.parent = bones[parent]
            b.use_connect = connect
        bones[name] = b
        return b

    add("root", (0, 0, 0), (0, 0, 0.25))
    add("hips", (0, 0, 0.62), (0, 0, 0.92), "root")
    add("chest", (0, 0, 0.92), (0, 0, 1.36), "hips", True)
    add("head", (0, 0, 1.36), (0, 0, 2.02), "chest", True)
    add("hat", (0, 0.02, 2.02), (0.15, 0.10, 3.0), "head", True)
    add("beak_lower", (0, -0.54, 1.56), (0, -0.78, 1.50), "head")
    add("wing_L", (-0.52, 0.02, 1.30), (-0.78, 0.06, 0.55), "chest")
    add("wing_R", (0.52, 0.02, 1.30), (0.78, 0.06, 0.55), "chest")
    add("tail", (0, 0.40, 0.84), (0, 0.92, 0.72), "hips")
    add("leg_L", (-0.26, 0, 0.42), (-0.26, 0, 0.10), "hips")
    add("foot_L", (-0.26, 0, 0.10), (-0.26, -0.28, 0.04), "leg_L", True)
    add("leg_R", (0.26, 0, 0.42), (0.26, 0, 0.10), "hips")
    add("foot_R", (0.26, 0, 0.10), (0.26, -0.28, 0.04), "leg_R", True)
    add("satchel", (-0.48, -0.10, 1.00), (-0.64, -0.26, 0.70), "chest")
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm


def finalize_mesh(arm):
    # Apply object transforms before joining so vertex groups and bounds are exact.
    bpy.ops.object.select_all(action="DESELECT")
    for obj in PARTS:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = PARTS[0]
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bpy.ops.object.join()
    mesh = bpy.context.active_object
    mesh.name = "AlderMesh"
    mesh.data.name = "AlderMesh"
    for poly in mesh.data.polygons:
        poly.use_smooth = True
    modifier = mesh.modifiers.new(name="Armature", type="ARMATURE")
    modifier.object = arm
    mesh.parent = arm
    return mesh


def clear_pose(arm):
    for pb in arm.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0, 0, 0)
        pb.location = (0, 0, 0)
        pb.scale = (1, 1, 1)


def make_action(arm, name, frames, poses):
    """poses: dict frame -> dict bone -> {'rot': (radians...), 'loc': (...) }."""
    if arm.animation_data is None:
        arm.animation_data_create()
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    arm.animation_data.action = action
    clear_pose(arm)
    for frame, bones in poses.items():
        for bone_name, values in bones.items():
            pb = arm.pose.bones[bone_name]
            pb.rotation_mode = "XYZ"
            if "rot" in values:
                pb.rotation_euler = values["rot"]
                pb.keyframe_insert(data_path="rotation_euler", frame=frame)
            if "loc" in values:
                pb.location = values["loc"]
                pb.keyframe_insert(data_path="location", frame=frame)
    for fc in action.fcurves:
        path = fc.data_path
        if not path.startswith("pose.bones"):
            continue
        vals = [kp.co[1] for kp in fc.keyframe_points]
        times = [kp.co[0] for kp in fc.keyframe_points]
        if min(times) > 0:
            fc.keyframe_points.insert(0, vals[0])
        if max(times) < frames:
            fc.keyframe_points.insert(frames, vals[-1])
        for kp in fc.keyframe_points:
            kp.interpolation = "BEZIER"
    action.frame_range = (0, frames)
    return action


def build_actions(arm):
    R = math.radians

    def pose(rot=None, loc=None):
        out = {}
        for bone, val in (rot or {}).items():
            out.setdefault(bone, {})["rot"] = tuple(R(v) for v in val)
        for bone, val in (loc or {}).items():
            out.setdefault(bone, {})["loc"] = tuple(val)
        return out

    actions = {}

    # idle: breathing, slight head/hat/tail sway. 2.0s = 48 frames.
    actions["idle"] = make_action(
        arm,
        "idle",
        48,
        {
            0: pose(rot={"chest": (0, 0, 0), "head": (0, 0, 0), "hat": (0, 0, 0), "tail": (0, 0, 0), "wing_L": (0, 0, 0), "wing_R": (0, 0, 0)}),
            12: pose(rot={"chest": (2, 0, 0), "head": (-2, 3, 1), "hat": (0, 0, -2), "tail": (0, 0, 4), "wing_L": (2, 0, -2), "wing_R": (2, 0, 2)}),
            24: pose(rot={"chest": (0, 0, 0), "head": (0, 0, 0), "hat": (0, 0, 0), "tail": (0, 0, 0), "wing_L": (0, 0, 0), "wing_R": (0, 0, 0)}),
            36: pose(rot={"chest": (2, 0, 0), "head": (-2, -3, -1), "hat": (0, 0, 2), "tail": (0, 0, -4), "wing_L": (2, 0, -2), "wing_R": (2, 0, 2)}),
            48: pose(rot={"chest": (0, 0, 0), "head": (0, 0, 0), "hat": (0, 0, 0), "tail": (0, 0, 0), "wing_L": (0, 0, 0), "wing_R": (0, 0, 0)}),
        },
    )

    # walk: waddling loop, legs alternate, wings swing. 0.8s = 20 frames (2 steps).
    walk = {}
    for i, f in enumerate((0, 5, 10, 15, 20)):
        s = math.sin(i / 4 * 2 * math.pi)
        walk[f] = pose(
            rot={
                "hips": (0, 0, 5 * s),
                "chest": (4, 0, -4 * s),
                "head": (-2 * abs(s), 0, 3 * s),
                "hat": (0, 0, -5 * s),
                "wing_L": (0, 0, -8 * s),
                "wing_R": (0, 0, -8 * s),
                "leg_L": (22 * s, 0, 0),
                "leg_R": (-22 * s, 0, 0),
                "foot_L": (-14 * max(0, s), 0, 0),
                "foot_R": (-14 * max(0, -s), 0, 0),
                "tail": (0, 0, 6 * s),
            },
            loc={"hips": (0, 0.05 * abs(s), 0)},
        )
    actions["walk"] = make_action(arm, "walk", 20, walk)

    # think: slow head tilt side to side, wing to beak. 2.4s = 56 frames.
    actions["think"] = make_action(
        arm,
        "think",
        56,
        {
            0: pose(rot={"head": (0, 0, 0), "wing_R": (0, 0, 0), "hat": (0, 0, 0)}),
            14: pose(rot={"head": (-4, 14, 10), "wing_R": (-35, 0, 20), "hat": (0, 0, 6)}),
            28: pose(rot={"head": (2, -10, -8), "wing_R": (-25, 0, 12), "hat": (0, 0, -5)}),
            42: pose(rot={"head": (-4, 12, 8), "wing_R": (-35, 0, 20), "hat": (0, 0, 5)}),
            56: pose(rot={"head": (0, 0, 0), "wing_R": (0, 0, 0), "hat": (0, 0, 0)}),
        },
    )

    # sleep: slumped head, closed wing tuck, slow breath. 3.2s = 76 frames.
    actions["sleep"] = make_action(
        arm,
        "sleep",
        76,
        {
            0: pose(rot={"chest": (4, 0, 0), "head": (18, 0, 6), "hat": (4, -8, 0), "wing_L": (4, 0, 0), "wing_R": (4, 0, 0), "tail": (0, 0, 0)}),
            38: pose(rot={"chest": (7, 0, 0), "head": (21, 0, 7), "hat": (6, -8, 0), "wing_L": (8, 0, 0), "wing_R": (8, 0, 0), "tail": (0, 0, 2)}),
            76: pose(rot={"chest": (4, 0, 0), "head": (18, 0, 6), "hat": (4, -8, 0), "wing_L": (4, 0, 0), "wing_R": (4, 0, 0), "tail": (0, 0, 0)}),
        },
    )

    # sit: lowered body, legs folded forward. 2.0s = 48 frames.
    actions["sit"] = make_action(
        arm,
        "sit",
        48,
        {
            0: pose(rot={"hips": (-10, 0, 0), "chest": (4, 0, 0), "head": (-4, 0, 0), "leg_L": (-55, 0, 0), "leg_R": (-55, 0, 0), "foot_L": (40, 0, 0), "foot_R": (40, 0, 0), "wing_L": (6, 0, 0), "wing_R": (6, 0, 0)}, loc={"hips": (0, -0.15, 0)}),
            24: pose(rot={"hips": (-10, 0, 0), "chest": (6, 0, 0), "head": (-3, 2, 1), "leg_L": (-55, 0, 0), "leg_R": (-55, 0, 0), "foot_L": (40, 0, 0), "foot_R": (40, 0, 0), "wing_L": (7, 0, 0), "wing_R": (7, 0, 0)}, loc={"hips": (0, -0.16, 0)}),
            48: pose(rot={"hips": (-10, 0, 0), "chest": (4, 0, 0), "head": (-4, 0, 0), "leg_L": (-55, 0, 0), "leg_R": (-55, 0, 0), "foot_L": (40, 0, 0), "foot_R": (40, 0, 0), "wing_L": (6, 0, 0), "wing_R": (6, 0, 0)}, loc={"hips": (0, -0.15, 0)}),
        },
    )

    # call: speaking / calling out, beak opens, head nods, right wing gestures. 1.2s = 30 frames.
    call = {}
    for f, t in ((0, 0), (8, 0.25), (15, 0.5), (23, 0.75), (30, 1)):
        ph = t * 2 * math.pi
        call[f] = pose(
            rot={
                "beak_lower": (8 + (0.5 - 0.5 * math.cos(ph * 2)) * 14, 0, 0),
                "head": (math.sin(ph) * 4, math.sin(ph) * 6, 2 * math.sin(ph)),
                "chest": (2 * math.sin(ph), 0, 0),
                "wing_R": (-50, 0, 30 + math.sin(ph) * 15),
                "wing_L": (0, 0, 0),
                "hat": (0, 0, math.sin(ph) * 3),
            }
        )
    actions["call"] = make_action(arm, "call", 30, call)

    # stir: lean forward, right wing circles above workbench, head looks down. 1.6s = 40 frames.
    stir = {}
    for i in range(5):
        f = i * 10
        ph = i / 4 * 2 * math.pi
        stir[f] = pose(
            rot={
                "chest": (16, 0, 0),
                "head": (18, 3 * math.cos(ph), 2 * math.cos(ph)),
                "wing_R": (-75 + 18 * math.sin(ph), 0, 30 + 22 * math.cos(ph)),
                "wing_L": (-25, 0, -8),
                "hat": (4, -4, 2 * math.cos(ph)),
            }
        )
    actions["stir"] = make_action(arm, "stir", 40, stir)

    # read: both wings hold a book in front, head scans slowly. 2.0s = 48 frames.
    actions["read"] = make_action(
        arm,
        "read",
        48,
        {
            0: pose(rot={"chest": (8, 0, 0), "head": (14, -8, 2), "wing_L": (-60, 0, -28), "wing_R": (-60, 0, 28), "hat": (3, 0, 0)}),
            16: pose(rot={"chest": (8, 0, 0), "head": (16, 0, 0), "wing_L": (-60, 0, -28), "wing_R": (-64, 0, 28), "hat": (3, 0, 0)}),
            32: pose(rot={"chest": (8, 0, 0), "head": (14, 8, -2), "wing_L": (-58, 0, -28), "wing_R": (-60, 0, 28), "hat": (3, 0, 0)}),
            48: pose(rot={"chest": (8, 0, 0), "head": (14, -8, 2), "wing_L": (-60, 0, -28), "wing_R": (-60, 0, 28), "hat": (3, 0, 0)}),
        },
    )

    # write: both wings forward, right wing scribbles, head down. 1.2s = 30 frames.
    write = {}
    for i in range(5):
        f = round(i / 4 * 30)
        ph = i / 4 * 2 * math.pi
        write[f] = pose(
            rot={
                "chest": (12, 0, 0),
                "head": (20 + 2 * math.sin(ph * 2), 4 * math.sin(ph), 0),
                "wing_L": (-55, 0, -22),
                "wing_R": (-70 + 6 * math.sin(ph * 2), 0, 26 + 10 * math.cos(ph * 2)),
                "hat": (3, 0, math.sin(ph) * 2),
            }
        )
    actions["write"] = make_action(arm, "write", 30, write)

    # play: alternating wing taps on an instrument, head sways. 1.2s = 30 frames.
    play = {}
    for i in range(5):
        f = round(i / 4 * 30)
        ph = i / 4 * 2 * math.pi
        tap = math.sin(ph)
        play[f] = pose(
            rot={
                "chest": (6, 0, 0),
                "head": (4, 6 * math.sin(ph), 5 * math.sin(ph)),
                "wing_L": (-62 + 14 * tap, 0, -26),
                "wing_R": (-62 - 14 * tap, 0, 26),
                "hat": (2, 0, 4 * math.sin(ph)),
            }
        )
    actions["play"] = make_action(arm, "play", 30, play)

    # offer: right wing stretches forward offering, slight bow. 1.6s = 40 frames.
    actions["offer"] = make_action(
        arm,
        "offer",
        40,
        {
            0: pose(rot={"chest": (8, 0, 0), "head": (10, 0, 0), "wing_R": (-68, 0, 22), "wing_L": (-10, 0, -6), "hat": (3, 0, 0)}),
            20: pose(rot={"chest": (12, 0, 0), "head": (14, 0, 0), "wing_R": (-78, 0, 26), "wing_L": (-10, 0, -6), "hat": (4, 0, 0)}),
            40: pose(rot={"chest": (8, 0, 0), "head": (10, 0, 0), "wing_R": (-68, 0, 22), "wing_L": (-10, 0, -6), "hat": (3, 0, 0)}),
        },
    )

    # market: reach toward stall, head turns to wing, small tasting bob. 1.6s = 40 frames.
    actions["market"] = make_action(
        arm,
        "market",
        40,
        {
            0: pose(rot={"chest": (6, 0, 0), "head": (8, 14, 2), "wing_R": (-66, 0, 14), "wing_L": (-8, 0, -6), "hat": (2, 0, 3)}),
            16: pose(rot={"chest": (8, 0, 0), "head": (4, 4, 0), "wing_R": (-88, 0, 28), "wing_L": (-8, 0, -6), "hat": (3, 0, 0)}),
            28: pose(rot={"chest": (6, 0, 0), "head": (10, 12, 2), "wing_R": (-70, 0, 18), "wing_L": (-8, 0, -6), "hat": (2, 0, 2)}),
            40: pose(rot={"chest": (6, 0, 0), "head": (8, 14, 2), "wing_R": (-66, 0, 14), "wing_L": (-8, 0, -6), "hat": (2, 0, 3)}),
        },
    )

    # lean: upper body leans forward on a railing, both wings resting forward. 2.0s = 48 frames.
    actions["lean"] = make_action(
        arm,
        "lean",
        48,
        {
            0: pose(rot={"chest": (20, 0, 0), "head": (2, -8, 0), "wing_L": (-52, 0, -12), "wing_R": (-52, 0, 12), "hat": (3, 0, 0)}),
            24: pose(rot={"chest": (22, 0, 0), "head": (0, 8, 0), "wing_L": (-52, 0, -12), "wing_R": (-52, 0, 12), "hat": (3, 0, 0)}),
            48: pose(rot={"chest": (20, 0, 0), "head": (2, -8, 0), "wing_L": (-52, 0, -12), "wing_R": (-52, 0, 12), "hat": (3, 0, 0)}),
        },
    )

    # look_around: head turns right, left, tilts up. 3.0s = 72 frames.
    actions["look_around"] = make_action(
        arm,
        "look_around",
        72,
        {
            0: pose(rot={"head": (0, 0, 0), "hat": (0, 0, 0), "chest": (0, 0, 0)}),
            16: pose(rot={"head": (-6, 30, 4), "hat": (0, 0, 6), "chest": (-2, 8, 0)}),
            34: pose(rot={"head": (-8, 0, -6), "hat": (0, 0, 0), "chest": (0, 0, 0)}),
            50: pose(rot={"head": (-6, -30, -4), "hat": (0, 0, -6), "chest": (-2, -8, 0)}),
            72: pose(rot={"head": (0, 0, 0), "hat": (0, 0, 0), "chest": (0, 0, 0)}),
        },
    )

    # wave: right wing raised and waving. 1.0s = 24 frames.
    wave = {}
    for i in range(7):
        f = round(i / 6 * 24)
        ph = i / 6 * 2 * math.pi
        wave[f] = pose(
            rot={
                "wing_R": (-12, -8, -100 + 18 * math.sin(ph)),
                "head": (-2, 4, 3 + 2 * math.sin(ph)),
                "hat": (0, 0, 3 * math.sin(ph)),
                "chest": (2, 0, 2 * math.sin(ph)),
            }
        )
    actions["wave"] = make_action(arm, "wave", 24, wave)

    # hop: happy flutter hop. 0.8s = 20 frames.
    hop = {}
    for i in range(5):
        f = i * 5
        ph = i / 4 * 2 * math.pi
        lift = max(0.0, math.sin(ph)) * 0.30
        hop[f] = pose(
            rot={
                "wing_L": (0, 0, 70 * max(0, math.sin(ph))),
                "wing_R": (0, 0, -70 * max(0, math.sin(ph))),
                "leg_L": (25 * max(0, math.sin(ph)), 0, 0),
                "leg_R": (25 * max(0, math.sin(ph)), 0, 0),
                "tail": (-10 * max(0, math.sin(ph)), 0, 0),
                "head": (-4 * max(0, math.sin(ph)), 0, 0),
            },
            loc={"hips": (0, lift, 0)},
        )
    actions["hop"] = make_action(arm, "hop", 20, hop)

    return actions


def export_glb(arm, mesh):
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    mesh.select_set(True)
    bpy.context.view_layer.objects.active = arm
    arm.animation_data.action = None
    clear_pose(arm)
    kwargs = dict(
        filepath=OUT,
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_yup=True,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_force_sampling=True,
        export_frame_range=False,
        export_skins=True,
        export_def_bones=False,
        export_optimize_animation_size=True,
        export_cameras=False,
        export_lights=False,
        export_extras=False,
        export_materials="EXPORT",
        export_normals=True,
        export_texcoords=False,
    )
    try:
        bpy.ops.export_scene.gltf(**kwargs)
    except TypeError:
        for key in ("export_animation_mode", "export_def_bones", "export_optimize_animation_size"):
            kwargs.pop(key, None)
        bpy.ops.export_scene.gltf(**kwargs)


def print_stats(arm, mesh, actions):
    world = mesh.matrix_world
    coords = [world @ v.co for v in mesh.data.vertices]
    mins = [min(c[i] for c in coords) for i in range(3)]
    maxs = [max(c[i] for c in coords) for i in range(3)]
    tris = sum(max(1, len(p.vertices) - 2) for p in mesh.data.polygons)
    print("ALDER_RIG_REPORT")
    print(f"file={OUT} size={os.path.getsize(OUT) if os.path.exists(OUT) else 0}")
    print(f"bones={len(arm.data.bones)} names={[b.name for b in arm.data.bones]}")
    print(f"meshes=1 verts={len(mesh.data.vertices)} tris={tris} materials={len(mesh.data.materials)}")
    print(f"vertex_groups={len(mesh.vertex_groups)}")
    print("bounds_blender_xyz=" + ", ".join(f"{mins[i]:.3f}..{maxs[i]:.3f}" for i in range(3)))
    print("actions=" + ", ".join(f"{name}:{int(a.frame_range[1])}f/{a.frame_range[1]/24:.2f}s" for name, a in actions.items()))


def render_preview(arm, out_dir):
    """Small CPU Cycles previews for visual checks (optional)."""
    os.makedirs(out_dir, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 8
    scene.cycles.use_denoising = False
    scene.render.resolution_x = 420
    scene.render.resolution_y = 420
    scene.render.film_transparent = False
    world = bpy.data.worlds.new("PreviewWorld")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.07, 0.09, 0.13, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.8
    scene.world = world
    bpy.ops.object.light_add(type="AREA", location=(3, -5, 6))
    key = bpy.context.object
    key.data.energy = 700
    key.data.size = 5
    key.rotation_euler = (math.radians(45), 0, math.radians(30))
    bpy.ops.object.light_add(type="AREA", location=(-4, -2, 3))
    fill = bpy.context.object
    fill.data.energy = 250
    fill.rotation_euler = (math.radians(65), 0, math.radians(-60))
    bpy.ops.object.camera_add(location=(0, -8, 2.2))
    cam = bpy.context.object
    cam.data.lens = 55
    scene.camera = cam

    def aim(pos):
        cam.location = pos
        direction = Vector((0, 0, 1.85)) - Vector(pos)
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    arm.animation_data.action = bpy.data.actions.get("idle")
    scene.frame_set(12)
    views = {"front": (0, -8, 2.3), "threequarter": (5.5, -6, 3.0), "side": (8, 0, 2.3), "back": (0, 8, 2.4)}
    for name, pos in views.items():
        aim(pos)
        scene.render.filepath = os.path.join(out_dir, f"alder_{name}.png")
        bpy.ops.render.render(write_still=True)
    for clip, frame in (("walk", 5), ("stir", 20), ("wave", 6)):
        arm.animation_data.action = bpy.data.actions.get(clip)
        scene.frame_set(frame)
        aim((5.5, -6, 3.0))
        scene.render.filepath = os.path.join(out_dir, f"alder_{clip}.png")
        bpy.ops.render.render(write_still=True)


def main():
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    reset_scene()
    build_materials()
    build_geometry()
    arm = build_armature()
    mesh = finalize_mesh(arm)
    actions = build_actions(arm)
    export_glb(arm, mesh)
    print_stats(arm, mesh, actions)
    if "--preview" in args:
        idx = args.index("--preview")
        render_preview(arm, args[idx + 1] if idx + 1 < len(args) else "/tmp/alder-preview")


if __name__ == "__main__":
    main()
