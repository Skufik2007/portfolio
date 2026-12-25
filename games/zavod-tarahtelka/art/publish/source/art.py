"""Shared picture tools: cut-outs from white/black pairs, outlines, glow, rays, lettering."""
import os, glob
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from scipy import ndimage as nd
FONT = glob.glob(os.path.expandvars(r"%LOCALAPPDATA%\Roblox\Versions\*\content\fonts\Montserrat-Black.ttf"))[0]

def load(p, size=None):
    im = Image.open(p).convert("RGB")
    if size and im.size != size: im = im.resize(size, Image.LANCZOS)
    return np.asarray(im, np.float32) / 255
def blur(a, s):
    """Gaussian blur; wide ones run on a reduced copy."""
    k = int(s // 5) + 1 if s >= 6 else 1
    if k == 1: return nd.gaussian_filter(a, (s, s) + (0,) * (a.ndim - 2), mode="nearest", truncate=3)
    h, w = a.shape[:2]; one = a.ndim == 2; a3 = a[..., None] if one else a; out = []
    for i in range(a3.shape[2]):
        L = Image.fromarray(a3[..., i].astype(np.float32), "F").resize((w // k, h // k), Image.BOX)
        L = nd.gaussian_filter(np.asarray(L), s / k, mode="nearest", truncate=3); out.append(np.asarray(Image.fromarray(L, "F").resize((w, h), Image.BICUBIC)))
    return out[0] if one else np.dstack(out)
def coverage(w, b):
    """1 where the scene is solid, 0 where the plate behind it shows; plates are the two flat extremes."""
    d = (w - b).mean(2); return np.clip(1 - d / np.percentile(d, 99.5), 0, 1)
def cut(w, b, keep=0):
    """(rgb, alpha) of an object shot against a white and a black plate; keep > 0 drops specks smaller than that many pixels."""
    a = coverage(w, b); a = np.clip((a - .04) / .92, 0, 1)
    if keep:
        lab, n = nd.label(a > .5); sz = nd.sum(a > .5, lab, range(1, n + 1)); big = np.isin(lab, 1 + np.where(sz >= keep)[0]); a = a * nd.binary_dilation(big, iterations=2)
    c = np.where(a[..., None] > .02, b / np.maximum(a[..., None], .02), 0); c = np.clip(c, 0, 1)
    # colour is unknown outside: grow it from the nearest solid pixel so that soft edges stay clean
    idx = nd.distance_transform_edt(a < .9, return_distances=False, return_indices=True); return c[idx[0], idx[1]] * (a[..., None] < .9) + c * (a[..., None] >= .9), a
def over(bg, rgb, a, k=1):
    a = (a * k)[..., None]; return bg * (1 - a) + np.asarray(rgb, np.float32) * a
def grow(a, r):
    """Mask widened by r pixels with a smooth edge."""
    if r <= 0: return a
    ys, xs = np.where(a > .5)
    if not len(ys): return a * 0
    p = int(r) + 3; y0, y1, x0, x1 = max(0, ys.min() - p), ys.max() + p + 1, max(0, xs.min() - p), xs.max() + p + 1
    out = np.zeros_like(a); out[y0:y1, x0:x1] = np.clip(r + .5 - nd.distance_transform_edt(a[y0:y1, x0:x1] < .5), 0, 1); return blur(out, .7)
def shift(a, dx, dy):
    """Moves a picture by whole pixels."""
    h, w = a.shape[:2]; out = np.zeros_like(a); out[max(0, dy):h + min(0, dy), max(0, dx):w + min(0, dx)] = a[max(0, -dy):h + min(0, -dy), max(0, -dx):w + min(0, -dx)]; return out
def screen(bg, add):
    return 1 - (1 - np.clip(bg, 0, 1)) * (1 - np.clip(add, 0, 1))
def tone(c, sat=1.0, con=1.0, gain=1.0, mid=.45):
    g = c @ np.array([.3, .59, .11], np.float32); c = g[..., None] + (c - g[..., None]) * sat
    return np.clip((c * gain - mid) * con + mid, 0, 1)
def rays(h, w, cx, cy, n, c1, c2, turn=0.0, soft=.012):
    y, x = np.mgrid[0:h, 0:w].astype(np.float32); t = (np.arctan2(y - cy, x - cx) / (2 * np.pi) * n + turn) % 1
    k = np.clip((np.abs(t - .5) - .25) / soft / n * 8 + .5, 0, 1)[..., None]; return np.asarray(c1, np.float32) * k + np.asarray(c2, np.float32) * (1 - k)
def radial(h, w, cx, cy, r):
    y, x = np.mgrid[0:h, 0:w].astype(np.float32); return np.clip(np.hypot(x - cx, y - cy) / r, 0, 1)
def place(rgb, a, W, H, scale, x, y, rot=0, flip=False):
    """Puts a cut-out on an empty W x H canvas: its centre goes to (x, y)."""
    im = Image.fromarray((np.dstack([rgb, a]) * 255).astype(np.uint8), "RGBA")
    if flip: im = im.transpose(Image.FLIP_LEFT_RIGHT)
    pre = np.asarray(im, np.float32) / 255; pre[..., :3] *= pre[..., 3:]; im = [Image.fromarray(pre[..., i], "F") for i in range(4)]
    s = (round(im[0].width * scale), round(im[0].height * scale)); out = np.zeros((H, W, 4), np.float32)
    for i in range(4):
        L = im[i].resize(s, Image.LANCZOS).rotate(rot, Image.BICUBIC, expand=True); C = Image.new("F", (W, H)); C.paste(L, (round(x - L.width / 2), round(y - L.height / 2))); out[..., i] = np.asarray(C)
    al = np.clip(out[..., 3], 0, 1); return np.clip(out[..., :3] / np.maximum(al, .01)[..., None], 0, 1), al
def lettering(W, H, lines, rot=0.0, pivot=None, ss=2):
    """lines: (text, size, centre x, centre y, tracking). Returns a smooth mask of the letters."""
    im = Image.new("L", (W * ss, H * ss)); d = ImageDraw.Draw(im)
    for text, size, cx, cy, tr in lines:
        f = ImageFont.truetype(FONT, int(size * ss)); wd = [d.textlength(ch, font=f) for ch in text]; kern = [d.textlength(text[i:i + 2], font=f) - wd[i] - (wd[i + 1] if i + 1 < len(text) else 0) for i in range(len(text))]
        total = sum(wd) + sum(kern[:-1]) + tr * ss * (len(text) - 1); x = cx * ss - total / 2
        for ch, w0, k0 in zip(text, wd, kern): d.text((x, cy * ss), ch, font=f, fill=255, anchor="ls"); x += w0 + k0 + tr * ss
    if rot: im = im.rotate(rot, Image.BICUBIC, center=(pivot[0] * ss, pivot[1] * ss) if pivot else None)
    return np.asarray(im.resize((W, H), Image.LANCZOS), np.float32) / 255
def dress(bg, m, top, bottom, stroke=9, depth=10, edge=(.09, .07, .13), rim=None, shadow=.55):
    """Letters with a gradient, a thick dark outline, a solid drop side and a soft shadow."""
    H, W = m.shape; ys = np.where(m.max(1) > .5)[0]; y0, y1 = ys[0], ys[-1]
    g = np.clip((np.arange(H) - y0) / max(1, y1 - y0), 0, 1)[:, None, None]; fill = np.asarray(top, np.float32) * (1 - g) + np.asarray(bottom, np.float32) * g
    o = grow(m, stroke); side = o.copy()
    for i in range(1, depth + 1): side = np.maximum(side, shift(o, 0, i))
    bg = bg * (1 - shadow * blur(shift(side, 0, 10), 14)[..., None])
    if rim is not None: bg = over(bg, rim, grow(side, 5))
    bg = over(bg, edge, side); bg = over(bg, np.broadcast_to(fill, bg.shape), m)
    hi = np.clip(m - shift(m, 0, 4), 0, 1); return over(bg, (1, 1, 1), hi, .55)
def save(a, path, limit=None):
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)); im.save(path, optimize=True); n = os.path.getsize(path)
    print(os.path.basename(path), im.size, f"{n / 1e6:.2f} MB", "TOO BIG" if limit and n > limit else ""); return im

def defringe(img, m, px=2, out=2):
    """Edge pixels of a cut-out take the nearest colour from inside it, so no old background shows; thin details stay."""
    hard = m > .5; q = np.ones((3, 3)); core = nd.binary_erosion(hard, q, iterations=px, border_value=1); core |= hard & ~nd.binary_dilation(core, q, iterations=px + 1)
    if not core.any(): return img
    i = nd.distance_transform_edt(~core, return_distances=False, return_indices=True); edge = nd.binary_dilation(hard, iterations=out) & ~core
    return np.where(edge[..., None], img[i[0], i[1]], img)
