"""Builds CrazyGames cover images from captured frames.

Usage: py scripts/make-covers.py <frame.png> [<focus_x> <focus_y>]
  frame: a 1920x1080 frame from marketing/raw (see scripts/capture-server.py)
  focus: point of action in frame pixels, used to crop portrait and square covers
Writes marketing/covers/cover-landscape-1920x1080.png, cover-portrait-800x1200.png,
cover-square-800x800.png. The top-left corner stays free for CrazyGames labels.
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "marketing" / "covers"
FONT = "C:/Windows/Fonts/impact.ttf"
TITLE = ("STEEL", "FRONTIER")


def crop_around(im: Image.Image, w: int, h: int, fx: int, fy: int) -> Image.Image:
    x = min(max(fx - w // 2, 0), im.width - w)
    y = min(max(fy - h // 2, 0), im.height - h)
    return im.crop((x, y, x + w, y + h))


def bottom_shade(im: Image.Image, frac: float) -> Image.Image:
    """Darkens the lower part of the image so the title reads well."""
    w, h = im.size
    start = int(h * (1 - frac))
    mask = Image.new("L", (1, h), 0)
    for y in range(start, h):
        mask.putpixel((0, y), int(200 * ((y - start) / (h - start)) ** 1.3))
    mask = mask.resize((w, h))
    dark = Image.new("RGB", (w, h), (8, 10, 6))
    return Image.composite(dark, im, mask)


def draw_title(im: Image.Image, size: int, bottom_pad: int) -> Image.Image:
    w, h = im.size
    font = ImageFont.truetype(FONT, size)
    gap = int(size * 0.02)
    lines = []
    for text in TITLE:
        l, t, r, b = font.getbbox(text)
        lines.append((text, r - l, b - t, l, t))
    total_h = sum(lh for _, _, lh, _, _ in lines) + gap * (len(lines) - 1)
    y = h - bottom_pad - total_h

    # тень: размытый тёмный слой под буквами
    shadow = Image.new("L", (w, h), 0)
    sd = ImageDraw.Draw(shadow)
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    stroke = max(3, size // 22)
    yy = y
    for i, (text, lw, lh, l, t) in enumerate(lines):
        x = (w - lw) // 2 - l
        sd.text((x + size // 30, yy - t + size // 20), text, font=font, fill=255)
        fill = (246, 236, 214) if i == 0 else (252, 196, 64)
        ld.text((x, yy - t), text, font=font, fill=fill, stroke_width=stroke, stroke_fill=(24, 20, 12))
        yy += lh + gap
    shadow = shadow.filter(ImageFilter.GaussianBlur(size // 14))
    base = Image.composite(Image.new("RGB", (w, h), (0, 0, 0)), im, shadow.point(lambda v: int(v * 0.75)))
    base = base.convert("RGBA")
    base.alpha_composite(layer)
    return base.convert("RGB")


def main() -> None:
    frame = Path(sys.argv[1])
    im = Image.open(frame).convert("RGB")
    if im.size != (1920, 1080):
        sys.exit(f"ожидается кадр 1920x1080, а у {frame.name} {im.size}")
    fx = int(sys.argv[2]) if len(sys.argv) > 2 else im.width // 2
    fy = int(sys.argv[3]) if len(sys.argv) > 3 else im.height // 2
    OUT.mkdir(parents=True, exist_ok=True)

    land = draw_title(bottom_shade(im, 0.42), 190, 56)
    land.save(OUT / "cover-landscape-1920x1080.png", optimize=True)

    portrait = crop_around(im, 720, 1080, fx, fy).resize((800, 1200), Image.LANCZOS)
    portrait = draw_title(bottom_shade(portrait, 0.45), 150, 70)
    portrait.save(OUT / "cover-portrait-800x1200.png", optimize=True)

    square = crop_around(im, 1080, 1080, fx, fy).resize((800, 800), Image.LANCZOS)
    square = draw_title(bottom_shade(square, 0.5), 118, 40)
    square.save(OUT / "cover-square-800x800.png", optimize=True)

    for p in sorted(OUT.glob("cover-*.png")):
        print(p.name, Image.open(p).size)


if __name__ == "__main__":
    main()
