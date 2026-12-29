"""
build_hero_athlete.py — Builds Grand Arena 3D's 65-bone sculpted hero athlete (ZERO shape stacking!)
derived cleanly from player_aaa.blend -> saved independently at Track and Field/assets_src/athlete_hero.blend.

Features:
  - 65 real rigged bones (Root, Hips, Spine, Spine1, Chest, Neck, Head, Jaw, Shoulders/Arms/Twists/Hands,
    30 articulated finger bones, Legs/Twists/Feet/Toes + Ball_Socket_L/R, Bat_Socket, Racket_Socket, Javelin_Socket)
  - Clean athletic human silhouette (cricket pads, helmet, gloves, cap stripped!)
  - Exports Mixamo-ready T-pose FBX (assets_src/athlete_hero_tpose.fbx)
  - Bakes 10 athletic clips with real world-space analytical 2-bone IK (via anim_kit.py):
      Idle, Sprint, Hurdle_Jump, Swim_Freestyle, LJ_Hang,
      Tennis_Ready, Tennis_Forehand, Tennis_Backhand, Tennis_Smash, Tennis_Drop, Celebrate
  - Exports public/assets/models/athlete_hero.glb
"""
import math
import os
import sys
import bpy
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
TF_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
CRICKET_SRC = os.path.abspath(os.path.join(TF_ROOT, "..", "Cricket", "assets_src"))
TEMPLATE_BLEND = os.path.join(CRICKET_SRC, "player_aaa.blend")
OUT_BLEND = os.path.join(TF_ROOT, "assets_src", "athlete_hero.blend")
OUT_TPose_FBX = os.path.join(TF_ROOT, "assets_src", "athlete_hero_tpose.fbx")
OUT_GLB = os.path.join(TF_ROOT, "public", "assets", "models", "athlete_hero.glb")
TEX_DIR = os.path.join(TF_ROOT, "assets_src", "textures")

if CRICKET_SRC not in sys.path:
    sys.path.insert(0, CRICKET_SRC)
import anim_kit as ak

HERO_KEEP = {
    "Player_Rig",
    "Hero_Hair",
    "Hero_Head",
    "Hero_Jersey",
    "Hero_Limbs",
    "Hero_Shoes",
    "Hero_Trousers",
}


def curl_fingers(arm, side, amount=1.0):
    if amount <= 0.25:
        ak.open_hand_fingers(arm, side, relax=max(0.06, amount))
    elif amount >= 0.85:
        ak.grip_bat_fingers(arm, side, tight=min(1.05, amount))
    else:
        for finger, mult in (("Index", 0.9), ("Middle", 1.0), ("Ring", 1.05), ("Pinky", 1.0)):
            ak.curl_finger(arm, side, finger, amount * mult * 0.72, amount * mult * 0.85, amount * mult * 0.62)
        ak.curl_finger(arm, side, "Thumb", amount * 0.52, amount * 0.58, amount * 0.42, splay=-0.16)


def _context_override(active_obj, selected_objs):
    win = bpy.context.window or (bpy.context.window_manager.windows[0] if bpy.context.window_manager.windows else None)
    view_3d = next((a for a in win.screen.areas if a.type == "VIEW_3D"), None) if win else None
    kw = {
        "active_object": active_obj,
        "object": active_obj,
        "selected_objects": list(selected_objs),
        "selected_editable_objects": list(selected_objs),
    }
    if win:
        kw["window"] = win
        kw["screen"] = win.screen
    if view_3d:
        kw["area"] = view_3d
    return kw


def ensure_sport_sockets(arm):
    """Add Racket_Socket and Javelin_Socket parented to Hand_R -> 65 total bones!"""
    arm.hide_viewport = False
    arm.hide_set(False)
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    with bpy.context.temp_override(**_context_override(arm, [arm])):
        bpy.ops.object.mode_set(mode="EDIT")
        eb = arm.data.edit_bones
        hand_r = eb.get("Hand_R")
        if hand_r:
            for sock_name, offset, tail_off in (
                ("Racket_Socket", Vector((-0.025, -0.02, -0.03)), Vector((0.0, -0.14, 0.0))),
                ("Javelin_Socket", Vector((-0.02, 0.0, -0.02)), Vector((0.0, -0.16, 0.0))),
            ):
                if sock_name not in eb:
                    sb = eb.new(sock_name)
                    sb.head = hand_r.head + offset
                    sb.tail = sb.head + tail_off
                    sb.parent = hand_r
                    sb.use_connect = False
        bpy.ops.object.mode_set(mode="OBJECT")
    return len(arm.data.bones)


def fix_hair_fit():
    """Raise & expand Hero_Hair vertices slightly so the scalp crown never pokes through."""
    hair = bpy.data.objects.get("Hero_Hair")
    if hair and hair.type == "MESH":
        ys = [v.co.y for v in hair.data.vertices]
        zs = [v.co.z for v in hair.data.vertices]
        cy = sum(ys) / len(ys)
        cz = min(zs)
        for v in hair.data.vertices:
            v.co.x *= 1.06
            v.co.y = cy + (v.co.y - cy) * 1.06
            v.co.z = cz + (v.co.z - cz) * 1.38 + 0.004
        hair.data.update()
    hmat = bpy.data.materials.get("Mat_Hair")
    if hmat and hmat.use_nodes:
        bsdf = next((n for n in hmat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf:
            bsdf.inputs["Roughness"].default_value = 0.64


def attach_jersey_normal_map():
    """Layer subtle breathable athletic knit normal texture onto Hero_Jersey primary/sleeve mats."""
    norm_path = os.path.join(TEX_DIR, "jersey_normal.png")
    if not os.path.exists(norm_path):
        return
    img = bpy.data.images.load(norm_path, check_existing=True)
    try:
        img.colorspace_settings.name = "Non-Color"
        img.pack()
    except Exception:
        pass
    for mname in ("Mat_Jersey_Primary", "Mat_Jersey_Sleeve"):
        mat = bpy.data.materials.get(mname)
        if not mat or not mat.use_nodes:
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not bsdf:
            continue
        bsdf.inputs["Roughness"].default_value = 0.62
        if not any(n.type == "NORMAL_MAP" for n in nt.nodes):
            tn = nt.nodes.new("ShaderNodeTexImage")
            tn.image = img
            nm = nt.nodes.new("ShaderNodeNormalMap")
            nm.inputs["Strength"].default_value = 0.25
            nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
            nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])


def bake_ik_action(arm, name, length, pose_fn):
    act = ak.get_or_create_action(arm, name, length)
    for f in range(1, length + 1):
        t = (f - 1) / max(1, length - 1)
        ak.reset_pose(arm)
        pose_fn(arm, t)
        ak.key_all_bones(arm, f)
    ak.set_smooth_interp(act)
    ak.finalize_action_to_nla(arm, act, 1, length)


# Exact Player_Rig rest proportions:
#   Hips.z = 0.875 | Thigh = 0.385 | Shin = 0.374 | Foot.z = 0.112 (sole z = 0.015)
#   Shoulder.z = 1.375 | UpperArm = 0.299 | ForeArm = 0.231 (total reach = 0.530)
#   Rig faces Blender -Y (exports to Three.js +Z with export_yup=True)
#   VERIFIED axis signs on Player_Rig:
#     hips_pitch > 0 leans FORWARD (-Y), +pi/2 = face-down prone!
#     spine_pitch < 0 leans FORWARD (-Y) (Spine local X = -1,0,0)
#     spine_yaw twists around world +Z!

def p_idle(arm, t):
    bob = math.sin(t * math.tau) * 0.012
    ak.set_torso_chain(arm, (0.0, 0.0, 0.865 + bob), spine_pitch=-0.04 - math.sin(t * math.tau) * 0.02)
    ak.solve_leg_ik(arm, "L", (0.12, 0.0, 0.112), (0.14, -0.45, 0.48), (0.0, -1.0, 0.0))
    ak.solve_leg_ik(arm, "R", (-0.12, 0.0, 0.112), (-0.14, -0.45, 0.48), (0.0, -1.0, 0.0))
    ak.solve_arm_ik(arm, "L", (0.28, -0.05, 0.90), (0.42, 0.22, 1.14))
    ak.solve_arm_ik(arm, "R", (-0.28, -0.05, 0.90), (-0.42, 0.22, 1.14))
    curl_fingers(arm, "L", 0.18)
    curl_fingers(arm, "R", 0.18)


def p_sprint(arm, t):
    ph = t * math.tau
    sl = math.sin(ph)
    cl = math.cos(ph)
    bob = abs(cl) * 0.045
    # Dynamic forward Olympic sprint lean!
    ak.set_torso_chain(
        arm,
        (0.0, 0.0, 0.84 + bob),
        hips_yaw=sl * 0.12,
        hips_pitch=0.18,
        spine_pitch=-0.16,
        spine_yaw=-sl * 0.28,
        head_pitch=0.12,
    )

    # Alternating sprint stride (facing -Y) — tuned to 0.759m leg length
    ak.solve_leg_ik(arm, "L", (0.11, -sl * 0.40, 0.112 + max(0.0, cl) * 0.24), (0.11, -0.60, 0.56), (0, -1, 0))
    ak.solve_leg_ik(arm, "R", (-0.11, sl * 0.40, 0.112 + max(0.0, -cl) * 0.24), (-0.11, -0.60, 0.56), (0, -1, 0))

    # Crisp 90-deg athletic arm pump driving past the hips
    ak.solve_arm_ik(arm, "L", (0.25, sl * 0.24 - 0.18, 1.06 + max(0, -sl) * 0.10), (0.34, 0.24 + sl * 0.26, 0.98))
    ak.solve_arm_ik(arm, "R", (-0.25, -sl * 0.24 - 0.18, 1.06 + max(0, sl) * 0.10), (-0.34, 0.24 - sl * 0.26, 0.98))
    curl_fingers(arm, "L", 0.55)
    curl_fingers(arm, "R", 0.55)


def p_hurdle_jump(arm, t):
    arch = math.sin(t * math.pi)
    ak.set_torso_chain(
        arm,
        (0.0, 0.0, 0.88 + arch * 0.16),
        hips_pitch=0.22 * arch,
        spine_pitch=-0.28 * arch,
        head_pitch=0.14 * arch,
    )
    # Lead leg extended cleanly forward over rail; trail leg bent wide laterally (no twist!)
    ak.solve_leg_ik(arm, "L", (0.12, -0.56 * arch - 0.08, 0.14 + 0.52 * arch), (0.12, -0.45, 0.92), (0, -1, 0))
    ak.solve_leg_ik(arm, "R", (-0.26 * arch - 0.12, 0.28 * arch + 0.12, 0.14 + 0.36 * arch), (-0.42, -0.05, 0.62), (-0.5, -0.8, 0))
    ak.solve_arm_ik(arm, "L", (0.18, -0.38 * arch - 0.08, 1.12), (0.38, 0.18, 1.10))
    ak.solve_arm_ik(arm, "R", (-0.28, 0.22 * arch, 1.12), (-0.46, 0.22, 1.14))
    curl_fingers(arm, "L", 0.25)
    curl_fingers(arm, "R", 0.25)


def p_swim_freestyle(arm, t):
    ph = t * math.tau
    # FACE-DOWN PRONE SWIMMER facing -Y (chest down toward -Z, head at -Y, feet trailing at +Y!)
    ak.set_torso_chain(
        arm,
        (0.0, 0.0, 0.46),
        hips_pitch=math.pi * 0.49,
        hips_roll=math.sin(ph) * 0.18,
        spine_pitch=-0.04,
        head_yaw=max(0.0, math.sin(ph)) * 0.50,
        head_pitch=-0.22,
    )
    # Straight alternating flutter kick behind hips (+Y)
    kl = math.sin(ph * 2.0) * 0.10
    kr = -kl
    ak.solve_leg_ik(arm, "L", (0.11, 0.72, 0.44 + kl), (0.11, 0.38, 0.36 + kl), (0, 1, 0))
    ak.solve_leg_ik(arm, "R", (-0.11, 0.72, 0.44 + kr), (-0.11, 0.38, 0.36 + kr), (0, 1, 0))
    # High-elbow front crawl arm recovery + pull
    for side, sx, off in (("L", 0.28, 0.0), ("R", -0.28, math.pi)):
        a = ph + off
        reach_y = -0.52 - math.cos(a) * 0.36
        reach_z = 0.46 + math.sin(a) * 0.28
        ak.solve_arm_ik(arm, side, (sx, reach_y, reach_z), (sx * 1.45, -0.34, 0.72 if math.sin(a) > 0 else 0.28))
    curl_fingers(arm, "L", 0.08)
    curl_fingers(arm, "R", 0.08)


def p_lj_hang(arm, t):
    # Stage 1: Takeoff Drive (0..0.35) -> Stage 2: Hang/Sail (0.35..0.72) -> Stage 3: Deep Pike Landing (0.72..1.0)
    if t < 0.35:
        u = t / 0.35
        ak.set_torso_chain(arm, (0.0, 0.0, 0.90), hips_pitch=-0.06, spine_pitch=0.14, head_pitch=-0.10)
        ak.solve_leg_ik(arm, "L", (0.12, -0.40 * u, 0.14 + 0.44 * u), (0.12, -0.55, 0.78), (0, -1, 0))
        ak.solve_leg_ik(arm, "R", (-0.12, 0.38 * u, 0.14 + 0.16 * u), (-0.12, -0.22, 0.48), (0, -1, 0))
        ak.solve_arm_ik(arm, "L", (0.28, -0.34 * u, 1.38 + 0.28 * u), (0.44, 0.10, 1.36))
        ak.solve_arm_ik(arm, "R", (-0.28, 0.26 * u, 1.04), (-0.42, 0.28, 1.20))
    elif t < 0.72:
        u = (t - 0.35) / 0.37
        # Sweeping athletic arch & hang pose: chest open, arms high overhead, shins swept BACK!
        ak.set_torso_chain(arm, (0.0, 0.0, 0.96), hips_pitch=-0.12, spine_pitch=0.22, head_pitch=-0.16)
        ak.solve_leg_ik(arm, "L", (0.12, 0.36, 0.26 + 0.12 * math.sin(u * math.pi)), (0.12, -0.32, 0.56), (0, -1, 0))
        ak.solve_leg_ik(arm, "R", (-0.12, 0.46, 0.28 + 0.12 * math.sin(u * math.pi)), (-0.12, -0.26, 0.56), (0, -1, 0))
        ak.solve_arm_ik(arm, "L", (0.28, 0.04, 1.80), (0.50, 0.18, 1.54))
        ak.solve_arm_ik(arm, "R", (-0.28, 0.04, 1.80), (-0.50, 0.18, 1.54))
    else:
        u = (t - 0.72) / 0.28
        ak.set_torso_chain(arm, (0.0, 0.0, 0.84), hips_pitch=0.22 * u, spine_pitch=-0.34 * u, head_pitch=0.14 * u)
        ak.solve_leg_ik(arm, "L", (0.12, -0.54, 0.34 + 0.24 * u), (0.12, -0.48, 0.72), (0, -1, 0))
        ak.solve_leg_ik(arm, "R", (-0.12, -0.54, 0.34 + 0.24 * u), (-0.12, -0.48, 0.72), (0, -1, 0))
        ak.solve_arm_ik(arm, "L", (0.26, -0.50, 1.00), (0.44, -0.10, 1.18))
        ak.solve_arm_ik(arm, "R", (-0.26, -0.50, 1.00), (-0.44, -0.10, 1.18))
    curl_fingers(arm, "L", 0.15)
    curl_fingers(arm, "R", 0.15)


def p_tennis_ready(arm, t):
    bob = math.sin(t * math.tau) * 0.020
    ak.set_torso_chain(arm, (0.0, 0.0, 0.79 + bob), hips_pitch=0.14, spine_pitch=-0.16, head_pitch=0.06)
    ak.solve_leg_ik(arm, "L", (0.24, -0.05, 0.112), (0.26, -0.45, 0.44), (0.10, -1.0, 0.0))
    ak.solve_leg_ik(arm, "R", (-0.24, 0.02, 0.112), (-0.26, -0.45, 0.44), (-0.10, -1.0, 0.0))
    ak.solve_arm_ik(arm, "R", (-0.24, -0.34, 1.00), (-0.46, 0.08, 1.02))
    ak.solve_arm_ik(arm, "L", (0.10, -0.32, 1.04), (0.38, 0.08, 1.02))
    curl_fingers(arm, "R", 1.0)
    curl_fingers(arm, "L", 0.45)


def p_tennis_forehand(arm, t):
    # WIDE athletic unit turn (0..0.35) -> Outstretched contact (0.35..0.60) -> High shoulder wrap (0.60..1.0)
    twist = -0.62 + t * 1.32
    ak.set_torso_chain(
        arm,
        (0.0, 0.0, 0.81 + 0.035 * math.sin(t * math.pi)),
        hips_yaw=twist * 0.35,
        hips_pitch=0.10,
        spine_pitch=-0.14,
        spine_yaw=twist * 0.65,
        head_yaw=-twist * 0.72,
    )
    ak.solve_leg_ik(arm, "L", (0.25, -0.18, 0.112), (0.27, -0.50, 0.44), (0.15, -1, 0))
    ak.solve_leg_ik(arm, "R", (-0.22, 0.14, 0.112), (-0.24, -0.42, 0.44), (-0.15, -1, 0))

    if t < 0.55:
        u = t / 0.55
        rx = -0.60 + u * 0.22
        ry = 0.22 - u * 0.66
        rz = 0.90 + u * 0.16
    else:
        u = (t - 0.55) / 0.45
        rx = -0.38 + u * 0.64
        ry = -0.44 + u * 0.18
        rz = 1.06 + u * 0.38
    ak.solve_arm_ik(arm, "R", (rx, ry, rz), (-0.54, 0.18 - t * 0.32, 1.08))
    ak.solve_arm_ik(arm, "L", (0.38, -0.28 + t * 0.38, 1.12), (0.56, 0.16, 1.10))
    curl_fingers(arm, "R", 1.0)
    curl_fingers(arm, "L", 0.25)


def p_tennis_backhand(arm, t):
    twist = 0.62 - t * 1.32
    ak.set_torso_chain(
        arm,
        (0.0, 0.0, 0.80 + 0.03 * math.sin(t * math.pi)),
        hips_yaw=twist * 0.35,
        hips_pitch=0.10,
        spine_pitch=-0.14,
        spine_yaw=twist * 0.65,
        head_yaw=-twist * 0.72,
    )
    ak.solve_leg_ik(arm, "L", (0.22, 0.10, 0.112), (0.24, -0.42, 0.44), (0.15, -1, 0))
    ak.solve_leg_ik(arm, "R", (-0.25, -0.20, 0.112), (-0.27, -0.50, 0.44), (-0.15, -1, 0))

    rx = 0.44 - t * 0.94
    ry = -0.18 - math.sin(t * math.pi) * 0.28
    rz = 0.94 + t * 0.42
    ak.solve_arm_ik(arm, "R", (rx, ry, rz), (0.08 - t * 0.50, -0.16, 1.06))
    ak.solve_arm_ik(arm, "L", (rx + 0.12, ry + 0.06, rz + 0.04), (0.48, 0.12, 1.06))
    curl_fingers(arm, "R", 1.0)
    curl_fingers(arm, "L", 0.95)


def p_tennis_smash(arm, t):
    leap = math.sin(t * math.pi) * 0.24
    ak.set_torso_chain(
        arm,
        (0.0, 0.0, 0.88 + leap),
        hips_pitch=-0.10 + t * 0.30,
        spine_pitch=0.22 - t * 0.48,
        spine_yaw=-0.30 + t * 0.78,
        head_pitch=-0.16 + t * 0.22,
    )
    ak.solve_leg_ik(arm, "L", (0.18, -0.10, 0.16 + leap * 0.4), (0.22, -0.48, 0.46 + leap * 0.3), (0, -1, 0))
    ak.solve_leg_ik(arm, "R", (-0.18, 0.22, 0.18 + leap * 0.6), (-0.22, -0.28, 0.50 + leap * 0.4), (0, -1, 0))

    if t < 0.48:
        u = t / 0.48
        # Full overhead skyward reach!
        ak.solve_arm_ik(arm, "R", (-0.24, 0.08 - u * 0.26, 1.72 + u * 0.30), (-0.50, 0.10, 1.62))
        ak.solve_arm_ik(arm, "L", (0.26, -0.24, 1.66 - u * 0.20), (0.48, 0.08, 1.42))
    else:
        u = (t - 0.48) / 0.52
        ak.solve_arm_ik(arm, "R", (-0.24 + u * 0.48, -0.18 - u * 0.32, 2.00 - u * 1.02), (-0.36 + u * 0.22, -0.12, 1.38))
        ak.solve_arm_ik(arm, "L", (0.34, 0.16 * u, 1.18 - u * 0.18), (0.52, 0.20, 1.08))
    curl_fingers(arm, "R", 1.0)
    curl_fingers(arm, "L", 0.25)


def p_tennis_drop(arm, t):
    ak.set_torso_chain(arm, (0.0, 0.0, 0.76), hips_pitch=0.18, spine_pitch=-0.22, spine_yaw=-0.15 + t * 0.32, head_pitch=0.14)
    ak.solve_leg_ik(arm, "L", (0.22, -0.20, 0.112), (0.22, -0.52, 0.44), (0, -1, 0))
    ak.solve_leg_ik(arm, "R", (-0.20, 0.12, 0.112), (-0.20, -0.42, 0.44), (0, -1, 0))
    ak.solve_arm_ik(arm, "R", (-0.26 + t * 0.14, -0.32 - t * 0.22, 0.88 + math.sin(t * math.pi) * 0.12), (-0.46, 0.02, 0.98))
    ak.solve_arm_ik(arm, "L", (0.28, -0.12, 1.02), (0.46, 0.15, 1.06))
    curl_fingers(arm, "R", 1.0)
    curl_fingers(arm, "L", 0.2)


def p_celebrate(arm, t):
    hop = abs(math.sin(t * math.tau)) * 0.10
    ak.set_torso_chain(arm, (0.0, 0.0, 0.875 + hop), hips_pitch=-0.06, spine_pitch=0.12, spine_yaw=math.sin(t * math.tau) * 0.16, head_pitch=-0.10)
    ak.solve_leg_ik(arm, "L", (0.14, 0, 0.112 + hop * 0.5), (0.16, -0.42, 0.46), (0, -1, 0))
    ak.solve_leg_ik(arm, "R", (-0.14, 0, 0.112 + hop * 0.5), (-0.16, -0.42, 0.46), (0, -1, 0))
    ak.solve_arm_ik(arm, "R", (-0.28, -0.10, 1.78 + hop), (-0.48, 0.10, 1.48))
    ak.solve_arm_ik(arm, "L", (0.28, -0.10, 1.78 + hop), (0.48, 0.10, 1.48))
    curl_fingers(arm, "R", 1.0)
    curl_fingers(arm, "L", 1.0)


def run():
    bpy.ops.wm.open_mainfile(filepath=TEMPLATE_BLEND)

    # Remove cricket-only gear & preview planes -> keep pure sculpted athlete!
    for o in list(bpy.data.objects):
        if o.name not in HERO_KEEP:
            bpy.data.objects.remove(o, do_unlink=True)
    for act in list(bpy.data.actions):
        bpy.data.actions.remove(act)

    arm = bpy.data.objects["Player_Rig"]
    if arm.animation_data:
        arm.animation_data_clear()

    bone_count = ensure_sport_sockets(arm)
    fix_hair_fit()
    attach_jersey_normal_map()

    # Reset to clean A-pose/T-pose and export Mixamo-uploadable FBX first!
    ak.reset_pose(arm)
    bpy.ops.object.select_all(action="DESELECT")
    export_objs = []
    for nm in HERO_KEEP:
        o = bpy.data.objects.get(nm)
        if o:
            o.hide_viewport = False
            o.hide_render = False
            o.hide_set(False)
            o.select_set(True)
            export_objs.append(o)
    bpy.context.view_layer.objects.active = arm
    with bpy.context.temp_override(**_context_override(arm, export_objs)):
        bpy.ops.export_scene.fbx(
            filepath=OUT_TPose_FBX,
            use_selection=True,
            add_leaf_bones=False,
            bake_anim=False,
        )

    # Bake 11 athletic IK clips onto all 65 bones!
    clips = [
        ("Idle", 25, p_idle),
        ("Sprint", 25, p_sprint),
        ("Hurdle_Jump", 21, p_hurdle_jump),
        ("Swim_Freestyle", 29, p_swim_freestyle),
        ("LJ_Hang", 25, p_lj_hang),
        ("Tennis_Ready", 25, p_tennis_ready),
        ("Tennis_Forehand", 19, p_tennis_forehand),
        ("Tennis_Backhand", 19, p_tennis_backhand),
        ("Tennis_Smash", 21, p_tennis_smash),
        ("Tennis_Drop", 17, p_tennis_drop),
        ("Celebrate", 25, p_celebrate),
    ]
    for name, frames, fn in clips:
        bake_ik_action(arm, name, frames, fn)

    # Save independent master blend file
    os.makedirs(os.path.dirname(OUT_BLEND), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)

    # Export athlete_hero.glb with ALL NLA tracks & skinning
    arm.animation_data.action = None
    for tr in arm.animation_data.nla_tracks:
        tr.mute = False
    bpy.ops.object.select_all(action="DESELECT")
    for o in export_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = arm
    with bpy.context.temp_override(**_context_override(arm, export_objs)):
        bpy.ops.export_scene.gltf(
            filepath=OUT_GLB,
            export_format="GLB",
            use_selection=True,
            export_yup=True,
            export_skins=True,
            export_animations=True,
            export_animation_mode="NLA_TRACKS",
            export_nla_strips=True,
            export_optimize_animation_size=True,
            export_materials="EXPORT",
        )

    return {
        "bones": bone_count,
        "fbx_bytes": os.path.getsize(OUT_TPose_FBX),
        "glb_bytes": os.path.getsize(OUT_GLB),
        "clips": [c[0] for c in clips],
    }


if __name__ == "__main__":
    print(run())
