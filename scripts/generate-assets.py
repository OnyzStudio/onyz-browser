#!/usr/bin/env python3
"""
Generate the complete Onyz Browser icon, tile, wordmark, ICO, ICNS, and NSIS
bitmap asset suite from a single high-resolution master PNG logo.

Matches the exact directory layout of brave-core v1.103.48 (Chromium 160):
  branding/app/theme/brave/
  branding/app/theme/brave/win/
  branding/app/theme/brave/win/tiles/
  branding/app/theme/brave/linux/
  branding/app/theme/brave/mac/
  branding/app/theme/default_100_percent/brave/
  branding/app/theme/default_200_percent/brave/
  installer/windows-dark/assets/
  installer/nsis/
"""

from __future__ import annotations

import base64
import io
import math
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SRC = REPO_ROOT / "branding" / "source" / "onyz-logo-original.png"
BRAND_DIR = REPO_ROOT / "branding" / "app" / "theme"
FONT_BOLD = REPO_ROOT / "installer" / "windows-dark" / "assets" / "SpaceGrotesk-Bold.ttf"
FONT_REG = REPO_ROOT / "installer" / "windows-dark" / "assets" / "Inter-SemiBold.ttf"
FONT_MED = REPO_ROOT / "installer" / "windows-dark" / "assets" / "Inter-Medium.ttf"
INSTALLER_ASSETS = REPO_ROOT / "installer" / "windows-dark" / "assets"
NSIS_DIR = REPO_ROOT / "installer" / "nsis"
WEBSITE_ASSETS = Path("/home/user/onyz-website/assets")


def clean_master(src_path: Path, size: int = 1024, pad_ratio: float = 0.04) -> Image.Image:
    """Load logo, eliminate matte fringe on transparent pixels, crop & pad symmetrically."""
    img = Image.open(src_path).convert("RGBA")
    arr = np.array(img, dtype=np.float32)

    alpha = arr[:, :, 3]
    # Zero out stray faint alpha noise from generative exports
    alpha = np.where(alpha < 14, 0.0, alpha)
    # Defringe semi-transparent outer edge (replace light matte bleed with dark obsidian)
    mask_semi = (alpha > 0) & (alpha < 210)
    for c, dark_val in enumerate((26.0, 28.0, 35.0)):
        arr[:, :, c] = np.where(mask_semi, arr[:, :, c] * (alpha / 255.0) + dark_val * (1.0 - alpha / 255.0), arr[:, :, c])
        arr[:, :, c] = np.where(alpha == 0, 0.0, arr[:, :, c])
    arr[:, :, 3] = alpha

    cleaned = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGBA")
    ys, xs = np.where(alpha >= 24)
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    cropped = cleaned.crop((x0, y0, x1, y1))

    # Make square with subtle uniform margin
    side = max(cropped.width, cropped.height)
    sq = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    sq.paste(cropped, ((side - cropped.width) // 2, (side - cropped.height) // 2))

    inner = int(round(size * (1.0 - 2.0 * pad_ratio)))
    resized = resize_premult(sq, (inner, inner))
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(resized, ((size - inner) // 2, (size - inner) // 2))
    return out


def resize_premult(img: Image.Image, size: tuple[int, int]) -> Image.Image:
    """High-quality Lanczos resize in premultiplied alpha space to avoid dark/light edge halos."""
    rgba = img.convert("RGBA")
    arr = np.array(rgba, dtype=np.float32)
    a = arr[:, :, 3:4] / 255.0
    pm = arr.copy()
    pm[:, :, :3] *= a
    pm_img = Image.fromarray(np.clip(pm, 0, 255).astype(np.uint8), "RGBA")
    res = pm_img.resize(size, Image.Resampling.LANCZOS)
    rarr = np.array(res, dtype=np.float32)
    ra = rarr[:, :, 3:4] / 255.0
    safe_a = np.where(ra > 1e-4, ra, 1.0)
    rarr[:, :, :3] = np.where(ra > 1e-4, rarr[:, :, :3] / safe_a, 0.0)
    return Image.fromarray(np.clip(rarr, 0, 255).astype(np.uint8), "RGBA")


def shift_hue_variant(base: Image.Image, hue_shift_deg: float, sat_mul: float = 1.0, badge_text: str | None = None, badge_color: tuple[int, int, int] = (255, 104, 59)) -> Image.Image:
    """Create visually distinct release-channel variants (Beta/Dev/Nightly/Incognito)."""
    arr = np.array(base.convert("RGBA"), dtype=np.float32)
    a = arr[:, :, 3]
    rgb = arr[:, :, :3] / 255.0

    # RGB -> HSV -> shift only chromatic pixels (keep dark obsidian surface neutral)
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    df = mx - mn
    h = np.zeros_like(mx)
    s = np.where(mx > 1e-5, df / (mx + 1e-5), 0.0)
    v = mx

    mask_r = (mx == r) & (df > 1e-5)
    mask_g = (mx == g) & (df > 1e-5)
    mask_b = (mx == b) & (df > 1e-5)
    h[mask_r] = (60.0 * ((g[mask_r] - b[mask_r]) / df[mask_r]) + 360.0) % 360.0
    h[mask_g] = (60.0 * ((b[mask_g] - r[mask_g]) / df[mask_g]) + 120.0) % 360.0
    h[mask_b] = (60.0 * ((r[mask_b] - g[mask_b]) / df[mask_b]) + 240.0) % 360.0

    chroma = np.clip((s - 0.18) / 0.25, 0.0, 1.0)
    h = (h + hue_shift_deg * chroma) % 360.0
    s = np.clip(s * (1.0 + (sat_mul - 1.0) * chroma), 0.0, 1.0)

    c = v * s
    x = c * (1.0 - np.abs((h / 60.0) % 2.0 - 1.0))
    m = v - c
    nr = np.zeros_like(r)
    ng = np.zeros_like(g)
    nb = np.zeros_like(b)
    for lo, hi, cr, cg, cb in [
        (0, 60, c, x, 0),
        (60, 120, x, c, 0),
        (120, 180, 0, c, x),
        (180, 240, 0, x, c),
        (240, 300, x, 0, c),
        (300, 361, c, 0, x),
    ]:
        sel = (h >= lo) & (h < hi)
        nr[sel] = cr[sel] if isinstance(cr, np.ndarray) else cr
        ng[sel] = cg[sel] if isinstance(cg, np.ndarray) else cg
        nb[sel] = cb[sel] if isinstance(cb, np.ndarray) else cb

    out_arr = np.zeros_like(arr)
    out_arr[:, :, 0] = (nr + m) * 255.0
    out_arr[:, :, 1] = (ng + m) * 255.0
    out_arr[:, :, 2] = (nb + m) * 255.0
    out_arr[:, :, 3] = a
    out = Image.fromarray(np.clip(out_arr, 0, 255).astype(np.uint8), "RGBA")

    if badge_text:
        draw = ImageDraw.Draw(out)
        w, h_px = out.size
        bw, bh = int(w * 0.42), int(h_px * 0.18)
        bx0, by0 = w - bw - int(w * 0.04), h_px - bh - int(h_px * 0.04)
        bx1, by1 = bx0 + bw, by0 + bh
        draw.rounded_rectangle([bx0, by0, bx1, by1], radius=bh // 2, fill=(14, 15, 21, 245), outline=(*badge_color, 255), width=max(4, w // 128))
        font = ImageFont.truetype(str(FONT_BOLD), int(bh * 0.56))
        tb = draw.textbbox((0, 0), badge_text, font=font)
        tw, th = tb[2] - tb[0], tb[3] - tb[1]
        draw.text((bx0 + (bw - tw) / 2 - tb[0], by0 + (bh - th) / 2 - tb[1]), badge_text, font=font, fill=(248, 250, 255, 255))
    return out


def make_file_icon(master: Image.Image) -> Image.Image:
    """Create a dark sleek document icon featuring the Onyz mark for HTML/PDF associations."""
    s = 1024
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # Folded document sheet
    poly = [(170, 70), (650, 70), (854, 274), (854, 954), (170, 954)]
    d.polygon(poly, fill=(22, 24, 32, 255), outline=(88, 92, 114, 255))
    d.line(poly + [poly[0]], fill=(104, 108, 132, 255), width=14)
    # Fold corner
    fold = [(650, 70), (650, 274), (854, 274)]
    d.polygon(fold, fill=(38, 41, 54, 255))
    d.line(fold, fill=(116, 120, 145, 255), width=12)
    # Centered Onyz emblem
    em = resize_premult(master, (440, 440))
    img.alpha_composite(em, (292, 340))
    # Subtle ember/violet accent bar at bottom
    for x in range(250, 774):
        t = (x - 250) / 524.0
        r = int(255 * (1 - t) + 123 * t)
        g = int(104 * (1 - t) + 63 * t)
        b = int(59 * (1 - t) + 228 * t)
        d.line([(x, 868), (x, 888)], fill=(r, g, b, 255))
    return img


def make_mono(master: Image.Image, size: int) -> Image.Image:
    """Monochrome white-ish emblem icon for 22px Linux tray/toolbar."""
    arr = np.array(resize_premult(master, (size * 4, size * 4)), dtype=np.float32)
    a = arr[:, :, 3]
    lum = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
    # Keep crisp edges of emblem visible
    val = np.clip((lum - 28.0) * 1.9, 0.0, 255.0)
    out = np.zeros_like(arr)
    out[:, :, :3] = 240.0
    out[:, :, 3] = np.where(a > 128, np.maximum(val, 45.0), 0.0)
    return resize_premult(Image.fromarray(out.astype(np.uint8), "RGBA"), (size, size))


def make_wordmark(master: Image.Image, w: int, h: int, text_color=(244, 246, 252, 255)) -> Image.Image:
    """Render supersampled Onyz icon + crisp wordmark for about:version / settings."""
    scale = 4
    sw, sh = w * scale, h * scale
    canvas = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    icon_sz = int(sh * 0.90)
    icon = resize_premult(master, (icon_sz, icon_sz))
    canvas.alpha_composite(icon, (0, (sh - icon_sz) // 2))

    d = ImageDraw.Draw(canvas)
    font_sz = int(sh * 0.56)
    font = ImageFont.truetype(str(FONT_BOLD), font_sz)
    label = "ONYZ"
    tb = d.textbbox((0, 0), label, font=font)
    th = tb[3] - tb[1]
    tx = icon_sz + int(sh * 0.20) - tb[0]
    ty = (sh - th) / 2 - tb[1]
    d.text((tx, ty), label, font=font, fill=text_color)
    return resize_premult(canvas, (w, h))


def save_ico(master: Image.Image, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    sizes = [16, 24, 32, 48, 64, 128, 256]
    imgs = [resize_premult(master, (s, s)) for s in sizes]
    imgs[-1].save(dest, format="ICO", sizes=[(s, s) for s in sizes], append_images=imgs[:-1])


def save_icns(master: Image.Image, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    # Build minimal valid Apple ICNS with embedded PNG chunks (ic07..ic10)
    import struct
    chunks = []
    for ostype, s in [(b"icp4", 16), (b"icp5", 32), (b"icp6", 64), (b"ic07", 128), (b"ic08", 256), (b"ic09", 512), (b"ic10", 1024)]:
        buf = io.BytesIO()
        resize_premult(master, (s, s)).save(buf, format="PNG", optimize=True)
        payload = buf.getvalue()
        chunks.append(ostype + struct.pack(">I", 8 + len(payload)) + payload)
    body = b"".join(chunks)
    dest.write_bytes(b"icns" + struct.pack(">I", 8 + len(body)) + body)


def save_png(img: Image.Image, dest: Path, size: int | None = None) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    out = resize_premult(img, (size, size)) if size else img
    out.save(dest, format="PNG", optimize=True)


def make_svg_wrapper(master: Image.Image, dest: Path, size: int = 256) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    buf = io.BytesIO()
    resize_premult(master, (size, size)).save(buf, format="PNG", optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="{size}" height="{size}">
  <title>Onyz Browser</title>
  <image href="data:image/png;base64,{b64}" width="{size}" height="{size}" />
</svg>
'''
    dest.write_text(svg, encoding="utf-8")


def make_nsis_bitmaps(master: Image.Image) -> None:
    NSIS_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Wizard sidebar 164x314 (dark obsidian + ambient radial glow + centered Onyz logo)
    w, h = 164, 314
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    bg = np.zeros((h, w, 3), dtype=np.float32)
    bg[:, :, 0] = 10.0 + (yy / h) * 6.0
    bg[:, :, 1] = 11.0 + (yy / h) * 6.0
    bg[:, :, 2] = 16.0 + (yy / h) * 9.0
    # Ambient orange-left / violet-right glow
    d1 = np.exp(-(((xx - 52) / 72) ** 2 + ((yy - 118) / 86) ** 2))
    d2 = np.exp(-(((xx - 118) / 72) ** 2 + ((yy - 142) / 90) ** 2))
    bg[:, :, 0] += d1 * 68 + d2 * 34
    bg[:, :, 1] += d1 * 24 + d2 * 14
    bg[:, :, 2] += d1 * 16 + d2 * 76
    wiz = Image.fromarray(np.clip(bg, 0, 255).astype(np.uint8), "RGB").convert("RGBA")
    icon = resize_premult(master, (96, 96))
    wiz.alpha_composite(icon, ((w - 96) // 2, 74))
    dr = ImageDraw.Draw(wiz)
    f_title = ImageFont.truetype(str(FONT_BOLD), 20)
    f_sub = ImageFont.truetype(str(FONT_MED), 10)
    tb = dr.textbbox((0, 0), "ONYZ", font=f_title)
    dr.text(((w - (tb[2] - tb[0])) / 2 - tb[0], 184), "ONYZ", font=f_title, fill=(245, 247, 252, 255))
    sb = dr.textbbox((0, 0), "BROWSER SETUP", font=f_sub)
    dr.text(((w - (sb[2] - sb[0])) / 2 - sb[0], 210), "BROWSER SETUP", font=f_sub, fill=(148, 154, 174, 255))
    # Right subtle separator
    dr.line([(w - 1, 0), (w - 1, h)], fill=(42, 46, 62, 255), width=1)
    # Bottom accent bar
    for x in range(w):
        t = x / max(1, w - 1)
        dr.line([(x, h - 3), (x, h)], fill=(int(255 * (1 - t) + 123 * t), int(104 * (1 - t) + 63 * t), int(59 * (1 - t) + 228 * t), 255))
    wiz.convert("RGB").save(NSIS_DIR / "wizard-dark.bmp", format="BMP")

    # 2. Header 150x57
    hw, hh = 150, 57
    hdr = Image.new("RGBA", (hw, hh), (13, 14, 20, 255))
    hi = resize_premult(master, (36, 36))
    hdr.alpha_composite(hi, (hw - 48, (hh - 36) // 2))
    hd = ImageDraw.Draw(hdr)
    fh = ImageFont.truetype(str(FONT_BOLD), 15)
    hd.text((14, 18), "ONYZ", font=fh, fill=(242, 245, 252, 255))
    hd.line([(0, hh - 1), (hw, hh - 1)], fill=(42, 46, 62, 255), width=1)
    hdr.convert("RGB").save(NSIS_DIR / "header-dark.bmp", format="BMP")


def main() -> None:
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_SRC
    if not src.exists():
        raise SystemExit(f"Source logo not found: {src}")

    print(f"Generating Onyz Browser assets from {src} ...")
    stable = clean_master(src, 1024, pad_ratio=0.03)
    beta = shift_hue_variant(stable, 185.0, 1.05, "BETA", (56, 189, 248))
    dev = shift_hue_variant(stable, 115.0, 1.0, "DEV", (52, 211, 153))
    nightly = shift_hue_variant(stable, 260.0, 1.08, "NIGHT", (167, 139, 250))
    development = shift_hue_variant(stable, 0.0, 0.15, "LOCAL", (160, 166, 184))
    incognito = shift_hue_variant(stable, 250.0, 0.9, None)

    brave_dir = BRAND_DIR / "brave"
    win_dir = brave_dir / "win"
    linux_dir = brave_dir / "linux"
    mac_dir = brave_dir / "mac"
    d100 = BRAND_DIR / "default_100_percent" / "brave"
    d200 = BRAND_DIR / "default_200_percent" / "brave"

    # Save cleaned master
    save_png(stable, REPO_ROOT / "branding" / "source" / "onyz-logo-master.png")

    # Core app/theme/brave/ PNGs & SVGs
    for s in (24, 48, 64, 128, 256):
        save_png(stable, brave_dir / f"product_logo_{s}.png", s)
    save_png(beta, brave_dir / "product_logo_128_beta.png", 128)
    save_png(dev, brave_dir / "product_logo_128_dev.png", 128)
    save_png(nightly, brave_dir / "product_logo_128_nightly.png", 128)
    save_png(development, brave_dir / "product_logo_128_development.png", 128)
    save_png(make_mono(stable, 22), brave_dir / "product_logo_22_mono.png")
    make_svg_wrapper(stable, brave_dir / "product_logo.svg", 256)
    make_svg_wrapper(stable, brave_dir / "product_logo_animation.svg", 256)

    # Windows .ico suite
    save_ico(stable, win_dir / "brave.ico")
    save_ico(stable, win_dir / "app_list.ico")
    save_ico(stable, win_dir / "placeholder.ico")
    save_ico(beta, win_dir / "brave_beta.ico")
    save_ico(dev, win_dir / "brave_dev.ico")
    save_ico(nightly, win_dir / "brave_canary.ico")
    save_ico(nightly, win_dir / "app_list_sxs.ico")
    save_ico(development, win_dir / "brave_development.ico")
    save_ico(incognito, win_dir / "incognito.ico")
    save_ico(make_file_icon(stable), win_dir / "brave_file.ico")
    save_ico(make_file_icon(beta), win_dir / "brave_file_beta.ico")
    save_ico(make_file_icon(dev), win_dir / "brave_file_dev.ico")
    save_ico(make_file_icon(nightly), win_dir / "brave_file_nightly.ico")

    # Windows VisualElements Start Menu tiles
    save_png(stable, win_dir / "tiles" / "Logo.png", 600)
    save_png(stable, win_dir / "tiles" / "SmallLogo.png", 176)

    # Linux PNGs
    for s in (24, 48, 64, 128, 256):
        save_png(stable, linux_dir / f"product_logo_{s}.png", s)
        save_png(beta, linux_dir / f"product_logo_{s}_beta.png", s)
        save_png(dev, linux_dir / f"product_logo_{s}_dev.png", s)
        save_png(nightly, linux_dir / f"product_logo_{s}_nightly.png", s)
    save_png(development, linux_dir / "product_logo_128_development.png", 128)

    # macOS .icns
    save_icns(stable, mac_dir / "app.icns")

    # default_100_percent & default_200_percent
    for scale, out_dir in ((1, d100), (2, d200)):
        save_png(stable, out_dir / "product_logo_16.png", 16 * scale)
        save_png(stable, out_dir / "product_logo_32.png", 32 * scale)
        save_png(beta, out_dir / "product_logo_32_beta.png", 32 * scale)
        save_png(dev, out_dir / "product_logo_32_dev.png", 32 * scale)
        save_png(nightly, out_dir / "product_logo_32_nightly.png", 32 * scale)
        save_png(development, out_dir / "product_logo_32_development.png", 32 * scale)
        save_png(make_wordmark(stable, 70 * scale, 22 * scale, (26, 28, 36, 255)), out_dir / "product_logo_name_22.png")
        save_png(make_wordmark(stable, 70 * scale, 22 * scale, (245, 247, 252, 255)), out_dir / "product_logo_name_22_white.png")
        save_png(make_wordmark(stable, 154 * scale, 48 * scale, (26, 28, 36, 255)), out_dir / "product_logo_name_48.png")
        save_png(make_wordmark(stable, 184 * scale, 58 * scale, (245, 247, 252, 255)), out_dir / "product_logo_white.png")

    # Go Windows dark installer assets
    save_png(stable, INSTALLER_ASSETS / "logo-160.png", 160)
    save_png(stable, INSTALLER_ASSETS / "logo-64.png", 64)
    save_ico(stable, INSTALLER_ASSETS / "onyz.ico")

    # NSIS dark bitmaps
    make_nsis_bitmaps(stable)

    # Website assets (if directory exists)
    if WEBSITE_ASSETS.parent.exists():
        save_png(stable, WEBSITE_ASSETS / "onyz-logo-512.png", 512)
        save_png(stable, WEBSITE_ASSETS / "onyz-logo-192.png", 192)
        save_png(stable, WEBSITE_ASSETS / "onyz-logo-64.png", 64)
        save_png(stable, WEBSITE_ASSETS / "favicon-32.png", 32)
        save_ico(stable, WEBSITE_ASSETS / "favicon.ico")

    # Generate contact sheet for quick visual verification (saved in /tmp, not workspace)
    sheet = Image.new("RGBA", (920, 300), (11, 12, 16, 255))
    items = [("Stable", stable), ("Beta", beta), ("Dev", dev), ("Nightly", nightly), ("File", make_file_icon(stable))]
    dr = ImageDraw.Draw(sheet)
    fl = ImageFont.truetype(str(FONT_MED), 16)
    for idx, (label, im) in enumerate(items):
        x = 30 + idx * 176
        sheet.alpha_composite(resize_premult(im, (140, 140)), (x, 40))
        tb = dr.textbbox((0, 0), label, font=fl)
        dr.text((x + (140 - (tb[2] - tb[0])) / 2, 194), label, font=fl, fill=(210, 215, 230, 255))
    wm = make_wordmark(stable, 308, 96, (245, 247, 252, 255))
    sheet.alpha_composite(wm, (30, 230))
    sheet.convert("RGB").save("/tmp/onyz-assets-sheet.png")

    count = sum(1 for _ in (REPO_ROOT / "branding").rglob("*") if _.is_file())
    print(f"Done! Generated {count} files in branding/, plus installer & website assets.")


if __name__ == "__main__":
    main()
