"""
generate_ref3_textures.py — Generates high-craft 512-1024px PBR textures for the
Ref 3 ("Virtua Tennis 4 / NBA 2K Mobile Broadcast Hero") 3D athlete in Blender.

Outputs into Track and Field/assets_src/textures/ref3/:
  - bib_204.png          (crisp athletic chest bib "204" + corner safety pins + paper folds)
  - mesh_jersey_nrm.png  (breathable honeycomb/diamond woven singlet normal map)
  - fabric_folds_nrm.png (subtle tension/crease normal map for shorts & singlet)
  - skin_rough.png       (realistic sweat-zone roughness variation: matte cheeks, sheen shoulders/delts)
  - skin_nrm.png         (fine organic pore/micro-grain normal map)
  - hair_nrm.png         (fine directional hair-strand groove normal map)
  - eye_iris.png         (crisp warm-hazel/brown broadcast eye iris with dark limbal ring & pupil)
  - wristband_nrm.png    (ribbed terrycloth weave normal map)
"""
import os
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "assets_src", "textures", "ref3"))


def height_to_normal(h, strength=1.5):
    """Convert periodic heightmap [0..1] to OpenGL tangent-space normal map (glTF-native)."""
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5 * strength
    nx = -dx
    ny = dy  # OpenGL +Y up
    nz = np.ones_like(h)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-8
    rgb = np.stack([(nx / ln) * 0.5 + 0.5, (ny / ln) * 0.5 + 0.5, (nz / ln) * 0.5 + 0.5], axis=-1)
    return np.clip(rgb * 255.0, 0, 255).astype(np.uint8)


def make_bib_204():
    W, H = 512, 360
    img = Image.new("RGB", (W, H), (242, 245, 249))
    draw = ImageDraw.Draw(img)

    # Subtle top blue band matching Ref 3 bib header fold
    draw.rectangle([0, 0, W, 34], fill=(228, 234, 242))
    draw.rectangle([0, H - 30, W, H], fill=(224, 230, 239))
    draw.rectangle([0, 0, W - 1, H - 1], outline=(196, 204, 214), width=4)

    # Load bold system font if available (Windows Arial Bold), else fallback
    font_path_candidates = [
        r"C:\Windows\Fonts\arialbd.ttf",
        r"C:\Windows\Fonts\seguisb.ttf",
        r"C:\Windows\Fonts\impact.ttf",
    ]
    font = None
    for fp in font_path_candidates:
        if os.path.exists(fp):
            font = ImageFont.truetype(fp, 232)
            break
    if font is None:
        font = ImageFont.load_default()

    txt = "204"
    bbox = draw.textbbox((0, 0), txt, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    tx = (W - tw) // 2 - bbox[0]
    ty = (H - th) // 2 - bbox[1] + 2
    draw.text((tx, ty), txt, fill=(18, 22, 28), font=font)

    # Corner safety pin grommets + subtle fabric shadow
    for px, py in [(24, 24), (W - 24, 24), (24, H - 24), (W - 24, H - 24)]:
        draw.ellipse([px - 7, py - 7, px + 7, py + 7], fill=(140, 148, 160), outline=(80, 88, 98), width=2)
        draw.ellipse([px - 3, py - 3, px + 3, py + 3], fill=(42, 48, 56))

    # Gentle paper crinkle sheen
    arr = np.asarray(img, dtype=np.float32)
    yy, xx = np.mgrid[0:H, 0:W]
    wave = np.sin(xx / 45.0 + yy / 62.0) * 4.0 + np.cos(yy / 28.0) * 3.0
    arr = np.clip(arr + wave[..., None], 0, 255).astype(np.uint8)
    Image.fromarray(arr).save(os.path.join(OUT_DIR, "bib_204.png"))


def make_mesh_jersey_normal():
    S = 512
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S * math.tau
    # Fine breathable diamond sports mesh weave + soft drape undulation
    diamond = np.sin(xx * 48.0 + yy * 48.0) * np.sin(xx * 48.0 - yy * 48.0)
    drape = 0.25 * np.sin(yy * 4.0 + np.sin(xx * 2.0) * 0.6)
    h = np.clip(0.5 + diamond * 0.28 + drape * 0.18, 0.0, 1.0)
    Image.fromarray(height_to_normal(h, strength=3.2)).save(os.path.join(OUT_DIR, "mesh_jersey_nrm.png"))


def make_fabric_folds_normal():
    S = 512
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S * math.tau
    weave = 0.12 * np.sin(xx * 64.0) * np.cos(yy * 64.0)
    folds = 0.35 * np.sin(xx * 5.0 + 0.5 * np.sin(yy * 2.0)) + 0.20 * np.sin(yy * 7.0 - xx * 2.0)
    h = np.clip(0.5 + weave + folds * 0.25, 0.0, 1.0)
    Image.fromarray(height_to_normal(h, strength=2.4)).save(os.path.join(OUT_DIR, "fabric_folds_nrm.png"))


def make_skin_maps():
    S = 512
    rng = np.random.default_rng(304)
    # Smooth subtle organic pore noise
    raw = rng.normal(0.5, 0.12, (S, S)).astype(np.float32)
    pil_n = Image.fromarray(np.clip(raw * 255, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))
    h = np.asarray(pil_n, dtype=np.float32) / 255.0
    Image.fromarray(height_to_normal(h, strength=0.65)).save(os.path.join(OUT_DIR, "skin_nrm.png"))

    # Sweat-zone roughness map (athletic gleam ~0.34-0.52)
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S * math.tau
    sheen = 0.43 + 0.07 * np.sin(xx * 3.0) * np.cos(yy * 2.0) + (h - 0.5) * 0.08
    rough = np.clip(sheen * 255.0, 75, 165).astype(np.uint8)
    Image.fromarray(rough).save(os.path.join(OUT_DIR, "skin_rough.png"))


def make_hair_normal():
    S = 512
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S * math.tau
    strands = 0.5 + 0.30 * np.sin(xx * 38.0 + np.sin(yy * 3.0) * 1.1) + 0.15 * np.sin(xx * 76.0)
    Image.fromarray(height_to_normal(np.clip(strands, 0, 1), strength=3.6)).save(os.path.join(OUT_DIR, "hair_nrm.png"))


def make_wristband_normal():
    S = 256
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S * math.tau
    rib = 0.5 + 0.32 * np.sin(xx * 28.0) + 0.12 * np.sin(yy * 40.0)
    Image.fromarray(height_to_normal(np.clip(rib, 0, 1), strength=3.8)).save(os.path.join(OUT_DIR, "wristband_nrm.png"))


def make_eye_iris():
    S = 256
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    cx = cy = S * 0.5
    dx = (xx - cx) / (S * 0.5)
    dy = (yy - cy) / (S * 0.5)
    r = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)

    rgb = np.ones((S, S, 3), dtype=np.float32)
    # Warm off-white sclera
    rgb[:] = [0.95, 0.94, 0.92]

    # Subtle sclera corner vignette
    edge = np.clip((r - 0.65) / 0.35, 0, 1)
    rgb -= edge[..., None] * np.array([0.09, 0.14, 0.15])

    # Warm brown-hazel iris (matches Ref 3!)
    iris_mask = r < 0.44
    fiber = 0.5 + 0.5 * np.sin(ang * 28.0 + r * 12.0) * np.cos(ang * 17.0)
    iris_col = np.stack([
        0.24 + 0.18 * (1 - r / 0.44) + 0.08 * fiber,
        0.15 + 0.11 * (1 - r / 0.44) + 0.05 * fiber,
        0.09 + 0.05 * (1 - r / 0.44) + 0.02 * fiber,
    ], axis=-1)
    # Dark limbal ring
    limbal = np.clip((r - 0.37) / 0.07, 0, 1)[..., None]
    iris_col = iris_col * (1 - 0.72 * limbal)
    rgb[iris_mask] = np.clip(iris_col[iris_mask], 0, 1)

    # Crisp dark pupil
    pupil_mask = r < 0.19
    rgb[pupil_mask] = [0.02, 0.02, 0.025]

    # Crisp broadcast catchlight specular glint (upper-left)
    glint = np.sqrt((dx + 0.12) ** 2 + (dy + 0.13) ** 2)
    gmask = glint < 0.075
    rgb[gmask] = [1.0, 1.0, 1.0]
    g2 = np.sqrt((dx - 0.15) ** 2 + (dy - 0.16) ** 2)
    rgb[g2 < 0.032] = [0.96, 0.98, 1.0]

    Image.fromarray(np.clip(rgb * 255, 0, 255).astype(np.uint8)).save(os.path.join(OUT_DIR, "eye_iris.png"))


def run():
    os.makedirs(OUT_DIR, exist_ok=True)
    make_bib_204()
    make_mesh_jersey_normal()
    make_fabric_folds_normal()
    make_skin_maps()
    make_hair_normal()
    make_wristband_normal()
    make_eye_iris()
    files = sorted(os.listdir(OUT_DIR))
    print(f"Generated {len(files)} Ref 3 PBR textures in {OUT_DIR}:", files)


if __name__ == "__main__":
    run()
