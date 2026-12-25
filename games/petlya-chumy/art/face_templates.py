"""Face templates (stencils) for dialogue portraits, 64x64, flat cel shading.

Each template = head shape + eye/brow/nose/mouth style. Shown with the hero's
colours and two expressions (neutral, happy) so the style can be compared.

Usage: py face_templates.py  ->  face_templates_preview.png
"""
from pathlib import Path
from PIL import Image, ImageDraw

HERE = Path(__file__).parent
W = H = 64
CX = 32

C = {
    "o": (52, 30, 40),      # outline
    "s": (240, 186, 148),   # skin
    "S": (210, 140, 112),   # skin shadow
    "h": (124, 72, 48),     # hair
    "H": (86, 48, 40),      # hair shadow
    "j": (168, 108, 66),    # hair light
    "t": (176, 52, 48),     # tunic
    "T": (122, 34, 42),     # tunic shadow
    "c": (54, 92, 84),      # collar
    "k": (44, 28, 40),      # eye dark
    "w": (240, 236, 228),   # eye white
    "i": (64, 116, 104),    # iris
    "L": (255, 255, 255),   # glint
    "m": (150, 70, 70),     # mouth
    "M": (100, 36, 48),     # mouth inside
    "r": (236, 146, 126),   # blush
    "b": (86, 48, 40),      # brow
}


def head_fn(kind):
    """Return inside(x, y) for the face shape."""
    if kind == "oval":
        cy, rx, ry = 29, 13, 15
        def f(x, y):
            t = (y - cy) / ry
            k = 1 if t < 0 else 1 - 0.32 * t * t
            return ((x - CX) / (rx * k)) ** 2 + t * t <= 1
    elif kind == "round":
        cy, rx, ry = 30, 15, 14
        def f(x, y):
            return ((x - CX) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1
    elif kind == "soft":
        cy, rx, ry = 29, 14, 15
        def f(x, y):
            t = (y - cy) / ry
            k = 1 if t < 0.2 else 1 - 0.45 * (t - 0.2) ** 1.5
            return ((x - CX) / (rx * k)) ** 2 + t * t <= 1
    else:  # angular: straight jaw lines to a squared chin
        cy, rx, ry = 28, 12, 16
        def f(x, y):
            if y <= cy + 4:
                return ((x - CX) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1 or (y > cy and abs(x - CX) <= rx)
            half = rx - (y - cy - 4) * 0.62
            return y <= cy + ry and abs(x - CX) <= max(4, half)
    return f


def hair_fn(kind, face):
    top = {"oval": 12, "round": 14, "soft": 12, "angular": 11}[kind]
    def f(x, y):
        dx = (x - CX) / 17
        dy = (y - 26) / 16
        if dx * dx + dy * dy > 1 or y < top - 2:
            return False
        if not face(x, y):
            # around the head: hair only above ear level
            return y < 36 and (dx * dx + dy * dy) <= 1
        phase = (x - 18) % 5
        fringe = 18 + 2.5 * (1 - abs(phase / 2.5 - 1)) + 0.1 * (x - 20)
        return y < fringe
    return f


def body(x, y):
    if y < 46:
        return None
    side = abs(x - CX)
    if side <= 5 and y < 50:
        return "neck"
    if y < 50 and side <= 8:
        return "c"
    if side <= 8 + (y - 46) * 2.2:
        return "t"
    return None


def base(kind):
    face = head_fn(kind)
    hair = hair_fn(kind, face)
    g = [["."] * W for _ in range(H)]
    for y in range(H):
        for x in range(W):
            b = body(x, y)
            if b == "neck" or (abs(x - CX) <= 5 and 40 <= y < 46):
                g[y][x] = "S" if y < 44 else "s"
            elif b:
                g[y][x] = b
            if face(x, y):
                g[y][x] = "s"
            if hair(x, y):
                g[y][x] = "h"
    # flat shading: right side band and under the fringe
    src = [r[:] for r in g]
    for y in range(H):
        for x in range(W):
            ch = src[y][x]
            right = [src[y][x + k] if x + k < W else "." for k in (1, 2, 3)]
            if ch == "s":
                if "." in right or "h" in right[:1] or (y > 0 and src[y - 1][x] == "h"):
                    g[y][x] = "S"
            elif ch == "h":
                if "." in right[:2]:
                    g[y][x] = "H"
                elif y + 1 < H and src[y + 1][x] == "s":
                    g[y][x] = "H"
            elif ch == "t" and "." in right:
                g[y][x] = "T"
    # hair light streak
    for y in range(H):
        for x in range(W):
            if src[y][x] == "h" and 13 <= y <= 17 and 18 <= x + (y - 13) <= 23:
                g[y][x] = "j"
    # outline
    src = [r[:] for r in g]
    for y in range(H):
        for x in range(W):
            if src[y][x] == ".":
                continue
            for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if 0 <= nx < W and 0 <= ny < H and src[ny][nx] == ".":
                    g[y][x] = "o"
                    break
    return g


def flip(grid):
    return [r[::-1] for r in grid]


def put(g, x0, y0, grid):
    for dy, row in enumerate(grid):
        for dx, ch in enumerate(row):
            if ch != ".":
                g[y0 + dy][x0 + dx] = ch


def put_pair(g, x0, y0, grid, glint=None):
    w = len(grid[0])
    put(g, x0, y0, grid)
    put(g, 2 * CX - x0 - w + 1, y0, flip(grid))
    if glint:
        gx, gy = glint
        g[y0 + gy][x0 + gx] = "L"
        g[y0 + gy][2 * CX - x0 - w + 1 + gx] = "L"


# Each template: head kind + features for "neutral" and "happy".
# Feature tuples: (x, y, grid) for the left side; mirrored automatically
# unless listed under "mid" (centred, not mirrored).
TEMPLATES = {
    "A  Классика": dict(
        head="oval",
        neutral=dict(brow=(22, 25, [".bbbb", "b...."]),
                     eye=(23, 28, [".kkkk", "kwiik", ".wiiw"]), glint=(2, 1),
                     mid=[(33, 32, ["S", "S"]), (32, 34, ["oo"]), (30, 37, ["mmmmm"])]),
        happy=dict(brow=(22, 24, [".bbbb", "b...."]),
                   eye=(23, 28, ["....", ".kkk", "k..."]),
                   cheek=(21, 33, ["rrr"]),
                   mid=[(33, 32, ["S", "S"]), (32, 34, ["oo"]), (29, 36, ["m.....m", ".mMMMm."])]),
    ),
    "B  Точки (уют)": dict(
        head="round",
        neutral=dict(brow=(23, 26, ["bbb"]),
                     eye=(24, 29, ["kk", "kk", "kk"]), glint=(0, 0),
                     cheek=(21, 34, ["rr"]),
                     mid=[(32, 34, ["S"]), (31, 37, ["mmm"])]),
        happy=dict(brow=(23, 25, ["bbb"]),
                   eye=(24, 30, [".k", "k."]),
                   cheek=(21, 34, ["rrr"]),
                   mid=[(32, 34, ["S"]), (30, 36, ["m...m", ".mMm."])]),
    ),
    "C  Большие глаза": dict(
        head="soft",
        neutral=dict(brow=(21, 24, [".bbbb.", "b....."]),
                     eye=(22, 27, [".kkkk.", "kkkkkk", "wiiiiw", "wiLiiw", ".iiii.", "..kk.."]),
                     mid=[(33, 34, ["S"]), (31, 38, ["mmm"])]),
        happy=dict(brow=(21, 23, [".bbbb.", "b....."]),
                   eye=(22, 29, [".kkkk.", "k....k"]),
                   cheek=(21, 34, ["rrr"]),
                   mid=[(33, 34, ["S"]), (30, 37, ["mmmmm", ".MMM."])]),
    ),
    "D  Взрослый": dict(
        head="angular",
        neutral=dict(brow=(21, 25, ["bbbbbb", ".bb..."]),
                     eye=(22, 28, ["kkkkk.", "wwiikk", "..SS.."]), glint=(3, 1),
                     mid=[(32, 29, ["S", "S", "S"]), (31, 32, [".S", "oo"]), (29, 37, [".mmmmm", "..SSS."])]),
        happy=dict(brow=(21, 24, ["bbbbbb", ".bb..."]),
                   eye=(22, 28, [".....", "kkkkk", "..SS."]),
                   mid=[(32, 29, ["S", "S", "S"]), (31, 32, [".S", "oo"]), (29, 36, ["m.....m", ".mMMMm.", "..SSS.."])]),
    ),
}


def build(t, mood):
    g = base(t["head"])
    f = t[mood]
    put_pair(g, *f["brow"])
    put_pair(g, *f["eye"], glint=f.get("glint"))
    if "cheek" in f:
        put_pair(g, *f["cheek"])
    for x, y, grid in f["mid"]:
        put(g, x, y, grid)
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    for y in range(H):
        for x in range(W):
            if g[y][x] != ".":
                img.putpixel((x, y), (*C[g[y][x]], 255))
    return img


CROP = (8, 9, 56, 57)  # final portrait frame 48x48


if __name__ == "__main__":
    S, pad, label_h = 5, 12, 28
    names = list(TEMPLATES)
    cell = 48 * S
    sheet = Image.new("RGB", (pad + len(names) * (cell + pad), label_h + 2 * (cell + pad) + 8), (58, 46, 40))
    d = ImageDraw.Draw(sheet)
    try:
        from PIL import ImageFont
        font = ImageFont.truetype("arial.ttf", 20)
    except OSError:
        font = None
    for i, n in enumerate(names):
        x = pad + i * (cell + pad)
        d.text((x, 4), n, fill=(240, 230, 210), font=font)
        for j, mood in enumerate(("neutral", "happy")):
            img = build(TEMPLATES[n], mood).crop(CROP).resize((cell, cell), Image.NEAREST)
            sheet.paste(img, (x, label_h + j * (cell + pad)), img)
    sheet.save(HERE / "face_templates_preview.png")
    print("ok")
