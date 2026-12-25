"""Builds show_all.html: every hero animation next to the first version."""
import base64
from pathlib import Path
from PIL import Image

ART = Path(__file__).parent
NEW, OLD, V1 = ART / "pixellab/gm", ART / "gm", ART / "pixellab/draw_v1_11frames"
DIRS = [("s", "вниз"), ("e", "вправо"), ("n", "вверх"), ("w", "влево")]
OLD_NAME = {"s": "down", "e": "right", "n": "up", "w": "left"}


def cell(path, n, label, mode, scale):
    im = Image.open(path)
    assert im.width % n == 0, path
    data = base64.b64encode(path.read_bytes()).decode()
    return (f'<figure><canvas width="{im.width // n}" height="{im.height}" '
            f'style="width:{im.width // n * scale}px" data-n="{n}" data-mode="{mode}" '
            f'data-src="data:image/png;base64,{data}"></canvas><figcaption>{label}</figcaption></figure>')


def section(title, note, cells):
    return f'<section><h2>{title}</h2><p>{note}</p><div class="row">{"".join(cells)}</div></section>'


def row(fmt, n, mode, scale=3):
    return [cell(fmt(d), n, t, mode, scale) for d, t in DIRS]


body = "".join([
    section("Самая первая версия: ходьба", "17 декабря, нарисована кодом, 4 кадра",
            row(lambda d: OLD / f"spr_hero_walk_{OLD_NAME[d]}_strip4.png", 4, "old", 4)),
    section("Ходьба сейчас", "PixelLab, 8 кадров",
            row(lambda d: NEW / f"spr_hero_walk_{d}_strip8.png", 8, "walk")),
    section("Вытаскивание меча: первая версия", "22 декабря, 11 кадров, без шлейфа",
            row(lambda d: V1 / f"spr_hero_draw_{d}_strip11.png", 11, "draw1")),
    section("Вытаскивание меча сейчас", "24 кадра со шлейфом, 1,2 с, твои скорости 24 / 20 / 18",
            row(lambda d: NEW / f"spr_hero_draw_{d}_strip24.png", 24, "draw")),
])
JS = """
const slow=document.getElementById('slow');
const time={old:()=>150,walk:()=>110,draw1:i=>i%10?80:700,draw:i=>1000/(i<6?24:i<15?20:18)};
document.querySelectorAll('canvas').forEach(c=>{
  const im=new Image(),n=+c.dataset.n,m=c.dataset.mode,x=c.getContext('2d');let i=0;
  const step=()=>{x.clearRect(0,0,c.width,c.height);x.drawImage(im,-i*c.width,0);
    const wait=time[m](i)+(m==="draw"&&i===n-1?900:0);
    i=(i+1)%n;setTimeout(step,wait*(slow.checked?4:1));};
  im.onload=step;im.src=c.dataset.src;});
"""
CSS = """
body{margin:0;padding:24px;background:#23262b;color:#e8e4da;font:15px/1.4 system-ui,sans-serif}
h1{font-size:22px;margin:0 0 8px}h2{font-size:17px;margin:0}p{margin:2px 0 10px;color:#a9a69d}
section{margin-top:26px}.row{display:flex;flex-wrap:wrap;gap:12px}
figure{margin:0;padding:8px;background:#4a5148;border-radius:6px;text-align:center}
canvas{image-rendering:pixelated;display:block;margin:auto}figcaption{margin-top:4px;font-size:13px}
"""
(ART / "show_all.html").write_text(
    f'<!DOCTYPE html><html lang="ru"><meta charset="utf-8"><title>Анимации героя</title><style>{CSS}</style>'
    f'<h1>Анимации героя</h1><label><input type="checkbox" id="slow"> замедлить в 4 раза</label>'
    f'{body}<script>{JS}</script></html>', encoding="utf-8")
