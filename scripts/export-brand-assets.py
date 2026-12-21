#!/usr/bin/env python3
"""Export pixel-clean Vantora Asset Management brand assets from the 8K master.

Strictly read-only on `VANTORA_Logo_8K_Original_Unchanged.png`.
Implements the verified crop bounds and alpha pipeline from `docs/design-system.md` §2.4:
  - Horizontal lockup crop excludes the defective `PERSPECT'VE` tagline (y=5464..5600).
  - Isolated V-mark crop excludes the `VANTORA` wordmark (y=4277+).
  - Soft black-floor alpha ramp (noise_floor=6, k_top=42 dark / 48 light) preserves
    100% solid dark bronze bevels while smoothly anti-aliasing edges with zero black halo.
  - Dedicated burnished-bronze light-mode tonal remap (#644718 -> #7c5b22 -> #9b7642,
    hue H: 35-38 deg) with outer-edge luminance lift eliminates dark AA rims without
    flattening interior metallic facets.
  - Premultiplied-alpha LANCZOS downsampling prevents resampling fringe artifacts.

Usage:
    python scripts/export-brand-assets.py
"""

from __future__ import annotations

import hashlib
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

# Disable decompression bomb guard solely for the trusted 8192x8192 master PNG.
Image.MAX_IMAGE_PIXELS = None

REPO_ROOT = Path(__file__).resolve().parent.parent
MASTER_PATH = REPO_ROOT / "VANTORA_Logo_8K_Original_Unchanged.png"
PUBLIC_BRAND_DIR = REPO_ROOT / "apps" / "web" / "public" / "brand"
APP_DIR = REPO_ROOT / "apps" / "web" / "src" / "app"

# Verified master pixel bounds (8192x8192 RGB, clean gap max RGB = 6).
LOCKUP_BOX = (910, 2550, 7320, 5398)  # 6410x2848 (2.2507:1), stops 66px above tagline (y=5464)
VMARK_BOX = (2860, 2588, 5558, 4108)  # 2698x1520, stops 169px above VANTORA (y=4277)
VMARK_CANVAS_SIZE = 2800

LOCKUP_TARGET_WIDTH = 960
MARK_TARGET_SIZE = 512
ICON_SIZE = 512
APPLE_ICON_SIZE = 180
ICON_BG_RGB = (0x0A, 0x0A, 0x0C)  # --bg-sidebar obsidian #0a0a0c
ICON_SIDE_PADDING_FRACTION = 0.14  # ~14% visual padding per side around V-mark glyphs

# Tonal extraction constants.
NOISE_FLOOR = 6.0
DARK_ALPHA_TOP = 42.0
LIGHT_ALPHA_TOP = 48.0

# Burnished bronze light-mode ramp (strictly H: 35.1-38.0 deg, AA/AAA on #f7f5f0/#ffffff).
BRONZE_DEEP = np.array([0x64, 0x47, 0x18], dtype=np.float32)       # #644718 (7.8:1 vs #f7f5f0)
BRONZE_MID = np.array([0x7C, 0x5B, 0x22], dtype=np.float32)        # #7c5b22 (5.71:1 vs #f7f5f0)
BRONZE_HIGHLIGHT = np.array([0x9B, 0x76, 0x42], dtype=np.float32)  # #9b7642 (3.81:1 highlight)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def extract_dark_rgba(rgb_arr: np.ndarray) -> np.ndarray:
    """Extract unpremultiplied champagne-gold RGBA with solid dark bronze bevels."""
    arr = rgb_arr.astype(np.float32)
    m = arr.max(axis=2)
    alpha = np.clip((m - NOISE_FLOOR) / (DARK_ALPHA_TOP - NOISE_FLOOR), 0.0, 1.0)
    safe_alpha = np.maximum(alpha[..., None], 1.0 / 255.0)
    rgb_out = np.where((alpha > 1e-4)[..., None], np.clip(arr / safe_alpha, 0.0, 255.0), 0.0)
    return np.dstack([rgb_out, alpha * 255.0])


def extract_light_bronze_rgba(rgb_arr: np.ndarray) -> np.ndarray:
    """Remap luminance onto burnished bronze (#644718 -> #7c5b22 -> #9b7642) for light mode.

    Uses continuous raw luminance (no unpremultiplication discontinuity at alpha=1.0)
    combined with a localized outer-boundary luminance lift so thin glyphs (`ASSET
    MANAGEMENT` and flanking rules) never acquire dark anti-aliasing outlines, while
    interior V-mark shadow facets stay rich and sculptural.
    """
    arr = rgb_arr.astype(np.float32)
    m = arr.max(axis=2)
    alpha = np.clip((m - NOISE_FLOOR) / (LIGHT_ALPHA_TOP - NOISE_FLOOR), 0.0, 1.0)

    lum = (0.2126 * arr[..., 0] + 0.7152 * arr[..., 1] + 0.0722 * arr[..., 2]) / 255.0
    lum_u8 = np.clip(np.round(lum * 255.0), 0, 255).astype(np.uint8)
    alpha_u8 = np.clip(np.round(alpha * 255.0), 0, 255).astype(np.uint8)

    # Identify outer boundary neighborhood (within ~6px of transparent background).
    alpha_min = np.asarray(
        Image.fromarray(alpha_u8, mode="L").filter(ImageFilter.MinFilter(13)),
        dtype=np.float32,
    ) / 255.0
    edge_weight = 1.0 - alpha_min

    # Pull only outer-edge luminance smoothly toward nearby stroke core luminance.
    lum_dilated = np.asarray(
        Image.fromarray(lum_u8, mode="L").filter(ImageFilter.MaxFilter(15)),
        dtype=np.float32,
    ) / 255.0
    lum_eff = lum * (1.0 - edge_weight) + np.maximum(lum, lum_dilated * 0.95) * edge_weight

    t = np.clip((lum_eff - 0.16) / (0.90 - 0.16), 0.0, 1.0)
    mid_stop = 0.48
    rgb_out = np.where(
        (t < mid_stop)[..., None],
        BRONZE_DEEP + (BRONZE_MID - BRONZE_DEEP) * (t / mid_stop)[..., None],
        BRONZE_MID + (BRONZE_HIGHLIGHT - BRONZE_MID) * ((t - mid_stop) / (1.0 - mid_stop))[..., None],
    )
    rgb_out = np.where((alpha > 1e-4)[..., None], np.clip(rgb_out, 0.0, 255.0), 0.0)
    return np.dstack([rgb_out, alpha * 255.0])


def resize_rgba_premultiplied(rgba_arr: np.ndarray, size: tuple[int, int]) -> Image.Image:
    """Downsample RGBA in premultiplied float space using LANCZOS to prevent dark fringes."""
    alpha = np.clip(rgba_arr[..., 3:4] / 255.0, 0.0, 1.0)
    premult_rgb = rgba_arr[..., :3] * alpha

    # Resize each channel via float32 LANCZOS ('F' mode avoids 8-bit quantization banding).
    w, h = size
    resized_channels = []
    for c in range(3):
        ch = Image.fromarray(premult_rgb[..., c], mode="F").resize((w, h), Image.Resampling.LANCZOS)
        resized_channels.append(np.asarray(ch, dtype=np.float32))
    resized_a = np.asarray(
        Image.fromarray(alpha[..., 0], mode="F").resize((w, h), Image.Resampling.LANCZOS),
        dtype=np.float32,
    )
    resized_a = np.clip(resized_a, 0.0, 1.0)

    stacked = np.stack(resized_channels, axis=2)
    safe_a = np.maximum(resized_a[..., None], 1.0 / 255.0)
    rgb_unp = np.where((resized_a > 1e-4)[..., None], np.clip(stacked / safe_a, 0.0, 255.0), 0.0)
    out = np.dstack([rgb_unp, resized_a * 255.0])
    return Image.fromarray(np.round(out).astype(np.uint8), mode="RGBA")


def center_on_square(rgba_arr: np.ndarray, canvas_size: int) -> np.ndarray:
    """Center an RGBA array onto a transparent square canvas."""
    h, w = rgba_arr.shape[:2]
    if w > canvas_size or h > canvas_size:
        raise ValueError(f"Crop {w}x{h} exceeds target square canvas {canvas_size}")
    canvas = np.zeros((canvas_size, canvas_size, 4), dtype=np.float32)
    ox = (canvas_size - w) // 2
    oy = (canvas_size - h) // 2
    canvas[oy : oy + h, ox : ox + w] = rgba_arr
    return canvas


def tighten_alpha_bbox(rgba_arr: np.ndarray, threshold: float = 2.0) -> np.ndarray:
    """Crop tightly to non-transparent pixels for exact icon padding calculation."""
    ys, xs = np.where(rgba_arr[..., 3] > threshold)
    return rgba_arr[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]


def build_solid_icon(vmark_dark_rgba: np.ndarray, size: int) -> Image.Image:
    """Composite the V-mark onto an obsidian #0a0a0c square with ~14% padding per side."""
    tight = tighten_alpha_bbox(vmark_dark_rgba)
    th, tw = tight.shape[:2]
    target_w = max(1, int(round(size * (1.0 - 2.0 * ICON_SIDE_PADDING_FRACTION))))
    target_h = max(1, int(round(target_w * th / tw)))
    mark = resize_rgba_premultiplied(tight, (target_w, target_h))

    canvas = Image.new("RGBA", (size, size), ICON_BG_RGB + (255,))
    ox = (size - target_w) // 2
    oy = (size - target_h) // 2
    canvas.alpha_composite(mark, (ox, oy))
    return canvas.convert("RGB")


def save_dual(img: Image.Image, base_path_no_ext: Path) -> None:
    webp_path = base_path_no_ext.with_suffix(".webp")
    png_path = base_path_no_ext.with_suffix(".png")
    img.save(webp_path, format="WEBP", lossless=True, quality=100, method=6)
    img.save(png_path, format="PNG", optimize=True)


def main() -> None:
    if not MASTER_PATH.exists():
        raise FileNotFoundError(f"Master logo missing: {MASTER_PATH}")

    # Sanity-assert crop bounds strictly exclude defective tagline & wordmark bleed.
    assert LOCKUP_BOX[3] < 5400, f"Lockup bottom {LOCKUP_BOX[3]} approaches defective tagline!"
    assert VMARK_BOX[3] < 4200, f"V-mark bottom {VMARK_BOX[3]} approaches VANTORA wordmark!"

    PUBLIC_BRAND_DIR.mkdir(parents=True, exist_ok=True)
    APP_DIR.mkdir(parents=True, exist_ok=True)

    sha_before = sha256_file(MASTER_PATH)

    with Image.open(MASTER_PATH) as raw_img:
        if raw_img.size != (8192, 8192):
            raise ValueError(f"Unexpected master dimensions: {raw_img.size}")
        master_rgb = raw_img.convert("RGB")
        lockup_rgb = np.asarray(master_rgb.crop(LOCKUP_BOX), dtype=np.uint8)
        vmark_rgb = np.asarray(master_rgb.crop(VMARK_BOX), dtype=np.uint8)

    # 1. Horizontal lockup (960px wide, exact 2.25:1 crop ratio -> 960x427).
    lk_h = int(round(LOCKUP_TARGET_WIDTH * lockup_rgb.shape[0] / lockup_rgb.shape[1]))
    lockup_dark_full = extract_dark_rgba(lockup_rgb)
    lockup_light_full = extract_light_bronze_rgba(lockup_rgb)

    lockup_dark = resize_rgba_premultiplied(lockup_dark_full, (LOCKUP_TARGET_WIDTH, lk_h))
    lockup_light = resize_rgba_premultiplied(lockup_light_full, (LOCKUP_TARGET_WIDTH, lk_h))

    save_dual(lockup_dark, PUBLIC_BRAND_DIR / "vantora-lockup-dark")
    save_dual(lockup_light, PUBLIC_BRAND_DIR / "vantora-lockup-light")

    # 2. Isolated V-mark (centered onto 2800x2800 square canvas -> 512x512).
    vmark_dark_crop = extract_dark_rgba(vmark_rgb)
    vmark_light_crop = extract_light_bronze_rgba(vmark_rgb)

    vmark_dark = resize_rgba_premultiplied(
        center_on_square(vmark_dark_crop, VMARK_CANVAS_SIZE),
        (MARK_TARGET_SIZE, MARK_TARGET_SIZE),
    )
    vmark_light = resize_rgba_premultiplied(
        center_on_square(vmark_light_crop, VMARK_CANVAS_SIZE),
        (MARK_TARGET_SIZE, MARK_TARGET_SIZE),
    )

    save_dual(vmark_dark, PUBLIC_BRAND_DIR / "vantora-mark-dark")
    save_dual(vmark_light, PUBLIC_BRAND_DIR / "vantora-mark-light")

    # 3. Solid app icons on obsidian #0a0a0c with ~14% side padding.
    icon_512 = build_solid_icon(vmark_dark_crop, ICON_SIZE)
    apple_icon_180 = build_solid_icon(vmark_dark_crop, APPLE_ICON_SIZE)

    icon_512.save(APP_DIR / "icon.png", format="PNG", optimize=True)
    apple_icon_180.save(APP_DIR / "apple-icon.png", format="PNG", optimize=True)

    sha_after = sha256_file(MASTER_PATH)
    assert sha_before == sha_after, "Master PNG checksum changed unexpectedly!"

    outputs = [
        PUBLIC_BRAND_DIR / "vantora-lockup-dark.webp",
        PUBLIC_BRAND_DIR / "vantora-lockup-dark.png",
        PUBLIC_BRAND_DIR / "vantora-lockup-light.webp",
        PUBLIC_BRAND_DIR / "vantora-lockup-light.png",
        PUBLIC_BRAND_DIR / "vantora-mark-dark.webp",
        PUBLIC_BRAND_DIR / "vantora-mark-dark.png",
        PUBLIC_BRAND_DIR / "vantora-mark-light.webp",
        PUBLIC_BRAND_DIR / "vantora-mark-light.png",
        APP_DIR / "icon.png",
        APP_DIR / "apple-icon.png",
    ]
    print(f"Master SHA-256 (verified unchanged): {sha_after}")
    for path in outputs:
        with Image.open(path) as im:
            print(f"  {path.relative_to(REPO_ROOT)}  {im.size[0]}x{im.size[1]}  {im.mode}  {path.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
