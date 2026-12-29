"""
build_ref3_hero.py (v2) — Semi-Realistic Broadcast Hero ("Ref 3") in Blender 5.3.0.
Fixes from v1 visual critique:
  1. Seamless fused neck -> traps -> rounded athletic deltoids (no shoulder pads!)
  2. Seamless fused Head + Nose + Ears + Chin + Jaw via Voxel Remesh (no stuck-on sausage nose!)
  3. Recessed natural almond eyes framed by sculpted upper & lower eyelids (no bug eyes!)
  4. Integrated lips & smooth confident grin (no floating pink tube!)
  5. Tight swept sculpted hair locks hugging the skull + smooth strand normal (no corrugated ridges!)
  6. Solid seamless navy split shorts (Voxel Remeshed, zero horizontal gap!) + raised gold piping
  7. Proper royal-blue singlet w/ thin gold scoop-neck & armhole trim + gold flank panels + crisp bib 204
  8. Ankles anchored deep into white ribbed ankle socks & sculpted track spikes (zero floating!)
  9. Realistic matte-satin skin roughness (no plastic sheen!)
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
TF_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
TEX_DIR = os.path.join(TF_ROOT, "assets_src", "textures", "ref3")
OUT_BLEND = os.path.join(TF_ROOT, "assets_src", "hero_ref3.blend")
QA_DIR = r"C:\Users\Abhinav Jain\.gemini\antigravity\brain\6580fccd-5683-477f-8545-fdb69bef565b\scratch"


def load_img(filename, colorspace="sRGB"):
    path = os.path.join(TEX_DIR, filename)
    img = bpy.data.images.load(path, check_existing=True)
    try:
        img.colorspace_settings.name = colorspace
        img.pack()
    except Exception:
        pass
    return img


def make_pbr_mat(name, base_color, roughness=0.55, metallic=0.0, spec=0.4,
                 normal_file=None, normal_strength=0.3, rough_file=None,
                 uv_scale=(1.0, 1.0, 1.0), subsurface=0.0, coat=0.0, base_tex=None):
    old = bpy.data.materials.get(name)
    if old:
        bpy.data.materials.remove(old, do_unlink=True)
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = spec
    if subsurface > 0 and "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = subsurface
        if "Subsurface Scale" in bsdf.inputs:
            bsdf.inputs["Subsurface Scale"].default_value = 0.012
    if coat > 0 and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.25

    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = uv_scale
    nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])

    if base_tex:
        tb = nt.nodes.new("ShaderNodeTexImage")
        tb.image = load_img(base_tex, "sRGB")
        nt.links.new(tc.outputs["UV"], tb.inputs["Vector"])
        nt.links.new(tb.outputs["Color"], bsdf.inputs["Base Color"])

    if rough_file:
        tr = nt.nodes.new("ShaderNodeTexImage")
        tr.image = load_img(rough_file, "Non-Color")
        nt.links.new(mp.outputs["Vector"], tr.inputs["Vector"])
        # Remap slightly matte so skin never looks wet/plastic!
        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.inputs["From Min"].default_value = 0.0
        mr.inputs["From Max"].default_value = 1.0
        mr.inputs["To Min"].default_value = 0.48
        mr.inputs["To Max"].default_value = 0.68
        nt.links.new(tr.outputs["Color"], mr.inputs["Value"])
        nt.links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])

    if normal_file:
        tn = nt.nodes.new("ShaderNodeTexImage")
        tn.image = load_img(normal_file, "Non-Color")
        nt.links.new(mp.outputs["Vector"], tn.inputs["Vector"])
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = normal_strength
        nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def loft_rings(bm, rings, segs=24, cap_bottom=True, cap_top=True):
    vr = [[bm.verts.new(p) for p in ring] for ring in rings]
    for i in range(len(vr) - 1):
        r0, r1 = vr[i], vr[i + 1]
        for j in range(segs):
            jn = (j + 1) % segs
            bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
    if cap_bottom and len(vr[0]) >= 3:
        cv = bm.verts.new(sum((v.co for v in vr[0]), Vector()) / len(vr[0]))
        for j in range(segs):
            bm.faces.new((vr[0][(j + 1) % segs], vr[0][j], cv))
    if cap_top and len(vr[-1]) >= 3:
        cv = bm.verts.new(sum((v.co for v in vr[-1]), Vector()) / len(vr[-1]))
        for j in range(segs):
            bm.faces.new((vr[-1][j], vr[-1][(j + 1) % segs], cv))
    return vr


def add_box_uv(mesh, scale=2.0):
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uvd = mesh.uv_layers.active.data
    verts = mesh.vertices
    for poly in mesh.polygons:
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            co = verts[mesh.loops[li].vertex_index].co
            if az >= ax and az >= ay:
                uvd[li].uv = (co.x * scale, co.y * scale)
            elif ax >= ay:
                uvd[li].uv = (co.y * scale, co.z * scale)
            else:
                uvd[li].uv = (co.x * scale, co.z * scale)


def voxel_remesh_apply(obj, voxel_size=0.012, smooth_factor=0.65, smooth_iters=10, uv_scale=2.2):
    rem = obj.modifiers.new("Remesh", "REMESH")
    rem.mode = "VOXEL"
    rem.voxel_size = voxel_size
    rem.use_smooth_shade = True
    sm = obj.modifiers.new("Smooth", "SMOOTH")
    sm.factor = smooth_factor
    sm.iterations = smooth_iters
    deps = bpy.context.evaluated_depsgraph_get()
    nm = bpy.data.meshes.new_from_object(obj.evaluated_get(deps))
    for p in nm.polygons:
        p.use_smooth = True
    add_box_uv(nm, scale=uv_scale)
    old = obj.data
    obj.modifiers.clear()
    obj.data = nm
    bpy.data.meshes.remove(old)


def link_obj(name, bm, mat=None, smooth=True, uv_scale=2.2):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        for p in mesh.polygons:
            p.use_smooth = True
    if not mesh.uv_layers:
        add_box_uv(mesh, scale=uv_scale)
    obj = bpy.data.objects.new(name, mesh)
    if mat:
        obj.data.materials.append(mat)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def make_torso_ring(z, rx, ry, y_off=0.0, pec=0.0, back_groove=0.0, ab_groove=0.0, segs=32):
    pts = []
    for j in range(segs):
        a = (j / segs) * math.tau
        ca, sa = math.cos(a), math.sin(a)  # sa<0 = FRONT (-Y)
        x = rx * ca
        y = ry * sa
        if pec > 0 and sa < 0:
            lat = math.exp(-((abs(ca) - 0.48) / 0.30) ** 2)
            stern = math.exp(-(ca / 0.14) ** 2)
            y -= pec * (lat * (-sa) ** 1.3 - stern * 0.22)
        if back_groove > 0 and sa > 0.2:
            y -= back_groove * math.exp(-(ca / 0.16) ** 2)
        if ab_groove > 0 and sa < -0.2:
            y += ab_groove * math.exp(-(ca / 0.12) ** 2)
        pts.append(Vector((x, y + y_off, z)))
    return pts


def make_limb_tube(bm, stations, segs=20, side_vec=Vector((1, 0, 0)), cap_start=True, cap_end=True):
    rings = []
    for i, st in enumerate(stations):
        c, rx, ry = st[0], st[1], st[2]
        fb = st[3] if len(st) > 3 else 0.0
        sb = st[4] if len(st) > 4 else 0.0
        if i == 0:
            tang = (stations[1][0] - c).normalized()
        elif i == len(stations) - 1:
            tang = (c - stations[i - 1][0]).normalized()
        else:
            tang = (stations[i + 1][0] - stations[i - 1][0]).normalized()
        u = side_vec - tang * side_vec.dot(tang)
        if u.length < 1e-4:
            u = Vector((0, 1, 0)) - tang * tang.y
        u.normalize()
        v = tang.cross(u).normalized()
        ring = []
        for j in range(segs):
            a = (j / segs) * math.tau
            ca, sa = math.cos(a), math.sin(a)
            ru = rx * ca + sb * abs(ca) * (1 if ca >= 0 else -1)
            rv = ry * sa + fb * (sa ** 3)
            ring.append(c + u * ru + v * rv)
        rings.append(ring)
    return loft_rings(bm, rings, segs=segs, cap_bottom=cap_start, cap_top=cap_end)


# ---------------------------------------------------------------------------
# 1. Seamless Fused Muscular Body + Neck + Rounded Traps/Delts + Grounded Ankles
# ---------------------------------------------------------------------------
def build_anatomical_body(mat_skin):
    bm = bmesh.new()

    # Heroic torso + neck extending smoothly up into skull (z=0.79 .. 1.63!)
    torso_spec = [
        (0.79, 0.135, 0.098, 0.015, 0.000, 0.010, 0.000),
        (0.87, 0.165, 0.116, 0.012, 0.000, 0.016, 0.000),
        (0.95, 0.168, 0.114, 0.006, 0.000, 0.012, 0.004),
        (1.03, 0.150, 0.105, 0.000, 0.000, 0.010, 0.007),
        (1.10, 0.152, 0.106, -0.004, 0.004, 0.012, 0.009),
        (1.18, 0.172, 0.118, -0.008, 0.012, 0.013, 0.008),
        (1.27, 0.194, 0.128, -0.010, 0.024, 0.014, 0.006),
        (1.35, 0.205, 0.126, -0.008, 0.028, 0.013, 0.004), # full athletic pecs
        (1.42, 0.184, 0.110, 0.000, 0.012, 0.010, 0.000),  # rounded clavicle
        (1.48, 0.128, 0.088, 0.006, 0.000, 0.006, 0.000),  # natural sloped traps
        (1.53, 0.068, 0.070, 0.010, 0.000, 0.003, 0.000),  # athletic neck
        (1.62, 0.064, 0.066, 0.008, 0.000, 0.000, 0.000),  # deeply inside head!
    ]
    loft_rings(bm, [make_torso_ring(*s, segs=32) for s in torso_spec], segs=32)

    # Smooth diagonal trapezius muscle ridges bridging neck -> rounded deltoid caps!
    for sx in (-1.0, 1.0):
        traps = [
            (Vector((sx * 0.055, 0.016, 1.515)), 0.036, 0.042),
            (Vector((sx * 0.130, 0.008, 1.460)), 0.048, 0.054),
            (Vector((sx * 0.198, 0.000, 1.402)), 0.064, 0.068),
        ]
        make_limb_tube(bm, traps, segs=16, side_vec=Vector((0, 1, 0)))

        # Athletic sculpted Arms (sloped rounded deltoid — NOT blocky football pads!)
        arm_st = [
            (Vector((sx * 0.165, 0.002, 1.385)), 0.064, 0.072, 0.006, 0.000),
            (Vector((sx * 0.218, -0.002, 1.368)), 0.066, 0.072, 0.008, 0.006), # rounded delt!
            (Vector((sx * 0.252, -0.004, 1.300)), 0.056, 0.060, 0.006, 0.004),
            (Vector((sx * 0.278, -0.002, 1.222)), 0.050, 0.059, 0.012, 0.002), # bicep peak
            (Vector((sx * 0.296, 0.008, 1.140)), 0.043, 0.045, 0.000, 0.000),  # elbow
            (Vector((sx * 0.312, -0.008, 1.072)), 0.045, 0.049, 0.007, 0.004), # forearm swell
            (Vector((sx * 0.326, -0.018, 0.988)), 0.036, 0.038, 0.002, 0.000),
            (Vector((sx * 0.334, -0.022, 0.920)), 0.030, 0.028, 0.000, 0.000), # wrist deep in palm
        ]
        make_limb_tube(bm, arm_st, segs=22, side_vec=Vector((0, 1, 0)))

        # Heroic Legs extending ALL THE WAY DOWN into shoes (z=0.045 — ZERO floating gap!)
        leg_st = [
            (Vector((sx * 0.095, 0.008, 0.910)), 0.100, 0.102, 0.006, 0.006),
            (Vector((sx * 0.108, 0.004, 0.785)), 0.094, 0.100, 0.014, 0.010),
            (Vector((sx * 0.114, -0.006, 0.665)), 0.086, 0.094, 0.020, 0.011), # quad teardrop!
            (Vector((sx * 0.112, -0.010, 0.555)), 0.070, 0.076, 0.012, 0.006),
            (Vector((sx * 0.110, -0.012, 0.490)), 0.056, 0.060, 0.009, 0.002), # knee
            (Vector((sx * 0.110, 0.000, 0.432)), 0.053, 0.058, 0.004, 0.003),
            (Vector((sx * 0.110, 0.018, 0.362)), 0.064, 0.073, -0.018, 0.010), # diamond calf!
            (Vector((sx * 0.110, 0.014, 0.270)), 0.052, 0.060, -0.010, 0.004),
            (Vector((sx * 0.110, 0.008, 0.175)), 0.040, 0.044, -0.003, 0.000),
            (Vector((sx * 0.110, 0.004, 0.045)), 0.036, 0.040, 0.000, 0.000),  # deep inside shoe!
        ]
        make_limb_tube(bm, leg_st, segs=22, side_vec=Vector((1, 0, 0)))

    body = link_obj("Hero_Body_Ref3", bm, mat_skin, smooth=True, uv_scale=2.0)
    voxel_remesh_apply(body, voxel_size=0.012, smooth_factor=0.68, smooth_iters=14, uv_scale=2.0)
    return body


# ---------------------------------------------------------------------------
# 2. Seamless Fused Semi-Realistic Head + Recessed Eyes + Eyelids + Hair
# ---------------------------------------------------------------------------
def build_hero_head(mat_skin, mat_hair, mat_eye, mat_lip):
    bm = bmesh.new()
    segs = 36
    # Natural angular hero proportions (slightly smaller & sharper jaw than v1!)
    head_spec = [
        (1.568, 0.028, 0.048, 0.018, -0.026, 0.22, 0.000, 0.000, 0.000), # tapered hero chin
        (1.590, 0.050, 0.066, 0.038, -0.016, 0.30, 0.000, 0.000, 0.000), # jawline
        (1.616, 0.068, 0.078, 0.064, -0.008, 0.28, 0.000, 0.000, 0.004), # jaw corner
        (1.640, 0.073, 0.084, 0.078, -0.004, 0.12, 0.000, 0.002, 0.010), # mouth/smile mound
        (1.664, 0.076, 0.086, 0.090, 0.000, 0.06, 0.000, 0.011, 0.002),  # zygomatic cheekbones
        (1.688, 0.077, 0.078, 0.098, 0.004, 0.02, 0.000, 0.004, 0.000),  # recessed eye socket
        (1.714, 0.079, 0.090, 0.104, 0.006, 0.02, 0.015, 0.000, 0.000),  # brow ridge overhang
        (1.744, 0.080, 0.088, 0.102, 0.008, 0.02, 0.004, 0.000, 0.000),  # forehead
        (1.778, 0.075, 0.079, 0.094, 0.010, 0.00, 0.000, 0.000, 0.000),
        (1.805, 0.054, 0.056, 0.068, 0.012, 0.00, 0.000, 0.000, 0.000),
        (1.820, 0.022, 0.024, 0.028, 0.012, 0.00, 0.000, 0.000, 0.000),
    ]
    rings = []
    for z, rx, ryf, ryb, y_off, jsq, brow, cheek, lip in head_spec:
        ring = []
        for j in range(segs):
            a = (j / segs) * math.tau
            ca, sa = math.cos(a), math.sin(a)
            x = rx * ca
            y = (ryf if sa < 0 else ryb) * sa
            if jsq > 0 and sa < 0.25:
                x *= 1.0 + jsq * math.exp(-((abs(ca) - 0.72) / 0.24) ** 2) * (1.0 if sa < 0 else 0.4)
            if cheek > 0 and sa < -0.1:
                x *= 1.0 + (cheek / rx) * math.exp(-((abs(ca) - 0.65) / 0.22) ** 2)
                y -= cheek * 0.45 * math.exp(-((abs(ca) - 0.55) / 0.28) ** 2)
            if abs(z - 1.688) < 0.012 and sa < -0.52:
                y += 0.016 * math.exp(-((abs(ca) - 0.36) / 0.17) ** 2)
            if brow > 0 and sa < -0.45:
                y -= brow * math.exp(-(ca / 0.60) ** 2)
            if lip > 0 and sa < -0.7:
                y -= lip * math.exp(-(ca / 0.28) ** 2)
            ring.append(Vector((x, y + y_off, z)))
        rings.append(ring)
    loft_rings(bm, rings, segs=segs)

    # Integrated sleek straight Nose bridge + tip + nostrils (voxel-fused into face!)
    nose_st = [
        (Vector((0.0, -0.072, 1.714)), 0.010, 0.012),
        (Vector((0.0, -0.094, 1.688)), 0.010, 0.012),
        (Vector((0.0, -0.104, 1.665)), 0.0125, 0.013),
        (Vector((0.0, -0.088, 1.654)), 0.017, 0.011),
    ]
    make_limb_tube(bm, nose_st, segs=12, side_vec=Vector((1, 0, 0)))

    # Subtle sculpted Ears
    for sx in (-1.0, 1.0):
        ear_st = [
            (Vector((sx * 0.074, 0.004, 1.654)), 0.008, 0.013),
            (Vector((sx * 0.084, 0.008, 1.676)), 0.009, 0.018),
            (Vector((sx * 0.082, 0.012, 1.696)), 0.008, 0.016),
            (Vector((sx * 0.074, 0.014, 1.708)), 0.005, 0.010),
        ]
        make_limb_tube(bm, ear_st, segs=10, side_vec=Vector((1, 0, 0)))

    # Sculpted Upper & Lower Eyelid Folds framing almond eye openings!
    for sx in (-1.0, 1.0):
        cx = sx * 0.0285
        upper_lid = [
            (Vector((cx - sx * 0.016, -0.072, 1.689)), 0.0042, 0.0042),
            (Vector((cx - sx * 0.005, -0.083, 1.695)), 0.0048, 0.0048),
            (Vector((cx + sx * 0.008, -0.082, 1.695)), 0.0048, 0.0048),
            (Vector((cx + sx * 0.017, -0.068, 1.688)), 0.0040, 0.0040),
        ]
        lower_lid = [
            (Vector((cx - sx * 0.015, -0.071, 1.685)), 0.0036, 0.0036),
            (Vector((cx, -0.080, 1.681)), 0.0040, 0.0040),
            (Vector((cx + sx * 0.015, -0.068, 1.684)), 0.0034, 0.0034),
        ]
        make_limb_tube(bm, upper_lid, segs=8, side_vec=Vector((0, 0, 1)))
        make_limb_tube(bm, lower_lid, segs=8, side_vec=Vector((0, 0, 1)))

    # Fuse face, nose, brow, eyelids, ears & jaw into ONE clean continuous sculpted head!
    head_obj = link_obj("Hero_Head_Ref3", bm, mat_skin, smooth=True, uv_scale=3.0)
    voxel_remesh_apply(head_obj, voxel_size=0.0048, smooth_factor=0.58, smooth_iters=7, uv_scale=3.0)

    # Smaller realistic recessed Eyeballs peeking cleanly BETWEEN sculpted eyelids!
    eyes = []
    for side, sx in (("L", 1.0), ("R", -1.0)):
        ebm = bmesh.new()
        bmesh.ops.create_uvsphere(ebm, u_segments=20, v_segments=14, radius=0.0124)
        bmesh.ops.rotate(ebm, verts=ebm.verts, matrix=Matrix.Rotation(math.pi * 0.5, 3, "X"))
        mesh = bpy.data.meshes.new(f"Hero_Eye_{side}_Mesh")
        ebm.to_mesh(mesh)
        ebm.free()
        for p in mesh.polygons:
            p.use_smooth = True
        mesh.uv_layers.new(name="UVMap")
        uvd = mesh.uv_layers.active.data
        for poly in mesh.polygons:
            for li in poly.loop_indices:
                co = mesh.vertices[mesh.loops[li].vertex_index].co
                uvd[li].uv = (0.5 + co.x / 0.0248, 0.5 + co.z / 0.0248)
        eobj = bpy.data.objects.new(f"Hero_Eye_{side}", mesh)
        eobj.location = (sx * 0.0285, -0.0785, 1.689)
        eobj.data.materials.append(mat_eye)
        bpy.context.scene.collection.objects.link(eobj)
        eyes.append(eobj)

    # Subtle natural embedded smile lips (seated cleanly on the mouth surface — visible & natural!)
    lbm = bmesh.new()
    lip_pts = [
        (Vector((-0.024, -0.080, 1.638)), 0.0028, 0.0024),
        (Vector((-0.011, -0.0915, 1.634)), 0.0046, 0.0038),
        (Vector((0.000, -0.0940, 1.633)), 0.0048, 0.0040),
        (Vector((0.011, -0.0915, 1.634)), 0.0046, 0.0038),
        (Vector((0.024, -0.080, 1.638)), 0.0028, 0.0024),
    ]
    make_limb_tube(lbm, lip_pts, segs=10, side_vec=Vector((0, 0, 1)))
    lips_obj = link_obj("Hero_Lips_Ref3", lbm, mat_lip, smooth=True, uv_scale=8.0)

    # Sharp tapered dark eyebrows hugging brow ridge
    bbm = bmesh.new()
    for sx in (-1.0, 1.0):
        brow_pts = [
            (Vector((sx * 0.012, -0.090, 1.705)), 0.0042, 0.0036),
            (Vector((sx * 0.030, -0.087, 1.711)), 0.0052, 0.0042),
            (Vector((sx * 0.048, -0.074, 1.707)), 0.0038, 0.0032),
            (Vector((sx * 0.058, -0.058, 1.701)), 0.0024, 0.0022),
        ]
        make_limb_tube(bbm, brow_pts, segs=8, side_vec=Vector((0, 0, 1)))
    brows_obj = link_obj("Hero_Brows_Ref3", bbm, mat_hair, smooth=True, uv_scale=8.0)

    # Tight sculpted swept-back hair volume (Voxel Remeshed for smooth organic waves!)
    hbm = bmesh.new()
    cap_spec = [
        (1.652, 0.077, 0.000, 0.100, 0.014, 0.00),
        (1.686, 0.082, 0.000, 0.106, 0.010, 0.18),
        (1.720, 0.086, 0.068, 0.110, 0.008, 0.55),
        (1.756, 0.087, 0.090, 0.108, 0.008, 0.94),
        (1.792, 0.078, 0.084, 0.095, 0.010, 1.00),
        (1.820, 0.048, 0.054, 0.062, 0.010, 1.00),
        (1.832, 0.018, 0.020, 0.024, 0.010, 1.00),
    ]
    cap_rings = []
    cs = 24
    for z, rx, ryf, ryb, y_off, fcov in cap_spec:
        ring = []
        for j in range(cs):
            a = (j / cs) * math.tau
            ca, sa = math.cos(a), math.sin(a)
            if sa < 0 and fcov < 0.96:
                y = ryf * sa * fcov + 0.014 * (1.0 - fcov)
                zz = z + (1.0 - fcov) * (-sa) * 0.052
            else:
                y = (ryf if sa < 0 else ryb) * sa
                zz = z
            ring.append(Vector((rx * ca, y + y_off, zz)))
        cap_rings.append(ring)
    loft_rings(hbm, cap_rings, segs=cs)

    def lock(base, p1, p2, tip, r0, r1, flat=0.52):
        pts = [
            (Vector(base), r0, r0 * flat),
            (Vector(p1), r1, r1 * flat),
            (Vector(p2), r1 * 0.68, r1 * flat * 0.66),
            (Vector(tip), 0.004, 0.003),
        ]
        make_limb_tube(hbm, pts, segs=8, side_vec=Vector((1, 0, 0)))

    # Smooth hugging swept quiff waves (lower & tighter to skull than v1!)
    for lk in [
        ((-0.050, -0.068, 1.756), (-0.042, -0.080, 1.798), (-0.008, -0.042, 1.834), (0.042, 0.002, 1.836), 0.026, 0.026),
        ((-0.020, -0.074, 1.758), (-0.010, -0.088, 1.804), (0.024, -0.050, 1.838), (0.066, -0.006, 1.828), 0.028, 0.028),
        ((0.016, -0.074, 1.756), (0.032, -0.086, 1.798), (0.058, -0.042, 1.828), (0.082, 0.006, 1.812), 0.024, 0.024),
        ((-0.064, -0.034, 1.755), (-0.066, -0.038, 1.800), (-0.038, 0.002, 1.834), (0.016, 0.052, 1.830), 0.028, 0.028),
        ((-0.024, -0.030, 1.780), (-0.018, -0.022, 1.824), (0.018, 0.026, 1.842), (0.058, 0.072, 1.818), 0.030, 0.028),
        ((0.020, -0.028, 1.782), (0.032, -0.012, 1.824), (0.060, 0.034, 1.832), (0.080, 0.076, 1.800), 0.026, 0.025),
        # Crown back sweep
        ((-0.052, 0.018, 1.772), (-0.056, 0.044, 1.808), (-0.036, 0.086, 1.810), (-0.008, 0.114, 1.778), 0.028, 0.025),
        ((0.000, 0.024, 1.788), (0.002, 0.056, 1.820), (0.008, 0.098, 1.814), (0.014, 0.120, 1.772), 0.030, 0.026),
        ((0.044, 0.022, 1.778), (0.054, 0.050, 1.808), (0.058, 0.088, 1.800), (0.052, 0.114, 1.762), 0.026, 0.024),
        # Clean side fades hugging temples
        ((-0.076, -0.020, 1.740), (-0.087, 0.008, 1.758), (-0.086, 0.050, 1.756), (-0.074, 0.088, 1.732), 0.018, 0.016),
        ((0.076, -0.020, 1.740), (0.087, 0.008, 1.758), (0.086, 0.050, 1.756), (0.074, 0.088, 1.732), 0.018, 0.016),
    ]:
        lock(*lk)
    hair_obj = link_obj("Hero_Hair_Ref3", hbm, mat_hair, smooth=True, uv_scale=3.5)
    voxel_remesh_apply(hair_obj, voxel_size=0.006, smooth_factor=0.55, smooth_iters=5, uv_scale=3.5)
    return head_obj, eyes, lips_obj, brows_obj, hair_obj


# ---------------------------------------------------------------------------
# 3. 5-Finger Sculpted Hands
# ---------------------------------------------------------------------------
def build_hands(mat_skin):
    bm = bmesh.new()
    for sx in (-1.0, 1.0):
        wrist = Vector((sx * 0.334, -0.022, 0.924))
        palm_st = [
            (wrist + Vector((0, 0, 0.010)), 0.030, 0.019),
            (wrist + Vector((sx * 0.008, -0.006, -0.026)), 0.042, 0.020),
            (wrist + Vector((sx * 0.011, -0.011, -0.068)), 0.045, 0.017),
        ]
        make_limb_tube(bm, palm_st, segs=14, side_vec=Vector((0, 1, 0)))
        for y_off, length, rad in [(-0.029, 0.086, 0.010), (-0.009, 0.094, 0.0105), (0.010, 0.088, 0.010), (0.028, 0.068, 0.0088)]:
            base = wrist + Vector((sx * 0.011, y_off - 0.011, -0.064))
            make_limb_tube(bm, [
                (base, rad, rad * 0.94),
                (base + Vector((-sx * 0.006, -0.003, -length * 0.42)), rad * 0.88, rad * 0.84),
                (base + Vector((-sx * 0.018, -0.007, -length * 0.78)), rad * 0.76, rad * 0.72),
                (base + Vector((-sx * 0.026, -0.009, -length)), rad * 0.54, rad * 0.50),
            ], segs=10, side_vec=Vector((0, 1, 0)))
        tb = wrist + Vector((sx * 0.002, -0.034, -0.022))
        make_limb_tube(bm, [
            (tb, 0.014, 0.0125),
            (tb + Vector((-sx * 0.006, -0.024, -0.026)), 0.0115, 0.0105),
            (tb + Vector((-sx * 0.017, -0.042, -0.052)), 0.009, 0.0085),
        ], segs=10, side_vec=Vector((1, 0, 0)))
    return link_obj("Hero_Hands_Ref3", bm, mat_skin, smooth=True, uv_scale=4.0)


# ---------------------------------------------------------------------------
# 4. Tailored Ref 3 Singlet, Bib 204, Seamless Split Shorts, Wristband, Socks & Spikes
# ---------------------------------------------------------------------------
def build_singlet(mat_blue, mat_gold):
    bm = bmesh.new()
    segs = 44
    z_rows = [
        (0.964, 0.172, 0.120, 0.003, 0.000),
        (1.022, 0.162, 0.116, -0.001, 0.000),
        (1.100, 0.162, 0.117, -0.005, 0.006),
        (1.185, 0.182, 0.128, -0.009, 0.015),
        (1.270, 0.204, 0.138, -0.010, 0.026),
        (1.350, 0.214, 0.138, -0.008, 0.030),
        (1.406, 0.194, 0.122, -0.002, 0.014),
        (1.454, 0.156, 0.102, 0.002, 0.002),
    ]
    rings = []
    for z, rx, ry, yo, pec in z_rows:
        ring = []
        for j in range(segs):
            a = (j / segs) * math.tau
            ca, sa = math.cos(a), math.sin(a)
            y = ry * sa
            if pec > 0 and sa < 0:
                y -= pec * math.exp(-((abs(ca) - 0.48) / 0.30) ** 2) * ((-sa) ** 1.25)
            ring.append(Vector((rx * ca, y + yo, z)))
        rings.append(ring)

    vr = [[bm.verts.new(p) for p in r] for r in rings]
    for i in range(len(vr) - 1):
        zm = (z_rows[i][0] + z_rows[i + 1][0]) * 0.5
        r0, r1 = vr[i], vr[i + 1]
        for j in range(segs):
            jn = (j + 1) % segs
            a = ((j + 0.5) / segs) * math.tau
            ca, sa = math.cos(a), math.sin(a)
            if zm > 1.365 and sa < -0.20 and abs(ca) < 0.72:
                continue
            if zm > 1.375 and sa > 0.20 and abs(ca) < 0.72:
                continue
            if zm > 1.24 and abs(ca) > 0.78:
                continue
            f = bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
            is_gold_side = (abs(ca) > 0.72 and zm < 1.28)
            is_gold_neck_rim = (zm > 1.325 and zm <= 1.365 and sa < -0.25 and abs(ca) < 0.62)
            f.material_index = 1 if (is_gold_side or is_gold_neck_rim) else 0

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("Kit_Singlet_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    add_box_uv(mesh, scale=3.8)
    obj = bpy.data.objects.new("Kit_Singlet", mesh)
    obj.data.materials.append(mat_blue)
    obj.data.materials.append(mat_gold)
    bpy.context.scene.collection.objects.link(obj)
    sol = obj.modifiers.new("Thick", "SOLIDIFY")
    sol.thickness = 0.0085
    sol.offset = 1.0
    sub = obj.modifiers.new("Sub", "SUBSURF")
    sub.levels = 1
    deps = bpy.context.evaluated_depsgraph_get()
    nm = bpy.data.meshes.new_from_object(obj.evaluated_get(deps))
    for p in nm.polygons:
        p.use_smooth = True
    add_box_uv(nm, scale=3.8)
    old = obj.data
    obj.modifiers.clear()
    obj.data = nm
    bpy.data.meshes.remove(old)

    # Raised smooth curved shoulder straps wrapping seamlessly front-to-back over traps!
    sbm = bmesh.new()
    for sx in (-1.0, 1.0):
        strap_pts = [
            (Vector((sx * 0.125, -0.098, 1.355)), 0.028, 0.011),
            (Vector((sx * 0.126, -0.056, 1.430)), 0.030, 0.012),
            (Vector((sx * 0.120, 0.006, 1.468)), 0.032, 0.012),
            (Vector((sx * 0.118, 0.068, 1.430)), 0.030, 0.012),
            (Vector((sx * 0.122, 0.096, 1.360)), 0.028, 0.011),
        ]
        make_limb_tube(sbm, strap_pts, segs=12, side_vec=Vector((1, 0, 0)))
    straps = link_obj("Kit_Singlet_Straps", sbm, mat_gold, smooth=True, uv_scale=4.0)

    # Gold waist hem piping
    pbm = bmesh.new()
    hem = [(Vector((0.178 * math.cos(j / segs * math.tau), 0.126 * math.sin(j / segs * math.tau) + 0.003, 0.966)), 0.0052, 0.0052) for j in range(segs + 1)]
    make_limb_tube(pbm, hem, segs=8, side_vec=Vector((0, 0, 1)), cap_start=False, cap_end=False)
    piping = link_obj("Kit_Singlet_Piping", pbm, mat_gold, smooth=True)
    return obj, piping


def build_bib_204(mat_bib, mat_pin):
    bm = bmesh.new()
    cols, rows = 14, 8
    verts = []
    w, h = 0.190, 0.136
    z_bot = 1.158
    for r in range(rows + 1):
        v = r / rows
        z = z_bot + v * h
        row_v = []
        for c in range(cols + 1):
            u = c / cols
            ang = (u - 0.5) * 1.08
            x = math.sin(ang) * (w * 0.92)
            y = -0.157 - math.cos(ang) * 0.015 + (1.0 - v) * 0.015
            row_v.append(bm.verts.new(Vector((x, y, z))))
        verts.append(row_v)
    uvl = bm.loops.layers.uv.new("UVMap")
    for r in range(rows):
        for c in range(cols):
            f = bm.faces.new((verts[r][c], verts[r][c + 1], verts[r + 1][c + 1], verts[r + 1][c]))
            for lp, uv in zip(f.loops, [(c / cols, r / rows), ((c + 1) / cols, r / rows), ((c + 1) / cols, (r + 1) / rows), (c / cols, (r + 1) / rows)]):
                lp[uvl].uv = uv
    obj = link_obj("Kit_Bib_204", bm, mat_bib, smooth=True)
    sol = obj.modifiers.new("Paper", "SOLIDIFY")
    sol.thickness = 0.0022
    sol.offset = 1.0
    deps = bpy.context.evaluated_depsgraph_get()
    nm = bpy.data.meshes.new_from_object(obj.evaluated_get(deps))
    old = obj.data
    obj.modifiers.clear()
    obj.data = nm
    bpy.data.meshes.remove(old)

    pbm = bmesh.new()
    for px in (-0.086, 0.086):
        for pz in (z_bot + 0.012, z_bot + h - 0.012):
            bmesh.ops.create_uvsphere(pbm, u_segments=8, v_segments=6, radius=0.0042,
                                      matrix=Matrix.Translation(Vector((px, -0.156 if pz < 1.2 else -0.168, pz))))
    pins = link_obj("Kit_Bib_Pins", pbm, mat_pin, smooth=True)
    return obj, pins


def build_split_shorts(mat_navy, mat_gold):
    """SOLID SEAMLESS navy split running shorts fused via Voxel Remesh (sleek athletic hip taper!)."""
    bm = bmesh.new()
    segs = 32
    waist = [
        (0.986, 0.168, 0.118, 0.004),
        (0.942, 0.176, 0.124, 0.006),
        (0.875, 0.180, 0.130, 0.008),
        (0.800, 0.168, 0.122, 0.008),
    ]
    wr = [[Vector((rx * math.cos(j / segs * math.tau), ry * math.sin(j / segs * math.tau) + yo, z)) for j in range(segs)] for z, rx, ry, yo in waist]
    loft_rings(bm, wr, segs=segs, cap_bottom=True, cap_top=True)

    # Legs cleanly enclose muscular thighs (rx=0.122 > quad 0.104 so zero skin pokes out!)
    for sx in (-1.0, 1.0):
        ls = 28
        lr = []
        rows = [(0.910, 0.118, 0.128, 0.006), (0.835, 0.122, 0.132, 0.005), (0.746, 0.118, 0.126, 0.002)]
        for ri, (z, rx, ry, yo) in enumerate(rows):
            ring = []
            for j in range(ls):
                a = (j / ls) * math.tau
                ca, sa = math.cos(a), math.sin(a)
                lift = (max(0.0, sx * ca) ** 2.6) * (0.048 if ri == 2 else 0.012 if ri == 1 else 0.0)
                ring.append(Vector((sx * 0.104 + rx * ca, ry * sa + yo, z + lift)))
            lr.append(ring)
        loft_rings(bm, lr, segs=ls, cap_bottom=True, cap_top=True)

    shorts = link_obj("Kit_Shorts", bm, mat_navy, smooth=True, uv_scale=3.8)
    voxel_remesh_apply(shorts, voxel_size=0.0075, smooth_factor=0.62, smooth_iters=8, uv_scale=3.8)

    # Raised Gold Hem Piping + Curved Side Vent Stripes
    pbm = bmesh.new()
    for sx in (-1.0, 1.0):
        ls = 28
        hem = []
        for j in range(ls + 1):
            a = (j / ls) * math.tau
            ca, sa = math.cos(a), math.sin(a)
            lift = (max(0.0, sx * ca) ** 2.6) * 0.048
            hem.append((Vector((sx * 0.104 + 0.122 * ca, 0.130 * sa + 0.002, 0.746 + lift)), 0.0052, 0.0052))
        make_limb_tube(pbm, hem, segs=8, side_vec=Vector((0, 0, 1)), cap_start=False, cap_end=False)
        make_limb_tube(pbm, [
            (Vector((sx * 0.194, 0.004, 0.960)), 0.0050, 0.0050),
            (Vector((sx * 0.214, 0.002, 0.878)), 0.0054, 0.0054),
            (Vector((sx * 0.216, -0.006, 0.794)), 0.0054, 0.0054),
        ], segs=8, side_vec=Vector((0, 1, 0)))
    piping = link_obj("Kit_Shorts_Piping", pbm, mat_gold, smooth=True)
    return shorts, piping


def build_left_wristband(mat_wb, mat_gold):
    bm = bmesh.new()
    cx, cy = 0.332, -0.022
    make_limb_tube(bm, [
        (Vector((cx - 0.002, cy + 0.002, 0.992)), 0.042, 0.044),
        (Vector((cx + 0.002, cy, 0.964)), 0.040, 0.042),
        (Vector((cx + 0.004, cy - 0.002, 0.938)), 0.038, 0.040),
    ], segs=22, side_vec=Vector((0, 1, 0)))
    wb = link_obj("Kit_Wristband_L", bm, mat_wb, smooth=True, uv_scale=7.0)
    gbm = bmesh.new()
    for z, r in ((0.992, 0.0435), (0.938, 0.0395)):
        pts = [(Vector((cx + r * math.cos(j / 24 * math.tau), cy + r * math.sin(j / 24 * math.tau), z)), 0.0048, 0.0048) for j in range(25)]
        make_limb_tube(gbm, pts, segs=8, side_vec=Vector((0, 0, 1)), cap_start=False, cap_end=False)
    trim = link_obj("Kit_Wristband_Trim", gbm, mat_gold, smooth=True)
    return wb, trim


def build_socks_and_spikes(mat_white, mat_gold, mat_sole):
    objs = []
    for side, sx in (("L", 1.0), ("R", -1.0)):
        cx = sx * 0.110
        # Crisp white ankle sock sealing shin seamlessly into track spike collar!
        skbm = bmesh.new()
        make_limb_tube(skbm, [
            (Vector((cx, 0.004, 0.068)), 0.042, 0.046),
            (Vector((cx, 0.006, 0.116)), 0.041, 0.045),
            (Vector((cx, 0.006, 0.132)), 0.040, 0.044),
        ], segs=20, side_vec=Vector((1, 0, 0)))
        objs.append(link_obj(f"Kit_Sock_{side}", skbm, mat_white, smooth=True, uv_scale=6.0))

        bm = bmesh.new()
        last_spec = [
            (0.068, 0.043, 0.012, 0.090),
            (0.030, 0.047, 0.010, 0.106),
            (-0.020, 0.048, 0.010, 0.094),
            (-0.085, 0.048, 0.010, 0.072),
            (-0.145, 0.045, 0.012, 0.052),
            (-0.185, 0.032, 0.016, 0.038),
            (-0.200, 0.014, 0.020, 0.030),
        ]
        rings = []
        ls = 18
        for y, hw, z0, z1 in last_spec:
            zc, hz = (z0 + z1) * 0.5, (z1 - z0) * 0.5
            rings.append([Vector((cx + hw * math.cos(j / ls * math.tau) * (0.94 if math.sin(j / ls * math.tau) > 0.3 else 1.0),
                                  y,
                                  z0 if math.sin(j / ls * math.tau) < -0.55 else zc + hz * math.sin(j / ls * math.tau))) for j in range(ls)])
        loft_rings(bm, rings, segs=ls)
        objs.append(link_obj(f"Kit_Spike_{side}", bm, mat_white, smooth=True, uv_scale=4.0))

        sbm = bmesh.new()
        make_limb_tube(sbm, [
            (Vector((cx, 0.064, 0.010)), 0.043, 0.008),
            (Vector((cx, -0.040, 0.009)), 0.044, 0.008),
            (Vector((cx, -0.145, 0.010)), 0.046, 0.007),
            (Vector((cx, -0.194, 0.016)), 0.026, 0.006),
        ], segs=12, side_vec=Vector((1, 0, 0)))
        objs.append(link_obj(f"Kit_SpikeSole_{side}", sbm, mat_sole, smooth=True))

        gbm = bmesh.new()
        for ss in (-1.0, 1.0):
            make_limb_tube(gbm, [
                (Vector((cx + ss * 0.046, 0.036, 0.064)), 0.0055, 0.0038),
                (Vector((cx + ss * 0.049, -0.032, 0.048)), 0.0065, 0.0038),
                (Vector((cx + ss * 0.047, -0.105, 0.040)), 0.0055, 0.0038),
            ], segs=8, side_vec=Vector((0, 0, 1)))
            make_limb_tube(gbm, [
                (Vector((cx + ss * 0.048, -0.015, 0.072)), 0.0050, 0.0036),
                (Vector((cx + ss * 0.048, -0.065, 0.042)), 0.0050, 0.0036),
            ], segs=8, side_vec=Vector((0, 0, 1)))
        for px, py in [(-0.026, -0.115), (0.026, -0.115), (-0.030, -0.148), (0.000, -0.155), (0.030, -0.148), (0.000, -0.178)]:
            bmesh.ops.create_cone(gbm, cap_ends=True, cap_tris=True, segments=6, radius1=0.0045, radius2=0.001, depth=0.012,
                                  matrix=Matrix.Translation(Vector((cx + px, py, 0.004))) @ Matrix.Rotation(math.pi, 4, "X"))
        objs.append(link_obj(f"Kit_SpikeGold_{side}", gbm, mat_gold, smooth=True))

        lbm = bmesh.new()
        for lz, ly in ((0.088, -0.042), (0.082, -0.060), (0.074, -0.078), (0.066, -0.095)):
            make_limb_tube(lbm, [
                (Vector((cx - 0.022, ly, lz - 0.004)), 0.0032, 0.0022),
                (Vector((cx, ly - 0.003, lz + 0.004)), 0.0032, 0.0022),
                (Vector((cx + 0.022, ly, lz - 0.004)), 0.0032, 0.0022),
            ], segs=6, side_vec=Vector((0, 1, 0)))
        objs.append(link_obj(f"Kit_SpikeLaces_{side}", lbm, mat_white, smooth=True))
    return objs


def setup_studio_and_render():
    scene = bpy.context.scene
    world = scene.world or bpy.data.worlds.new("Ref3Studio")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.10, 0.12, 0.15, 1.0)
        bg.inputs["Strength"].default_value = 0.72

    fm = bpy.data.meshes.new("StudioFloorMesh")
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=5.0)
    bm.to_mesh(fm)
    bm.free()
    floor = bpy.data.objects.new("StudioFloor", fm)
    floor.data.materials.append(make_pbr_mat("Mat_StudioFloor", (0.20, 0.23, 0.27), roughness=0.76))
    scene.collection.objects.link(floor)

    for ln, energy, rot, col in [
        ("KeyLight", 3.8, (0.98, 0.0, 0.62), (1.0, 0.94, 0.87)),
        ("FillLight", 1.8, (1.08, 0.0, -1.95), (0.80, 0.89, 1.0)),
        ("RimLight", 2.6, (0.72, 0.0, 2.85), (1.0, 0.97, 0.92)),
    ]:
        ld = bpy.data.lights.new(ln, "SUN")
        ld.energy = energy
        ld.color = col
        lo = bpy.data.objects.new(ln, ld)
        lo.rotation_euler = rot
        scene.collection.objects.link(lo)

    cd = bpy.data.cameras.new("Ref3Cam")
    cam = bpy.data.objects.new("Ref3Cam", cd)
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 640
    scene.render.resolution_y = 640
    scene.eevee.taa_render_samples = 24
    try:
        scene.view_settings.view_transform = "Standard"
    except Exception:
        pass

    os.makedirs(QA_DIR, exist_ok=True)
    shots = [
        ("ref3_v3_hero_3q", (1.35, -3.15, 1.08), (0.0, 0.0, 0.93), 48),
        ("ref3_v3_face", (0.26, -0.74, 1.70), (0.0, -0.02, 1.675), 56),
        ("ref3_v3_front", (0.0, -3.45, 1.02), (0.0, 0.0, 0.93), 48),
        ("ref3_v3_back", (-1.15, 3.05, 1.15), (0.0, 0.0, 0.96), 46),
    ]
    paths = []
    for tag, pos, tgt, lens in shots:
        cam.location = Vector(pos)
        cam.rotation_euler = (Vector(tgt) - cam.location).to_track_quat("-Z", "Y").to_euler()
        cam.data.lens = lens
        fp = os.path.join(QA_DIR, f"{tag}.png")
        scene.render.filepath = fp
        bpy.ops.render.render(write_still=True)
        paths.append(fp)
    return paths


def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for m in list(bpy.data.meshes):
        bpy.data.meshes.remove(m, do_unlink=True)
    for l in list(bpy.data.lights):
        bpy.data.lights.remove(l, do_unlink=True)
    for c in list(bpy.data.cameras):
        bpy.data.cameras.remove(c, do_unlink=True)


def run():
    clear_scene()
    mat_skin = make_pbr_mat(
        "Mat_Skin", (0.62, 0.38, 0.24), roughness=0.58, spec=0.28,
        normal_file="skin_nrm.png", normal_strength=0.14,
        rough_file="skin_rough.png", uv_scale=(2.2, 2.2, 2.2),
        subsurface=0.14,
    )
    mat_lip = make_pbr_mat("Mat_Lip", (0.48, 0.24, 0.19), roughness=0.48, spec=0.35, subsurface=0.18)
    mat_hair = make_pbr_mat(
        "Mat_Hair", (0.075, 0.045, 0.028), roughness=0.56, spec=0.30,
        normal_file="hair_nrm.png", normal_strength=0.16,
        uv_scale=(2.2, 2.2, 2.2),
    )
    mat_eye = make_pbr_mat("Mat_Eye", (1.0, 1.0, 1.0), roughness=0.06, base_tex="eye_iris.png", coat=0.9)
    mat_blue = make_pbr_mat(
        "Mat_Jersey_Primary", (0.06, 0.21, 0.62), roughness=0.62, spec=0.32,
        normal_file="mesh_jersey_nrm.png", normal_strength=0.42, uv_scale=(3.2, 3.2, 3.2),
    )
    mat_gold = make_pbr_mat(
        "Mat_Jersey_Accent", (0.72, 0.56, 0.20), roughness=0.42, metallic=0.22,
        normal_file="mesh_jersey_nrm.png", normal_strength=0.22, uv_scale=(3.0, 3.0, 3.0),
    )
    mat_navy = make_pbr_mat(
        "Mat_Trousers", (0.045, 0.065, 0.135), roughness=0.68, spec=0.28,
        normal_file="fabric_folds_nrm.png", normal_strength=0.34, uv_scale=(2.8, 2.8, 2.8),
    )
    mat_bib = make_pbr_mat("Mat_Bib_204", (1.0, 1.0, 1.0), roughness=0.76, base_tex="bib_204.png")
    mat_wb = make_pbr_mat(
        "Mat_Wristband", (0.05, 0.17, 0.54), roughness=0.88,
        normal_file="wristband_nrm.png", normal_strength=0.65, uv_scale=(2.0, 2.0, 2.0),
    )
    mat_white = make_pbr_mat("Mat_Shoes", (0.90, 0.90, 0.89), roughness=0.44, spec=0.42)
    mat_sole = make_pbr_mat("Mat_Shoe_Sole", (0.74, 0.58, 0.20), roughness=0.36, metallic=0.38)
    mat_pin = make_pbr_mat("Mat_Pin_Steel", (0.76, 0.78, 0.82), roughness=0.22, metallic=0.92)

    build_anatomical_body(mat_skin)
    build_hands(mat_skin)
    build_hero_head(mat_skin, mat_hair, mat_eye, mat_lip)
    build_singlet(mat_blue, mat_gold)
    build_bib_204(mat_bib, mat_pin)
    build_split_shorts(mat_navy, mat_gold)
    build_left_wristband(mat_wb, mat_gold)
    build_socks_and_spikes(mat_white, mat_gold, mat_sole)

    paths = setup_studio_and_render()
    os.makedirs(os.path.dirname(OUT_BLEND), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)

    total_verts = sum(len(o.data.vertices) for o in bpy.data.objects if o.type == "MESH" and o.name != "StudioFloor")
    total_faces = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH" and o.name != "StudioFloor")
    return {"verts": total_verts, "faces": total_faces, "blend": OUT_BLEND, "qa_shots": paths}


if __name__ == "__main__":
    print(run())
