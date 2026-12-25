"""sheet.py <dir> <out.jpg> [cols] [width] [regex] : contact sheet of captured frames."""
import sys, glob, os, re
from PIL import Image, ImageDraw, ImageFont
d, out = sys.argv[1], sys.argv[2]; cols = int(sys.argv[3]) if len(sys.argv) > 3 else 4; w = int(sys.argv[4]) if len(sys.argv) > 4 else 480
rx = re.compile(sys.argv[5]) if len(sys.argv) > 5 else None
import json
if os.path.exists(d + "/meta.json"):
    L = [(m["shot"] + ("" if m["n"] == 1 else ".%02d" % m["tile"]), os.path.join(d, m["file"])) for m in json.load(open(d + "/meta.json"))]
else: L = [(os.path.basename(f)[:-4], f) for f in sorted(glob.glob(d + "/*.png"), key=os.path.getmtime)]
ims = [(n, Image.open(f).convert("RGB")) for n, f in L if not rx or rx.search(n)]
h = int(w * ims[0][1].height / ims[0][1].width)
S = Image.new("RGB", (cols * w, -(-len(ims) // cols) * h)); D = ImageDraw.Draw(S); F = ImageFont.truetype("arialbd.ttf", 20)
for i, (n, im) in enumerate(ims):
    x, y = i % cols * w, i // cols * h
    S.paste(im.resize((w, h), Image.LANCZOS), (x, y)); D.text((x + 6, y + 4), n, font=F, fill="white", stroke_width=3, stroke_fill="black")
S.save(out, quality=88); print(S.size, len(ims))
