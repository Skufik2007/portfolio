// Комната-место «Разбитая деревня»: земля, постройки, самолёт, остовы, огонь и дым.
// Раскладку строит rooms.ts (buildVillage), здесь рисование и живой фон.
// Земля печётся один раз на холст; воронки, обломки и поваленные деревья допечатываются на него
// и остаются до конца комнаты.
import { mulberry32, roadDistance, villageRoads, type Crow, type Prop, type VillageScene } from "./rooms";
import { blot, canvas, drawWreckTank, ease, flame, glow, ground, pick, plank, shard, smoke, spot, TAU, type G, type SceneEvents } from "./scenekit";
import type { Obstacle, Rect, Tank } from "./types";

const FALL = 0.55; // секунд падает дерево

// ---------- земля ----------

function bake(g: G, s: VillageScene) {
  const { w, h } = s;
  const rnd = mulberry32(s.seed ^ 0x7f4a);
  const rr = (a: number, b: number) => a + rnd() * (b - a);
  const roads = villageRoads(w, h, s.mirror);

  // луг: пятна сухой травы, свежей зелени и голой земли
  g.fillStyle = "#666b3c";
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 150; i++) {
    const rgb = pick(["132,128,66", "78,92,44", "116,98,58", "92,104,50", "140,122,70"], rnd());
    const r = rr(50, 170);
    spot(g, rgb, rnd() * w, rnd() * h, r, r * rr(0.5, 1), rr(0.25, 0.55));
  }

  // огороды рядом с домами: гряды с зеленью
  for (const q of s.houses) {
    const left = q.x + q.w / 2 < w / 2;
    const gw = Math.min(150, q.w * 0.7);
    const gx = left ? q.x : q.x + q.w - gw;
    const gy = q.y < h / 2 ? q.y + q.h + 66 : q.y - 158;
    if (roadDistance(roads, gx + gw / 2, gy + 46) < 100) continue;
    g.fillStyle = "#4e3d28";
    g.fillRect(gx, gy, gw, 92);
    for (let y = gy + 9; y < gy + 90; y += 18) {
      g.fillStyle = "#6b5437";
      g.fillRect(gx + 4, y - 4, gw - 8, 8);
      for (let x = gx + 12; x < gx + gw - 6; x += 15) {
        if (rnd() < 0.25) continue;
        g.fillStyle = pick(["#7c9a44", "#5f8238", "#93a850"], rnd());
        blot(g, x + rr(-2, 2), y + rr(-2, 2), rr(3.5, 6), rnd, 0.35);
        g.fill();
      }
    }
  }

  // вытоптанные дворы
  for (const q of [...s.houses, ...s.ruins]) {
    spot(g, "138,112,74", q.x + q.w / 2, q.y + q.h / 2, q.w * 0.95, q.h * 1.05, 0.75);
  }

  // дороги: обочина, полотно, светлая середина, колеи
  const stroke = (p: { x: number; y: number }[], lw: number, style: string, dx = 0) => {
    g.strokeStyle = style;
    g.lineWidth = lw;
    g.lineJoin = "round";
    g.lineCap = "round";
    g.beginPath();
    p.forEach((q, i) => {
      const n = p[Math.min(p.length - 1, i + 1)];
      const o = p[Math.max(0, i - 1)];
      const a = Math.atan2(n.y - o.y, n.x - o.x) + Math.PI / 2;
      const x = q.x + Math.cos(a) * dx;
      const y = q.y + Math.sin(a) * dx;
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    });
    g.stroke();
  };
  for (const p of roads) {
    for (const q of p) spot(g, "104,82,52", q.x + rr(-14, 14), q.y + rr(-14, 14), rr(62, 86), rr(58, 80), 0.5);
  }
  for (const p of roads) stroke(p, 84, "#8d7148");
  for (const p of roads) {
    for (const q of p) {
      g.fillStyle = "#8d7148";
      blot(g, q.x + rr(-22, 22), q.y + rr(-22, 22), rr(28, 40), rnd, 0.3);
      g.fill();
    }
  }
  for (const p of roads) stroke(p, 46, "rgba(178, 148, 98, 0.45)");
  for (const p of roads) {
    for (const dx of [-24, 24]) {
      stroke(p, 13, "rgba(84, 62, 38, 0.5)", dx);
      stroke(p, 3, "rgba(196, 166, 114, 0.35)", dx - 7);
      // отпечатки траков
      g.setLineDash([3, 7]);
      g.lineCap = "butt";
      stroke(p, 11, "rgba(58, 42, 26, 0.3)", dx);
      g.setLineDash([]);
    }
  }

  // россыпь камешков и комьев
  for (let i = 0; i < 900; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const near = roadDistance(roads, x, y) < 52;
    g.fillStyle = near ? pick(["#a98d60", "#6d5536", "#b9a076"], rnd()) : pick(["#565a34", "#84844e", "#4b4f2d"], rnd());
    const r = rr(1, near ? 3.2 : 2.6);
    g.fillRect(x, y, r * 1.4, r);
  }

  // трава пучками, цветы; на дорогах и под домами её нет
  g.lineCap = "round";
  for (let i = 0; i < 2300; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    if (roadDistance(roads, x, y) < 50 + rnd() * 16) continue;
    if ([...s.houses, ...s.ruins].some((q) => x > q.x - 8 && x < q.x + q.w + 8 && y > q.y - 8 && y < q.y + q.h + 8)) continue;
    g.strokeStyle = pick(["#8d9450", "#4d5a2b", "#a39c58", "#6d7f3a", "#59682f"], rnd());
    g.lineWidth = rr(1, 1.9);
    g.beginPath();
    for (let k = 0; k < 4; k++) {
      const a = -Math.PI / 2 + rr(-0.8, 0.8);
      const l = rr(5, 12);
      g.moveTo(x + k * 1.6 - 3, y);
      g.lineTo(x + k * 1.6 - 3 + Math.cos(a) * l, y + Math.sin(a) * l);
    }
    g.stroke();
    if (rnd() < 0.05) {
      const col = pick(["#e8d35c", "#e6e2cf", "#cf6a4a"], rnd());
      for (let k = 0; k < 5; k++) {
        g.fillStyle = col;
        g.beginPath();
        g.arc(x + rr(-13, 13), y + rr(-11, 9), rr(1.4, 2.2), 0, TAU);
        g.fill();
      }
    }
  }

  for (const q of s.houses) bakeHouseFloor(g, q, rnd);
  for (const q of s.ruins) bakeRuinFloor(g, q, rnd);

  // борозда от самолёта: он пропахал землю хвостом вперёд от края комнаты
  if (s.plane) {
    const { x, y, dir, len } = s.plane;
    const x1 = x + dir * (len / 2 - 40);
    const x0 = dir > 0 ? 30 : w - 30;
    const n = 26;
    for (let i = 0; i < n; i++) {
      const u = i / n;
      const px = x0 + (x1 - x0) * u;
      spot(g, "52,38,24", px, y + Math.sin(i * 0.9) * 8, 46, 34 + u * 18, 0.35 + u * 0.3);
    }
    for (let i = 0; i < 90; i++) {
      const u = rnd();
      const sd = rnd() < 0.5 ? -1 : 1;
      g.fillStyle = pick(["#6b5032", "#4a3621", "#85683f"], rnd());
      blot(g, x0 + (x1 - x0) * u, y + sd * (30 + u * 16 + rr(-5, 12)), rr(3, 9), rnd, 0.35);
      g.fill();
    }
    spot(g, "22,17,12", x, y, len * 0.6, 150, 0.6);
    for (let i = 0; i < 26; i++) shard(g, x + rr(-len * 0.6, len * 0.6), y + rr(-190, 190), rr(4, 13), rnd, ["#8e9791", "#5d665f", "#3a403b"]);
  }

  for (const p of s.puddles) bakePuddle(g, p.x, p.y, p.r, p.a, rnd);
  for (let i = 0; i < 8; i++) crater(g, rr(120, w - 120), rr(140, h - 260), rr(20, 38), rnd);

  bakeRampart(g, s, rnd);
}

function bakeHouseFloor(g: G, q: Rect, rnd: () => number) {
  g.fillStyle = "#3d3021";
  g.fillRect(q.x + 6, q.y + 6, q.w - 12, q.h - 12);
  for (let y = q.y + 8; y < q.y + q.h - 14; y += 12) {
    g.fillStyle = pick(["#5c4830", "#523f29", "#665036"], rnd());
    g.fillRect(q.x + 8, y, q.w - 16, 10);
  }
}

function bakeRuinFloor(g: G, q: Rect, rnd: () => number) {
  g.fillStyle = "#4a3c2b";
  g.fillRect(q.x, q.y, q.w, q.h);
  for (let y = q.y + 4; y < q.y + q.h - 6; y += 14) {
    for (let x = q.x + 4; x < q.x + q.w - 6; ) {
      const l = 34 + rnd() * 60;
      if (rnd() < 0.82) {
        g.fillStyle = pick(["#7a6342", "#6b5638", "#866d49", "#5b482f"], rnd());
        g.fillRect(x, y, Math.min(l, q.x + q.w - 6 - x), 12);
      }
      x += l + 2;
    }
  }
  spot(g, "18,14,10", q.x + q.w * 0.5, q.y + q.h * 0.42, q.w * 0.45, q.h * 0.4, 0.75);
  for (let i = 0; i < 9; i++) plank(g, q.x + q.w * (0.15 + rnd() * 0.7), q.y + q.h * (0.15 + rnd() * 0.7), 30 + rnd() * 50, rnd() * 3, pick(["#33261a", "#4c3a26", "#8a7048"], rnd()));
  for (let i = 0; i < 46; i++) brick(g, q.x + rnd() * q.w, q.y + rnd() * q.h, rnd);
  for (let i = 0; i < 26; i++) {
    const a = rnd() * TAU;
    brick(g, q.x + q.w / 2 + Math.cos(a) * q.w * 0.6, q.y + q.h / 2 + Math.sin(a) * q.h * 0.6, rnd);
  }
}

const BRICKS = ["#a35c42", "#8c4a35", "#b8755a", "#7a4634", "#9d8a78"] as const;
function brick(g: G, x: number, y: number, rnd: () => number) {
  g.save();
  g.translate(x, y);
  g.rotate(rnd() * TAU);
  const l = 6 + rnd() * 6;
  g.fillStyle = "rgba(0,0,0,0.32)";
  g.fillRect(-l / 2 + 1.5, -1, l, 5.5);
  g.fillStyle = pick(BRICKS, rnd());
  g.fillRect(-l / 2, -2.5, l, 5);
  g.restore();
}

function bakePuddle(g: G, x: number, y: number, r: number, a: number, rnd: () => number) {
  // контур из нескольких кругов: гладкий и неправильный
  const lobes = Array.from({ length: 6 }, () => {
    const q = rnd() * TAU;
    const d = r * (0.2 + rnd() * 0.45);
    return { x: Math.cos(q) * d, y: Math.sin(q) * d, r: r * (0.4 + rnd() * 0.28) };
  });
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.scale(1.3, 0.8);
  const fill = (grow: number, style: string | CanvasGradient) => {
    g.fillStyle = style;
    g.beginPath();
    for (const l of [...lobes, { x: 0, y: 0, r: r * 0.62 }]) {
      g.moveTo(l.x + l.r + grow, l.y);
      g.arc(l.x, l.y, l.r + grow, 0, TAU);
    }
    g.fill();
  };
  fill(12, "rgba(66, 47, 28, 0.35)");
  fill(5, "rgba(66, 47, 28, 0.6)");
  const q = g.createLinearGradient(-r, -r, r * 0.8, r);
  q.addColorStop(0, "#6f8f98");
  q.addColorStop(0.5, "#4d6c74");
  q.addColorStop(1, "#38505a");
  fill(0, q);
  // отражение неба
  g.strokeStyle = "rgba(216, 234, 236, 0.55)";
  g.lineCap = "round";
  for (const [k, lw] of [[0.55, 3], [0.36, 2]]) {
    g.lineWidth = lw;
    g.beginPath();
    g.arc(0, 0, r * k, 3.5, 4.6);
    g.stroke();
  }
  g.restore();
}

function crater(g: G, x: number, y: number, r: number, rnd: () => number) {
  spot(g, "30,22,14", x, y, r * 2.1, r * 2.1, 0.5);
  g.fillStyle = "rgba(120, 94, 60, 0.9)";
  blot(g, x, y, r * 1.12, rnd, 0.16);
  g.fill();
  g.fillStyle = "#4b3823";
  blot(g, x + 1, y + 1, r * 0.86, rnd, 0.1);
  g.fill();
  g.fillStyle = "#2c2015";
  blot(g, x - r * 0.1, y - r * 0.12, r * 0.55, rnd, 0.12);
  g.fill();
  g.strokeStyle = "rgba(196, 160, 108, 0.5)";
  g.lineWidth = 2;
  g.beginPath();
  g.arc(x, y, r * 0.9, 0.2, 1.7);
  g.stroke();
  for (let i = 0; i < 12; i++) {
    const a = rnd() * TAU;
    const d = r * (1.1 + rnd() * 0.8);
    g.fillStyle = pick(["#6b5032", "#4a3621", "#8a6d45"], rnd());
    blot(g, x + Math.cos(a) * d, y + Math.sin(a) * d, 1.5 + rnd() * 3.5, rnd, 0.3);
    g.fill();
  }
}

// край комнаты: бруствер из мешков с землёй, проёмы дверей свободны
function bakeRampart(g: G, s: VillageScene, rnd: () => number) {
  const { w, h } = s;
  const d0 = w / 2 - 100;
  const d1 = w / 2 + 100;
  const bag = (x: number, y: number, a: number) => {
    g.save();
    g.translate(x, y);
    g.rotate(a + (rnd() - 0.5) * 0.16);
    g.fillStyle = pick(["#9c8a5e", "#8c7b52", "#a89668", "#7f7049"], rnd());
    g.strokeStyle = "rgba(40, 32, 18, 0.7)";
    g.lineWidth = 1.5;
    g.beginPath();
    g.roundRect(-14, -7, 28, 14, 6);
    g.fill();
    g.stroke();
    g.fillStyle = "rgba(255, 240, 200, 0.18)";
    g.fillRect(-10, -5, 20, 3);
    g.restore();
  };
  // тень на землю
  g.fillStyle = "rgba(20, 16, 8, 0.32)";
  g.fillRect(0, 0, w, 40);
  g.fillRect(0, 0, 40, h);
  g.fillStyle = "#4a3f28";
  g.fillRect(0, 0, d0, 26);
  g.fillRect(d1, 0, w - d1, 26);
  g.fillRect(0, h - 26, d0, 26);
  g.fillRect(d1, h - 26, w - d1, 26);
  g.fillRect(0, 0, 26, h);
  g.fillRect(w - 26, 0, 26, h);
  for (const y0 of [0, h - 26]) {
    for (let k = 0; k < 2; k++) {
      for (let x = k * 14; x < w; x += 28) if (x + 14 < d0 || x - 14 > d1) bag(x, y0 + 7 + k * 12, 0);
    }
  }
  for (const x0 of [0, w - 26]) {
    for (let k = 0; k < 2; k++) for (let y = 26 + k * 14; y < h - 20; y += 28) bag(x0 + 7 + k * 12, y, Math.PI / 2);
  }
}

// ---------- следы боя на земле ----------

function stamp(s: VillageScene, draw: (g: G, rnd: () => number) => void) {
  const b = ground(s, bake);
  if (b) draw(b.g, Math.random);
}

export function stampBlast(s: VillageScene, x: number, y: number, r: number) {
  stamp(s, (g, rnd) => crater(g, x, y - s.y, Math.max(11, Math.min(34, r * 0.24)), rnd));
}

// ---------- постройки ----------

const ROOFS = [
  ["#b0593c", "#9d4c33", "#c06a49", "#8b412c"],
  ["#7c5a3c", "#6c4d33", "#8d6847", "#5d412a"],
  ["#5d7280", "#506370", "#6c8290", "#44545f"],
] as const;
const roofOf = (o: Obstacle) => pick(ROOFS, (o.shade * 7.31) % 1);

// 0: пробита одна дыра, 1: половина крыши провалилась, 2: вот-вот рухнет
const houseStage = (o: Obstacle) => (o.hp > o.maxHp * 0.66 ? 0 : o.hp > o.maxHp * 0.33 ? 1 : 2);
const houseArt = new WeakMap<Obstacle, { stage: number; c: HTMLCanvasElement }>();
const PAD = 14;
const FACE = 15; // полоса стены с окнами под нижним скатом

function houseImage(o: Obstacle): HTMLCanvasElement | null {
  const stage = houseStage(o);
  const old = houseArt.get(o);
  if (old && old.stage === stage) return old.c;
  const Z = 2;
  const made = canvas((o.w + PAD * 2) * Z, (o.h + PAD * 2) * Z);
  if (!made) return null;
  const { c, g } = made;
  g.scale(Z, Z);
  g.translate(PAD, PAD);
  const rnd = mulberry32(Math.floor(o.shade * 1e9));
  const cols = roofOf(o);
  const { w, h } = o;
  const rh = h - FACE; // высота крыши

  // стена с дверью и окнами
  g.fillStyle = "#cdbb94";
  g.fillRect(3, rh - 2, w - 6, FACE + 2);
  g.fillStyle = "rgba(0,0,0,0.28)";
  g.fillRect(3, rh - 2, w - 6, 5);
  const door = w * (0.35 + rnd() * 0.3);
  for (let x = 20; x < w - 26; x += 38) {
    if (Math.abs(x + 7 - door) < 20) continue;
    g.fillStyle = "#3a3024";
    g.fillRect(x, rh + 3, 15, 9);
    g.fillStyle = rnd() < 0.4 ? "#f1b95a" : "#1d242a";
    g.fillRect(x + 1.5, rh + 4.5, 12, 6);
    g.fillStyle = "#5f7f86";
    g.fillRect(x - 4, rh + 3, 3.5, 9);
    g.fillRect(x + 15.5, rh + 3, 3.5, 9);
  }
  g.fillStyle = "#4b321f";
  g.fillRect(door - 7, rh + 1, 14, FACE - 2);

  // два ската: верхний на свету, нижний темнее; ряды черепицы
  const ridge = rh * 0.48;
  g.fillStyle = cols[3];
  g.fillRect(-5, -5, w + 10, rh + 8);
  const TH = 9;
  for (let y = -5, row = 0; y < rh + 2; y += TH, row++) {
    for (let x = -5 - (row % 2) * 7; x < w + 5; x += 14) {
      const x0 = Math.max(-5, x);
      const x1 = Math.min(w + 5, x + 13);
      if (x1 <= x0) continue;
      g.fillStyle = pick(cols, rnd());
      g.fillRect(x0, y, x1 - x0, TH - 1.2);
    }
  }
  const lit = g.createLinearGradient(0, -5, 0, ridge);
  lit.addColorStop(0, "rgba(255, 226, 170, 0.06)");
  lit.addColorStop(1, "rgba(255, 226, 170, 0.3)");
  g.fillStyle = lit;
  g.fillRect(-5, -5, w + 10, ridge + 5);
  const dim = g.createLinearGradient(0, ridge, 0, rh + 3);
  dim.addColorStop(0, "rgba(20, 8, 4, 0.12)");
  dim.addColorStop(1, "rgba(20, 8, 4, 0.42)");
  g.fillStyle = dim;
  g.fillRect(-5, ridge, w + 10, rh + 3 - ridge);
  g.fillStyle = cols[2];
  g.fillRect(-6, ridge - 3, w + 12, 6);
  g.fillStyle = "rgba(0,0,0,0.35)";
  g.fillRect(-6, ridge + 3, w + 12, 2);

  // дыры: тёмный чердак, стропила, обугленный край
  const holes = 1 + stage * 2;
  for (let i = 0; i < holes; i++) {
    const hx = w * (0.18 + rnd() * 0.64);
    const hy = rh * (0.22 + rnd() * 0.56);
    const hr = (18 + rnd() * 14) * (1 + stage * 0.28);
    spot(g, "15,10,8", hx, hy, hr * 2, hr * 1.8, 0.75);
    g.save();
    blot(g, hx, hy, hr, rnd, 0.3);
    g.fillStyle = "#1b130d";
    g.fill();
    g.clip();
    g.fillStyle = "#5a4027";
    for (let x = hx - hr * 1.4; x < hx + hr * 1.4; x += 15) g.fillRect(x, hy - hr * 1.5, 4.5, hr * 3);
    g.fillStyle = "#49331f";
    g.fillRect(hx - hr * 1.5, hy - 2, hr * 3, 4);
    if (stage) spot(g, "255,120,40", hx, hy, hr, hr, 0.4);
    g.restore();
  }

  // труба
  const tx = w * (rnd() < 0.5 ? 0.2 : 0.78);
  const ty = ridge - 26;
  g.fillStyle = "rgba(0,0,0,0.4)";
  g.fillRect(tx + 5, ty + 6, 22, 20);
  g.fillStyle = "#8f5a45";
  g.fillRect(tx, ty, 20, 18);
  g.fillStyle = "#b07a60";
  g.fillRect(tx, ty, 20, 4);
  g.fillStyle = "#1c1512";
  g.fillRect(tx + 5, ty + 6, 10, 8);
  g.strokeStyle = "rgba(30, 14, 8, 0.8)";
  g.lineWidth = 2;
  g.strokeRect(-5, -5, w + 10, rh + 8);
  houseArt.set(o, { stage, c });
  return c;
}

// кирпичная стена: картинка вместе с тенью, новая только после попадания
const wallArt = new WeakMap<Obstacle, { hp: number; c: HTMLCanvasElement }>();
const SHADE = 10; // запас под тень справа и снизу
function wallImage(o: Obstacle): HTMLCanvasElement | null {
  const old = wallArt.get(o);
  if (old && old.hp === o.hp) return old.c;
  const made = canvas((o.w + SHADE) * 2, (o.h + SHADE) * 2);
  if (!made) return null;
  made.g.scale(2, 2);
  made.g.translate(-o.x, -o.y);
  paintWall(made.g, o);
  wallArt.set(o, { hp: o.hp, c: made.c });
  return made.c;
}

function paintWall(ctx: G, o: Obstacle) {
  ctx.fillStyle = "rgba(24, 18, 8, 0.36)";
  ctx.fillRect(o.x + 6, o.y + 8, o.w, o.h);
  const hurt = 1 - o.hp / o.maxHp;
  ctx.fillStyle = "#5e3527";
  ctx.fillRect(o.x, o.y, o.w, o.h);
  const horiz = o.w >= o.h;
  const len = horiz ? o.w : o.h;
  const n = Math.max(2, Math.round(len / 13));
  let v = Math.floor(o.shade * 97);
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < n; i++) {
      v = (v * 37 + 11) % 101;
      if (hurt > 0 && v / 101 < hurt * 0.6) continue;
      ctx.fillStyle = v % 7 === 0 ? "#c2b49a" : BRICKS[v % 4];
      const a = (i / n) * len + 1 + (row ? 2 : 0);
      const l = len / n - 2;
      if (horiz) ctx.fillRect(o.x + a, o.y + 1 + row * 9.5, Math.min(l, len - a), 8);
      else ctx.fillRect(o.x + 1 + row * 9.5, o.y + a, 8, Math.min(l, len - a));
    }
  }
  ctx.fillStyle = "rgba(255, 230, 190, 0.22)";
  if (horiz) ctx.fillRect(o.x, o.y, o.w, 2.5);
  else ctx.fillRect(o.x, o.y, 2.5, o.h);
}

export function drawLook(ctx: G, o: Obstacle, time: number) {
  if (o.look === "house") {
    ctx.fillStyle = "rgba(24, 18, 8, 0.38)";
    ctx.beginPath();
    ctx.moveTo(o.x + o.w, o.y);
    ctx.lineTo(o.x + o.w + 24, o.y + 26);
    ctx.lineTo(o.x + o.w + 24, o.y + o.h + 24);
    ctx.lineTo(o.x + 22, o.y + o.h + 24);
    ctx.lineTo(o.x, o.y + o.h);
    ctx.closePath();
    ctx.fill();
    const img = houseImage(o);
    if (img) ctx.drawImage(img, o.x - PAD, o.y - PAD, o.w + PAD * 2, o.h + PAD * 2);
    if (houseStage(o) === 2) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      flame(ctx, o.x + o.w * 0.5, o.y + o.h * 0.45, 1.1, time, o.shade);
      ctx.restore();
    }
  } else if (o.look === "wall") {
    const img = wallImage(o);
    if (img) ctx.drawImage(img, o.x, o.y, o.w + SHADE, o.h + SHADE);
  } else if (o.look === "block") {
    // бетонная надолба: пирамида сверху
    const { x, y, w, h } = o;
    const cx = x + w / 2;
    const cy = y + h / 2;
    ctx.fillStyle = "rgba(24, 18, 8, 0.38)";
    ctx.fillRect(x + 8, y + 9, w, h);
    const face = (c: string, ax: number, ay: number, bx: number, by: number) => {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.lineTo(cx, cy);
      ctx.closePath();
      ctx.fill();
    };
    face("#cfc9b6", x, y, x + w, y);
    face("#b3ad9b", x, y, x, y + h);
    face("#8a8576", x + w, y, x + w, y + h);
    face("#746f62", x, y + h, x + w, y + h);
    ctx.fillStyle = "#c5bfad";
    ctx.fillRect(cx - 6, cy - 6, 12, 12);
  }
}

export function mapColor(o: Obstacle): string {
  return o.look === "house" ? "#b0593c" : o.look === "wall" ? "#8c4a35" : o.look === "plane" ? "#8e9791" : o.look === "rampart" ? "#8c7b52" : "#b3ad9b";
}

// самолёт неподвижен: рисуется один раз на картинку вместе с тенью
const planeArt = new WeakMap<Prop[], HTMLCanvasElement>();
function drawPlane(ctx: G, s: VillageScene) {
  const p = s.plane;
  if (!p) return;
  const w = p.len + 160;
  const h = p.span + 160;
  let img = planeArt.get(s.props);
  if (!img) {
    const made = canvas(w * 2, h * 2);
    if (!made) return;
    made.g.scale(2, 2);
    made.g.translate(w / 2 - p.x, h / 2 - p.y);
    paintPlane(made.g, p);
    img = made.c;
    planeArt.set(s.props, img);
  }
  ctx.drawImage(img, p.x - w / 2, p.y - h / 2, w, h);
}

function paintPlane(ctx: G, p: NonNullable<VillageScene["plane"]>) {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.scale(p.dir, 1);
  const L = p.len / 2;
  const wx = (p.wing - p.x) * p.dir;
  const S = p.span / 2;
  const body = "#79857a";
  const light = "#98a497";
  const dark = "#4e584f";
  const path = (pts: number[]) => {
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 2) {
      if (i) ctx.lineTo(pts[i], pts[i + 1]);
      else ctx.moveTo(pts[i], pts[i + 1]);
    }
    ctx.closePath();
  };
  const wing = [wx - 44, 0, wx - 36, -S + 14, wx - 14, -S, wx + 22, -S + 4, wx + 46, -20, wx + 46, 20, wx + 30, S - 40, wx + 8, S - 26, wx - 6, S - 6, wx - 30, S - 22, wx - 40, S - 40];
  const tail = [-L + 6, -76, -L + 34, -72, -L + 56, -18, -L + 56, 18, -L + 34, 72, -L + 6, 76, -L + 2, 0];
  // тени
  ctx.save();
  ctx.translate(16 * p.dir, 20);
  ctx.fillStyle = "rgba(18, 13, 7, 0.42)";
  path(wing);
  ctx.fill();
  path(tail);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(-L, -30, L * 2, 60, 30);
  ctx.fill();
  ctx.restore();

  ctx.lineWidth = 2.5;
  ctx.strokeStyle = "#262c26";
  for (const pts of [wing, tail]) {
    path(pts);
    ctx.fillStyle = body;
    ctx.fill();
    ctx.stroke();
  }
  // свет на передней кромке, стыки листов, закопчённый излом нижнего крыла
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  path([wx + 22, -S + 4, wx + 46, -20, wx + 34, -20, wx + 12, -S + 4]);
  ctx.fill();
  ctx.strokeStyle = "rgba(20, 26, 20, 0.45)";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (const y of [-S + 40, -S + 74, -48, 48, 84]) {
    ctx.moveTo(wx - 38, y);
    ctx.lineTo(wx + 34, y);
  }
  ctx.moveTo(wx - 18, -S + 8);
  ctx.lineTo(wx - 18, S - 30);
  ctx.stroke();
  spot(ctx, "14,12,10", wx, S - 18, 62, 40, 0.85);
  // опознавательный знак: ромб, выдуманный
  ctx.fillStyle = "#d9b24a";
  path([wx, -S + 26, wx + 17, -S + 46, wx, -S + 66, wx - 17, -S + 46]);
  ctx.fill();
  ctx.fillStyle = "#7c3428";
  path([wx, -S + 36, wx + 8, -S + 46, wx, -S + 56, wx - 8, -S + 46]);
  ctx.fill();
  // моторы с погнутыми винтами
  for (const y of [-74, 74]) {
    ctx.fillStyle = dark;
    ctx.strokeStyle = "#262c26";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(wx - 6, y - 14, 66, 28, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#2a2e2a";
    ctx.beginPath();
    ctx.arc(wx + 58, y, 9, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "#1c1f1c";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(wx + 60, y);
    ctx.quadraticCurveTo(wx + 66, y - 22, wx + 56, y - 32);
    ctx.moveTo(wx + 60, y);
    ctx.quadraticCurveTo(wx + 62, y + 16, wx + 72, y + 26);
    ctx.stroke();
  }
  // фюзеляж: светлая спина, тёмный низ
  const q = ctx.createLinearGradient(0, -32, 0, 32);
  q.addColorStop(0, "#5f6a60");
  q.addColorStop(0.35, light);
  q.addColorStop(0.7, body);
  q.addColorStop(1, "#444d45");
  ctx.fillStyle = q;
  ctx.strokeStyle = "#262c26";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(-L + 4, -12);
  ctx.lineTo(-L * 0.3, -30);
  ctx.lineTo(L - 60, -32);
  ctx.quadraticCurveTo(L, -26, L, 0);
  ctx.quadraticCurveTo(L, 26, L - 60, 32);
  ctx.lineTo(-L * 0.3, 30);
  ctx.lineTo(-L + 4, 12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = "rgba(20, 26, 20, 0.4)";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let x = -L + 60; x < L - 70; x += 46) {
    ctx.moveTo(x, -28);
    ctx.lineTo(x, 28);
  }
  ctx.stroke();
  // разлом посередине: шпангоуты и темнота внутри
  const bx = -60;
  ctx.fillStyle = "#17150f";
  path([bx - 22, -32, bx - 8, -14, bx - 24, 2, bx - 10, 20, bx - 20, 32, bx + 18, 32, bx + 28, 14, bx + 12, -2, bx + 26, -18, bx + 14, -32]);
  ctx.fill();
  ctx.strokeStyle = "#8a7a5c";
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (const x of [bx - 8, bx + 6, bx + 18]) {
    ctx.moveTo(x, -26);
    ctx.quadraticCurveTo(x + 5, 0, x, 26);
  }
  ctx.stroke();
  // кабина
  ctx.fillStyle = "#26353b";
  ctx.beginPath();
  ctx.roundRect(L - 84, -17, 46, 34, 12);
  ctx.fill();
  ctx.fillStyle = "rgba(190, 224, 226, 0.55)";
  path([L - 78, -13, L - 58, -13, L - 66, 2, L - 78, 2]);
  ctx.fill();
  ctx.strokeStyle = light;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(L - 61, -17);
  ctx.lineTo(L - 61, 17);
  ctx.moveTo(L - 84, 0);
  ctx.lineTo(L - 38, 0);
  ctx.stroke();
  // киль и пробоины
  ctx.fillStyle = dark;
  ctx.fillRect(-L + 2, -4, 62, 8);
  ctx.fillStyle = "#1a1c18";
  for (const [x, y] of [[90, -16], [106, -4], [122, 10], [140, -12], [-140, 6], [-160, -8]]) {
    ctx.beginPath();
    ctx.arc(x, y, 3.4, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

// ---------- зелень и заборы ----------

const LEAVES = [
  ["#3c4d22", "#4f6529", "#667e33", "#8a9c46"],
  ["#45521f", "#5d6c28", "#788638", "#9fa650"],
  ["#6b4a1f", "#8d6125", "#b07c2f", "#d0a045"],
] as const;
const treeArt: (HTMLCanvasElement | null)[] = [];
// шесть заготовок крон: четыре зелёных, осенняя и обгоревшая
function treeImage(s: number): HTMLCanvasElement | null {
  const i = Math.min(5, Math.floor(s * 6));
  if (treeArt[i] !== undefined) return treeArt[i];
  const made = canvas(200, 200);
  if (!made) return (treeArt[i] = null);
  const { g, c } = made;
  const rnd = mulberry32(900 + i);
  g.translate(100, 100);
  if (i === 5) {
    // обгоревшее: голые ветки
    g.lineCap = "round";
    const branch = (x: number, y: number, a: number, l: number, w: number) => {
      const x1 = x + Math.cos(a) * l;
      const y1 = y + Math.sin(a) * l;
      g.strokeStyle = w > 5 ? "#2c231b" : "#3d3127";
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x1, y1);
      g.stroke();
      if (w > 1.8) for (const d of [-0.5, 0.45]) branch(x1, y1, a + d * (0.7 + rnd() * 0.6), l * 0.66, w * 0.6);
    };
    for (let k = 0; k < 6; k++) branch(0, 0, (k / 6) * TAU + rnd() * 0.6, 34, 8);
  } else {
    const cols = LEAVES[i === 4 ? 2 : i % 2];
    for (let layer = 0; layer < 4; layer++) {
      const rad = 72 - layer * 17;
      const n = 26 - layer * 4;
      for (let k = 0; k < n; k++) {
        const a = rnd() * TAU;
        const d = Math.sqrt(rnd()) * rad;
        g.fillStyle = cols[layer];
        blot(g, Math.cos(a) * d - layer * 6, Math.sin(a) * d - layer * 7, 20 - layer * 3 + rnd() * 6, rnd, 0.28);
        g.fill();
      }
    }
  }
  return (treeArt[i] = c);
}

// u: 0 стоит, 1 лежит
function drawTreeAt(g: G, p: Prop, y: number, time: number, u: number, alpha = 1) {
  const img = treeImage(p.s);
  if (!img) return;
  const k = ease(u);
  const L = p.r * 1.7;
  const dir = p.dir ?? 0;
  const cx = p.x + Math.cos(dir) * L * k;
  const cy = y + Math.sin(dir) * L * k;
  if (u > 0) {
    g.strokeStyle = "#4d3823";
    g.lineWidth = p.r * 0.24;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(p.x, y);
    g.lineTo(cx, cy);
    g.stroke();
    g.fillStyle = "#b08d5a";
    g.beginPath();
    g.arc(p.x, y, p.r * 0.15, 0, TAU);
    g.fill();
  }
  const R = p.r * 1.42;
  const sh = 16 * (1 - k) + 4;
  spot(g, "20,18,8", cx + sh, cy + sh * 1.1, p.r * 1.3, p.r * 1.2, p.s > 0.83 ? 0.25 : 0.6);
  g.save();
  g.translate(cx, cy);
  g.rotate(p.a + Math.sin(time * 0.9 + p.s * 20) * 0.03 * (1 - k));
  g.scale(1 - k * 0.12, 1 - k * 0.12);
  g.globalAlpha = alpha;
  g.drawImage(img, -R, -R, R * 2, R * 2);
  g.restore();
}

// мелочь рисуется один раз на свою картинку: по кадрам дешевле, чем дуги и доски
const small = new WeakMap<Prop, HTMLCanvasElement>();
function drawSmall(ctx: G, p: Prop, y: number, time: number) {
  const R = p.r * 2.2;
  let img = small.get(p);
  if (!img) {
    const made = canvas(R * 4, R * 4);
    if (!made) return;
    made.g.scale(2, 2);
    made.g.translate(R, R);
    const q = { ...p, x: 0, y: 0 };
    if (p.kind === "fence") drawFence(made.g, q, 0);
    else if (p.kind === "bush") drawBush(made.g, q, 0);
    else drawHay(made.g, q, 0);
    img = made.c;
    small.set(p, img);
  }
  const sway = p.kind === "bush" ? Math.sin(time * 1.3 + p.s * 30) * 0.8 : 0;
  ctx.drawImage(img, p.x - R + sway, y - R, R * 2, R * 2);
}

function drawFence(g: G, p: Prop, y: number) {
  g.save();
  g.translate(p.x, y);
  g.rotate(p.a);
  g.fillStyle = "rgba(24, 18, 8, 0.32)";
  g.fillRect(-p.r + 4, 3, p.r * 2, 8);
  g.fillStyle = "#6e5a3c";
  g.fillRect(-p.r, -2, p.r * 2, 4);
  for (let i = 0; i < 6; i++) {
    g.fillStyle = (i * 7 + Math.floor(p.s * 9)) % 3 ? "#b09a70" : "#958058";
    g.fillRect(-p.r + 1 + i * 7, -5 + ((i * 5) % 3), 5, 11);
  }
  g.restore();
}

function drawBush(g: G, p: Prop, y: number) {
  const cols = LEAVES[p.s < 0.8 ? 0 : 2];
  spot(g, "20,18,8", p.x + 5, y + 6, p.r * 1.5, p.r * 1.3, 0.55);
  for (let i = 0; i < 6; i++) {
    const a = p.a + i * 1.05;
    g.fillStyle = cols[1 + (i % 2)];
    g.beginPath();
    g.arc(p.x + Math.cos(a) * p.r * 0.55, y + Math.sin(a) * p.r * 0.5, p.r * 0.55, 0, TAU);
    g.fill();
  }
  g.fillStyle = cols[3];
  g.beginPath();
  g.arc(p.x - p.r * 0.15, y - p.r * 0.2, p.r * 0.42, 0, TAU);
  g.fill();
}

function drawHay(g: G, p: Prop, y: number) {
  spot(g, "20,18,8", p.x + 7, y + 8, p.r * 1.4, p.r * 1.3, 0.65);
  g.fillStyle = "#a88436";
  g.beginPath();
  g.arc(p.x, y, p.r, 0, TAU);
  g.fill();
  g.strokeStyle = "#d9b65c";
  g.lineWidth = 2;
  g.beginPath();
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * TAU + p.a;
    g.moveTo(p.x + Math.cos(a) * p.r * 0.2, y + Math.sin(a) * p.r * 0.2);
    g.lineTo(p.x + Math.cos(a + 0.3) * p.r * (0.8 + (i % 3) * 0.12), y + Math.sin(a + 0.3) * p.r * (0.8 + (i % 3) * 0.12));
  }
  g.stroke();
}

// ---------- жизнь места ----------

export function updateScene(s: VillageScene, tanks: readonly Tank[], dt: number, ev: SceneEvents) {
  for (let i = s.props.length - 1; i >= 0; i--) {
    const p = s.props[i];
    if (p.fall !== undefined) {
      p.fall += dt;
      if (p.fall >= FALL) {
        s.props.splice(i, 1);
        stamp(s, (g) => drawTreeAt(g, p, p.y, 0, 1));
      }
      continue;
    }
    const y = p.y + s.y;
    const pr = p.kind === "tree" ? 9 : p.kind === "fence" ? 13 : p.r * 0.7;
    const t = tanks.find((q) => q.alive && q.kind !== "heli" && Math.abs(q.x - p.x) < q.radius + pr && Math.abs(q.y - y) < q.radius + pr);
    if (t) knock(s, i, Math.atan2(y - t.y, p.x - t.x), ev);
  }

  for (const c of s.crows) {
    if (c.fly) {
      c.fly += dt;
      c.x += Math.cos(c.a) * 190 * dt;
      c.y += Math.sin(c.a) * 190 * dt;
      continue;
    }
    const t = tanks.find((q) => q.alive && Math.hypot(q.x - c.x, q.y - c.y - s.y) < 125 + c.s * 50);
    if (t) scare(c, t.x, t.y - s.y);
  }
  for (let i = s.crows.length - 1; i >= 0; i--) if (s.crows[i].fly > 7) s.crows.splice(i, 1);
  for (let i = s.fires.length - 1; i >= 0; i--) if ((s.fires[i].t -= dt) <= 0) s.fires.splice(i, 1);

  const l = s.live;
  l.flash = Math.max(0, l.flash - dt);
  l.nextFlash -= dt;
  if (l.nextFlash <= 0) {
    l.nextFlash = 3.5 + Math.random() * 6;
    l.flash = 0.55;
    l.flashX = s.w * (0.1 + Math.random() * 0.8);
    ev.rumble();
  }
}

function scare(c: Crow, x: number, y: number) {
  c.fly = 0.01;
  c.a = Math.atan2(c.y - y, c.x - x) + (c.s - 0.5) * 1.1;
}

// предмет сбит: дерево падает, остальное сразу ложится обломками на землю
function knock(s: VillageScene, i: number, dir: number, ev: SceneEvents) {
  const p = s.props[i];
  if (p.kind !== "bush") ev.wood(p.x, p.y + s.y);
  if (p.kind === "tree") {
    p.dir = dir;
    p.fall = 0;
    return;
  }
  s.props.splice(i, 1);
  stamp(s, (g, rnd) => {
    if (p.kind === "fence") {
      for (let k = 0; k < 6; k++) plank(g, p.x + (rnd() - 0.5) * 44, p.y + (rnd() - 0.5) * 34, 10 + rnd() * 12, rnd() * 3, pick(["#a89268", "#8a754e", "#6e5a3c"], rnd()));
      return;
    }
    const cols = p.kind === "hay" ? ["#c39d47", "#a88436", "#d9b65c"] : ["#4f6529", "#667e33", "#3c4d22"];
    for (let k = 0; k < 30; k++) {
      g.fillStyle = pick(cols, rnd());
      const a = rnd() * TAU;
      const d = rnd() * p.r * 1.5;
      g.fillRect(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d * 0.8, 3 + rnd() * 6, 2.4);
    }
  });
}

// взрыв: воронка остаётся, деревья и заборы рядом валит, птиц поднимает
export function sceneBlast(s: VillageScene, x: number, y: number, r: number, ev: SceneEvents) {
  const ly = y - s.y;
  stampBlast(s, x, y, r);
  for (let i = s.props.length - 1; i >= 0; i--) {
    const p = s.props[i];
    if (p.fall === undefined && Math.hypot(p.x - x, p.y - ly) < r * 0.8 + 10) knock(s, i, Math.atan2(p.y - ly, p.x - x), ev);
  }
  for (const c of s.crows) if (!c.fly && Math.hypot(c.x - x, c.y - ly) < 420) scare(c, x, ly);
}

// дом или стена рухнули: обломки на земле, над домом догорает огонь
export function sceneCollapse(s: VillageScene, o: Obstacle) {
  const y0 = o.y - s.y;
  stamp(s, (g, rnd) => {
    const house = o.look === "house";
    const n = house ? 170 : 16;
    const m = house ? 26 : 12;
    if (house) {
      const cols = roofOf(o);
      spot(g, "26,19,13", o.x + o.w / 2, y0 + o.h / 2, o.w * 0.62, o.h * 0.66, 0.7);
      for (let i = 0; i < 26; i++) plank(g, o.x + rnd() * o.w, y0 + rnd() * o.h, 30 + rnd() * 60, rnd() * 3, pick(["#6d5335", "#4c3924", "#2c2118", "#8a6d45"], rnd()));
      for (let i = 0; i < 150; i++) shard(g, o.x - 14 + rnd() * (o.w + 28), y0 - 14 + rnd() * (o.h + 28), 7 + rnd() * 9, rnd, cols);
    }
    for (let i = 0; i < n; i++) brick(g, o.x - m + rnd() * (o.w + m * 2), y0 - m + rnd() * (o.h + m * 2), rnd);
  });
  if (o.look === "house") {
    s.fires.push({ x: o.x + o.w * 0.35, y: y0 + o.h * 0.55, k: 1.1, t: 1e9, s: Math.random() });
    s.fires.push({ x: o.x + o.w * 0.72, y: y0 + o.h * 0.4, k: 0.7, t: 30, s: Math.random() });
  }
}

// ---------- слои кадра ----------

export function drawSceneGround(ctx: G, s: VillageScene, time: number) {
  const b = ground(s, bake);
  if (b) ctx.drawImage(b.c, 0, s.y, s.w, s.h);
  // блики на лужах
  for (const p of s.puddles) {
    ctx.save();
    ctx.translate(p.x, p.y + s.y);
    ctx.rotate(p.a);
    ctx.scale(1.35, 0.8);
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 2; i++) {
      const t = (time * 0.35 + i / 2 + p.a) % 1;
      ctx.strokeStyle = `rgba(226, 240, 238, ${0.35 * (1 - t)})`;
      ctx.beginPath();
      ctx.arc(p.r * 0.2 * (i ? 1 : -1), 0, p.r * 0.65 * t, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }
}

export function drawSceneProps(ctx: G, s: VillageScene, time: number) {
  for (const w of s.wrecks) drawWreckTank(ctx, w, w.y + s.y);
  ctx.save();
  ctx.translate(0, s.y);
  drawPlane(ctx, s);
  ctx.restore();
  for (const p of s.props) {
    if (p.kind !== "tree") drawSmall(ctx, p, p.y + s.y, time);
  }
  for (const c of s.crows) if (!c.fly) drawCrow(ctx, c, c.y + s.y, time);
}

function drawCrow(ctx: G, c: Crow, y: number, time: number) {
  ctx.save();
  if (c.fly) {
    const z = Math.min(60, c.fly * 80);
    spot(ctx, "20,16,8", c.x + z * 0.6, y + z * 0.7, 11, 8, 0.35);
    ctx.translate(c.x, y - z * 0.4);
    ctx.rotate(c.a);
    ctx.scale(0.62 + z / 200, 0.62 + z / 200);
    const f = Math.sin(time * 17 + c.s * 9);
    ctx.fillStyle = "#191a1c";
    ctx.beginPath();
    // корпус, веер хвоста и два крыла с загнутыми концами
    const span = 17 * (0.6 + 0.4 * f);
    ctx.moveTo(10, 0);
    ctx.quadraticCurveTo(6, -3, 3, -2.5);
    ctx.quadraticCurveTo(4, -span * 0.6, -2, -span);
    ctx.quadraticCurveTo(-2, -span * 0.45, -5, -2.5);
    ctx.lineTo(-12, -4);
    ctx.lineTo(-12, 4);
    ctx.lineTo(-5, 2.5);
    ctx.quadraticCurveTo(-2, span * 0.45, -2, span);
    ctx.quadraticCurveTo(4, span * 0.6, 3, 2.5);
    ctx.quadraticCurveTo(6, 3, 10, 0);
    ctx.fill();
  } else {
    ctx.translate(c.x, y);
    ctx.rotate(c.a + (Math.sin(time * 0.7 + c.s * 50) > 0.6 ? 0.5 : 0));
    const peck = Math.sin(time * 5 + c.s * 30) > 0.75 ? 2 : 0;
    ctx.fillStyle = "rgba(20,16,8,0.4)";
    ctx.beginPath();
    ctx.ellipse(2, 3, 7, 4, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#1b1c1f";
    ctx.beginPath();
    ctx.ellipse(0, 0, 7, 4, 0, 0, TAU);
    ctx.arc(6 + peck, 0, 3, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#b9913c";
    ctx.fillRect(8.5 + peck, -0.8, 3, 1.6);
  }
  ctx.restore();
}

// кроны выше танков, но ниже огня и снарядов
// танк под кроной должен быть виден: крона над ним просвечивает
export function drawSceneTrees(ctx: G, s: VillageScene, time: number, tanks: readonly Tank[]) {
  for (const p of s.props) {
    if (p.kind !== "tree") continue;
    const y = p.y + s.y;
    const over = tanks.some((q) => q.alive && Math.hypot(q.x - p.x, q.y - y) < p.r + q.radius);
    drawTreeAt(ctx, p, y, time, p.fall === undefined ? 0 : Math.min(1, p.fall / FALL), over ? 0.45 : 1);
  }
}

export function drawSceneAir(ctx: G, s: VillageScene, time: number) {
  // тёплый свет от огня и вспышки боя за бруствером
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const f of s.fires) glow(ctx, f.x, f.y + s.y, 190 * f.k + 30, time, f.s, 0.3 * Math.min(1, f.t / 4));
  // ярко горят последние подбитые, прежние дымят и тлеют
  const old = s.wrecks.length - 5;
  s.wrecks.forEach((w, i) => i >= old && glow(ctx, w.x, w.y + s.y, 105, time, w.s, 0.3));
  if (s.live.flash > 0) {
    const t = s.live.flash / 0.55;
    const a = t > 0.75 ? 1 : t > 0.6 ? 0.25 : t;
    spot(ctx, "255,206,140", s.live.flashX, s.y - 20, 620, 330, 0.34 * a);
  }
  for (const f of s.fires) flame(ctx, f.x, f.y + s.y, f.k * Math.min(1, f.t / 4), time, f.s);
  s.wrecks.forEach((w, i) => flame(ctx, w.x, w.y + s.y, i >= old ? 0.7 : 0.35, time, w.s));
  ctx.restore();
  for (const f of s.fires) smoke(ctx, f.x, f.y + s.y, f.k, time, f.s, 5);
  s.wrecks.forEach((w, i) => smoke(ctx, w.x, w.y + s.y, 0.6, time, w.s, i >= old ? 4 : 2));

  drawFlag(ctx, s.flag.x, s.flag.y + s.y, time);
  for (const c of s.crows) if (c.fly) drawCrow(ctx, c, c.y + s.y, time);

  // искры и пепел по ветру
  ctx.fillStyle = "#ffb060";
  for (let i = 0; i < 26; i++) {
    const v = 26 + (i % 5) * 9;
    const x = (i * 173 + time * v) % s.w;
    const y = (((i * 311 - time * v * 0.45) % s.h) + s.h) % s.h;
    const a = 0.5 + 0.5 * Math.sin(time * 4 + i * 1.7);
    ctx.globalAlpha = 0.65 * a;
    ctx.fillRect(x + Math.sin(time + i) * 14, y + s.y, 2.4, 2.4);
  }
  ctx.globalAlpha = 1;
}

function drawFlag(ctx: G, x: number, y: number, time: number) {
  ctx.fillStyle = "#3a3327";
  ctx.beginPath();
  ctx.arc(x, y, 5, 0, TAU);
  ctx.fill();
  for (const pass of [0, 1]) {
    ctx.fillStyle = pass ? "#c99a34" : "rgba(24, 18, 8, 0.35)";
    ctx.beginPath();
    const o = pass ? 0 : 13;
    const n = 10;
    const yy = (i: number, side: number) => y + o + side * 14 + Math.sin(time * 5 - i * 0.8) * i * 0.7 + i * 1.2;
    for (let i = 0; i <= n; i++) ctx.lineTo(x + o + i * 6.4, yy(i, -1));
    ctx.lineTo(x + o + 54, yy(n, 0));
    for (let i = n; i >= 0; i--) ctx.lineTo(x + o + i * 6.4, yy(i, 1));
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = "rgba(90, 40, 20, 0.75)";
  for (let i = 1; i < 9; i++) ctx.fillRect(x + i * 6.4, y - 3 + Math.sin(time * 5 - i * 0.8) * i * 0.7 + i * 1.2, 6.8, 6);
}
