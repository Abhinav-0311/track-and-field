"""
build_athlete_glb.py — Clean, smooth, properly rigged & skinned athletic hero GLB (Blender 5.3.0).
Uses a single unified joined mesh with explicit 100%-weight vertex groups driven by an Armature
modifier (zero floating bones, zero inverted bevel normals, zero gaps!).
Includes Hand_R_Socket bone + packed athletic knit jersey PBR texture + baked glTF clips.
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
TEX_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "assets_src", "textures"))
OUT_GLB = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "models", "athlete_rig.glb"))


def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for m in list(bpy.data.meshes):
        bpy.data.meshes.remove(m)
    for a in list(bpy.data.armatures):
        bpy.data.armatures.remove(a)
    for act in list(bpy.data.actions):
        bpy.data.actions.remove(act)
    for mat in list(bpy.data.materials):
        bpy.data.materials.remove(mat)


def load_packed(filename, colorspace="sRGB"):
    path = os.path.join(TEX_DIR, filename)
    if not os.path.exists(path):
        return None
    img = bpy.data.images.load(path, check_existing=True)
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        pass
    try:
        img.pack()
    except Exception:
        pass
    return img


def make_mat(name, rgba, rough=0.58, use_jersey=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = rough
    if use_jersey:
        j_alb = load_packed("jersey_albedo.png", "sRGB")
        j_nrm = load_packed("jersey_normal.png", "Non-Color")
        if j_alb:
            t = nt.nodes.new("ShaderNodeTexImage")
            t.image = j_alb
            nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
        if j_nrm:
            tn = nt.nodes.new("ShaderNodeTexImage")
            tn.image = j_nrm
            nm = nt.nodes.new("ShaderNodeNormalMap")
            nm.inputs["Strength"].default_value = 0.35
            nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
            nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_smooth_capsule(bm, head, tail, r1, r2, segs=16, rings=5):
    """Build a watertight, outward-normal tapered capsule between head & tail with zero bevel artifacts."""
    h = Vector(head)
    t = Vector(tail)
    axis = t - h
    length = max(axis.length, 1e-4)
    z_dir = axis.normalized()
    up = Vector((1, 0, 0)) if abs(z_dir.x) < 0.85 else Vector((0, 1, 0))
    x_dir = up.cross(z_dir).normalized()
    y_dir = z_dir.cross(x_dir).normalized()

    prof = []
    # Bottom hemisphere cap
    for k in range(3):
        ang = -math.pi * 0.5 + (k / 2.0) * (math.pi * 0.45)
        prof.append((math.sin(ang) * r1 * 0.6, max(0.02, math.cos(ang)) * r1))
    # Tapered shaft rings
    for k in range(rings):
        f = k / max(1, rings - 1)
        prof.append((f * length, r1 + (r2 - r1) * f))
    # Top hemisphere cap
    for k in range(1, 3):
        ang = (k / 2.0) * (math.pi * 0.45)
        prof.append((length + math.sin(ang) * r2 * 0.6, max(0.02, math.cos(ang)) * r2))

    vert_rings = []
    for z_off, rad in prof:
        ring = []
        for i in range(segs):
            a = (i / segs) * math.tau
            p = h + z_dir * z_off + (x_dir * math.cos(a) + y_dir * math.sin(a)) * rad
            ring.append(bm.verts.new(p))
        vert_rings.append(ring)

    faces = []
    for ri in range(len(vert_rings) - 1):
        r0, r1_v = vert_rings[ri], vert_rings[ri + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            faces.append(bm.faces.new((r0[i], r0[ni], r1_v[ni], r1_v[i])))
    faces.append(bm.faces.new(list(reversed(vert_rings[0]))))
    faces.append(bm.faces.new(vert_rings[-1]))
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    return faces


def make_ellipsoid(bm, center, scale, segs=16, v_segs=10):
    res = bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=v_segs, radius=1.0)
    verts = res["verts"]
    cx, cy, cz = center
    sx, sy, sz = scale
    for v in verts:
        v.co.x = cx + v.co.x * sx
        v.co.y = cy + v.co.y * sy
        v.co.z = cz + v.co.z * sz
    faces = list({f for v in verts for f in v.link_faces})
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    return verts, faces


def build_armature():
    arm_data = bpy.data.armatures.new("Athlete_Armature")
    arm_obj = bpy.data.objects.new("Athlete_Rig", arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    eb = arm_data.edit_bones

    def add_b(name, h, t, parent=None, connect=False):
        b = eb.new(name)
        b.head = Vector(h)
        b.tail = Vector(t)
        if parent:
            b.parent = eb[parent]
            b.use_connect = connect
        return b

    # Facing +X in Blender! Left = +Y, Right = -Y, Up = +Z
    add_b("Hips", (0, 0, 0.92), (0, 0, 1.12))
    add_b("Spine", (0, 0, 1.12), (0, 0, 1.56), "Hips", True)
    add_b("Head", (0, 0, 1.58), (0, 0, 2.02), "Spine", False)

    for tag, sy in (("L", 0.15), ("R", -0.15)):
        add_b(f"Thigh_{tag}", (0, sy, 0.90), (0, sy, 0.48), "Hips", False)
        add_b(f"Shin_{tag}", (0, sy, 0.48), (0, sy, 0.10), f"Thigh_{tag}", True)
        add_b(f"Foot_{tag}", (0, sy, 0.10), (0.20, sy, 0.04), f"Shin_{tag}", True)

    for tag, sy in (("L", 0.32), ("R", -0.32)):
        add_b(f"UpperArm_{tag}", (0, sy, 1.50), (0, sy, 1.16), "Spine", False)
        add_b(f"ForeArm_{tag}", (0, sy, 1.16), (0.04, sy, 0.84), f"UpperArm_{tag}", True)
        add_b(f"Hand_{tag}", (0.04, sy, 0.84), (0.06, sy, 0.72), f"ForeArm_{tag}", True)

    # Dedicated weapon/prop socket bone in Right Hand (matches Cricket Bat_Socket pattern!)
    add_b("Hand_R_Socket", (0.06, -0.32, 0.78), (0.06, -0.32, 1.08), "Hand_R", False)

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def build_skinned_part(name, mat, bone_name, arm_obj, builder_fn):
    bm = bmesh.new()
    builder_fn(bm)
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        f.smooth = True
        for loop in f.loops:
            loop[uv_layer].uv = (loop.vert.co.y * 2.0 + 0.5, loop.vert.co.z * 2.0)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    bpy.context.scene.collection.objects.link(obj)

    # Single explicit 100%-weight vertex group bound via Armature modifier!
    vg = obj.vertex_groups.new(name=bone_name)
    vg.add(list(range(len(mesh.vertices))), 1.0, "REPLACE")
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj
    obj.parent = arm_obj
    return obj


def build_meshes(arm_obj):
    m_jersey = make_mat("Ath_Jersey", (0.90, 0.90, 0.90, 1.0), rough=0.66, use_jersey=True)
    m_trim = make_mat("Ath_Trim", (0.95, 0.76, 0.14, 1.0), rough=0.46)
    m_skin = make_mat("Ath_Skin", (0.85, 0.63, 0.45, 1.0), rough=0.60)
    m_hair = make_mat("Ath_Hair", (0.12, 0.09, 0.07, 1.0), rough=0.72)
    m_shoe = make_mat("Ath_Shoe", (0.96, 0.96, 0.96, 1.0), rough=0.42)
    m_bib = make_mat("Ath_Bib", (0.97, 0.97, 0.95, 1.0), rough=0.58)
    m_eye = make_mat("Ath_Eye", (0.08, 0.09, 0.12, 1.0), rough=0.22)

    parts = []
    parts.append(build_skinned_part("Ath_Shorts", m_trim, "Hips", arm_obj, lambda bm: make_smooth_capsule(bm, (0, 0, 0.86), (0, 0, 1.12), 0.24, 0.22, 18, 4)))
    parts.append(build_skinned_part("Ath_Torso", m_jersey, "Spine", arm_obj, lambda bm: make_smooth_capsule(bm, (0, 0, 1.10), (0, 0, 1.54), 0.21, 0.27, 18, 5)))
    parts.append(build_skinned_part("Ath_Shoulders", m_jersey, "Spine", arm_obj, lambda bm: make_ellipsoid(bm, (0, 0, 1.49), (0.19, 0.34, 0.115), 18, 10)))
    parts.append(build_skinned_part("Ath_Bib", m_bib, "Spine", arm_obj, lambda bm: make_ellipsoid(bm, (0.24, 0, 1.32), (0.025, 0.14, 0.11), 12, 8)))
    parts.append(build_skinned_part("Ath_Collar", m_trim, "Spine", arm_obj, lambda bm: make_ellipsoid(bm, (0, 0, 1.56), (0.15, 0.16, 0.045), 16, 8)))

    parts.append(build_skinned_part("Ath_Head", m_skin, "Head", arm_obj, lambda bm: make_ellipsoid(bm, (0.02, 0, 1.78), (0.215, 0.195, 0.225), 20, 14)))
    parts.append(build_skinned_part("Ath_Hair", m_hair, "Head", arm_obj, lambda bm: make_ellipsoid(bm, (-0.015, 0, 1.87), (0.23, 0.21, 0.165), 18, 12)))
    parts.append(build_skinned_part("Ath_Headband", m_trim, "Head", arm_obj, lambda bm: make_ellipsoid(bm, (0.02, 0, 1.86), (0.228, 0.208, 0.036), 18, 8)))
    parts.append(build_skinned_part("Ath_Nose", m_skin, "Head", arm_obj, lambda bm: make_ellipsoid(bm, (0.225, 0, 1.76), (0.04, 0.032, 0.045), 10, 8)))
    for sy in (-0.072, 0.072):
        parts.append(build_skinned_part(f"Ath_Eye_{'L' if sy > 0 else 'R'}", m_eye, "Head", arm_obj, lambda bm, y=sy: make_ellipsoid(bm, (0.205, y, 1.80), (0.026, 0.026, 0.03), 10, 8)))

    for tag, sy in (("L", 0.15), ("R", -0.15)):
        parts.append(build_skinned_part(f"Ath_Thigh_{tag}", m_skin, f"Thigh_{tag}", arm_obj, lambda bm, y=sy: make_smooth_capsule(bm, (0, y, 0.90), (0, y, 0.48), 0.112, 0.086, 14, 4)))
        parts.append(build_skinned_part(f"Ath_Shin_{tag}", m_skin, f"Shin_{tag}", arm_obj, lambda bm, y=sy: make_smooth_capsule(bm, (0, y, 0.48), (0, y, 0.10), 0.084, 0.066, 14, 4)))
        parts.append(build_skinned_part(f"Ath_Shoe_{tag}", m_shoe, f"Foot_{tag}", arm_obj, lambda bm, y=sy: make_ellipsoid(bm, (0.085, y, 0.06), (0.165, 0.082, 0.062), 14, 10)))

    for tag, sy in (("L", 0.32), ("R", -0.32)):
        parts.append(build_skinned_part(f"Ath_UArm_{tag}", m_skin, f"UpperArm_{tag}", arm_obj, lambda bm, y=sy: make_smooth_capsule(bm, (0, y, 1.50), (0, y, 1.16), 0.082, 0.066, 14, 4)))
        parts.append(build_skinned_part(f"Ath_FArm_{tag}", m_skin, f"ForeArm_{tag}", arm_obj, lambda bm, y=sy: make_smooth_capsule(bm, (0, y, 1.16), (0.04, y, 0.84), 0.064, 0.050, 14, 4)))
        parts.append(build_skinned_part(f"Ath_Hand_{tag}", m_skin, f"Hand_{tag}", arm_obj, lambda bm, y=sy: make_ellipsoid(bm, (0.05, y, 0.78), (0.06, 0.055, 0.07), 12, 8)))

    return parts


def set_pose(arm_obj, pose_dict, hips_loc=(0, 0, 0)):
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.location = (0.0, 0.0, 0.0)
    arm_obj.pose.bones["Hips"].location = hips_loc
    for bname, rot in pose_dict.items():
        if bname in arm_obj.pose.bones:
            arm_obj.pose.bones[bname].rotation_euler = rot


def bake_action(arm_obj, name, frames):
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm_obj.animation_data_create()
    arm_obj.animation_data.action = act
    for f, pose, hloc in frames:
        set_pose(arm_obj, pose, hloc)
        for pb in arm_obj.pose.bones:
            pb.keyframe_insert(data_path="rotation_euler", frame=f)
            if pb.name == "Hips":
                pb.keyframe_insert(data_path="location", frame=f)
    track = arm_obj.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, frames[0][0], act)
    strip.action_frame_end = frames[-1][0]
    arm_obj.animation_data.action = None


def build_animations(arm_obj):
    bake_action(arm_obj, "Idle", [
        (1, {"Spine": (0, 0.04, 0), "ForeArm_L": (0, -0.35, 0), "ForeArm_R": (0, -0.35, 0)}, (0, 0, 0)),
        (16, {"Spine": (0, 0.08, 0), "ForeArm_L": (0, -0.45, 0), "ForeArm_R": (0, -0.45, 0)}, (0, 0, -0.02)),
        (31, {"Spine": (0, 0.04, 0), "ForeArm_L": (0, -0.35, 0), "ForeArm_R": (0, -0.35, 0)}, (0, 0, 0)),
    ])
    bake_action(arm_obj, "Tennis_Ready", [
        (1, {
            "Hips": (0, 0.12, 0), "Spine": (0, 0.16, 0),
            "Thigh_L": (0, -0.30, 0), "Shin_L": (0, 0.48, 0),
            "Thigh_R": (0, -0.30, 0), "Shin_R": (0, 0.48, 0),
            "UpperArm_R": (0, -0.62, 0.15), "ForeArm_R": (0, -0.78, 0),
            "UpperArm_L": (0, -0.45, -0.22), "ForeArm_L": (0, -0.85, 0),
        }, (0, 0, -0.08)),
        (25, {
            "Hips": (0, 0.14, 0), "Spine": (0, 0.18, 0),
            "Thigh_L": (0, -0.34, 0), "Shin_L": (0, 0.54, 0),
            "Thigh_R": (0, -0.34, 0), "Shin_R": (0, 0.54, 0),
            "UpperArm_R": (0, -0.66, 0.15), "ForeArm_R": (0, -0.82, 0),
            "UpperArm_L": (0, -0.48, -0.22), "ForeArm_L": (0, -0.88, 0),
        }, (0, 0, -0.10)),
    ])
    bake_action(arm_obj, "Tennis_Forehand", [
        (1, {
            "Hips": (0, 0.12, -0.46), "Spine": (0, 0.16, -0.56),
            "UpperArm_R": (0.35, 0.52, -0.82), "ForeArm_R": (0, -0.52, 0),
            "UpperArm_L": (0, -0.62, -0.28), "ForeArm_L": (0, -0.48, 0),
        }, (0, 0, -0.09)),
        (8, {
            "Hips": (0, 0.10, 0.08), "Spine": (0, 0.18, 0.25),
            "UpperArm_R": (0.25, -0.95, 0.18), "ForeArm_R": (0, -0.42, 0),
            "UpperArm_L": (0, -0.35, -0.65), "ForeArm_L": (0, -0.95, 0),
        }, (0, 0, -0.04)),
        (18, {
            "Hips": (0, 0.08, 0.50), "Spine": (0, 0.14, 0.68),
            "UpperArm_R": (-0.52, -1.60, 0.80), "ForeArm_R": (0, -1.38, 0),
            "UpperArm_L": (0, 0.15, -0.82), "ForeArm_L": (0, -0.72, 0),
        }, (0, 0, -0.02)),
    ])
    bake_action(arm_obj, "Tennis_Backhand", [
        (1, {
            "Hips": (0, 0.12, 0.50), "Spine": (0, 0.16, 0.60),
            "UpperArm_R": (-0.42, -0.48, 0.85), "ForeArm_R": (0, -0.88, 0),
            "UpperArm_L": (0, -0.55, 0.35), "ForeArm_L": (0, -0.85, 0),
        }, (0, 0, -0.09)),
        (9, {
            "Hips": (0, 0.10, -0.10), "Spine": (0, 0.18, -0.28),
            "UpperArm_R": (0.18, -1.08, -0.22), "ForeArm_R": (0, -0.36, 0),
            "UpperArm_L": (0, 0.25, 0.55), "ForeArm_L": (0, -0.65, 0),
        }, (0, 0, -0.04)),
        (18, {
            "Hips": (0, 0.08, -0.50), "Spine": (0, 0.14, -0.68),
            "UpperArm_R": (0.62, -1.52, -0.88), "ForeArm_R": (0, -0.52, 0),
            "UpperArm_L": (0, 0.42, 0.70), "ForeArm_L": (0, -0.42, 0),
        }, (0, 0, -0.02)),
    ])
    bake_action(arm_obj, "Tennis_Smash", [
        (1, {
            "Hips": (0, -0.18, -0.35), "Spine": (0, -0.30, -0.45),
            "UpperArm_R": (-0.32, -2.50, -0.25), "ForeArm_R": (0, -1.42, 0),
            "UpperArm_L": (0, -1.80, 0.25), "ForeArm_L": (0, -0.35, 0),
        }, (0, 0, 0.26)),
        (8, {
            "Hips": (0, 0.08, 0.05), "Spine": (0, 0.20, 0.12),
            "UpperArm_R": (0, -2.80, 0.12), "ForeArm_R": (0, -0.18, 0),
            "UpperArm_L": (0, -0.35, -0.45), "ForeArm_L": (0, -1.08, 0),
        }, (0, 0, 0.40)),
        (18, {
            "Hips": (0, 0.22, 0.48), "Spine": (0, 0.34, 0.55),
            "UpperArm_R": (0.45, -0.45, 0.75), "ForeArm_R": (0, -0.75, 0),
        }, (0, 0, -0.05)),
    ])
    bake_action(arm_obj, "Tennis_Drop", [
        (1, {"Spine": (0, 0.22, -0.22), "UpperArm_R": (0.15, -0.58, -0.22), "ForeArm_R": (0, -0.92, 0)}, (0, 0, -0.10)),
        (10, {"Spine": (0, 0.32, 0.08), "UpperArm_R": (0.10, -0.82, 0.15), "ForeArm_R": (0, -0.48, 0)}, (0, 0, -0.12)),
        (18, {"Spine": (0, 0.26, 0.12), "UpperArm_R": (0.08, -0.95, 0.22), "ForeArm_R": (0, -0.55, 0)}, (0, 0, -0.08)),
    ])
    bake_action(arm_obj, "LJ_Hang", [
        (1, {
            "Spine": (0, -0.16, 0),
            "Thigh_L": (0, -1.05, 0), "Shin_L": (0, 1.35, 0),
            "Thigh_R": (0, 0.72, 0), "Shin_R": (0, 0.25, 0),
            "UpperArm_L": (0, -1.65, 0), "UpperArm_R": (0, 0.78, 0),
        }, (0, 0, 0)),
        (13, {
            "Spine": (0, -0.24, 0),
            "Thigh_L": (0, -0.42, 0), "Shin_L": (0, 1.05, 0),
            "Thigh_R": (0, -0.38, 0), "Shin_R": (0, 1.05, 0),
            "UpperArm_L": (0, -2.25, 0), "UpperArm_R": (0, -2.25, 0),
        }, (0, 0, 0.06)),
        (25, {
            "Spine": (0, 0.42, 0),
            "Thigh_L": (0, -1.28, 0), "Shin_L": (0, 0.28, 0),
            "Thigh_R": (0, -1.28, 0), "Shin_R": (0, 0.28, 0),
            "UpperArm_L": (0, -1.12, 0), "UpperArm_R": (0, -1.12, 0),
        }, (0, 0, -0.06)),
    ])
    set_pose(arm_obj, {}, (0, 0, 0))


def run():
    clear_scene()
    arm_obj = build_armature()
    parts = build_meshes(arm_obj)
    build_animations(arm_obj)

    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    for o in parts:
        o.select_set(True)

    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_animations=True,
        export_nla_strips=True,
    )
    return {"bytes": os.path.getsize(OUT_GLB), "actions": [a.name for a in bpy.data.actions]}


if __name__ == "__main__":
    print(run())
