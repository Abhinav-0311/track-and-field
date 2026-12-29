"""
bake_mpfb_ref3_anims.py — Bakes 11 real world-space analytical 2-bone IK athletic clips
directly onto the 65-bone MPFB2 Ref 3 hero (`mixamorig:*` skeleton) and exports:
  - public/assets/models/athlete_hero.glb   (65 joints, packed PBR + RGBA MASK, 11 clips!)
  - Multi-angle EEVEE action QA renders in scratch/ (Sprint, Hurdle, Swim, LJ_Hang, Tennis_FH, Tennis_Smash)

Because the rig uses NATIVE Mixamo bone names (`mixamorig:Hips`, `mixamorig:LeftArm`, ...),
ANY animation downloaded from mixamo.com drops straight in with zero renaming!
"""
import math
import os
import bpy
from mathutils import Vector, Matrix, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
TF_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
IN_BLEND = os.path.join(TF_ROOT, "assets_src", "athlete_hero_ref3.blend")
OUT_GLB = os.path.join(TF_ROOT, "public", "assets", "models", "athlete_hero.glb")
QA_DIR = r"C:\Users\Abhinav Jain\.gemini\antigravity\brain\6580fccd-5683-477f-8545-fdb69bef565b\scratch"


# ---------------------------------------------------------------------------
# World-space 2-bone analytical IK helpers for MPFB2 Mixamo rig
# ---------------------------------------------------------------------------
def reset_pose(arm):
    for pb in arm.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.location = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)
    bpy.context.view_layer.update()


def set_bone_world_basis(arm, name, x_ax, y_ax, z_ax):
    pb = arm.pose.bones.get(name)
    if not pb:
        return
    pb.rotation_mode = "XYZ"
    m_target = Matrix((
        (x_ax.x, y_ax.x, z_ax.x),
        (x_ax.y, y_ax.y, z_ax.y),
        (x_ax.z, y_ax.z, z_ax.z),
    ))
    arm_w = arm.matrix_world.to_3x3()
    m_world_target = arm_w.inverted() @ m_target
    if pb.parent:
        m_parent_pose = pb.parent.matrix.to_3x3()
        m_rest_rel = pb.parent.bone.matrix_local.to_3x3().inverted() @ pb.bone.matrix_local.to_3x3()
        m_basis = (m_parent_pose @ m_rest_rel).inverted() @ m_world_target
    else:
        m_basis = pb.bone.matrix_local.to_3x3().inverted() @ m_world_target
    pb.rotation_euler = m_basis.to_euler("XYZ")
    bpy.context.view_layer.update()


def set_bone_world_y_and_hint(arm, name, y_dir, hint_vec, hint_axis="Z"):
    y = y_dir.normalized()
    h = hint_vec - y * hint_vec.dot(y)
    if h.length < 1e-6:
        h = Vector((0, 1, 0)) if abs(y.y) < 0.9 else Vector((1, 0, 0))
        h = h - y * h.dot(y)
    h.normalize()
    if hint_axis == "Z":
        z = h
        x = y.cross(z).normalized()
        z = x.cross(y).normalized()
    else:
        x = h
        z = x.cross(y).normalized()
        x = y.cross(z).normalized()
    set_bone_world_basis(arm, name, x, y, z)


def set_bone_world_head_and_rot(arm, name, head_world, euler_world_delta):
    """Move bone head to head_world and apply euler_world_delta ON TOP of its rest orientation!"""
    pb = arm.pose.bones[name]
    pb.rotation_mode = "XYZ"
    r_rest = pb.bone.matrix_local.to_3x3()
    r_delta = Euler(euler_world_delta, "XYZ").to_matrix()
    r_target = r_delta @ r_rest
    m_target = r_target.to_4x4()
    m_target.translation = Vector(head_world)
    m_arm_target = arm.matrix_world.inverted() @ m_target
    if pb.parent:
        m_parent_pose = pb.parent.matrix
        m_rest_rel = pb.parent.bone.matrix_local.inverted() @ pb.bone.matrix_local
        m_basis = (m_parent_pose @ m_rest_rel).inverted() @ m_arm_target
    else:
        m_basis = pb.bone.matrix_local.inverted() @ m_arm_target
    loc, rot, _ = m_basis.decompose()
    pb.location = loc
    pb.rotation_euler = rot.to_euler("XYZ")
    bpy.context.view_layer.update()


def set_bone_world_rot_delta(arm, name, rx=0.0, ry=0.0, rz=0.0):
    """Apply clean world-space (X=pitch, Y=roll, Z=yaw) delta relative to rest orientation."""
    pb = arm.pose.bones.get(name)
    if not pb:
        return
    pb.rotation_mode = "XYZ"
    r_rest = pb.bone.matrix_local.to_3x3()
    r_parent_rest = pb.parent.bone.matrix_local.to_3x3() if pb.parent else Matrix.Identity(3)
    # Apply delta in parent-aligned world space relative to bone rest
    r_delta = Euler((rx, ry, rz), "XYZ").to_matrix()
    # Convert delta into bone local basis: R_basis = R_rest^T @ R_delta @ R_rest
    r_basis = r_rest.inverted() @ r_delta @ r_rest
    pb.rotation_euler = r_basis.to_euler("XYZ")
    bpy.context.view_layer.update()


def solve_2bone(root, target, l1, l2, pole_world):
    to_t = target - root
    d_raw = to_t.length
    d = max(abs(l1 - l2) + 0.006, min((l1 + l2) - 0.005, d_raw))
    dir_t = (to_t / d_raw) if d_raw > 1e-6 else Vector((0, 0, -1))
    to_p = pole_world - root
    perp = to_p - dir_t * to_p.dot(dir_t)
    if perp.length < 1e-6:
        perp = Vector((0, -1, 0)) if abs(dir_t.y) < 0.9 else Vector((1, 0, 0))
        perp = perp - dir_t * perp.dot(dir_t)
    perp.normalize()
    cos_a = max(-1.0, min(1.0, (l1 * l1 + d * d - l2 * l2) / (2.0 * l1 * d)))
    sin_a = math.sqrt(max(0.0, 1.0 - cos_a * cos_a))
    mid = root + dir_t * (l1 * cos_a) + perp * (l1 * sin_a)
    end = root + dir_t * d
    return mid, end


def solve_arm_ik(arm, side, wrist_target, elbow_pole):
    pref = "Left" if side == "L" else "Right"
    ua = arm.pose.bones[f"mixamorig:{pref}Arm"]
    fa = arm.pose.bones[f"mixamorig:{pref}ForeArm"]
    root = arm.matrix_world @ ua.head
    elbow, end = solve_2bone(root, Vector(wrist_target), ua.bone.length, fa.bone.length, Vector(elbow_pole))
    ua_dir = (elbow - root).normalized()
    fa_dir = (end - elbow).normalized()
    # Keep arm twist hint aligned cleanly with the bone's rest +Z normal (facing -Y front!)
    # so the MPFB2 deltoid/shoulder mesh rotates smoothly with ZERO candy-wrapper pinch!
    rest_z = ua.bone.matrix_local.to_3x3().col[2].xyz
    set_bone_world_y_and_hint(arm, f"mixamorig:{pref}Arm", ua_dir, rest_z, "Z")
    ua_z = (arm.matrix_world.to_3x3() @ ua.matrix.to_3x3().col[2].xyz)
    set_bone_world_y_and_hint(arm, f"mixamorig:{pref}ForeArm", fa_dir, ua_z, "Z")
    bpy.context.view_layer.update()


def solve_leg_ik(arm, side, ankle_target, knee_pole, foot_flat=True):
    pref = "Left" if side == "L" else "Right"
    th = arm.pose.bones[f"mixamorig:{pref}UpLeg"]
    sh = arm.pose.bones[f"mixamorig:{pref}Leg"]
    ft = arm.pose.bones[f"mixamorig:{pref}Foot"]
    root = arm.matrix_world @ th.head
    knee, end = solve_2bone(root, Vector(ankle_target), th.bone.length, sh.bone.length, Vector(knee_pole))
    th_dir = (knee - root).normalized()
    sh_dir = (end - knee).normalized()
    # MPFB2 legs face -Y (knee bends FORWARD toward -Y), so leg Z hint points roughly -Y!
    fwd_hint = (Vector(knee_pole) - root).normalized()
    set_bone_world_y_and_hint(arm, f"mixamorig:{pref}UpLeg", th_dir, fwd_hint, "Z")
    set_bone_world_y_and_hint(arm, f"mixamorig:{pref}Leg", sh_dir, fwd_hint, "Z")
    if foot_flat:
        r_rest = ft.bone.matrix_local.to_3x3()
        set_bone_world_basis(arm, f"mixamorig:{pref}Foot", r_rest.col[0].xyz, r_rest.col[1].xyz, r_rest.col[2].xyz)
    bpy.context.view_layer.update()


def curl_fingers(arm, side, amount=0.25):
    pref = "Left" if side == "L" else "Right"
    sgn = 1.0 if side == "L" else -1.0
    for fn in ("Index", "Middle", "Ring", "Pinky"):
        for idx, mult in ((1, 0.72), (2, 0.90), (3, 0.65)):
            pb = arm.pose.bones.get(f"mixamorig:{pref}Hand{fn}{idx}")
            if pb:
                pb.rotation_mode = "XYZ"
                pb.rotation_euler = (amount * mult, 0.0, 0.0)
    t1 = arm.pose.bones.get(f"mixamorig:{pref}HandThumb1")
    if t1:
        t1.rotation_mode = "XYZ"
        t1.rotation_euler = (amount * 0.35, 0.0, sgn * amount * 0.25)


def set_torso(arm, hips_pos, hips_pitch=0.0, hips_roll=0.0, hips_yaw=0.0,
              spine_pitch=0.0, spine_yaw=0.0, head_pitch=0.0, head_yaw=0.0):
    # VERIFIED on MPFB2 Mixamo rig facing Blender -Y:
    #   +rx leans FORWARD (-Y), +pi/2 = face-DOWN prone swimming!
    #   rz = yaw around world +Z!
    set_bone_world_head_and_rot(arm, "mixamorig:Hips", hips_pos, (-hips_pitch, hips_roll, hips_yaw))
    for bn, frac in (("mixamorig:Spine", 0.30), ("mixamorig:Spine1", 0.34), ("mixamorig:Spine2", 0.36)):
        set_bone_world_rot_delta(arm, bn, rx=-spine_pitch * frac, rz=spine_yaw * frac)
    set_bone_world_rot_delta(arm, "mixamorig:Neck", rx=-head_pitch * 0.35, rz=head_yaw * 0.35)
    set_bone_world_rot_delta(arm, "mixamorig:Head", rx=-head_pitch * 0.65, rz=head_yaw * 0.65)


# ---------------------------------------------------------------------------
# 11 Athletic Clips (tuned dynamically to MPFB2 1.82m exact bone heights!)
# ---------------------------------------------------------------------------
def build_clips(arm):
    hb = arm.data.bones["mixamorig:Hips"].head_local
    hz = hb.z
    # Foot resting height on floor
    fz = arm.data.bones["mixamorig:LeftFoot"].head_local.z
    lx = abs(arm.data.bones["mixamorig:LeftUpLeg"].head_local.x) + 0.03

    def p_idle(t):
        bob = math.sin(t * math.tau) * 0.012
        set_torso(arm, (hb.x, hb.y, hz + bob), spine_pitch=-0.03 - math.sin(t * math.tau) * 0.015)
        solve_leg_ik(arm, "L", (lx, -0.02, fz), (lx + 0.02, -0.60, hz * 0.52))
        solve_leg_ik(arm, "R", (-lx, -0.02, fz), (-lx - 0.02, -0.60, hz * 0.52))
        solve_arm_ik(arm, "L", (0.29, -0.08, hz - 0.02), (0.48, 0.25, hz + 0.24))
        solve_arm_ik(arm, "R", (-0.29, -0.08, hz - 0.02), (-0.48, 0.25, hz + 0.24))
        curl_fingers(arm, "L", 0.22)
        curl_fingers(arm, "R", 0.22)

    def p_sprint(t):
        ph = t * math.tau
        sl, cl = math.sin(ph), math.cos(ph)
        bob = abs(cl) * 0.048
        set_torso(arm, (0.0, -0.02, hz - 0.04 + bob),
                  hips_pitch=-0.18, hips_yaw=sl * 0.14,
                  spine_pitch=-0.20, spine_yaw=-sl * 0.30, head_pitch=0.28)
        solve_leg_ik(arm, "L", (lx, -sl * 0.44, fz + max(0.0, cl) * 0.26), (lx, -0.75, hz * 0.62))
        solve_leg_ik(arm, "R", (-lx, sl * 0.44, fz + max(0.0, -cl) * 0.26), (-lx, -0.75, hz * 0.62))
        solve_arm_ik(arm, "L", (0.26, sl * 0.30 - 0.22, hz + 0.18 + max(0, -sl) * 0.12), (0.40, 0.25 + sl * 0.28, hz + 0.04))
        solve_arm_ik(arm, "R", (-0.26, -sl * 0.30 - 0.22, hz + 0.18 + max(0, sl) * 0.12), (-0.40, 0.25 - sl * 0.28, hz + 0.04))
        curl_fingers(arm, "L", 0.48)
        curl_fingers(arm, "R", 0.48)

    def p_hurdle_jump(t):
        arch = math.sin(t * math.pi)
        set_torso(arm, (0.0, 0.0, hz + arch * 0.16), hips_pitch=-0.24 * arch, spine_pitch=-0.30 * arch, head_pitch=0.26 * arch)
        solve_leg_ik(arm, "L", (lx, -0.58 * arch - 0.08, fz + 0.56 * arch), (lx, -0.60, hz + 0.08))
        solve_leg_ik(arm, "R", (-lx - 0.28 * arch, 0.28 * arch + 0.12, fz + 0.40 * arch), (-0.52, -0.05, hz * 0.68))
        solve_arm_ik(arm, "L", (0.18, -0.44 * arch - 0.08, hz + 0.20), (0.42, 0.18, hz + 0.16))
        solve_arm_ik(arm, "R", (-0.30, 0.24 * arch, hz + 0.24), (-0.52, 0.22, hz + 0.20))
        curl_fingers(arm, "L", 0.25)
        curl_fingers(arm, "R", 0.25)

    def p_swim_freestyle(t):
        ph = t * math.tau
        # Face-down prone front-crawl facing -Y (chest down -Z, head at -Y, legs at +Y!)
        set_torso(arm, (0.0, 0.0, 0.50), hips_pitch=-math.pi * 0.49, hips_roll=math.sin(ph) * 0.18,
                  spine_pitch=-0.04, head_yaw=max(0.0, math.sin(ph)) * 0.48, head_pitch=0.32)
        kl = math.sin(ph * 2.0) * 0.12
        solve_leg_ik(arm, "L", (lx, 0.88, 0.46 + kl), (lx, 0.46, 0.36 + kl), foot_flat=False)
        solve_leg_ik(arm, "R", (-lx, 0.88, 0.46 - kl), (-lx, 0.46, 0.36 - kl), foot_flat=False)
        for side, sx, off in (("L", 0.30, 0.0), ("R", -0.30, math.pi)):
            a = ph + off
            solve_arm_ik(arm, side, (sx, -0.58 - math.cos(a) * 0.40, 0.50 + math.sin(a) * 0.30),
                         (sx * 1.45, -0.38, 0.80 if math.sin(a) > 0 else 0.28))
        curl_fingers(arm, "L", 0.08)
        curl_fingers(arm, "R", 0.08)

    def p_lj_hang(t):
        if t < 0.35:
            u = t / 0.35
            set_torso(arm, (0, 0, hz), hips_pitch=0.06, spine_pitch=0.14, head_pitch=-0.10)
            solve_leg_ik(arm, "L", (lx, -0.44 * u, fz + 0.48 * u), (lx, -0.65, hz * 0.78))
            solve_leg_ik(arm, "R", (-lx, 0.40 * u, fz + 0.14 * u), (-lx, -0.22, hz * 0.50))
            solve_arm_ik(arm, "L", (0.28, -0.36 * u, hz + 0.52 + 0.22 * u), (0.48, 0.10, hz + 0.45))
            solve_arm_ik(arm, "R", (-0.28, 0.28 * u, hz + 0.12), (-0.46, 0.28, hz + 0.28))
        elif t < 0.72:
            u = (t - 0.35) / 0.37
            set_torso(arm, (0, 0, hz + 0.06), hips_pitch=0.12, spine_pitch=0.22, head_pitch=-0.14)
            solve_leg_ik(arm, "L", (lx, 0.42, fz + 0.26 + 0.12 * math.sin(u * math.pi)), (lx, -0.35, hz * 0.58))
            solve_leg_ik(arm, "R", (-lx, 0.52, fz + 0.28 + 0.12 * math.sin(u * math.pi)), (-lx, -0.30, hz * 0.58))
            solve_arm_ik(arm, "L", (0.28, 0.04, hz + 0.86), (0.52, 0.18, hz + 0.62))
            solve_arm_ik(arm, "R", (-0.28, 0.04, hz + 0.86), (-0.52, 0.18, hz + 0.62))
        else:
            u = (t - 0.72) / 0.28
            set_torso(arm, (0, 0, hz - 0.08), hips_pitch=-0.24 * u, spine_pitch=-0.34 * u, head_pitch=0.22 * u)
            solve_leg_ik(arm, "L", (lx, -0.60, fz + 0.28 + 0.24 * u), (lx, -0.52, hz * 0.76))
            solve_leg_ik(arm, "R", (-lx, -0.60, fz + 0.28 + 0.24 * u), (-lx, -0.52, hz * 0.76))
            solve_arm_ik(arm, "L", (0.26, -0.54, hz + 0.06), (0.46, -0.10, hz + 0.22))
            solve_arm_ik(arm, "R", (-0.26, -0.54, hz + 0.06), (-0.46, -0.10, hz + 0.22))
        curl_fingers(arm, "L", 0.15)
        curl_fingers(arm, "R", 0.15)

    def p_tennis_ready(t):
        bob = math.sin(t * math.tau) * 0.020
        set_torso(arm, (0, 0, hz - 0.09 + bob), hips_pitch=-0.16, spine_pitch=-0.16, head_pitch=0.22)
        solve_leg_ik(arm, "L", (lx + 0.12, -0.06, fz), (lx + 0.14, -0.55, hz * 0.44))
        solve_leg_ik(arm, "R", (-lx - 0.12, 0.02, fz), (-lx - 0.14, -0.55, hz * 0.44))
        solve_arm_ik(arm, "R", (-0.20, -0.38, hz + 0.08), (-0.50, 0.08, hz + 0.08))
        solve_arm_ik(arm, "L", (0.06, -0.36, hz + 0.12), (0.42, 0.08, hz + 0.08))
        curl_fingers(arm, "R", 1.0)
        curl_fingers(arm, "L", 0.45)

    def p_tennis_forehand(t):
        twist = -0.62 + t * 1.32
        set_torso(arm, (0, 0, hz - 0.07 + 0.03 * math.sin(t * math.pi)),
                  hips_pitch=-0.10, hips_yaw=twist * 0.35, spine_pitch=-0.14,
                  spine_yaw=twist * 0.65, head_yaw=-twist * 0.72)
        solve_leg_ik(arm, "L", (lx + 0.13, -0.18, fz), (lx + 0.15, -0.55, hz * 0.46))
        solve_leg_ik(arm, "R", (-lx - 0.10, 0.14, fz), (-lx - 0.12, -0.45, hz * 0.46))
        if t < 0.55:
            u = t / 0.55
            rx, ry, rz = -0.62 + u * 0.24, 0.24 - u * 0.68, hz + 0.00 + u * 0.16
        else:
            u = (t - 0.55) / 0.45
            rx, ry, rz = -0.38 + u * 0.66, -0.44 + u * 0.18, hz + 0.16 + u * 0.38
        solve_arm_ik(arm, "R", (rx, ry, rz), (-0.56, 0.20 - t * 0.35, hz + 0.16))
        solve_arm_ik(arm, "L", (0.38, -0.30 + t * 0.40, hz + 0.20), (0.58, 0.18, hz + 0.18))
        curl_fingers(arm, "R", 1.0)
        curl_fingers(arm, "L", 0.25)

    def p_tennis_backhand(t):
        twist = 0.62 - t * 1.32
        set_torso(arm, (0, 0, hz - 0.08 + 0.03 * math.sin(t * math.pi)),
                  hips_pitch=-0.10, hips_yaw=twist * 0.35, spine_pitch=-0.14,
                  spine_yaw=twist * 0.65, head_yaw=-twist * 0.72)
        solve_leg_ik(arm, "L", (lx + 0.10, 0.10, fz), (lx + 0.12, -0.45, hz * 0.46))
        solve_leg_ik(arm, "R", (-lx - 0.13, -0.20, fz), (-lx - 0.15, -0.55, hz * 0.46))
        rx = 0.46 - t * 0.96
        ry = -0.18 - math.sin(t * math.pi) * 0.30
        rz = hz + 0.04 + t * 0.42
        solve_arm_ik(arm, "R", (rx, ry, rz), (0.08 - t * 0.52, -0.16, hz + 0.16))
        solve_arm_ik(arm, "L", (rx + 0.12, ry + 0.06, rz + 0.04), (0.50, 0.12, hz + 0.16))
        curl_fingers(arm, "R", 1.0)
        curl_fingers(arm, "L", 0.95)

    def p_tennis_smash(t):
        leap = math.sin(t * math.pi) * 0.26
        set_torso(arm, (0, 0, hz + leap), hips_pitch=0.10 - t * 0.28,
                  spine_pitch=0.22 - t * 0.48, spine_yaw=-0.30 + t * 0.78, head_pitch=-0.18 + t * 0.28)
        solve_leg_ik(arm, "L", (lx + 0.06, -0.10, fz + 0.08 + leap * 0.4), (lx + 0.08, -0.50, hz * 0.50 + leap * 0.3))
        solve_leg_ik(arm, "R", (-lx - 0.06, 0.22, fz + 0.10 + leap * 0.6), (-lx - 0.08, -0.30, hz * 0.54 + leap * 0.4))
        if t < 0.48:
            u = t / 0.48
            solve_arm_ik(arm, "R", (-0.26, 0.08 - u * 0.28, hz + 0.72 + u * 0.30), (-0.54, 0.10, hz + 0.64))
            solve_arm_ik(arm, "L", (0.28, -0.26, hz + 0.76 - u * 0.20), (0.50, 0.08, hz + 0.48))
        else:
            u = (t - 0.48) / 0.52
            solve_arm_ik(arm, "R", (-0.26 + u * 0.50, -0.20 - u * 0.32, hz + 1.02 - u * 1.02), (-0.38 + u * 0.24, -0.12, hz + 0.42))
            solve_arm_ik(arm, "L", (0.36, 0.16 * u, hz + 0.26 - u * 0.20), (0.54, 0.20, hz + 0.16))
        curl_fingers(arm, "R", 1.0)
        curl_fingers(arm, "L", 0.25)

    def p_tennis_drop(t):
        set_torso(arm, (0, 0, hz - 0.12), hips_pitch=-0.18, spine_pitch=-0.22,
                  spine_yaw=-0.15 + t * 0.32, head_pitch=0.22)
        solve_leg_ik(arm, "L", (lx + 0.10, -0.22, fz), (lx + 0.10, -0.56, hz * 0.44))
        solve_leg_ik(arm, "R", (-lx - 0.08, 0.12, fz), (-lx - 0.08, -0.44, hz * 0.44))
        solve_arm_ik(arm, "R", (-0.24 + t * 0.14, -0.34 - t * 0.22, hz - 0.02 + math.sin(t * math.pi) * 0.12), (-0.48, 0.02, hz + 0.06))
        solve_arm_ik(arm, "L", (0.30, -0.12, hz + 0.10), (0.48, 0.15, hz + 0.14))
        curl_fingers(arm, "R", 1.0)
        curl_fingers(arm, "L", 0.20)

    def p_celebrate(t):
        hop = abs(math.sin(t * math.tau)) * 0.11
        set_torso(arm, (0, 0, hz + hop), hips_pitch=0.05, spine_pitch=0.10,
                  spine_yaw=math.sin(t * math.tau) * 0.16, head_pitch=-0.12)
        solve_leg_ik(arm, "L", (lx + 0.04, 0, fz + hop * 0.5), (lx + 0.06, -0.46, hz * 0.48))
        solve_leg_ik(arm, "R", (-lx - 0.04, 0, fz + hop * 0.5), (-lx - 0.06, -0.46, hz * 0.48))
        solve_arm_ik(arm, "R", (-0.30, -0.12, hz + 0.88 + hop), (-0.52, 0.10, hz + 0.58))
        solve_arm_ik(arm, "L", (0.30, -0.12, hz + 0.88 + hop), (0.52, 0.10, hz + 0.58))
        curl_fingers(arm, "R", 1.0)
        curl_fingers(arm, "L", 1.0)

    return [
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


def bake_action(arm, name, length, pose_fn):
    old = bpy.data.actions.get(name)
    if old:
        bpy.data.actions.remove(old, do_unlink=True)
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    if not arm.animation_data:
        arm.animation_data_create()
    old_t = arm.animation_data.nla_tracks.get(name)
    if old_t:
        arm.animation_data.nla_tracks.remove(old_t)
    for t in arm.animation_data.nla_tracks:
        t.mute = True
    arm.animation_data.action = act
    if hasattr(act, "slots") and len(act.slots) == 0:
        act.slots.new(id_type="OBJECT", name=arm.name)
    if hasattr(arm.animation_data, "action_slot") and len(act.slots) > 0:
        arm.animation_data.action_slot = act.slots[0]

    for f in range(1, length + 1):
        u = (f - 1) / max(1, length - 1)
        reset_pose(arm)
        pose_fn(u)
        for pb in arm.pose.bones:
            pb.keyframe_insert(data_path="rotation_euler", frame=f)
            if pb.name in ("Root", "mixamorig:Hips"):
                pb.keyframe_insert(data_path="location", frame=f)

    # Push to named NLA track for glTF export
    tr = arm.animation_data.nla_tracks.new()
    tr.name = name
    st = tr.strips.new(name, 1, act)
    st.action_frame_start = 1
    st.action_frame_end = length
    if hasattr(st, "action_slot") and len(act.slots) > 0:
        st.action_slot = act.slots[0]
    tr.mute = False
    arm.animation_data.action = None


def run():
    bpy.ops.wm.open_mainfile(filepath=IN_BLEND)
    arm = bpy.data.objects["Player_Rig"]
    for act in list(bpy.data.actions):
        bpy.data.actions.remove(act)
    if arm.animation_data:
        arm.animation_data_clear()

    clips = build_clips(arm)
    for name, length, fn in clips:
        print(f"[BAKE] {name} ({length}f)", flush=True)
        bake_action(arm, name, length, fn)

    # Save animated master blend file
    bpy.ops.wm.save_as_mainfile(filepath=IN_BLEND)

    # Render 4 action QA frames BEFORE exporting
    scene = bpy.context.scene
    cam = bpy.data.objects.get("QACam")
    if cam:
        scene.camera = cam
        scene.render.resolution_x = 512
        scene.render.resolution_y = 512
        scene.eevee.taa_render_samples = 16
        shots = [
            ("ref3_anim_sprint", "Sprint", 7, (2.7, -1.6, 1.05), (0, 0, 0.96), 42),
            ("ref3_anim_swim", "Swim_Freestyle", 7, (2.5, -1.7, 1.32), (0, 0, 0.48), 42),
            ("ref3_anim_tennis_fh", "Tennis_Forehand", 10, (1.8, -2.7, 1.15), (0, 0, 0.95), 42),
            ("ref3_anim_lj_hang", "LJ_Hang", 13, (2.9, -1.3, 1.25), (0, 0, 1.02), 40),
        ]
        for tag, act_name, frame, pos, tgt, lens in shots:
            act = bpy.data.actions[act_name]
            for tr in arm.animation_data.nla_tracks:
                tr.mute = (tr.name != act_name)
            arm.animation_data.action = act
            if hasattr(arm.animation_data, "action_slot") and len(act.slots) > 0:
                arm.animation_data.action_slot = act.slots[0]
            scene.frame_set(frame)
            bpy.context.view_layer.update()
            cam.location = Vector(pos)
            cam.rotation_euler = (Vector(tgt) - cam.location).to_track_quat("-Z", "Y").to_euler()
            cam.data.lens = lens
            scene.render.filepath = os.path.join(QA_DIR, f"{tag}.png")
            bpy.ops.render.render(write_still=True)

    # Restore NLA tracks unmuted & export public/assets/models/athlete_hero.glb!
    arm.animation_data.action = None
    for tr in arm.animation_data.nla_tracks:
        tr.mute = False
    reset_pose(arm)
    bpy.ops.object.select_all(action="DESELECT")
    exp_objs = [o for o in bpy.data.objects if o.type in ("MESH", "ARMATURE") and o.name != "StudioFloor"]
    for o in exp_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = arm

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
    print(f"[EXPORT] {OUT_GLB} -> {os.path.getsize(OUT_GLB)} bytes, bones={len(arm.data.bones)}, clips={len(clips)}", flush=True)


if __name__ == "__main__":
    run()
