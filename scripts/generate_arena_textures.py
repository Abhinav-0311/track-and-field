"""
generate_arena_textures.py — Clean, natural NumPy PBR texture + OpenGL normal map baker.
Produces subtle, zero-speckle 512px albedo, roughness, and glTF-native tangent normal maps.
"""
import math
import os
import numpy as np
import bpy

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
TEX_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "assets_src", "textures"))
os.makedirs(TEX_DIR, exist_ok=True)


def vnoise(h, w, scale, seed=0):
    rs = np.random.RandomState(seed)
    gh = max(2, int(h // scale) + 2)
    gw = max(2, int(w // scale) + 2)
    grid = rs.rand(gh, gw).astype(np.float32)
    ys = np.linspace(0, gh - 1.001, h, dtype=np.float32)
    xs = np.linspace(0, gw - 1.001, w, dtype=np.float32)
    yi = np.floor(ys).astype(np.int32)
    yf = ys - yi
    xi = np.floor(xs).astype(np.int32)
    xf = xs - xi
    yf = yf * yf * (3 - 2 * yf)
    xf = xf * xf * (3 - 2 * xf)
    c00 = grid[yi[:, None], xi[None, :]]
    c10 = grid[yi[:, None], xi[None, :] + 1]
    c01 = grid[yi[:, None] + 1, xi[None, :]]
    c11 = grid[yi[:, None] + 1, xi[None, :] + 1]
    return (c00 * (1 - xf[None, :]) + c10 * xf[None, :]) * (1 - yf[:, None]) + (
        c01 * (1 - xf[None, :]) + c11 * xf[None, :]
    ) * yf[:, None]


def fbm(h, w, base_scale=64, seed=1, octaves=4):
    out = np.zeros((h, w), dtype=np.float32)
    amp = 0.5
    sc = base_scale
    norm = 0.0
    for i in range(octaves):
        out += amp * vnoise(h, w, max(2, sc), seed + i * 19)
        norm += amp
        amp *= 0.5
        sc = max(2, sc // 2)
    return out / max(norm, 1e-5)


def height_to_normal(h_map, strength=1.4):
    """Convert scalar height [0,1] into an OpenGL tangent-space normal map [0,1] RGB."""
    dx = (np.roll(h_map, -1, axis=1) - np.roll(h_map, 1, axis=1)) * strength
    dy = (np.roll(h_map, -1, axis=0) - np.roll(h_map, 1, axis=0)) * strength
    nx = -dx
    ny = dy
    nz = np.ones_like(h_map)
    length = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    return np.stack([nx / length * 0.5 + 0.5, ny / length * 0.5 + 0.5, nz / length * 0.5 + 0.5], axis=-1)


def save_rgb(filename, arr_rgb, colorspace="sRGB"):
    h, w, _ = arr_rgb.shape
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(arr_rgb, 0.0, 1.0)
    img = bpy.data.images.new(filename, width=w, height=h, alpha=False)
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        pass
    img.pixels.foreach_set(np.flipud(rgba).ravel())
    out_path = os.path.join(TEX_DIR, filename)
    img.filepath_raw = out_path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    return out_path


def save_gray(filename, arr_g):
    rgb = np.stack([arr_g, arr_g, arr_g], axis=-1)
    return save_rgb(filename, rgb, colorspace="Non-Color")


def build_all(size=512):
    out = {}
    y, x = np.mgrid[0:size, 0:size]

    # 1. Lush Wimbledon Mowed Lawn Turf (soft, organic, zero dark noise!)
    n_macro = fbm(size, size, 96, seed=11)
    n_micro = fbm(size, size, 16, seed=23)
    blades = vnoise(size, size, 3, seed=31)
    for tag, base in (("turf_a", (0.16, 0.52, 0.23)), ("turf_b", (0.13, 0.44, 0.19))):
        shade = 0.90 + 0.12 * (n_macro - 0.5) + 0.10 * (n_micro - 0.5) + 0.08 * (blades - 0.5)
        out[tag] = save_rgb(f"{tag}_albedo.png", np.stack([base[0] * shade, base[1] * shade, base[2] * shade], axis=-1))
    out["turf_norm"] = save_rgb("turf_normal.png", height_to_normal(0.55 * n_micro + 0.45 * blades, strength=1.1), "Non-Color")

    # 2. Warm Golden Raked Long-Jump Sand (gentle natural ripples — no harsh black stripes!)
    rake = 0.5 + 0.5 * np.sin((x / size) * math.tau * 10.0 + fbm(size, size, 96, 41) * 0.9)
    grain = vnoise(size, size, 4, seed=47)
    s_macro = fbm(size, size, 96, seed=53)
    shade = 0.90 + 0.09 * (rake - 0.5) + 0.09 * (s_macro - 0.5) + 0.05 * (grain - 0.5)
    out["sand_albedo"] = save_rgb("sand_albedo.png", np.stack([0.88 * shade, 0.72 * shade, 0.45 * shade], axis=-1))
    out["sand_norm"] = save_rgb("sand_normal.png", height_to_normal(0.65 * rake + 0.20 * s_macro + 0.15 * grain, strength=0.9), "Non-Color")

    # 3. Mondo Vulcanized Blue Track Rubber (crisp fine pores, bright sporty blue)
    t_grain = vnoise(size, size, 3, seed=61)
    t_mid = fbm(size, size, 32, seed=67)
    t_sh = 0.90 + 0.12 * (t_grain - 0.5) + 0.10 * (t_mid - 0.5)
    out["track_albedo"] = save_rgb("track_albedo.png", np.stack([0.07 * t_sh, 0.50 * t_sh, 0.82 * t_sh], axis=-1))
    out["track_norm"] = save_rgb("track_normal.png", height_to_normal(0.65 * t_grain + 0.35 * t_mid, strength=0.8), "Non-Color")

    # 4. Warm Precast Architectural Concrete (smooth matte stone with clean expansion joints)
    c_macro = fbm(size, size, 96, seed=71)
    c_fine = fbm(size, size, 24, seed=79)
    seam = ((y % 128) < 2) | ((x % 256) < 2)
    c_sh = 0.92 + 0.11 * (c_macro - 0.5) + 0.07 * (c_fine - 0.5)
    c_sh = np.where(seam, c_sh * 0.84, c_sh)
    out["concrete_albedo"] = save_rgb("concrete_albedo.png", np.stack([0.78 * c_sh, 0.75 * c_sh, 0.69 * c_sh], axis=-1))
    out["concrete_norm"] = save_rgb("concrete_normal.png", height_to_normal(np.where(seam, 0.25, 0.5 + 0.3 * (c_fine - 0.5)), strength=0.75), "Non-Color")

    # 5. 2x2 Twill Carbon Weave (for Tennis Racket & Bow)
    period = 16
    u = (x % period) / float(period)
    v = (y % period) / float(period)
    diag = ((x // (period // 2)) + (y // (period // 2))) % 4
    horiz = diag < 2
    sh_h = 0.5 + 0.5 * np.sin(v * math.pi)
    sh_v = 0.5 + 0.5 * np.sin(u * math.pi)
    cval = np.where(horiz, 0.12 + 0.14 * sh_h, 0.07 + 0.10 * sh_v)
    out["carbon_albedo"] = save_rgb("carbon_albedo.png", np.stack([cval * 0.96, cval * 0.98, cval * 1.06], axis=-1))
    out["carbon_rough"] = save_gray("carbon_rough.png", np.clip(np.where(horiz, 0.22 + 0.12 * (1 - sh_h), 0.34 + 0.12 * (1 - sh_v)), 0.16, 0.54))

    # 6. Breathable Athletic Knit Jersey Texture (neutral grayscale for country tint!)
    weave = 0.5 + 0.5 * np.sin(x * (math.tau / 8.0)) * np.sin(y * (math.tau / 8.0))
    j_macro = fbm(size, size, 64, seed=97)
    j_val = np.clip(0.88 + 0.08 * weave + 0.06 * (j_macro - 0.5), 0.76, 1.0)
    out["jersey_albedo"] = save_rgb("jersey_albedo.png", np.stack([j_val, j_val, j_val], axis=-1))
    out["jersey_norm"] = save_rgb("jersey_normal.png", height_to_normal(0.6 * weave + 0.4 * j_macro, strength=0.6), "Non-Color")

    # 7. Warm Varnished Wood Plank Texture (benches / steps)
    w_grain = fbm(size, size, 40, seed=103)
    rings = 0.5 + 0.5 * np.sin((y / size) * math.tau * 12.0 + w_grain * 3.0)
    w_sh = 0.86 + 0.14 * rings + 0.08 * (w_grain - 0.5)
    out["wood_albedo"] = save_rgb("wood_albedo.png", np.stack([0.56 * w_sh, 0.34 * w_sh, 0.17 * w_sh], axis=-1))
    out["wood_norm"] = save_rgb("wood_normal.png", height_to_normal(0.5 * rings + 0.5 * w_grain, strength=0.7), "Non-Color")

    return out


if __name__ == "__main__":
    res = build_all()
    print(f"Generated {len(res)} clean PBR textures & normal maps in {TEX_DIR}")
