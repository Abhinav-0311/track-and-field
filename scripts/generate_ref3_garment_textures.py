"""
generate_ref3_garment_textures.py — Generates razor-sharp 1024x1024 cylindrical RGBA textures
for Kit_Singlet and Kit_Shorts so every neckline curve, armhole curve, gold flank panel,
scalloped split-short vent, and piping edge is PERFECTLY smooth (ZERO jagged polygons!).

Cylindrical UV convention (matching build_mpfb_ref3_hero.py):
  u = 0.0 -> back (+Y)
  u = 0.25 -> athlete's right (-X)
  u = 0.5 -> FRONT (-Y)
  u = 0.75 -> athlete's left (+X)
  u = 1.0 -> back (+Y)
  v = 0.0 -> bottom hem
  v = 1.0 -> top edge
"""
import math
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "assets_src", "textures", "ref3"))


def make_singlet_rgba():
    W, H = 1024, 1024
    # v=1 at top (row 0), v=0 at bottom (row H-1)
    vv, uu = np.mgrid[0:H, 0:W].astype(np.float32)
    u = uu / W
    v = 1.0 - vv / H

    # Distance from front center (u=0.5), back center (u=0/1), and sides (u=0.25, 0.75)
    df = np.abs(u - 0.5)
    db = np.minimum(u, 1.0 - u)
    ds = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))

    # Smooth breathable royal blue base with subtle vertical athletic shading
    blue = np.zeros((H, W, 3), dtype=np.float32)
    shade = 0.90 + 0.16 * np.sin(v * math.pi) - 0.08 * np.abs(df - 0.06)
    blue[..., 0] = 28 * shade
    blue[..., 1] = 88 * shade
    blue[..., 2] = 198 * shade

    # Rich satin championship gold for flank panels & trim
    gold = np.zeros((H, W, 3), dtype=np.float32)
    gsh = 0.92 + 0.14 * np.cos((v - 0.55) * 3.0)
    gold[..., 0] = 204 * gsh
    gold[..., 1] = 166 * gsh
    gold[..., 2] = 72 * gsh

    # Fine honeycomb micro-mesh brightness modulation
    mesh_pat = 0.5 + 0.5 * np.sin(uu * 0.42 + vv * 0.42) * np.sin(uu * 0.42 - vv * 0.42)
    blue *= (0.94 + 0.11 * mesh_pat[..., None])
    gold *= (0.95 + 0.09 * mesh_pat[..., None])

    # Curved gold flank side panels (Ref 3 exact tapered athletic waist-to-armhole silhouette!)
    flank_hw = 0.072 - 0.016 * np.clip(v, 0, 1) ** 1.3
    in_gold_flank = ds < flank_hw

    # Smooth cutout alpha for WIDE heroic singlet shoulder straps (matches Ref 3!):
    # 1) Front U-scoop neckline
    front_scoop_v = 0.72 + 0.30 * np.clip(df / 0.118, 0, 1) ** 2.0
    cut_front = (df < 0.118) & (v > front_scoop_v)
    # 2) Back racer scoop neckline
    back_scoop_v = 0.78 + 0.24 * np.clip(db / 0.112, 0, 1) ** 2.0
    cut_back = (db < 0.112) & (v > back_scoop_v)
    # 3) Curved wide athletic armholes on left & right flanks (leaves thick solid straps!)
    arm_v = 0.48 + 0.56 * np.clip((ds - 0.012) / 0.095, 0, 1) ** 1.55
    cut_arm = (ds < 0.107) & (v > arm_v)

    alpha = np.ones((H, W), dtype=np.float32)
    alpha[cut_front | cut_back | cut_arm] = 0.0

    # Smooth gold piping ribbons + solid gold upper shoulder straps (Ref 3 exact!)
    front_trim = (df < 0.130) & (v > front_scoop_v - 0.036) & (v <= front_scoop_v + 0.01)
    back_trim = (db < 0.124) & (v > back_scoop_v - 0.034) & (v <= back_scoop_v + 0.01)
    arm_trim = (ds < 0.118) & (v > arm_v - 0.028) & (v <= arm_v + 0.01)
    gold_strap = (v > 0.80) & (ds > 0.095)
    hem_trim = v < 0.032

    rgb = blue.copy()
    gold_mask = in_gold_flank | front_trim | back_trim | arm_trim | gold_strap | hem_trim
    rgb[gold_mask] = gold[gold_mask]

    # Soft subtle seam dark line next to gold panels
    seam = ((np.abs(ds - flank_hw) < 0.004) & (v < arm_v - 0.028))
    rgb[seam] *= 0.65

    # Anti-alias alpha edge slightly
    a_img = Image.fromarray(np.clip(alpha * 255, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))
    rgba = np.dstack([np.clip(rgb, 0, 255).astype(np.uint8), np.asarray(a_img)])
    Image.fromarray(rgba, mode="RGBA").save(os.path.join(OUT_DIR, "singlet_rgba.png"))


def make_shorts_rgba():
    W, H = 1024, 1024
    vv, uu = np.mgrid[0:H, 0:W].astype(np.float32)
    u = uu / W
    v = 1.0 - vv / H

    ds = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))

    # Deep championship navy athletic weave
    navy = np.zeros((H, W, 3), dtype=np.float32)
    weave = 0.94 + 0.08 * (np.sin(uu * 0.55) * np.cos(vv * 0.55))
    sh = (0.88 + 0.16 * np.sin(v * math.pi)) * weave
    navy[..., 0] = 20 * sh
    navy[..., 1] = 29 * sh
    navy[..., 2] = 56 * sh

    gold = np.zeros((H, W, 3), dtype=np.float32)
    gsh = 0.94 + 0.10 * weave
    gold[..., 0] = 202 * gsh
    gold[..., 1] = 164 * gsh
    gold[..., 2] = 70 * gsh

    # Smooth curved scalloped outer split vent notch!
    vent_curve = 0.24 * np.clip(1.0 - ds / 0.125, 0, 1) ** 2.2
    cut_vent = v < vent_curve

    # Clean thin gold piping along bottom hem, curved vent border & elegant tapered side flare!
    hem_trim = (v >= vent_curve) & (v < vent_curve + 0.036)
    side_stripe = (ds < 0.0065) & (v > vent_curve + 0.02)
    curve_panel = (np.abs(ds - (0.006 + 0.056 * np.clip(1.0 - v, 0, 1) ** 2.4)) < 0.0055) & (v > vent_curve + 0.015) & (v < 0.68)
    waist_band = v > 0.935

    rgb = navy.copy()
    rgb[waist_band] *= 0.78
    rgb[hem_trim | side_stripe | curve_panel] = gold[hem_trim | side_stripe | curve_panel]

    alpha = np.ones((H, W), dtype=np.float32)
    alpha[cut_vent] = 0.0
    a_img = Image.fromarray(np.clip(alpha * 255, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))
    rgba = np.dstack([np.clip(rgb, 0, 255).astype(np.uint8), np.asarray(a_img)])
    Image.fromarray(rgba, mode="RGBA").save(os.path.join(OUT_DIR, "shorts_rgba.png"))


def make_wristband_albedo():
    W, H = 512, 256
    vv, uu = np.mgrid[0:H, 0:W].astype(np.float32)
    v = 1.0 - vv / H
    rib = 0.90 + 0.14 * np.sin(uu * 0.62)
    rgb = np.zeros((H, W, 3), dtype=np.float32)
    rgb[..., 0] = 24 * rib
    rgb[..., 1] = 74 * rib
    rgb[..., 2] = 178 * rib
    gold_edge = (v < 0.13) | (v > 0.87)
    rgb[gold_edge, 0] = 204 * rib[gold_edge]
    rgb[gold_edge, 1] = 166 * rib[gold_edge]
    rgb[gold_edge, 2] = 70 * rib[gold_edge]
    Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).save(os.path.join(OUT_DIR, "wristband_albedo.png"))


def make_skin_albedo_mpfb():
    """Create a rich athletic tanned skin albedo directly on MPFB2's native UVMap using its exact masks!"""
    mpfb_tex = r"C:\Users\Abhinav Jain\AppData\Roaming\Blender Foundation\Blender\5.3\extensions\blender_org\mpfb\data\textures"
    S = 1024
    # Warm sun-tanned broadcast hero skin base (Ref 3 exact!)
    rgb = np.zeros((S, S, 3), dtype=np.float32)
    rgb[:] = [204, 152, 118]

    def load_mask(name):
        p = os.path.join(mpfb_tex, name)
        if not os.path.exists(p):
            return None
        im = Image.open(p).convert("L").resize((S, S), Image.BILINEAR)
        return np.asarray(im, dtype=np.float32) / 255.0

    # Natural warm rosy-tan lips (subtle, heroic, zero lipstick look!)
    lips = load_mask("mpfb_lips.jpg")
    if lips is not None:
        lip_col = np.array([164, 102, 86], dtype=np.float32)
        rgb = rgb * (1.0 - lips[..., None] * 0.72) + lip_col * (lips[..., None] * 0.72)

    # Subtle eyelid/lash-line crease depth
    lids = load_mask("mpfb_eyelids.jpg")
    if lids is not None:
        rgb = rgb * (1.0 - lids[..., None] * 0.24) + np.array([128, 86, 68]) * (lids[..., None] * 0.24)

    # Warm flush on ears
    ears = load_mask("mpfb_ears.jpg")
    if ears is not None:
        rgb = rgb * (1.0 - ears[..., None] * 0.22) + np.array([196, 128, 102]) * (ears[..., None] * 0.22)

    # Clean natural fingernails & toenails
    for nm in ("mpfb_fingernails.jpg", "mpfb_toenails.jpg"):
        m = load_mask(nm)
        if m is not None:
            rgb = rgb * (1.0 - m[..., None] * 0.45) + np.array([224, 186, 168]) * (m[..., None] * 0.45)

    # Inside mouth dark
    imouth = load_mask("mpfb_inside-mouth.jpg")
    if imouth is not None:
        rgb = rgb * (1.0 - imouth[..., None] * 0.85) + np.array([58, 28, 26]) * (imouth[..., None] * 0.85)

    # Subtle organic skin grain so close-ups feel alive
    rng = np.random.default_rng(77)
    noise = rng.normal(0.0, 2.2, (S, S, 1)).astype(np.float32)
    rgb = np.clip(rgb + noise, 0, 255).astype(np.uint8)
    Image.fromarray(rgb).save(os.path.join(OUT_DIR, "skin_albedo_mpfb.png"))


def run():
    os.makedirs(OUT_DIR, exist_ok=True)
    make_singlet_rgba()
    make_shorts_rgba()
    make_wristband_albedo()
    make_skin_albedo_mpfb()
    print("Generated smooth Ref 3 garment, wristband & MPFB2 skin albedo maps in", OUT_DIR)


if __name__ == "__main__":
    run()
