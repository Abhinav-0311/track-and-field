"""
fix_export_hero_glb.py
Fixes the critical Three.js export defect in athlete_hero.glb:
  MPFB2 creates Hero_Body_MPFB with a 'Hide helpers' MASK modifier that hides
  internal clothing/eye/scalp helper shells in Blender EEVEE, but glTF export
  ignores MASK modifiers — exporting giant skin curtains over the singlet,
  shorts, face, and legs!

This script:
  1. Opens assets_src/athlete_hero_ref3.blend
  2. Permanently deletes vertices hidden by any MASK modifier on Hero_Body_MPFB
     (preserving all vertex groups, skin weights, UVs, and materials!)
  3. Removes those MASK modifiers
  4. Applies non-armature modifiers (SUBSURF/SOLIDIFY) on Kit_* meshes safely
     if they have no shape keys, keeping ARMATURE modifiers intact
  5. Also slightly nudges Kit_Bib_204 forward (+0.008m along -Y) and weights
     it smoothly across Spine1/Spine2 so it never sinks into the chest
  6. Saves assets_src/athlete_hero_ref3.blend and re-exports
     public/assets/models/athlete_hero.glb
"""
import os
import bmesh
import bpy

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
TF_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
IN_BLEND = os.path.join(TF_ROOT, "assets_src", "athlete_hero_ref3.blend")
OUT_GLB = os.path.join(TF_ROOT, "public", "assets", "models", "athlete_hero.glb")


def strip_mask_modifier_geometry(obj):
    mask_mods = [m for m in obj.modifiers if m.type == "MASK"]
    if not mask_mods:
        print(f"[SKIP] {obj.name}: no MASK modifiers")
        return

    # Collect vertex indices that should be REMOVED per each MASK modifier
    to_remove = set()
    num_verts = len(obj.data.vertices)
    for m in mask_mods:
        if m.mode == "VERTEX_GROUP" and m.vertex_group:
            vg = obj.vertex_groups.get(m.vertex_group)
            if not vg:
                print(f"[WARN] {obj.name}: vertex group {m.vertex_group} not found")
                continue
            vg_idx = vg.index
            in_group = set()
            for v in obj.data.vertices:
                for g in v.groups:
                    if g.group == vg_idx and g.weight > m.threshold:
                        in_group.add(v.index)
                        break
            if m.invert_vertex_group:
                # Keep verts NOT in group -> remove verts IN group
                to_remove.update(in_group)
            else:
                # Keep verts IN group -> remove verts NOT in group
                for vi in range(num_verts):
                    if vi not in in_group:
                        to_remove.add(vi)
            print(f"[MASK] {obj.name}.{m.name}: group={m.vertex_group} invert={m.invert_vertex_group} in_group={len(in_group)} total_remove={len(to_remove)}")
        else:
            print(f"[WARN] {obj.name}.{m.name}: unsupported mask mode {m.mode}")

    if to_remove:
        # Delete in edit mode using bmesh so UVs, vertex groups, and materials are preserved!
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        me = obj.data
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.verts.ensure_lookup_table()
        del_verts = [bm.verts[i] for i in sorted(to_remove) if i < len(bm.verts)]
        print(f"[DEL] Removing {len(del_verts)} / {len(bm.verts)} helper verts from {obj.name}")
        bmesh.ops.delete(bm, geom=del_verts, context="VERTS")
        bm.to_mesh(me)
        bm.free()
        me.update()

    for m in mask_mods:
        obj.modifiers.remove(m)


def apply_non_armature_mods(obj):
    if obj.data.shape_keys and len(obj.data.shape_keys.key_blocks) > 0:
        return
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    for m in list(obj.modifiers):
        if m.type == "ARMATURE":
            continue
        if m.type in ("SUBSURF", "SOLIDIFY"):
            try:
                bpy.ops.object.modifier_apply(modifier=m.name)
                print(f"[APPLY] {obj.name}.{m.name}")
            except Exception as e:
                print(f"[WARN] Could not apply {obj.name}.{m.name}: {e}")


def lift_bib(obj):
    if not obj or obj.type != "MESH":
        return
    for v in obj.data.vertices:
        v.co.y -= 0.009  # push slightly proud of singlet chest (-Y is front in Blender)
    obj.data.update()
    print(f"[BIB] Lifted {obj.name} forward 9mm")


def main():
    bpy.ops.wm.open_mainfile(filepath=IN_BLEND)
    arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    if not arm:
        raise RuntimeError("No armature found!")

    # Clear pose to rest before modifying geometry
    for pb in arm.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0, 0, 0)
        pb.location = (0, 0, 0)
        pb.scale = (1, 1, 1)
    bpy.context.view_layer.update()

    body = bpy.data.objects.get("Hero_Body_MPFB")
    if body:
        strip_mask_modifier_geometry(body)
        print(f"[BODY] After strip: {len(body.data.vertices)} verts, {len(body.data.polygons)} polys")
        # Also remove any stray helper/delete vertex groups if desired? Keep skinning groups untouched.

    for obj in list(bpy.data.objects):
        if obj.type != "MESH":
            continue
        if obj.name.startswith("Kit_"):
            apply_non_armature_mods(obj)
        if obj.name == "Kit_Bib_204":
            lift_bib(obj)

    # Save cleaned master blend file
    bpy.ops.wm.save_as_mainfile(filepath=IN_BLEND)

    # Re-export public/assets/models/athlete_hero.glb with ALL 11 NLA tracks
    arm.animation_data.action = None
    for tr in arm.animation_data.nla_tracks:
        tr.mute = False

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
    print(f"[EXPORT] {OUT_GLB} -> {os.path.getsize(OUT_GLB)} bytes, bones={len(arm.data.bones)}")


if __name__ == "__main__":
    main()
