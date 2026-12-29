"""
rebuild_pbr_venues.py — Assigns unique glTF-native PBR materials (albedo + tangent normal map
+ roughness) with box UVs to tennis_court.glb, tennis_racket.glb, longjump_pit.glb, arena_ground.glb.
"""
import os
import bpy
import bmesh

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
TEX_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "assets_src", "textures"))
MOD_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "public", "assets", "models"))


def load_packed(filename, colorspace="sRGB"):
    path = os.path.join(TEX_DIR, filename)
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


def ensure_box_uvs(obj, scale=0.25):
    mesh = obj.data
    if not mesh or not hasattr(mesh, "polygons"):
        return
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.verify()
    sx, sy, sz = obj.scale
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * sx * scale, co.y * sy * scale
            elif ax >= ay:
                u, v = co.y * sy * scale, co.z * sz * scale
            else:
                u, v = co.x * sx * scale, co.z * sz * scale
            loop[uv_layer].uv = (u, v)
    bm.to_mesh(mesh)
    bm.free()


def make_pbr_mat(name, albedo=None, normal=None, rough=None, norm_strength=0.45, rough_val=0.78, metal=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = rough_val
    bsdf.inputs["Metallic"].default_value = metal
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    if albedo:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = load_packed(albedo, "sRGB")
        t.extension = "REPEAT"
        nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
    if rough:
        tr = nt.nodes.new("ShaderNodeTexImage")
        tr.image = load_packed(rough, "Non-Color")
        tr.extension = "REPEAT"
        nt.links.new(tr.outputs["Color"], bsdf.inputs["Roughness"])
    if normal:
        tn = nt.nodes.new("ShaderNodeTexImage")
        tn.image = load_packed(normal, "Non-Color")
        tn.extension = "REPEAT"
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = norm_strength
        nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for m in list(bpy.data.meshes):
        bpy.data.meshes.remove(m)
    for mat in list(bpy.data.materials):
        bpy.data.materials.remove(mat)


def upgrade_glb(glb_name, rules):
    clear_scene()
    path = os.path.join(MOD_DIR, glb_name)
    bpy.ops.import_scene.gltf(filepath=path)
    objs = [o for o in bpy.data.objects if o.type == "MESH"]
    for o in objs:
        for rule in rules:
            matcher, uv_scale, mat_name, cfg = rule
            if matcher(o.name):
                ensure_box_uvs(o, uv_scale)
                m = make_pbr_mat(mat_name, **cfg)
                o.data.materials.clear()
                o.data.materials.append(m)
                break
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
    )
    return os.path.getsize(path)


def is_even_stripe(name):
    if not name.startswith("TC_Stripe_"):
        return False
    try:
        return int(name.split("_")[-1]) % 2 == 0
    except Exception:
        return False


def is_odd_stripe(name):
    if not name.startswith("TC_Stripe_"):
        return False
    try:
        return int(name.split("_")[-1]) % 2 == 1
    except Exception:
        return False


def run():
    results = {}
    results["tennis_court.glb"] = upgrade_glb(
        "tennis_court.glb",
        [
            (is_even_stripe, 0.24, "PBR_Turf_Light", dict(albedo="turf_a_albedo.png", normal="turf_normal.png", norm_strength=0.35, rough_val=0.86)),
            (is_odd_stripe, 0.24, "PBR_Turf_Dark", dict(albedo="turf_b_albedo.png", normal="turf_normal.png", norm_strength=0.35, rough_val=0.86)),
            (lambda n: n.startswith("TC_ApronBase"), 0.20, "PBR_Turf_Apron", dict(albedo="turf_b_albedo.png", normal="turf_normal.png", norm_strength=0.30, rough_val=0.88)),
            (lambda n: n.startswith("TC_Curb"), 0.26, "PBR_Concrete_Curb", dict(albedo="concrete_albedo.png", normal="concrete_normal.png", norm_strength=0.40, rough_val=0.82)),
            (lambda n: n.startswith("TC_BenchSeat") or n.startswith("TC_BenchBack") or n.startswith("TC_UmpStep"), 0.55, "PBR_Wood_Warm", dict(albedo="wood_albedo.png", normal="wood_normal.png", norm_strength=0.40, rough_val=0.60)),
        ],
    )
    results["tennis_racket.glb"] = upgrade_glb(
        "tennis_racket.glb",
        [
            (lambda n: n.startswith("TR_HoopSmooth") or n.startswith("TR_Throat") or n.startswith("TR_Collar"), 3.6, "PBR_Carbon_Twill", dict(albedo="carbon_albedo.png", rough="carbon_rough.png", rough_val=0.28, metal=0.58)),
        ],
    )
    results["longjump_pit.glb"] = upgrade_glb(
        "longjump_pit.glb",
        [
            (lambda n: n.startswith("LJ_SandPit"), 0.22, "PBR_Sand_Raked", dict(albedo="sand_albedo.png", normal="sand_normal.png", norm_strength=0.55, rough_val=0.95)),
            (lambda n: n.startswith("LJ_Runway"), 0.25, "PBR_Track_Blue", dict(albedo="track_albedo.png", normal="track_normal.png", norm_strength=0.45, rough_val=0.72)),
            (lambda n: n.startswith("LJ_Apron") or n.startswith("LJ_PitWall") or n.startswith("LJ_PitBack") or n.startswith("LJ_RunCurb"), 0.20, "PBR_Concrete_LJ", dict(albedo="concrete_albedo.png", normal="concrete_normal.png", norm_strength=0.38, rough_val=0.84)),
        ],
    )
    results["arena_ground.glb"] = upgrade_glb(
        "arena_ground.glb",
        [
            (lambda n: n.startswith("AG_Concourse") or n.startswith("AG_EndConcourse") or n.startswith("AG_Curb") or n.startswith("AG_EndCurb"), 0.14, "PBR_Concrete_Ring", dict(albedo="concrete_albedo.png", normal="concrete_normal.png", norm_strength=0.35, rough_val=0.86)),
        ],
    )
    return results


if __name__ == "__main__":
    print("Upgraded clean PBR GLBs:", run())
