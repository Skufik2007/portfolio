"""cover.py <scenes> <in dir> <out dir>: grades the joined scenes and puts the lettering on them."""
import sys
from art import *
W, H = 1920, 1080
HERO = np.array([[0, 0, 1], [1, 0, 0], [0, 1, 0], [0, 1, 1], [1, 1, 0]], np.float32)
LUM = np.array([.3, .59, .11], np.float32)
def masks(path):
    """Soft masks of the flat mask colours; look-alike colours of the scene are left out."""
    m = load(path); out = []
    for c in HERO:
        near = np.abs(m - c).max(2); seed = near < .03
        if seed.sum() < 400: out.append(np.zeros((H, W), np.float32)); continue
        a = (near < .4) & nd.binary_dilation(seed, iterations=2); lab, n = nd.label(a); sz = np.bincount(lab.ravel()); sz[0] = 0
        g = sz[lab] > 250; p = np.pad(g, 6, mode="edge"); g = nd.binary_closing(p, nd.generate_binary_structure(2, 1), iterations=4)[6:-6, 6:-6]; out.append(blur(g.astype(np.float32), .8))
    return out
def box(x0, x1, y0, y1, s=40):
    m = np.zeros((H, W), np.float32); m[y0:y1, x0:x1] = 1; return blur(m, s)
def scene(k):
    F = load(D + k + ".F.png", (W, H)); w, b = load(f"{D}{k}.W.png"), load(f"{D}{k}.B.png")
    solid = blur(coverage(w, b), .7); warm = np.clip((F[..., 0] - F[..., 2] + .02) / .22, 0, 1); fire = np.clip(np.maximum((1 - solid) * warm * 1.6, np.clip((F @ LUM - .60) / .15, 0, 1) * np.clip((F[..., 0] - F[..., 2]) / .12, 0, 1)), 0, 1)
    hs = masks(f"{D}{k}.M.png"); n = f"{D}{k}.N.png"; hs = [h for h in hs if h.max() > .5]
    al = masks(n)[0] if os.path.exists(n) else np.clip(sum(hs), 0, 1); fire = fire * (1 - np.clip(sum(hs), 0, 1)); return F, np.maximum(solid, warm), fire, hs, np.maximum(al, np.clip(sum(hs), 0, 1))
def sky(F, solid, top, low, y1=.75, keep=.55):
    """Recolours the sky with a gradient and keeps part of its clouds."""
    g = np.clip(np.arange(H) / H / y1, 0, 1)[:, None, None]; col = np.asarray(top, np.float32) * (1 - g) + np.asarray(low, np.float32) * g
    lum = (F @ LUM)[..., None]; c = col * (1 - keep) + col * lum / .62 * keep + np.clip(lum - .72, 0, 1) * 1.2 * keep
    return defringe(F, solid) * solid[..., None] + np.clip(c, 0, 1) * (1 - solid[..., None])
def bloom(img, solid, thr=.80, s=18, k=.5):
    """Glow of bright solid things (fire, lamps); the sky does not glow."""
    hot = (np.clip(img @ LUM - thr, 0, 1) / (1 - thr) * solid)[..., None] * img; return screen(img, blur(hot, s) * k + blur(hot, s * 3) * k * .5)
def pop(img, hs, fire, line=4, col=(.07, .05, .10), dark=.86, soft=1.4, lift=1.0, rim=0):
    """Heroes stay sharp and bright with an outline, the rest steps back; fire keeps its strength."""
    allm = np.clip(sum(hs), 0, 1); back = img
    if soft:                                         # blur without hero colours leaking over their edges
        k = blur(1 - allm, soft)[..., None]; far = blur(img * (1 - allm[..., None]), soft) / np.maximum(k, .02); back = img * .3 + np.where(k > .05, far, img) * .7
    f = blur(fire, 6)[..., None]; out = back * (dark + (1 - dark) * f); out = screen(out, f * np.array([.20, .07, 0], np.float32))
    out = out * (1 - .35 * blur(shift(allm, 5, 12), 14)[..., None])
    if rim: out = over(out, (1, 1, 1), grow(allm, line + rim))
    for h in hs: out = over(out, col, grow(h, line)) if not rim else over(out, col, grow(h, line) * grow(allm, line))
    for h in hs: out = over(out, tone(defringe(img, h), 1.12, 1.05, lift), h)
    if len(hs) > 1:                                  # a thin line where one hero covers another
        edge = np.clip(sum(np.clip(grow(h, 2) - h, 0, 1) for h in hs) - np.clip(grow(allm, 2) - allm, 0, 1) * 9, 0, 1) * allm; out = over(out, col, edge, .8)
    return out
def flame(img, fire, k=.6):
    """Maps the brightness of the fire to deep orange, orange, yellow and near white."""
    l = np.clip(img @ LUM, 0, 1); xs = [0, .35, .55, .72, .88, 1]; ys = np.array([[.35, .05, .02], [.85, .22, .03], [1, .46, .05], [1, .74, .13], [1, .93, .42], [1, 1, .84]])
    col = np.dstack([np.interp(l, xs, ys[:, i]) for i in range(3)]).astype(np.float32); f = blur(fire, 3)[..., None] * k; return img * (1 - f) + col * f
def vignette(img, k=.20, p=2.6):
    y, x = np.mgrid[0:H, 0:W].astype(np.float32); r = np.hypot((x / W - .5) * 1.15, y / H - .48) / .74; return img * (1 - k * np.clip(r, 0, 1.2)[..., None] ** p)
YEL, ORA, WHI = (1.0, .93, .28), (1.0, .56, .06), (1, 1, 1)
def title(k):
    F, solid, fire, h, _ = scene(k); img = sky(F, solid, (.05, .42, .86), (.62, .90, .98)); img = tone(img, 1.12, 1.05); img = flame(img, fire * box(700, 1300, 380, 830)); img = bloom(img, solid)
    img = pop(img, h, fire, dark=.92, rim=4); img = vignette(img)
    m = lettering(W, H, [("ЗАВОД", 112, 704, 134, 6)], 3, pivot=(704, 200)); img = dress(img, m, WHI, (.78, .89, 1), 10, 10, rim=WHI)
    m = lettering(W, H, [("«ТАРАХТЕЛКА»", 145, 704, 278, 0)], 3, pivot=(704, 200)); return dress(img, m, YEL, ORA, 12, 12, rim=WHI)
def blast(k):
    F, solid, fire, h, _ = scene(k)
    for m in [F, solid, fire] + h: m[395:515, 1866:1920] = m[395:515, 1812:1866][:, ::-1] if not any(m is q for q in h) else 0
    img = sky(F, solid, (.04, .38, .84), (.66, .90, .98)); img = tone(img, 1.12, 1.06); img = flame(img, fire * box(1040, 1920, 0, 860), .7); img = bloom(img, solid, .80, 22, .4)
    img = pop(img, h, fire, soft=1.0, rim=4); img = vignette(img)
    m = lettering(W, H, [("БАБАХ!", 225, 1090, 232, 2)], 5, pivot=(1090, 165)); return dress(img, m, YEL, (1.0, .30, .05), 15, 16, rim=WHI)
def parade(k):
    F, solid, fire, h, _ = scene(k); img = sky(F, solid, (.05, .40, .86), (.70, .92, .98)); img = tone(img, 1.12, 1.05); img = bloom(img, solid)
    img = pop(img, h, fire, dark=.88, soft=1.8, rim=4); img = vignette(img)
    m = lettering(W, H, [("СОБЕРИ ВСЕ ДРОНЫ!", 130, 960, 172, 1)], 0); return dress(img, m, YEL, ORA, 12, 12, rim=WHI)
def lines(k):
    F, solid, fire, h, _ = scene(k); img = sky(F, solid, (.05, .42, .86), (.66, .91, .98)); img = tone(img, 1.14, 1.05); img = bloom(img, solid)
    img = pop(img, h, fire, soft=0, dark=.95, rim=4); img = vignette(img)
    m = lettering(W, H, [("СТРОЙ ЗАВОД!", 160, 780, 196, 2)], 2, pivot=(780, 150)); return dress(img, m, YEL, ORA, 12, 13, rim=WHI)
def bench(k):
    F, solid, fire, h, al = scene(k)
    c = (slice(530, 740), slice(1462, 1562)); fork = nd.binary_dilation(np.abs(load(f"{D}{k}.N.png")[c] - HERO[0]).max(2) < .05, iterations=1); i = int(np.argmax([m[c].mean() for m in h])); h[i][c] = np.maximum(h[i][c], blur(fork.astype(np.float32), .8))
    away = al[325:465, 1880:1920] < .5
    for m in (F, solid, fire): m[325:465, 1880:1920][away] = m[185:325, 1880:1920][away]
    lamp = F[100:360, 1262:1606]; med = np.dstack([nd.median_filter(lamp[..., i], 15) for i in range(3)]); green = (med[..., 1] > med[..., 0] + .12) & (med[..., 1] > med[..., 2] + .12)
    thin = nd.binary_dilation(nd.white_tophat(lamp @ LUM, size=9) > .010, iterations=2) & green; thin = blur(thin.astype(np.float32), .7)[..., None]; F[100:360, 1262:1606] = med * thin + lamp * (1 - thin)
    img = sky(F, solid, (.20, .10, .36), (1.0, .56, .26), .62, .45); al = al[..., None]
    dusk = tone(img, .95, 1.0) * np.array([.72, .58, .82], np.float32); img = defringe(img, al[..., 0], 4, 3) * al + dusk * (1 - al); img = tone(img, 1.08, 1.05); img = bloom(img, solid * box(1300, 1560, 230, 330, 12), .80, 30, 1.0)
    img = pop(img, h, fire, dark=.94, soft=0, rim=4); img = vignette(img, .35)
    y, x = np.mgrid[0:H, 0:W].astype(np.float32); cone = np.clip(1 - np.abs(x - 1430) / (90 + np.clip(y - 300, 0, None) * .75), 0, 1) ** .8 * np.clip((y - 290) / 40, 0, 1) * np.clip(1 - (y - 300) / 620, 0, 1)
    img = screen(img, blur(cone, 10)[..., None] * np.array([1, .78, .42], np.float32) * .20)
    l = F @ LUM; near = box(1090, 1420, 600, 900, 26)
    part = l[560:940, 1050:1460]; base = nd.minimum_filter(nd.gaussian_filter(part, 1.0), 11); base = nd.gaussian_filter(nd.maximum_filter(base, 11), 4); streak = np.zeros((H, W), np.float32)
    streak[560:940, 1050:1460] = np.clip((part - base - .10) / .28, 0, 1) * np.clip((part - .62) / .2, 0, 1); streak *= near
    img = screen(img, streak[..., None] * np.array([1, .93, .66], np.float32)); img = screen(img, blur(streak, 9)[..., None] * np.array([1, .62, .2], np.float32) * .9)
    m = lettering(W, H, [("ПАЯЙ С ДЕДОМ!", 124, 640, 186, 1)], 2, pivot=(640, 145)); return dress(img, m, YEL, ORA, 12, 12, rim=WHI)
JOBS = {"T": title, "R": blast, "P": parade, "L": lines, "E": bench}
if __name__ == "__main__":
    D, O = sys.argv[2], sys.argv[3]; os.makedirs(O, exist_ok=True)
    for k in sys.argv[1]: save(JOBS[k](k), f"{O}{k}.png")
