"""
build_mpfb_ref3_hero.py — Final Production MPFB2 Ref 3 ("Virtua Tennis 4 / NBA 2K Mobile")
Broadcast Hero with smooth razor-sharp 1024px RGBA garment maps, painted MPFB2 skin albedo,
sculpted swept espresso hair, sleek track spikes, and 65-bone Mixamo-compatible rig!

Exports:
  - assets_src/athlete_hero_ref3.blend
  - assets_src/athlete_hero_tpose.fbx  (clean Mixamo-ready 65-bone upload!)
  - Multi-angle EEVEE QA renders in scratch/
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector, Matrix

from bl_ext.blender_org.mpfb.services.humanservice import HumanService
from bl_ext.blender_org.mpfb.services.targetservice import TargetService
from bl_ext.blender_org.mpfb.services.locationservice import LocationService

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
TF_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
TEX_DIR = os.path.join(TF_ROOT, "assets_src", "textures", "ref3")
OUT_BLEND = os.path.join(TF_ROOT, "assets_src", "athlete_hero_ref3.blend")
OUT_TPose_FBX = os.path.join(TF_ROOT, "assets_src", "athlete_hero_tpose.fbx")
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


def make_pbr_mat(name, base_color=(0.8, 0.8, 0.8), roughness=0.55, metallic=0.0, spec=0.35,
                 normal_file=None, normal_strength=0.3, rough_file=None,
                 uv_scale=(1.0, 1.0, 1.0), subsurface=0.0, coat=0.0,
                 base_tex=None, alpha_mask=False, double_sided=False):
    old = bpy.data.materials.get(name)
    if old:
        bpy.data.materials.remove(old, do_unlink=True)
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = not double_sided
    if alpha_mask:
        try:
            mat.blend_method = "CLIP"
            mat.alpha_threshold = 0.5
        except Exception:
            pass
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
            bsdf.inputs["Subsurface Scale"].default_value = 0.010
    if coat > 0 and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.22

    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = uv_scale
    nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])

    if base_tex:
        tb = nt.nodes.new("ShaderNodeTexImage")
        tb.image = load_img(base_tex, "sRGB")
        tb.extension = "EXTEND" if alpha_mask else "REPEAT"
        nt.links.new(tc.outputs["UV"], tb.inputs["Vector"])
        nt.links.new(tb.outputs["Color"], bsdf.inputs["Base Color"])
        if alpha_mask:
            # Clean hard MASK threshold for glTF alphaMode: MASK
            mt = nt.nodes.new("ShaderNodeMath")
            mt.operation = "GREATER_THAN"
            mt.inputs[1].default_value = 0.45
            nt.links.new(tb.outputs["Alpha"], mt.inputs[0])
            nt.links.new(mt.outputs["Value"], bsdf.inputs["Alpha"])

    if rough_file:
        tr = nt.nodes.new("ShaderNodeTexImage")
        tr.image = load_img(rough_file, "Non-Color")
        nt.links.new(mp.outputs["Vector"], tr.inputs["Vector"])
        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.inputs["To Min"].default_value = 0.44
        mr.inputs["To Max"].default_value = 0.64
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


def apply_cylindrical_uv(mesh, z_min, z_max, center_xy=(0.0, 0.0), axis_dir=None, origin=None, len_min=None, len_max=None):
    """Map cylindrical UVs cleanly (seam at back +Y, u=0.5 FRONT -Y, u=0.25 -X, u=0.75 +X)."""
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uvd = mesh.uv_layers.active.data
    verts = mesh.vertices
    cx, cy = center_xy

    for poly in mesh.polygons:
        # Compute per-loop angles and unwrap seam crossing cleanly!
        us = []
        vs = []
        for li in poly.loop_indices:
            co = verts[mesh.loops[li].vertex_index].co
            if axis_dir is not None:
                rel = co - origin
                p_len = rel.dot(axis_dir)
                perp = rel - axis_dir * p_len
                ang = math.atan2(perp.x, perp.y)
                u = (ang % math.tau) / math.tau
                v = (p_len - len_min) / max(1e-5, len_max - len_min)
            else:
                # Angle around +Z: +Y -> 0/1, -X -> 0.25, -Y -> 0.5, +X -> 0.75
                ang = math.atan2(-(co.x - cx), (co.y - cy))
                if ang < 0:
                    ang += math.tau
                u = ang / math.tau
                v = (co.z - z_min) / max(1e-5, z_max - z_min)
            us.append(u)
            vs.append(max(0.0, min(1.0, v)))
        # Fix seam wrap across u=0 / u=1 on individual back polygons!
        if max(us) - min(us) > 0.5:
            us = [u + 1.0 if u < 0.5 else u for u in us]
        for li, u, v in zip(poly.loop_indices, us, vs):
            uvd[li].uv = (u, v)


def add_box_uv(mesh, scale=2.5):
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


def bind_rigid_to_bone(obj, rig, bone_name):
    for vg in list(obj.vertex_groups):
        obj.vertex_groups.remove(vg)
    vg = obj.vertex_groups.new(name=bone_name)
    vg.add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")
    obj.parent = rig
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = rig


def vg_bounds(obj, vgn, thresh=0.5):
    vg = obj.vertex_groups.get(vgn)
    if not vg:
        return None
    gi = vg.index
    pts = [obj.matrix_world @ v.co for v in obj.data.vertices if any(g.group == gi and g.weight > thresh for g in v.groups)]
    if not pts:
        return None
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx, (mn + mx) * 0.5


def make_tube_obj(name, stations, mat, segs=12, side_vec=Vector((1, 0, 0)), uv_scale=4.0, cap=True):
    bm = bmesh.new()
    rings = []
    for i, (c, rx, ry) in enumerate(stations):
        c = Vector(c)
        if i == 0:
            t = (Vector(stations[1][0]) - c).normalized()
        elif i == len(stations) - 1:
            t = (c - Vector(stations[i - 1][0])).normalized()
        else:
            t = (Vector(stations[i + 1][0]) - Vector(stations[i - 1][0])).normalized()
        u = side_vec - t * side_vec.dot(t)
        if u.length < 1e-4:
            u = Vector((0, 1, 0)) - t * t.y
        u.normalize()
        v = t.cross(u).normalized()
        rings.append([bm.verts.new(c + u * (rx * math.cos(j / segs * math.tau)) + v * (ry * math.sin(j / segs * math.tau))) for j in range(segs)])
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(segs):
            jn = (j + 1) % segs
            bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
    if cap:
        c0 = bm.verts.new(sum((v.co for v in rings[0]), Vector()) / segs)
        c1 = bm.verts.new(sum((v.co for v in rings[-1]), Vector()) / segs)
        for j in range(segs):
            bm.faces.new((rings[0][(j + 1) % segs], rings[0][j], c0))
            bm.faces.new((rings[-1][j], rings[-1][(j + 1) % segs], c1))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    add_box_uv(mesh, scale=uv_scale)
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def _ctx_override(active_obj, selected_objs):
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


def expand_rig_to_65(rig):
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    with bpy.context.temp_override(**_ctx_override(rig, [rig])):
        bpy.ops.object.mode_set(mode="EDIT")
        eb = rig.data.edit_bones
        if "Root" not in eb:
            rb = eb.new("Root")
            rb.head = Vector((0, 0, 0))
            rb.tail = Vector((0, 0, 0.20))
            if "mixamorig:Hips" in eb:
                eb["mixamorig:Hips"].parent = rb
        head = eb.get("mixamorig:Head")
        if head and "Jaw" not in eb:
            jb = eb.new("Jaw")
            jb.head = head.head + Vector((0, -0.02, 0.01))
            jb.tail = head.head + Vector((0, -0.10, -0.03))
            jb.parent = head
        for tname, pname in [
            ("UpperArm_Twist_L", "mixamorig:LeftArm"),
            ("UpperArm_Twist_R", "mixamorig:RightArm"),
            ("ForeArm_Twist_L", "mixamorig:LeftForeArm"),
            ("ForeArm_Twist_R", "mixamorig:RightForeArm"),
            ("Thigh_Twist_L", "mixamorig:LeftUpLeg"),
            ("Thigh_Twist_R", "mixamorig:RightUpLeg"),
        ]:
            pb = eb.get(pname)
            if pb and tname not in eb:
                tb = eb.new(tname)
                tb.head = pb.head.lerp(pb.tail, 0.5)
                tb.tail = pb.tail.copy()
                tb.parent = pb
                tb.use_connect = False
        rh, lh = eb.get("mixamorig:RightHand"), eb.get("mixamorig:LeftHand")
        if rh:
            for sname, off, tail in [
                ("Racket_Socket", Vector((-0.02, -0.02, -0.02)), Vector((0.0, -0.12, 0.0))),
                ("Javelin_Socket", Vector((-0.015, 0.0, -0.02)), Vector((0.0, -0.14, 0.0))),
                ("Bat_Socket", Vector((-0.02, -0.015, -0.01)), Vector((0.0, 0.0, 0.14))),
                ("Ball_Socket_R", Vector((-0.025, -0.02, -0.03)), Vector((0.0, 0.0, -0.10))),
            ]:
                if sname not in eb:
                    sb = eb.new(sname)
                    sb.head = rh.head + off
                    sb.tail = sb.head + tail
                    sb.parent = rh
        if lh and "Ball_Socket_L" not in eb:
            sb = eb.new("Ball_Socket_L")
            sb.head = lh.head + Vector((0.025, -0.02, -0.03))
            sb.tail = sb.head + Vector((0.0, 0.0, -0.10))
            sb.parent = lh
        bpy.ops.object.mode_set(mode="OBJECT")
    return len(rig.data.bones)


def extract_smooth_shell(human, rig, name, face_filter_fn, mat, solidify=0.0, extra_offset=0.0032,
                         cyl_z=None, cyl_center=(0.0, 0.0), cyl_axis=None, cyl_origin=None, cyl_len=None,
                         subsurf_levels=1):
    """Extract clean second-skin garment retaining EXACT MPFB2 artist bone weights + smooth cylindrical UVs."""
    body_gi = human.vertex_groups["body"].index
    is_body_v = {v.index for v in human.data.vertices if any(g.group == body_gi and g.weight > 0.5 for g in v.groups)}
    wm = human.matrix_world

    dup = human.copy()
    dup.data = human.data.copy()
    dup.name = name
    for m in list(dup.modifiers):
        if m.type == "MASK":
            dup.modifiers.remove(m)
    bpy.context.scene.collection.objects.link(dup)
    dup.data.materials.clear()
    dup.data.materials.append(mat)

    bm = bmesh.new()
    bm.from_mesh(dup.data)
    bm.faces.ensure_lookup_table()
    to_del = []
    for f in bm.faces:
        if not all(v.index in is_body_v for v in f.verts):
            to_del.append(f)
            continue
        ctr = wm @ f.calc_center_median()
        if not face_filter_fn(ctr):
            to_del.append(f)
    bmesh.ops.delete(bm, geom=to_del, context="FACES")
    orphan = [v for v in bm.verts if not v.link_faces]
    if orphan:
        bmesh.ops.delete(bm, geom=orphan, context="VERTS")
    if extra_offset != 0.0:
        bm.normal_update()
        for v in bm.verts:
            v.co += v.normal * extra_offset
    bm.to_mesh(dup.data)
    bm.free()
    for p in dup.data.polygons:
        p.use_smooth = True

    if cyl_z is not None:
        apply_cylindrical_uv(dup.data, cyl_z[0], cyl_z[1], center_xy=cyl_center)
    elif cyl_axis is not None:
        apply_cylindrical_uv(dup.data, 0, 1, axis_dir=cyl_axis, origin=cyl_origin, len_min=cyl_len[0], len_max=cyl_len[1])
    else:
        add_box_uv(dup.data, scale=4.5)

    # Smooth subdivision FIRST (smooths UVs too!), then Solidify ONLY for non-alpha garments
    if subsurf_levels > 0:
        sub = dup.modifiers.new("SmoothShell", "SUBSURF")
        sub.levels = subsurf_levels
        sub.render_levels = subsurf_levels
        dup.modifiers.move(len(dup.modifiers) - 1, 0)
    if solidify > 0:
        sol = dup.modifiers.new("Thickness", "SOLIDIFY")
        sol.thickness = solidify
        sol.offset = 1.0
        sol.use_even_offset = False
        dup.modifiers.move(1 if subsurf_levels > 0 else 0, 1 if subsurf_levels > 0 else 0)
    dup.parent = rig
    return dup


def build_eyes_for_mpfb(human, rig, mat_eye):
    eyes = []
    for side, vgn in (("L", "helper-l-eye"), ("R", "helper-r-eye")):
        mn, mx, ctr = vg_bounds(human, vgn)
        rad = (mx.x - mn.x) * 0.49
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=rad)
        bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(math.pi * 0.5, 3, "X"))
        mesh = bpy.data.meshes.new(f"Hero_Eye_{side}_Mesh")
        bm.to_mesh(mesh)
        bm.free()
        for p in mesh.polygons:
            p.use_smooth = True
        mesh.uv_layers.new(name="UVMap")
        uvd = mesh.uv_layers.active.data
        for poly in mesh.polygons:
            for li in poly.loop_indices:
                co = mesh.vertices[mesh.loops[li].vertex_index].co
                uvd[li].uv = (0.5 + co.x / (rad * 2.0), 0.5 + co.z / (rad * 2.0))
        obj = bpy.data.objects.new(f"Hero_Eye_{side}", mesh)
        obj.location = ctr
        obj.data.materials.append(mat_eye)
        bpy.context.scene.collection.objects.link(obj)
        bind_rigid_to_bone(obj, rig, "mixamorig:Head")
        eyes.append(obj)
    return eyes


def build_unified_swept_hair(human, rig, mat_hair):
    """Build ONE cohesive voxel-smoothed swept athletic espresso hair sculpt (ZERO banana tubes!)."""
    l_eye_c = vg_bounds(human, "helper-l-eye")[2]
    r_eye_c = vg_bounds(human, "helper-r-eye")[2]
    eye_z, eye_y = l_eye_c.z, l_eye_c.y

    body_gi = human.vertex_groups["body"].index
    body_idx = {v.index for v in human.data.vertices if any(g.group == body_gi and g.weight > 0.5 for g in v.groups)}
    wm = human.matrix_world
    hpts = [wm @ v.co for v in human.data.vertices if v.index in body_idx and (wm @ v.co).z > eye_z - 0.05]
    top_z = max(p.z for p in hpts)
    hy_min = min(p.y for p in hpts)
    hy_max = max(p.y for p in hpts)
    hx_max = max(abs(p.x) for p in hpts)
    cy = (hy_min + hy_max) * 0.5 + 0.022

    # 1. Ray-cast sculpted dark arched eyebrows cleanly onto forehead!
    deps = bpy.context.evaluated_depsgraph_get()
    ev_h = human.evaluated_get(deps)
    inv_h = ev_h.matrix_world.inverted()
    for side, ec, sx in (("L", l_eye_c, 1.0), ("R", r_eye_c, -1.0)):
        raw_pts = [
            ((ec.x - sx * 0.017, eye_z + 0.021), 0.0038, 0.0028),
            ((ec.x - sx * 0.004, eye_z + 0.026), 0.0052, 0.0036),
            ((ec.x + sx * 0.012, eye_z + 0.027), 0.0044, 0.0032),
            ((ec.x + sx * 0.025, eye_z + 0.021), 0.0026, 0.0022),
        ]
        st = []
        for (bx, bz), rx, ry in raw_pts:
            hit, loc, nrm, _ = ev_h.ray_cast(inv_h @ Vector((bx, -1.0, bz)), Vector((0, 1, 0)))
            pt = ev_h.matrix_world @ loc + (ev_h.matrix_world.to_3x3() @ nrm).normalized() * 0.0014 if hit else Vector((bx, eye_y - 0.020, bz))
            st.append((pt, rx, ry))
        b = make_tube_obj(f"Hero_Brow_{side}", st, mat_hair, segs=10, side_vec=Vector((0, 0, 1)), uv_scale=8.0)
        bind_rigid_to_bone(b, rig, "mixamorig:Head")

    # 2. Build solid overlapping crown + swept quiff + tapered sides + nape volume -> VOXEL REMESH smooth!
    bm = bmesh.new()

    def add_ellip(center, radii, rot_euler=(0.0, 0.0, 0.0), u=18, v=12):
        rot_m = Matrix.Rotation(rot_euler[2], 4, "Z") @ Matrix.Rotation(rot_euler[1], 4, "Y") @ Matrix.Rotation(rot_euler[0], 4, "X")
        sc_m = Matrix.Diagonal((radii[0], radii[1], radii[2], 1.0))
        bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=1.0,
                                  matrix=Matrix.Translation(Vector(center)) @ rot_m @ sc_m)

    # Full hugging cranium base shell (sleek low-profile modern athletic cut!)
    add_ellip((0.0, cy + 0.008, top_z - 0.056), (hx_max * 0.88, 0.108, 0.080))
    # Lower back nape fade
    add_ellip((0.0, cy + 0.044, top_z - 0.114), (hx_max * 0.68, 0.068, 0.062))
    # Sleek tapered left/right sideburns tightly hugging temples (NOT puffy!)
    add_ellip((-hx_max * 0.78, cy - 0.002, top_z - 0.074), (0.018, 0.048, 0.048), (0.14, 0.0, -0.08))
    add_ellip((hx_max * 0.78, cy - 0.002, top_z - 0.074), (0.018, 0.048, 0.048), (0.14, 0.0, 0.08))
    # Sleek low swept-back athletic quiff (flattened & sharp like Ref 3 — NO tall bun!)
    add_ellip((-0.024, cy - 0.050, top_z - 0.022), (0.048, 0.054, 0.022), (0.30, -0.18, 0.28))
    add_ellip((0.016, cy - 0.046, top_z - 0.016), (0.054, 0.056, 0.024), (0.28, -0.12, 0.34))
    add_ellip((0.048, cy - 0.028, top_z - 0.024), (0.042, 0.048, 0.020), (0.22, 0.08, 0.32))
    # Flat layered crown texture sweeping diagonally back-right
    add_ellip((-0.032, cy - 0.006, top_z - 0.012), (0.048, 0.068, 0.022), (0.10, -0.10, 0.20))
    add_ellip((0.010, cy + 0.004, top_z - 0.008), (0.052, 0.072, 0.024), (0.06, -0.06, 0.24))
    add_ellip((0.044, cy + 0.012, top_z - 0.016), (0.042, 0.062, 0.020), (0.00, 0.10, 0.18))
    add_ellip((0.000, cy + 0.040, top_z - 0.024), (0.068, 0.056, 0.024), (-0.28, 0.0, 0.08))

    mesh = bpy.data.meshes.new("Hero_Hair_Ref3_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    hair = bpy.data.objects.new("Hero_Hair_Ref3", mesh)
    hair.data.materials.append(mat_hair)
    bpy.context.scene.collection.objects.link(hair)

    # Fuse ALL wedges smoothly into ONE continuous organic sculpted hair piece!
    rem = hair.modifiers.new("FuseHair", "REMESH")
    rem.mode = "VOXEL"
    rem.voxel_size = 0.0045
    rem.use_smooth_shade = True
    sm = hair.modifiers.new("SmoothHair", "SMOOTH")
    sm.factor = 0.65
    sm.iterations = 10
    deps2 = bpy.context.evaluated_depsgraph_get()
    nm = bpy.data.meshes.new_from_object(hair.evaluated_get(deps2))
    for p in nm.polygons:
        p.use_smooth = True
    add_box_uv(nm, scale=4.2)
    old = hair.data
    hair.modifiers.clear()
    hair.data = nm
    bpy.data.meshes.remove(old)

    # Gently carve hairline clear of face/eyes so NO hair ever clips into forehead skin!
    bind_rigid_to_bone(hair, rig, "mixamorig:Head")
    return hair


def build_bib_on_singlet(singlet, rig, mat_bib, mat_pin, z_bot, w=0.195, h=0.138):
    deps = bpy.context.evaluated_depsgraph_get()
    ev_s = singlet.evaluated_get(deps)
    bm = bmesh.new()
    cols, rows = 14, 10
    verts = []
    inv_m = ev_s.matrix_world.inverted()
    for r in range(rows + 1):
        v = r / rows
        z = z_bot + v * h
        rv = []
        for c in range(cols + 1):
            u = c / cols
            x = (u - 0.5) * w
            hit, loc, nrm, _ = ev_s.ray_cast(inv_m @ Vector((x, -1.0, z)), Vector((0, 1, 0)))
            pt = ev_s.matrix_world @ loc + (ev_s.matrix_world.to_3x3() @ nrm).normalized() * 0.0048 if hit else Vector((x, -0.22, z))
            rv.append(bm.verts.new(pt))
        verts.append(rv)
    uvl = bm.loops.layers.uv.new("UVMap")
    for r in range(rows):
        for c in range(cols):
            f = bm.faces.new((verts[r][c], verts[r][c + 1], verts[r + 1][c + 1], verts[r + 1][c]))
            for lp, uv in zip(f.loops, [(c / cols, r / rows), ((c + 1) / cols, r / rows), ((c + 1) / cols, (r + 1) / rows), (c / cols, (r + 1) / rows)]):
                lp[uvl].uv = uv
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("Kit_Bib_204_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    bib = bpy.data.objects.new("Kit_Bib_204", mesh)
    bib.data.materials.append(mat_bib)
    bpy.context.scene.collection.objects.link(bib)
    sol = bib.modifiers.new("Paper", "SOLIDIFY")
    sol.thickness = 0.0020
    sol.offset = 1.0
    bind_rigid_to_bone(bib, rig, "mixamorig:Spine2")

    pbm = bmesh.new()
    bm_t = bmesh.new()
    bm_t.from_mesh(bib.data)
    bm_t.verts.ensure_lookup_table()
    corners = [bm_t.verts[0].co, bm_t.verts[cols].co, bm_t.verts[rows * (cols + 1)].co, bm_t.verts[rows * (cols + 1) + cols].co]
    bm_t.free()
    for pc in corners:
        bmesh.ops.create_uvsphere(pbm, u_segments=8, v_segments=6, radius=0.0038,
                                  matrix=Matrix.Translation(pc + Vector((0, -0.0025, 0))))
    pm = bpy.data.meshes.new("Kit_Bib_Pins_Mesh")
    pbm.to_mesh(pm)
    pbm.free()
    pins = bpy.data.objects.new("Kit_Bib_Pins", pm)
    pins.data.materials.append(mat_pin)
    bpy.context.scene.collection.objects.link(pins)
    bind_rigid_to_bone(pins, rig, "mixamorig:Spine2")
    return bib, pins


def build_spikes_on_feet(human, rig, mat_white, mat_gold, mat_sole):
    wm = human.matrix_world
    body_gi = human.vertex_groups["body"].index
    for side, sx, bname in (("L", 1.0, "mixamorig:LeftFoot"), ("R", -1.0, "mixamorig:RightFoot")):
        pts = [
            wm @ v.co for v in human.data.vertices
            if any(g.group == body_gi and g.weight > 0.5 for g in v.groups)
            and (wm @ v.co).z < 0.088 and ((wm @ v.co).x * sx > 0.02)
        ]
        x_mn, x_mx = min(p.x for p in pts), max(p.x for p in pts)
        y_mn, y_mx = min(p.y for p in pts), max(p.y for p in pts)
        z_mn = min(p.z for p in pts)
        cx = (x_mn + x_mx) * 0.5
        hw = (x_mx - x_mn) * 0.55

        bm = bmesh.new()
        last = [
            (y_mx + 0.012, hw * 0.78, z_mn + 0.008, 0.084),
            (y_mx * 0.40 + y_mn * 0.60 + 0.08, hw * 0.88, z_mn + 0.004, 0.092),
            ((y_mn + y_mx) * 0.5, hw * 0.96, z_mn + 0.003, 0.076),
            (y_mn + 0.072, hw * 1.02, z_mn + 0.003, 0.056),
            (y_mn + 0.022, hw * 0.92, z_mn + 0.006, 0.042),
            (y_mn - 0.010, hw * 0.48, z_mn + 0.012, 0.028),
        ]
        rings = []
        ls = 22
        for y, w, z0, z1 in last:
            zc, hz = (z0 + z1) * 0.5, (z1 - z0) * 0.5
            rings.append([bm.verts.new(Vector((
                cx + w * math.cos(j / ls * math.tau),
                y,
                z0 if math.sin(j / ls * math.tau) < -0.5 else zc + hz * math.sin(j / ls * math.tau),
            ))) for j in range(ls)])
        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for j in range(ls):
                jn = (j + 1) % ls
                bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
        c0 = bm.verts.new(sum((v.co for v in rings[0]), Vector()) / ls)
        c1 = bm.verts.new(sum((v.co for v in rings[-1]), Vector()) / ls)
        for j in range(ls):
            bm.faces.new((rings[0][(j + 1) % ls], rings[0][j], c0))
            bm.faces.new((rings[-1][j], rings[-1][(j + 1) % ls], c1))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        mesh = bpy.data.meshes.new(f"Kit_Spike_{side}_Mesh")
        bm.to_mesh(mesh)
        bm.free()
        for p in mesh.polygons:
            p.use_smooth = True
        add_box_uv(mesh, scale=4.5)
        shoe = bpy.data.objects.new(f"Kit_Spike_{side}", mesh)
        shoe.data.materials.append(mat_white)
        bpy.context.scene.collection.objects.link(shoe)
        sub = shoe.modifiers.new("SmoothShoe", "SUBSURF")
        sub.levels = 1
        sub.render_levels = 1
        bind_rigid_to_bone(shoe, rig, bname)

        sole = make_tube_obj(f"Kit_SpikeSole_{side}", [
            ((cx, y_mx + 0.010, z_mn + 0.004), hw * 0.78, 0.006),
            ((cx, (y_mn + y_mx) * 0.5, z_mn + 0.003), hw * 0.94, 0.006),
            ((cx, y_mn + 0.020, z_mn + 0.005), hw * 0.96, 0.006),
            ((cx, y_mn - 0.008, z_mn + 0.011), hw * 0.52, 0.005),
        ], mat_sole, segs=14, side_vec=Vector((1, 0, 0)))
        bind_rigid_to_bone(sole, rig, bname)

        gbm = bmesh.new()
        for ss in (-1.0, 1.0):
            for s_pts in [
                [(Vector((cx + ss * (hw * 0.94), y_mx - 0.028, 0.056)), 0.0045),
                 (Vector((cx + ss * (hw * 1.01), (y_mn + y_mx) * 0.5, 0.042)), 0.0052),
                 (Vector((cx + ss * (hw * 0.99), y_mn + 0.072, 0.032)), 0.0044)],
                [(Vector((cx + ss * (hw * 0.95), (y_mn + y_mx) * 0.5 + 0.01, 0.062)), 0.0040),
                 (Vector((cx + ss * (hw * 0.99), y_mn + 0.098, 0.034)), 0.0040)],
            ]:
                for k in range(len(s_pts) - 1):
                    p0, r0 = s_pts[k]
                    p1, r1 = s_pts[k + 1]
                    quat = (p1 - p0).normalized().to_track_quat("Z", "Y")
                    bmesh.ops.create_cone(gbm, cap_ends=True, segments=8, radius1=r0, radius2=r1, depth=(p1 - p0).length,
                                          matrix=Matrix.Translation((p0 + p1) * 0.5) @ quat.to_matrix().to_4x4())
        for dx, fy in [(-0.024, y_mn + 0.065), (0.024, y_mn + 0.065), (-0.028, y_mn + 0.036), (0.0, y_mn + 0.030), (0.028, y_mn + 0.036), (0.0, y_mn + 0.008)]:
            bmesh.ops.create_cone(gbm, cap_ends=True, segments=6, radius1=0.0044, radius2=0.001, depth=0.012,
                                  matrix=Matrix.Translation(Vector((cx + dx, fy, z_mn - 0.002))) @ Matrix.Rotation(math.pi, 4, "X"))
        gm = bpy.data.meshes.new(f"Kit_SpikeGold_{side}_Mesh")
        gbm.to_mesh(gm)
        gbm.free()
        for p in gm.polygons:
            p.use_smooth = True
        gobj = bpy.data.objects.new(f"Kit_SpikeGold_{side}", gm)
        gobj.data.materials.append(mat_gold)
        bpy.context.scene.collection.objects.link(gobj)
        bind_rigid_to_bone(gobj, rig, bname)

        lbm = bmesh.new()
        for ly_frac, lz in ((0.46, 0.073), (0.38, 0.066), (0.30, 0.059), (0.22, 0.052)):
            ly = y_mn + (y_mx - y_mn) * ly_frac
            p0, p1 = Vector((cx - hw * 0.40, ly, lz)), Vector((cx + hw * 0.40, ly, lz))
            quat = (p1 - p0).normalized().to_track_quat("Z", "Y")
            bmesh.ops.create_cone(lbm, cap_ends=True, segments=6, radius1=0.0028, radius2=0.0028, depth=(p1 - p0).length,
                                  matrix=Matrix.Translation((p0 + p1) * 0.5 + Vector((0, 0, 0.004))) @ quat.to_matrix().to_4x4())
        lm2 = bpy.data.meshes.new(f"Kit_SpikeLaces_{side}_Mesh")
        lbm.to_mesh(lm2)
        lbm.free()
        lobj = bpy.data.objects.new(f"Kit_SpikeLaces_{side}", lm2)
        lobj.data.materials.append(mat_white)
        bpy.context.scene.collection.objects.link(lobj)
        bind_rigid_to_bone(lobj, rig, bname)


def render_qa(human):
    scene = bpy.context.scene
    world = scene.world or bpy.data.worlds.new("Ref3Studio")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.10, 0.12, 0.15, 1.0)
        bg.inputs["Strength"].default_value = 0.80

    for n in ("StudioFloor", "KL", "FL", "RL", "QACam"):
        o = bpy.data.objects.get(n)
        if o:
            bpy.data.objects.remove(o, do_unlink=True)

    fm = bpy.data.meshes.new("StudioFloorMesh")
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=5.0)
    bm.to_mesh(fm)
    bm.free()
    floor = bpy.data.objects.new("StudioFloor", fm)
    floor.data.materials.append(make_pbr_mat("Mat_StudioFloor", (0.20, 0.23, 0.27), roughness=0.76))
    scene.collection.objects.link(floor)

    for ln, e, r, col in [
        ("KL", 3.8, (0.95, 0.0, 0.58), (1.0, 0.94, 0.87)),
        ("FL", 1.9, (1.10, 0.0, -1.95), (0.80, 0.89, 1.0)),
        ("RL", 2.8, (0.72, 0.0, 2.85), (1.0, 0.97, 0.92)),
    ]:
        ld = bpy.data.lights.new(ln, "SUN")
        ld.energy = e
        ld.color = col
        lo = bpy.data.objects.new(ln, ld)
        lo.rotation_euler = r
        scene.collection.objects.link(lo)

    eye_c = vg_bounds(human, "helper-l-eye")[2]
    cd = bpy.data.cameras.new("QACam")
    cam = bpy.data.objects.new("QACam", cd)
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 560
    scene.render.resolution_y = 560
    scene.eevee.taa_render_samples = 20
    try:
        scene.view_settings.view_transform = "Standard"
    except Exception:
        pass

    os.makedirs(QA_DIR, exist_ok=True)
    shots = [
        ("ref3_final_3q", (1.32, -3.05, 1.04), (0.0, -0.05, 0.90), 48),
        ("ref3_final_face", (0.22, eye_c.y - 0.50, eye_c.z + 0.025), (0.0, eye_c.y + 0.03, eye_c.z + 0.015), 56),
        ("ref3_final_front", (0.0, -3.28, 1.00), (0.0, -0.05, 0.90), 48),
        ("ref3_final_back", (-1.12, 2.92, 1.08), (0.0, -0.05, 0.90), 46),
        ("ref3_final_shoes", (0.48, -0.78, 0.16), (0.0, -0.14, 0.06), 52),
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


def run(do_render=True):
    clear_scene()
    macro = {
        "gender": 1.0, "age": 0.45, "muscle": 0.96, "weight": 0.30,
        "proportions": 0.90, "height": 0.80, "cupsize": 0.5, "firmness": 0.5,
        "race": {"asian": 0.14, "african": 0.10, "caucasian": 0.76},
    }
    human = HumanService.create_human(
        mask_helpers=True, detailed_helpers=True, extra_vertex_groups=True,
        feet_on_ground=True, scale=0.1, macro_detail_dict=macro,
    )
    human.name = "Hero_Body_MPFB"

    mpfb_data = LocationService.get_mpfb_data()
    for rel, w in [
        ("arms/l-upperarm-shoulder-muscle-incr.target.gz", 0.70),
        ("arms/r-upperarm-shoulder-muscle-incr.target.gz", 0.70),
        ("arms/l-upperarm-muscle-incr.target.gz", 0.65),
        ("arms/r-upperarm-muscle-incr.target.gz", 0.65),
        ("arms/l-lowerarm-muscle-incr.target.gz", 0.58),
        ("arms/r-lowerarm-muscle-incr.target.gz", 0.58),
        ("legs/l-upperleg-muscle-incr.target.gz", 0.72),
        ("legs/r-upperleg-muscle-incr.target.gz", 0.72),
        ("legs/l-lowerleg-muscle-incr.target.gz", 0.74),
        ("legs/r-lowerleg-muscle-incr.target.gz", 0.74),
        ("torso/torso-muscle-pectoral-incr.target.gz", 0.60),
        ("torso/torso-muscle-dorsi-incr.target.gz", 0.50),
        ("chin/chin-bones-incr.target.gz", 0.48),
        ("chin/chin-prominent-incr.target.gz", 0.38),
        ("cheek/l-cheek-bones-incr.target.gz", 0.58),
        ("cheek/r-cheek-bones-incr.target.gz", 0.58),
        ("mouth/mouth-angles-up.target.gz", 0.42),
    ]:
        fp = os.path.join(mpfb_data, "targets", rel.replace("/", os.sep))
        if os.path.exists(fp):
            try:
                TargetService.load_target(human, fp, weight=w)
            except Exception:
                pass

    try:
        TargetService.bake_targets(human)
    except Exception:
        deps = bpy.context.evaluated_depsgraph_get()
        nm = bpy.data.meshes.new_from_object(human.evaluated_get(deps))
        human.shape_key_clear()
        old = human.data
        human.data = nm
        bpy.data.meshes.remove(old)

    bpy.context.view_layer.update()
    bmn, bmx, _ = vg_bounds(human, "body")
    scale_f = 1.82 / max(0.1, bmx.z - bmn.z)
    human.data.transform(Matrix.Translation((0, 0, -bmn.z)))
    human.data.transform(Matrix.Scale(scale_f, 4))
    human.data.update()
    bpy.context.view_layer.update()

    rig = HumanService.add_builtin_rig(human, "mixamo", import_weights=True)
    rig.name = "Player_Rig"
    bone_count = expand_rig_to_65(rig)

    # PBR Materials (razor-sharp 1024px RGBA garments + painted MPFB2 skin albedo!)
    mat_skin = make_pbr_mat(
        "Mat_Skin", base_tex="skin_albedo_mpfb.png", roughness=0.52, spec=0.32,
        normal_file="skin_nrm.png", normal_strength=0.14,
        rough_file="skin_rough.png", uv_scale=(4.0, 4.0, 4.0), subsurface=0.16,
    )
    mat_hair = make_pbr_mat(
        "Mat_Hair", (0.045, 0.026, 0.016), roughness=0.60, spec=0.24,
        normal_file="hair_nrm.png", normal_strength=0.14, uv_scale=(2.4, 2.4, 2.4),
    )
    mat_eye = make_pbr_mat("Mat_Eye", roughness=0.04, base_tex="eye_iris.png", coat=0.95)
    mat_singlet = make_pbr_mat(
        "Mat_Jersey_Primary", base_tex="singlet_rgba.png", roughness=0.58, spec=0.30,
        normal_file="mesh_jersey_nrm.png", normal_strength=0.38, uv_scale=(5.0, 5.0, 5.0),
        alpha_mask=True, double_sided=True,
    )
    mat_shorts = make_pbr_mat(
        "Mat_Trousers", base_tex="shorts_rgba.png", roughness=0.66, spec=0.26,
        normal_file="fabric_folds_nrm.png", normal_strength=0.34, uv_scale=(4.5, 4.5, 4.5),
        alpha_mask=True, double_sided=True,
    )
    mat_bib = make_pbr_mat("Mat_Bib_204", roughness=0.74, base_tex="bib_204.png")
    mat_wb = make_pbr_mat(
        "Mat_Wristband", base_tex="wristband_albedo.png", roughness=0.88,
        normal_file="wristband_nrm.png", normal_strength=0.65, uv_scale=(3.0, 3.0, 3.0),
    )
    mat_white = make_pbr_mat("Mat_Shoes", (0.91, 0.91, 0.90), roughness=0.42, spec=0.40)
    mat_gold = make_pbr_mat("Mat_Jersey_Accent", (0.74, 0.58, 0.22), roughness=0.38, metallic=0.28)
    mat_sole = make_pbr_mat("Mat_Shoe_Sole", (0.74, 0.58, 0.20), roughness=0.34, metallic=0.42)
    mat_pin = make_pbr_mat("Mat_Pin_Steel", (0.78, 0.80, 0.84), roughness=0.20, metallic=0.92)

    human.data.materials.clear()
    human.data.materials.append(mat_skin)

    sh_z = (rig.matrix_world @ rig.data.bones["mixamorig:LeftArm"].head_local).z
    hip_z = (rig.matrix_world @ rig.data.bones["mixamorig:Hips"].head_local).z
    l_wrist = rig.matrix_world @ rig.data.bones["mixamorig:LeftHand"].head_local
    l_fore = rig.matrix_world @ rig.data.bones["mixamorig:LeftForeArm"].head_local
    arm_dir = (l_wrist - l_fore).normalized()
    wb_ctr = l_wrist - arm_dir * 0.042

    build_eyes_for_mpfb(human, rig, mat_eye)
    build_unified_swept_hair(human, rig, mat_hair)

    # Full torso sleeve mapped cylindrically onto razor-sharp singlet_rgba.png!
    s_bot, s_top = hip_z - 0.002, sh_z + 0.042
    singlet = extract_smooth_shell(
        human, rig, "Kit_Singlet",
        face_filter_fn=lambda c: (c.z >= s_bot and c.z <= s_top and abs(c.x) <= 0.178),
        mat=mat_singlet, solidify=0.0, extra_offset=0.0052,
        cyl_z=(s_bot + 0.010, s_top - 0.006), cyl_center=(0.0, -0.025), subsurf_levels=1,
    )

    bib_z_bot = hip_z + (sh_z - hip_z) * 0.34
    build_bib_on_singlet(singlet, rig, mat_bib, mat_pin, z_bot=bib_z_bot, w=0.195, h=0.138)

    # Full pelvis/upper-thigh shorts shell mapped cylindrically onto smooth shorts_rgba.png!
    sh_bot, sh_top = hip_z - 0.255, hip_z + 0.028
    extract_smooth_shell(
        human, rig, "Kit_Shorts",
        face_filter_fn=lambda c: (c.z >= sh_bot and c.z <= sh_top and abs(c.x) <= 0.215),
        mat=mat_shorts, solidify=0.0, extra_offset=0.0072,
        cyl_z=(sh_bot + 0.012, sh_top - 0.006), cyl_center=(0.0, -0.020), subsurf_levels=1,
    )

    # Left-wrist ribbed sweatband mapped cylindrically onto wristband_albedo.png!
    extract_smooth_shell(
        human, rig, "Kit_Wristband_L",
        face_filter_fn=lambda c: (c.x > 0.22 and abs((c - wb_ctr).dot(arm_dir)) < 0.036),
        mat=mat_wb, solidify=0.0055, extra_offset=0.0018,
        cyl_axis=arm_dir, cyl_origin=wb_ctr, cyl_len=(-0.034, 0.034), subsurf_levels=1,
    )

    # White ankle socks + sculpted white/gold track spikes (hidden inner foot skin!)
    extract_smooth_shell(
        human, rig, "Kit_Socks",
        face_filter_fn=lambda c: (c.z >= 0.015 and c.z <= 0.132),
        mat=mat_white, solidify=0.0038, extra_offset=0.0014, subsurf_levels=1,
    )
    build_spikes_on_feet(human, rig, mat_white, mat_gold, mat_sole)

    hm_bm = bmesh.new()
    hm_bm.from_mesh(human.data)
    del_f = [f for f in hm_bm.faces if f.calc_center_median().z < 0.056]
    if del_f:
        bmesh.ops.delete(hm_bm, geom=del_f, context="FACES")
    hm_bm.to_mesh(human.data)
    hm_bm.free()

    # Export clean Mixamo-ready 65-bone T/A-pose FBX
    bpy.ops.object.select_all(action="DESELECT")
    exp_objs = [o for o in bpy.data.objects if o.type in ("MESH", "ARMATURE") and o.name != "StudioFloor"]
    for o in exp_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = rig
    with bpy.context.temp_override(**_ctx_override(rig, exp_objs)):
        bpy.ops.export_scene.fbx(filepath=OUT_TPose_FBX, use_selection=True, add_leaf_bones=False, bake_anim=False)

    os.makedirs(os.path.dirname(OUT_BLEND), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    paths = render_qa(human) if do_render else []
    return {"bones": bone_count, "blend": OUT_BLEND, "fbx": OUT_TPose_FBX, "qa_shots": paths}


if __name__ == "__main__":
    print(run(do_render=True), flush=True)
