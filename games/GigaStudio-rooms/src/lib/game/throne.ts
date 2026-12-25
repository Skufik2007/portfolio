// Тронный двор «Цитадели», арена босса первого этажа: тёмный камень, золотой знак во всю середину,
// аллея трофеев и ворота между двумя башнями. Босс вышибает их на выезде, пролом остаётся до конца.
import { mulberry32, PIT, type PitScene } from "./rooms";
import { blot, bolt, box, canvas, chevron, disc, emblem, GOLD, hazard, INK, K, path, pick, shard, spot, TAU, tread, type G, type Rnd } from "./scenekit";
import type { Obstacle, Vec } from "./types";

export const SKY = 260; // столько нарисовано выше края карты: камера поднимается к воротам
export const TOWER = 110; // ширина башни у ворот
export const BREACH = 3.2; // секунда, когда ворота вылетают
export const RAMS = [0.5, 1.1, 1.65, 2.1, 2.5, 2.8, 3.02]; // удары по створкам изнутри, с
export const LEAF_FLY = 0.62; // столько створки летят
const HALF = PIT.titan; // половина проёма, она же ширина створки
const HEAD = -26; // верх створок
const FOOT = 112; // низ створок
const LEAF = FOOT - HEAD;
const ROAD = 236; // половина дороги от ворот до ворот
const RING = 372; // круг со знаком
export const TRACKS = [172, 207]; // середины сдвоенных гусениц «Цитадели» от её оси
// где створки остаются лежать
const REST: readonly (Vec & { a: number })[] = [
  { x: 402, y: 292, a: -0.42 - Math.PI },
  { x: 1206, y: 278, a: 0.5 + Math.PI },
];

// ---------- пол ----------

// огни вдоль дороги: цепочкой бегут к воротам
function lamps(s: PitScene): Vec[] {
  const out: Vec[] = [];
  for (let y = s.h - PIT.bottom - 66; y > PIT.top + 40; y -= 92) {
    if (Math.hypot(ROAD + 24, y - s.hub.y) < RING + 26) continue;
    for (const m of [-1, 1]) out.push({ x: s.hub.x + m * (ROAD + 24), y });
  }
  return out;
}

export function bakeThrone(g: G, s: PitScene, rnd: Rnd) {
  const { x, y } = s.hub;
  const y0 = PIT.top;
  const y1 = s.h - PIT.bottom;
  for (let i = 0; i < 34; i++) spot(g, pick(["12,11,8", "66,48,26", "24,24,20"], rnd()), PIT.side + rnd() * (s.w - PIT.side * 2), y0 + rnd() * (y1 - y0), 50 + rnd() * 120, 40 + rnd() * 80, 0.26);

  // площадка перед воротами и дорога из стальных листов
  g.fillStyle = "rgba(6,6,3,0.5)";
  path(g, [x - HALF - 8, y0, x + HALF + 8, y0, x + ROAD + 9, y0 + 176, x + ROAD + 9, y1, x - ROAD - 9, y1, x - ROAD - 9, y0 + 176]);
  g.fill();
  g.save();
  path(g, [x - HALF, y0, x + HALF, y0, x + ROAD, y0 + 170, x + ROAD, y1, x - ROAD, y1, x - ROAD, y0 + 170]);
  g.clip();
  for (let a = y0, i = 0; a < y1; a += 94, i++) {
    g.fillStyle = i % 2 ? "#3b3f35" : "#41453a";
    g.fillRect(x - HALF, a, HALF * 2, 94);
    g.fillStyle = "rgba(255,246,218,0.13)";
    g.fillRect(x - HALF, a, HALF * 2, 2);
    g.fillStyle = "rgba(0,0,0,0.5)";
    g.fillRect(x - HALF, a + 91, HALF * 2, 3);
    for (const m of [-1, 1]) for (const b of [13, 81]) for (const c of [30, ROAD - 30]) bolt(g, x + m * c, a + b, 3);
  }
  tread(g, x - HALF, y0, HALF * 2, y1 - y0);
  g.restore();

  // круг: стальные лучи под золотым знаком
  spot(g, "8,7,4", x + 8, y + 12, RING * 1.16, RING * 1.16, 0.75);
  disc(g, x, y, RING, "#17180f");
  const n = 28;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + 0.006;
    const b = ((i + 1) / n) * TAU - 0.006;
    for (const [r0, r1, c] of [[RING - 5, 304, i % 2 ? "#54584b" : "#4c5044"], [300, 0, i % 2 ? "#3e4238" : "#383c32"]] as const) {
      g.fillStyle = c;
      g.beginPath();
      g.arc(x, y, r0, a, b);
      g.arc(x, y, r1, b, a, true);
      g.closePath();
      g.fill();
    }
  }
  g.save();
  g.beginPath();
  g.arc(x, y, RING - 5, 0, TAU);
  g.clip();
  tread(g, x - RING, y - RING, RING * 2, RING * 2);
  for (let i = 0; i < 24; i++) spot(g, pick(["16,15,10", "92,66,32"], rnd()), x + (rnd() - 0.5) * RING * 1.8, y + (rnd() - 0.5) * RING * 1.8, 26 + rnd() * 70, 20 + rnd() * 50, 0.34);
  g.restore();
  gild(g, s, rnd);

  // «Цитадель» уже выезжала: сдвоенные гусеницы от ворот к середине
  for (let a = y0 + 4; a < y + 120; a += 17) {
    g.fillStyle = `rgba(8,7,4,${0.5 * Math.min(1, (y + 120 - a) / 420)})`;
    for (const m of [-1, 1]) for (const d of TRACKS) g.fillRect(x + m * d - 16, a, 32, 8);
  }
  // гнёзда ламп
  g.save();
  g.globalCompositeOperation = "lighter";
  for (const q of lamps(s)) spot(g, "255,140,40", q.x, q.y, 58, 58, 0.24);
  for (const q of s.posts) spot(g, "255,180,80", q.x, q.y, 190, 180, 0.16);
  g.restore();
  for (const q of lamps(s)) {
    disc(g, q.x, q.y, 11.5, "#14150e");
    disc(g, q.x, q.y, 9.5, "#6d765c");
    disc(g, q.x, q.y, 6.5, "#a8501a");
  }
}

// золото на отдельном холсте: потёртости стирают его, а не камень
function gild(g: G, s: PitScene, rnd: Rnd) {
  const { x, y } = s.hub;
  const made = canvas(s.w * K, s.h * K);
  if (!made) return;
  const p = made.g;
  p.scale(K, K);
  const q = p.createLinearGradient(x - 420, y - 460, x + 420, y + 460);
  for (const [k, c] of [[0, "#f4cd5c"], [0.24, "#c18a22"], [0.42, "#f0bf45"], [0.6, "#b67f1f"], [0.8, "#e9b53c"], [1, "#9b6817"]] as const) q.addColorStop(k, c);
  p.fillStyle = p.strokeStyle = q;
  const y0 = PIT.top;
  const y1 = s.h - PIT.bottom;
  // кромки дороги: толстая линия, тонкая и засечки между ними
  for (const m of [-1, 1]) {
    const at = (d: number) => x + m * d;
    p.lineJoin = "miter";
    for (const [d, l] of [[ROAD - 4, 7], [ROAD - 20, 2.5]]) {
      p.lineWidth = l;
      p.beginPath();
      p.moveTo(at(d + HALF - ROAD), y0);
      p.lineTo(at(d), y0 + 172);
      p.lineTo(at(d), y1);
      p.stroke();
    }
    for (let a = y0 + 196; a < y1 - 6; a += 47) p.fillRect(at(ROAD - 12) - 5, a, 10, 4);
  }
  // шевроны ведут вперёд, к воротам
  for (let i = 0; i < 3; i++) chevron(p, x, y0 + 268 - i * 66, 74, 27);
  // под кругом дороги нет
  p.save();
  p.globalCompositeOperation = "destination-out";
  disc(p, x, y, RING, "#000");
  p.restore();
  p.fillStyle = q;
  // кольца, риски и знак: шестерня с двойным шевроном
  for (const [r, l] of [[RING - 11, 9], [RING - 25, 2.5], [306, 4]]) {
    p.lineWidth = l;
    p.beginPath();
    p.arc(x, y, r, 0, TAU);
    p.stroke();
  }
  for (let i = 0; i < 72; i++) {
    p.save();
    p.translate(x, y);
    p.rotate((i / 72) * TAU);
    if (i % 6) p.fillRect(-1.6, -RING + 28, 3.2, 14);
    else {
      path(p, [-9, -RING + 28, 9, -RING + 28, 0, -RING + 58]);
      p.fill();
    }
    p.restore();
  }
  const R = 282;
  p.beginPath();
  for (let i = 0; i < 48; i++) {
    const a = ((i - 0.5) / 48) * TAU;
    const r = i % 4 < 2 ? R : R * 0.83;
    p.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  p.closePath();
  p.moveTo(x + R * 0.66, y);
  p.arc(x, y, R * 0.66, 0, TAU);
  p.fill("evenodd");
  p.lineWidth = 3;
  p.beginPath();
  p.arc(x, y, R * 0.61, 0, TAU);
  p.stroke();
  for (const d of [-0.12, 0.24]) chevron(p, x, y + R * d, R * 0.42, R * 0.19);
  // рамки постаментов и дорожки к ним
  for (const o of s.posts) {
    const m = o.x < x ? 1 : -1;
    p.lineWidth = 5;
    p.strokeRect(o.x - 108, o.y - 108, 216, 216);
    p.lineWidth = 2;
    p.strokeRect(o.x - 98, o.y - 98, 196, 196);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) p.fillRect(o.x + a * 108 - 9, o.y + b * 108 - 9, 18, 18);
    for (let a = o.x + m * 122; Math.abs(a - x) > ROAD + 44; a += m * 30) {
      path(p, [a, o.y - 11, a + m * 12, o.y, a, o.y + 11, a + m * 7, o.y + 11, a + m * 19, o.y, a + m * 7, o.y - 11]);
      p.fill();
    }
  }
  // затёрто
  p.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 1500; i++) {
    blot(p, rnd() * s.w, rnd() * s.h, 1 + rnd() * rnd() * 8, rnd, 0.4);
    p.fill();
  }
  p.strokeStyle = "#000";
  for (let i = 0; i < 150; i++) {
    const [a, l] = [rnd() * TAU, 30 + rnd() * 110];
    const [px, py] = [rnd() * s.w, rnd() * s.h];
    p.lineWidth = 0.8 + rnd() * 2.8;
    p.beginPath();
    p.moveTo(px, py);
    p.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l);
    p.stroke();
  }
  for (let i = 0; i < 26; i++) spot(p, "0,0,0", rnd() * s.w, rnd() * s.h, 40 + rnd() * 90, 30 + rnd() * 70, 0.5);
  // тень под золотом: знак лежит в камне, а не нарисован
  g.save();
  g.shadowColor = "rgba(0,0,0,0.75)";
  g.shadowOffsetX = 2.4 * K;
  g.shadowOffsetY = 3.2 * K;
  g.globalAlpha = 0.94;
  g.drawImage(made.c, 0, 0, s.w, s.h);
  g.restore();
}

// ---------- ворота ----------

const Z = 2;
let leaf: HTMLCanvasElement | null | undefined;
// левая створка: петли слева, шов справа. Правая: она же в зеркале
function leafArt(): HTMLCanvasElement | null {
  if (leaf !== undefined) return leaf;
  const made = canvas(HALF * Z, LEAF * Z);
  if (!made) return (leaf = null);
  const g = made.g;
  const rnd = mulberry32(1507);
  g.scale(Z, Z);
  const q = g.createLinearGradient(0, 0, 0, LEAF);
  q.addColorStop(0, "#78826a");
  q.addColorStop(0.14, "#5c6551");
  q.addColorStop(1, "#343a2d");
  g.fillStyle = q;
  g.fillRect(0, 0, HALF, LEAF);
  // листы между рёбрами
  for (let a = 12; a < HALF; a += 56) {
    g.fillStyle = "rgba(0,0,0,0.16)";
    g.fillRect(a + 13, 12, 40, 44);
    g.fillStyle = "rgba(255,255,255,0.05)";
    g.fillRect(a + 13, 62, 40, 48);
  }
  // раскос от петли к шву
  g.fillStyle = "rgba(0,0,0,0.35)";
  path(g, [0, 118, 0, 100, HALF, 14, HALF, 34]);
  g.fill();
  g.fillStyle = "#6a745d";
  path(g, [0, 112, 0, 94, HALF, 8, HALF, 26]);
  g.fill();
  g.fillStyle = "rgba(255,255,255,0.2)";
  path(g, [0, 94, HALF, 8, HALF, 11, 0, 97]);
  g.fill();
  for (let a = 12; a < HALF; a += 56) {
    g.fillStyle = "rgba(0,0,0,0.4)";
    g.fillRect(a + 11, 5, 4, LEAF - 20);
    g.fillStyle = "#727c65";
    g.fillRect(a, 4, 11, LEAF - 18);
    g.fillStyle = "rgba(255,255,255,0.24)";
    g.fillRect(a, 4, 2.6, LEAF - 18);
    for (const b of [14, 50, 86, 112]) bolt(g, a + 5.5, b, 2.8);
  }
  // засов в скобах
  g.fillStyle = "rgba(0,0,0,0.45)";
  g.fillRect(84, 88, HALF - 84, 22);
  box(g, 80, 80, HALF - 76, 22, 3, "#3d4436", INK, 2.5);
  hazard(g, 84, 84, HALF - 84, 14, 13);
  for (const a of [104, 196]) box(g, a, 75, 16, 32, 3, "#7e8871", INK, 2.5);
  // петли
  for (const b of [16, 58, 100]) {
    box(g, -8, b, 40, 17, 4, "#23271d", "#8c967a", 2);
    bolt(g, 22, b + 8.5, 3);
  }
  // половина знака на шве
  disc(g, HALF, 50, 62, "rgba(0,0,0,0.4)");
  emblem(g, HALF, 48, 58, "#e6ab30", "#2a2f24");
  g.strokeStyle = "rgba(255,240,190,0.35)";
  g.lineWidth = 1.6;
  g.beginPath();
  g.arc(HALF, 48, 38, 3.2, 4.6);
  g.stroke();
  hazard(g, 0, LEAF - 15, HALF, 15, 15);
  // вмятины и ржавчина
  for (let i = 0; i < 26; i++) {
    g.fillStyle = pick(["rgba(94,50,22,0.5)", "rgba(40,24,12,0.45)", "rgba(226,214,180,0.16)"], rnd());
    blot(g, rnd() * HALF, rnd() * LEAF, 1.5 + rnd() * 6, rnd, 0.45);
    g.fill();
  }
  for (const [a, b, r] of [[160, 40, 17], [226, 108, 13], [70, 70, 12]]) {
    spot(g, "8,8,5", a + 2, b + 3, r * 1.5, r * 1.4, 0.75);
    spot(g, "200,206,180", a - r * 0.4, b - r * 0.5, r * 0.8, r * 0.7, 0.4);
  }
  g.fillStyle = "rgba(0,0,0,0.45)";
  g.fillRect(0, 0, HALF, 3);
  g.fillStyle = "#101109";
  g.fillRect(HALF - 3, 0, 3, LEAF);
  return (leaf = made.c);
}

// створки на петлях; gap: насколько их выгнуло наружу, к арене
function drawLeaves(g: G, s: PitScene, gap: number) {
  const art = leafArt();
  if (!art) return;
  for (const m of [-1, 1]) {
    g.save();
    g.transform((-m * (HALF - gap * 0.62)) / HALF, gap / HALF, 0, 1, s.w / 2 + m * HALF, HEAD);
    g.drawImage(art, 0, 0, HALF, LEAF);
    g.restore();
  }
}

// ворота, балка над ними и башни; всё выше нуля видно только в катсцене
export function bakeGates(g: G, s: PitScene) {
  const c = s.w / 2;
  // крыша надвратной башни
  g.fillStyle = "#2b3025";
  g.fillRect(c - HALF, -SKY, HALF * 2, SKY - 96);
  for (let a = -SKY, i = 0; a < -100; a += 40, i++) {
    g.fillStyle = i % 2 ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.12)";
    g.fillRect(c - HALF, a, HALF * 2, 38);
  }
  tread(g, c - HALF, -SKY, HALF * 2, SKY - 104);
  for (const m of [-1, 1]) {
    // вытяжки
    disc(g, c + m * 168 + 5, -166, 45, "rgba(0,0,0,0.45)");
    disc(g, c + m * 168, -172, 44, "#4c5543");
    disc(g, c + m * 168, -172, 37, "#12130c");
    g.fillStyle = "#6c765e";
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + 0.3;
      path(g, [c + m * 168, -172, c + m * 168 + Math.cos(a) * 35, -172 + Math.sin(a) * 35, c + m * 168 + Math.cos(a + 0.45) * 35, -172 + Math.sin(a + 0.45) * 35]);
      g.fill();
    }
    disc(g, c + m * 168, -172, 9, "#2a2f24");
  }
  emblem(g, c, -176, 46, "rgba(214,160,44,0.75)", "#2b3025");
  // балка
  g.fillStyle = "#98a285";
  g.fillRect(c - HALF, -106, HALF * 2, 11);
  g.fillStyle = "#c4cdae";
  g.fillRect(c - HALF, -106, HALF * 2, 2.5);
  const q = g.createLinearGradient(0, -95, 0, HEAD);
  q.addColorStop(0, "#5f6853");
  q.addColorStop(1, "#2b3025");
  g.fillStyle = q;
  g.fillRect(c - HALF, -95, HALF * 2, HEAD + 95);
  for (let a = -HALF; a < HALF; a += 58) {
    g.fillStyle = "rgba(10,11,7,0.6)";
    g.fillRect(c + a, -95, 2.5, 56);
    for (const b of [-86, -50]) bolt(g, c + a + 10, b, 2.6);
  }
  hazard(g, c - HALF, HEAD - 15, HALF * 2, 15, 15);
  for (const a of [-222, -112, 112, 222]) box(g, c + a - 26, -78, 52, 14, 4, "#ffe7a8", "#1d2017", 3);
  box(g, c - 46, -88, 92, 42, 4, "#1b1d15", GOLD, 3);
  stencil(g, "15", c, -66, 34, "#e9b23a");
  // створки и тень от балки
  drawLeaves(g, s, 0);
  shadeUnder(g, s);
  g.fillStyle = "#1a1b13";
  g.fillRect(c - HALF, FOOT, HALF * 2, PIT.top - FOOT);
  for (const m of [-1, 1]) tower(g, m < 0 ? c - HALF - TOWER : c + HALF);
  g.save();
  g.globalCompositeOperation = "lighter";
  for (const a of [-222, -112, 112, 222]) {
    spot(g, "255,214,140", c + a, -70, 60, 34, 0.7);
    spot(g, "255,196,110", c + a, 34, 96, 104, 0.3);
    spot(g, "255,190,100", c + a, PIT.top + 34, 120, 70, 0.22);
  }
  g.restore();
}

function shadeUnder(g: G, s: PitScene) {
  const q = g.createLinearGradient(0, HEAD, 0, HEAD + 42);
  q.addColorStop(0, "rgba(6,6,3,0.72)");
  q.addColorStop(1, "rgba(6,6,3,0)");
  g.fillStyle = q;
  g.fillRect(s.w / 2 - HALF, HEAD, HALF * 2, 42);
}

function stencil(g: G, text: string, x: number, y: number, size: number, fill: string) {
  g.save();
  g.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = fill;
  g.fillText(text, x, y);
  g.restore();
}

// чаша на башне: огонь рисует арена
export const towerBowl = (s: PitScene, m: number): Vec => ({ x: s.w / 2 + m * (HALF + TOWER / 2), y: 24 });

function tower(g: G, x: number) {
  const top = -74;
  const face = 64;
  g.fillStyle = "rgba(6,5,2,0.5)";
  g.fillRect(x + 9, 6, TOWER, PIT.top + 6);
  box(g, x, top, TOWER, PIT.top - top, 4, "#49523f", INK, 3.5);
  box(g, x + 8, top + 8, TOWER - 16, face - top - 14, 3, "#5f6952", "rgba(0,0,0,0.45)");
  tread(g, x + 12, top + 12, TOWER - 24, face - top - 22);
  g.fillStyle = "rgba(255,255,255,0.28)";
  g.fillRect(x + 2, top + 2, TOWER - 4, 3);
  hazard(g, x + 10, top + 10, TOWER - 20, 11, 11);
  for (const [a, b] of [[17, top + 32], [TOWER - 17, top + 32], [17, face - 14], [TOWER - 17, face - 14]]) bolt(g, x + a, b, 3.4);
  // лицо башни
  const q = g.createLinearGradient(0, face, 0, PIT.top);
  q.addColorStop(0, "#4d5643");
  q.addColorStop(1, "#262b20");
  g.fillStyle = q;
  g.fillRect(x + 2, face, TOWER - 4, PIT.top - face - 2);
  g.fillStyle = "#a7b192";
  g.fillRect(x + 2, face - 2, TOWER - 4, 2.5);
  box(g, x + 28, face + 6, TOWER - 56, 30, 3, "#16180f", GOLD, 2.5);
  stencil(g, "15", x + TOWER / 2, face + 22, 22, "#e9b23a");
  hazard(g, x + 4, PIT.top - 13, TOWER - 8, 10, 10);
  // чаша
  const [cx, cy] = [x + TOWER / 2, 24];
  disc(g, cx + 5, cy + 7, 35, "rgba(0,0,0,0.45)");
  disc(g, cx, cy, 34, "#22251b");
  g.strokeStyle = GOLD;
  g.lineWidth = 5;
  g.beginPath();
  g.arc(cx, cy, 31, 0, TAU);
  g.stroke();
  disc(g, cx, cy, 25, "#5a200a");
  spot(g, "255,140,40", cx, cy, 27, 27, 0.95);
}

// ---------- пролом ----------

// рваный край: точки от стены к середине, m: сторона
const jag = (c: number, m: number, p: readonly number[]) => p.map((v, i) => (i % 2 ? v : c + m * (HALF - v)));
const LINTEL = [0, -106, 112, -106, 88, -90, 124, -76, 74, -62, 98, -46, 52, -36, 66, HEAD, 0, HEAD];
const STUB = [0, HEAD, 36, HEAD + 5, 24, 4, 56, 24, 30, 48, 50, 74, 20, 92, 34, FOOT - 4, 0, FOOT];

export function bakeBreach(g: G, s: PitScene, rnd: Rnd) {
  const c = s.w / 2;
  g.save();
  g.beginPath();
  g.rect(c - HALF, -SKY, HALF * 2, SKY + PIT.top);
  g.clip();
  // тоннель: пол светлеет к арене
  const q = g.createLinearGradient(0, -SKY, 0, PIT.top);
  q.addColorStop(0, "#040402");
  q.addColorStop(0.5, "#16180f");
  q.addColorStop(1, "#42463a");
  g.fillStyle = q;
  g.fillRect(c - HALF, -SKY, HALF * 2, SKY + PIT.top);
  g.fillStyle = "rgba(0,0,0,0.5)";
  for (let a = -SKY; a < PIT.top; a += 47) g.fillRect(c - HALF, a, HALF * 2, 3);
  tread(g, c - HALF, -SKY, HALF * 2, SKY + PIT.top);
  g.fillStyle = "rgba(6,5,3,0.5)";
  for (let a = -SKY; a < PIT.top; a += 17) for (const m of [-1, 1]) for (const d of TRACKS) g.fillRect(c + m * d - 16, a, 32, 8);
  for (const m of [-1, 1]) {
    // стена тоннеля с лампами
    const x = m < 0 ? c - HALF : c + HALF - 30;
    const w = g.createLinearGradient(c + m * HALF, 0, c + m * (HALF - 74), 0);
    w.addColorStop(0, "rgba(0,0,0,0.85)");
    w.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = w;
    g.fillRect(m < 0 ? c - HALF : c + HALF - 74, -SKY, 74, SKY + PIT.top);
    g.fillStyle = "#22261c";
    g.fillRect(x, -SKY, 30, SKY + PIT.top);
    g.fillStyle = "#5b6450";
    g.fillRect(m < 0 ? x + 28 : x, -SKY, 2.5, SKY + PIT.top);
    for (let a = -230; a < 40; a += 76) box(g, x + 10, a, 10, 26, 3, "#ffb457", "#0f100a", 2);
  }
  g.globalCompositeOperation = "lighter";
  for (const m of [-1, 1]) for (let a = -230; a < 40; a += 76) spot(g, "255,140,50", c + m * (HALF - 30), a + 13, 92, 66, 0.4);
  g.globalCompositeOperation = "source-over";

  // обрывки балки и створок
  for (const m of [-1, 1]) {
    for (const [p, a, b] of [[LINTEL, "#59624e", "#2a2f24"], [STUB, "#5f6852", "#31372a"]] as const) {
      const pts = jag(c, m, p);
      g.save();
      g.translate(7, 9);
      g.fillStyle = "rgba(0,0,0,0.55)";
      path(g, pts);
      g.fill();
      g.restore();
      const t = g.createLinearGradient(0, p[1], 0, p[p.length - 1]);
      t.addColorStop(0, a);
      t.addColorStop(1, b);
      g.fillStyle = t;
      path(g, pts);
      g.fill();
      g.save();
      g.clip();
      if (p === LINTEL) hazard(g, c - HALF, HEAD - 15, HALF * 2, 15, 15);
      else hazard(g, c - HALF, FOOT - 15, HALF * 2, 15, 15);
      g.restore();
      // край ещё красный от удара
      g.lineJoin = "round";
      for (const [w, col] of [[7, "rgba(255,96,24,0.35)"], [3, "#ff9a3c"], [1.2, "#ffe2a6"]] as const) {
        g.strokeStyle = col;
        g.lineWidth = w;
        g.beginPath();
        for (let i = 2; i < pts.length - 2; i += 2) g.lineTo(pts[i], pts[i + 1]);
        g.stroke();
      }
    }
  }
  g.restore();

  // гарь и обломки веером
  g.save();
  g.beginPath();
  g.rect(c - 460, 70, 920, 620);
  g.clip();
  for (let i = 0; i < 16; i++) spot(g, "9,7,4", c + (rnd() - 0.5) * 640, 120 + rnd() * 210, 70 + rnd() * 90, 50 + rnd() * 70, 0.5);
  for (let i = 0; i < 26; i++) {
    // лучи от взрыва
    const a = Math.PI / 2 + (rnd() - 0.5) * 2.3;
    const l = 170 + rnd() * 330;
    g.strokeStyle = `rgba(8,6,3,${0.14 + rnd() * 0.2})`;
    g.lineWidth = 5 + rnd() * 16;
    g.beginPath();
    g.moveTo(c + Math.cos(a) * 130, 108);
    g.lineTo(c + Math.cos(a) * (130 + l), 108 + Math.sin(a) * l);
    g.stroke();
  }
  const cols = ["#6b755e", "#4a5341", "#2b3025", "#8a7f63", "#5c5648"];
  for (let i = 0; i < 70; i++) shard(g, c + (rnd() - 0.5) * HALF * 2, 92 + rnd() * 46, 6 + rnd() * 16, rnd, cols);
  for (let i = 0; i < 120; i++) {
    const a = Math.PI / 2 + (rnd() - 0.5) * 2.2;
    const l = 50 + rnd() * rnd() * 470;
    shard(g, c + Math.cos(a) * (110 + l), 108 + Math.sin(a) * l, 4 + rnd() * 13, rnd, i % 9 ? cols : [GOLD]);
  }
  g.restore();
}

// створка в воздухе и на полу
function drawLeaf(g: G, m: number, x: number, y: number, a: number, k: number) {
  const art = leafArt();
  if (!art) return;
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.scale(-m * k, k);
  g.drawImage(art, -HALF / 2, -LEAF / 2, HALF, LEAF);
  g.restore();
}

export function bakeLeaves(g: G, s: PitScene, rnd: Rnd) {
  REST.forEach((q, i) => {
    const m = i ? 1 : -1;
    const x = s.w / 2 + (q.x - 800);
    spot(g, "8,6,4", x + 8, q.y + 12, 190, 150, 0.85);
    g.save();
    g.translate(x + 6, q.y + 8);
    g.rotate(q.a);
    g.fillStyle = "rgba(0,0,0,0.6)";
    g.fillRect(-HALF / 2, -LEAF / 2, HALF, LEAF);
    g.restore();
    drawLeaf(g, m, x, q.y, q.a, 1);
    // помята и обожжена
    g.save();
    g.translate(x, q.y);
    g.rotate(q.a);
    for (let k = 0; k < 7; k++) spot(g, "10,8,5", (rnd() - 0.5) * HALF * 0.9, (rnd() - 0.5) * LEAF * 0.9, 26 + rnd() * 44, 18 + rnd() * 30, 0.62);
    g.strokeStyle = "rgba(255,120,40,0.7)";
    g.lineWidth = 3;
    g.beginPath();
    for (let k = 0; k <= 9; k++) g.lineTo(-m * (HALF / 2 - 4 - rnd() * 12), -LEAF / 2 + (LEAF * k) / 9);
    g.stroke();
    g.restore();
    for (let k = 0; k < 16; k++) shard(g, x + (rnd() - 0.5) * 360, q.y + (rnd() - 0.5) * 260, 4 + rnd() * 9, rnd, ["#6b755e", "#4a5341", "#2b3025"]);
  });
}

// ---------- живое ----------

// створки гудят от ударов изнутри: рывок и дрожь
export function jolt(t: number) {
  let v = 0;
  for (const k of RAMS) if (t > k) v += Math.exp((k - t) * 8) * Math.cos((t - k) * 34);
  return v;
}

// ворота перед самым проломом: выгнуты, в щели горит
function drawStrain(ctx: G, s: PitScene, t: number) {
  const c = s.w / 2;
  const hits = RAMS.filter((k) => t > k).length;
  if (!hits) return;
  const gap = Math.max(0, hits * 3.4 + jolt(t) * 9);
  ctx.save();
  ctx.translate(0, s.y);
  const q = ctx.createLinearGradient(0, HEAD, 0, FOOT);
  q.addColorStop(0, "#ff7a1e");
  q.addColorStop(0.6, "#ffd27a");
  q.addColorStop(1, "#ff8a2a");
  ctx.fillStyle = q;
  ctx.fillRect(c - HALF, HEAD, HALF * 2, FOOT - HEAD);
  drawLeaves(ctx, s, gap);
  shadeUnder(ctx, s);
  ctx.globalCompositeOperation = "lighter";
  const k = hits / RAMS.length;
  const f = 0.8 + 0.2 * Math.sin(t * 41);
  spot(ctx, "255,150,50", c, 50, 30 + gap * 2.2, 120, 0.9 * k * f);
  spot(ctx, "255,130,40", c, PIT.top + 40, 90 + 190 * k, 60 + 110 * k, 0.55 * k * f);
  ctx.restore();
}

export function drawThroneAir(ctx: G, s: PitScene, time: number) {
  const b = s.boss;
  if (!b) return;
  if (b.t > 0 && !b.broken) drawStrain(ctx, s, b.t);
  const fly = (b.t - BREACH) / LEAF_FLY;
  if (b.broken && fly >= 0 && fly < 1) {
    REST.forEach((q, i) => {
      const m = i ? 1 : -1;
      const x1 = s.w / 2 + (q.x - 800);
      const u = 1 - (1 - fly) ** 1.6;
      const z = Math.sin(fly * Math.PI);
      const x = s.w / 2 + (m * HALF) / 2 + (x1 - s.w / 2 - (m * HALF) / 2) * u;
      const y = (HEAD + FOOT) / 2 + (q.y - (HEAD + FOOT) / 2) * u + s.y;
      ctx.save();
      ctx.translate(x + 20 + z * 50, y + 16 + z * 90);
      ctx.rotate(q.a * u);
      ctx.fillStyle = "rgba(0,0,0,0.4)";
      ctx.fillRect(-HALF / 2, -LEAF / 2, HALF, LEAF);
      ctx.restore();
      drawLeaf(ctx, m, x, y - z * 60, q.a * u, 1 + 0.55 * z);
    });
  }
  // огни дороги: в бою бегут от ворот, после победы зовут в пролом
  const list = lamps(s);
  const rgb = s.show.exit ? "120,255,130" : b.t > 0 ? "255,70,40" : "255,150,50";
  const n = list.length / 2;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  list.forEach((q, i) => {
    const row = Math.floor(i / 2) / n;
    const u = (time * (b.t > 0 ? 1.5 : 0.7) + (s.show.exit ? -row : row)) % 1;
    const a = 0.35 + 0.65 * Math.max(0, 1 - ((u + 1) % 1) * 3.2);
    spot(ctx, rgb, q.x, q.y + s.y, 15 + 17 * a, 15 + 17 * a, a);
  });
  if (b.broken) {
    // из пролома тянет жаром, после победы оттуда светит
    const f = 0.85 + 0.15 * Math.sin(time * 5);
    if (s.show.exit) spot(ctx, "150,255,140", s.w / 2, 40 + s.y, 330, 170, 0.42 * f);
    else for (const m of [-1, 1]) spot(ctx, "255,110,34", s.w / 2 + m * (HALF - 34), 56 + s.y, 76, 96, 0.4 * f);
  }
  ctx.restore();
}

// ---------- постаменты с трофеями ----------

export function paintPlinth(g: G, o: Obstacle, _stage: number, rnd: Rnd) {
  const { w, h } = o;
  const c = w / 2;
  g.fillStyle = "rgba(6,5,2,0.55)";
  path(g, [w, 4, w + 17, 18, w + 17, h + 17, 17, h + 17, 0, h]);
  g.fill();
  // три ступени, южная грань темнее
  for (const [i, top, low, edge] of [[0, "#5b5b50", "#2f2f27", "#3a3a31"], [14, "#6f6e61", "#3b3a31", "#46453b"], [28, "#878574", "#4b4a3e", "#59574b"]] as const) {
    box(g, i, i, w - i * 2, h - i * 2, 4, low, "#15150f", 2);
    box(g, i + 1.5, i + 1.5, w - i * 2 - 3, h - i * 2 - 11, 3, top);
    g.fillStyle = "rgba(255,248,224,0.24)";
    g.fillRect(i + 3, i + 2, w - i * 2 - 6, 2);
    g.fillStyle = edge;
    g.fillRect(w - i - 5, i + 4, 3.5, h - i * 2 - 16);
  }
  g.strokeStyle = GOLD;
  g.lineWidth = 3;
  g.strokeRect(34, 34, w - 68, h - 78);
  for (const [a, b] of [[7, 7], [w - 7, 7], [7, h - 16], [w - 7, h - 16]]) bolt(g, a, b, 3);
  // табличка на южной грани
  box(g, c - 26, h - 13, 52, 10, 2, "#c8912b", "#2b1d08", 1.5);
  for (let i = 0; i < 12; i++) {
    g.fillStyle = pick(["rgba(40,38,30,0.5)", "rgba(190,184,160,0.3)"], rnd());
    blot(g, rnd() * w, rnd() * h, 1 + rnd() * 3.5, rnd, 0.4);
    g.fill();
  }
  // золотой трофей смотрит на дорогу
  const left = o.x < 800;
  const no = (left ? 0 : 1) + (o.y < 1000 ? 0 : 2);
  g.save();
  g.translate(c + 5, c + 1);
  g.fillStyle = "rgba(0,0,0,0.4)";
  g.beginPath();
  g.ellipse(0, 0, 42, 30, 0, 0, TAU);
  g.fill();
  g.translate(-5, -6);
  g.rotate((left ? 0 : Math.PI) + (left ? 1 : -1) * 0.42);
  statue(g, no);
  g.restore();
}

function statue(g: G, no: number) {
  const q = g.createLinearGradient(-30, -26, 26, 28);
  for (const [k, c] of [[0, "#ffe08a"], [0.35, "#e2a835"], [0.7, "#a86f1c"], [1, "#6b430f"]] as const) q.addColorStop(k, c);
  const line = "#33200a";
  const part = (x: number, y: number, w: number, h: number, r: number) => box(g, x, y, w, h, r, q, line, 2);
  if (no === 1) {
    // вертолёт
    part(-44, -3.5, 34, 7, 2);
    part(-48, -9, 9, 18, 2);
    part(-6, -22, 9, 44, 2);
    g.beginPath();
    g.ellipse(6, 0, 25, 13, 0, 0, TAU);
    g.fillStyle = q;
    g.fill();
    g.stroke();
    g.fillStyle = "rgba(60,34,6,0.55)";
    g.beginPath();
    g.ellipse(20, 0, 8, 8, 0, 0, TAU);
    g.fill();
    for (let i = 0; i < 4; i++) {
      g.save();
      g.translate(2, 0);
      g.rotate(0.5 + (i * Math.PI) / 2);
      part(4, -2.6, 38, 5.2, 2);
      g.restore();
    }
    disc(g, 2, 0, 6, "#ffe9a6");
    return;
  }
  if (no === 2) {
    // снаряд на ложе
    part(-30, -20, 8, 40, 2);
    part(8, -20, 8, 40, 2);
    g.beginPath();
    g.moveTo(-42, -13);
    g.lineTo(12, -13);
    g.quadraticCurveTo(38, -10, 48, 0);
    g.quadraticCurveTo(38, 10, 12, 13);
    g.lineTo(-42, 13);
    g.closePath();
    g.fillStyle = q;
    g.fill();
    g.strokeStyle = line;
    g.lineWidth = 2;
    g.stroke();
    g.fillStyle = "rgba(60,34,6,0.5)";
    for (const x of [-34, -26, 6]) g.fillRect(x, -12, 3.5, 24);
    g.fillStyle = "rgba(255,244,200,0.6)";
    g.fillRect(-38, -8, 50, 3.4);
    return;
  }
  // танки: 0 средний, 3 тяжёлый с двумя стволами
  const big = no === 3;
  const [l, b] = big ? [38, 27] : [34, 23];
  for (const m of [-1, 1]) {
    part(-l, m * b - 6, l * 2, 12, 3);
    g.fillStyle = "rgba(60,34,6,0.5)";
    for (let x = -l + 4; x < l - 3; x += 7) g.fillRect(x, m * b - 5, 2.4, 10);
  }
  part(-l + 3, -b + 5, l * 2 - 6, b * 2 - 10, 4);
  for (const y of big ? [-6, 6] : [0]) {
    part(8, y - 3.4, 44, 6.8, 1.5);
    part(48, y - 5, 8, 10, 1.5);
  }
  g.beginPath();
  g.arc(-2, 0, big ? 17 : 14.5, 0, TAU);
  g.fillStyle = q;
  g.fill();
  g.strokeStyle = line;
  g.lineWidth = 2;
  g.stroke();
  disc(g, -6, -3, 5, "rgba(60,34,6,0.55)");
  g.strokeStyle = "rgba(255,246,206,0.75)";
  g.lineWidth = 2;
  g.beginPath();
  g.arc(-2, 0, big ? 13 : 10.5, 3.3, 4.7);
  g.stroke();
}

// постамент раздавлен: камень, куски ступеней и золото
export function bakePlinthRuin(g: G, x: number, y: number, rnd: Rnd) {
  spot(g, "18,16,10", x, y, 140, 130, 0.75);
  const at = (r: number): [number, number] => {
    const [a, d] = [rnd() * TAU, Math.sqrt(rnd()) * r];
    return [x + Math.cos(a) * d, y + Math.sin(a) * d];
  };
  for (let i = 0; i < 9; i++) {
    const [a, b] = at(74);
    const l = 26 + rnd() * 34;
    g.save();
    g.translate(a, b);
    g.rotate(rnd() * TAU);
    g.fillStyle = "rgba(0,0,0,0.45)";
    g.fillRect(-l / 2 + 4, -7, l, 22);
    box(g, -l / 2, -11, l, 20, 2, pick(["#6f6e61", "#5b5b50", "#878574"], rnd()), "#1c1b14", 2);
    g.restore();
  }
  for (let i = 0; i < 46; i++) shard(g, ...at(100), 5 + rnd() * 13, rnd, ["#878574", "#6f6e61", "#4b4a3e", "#a5a290"]);
  for (let i = 0; i < 16; i++) shard(g, ...at(84), 6 + rnd() * 13, rnd, ["#e2a835", "#ffd873", "#a86f1c"]);
}

// ---------- остов босса ----------

// после последнего взрыва на полу остаются гарь, рваная броня, гусеницы и отвал; ездить по ним можно
export function bakeRemains(g: G, x: number, y: number, hull: number, rnd: Rnd) {
  spot(g, "7,5,3", x, y, 390, 360, 0.95);
  spot(g, "7,5,3", x, y, 240, 220, 0.9);
  for (let i = 0; i < 22; i++) {
    const a = rnd() * TAU;
    const l = 190 + rnd() * 190;
    g.strokeStyle = `rgba(8,6,3,${0.2 + rnd() * 0.25})`;
    g.lineWidth = 6 + rnd() * 18;
    g.beginPath();
    g.moveTo(x + Math.cos(a) * 60, y + Math.sin(a) * 60);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  g.save();
  g.translate(x, y);
  g.rotate(hull);
  // гусеницы порваны на ленты
  for (const [a, b, l, r] of [[-120, -196, 250, 0.08], [70, -178, 150, -0.3], [-40, 204, 290, -0.05], [150, 176, 120, 0.4]]) {
    g.save();
    g.translate(a, b);
    g.rotate(r);
    g.fillStyle = "rgba(0,0,0,0.5)";
    g.fillRect(-l / 2 + 5, -12, l, 34);
    box(g, -l / 2, -17, l, 34, 4, "#1a1713", "#0a0906", 2.5);
    g.fillStyle = "#3b352c";
    for (let k = -l / 2 + 5; k < l / 2 - 6; k += 17) g.fillRect(k, -15, 8, 30);
    g.restore();
  }
  // листы корпуса
  const plates: [number, number, number, number][] = [[-150, -40, 0.3, 1.2], [-60, 90, -0.7, 1], [90, -70, 0.9, 1.1], [120, 80, 2.2, 0.8], [-10, -110, 1.7, 0.8], [-180, 110, 0.1, 0.7]];
  for (const [a, b, r, k] of plates) {
    g.save();
    g.translate(a, b);
    g.rotate(r);
    g.scale(k, k);
    const p = [-66, -34, 10, -46, 62, -24, 48, 6, 66, 34, 4, 44, -30, 28, -70, 36];
    g.fillStyle = "rgba(0,0,0,0.5)";
    g.save();
    g.translate(8, 10);
    path(g, p);
    g.fill();
    g.restore();
    g.fillStyle = "#46282a";
    path(g, p);
    g.fill();
    g.strokeStyle = "#120e0a";
    g.lineWidth = 4;
    g.stroke();
    g.strokeStyle = "rgba(217,165,32,0.55)";
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(-58, -26);
    g.lineTo(10, -37);
    g.lineTo(50, -20);
    g.stroke();
    for (const [m, n] of [[-46, -14], [0, -26], [38, -8], [36, 24], [-8, 30], [-48, 20]]) bolt(g, m, n, 3.4);
    spot(g, "8,6,4", (rnd() - 0.5) * 60, (rnd() - 0.5) * 40, 50, 36, 0.8);
    g.restore();
  }
  // погон башни и блок стволов рядом
  disc(g, 8, 6, 104, "rgba(0,0,0,0.55)");
  disc(g, 0, 0, 100, "#211b15");
  g.strokeStyle = "#5a4c3a";
  g.lineWidth = 10;
  g.beginPath();
  g.arc(0, 0, 90, 0, TAU);
  g.stroke();
  disc(g, 0, 0, 72, "#080604");
  g.save();
  g.translate(150, -8);
  g.rotate(-0.55);
  for (const b of [-26, -9, 8, 25]) box(g, -90, b - 7, 190, 14, 2, "#231d18", "#0b0907", 2);
  box(g, -20, -40, 18, 80, 3, "#4a4036", "#0b0907", 2.5);
  box(g, 62, -40, 16, 80, 3, "#4a4036", "#0b0907", 2.5);
  g.restore();
  g.globalCompositeOperation = "lighter";
  for (const [a, b] of [[0, 0], [-130, 30], [90, 60], [60, -90]]) spot(g, "255,96,24", a, b, 70, 60, 0.5);
  g.restore();
  for (let i = 0; i < 90; i++) {
    const [a, d] = [rnd() * TAU, 80 + rnd() * 280];
    shard(g, x + Math.cos(a) * d, y + Math.sin(a) * d, 5 + rnd() * 15, rnd, i % 6 ? ["#5b2f31", "#221c16", "#6a6357", "#a39c8c"] : [GOLD]);
  }
}

export const REMAINS: readonly [number, number, number][] = [[-60, -30, 1.3], [90, 50, 1], [10, 110, 0.8]]; // огни на остове: x, y, сила
