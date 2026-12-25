"""icon.py <in dir> <variant> : builds the 1024 px icon from the two cut-outs."""
import sys
from art import *
D, V = sys.argv[1], sys.argv[2]; S = 1024
drgb, da = cut(load(D + "Ided.W.png"), load(D + "Ided.B.png"), 4000); jrgb, ja = cut(load(D + "Ijunk.W.png"), load(D + "Ijunk.B.png"), 4000)
core = nd.binary_opening(ja > .5, iterations=3); ja = ja * nd.binary_dilation(core, iterations=6)
def star(cx, cy, n, r1, r2, seed, ss=2):
    rng = np.random.default_rng(seed); im = Image.new("L", (S * ss, S * ss)); p = []
    for i in range(2 * n):
        a = np.pi * (i + rng.uniform(-.16, .16)) / n; r = (r1 if i % 2 else r2) * rng.uniform(.93, 1.07); p.append(((cx + r * np.cos(a)) * ss, (cy + r * np.sin(a)) * ss))
    ImageDraw.Draw(im).polygon(p, fill=255); return np.asarray(im.resize((S, S), Image.LANCZOS), np.float32) / 255
dark = (.09, .06, .12)
if V == "a":
    bg = rays(S, S, 560, 430, 14, (1.0, .80, .10), (1.0, .60, .02), .1); r = radial(S, S, 560, 430, 760)[..., None]; bg = bg * (1 - r ** 2 * np.array([.12, .45, .55], np.float32))
else:
    cx, cy = 540, 500; bg = rays(S, S, cx, cy, 16, (.16, .68, 1.0), (.04, .50, .92), .1); r = radial(S, S, cx, cy, 760)[..., None]; bg = bg * (1 - .35 * r ** 3)
    for k, (r1, r2, c1, c2) in enumerate([(690, 520, (1.0, .36, .04), (.93, .16, .03)), (590, 440, (1.0, .74, .08), (1.0, .52, .04)), (500, 370, (1.0, .97, .66), (1.0, .88, .25))]):
        m = star(cx, cy, 13, r1, r2, 5 + k); q = radial(S, S, cx, cy, r1)[..., None]; fill = np.asarray(c1, np.float32) * (1 - q) + np.asarray(c2, np.float32) * q
        if k == 0: bg = bg * (1 - .45 * blur(m, 20)[..., None]); bg = over(bg, dark, grow(m, 10))
        bg = over(bg, fill, m)
def paste(bg, rgb, a, line, rim):
    bg = bg * (1 - .45 * blur(shift(a, 8, 18), 22)[..., None])
    if rim: bg = over(bg, (1, 1, 1), grow(a, line + rim))
    bg = over(bg, dark, grow(a, line)); return over(bg, rgb, a)
gap = nd.binary_fill_holes(nd.binary_closing(np.pad(da, 40, mode="edge") > .5, iterations=14))[40:-40, 40:-40] & (da < .5); lab, n = nd.label(gap); sz = np.bincount(lab.ravel()); sz[0] = 0
gap = blur(((sz[lab] > 0) & (sz[lab] < 9000)).astype(np.float32), 1.2); drgb = defringe(drgb, da, 4, 5); da = nd.minimum_filter(da, 5); drgb = over(drgb, dark, np.clip(gap * (1 - da) / np.maximum(gap * (1 - da) + da, 1e-3), 0, 1)); da = np.maximum(da, gap); jrgb = defringe(jrgb, ja, 2, 3)
Dd, Da = place(tone(drgb, 1.18, 1.08, 1.03), da, S, S, .90, 470, 556, 3); J, Ja = place(tone(jrgb, 1.25, 1.08, 1.05), ja, S, S, .58, 690, 226, -5)
img = paste(bg, Dd, Da, 11, 9); img = paste(img, J, Ja, 10, 8); v = radial(S, S, 512, 512, 760)[..., None] ** 3; img = img * (1 - .18 * v); save(img, f"cv/icon_{V}.png")
