"""
retarget_mixamo.py — Retarget any Mixamo (.fbx), GLB, or BVH animation onto Grand Arena 3D's
65-bone sculpted hero athlete (athlete_hero.blend), locking articulated 5-finger grips,
preserving grounded feet, pushing to NLA, and exporting athlete_hero.glb.

Usage:
  blender --background "Track and Field/assets_src/athlete_hero.blend" \
    --python "Track and Field/scripts/retarget_mixamo.py" -- \
    --input "Track and Field/assets_src/mixamo/Sprinting.fbx" \
    --action Sprint \
    --fingers open \
    --export
"""
import argparse
import os
import sys
import bpy
from mathutils import Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
CRICKET_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "..", "Cricket", "assets_src"))
if CRICKET_DIR not in sys.path:
    sys.path.insert(0, CRICKET_DIR)
import anim_kit as ak

BONE_MAP = {
    "Hips": ["mixamorig:Hips", "Hips", "pelvis", "hip"],
    "Spine": ["mixamorig:Spine", "Spine", "spine_01"],
    "Spine1": ["mixamorig:Spine1", "Spine1", "spine_02"],
    "Chest": ["mixamorig:Spine2", "Chest", "Spine2", "spine_03"],
    "Neck": ["mixamorig:Neck", "Neck", "neck"],
    "Head": ["mixamorig:Head", "Head", "head"],
    "Shoulder_L": ["mixamorig:LeftShoulder", "LeftShoulder", "clavicle_l"],
    "UpperArm_L": ["mixamorig:LeftArm", "LeftArm", "upperarm_l"],
    "ForeArm_L": ["mixamorig:LeftForeArm", "LeftForeArm", "lowerarm_l"],
    "Hand_L": ["mixamorig:LeftHand", "LeftHand", "hand_l"],
    "Shoulder_R": ["mixamorig:RightShoulder", "RightShoulder", "clavicle_r"],
    "UpperArm_R": ["mixamorig:RightArm", "RightArm", "upperarm_r"],
    "ForeArm_R": ["mixamorig:RightForeArm", "RightForeArm", "lowerarm_r"],
    "Hand_R": ["mixamorig:RightHand", "RightHand", "hand_r"],
    "Thigh_L": ["mixamorig:LeftUpLeg", "LeftUpLeg", "thigh_l"],
    "Shin_L": ["mixamorig:LeftLeg", "LeftLeg", "calf_l"],
    "Foot_L": ["mixamorig:LeftFoot", "LeftFoot", "foot_l"],
    "Toe_L": ["mixamorig:LeftToeBase", "LeftToeBase", "ball_l"],
    "Thigh_R": ["mixamorig:RightUpLeg", "RightUpLeg", "thigh_r"],
    "Shin_R": ["mixamorig:RightLeg", "RightLeg", "calf_r"],
    "Foot_R": ["mixamorig:RightFoot", "RightFoot", "foot_r"],
    "Toe_R": ["mixamorig:RightToeBase", "RightToeBase", "ball_r"],
}

HERO_OBJECTS = [
    "Player_Rig",
    "Hero_Hair",
    "Hero_Head",
    "Hero_Jersey",
    "Hero_Limbs",
    "Hero_Shoes",
    "Hero_Trousers",
]


def find_src_bone(src_arm, target_name):
    for cand in BONE_MAP.get(target_name, []):
        if cand in src_arm.data.bones:
            return cand
        for bn in src_arm.data.bones.keys():
            if bn.lower() == cand.lower():
                return bn
    return None


def import_mocap(path):
    before = set(bpy.data.objects)
    ext = os.path.splitext(path)[1].lower()
    if ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=path)
    elif ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=path)
    elif ext == ".bvh":
        bpy.ops.import_anim.bvh(filepath=path)
    else:
        raise ValueError(f"Unsupported format: {ext}")
    added = [o for o in bpy.data.objects if o not in before]
    arm = next((o for o in added if o.type == "ARMATURE"), None)
    if arm is None:
        raise RuntimeError("No armature found inside imported Mixamo/mocap file.")
    return arm, added


def curl_fingers(arm, side, amount=1.0):
    for finger in ("Index", "Middle", "Ring", "Pinky"):
        for seg, mult in (("01", 0.95), ("02", 1.15), ("03", 0.85)):
            bn = f"{finger}_{seg}_{side}"
            if bn in arm.pose.bones:
                pb = arm.pose.bones[bn]
                pb.rotation_mode = "XYZ"
                pb.rotation_euler = (amount * mult, 0.0, 0.0)
    thumb_01 = arm.pose.bones.get(f"Thumb_01_{side}")
    if thumb_01:
        thumb_01.rotation_mode = "XYZ"
        thumb_01.rotation_euler = (amount * 0.45, 0.0, amount * (0.35 if side == "R" else -0.35))


def retarget_clip(mocap_path, action_name, fingers="open", do_export=False):
    tgt = bpy.data.objects["Player_Rig"]
    src, added = import_mocap(mocap_path)
    scene = bpy.context.scene

    f_start, f_end = int(scene.frame_start), int(scene.frame_end)
    if src.animation_data and src.animation_data.action:
        fr = src.animation_data.action.frame_range
        f_start, f_end = int(fr[0]), int(fr[1])
    length = max(2, f_end - f_start + 1)

    act = bpy.data.actions.get(action_name) or bpy.data.actions.new(action_name)
    act.use_fake_user = True
    tgt.animation_data_create()
    tgt.animation_data.action = act

    mapping = {t: find_src_bone(src, t) for t in BONE_MAP}
    matched = [k for k, v in mapping.items() if v]
    print(f"[retarget_mixamo] Matched {len(matched)}/{len(BONE_MAP)} bones -> {action_name} ({length} frames)")

    for i, s_fr in enumerate(range(f_start, f_end + 1), start=1):
        scene.frame_set(s_fr)
        bpy.context.view_layer.update()
        ak.reset_pose(tgt)
        for t_name, s_name in mapping.items():
            if not s_name:
                continue
            spb = src.pose.bones[s_name]
            m = (src.matrix_world @ spb.matrix).to_3x3()
            ak.set_bone_world_basis(
                tgt,
                t_name,
                m.col[0].normalized(),
                m.col[1].normalized(),
                m.col[2].normalized(),
            )
        if fingers == "racket":
            curl_fingers(tgt, "R", 1.05)
            curl_fingers(tgt, "L", 0.25)
        elif fingers == "javelin":
            curl_fingers(tgt, "R", 0.95)
            curl_fingers(tgt, "L", 0.20)
        else:
            curl_fingers(tgt, "R", 0.16)
            curl_fingers(tgt, "L", 0.16)
        ak.key_all_bones(tgt, i)

    ak.set_smooth_interp(act)
    ak.finalize_action_to_nla(tgt, act, 1, length)

    for o in added:
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.wm.save_mainfile()

    if do_export:
        export_hero_glb(tgt)


def export_hero_glb(arm_obj):
    arm_obj.animation_data.action = None
    for t in arm_obj.animation_data.nla_tracks:
        t.mute = False
    bpy.ops.object.select_all(action="DESELECT")
    for nm in HERO_OBJECTS:
        o = bpy.data.objects.get(nm)
        if o:
            o.hide_viewport = False
            o.hide_render = False
            o.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    out_glb = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "models", "athlete_hero.glb"))
    bpy.ops.export_scene.gltf(
        filepath=out_glb,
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
    print(f"[retarget_mixamo] Exported {out_glb} ({os.path.getsize(out_glb)} bytes)")


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True)
    ap.add_argument("--action", required=True)
    ap.add_argument("--fingers", default="open", choices=["open", "racket", "javelin"])
    ap.add_argument("--export", action="store_true")
    args = ap.parse_args(argv)
    retarget_clip(args.input, args.action, args.fingers, args.export)
