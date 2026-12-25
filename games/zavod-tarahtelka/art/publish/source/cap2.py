"""cap2.py <log tag> <out dir> <max seconds> : grabs the Studio window in the background and keeps the last frame before every coloured slate."""
import sys, time, glob, os, re, json
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import rx
tag, out, limit = sys.argv[1], sys.argv[2], float(sys.argv[3])
os.makedirs(out, exist_ok=True)
log = glob.glob(os.path.expandvars(rf"%LOCALAPPDATA%\Roblox\logs\*_{tag}_last.log"))[0]
f = open(log, "rb"); f.seek(0, 2)
pool = ThreadPoolExecutor(4); buf = b""; t0 = time.time(); done = None; n = 0; rect = None; prev = None; last = ""; k = 0
lines_, got = [], {}
def kind(p):
    """'g' / 'm' for a slate colour, '' for a picture; p is an array of RGB samples."""
    r, g, b = p[..., 0].astype(int), p[..., 1].astype(int), p[..., 2].astype(int)
    if ((g - r > 90) & (g - b > 90)).all(): return "g"
    if ((r - g > 90) & (b - g > 90)).all(): return "m"
    return ""
def save(im, name): im.save(os.path.join(out, name), compress_level=1)
while time.time() - t0 < limit and not (done and time.time() > done + 0.6):
    im = rx.window(); n += 1
    buf += f.read(); *ls, buf = buf.split(b"\n")
    for l in ls:
        s = l.decode("utf-8", "replace")
        if "[PHOTO]" not in s and "CreatorError" not in s: continue
        m = re.search(r"shot=(\S+) tile=(\d+)/(\d+) (.*)", s)
        if m: lines_.append((m.group(1), int(m.group(2)), int(m.group(3)), m.group(4).strip())); continue
        print(s[11:19], s.split("] ", 1)[-1].strip()[:300], flush=True)
        if "[PHOTO] done" in s: done = time.time()
    a = np.asarray(im)
    if rect is None:
        c = a[600:690:9, 1000:1100:9]
        if kind(c) != "m": continue
        r, g, b = a[..., 0].astype(int), a[..., 1].astype(int), a[..., 2].astype(int); d = (r - g > 90) & (b - g > 90)
        ys, xs = np.where(d.mean(1) > .3)[0], np.where(d.mean(0) > .3)[0]
        rect = (int(xs[0]), int(ys[0]), int(xs[-1]) + 1, int(ys[-1]) + 1); last = "m"; print("viewport", rect, flush=True); continue
    x0, y0, x1, y1 = rect; now = kind(a[y0 + 20:y1 - 20:90, x0 + 20:x1 - 20:150])
    if now == "":
        prev = im
    elif prev is not None:                       # picture -> slate: the previous frame is the shot
        k += 1
        while ("g" if k % 2 else "m") != now: print("LOST", k, flush=True); k += 1
        got[k] = f"{k:03d}.png"; pool.submit(save, prev.crop(rect), got[k]); prev = None
    last = now
pool.shutdown(); meta = []
for i, (shot, tile, cnt, p) in enumerate(lines_, 1):
    if i in got: meta.append({"shot": shot, "tile": tile, "n": cnt, "file": got[i], "p": p})
    else: print("NO FRAME", i, shot, tile)
if len(lines_) != k: print("COUNT MISMATCH log", len(lines_), "slates", k)
json.dump(meta, open(os.path.join(out, "meta.json"), "w"))
print("saved", len(meta), "of", len(lines_), "frames", n, "fps %.1f" % (n / (time.time() - t0)), "sec %.0f" % (time.time() - t0))
