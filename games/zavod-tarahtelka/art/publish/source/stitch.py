"""stitch.py <dir> <out prefix> <width> <shot> [shot ...] : joins the tiles of a shot into one picture (exact reprojection, feathered seams)."""
import json, re, sys, os
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image

def coeffs(p, cw, ch, w, h):
    """Homography from canvas pixels to tile pixels for PIL's PERSPECTIVE transform."""
    g = {k: v for k, v in re.findall(r"(\w)=(\S+)", p)}
    t, H, W = float(g["t"]), float(g["H"]), float(g["W"])
    a, b, c = np.array([float(x) for x in g["r"].split(",")]).reshape(3, 3)
    D = np.array([[2 * W / cw, 0, -W], [0, -2 * H / ch, H], [0, 0, -1.0]])  # canvas pixel -> direction in camera space
    x, y, z = a @ D, b @ D, c @ D
    M = np.array([w / 2 * -z + x * h / 2 / t, h / 2 * -z - y * h / 2 / t, -z])
    return tuple((M / M[2, 2]).ravel()[:8]), M / M[2, 2]

def stitch(d, shot, cw, tiles):
    first = Image.open(os.path.join(d, tiles[0]["file"])); w, h = first.size
    g = {k: v for k, v in re.findall(r"(\w)=(\S+)", tiles[0]["p"])}
    ch = round(cw * float(g["H"]) / float(g["W"]))
    acc = np.zeros((ch, cw, 3), np.float32); ws = np.zeros((ch, cw), np.float32)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    f = np.minimum(np.minimum(xx, w - 1 - xx) - 2, np.minimum(yy, h - 1 - yy) - 2).clip(0, 70) / 70
    wt = Image.fromarray((f * f * (3 - 2 * f)).astype(np.float32), "F")
    for t in tiles:
        im = Image.open(os.path.join(d, t["file"])).convert("RGB"); c, M = coeffs(t["p"], cw, ch, w, h)
        q = np.linalg.inv(M) @ np.array([[0, w, w, 0], [0, 0, h, h], [1, 1, 1, 1.0]]); q = q[:2] / q[2]
        x0, y0 = max(0, int(q[0].min())), max(0, int(q[1].min())); x1, y1 = min(cw, int(q[0].max()) + 2), min(ch, int(q[1].max()) + 2)
        S = M @ np.array([[1, 0, x0], [0, 1, y0], [0, 0, 1.0]]); S = tuple((S / S[2, 2]).ravel()[:8]); size = (x1 - x0, y1 - y0)
        a = np.asarray(im.transform(size, Image.PERSPECTIVE, S, Image.BICUBIC), np.float32)
        k = np.asarray(wt.transform(size, Image.PERSPECTIVE, S, Image.BILINEAR), np.float32) + 0
        acc[y0:y1, x0:x1] += a * k[..., None]; ws[y0:y1, x0:x1] += k
    miss = float((ws < 1e-3).mean())
    return np.clip(acc / np.maximum(ws, 1e-3)[..., None], 0, 255).astype(np.uint8), miss

def job(a):
    d, prefix, shot, cw, tiles = a
    im, miss = stitch(d, shot, cw, tiles); Image.fromarray(im).save(prefix + shot + ".png", compress_level=1)
    return f"{shot} {im.shape[1]}x{im.shape[0]} uncovered {miss:.5f}"

if __name__ == "__main__":
    d, prefix, cw = sys.argv[1], sys.argv[2], int(sys.argv[3]); os.makedirs(os.path.dirname(prefix) or ".", exist_ok=True)
    meta = json.load(open(os.path.join(d, "meta.json"))); jobs = []
    for s in sys.argv[4:]:
        tiles = sorted((m for m in meta if m["shot"] == s), key=lambda m: m["tile"])
        if not tiles or len(tiles) != tiles[0]["n"]: print("incomplete", s, len(tiles)); continue
        jobs.append((d, prefix, s, cw, tiles))
    with ProcessPoolExecutor(3) as ex:
        for r in ex.map(job, jobs): print(r)
