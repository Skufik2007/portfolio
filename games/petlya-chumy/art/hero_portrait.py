"""Hero dialogue portrait, 64x64 px, 3/4 view, with emotion variants.

Usage: py hero_portrait.py
Outputs (next to this file):
  hero_portraits.png            all emotions in a row (day 1), 1x
  hero_portraits_preview.png    x4 preview: day 1 row + day 3 (plague) row
  hero_portrait_big.png         neutral, x8
  gm/spr_portrait_hero_strip<N>.png   GameMaker strip, frame order = EMOTIONS

Built like a vector stencil: every object (hair, face, ear, neck, armour, cape)
is a polygon filled with a tone of its colour ramp; shadow/highlight shapes
and lines are painted on top, clipped to their object. Outlines are automatic:
an object's edge pixel takes the darkest tone of its ramp where it borders
empty space or an object behind it. Face features are small pixel grids.
Light comes from the upper left.
"""
from pathlib import Path
from PIL import Image, ImageDraw

from hero import plague

HERE = Path(__file__).parent
W = H = 64

# Ramps: 0 = outline ... last = highlight.
RAMPS = {
    "skin":  [(86, 38, 42), (166, 82, 66), (212, 122, 88), (240, 164, 118), (252, 198, 150), (255, 224, 184)],
    "hair":  [(44, 20, 22), (86, 38, 30), (130, 60, 36), (170, 90, 46), (206, 126, 64), (234, 168, 98)],
    "steel": [(28, 28, 44), (62, 66, 94), (102, 110, 140), (150, 160, 184), (200, 208, 222), (240, 244, 248)],
    "cape":  [(16, 32, 38), (28, 60, 64), (40, 90, 86), (60, 124, 108), (94, 160, 130)],
    "red":   [(58, 16, 30), (104, 28, 40), (150, 42, 46), (194, 68, 56), (224, 106, 74)],
    "gold":  [(88, 48, 22), (160, 104, 36), (220, 164, 60), (250, 214, 120), (255, 244, 190)],
}
FEAT = {
    "k": (40, 18, 24),     # lid line / lashes
    "b": (70, 30, 26),     # brows
    "w": (236, 232, 224),  # eye white
    "W": (204, 186, 180),  # eye white in shadow
    "i": (44, 128, 124),   # iris
    "I": (20, 50, 56),     # pupil
    "L": (255, 255, 255),  # catchlight
    "m": (130, 48, 50),    # mouth line
    "M": (84, 26, 36),     # mouth inside
    "T": (240, 236, 228),  # teeth
    "a": (150, 204, 236),  # tear
    "A": (226, 246, 255),  # tear highlight
}


class Portrait:
    def __init__(self):
        self.obj = [[None] * W for _ in range(H)]
        self.tone = [[0] * W for _ in range(H)]
        self.mat = {}
        self.z = {}
        self.feat = {}
        self.no_outline = set()
        self.off = (0, 0)

    # -- helpers
    def _t(self, pts):
        ox, oy = self.off
        return [(x + ox, y + oy) for x, y in pts]

    def _poly(self, pts):
        m = Image.new("1", (W, H), 0)
        ImageDraw.Draw(m).polygon(self._t(pts), fill=1, outline=1)
        return [(x, y) for y in range(H) for x in range(W) if m.getpixel((x, y))]

    def _line(self, pts, width=1):
        m = Image.new("1", (W, H), 0)
        ImageDraw.Draw(m).line(self._t(pts), fill=1, width=width)
        return [(x, y) for y in range(H) for x in range(W) if m.getpixel((x, y))]

    # -- painting
    def fill(self, name, mat, pts, tone):
        self.mat[name] = mat
        self.z.setdefault(name, len(self.z))
        for x, y in self._poly(pts):
            self.obj[y][x] = name
            self.tone[y][x] = tone

    def pixels(self, name, mat, pts):
        """Object made of explicit (x, y, tone) pixels; no outline of its own."""
        self.mat[name] = mat
        self.z.setdefault(name, len(self.z))
        self.no_outline.add(name)
        ox, oy = self.off
        for x, y, t in pts:
            x, y = x + ox, y + oy
            self.obj[y][x] = name
            self.tone[y][x] = t

    def shade(self, name, pts, tone):
        for x, y in self._poly(pts):
            if self.obj[y][x] == name:
                self.tone[y][x] = tone

    def line(self, name, pts, tone, width=1):
        for x, y in self._line(pts, width):
            if self.obj[y][x] == name:
                self.tone[y][x] = tone

    def dot(self, name, pts, tone):
        for x, y in self._t(pts):
            if self.obj[y][x] == name:
                self.tone[y][x] = tone

    def grid(self, x0, y0, rows):
        """Feature pixels: FEAT letters, or digits = skin ramp tone."""
        for dy, row in enumerate(rows):
            for dx, ch in enumerate(row):
                if ch != ".":
                    self.feat[(x0 + dx, y0 + dy)] = ch

    # -- finishing
    def outline(self):
        obj = [r[:] for r in self.obj]
        no_line = {("face", "neck"), ("ear", "face")}
        for y in range(H):
            for x in range(W):
                a = obj[y][x]
                if a is None or a in self.no_outline:
                    continue
                for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                    if not (0 <= nx < W and 0 <= ny < H):
                        continue  # frame edge stays open
                    b = obj[ny][nx]
                    if b is None or (b != a and self.z[b] < self.z[a] and (a, b) not in no_line):
                        self.tone[y][x] = 0
                        break

    def render(self, ramps, feat):
        img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        for y in range(H):
            for x in range(W):
                o = self.obj[y][x]
                if o is not None:
                    ramp = ramps[self.mat[o]]
                    img.putpixel((x, y), (*ramp[min(self.tone[y][x], len(ramp) - 1)], 255))
        for (x, y), ch in self.feat.items():
            c = ramps["skin"][int(ch)] if ch.isdigit() else feat[ch]
            img.putpixel((x, y), (*c, 255))
        return img


# ---------------------------------------------------------------- the bust
def draw_body(p):
    p.off = (0, 2)
    # chest: steel breastplate, red tabard on top
    p.fill("chest", "steel", [(20, 50), (44, 50), (46, 64), (18, 64)], 3)
    p.shade("chest", [(20, 50), (27, 50), (24, 64), (18, 64)], 4)
    p.shade("chest", [(38, 50), (44, 50), (46, 64), (40, 64)], 2)
    p.fill("tabard", "red", [(26, 53), (37, 53), (38, 64), (25, 64)], 3)
    p.shade("tabard", [(33, 53), (37, 53), (38, 64), (34, 64)], 2)
    p.line("tabard", [(26, 54), (26, 63)], 4)
    # gold emblem
    p.pixels("emblem", "gold", [(31, 57, 3), (30, 58, 2), (31, 58, 4), (32, 58, 2), (31, 59, 3),
                                (29, 59, 2), (33, 59, 1), (31, 60, 2), (31, 61, 1)])

    # cape over both shoulders, open in front
    p.fill("cape_l", "cape", [(0, 57), (5, 52), (12, 49), (21, 47), (27, 48), (28, 53), (24, 64), (0, 64)], 3)
    p.shade("cape_l", [(0, 59), (6, 55), (6, 64), (0, 64)], 2)
    p.line("cape_l", [(4, 53), (11, 50), (20, 48), (25, 48)], 4, width=2)
    p.shade("cape_l", [(0, 62), (24, 60), (24, 64), (0, 64)], 2)
    p.line("cape_l", [(9, 55), (7, 64)], 2)
    p.line("cape_l", [(17, 52), (16, 64)], 2)
    p.line("cape_l", [(18, 52), (17, 64)], 4)
    p.shade("cape_l", [(25, 50), (28, 53), (24, 64), (22, 64)], 2)

    p.fill("cape_r", "cape", [(38, 53), (42, 48), (50, 47), (57, 50), (63, 54), (63, 64), (39, 64)], 3)
    p.line("cape_r", [(43, 48), (50, 48), (56, 51), (60, 53)], 4, width=2)
    p.line("cape_r", [(45, 48), (50, 48)], 5)
    p.shade("cape_r", [(40, 61), (63, 60), (63, 64), (40, 64)], 2)
    p.shade("cape_r", [(52, 51), (63, 55), (63, 64), (54, 64)], 2)
    p.line("cape_r", [(48, 52), (50, 64)], 2)
    p.line("cape_r", [(57, 56), (59, 64)], 1)
    p.shade("cape_r", [(38, 53), (41, 52), (42, 64), (39, 64)], 2)

    # neck
    p.fill("neck", "skin", [(27, 36), (40, 33), (42, 52), (26, 52)], 2)
    p.shade("neck", [(27, 36), (40, 33), (41, 42), (33, 46), (27, 44)], 1)
    p.line("neck", [(28, 45), (28, 51)], 3)
    p.line("neck", [(38, 44), (36, 49)], 1)

    # gorget: steel collar ring
    p.fill("gorget", "steel", [(24, 47), (30, 50), (37, 50), (43, 46), (45, 51), (39, 55), (29, 55), (23, 51)], 3)
    p.shade("gorget", [(23, 47), (30, 50), (30, 55), (23, 52)], 4)
    p.line("gorget", [(25, 48), (29, 50)], 5)
    p.shade("gorget", [(38, 50), (44, 46), (45, 51), (39, 55)], 2)
    p.line("gorget", [(24, 52), (29, 54), (38, 54), (44, 51)], 2)

    # cape clasp
    p.fill("clasp", "gold", [(40, 50), (42, 49), (44, 51), (42, 53), (40, 52)], 2)
    p.dot("clasp", [(41, 50), (42, 50)], 4)
    p.dot("clasp", [(43, 52)], 1)
    p.off = (0, 0)


def draw_head(p):
    # face (3/4 view, turned to the viewer's left)
    face = [(22, 12), (19, 17), (18, 22), (18, 25), (19, 27), (18, 30), (18, 33), (19, 36),
            (20, 39), (22, 42), (24, 44), (28, 45), (32, 44), (36, 42), (40, 39), (44, 35),
            (45, 30), (45, 22), (43, 14), (37, 10), (29, 10)]
    p.fill("face", "skin", face, 3)
    # side plane (cheek to ear) in shadow, darker along the jaw
    p.shade("face", [(37, 20), (45, 20), (45, 30), (44, 35), (41, 39), (37, 42), (33, 44),
                     (34, 41), (37, 37), (38, 32), (36, 28)], 2)
    p.shade("face", [(42, 30), (45, 30), (44, 35), (41, 39), (37, 42), (35, 43), (38, 39), (41, 35)], 1)
    # lit planes
    p.shade("face", [(20, 28), (24, 29), (24, 33), (20, 34)], 4)  # far cheekbone
    p.shade("face", [(20, 17), (30, 15), (30, 21), (20, 22)], 4)  # forehead
    p.dot("face", [(24, 42), (25, 42), (26, 42), (25, 43)], 4)    # chin
    # nose: lit ridge, shadow side, tip and nostril
    p.line("face", [(26, 27), (26, 32)], 4)
    p.line("face", [(28, 28), (28, 33)], 2)
    p.dot("face", [(25, 33), (24, 34)], 4)
    p.dot("face", [(25, 35), (26, 35), (27, 35), (28, 34)], 2)
    p.dot("face", [(27, 34)], 1)
    # under the lower lip
    p.line("face", [(24, 40), (28, 40)], 2)

    # ear
    p.fill("ear", "skin", [(43, 25), (46, 24), (48, 26), (48, 31), (46, 34), (44, 35), (43, 33)], 2)
    p.line("ear", [(45, 27), (45, 32)], 1)
    p.dot("ear", [(46, 25), (47, 26)], 3)

    # hair mass
    hair = [(16, 22), (15, 19), (12, 15), (15, 13), (14, 9), (19, 9), (20, 4), (25, 6), (29, 1),
            (32, 4), (38, 1), (40, 5), (46, 3), (46, 8), (52, 8), (50, 13), (54, 17), (50, 19),
            (51, 24), (50, 29), (48, 30), (48, 25), (44, 23), (42, 24), (41, 29), (40, 29),
            (40, 19), (38, 15), (36, 19), (34, 15), (31, 19), (29, 15), (26, 18), (24, 15),
            (21, 20), (19, 19), (17, 22)]
    p.fill("hair", "hair", hair, 3)
    p.shade("hair", [(41, 10), (55, 10), (55, 31), (40, 31), (40, 18)], 2)    # back of the head
    p.shade("hair", [(12, 8), (30, 0), (34, 4), (18, 14)], 4)                 # lit crown
    # clump gaps (dark) and highlights (light) following the flow
    for pts in ([(46, 5), (41, 8), (37, 11), (35, 13), (34, 15)],
                [(39, 3), (34, 7), (31, 10), (29, 13), (29, 15)],
                [(32, 4), (28, 7), (25, 10), (24, 13), (24, 15)],
                [(24, 7), (20, 10), (18, 14), (18, 17)],
                [(50, 10), (46, 13), (43, 16), (41, 19)],
                [(53, 16), (49, 19), (47, 23)]):
        p.line("hair", pts, 1)
    for pts in ([(42, 5), (38, 8), (35, 12)],
                [(35, 4), (31, 7), (29, 11)],
                [(28, 6), (24, 9), (22, 12)],
                [(20, 9), (17, 13)],
                [(47, 9), (44, 12)],
                [(51, 14), (48, 17)]):
        p.line("hair", pts, 4, width=2)
    # under the fringe tips: a darker rim above the outline
    for y in range(H - 2):
        for x in range(W):
            if p.obj[y][x] == "hair" and p.obj[y + 2][x] == "face":
                p.tone[y][x] = min(p.tone[y][x], 2)
    p.dot("hair", [(31, 4), (32, 4), (25, 8), (38, 6), (37, 7), (18, 11), (45, 10)], 5)


def base():
    p = Portrait()
    draw_body(p)
    draw_head(p)
    # cast shadow of the fringe on the forehead
    for y in range(1, H):
        for x in range(W):
            if p.obj[y][x] == "face":
                if p.obj[y - 1][x] == "hair":
                    p.tone[y][x] = min(p.tone[y][x], 1)
                elif y > 1 and p.obj[y - 2][x] == "hair":
                    p.tone[y][x] = min(p.tone[y][x], 2)
    p.outline()
    return p


# ---------------------------------------------------------------- features
# Far eye (left) is narrower than the near eye (right): 3/4 view.
def mouth(p, rows, x=23, y=37):
    p.grid(x, y, rows)


EMOTIONS = {}


def emotion(fn):
    EMOTIONS[fn.__name__] = fn
    return fn


# Positions: far brow x19, near brow x29; far eye x20 (5 px), near eye x30
# (6 px), eyes at y25..27; mouth around x23, y37. Letters: see FEAT;
# digits = skin tone (1 = deep shadow, 2 = shadow).
@emotion
def neutral(p):
    p.grid(19, 23, ["bbbbb.", ".....b"])
    p.grid(29, 22, [".bbbbbb.", "bbbbbbbb"])
    p.grid(20, 25, [".kkkk", "kIiwk", ".ii2."])
    p.grid(30, 25, ["kkkkkk", "kIIiwk", ".iiw2."])
    p.grid(21, 26, ["L"])
    p.grid(31, 26, ["L"])
    mouth(p, ["mmmmm", ".111."])


@emotion
def happy(p):
    p.grid(19, 22, [".bbbb.", "b....b"])
    p.grid(29, 21, [".bbbbbb.", "b......b"])
    p.grid(20, 25, [".kkk.", "k...k", ".222."])
    p.grid(30, 25, [".kkkk.", "k....k", ".2222."])
    mouth(p, ["m.....m", ".mmmmm.", ".mTTTm.", "..mmm.."], x=22, y=36)
    p.grid(24, 40, ["222"])


@emotion
def angry(p):
    p.grid(19, 21, ["bb....", "bbbb..", "..bbbb", "....bb"])
    p.grid(29, 21, ["......bb", "....bbbb", "bbbbbb..", "bb......"])
    p.grid(20, 25, [".....", "kkkkk", "kIiw2"])
    p.grid(30, 25, ["......", "kkkkkk", "kIIiwk"])
    p.grid(21, 27, ["L"])
    p.grid(31, 27, ["L"])
    mouth(p, ["mmmmm", "mTTTm", "mmmmm"])


@emotion
def sad(p):
    p.grid(19, 22, ["....bb", "bbbb..", "......"])
    p.grid(29, 21, ["bb......", "..bbbbbb"])
    p.grid(20, 25, [".kkkk", "kWWWk", ".iI2."])
    p.grid(30, 25, ["kkkkkk", "kWWWWk", ".iIi2."])
    mouth(p, [".mmm.", "m...m"], y=38)


@emotion
def surprised(p):
    p.grid(19, 20, [".bbbb.", "b....b"])
    p.grid(29, 19, [".bbbbbb.", "b......b"])
    p.grid(20, 24, [".kkk.", "kwIwk", "kwiwk", ".222."])
    p.grid(30, 24, [".kkkk.", "kwwIwk", "kwwiwk", ".2222."])
    mouth(p, [".mm.", "mMMm", "mMMm", ".mm."], x=24, y=36)


@emotion
def suspicious(p):
    p.grid(19, 24, ["bbbbbb"])
    p.grid(29, 20, ["..bbbb..", ".b....bb", "b......."])
    p.grid(20, 26, ["kkkkk", "Iiwk."])
    p.grid(30, 25, ["kkkkkk", "IIiwwk", ".iiw2."])
    p.grid(30, 26, ["L"])
    mouth(p, ["....m", "mmmm.", ".11.."], y=36)


@emotion
def tired(p):
    p.grid(19, 23, ["bbbbbb"])
    p.grid(29, 23, ["bbbbbbbb"])
    p.grid(20, 26, ["kkkkk", ".iI2."])
    p.grid(30, 26, ["kkkkkk", ".iIi2."])
    p.grid(20, 28, [".222."])
    p.grid(30, 28, [".2222."])
    mouth(p, ["mmmm"], x=24, y=37)


def build(day3=False):
    ramps = RAMPS
    feat = FEAT
    if day3:
        flat = {f"{k}{i}": c for k, r in RAMPS.items() for i, c in enumerate(r)}
        pl = plague(flat)
        ramps = {k: [pl[f"{k}{i}"] for i in range(len(r))] for k, r in RAMPS.items()}
        feat = plague(FEAT, k=0.45)
    out = {}
    for name, fn in EMOTIONS.items():
        p = base()
        fn(p)
        out[name] = p.render(ramps, feat)
    return out


def strip(imgs):
    s = Image.new("RGBA", (W * len(imgs), H), (0, 0, 0, 0))
    for i, im in enumerate(imgs):
        s.alpha_composite(im, (i * W, 0))
    return s


def framed(imgs, scale, bg=(222, 196, 150)):
    pad = 4
    sheet = Image.new("RGBA", (pad + len(imgs) * (W + pad), H + 2 * pad), (90, 56, 36, 255))
    for i, im in enumerate(imgs):
        x = pad + i * (W + pad)
        sheet.paste((*bg, 255), (x, pad, x + W, pad + H))
        sheet.alpha_composite(im, (x, pad))
    return sheet.resize((sheet.width * scale, sheet.height * scale), Image.NEAREST)


if __name__ == "__main__":
    names = list(EMOTIONS)
    d1, d3 = build(), build(day3=True)
    strip([d1[n] for n in names]).save(HERE / "hero_portraits.png")
    (HERE / "gm").mkdir(exist_ok=True)
    for old in (HERE / "gm").glob("spr_portrait_hero_strip*.png"):
        old.unlink()
    strip([d1[n] for n in names]).save(HERE / "gm" / f"spr_portrait_hero_strip{len(names)}.png")
    top, bot = framed([d1[n] for n in names], 4), framed([d3[n] for n in names], 4)
    sheet = Image.new("RGBA", (top.width, top.height * 2))
    sheet.alpha_composite(top, (0, 0))
    sheet.alpha_composite(bot, (0, top.height))
    sheet.save(HERE / "hero_portraits_preview.png")
    framed([d1["neutral"]], 8).save(HERE / "hero_portrait_big.png")
    print("ok:", ", ".join(names))
