// Укрытия и мелочь арены: контейнеры, бетонные блоки, мешки, ежи, чаши, шины, барьеры, конусы.
import { paintPillar } from "./forge";
import { paintFuel, paintTower } from "./helipad";
import { mulberry32, type Prop } from "./rooms";
import { blot, bolt, box, canvas, disc, emblem, hazard, INK, loose, path, pick, put, spot, TAU, tyre, type Cut, type G, type Rnd } from "./scenekit";
import { paintPlinth } from "./throne";
import type { Obstacle } from "./types";

const stageOf = (o: Obstacle) => (o.hp === Infinity || o.hp > o.maxHp * 0.66 ? 0 : o.hp > o.maxHp * 0.33 ? 1 : 2);
const coverArt = new WeakMap<Obstacle, { stage: number; c: Cut }>();
const PAD = 18;
const Z = 2; // плотность картинок
const LIVERY = [
  ["#c7702a", "#a65619", "#e59444"],
  ["#b98f2b", "#94701c", "#dab552"],
  ["#93402c", "#742f1f", "#b75c43"],
] as const;
export const liveryOf = (o: Pick<Obstacle, "shade">) => pick(LIVERY, (o.shade * 5.77) % 1);

const COVER: Partial<Record<NonNullable<Obstacle["look"]>, (g: G, o: Obstacle, stage: number, rnd: Rnd) => void>> = {
  box: paintBox,
  stack: paintStack,
  concrete: paintConcrete,
  bags: paintBags,
  hedgehog: paintHedgehog,
  bowl: paintBowl,
  tower: paintTower,
  fuel: paintFuel,
  pillar: paintPillar,
  plinth: paintPlinth,
};

export const MAP_COLORS: Partial<Record<NonNullable<Obstacle["look"]>, string>> = {
  stand: "#3c4335",
  champion: "#b08a35",
  bowl: "#ff9a3a",
  hedgehog: "#8b8272",
  stack: "#6c7a80",
  box: "#c7702a",
  concrete: "#b3ad9b",
  bags: "#a98c5a",
  tower: "#d9971f",
  pillar: "#8b9474",
  plinth: "#c9952c",
  titan: "#c9952c",
  hulk: "#8b9474",
  fuel: "#d8432a",
};

// true: облик из «ямы», рисовать больше нечего
export function drawLook(ctx: G, o: Obstacle): boolean {
  if (o.look === "stand" || o.look === "champion" || o.look === "hulk" || o.look === "titan") return true; // уже на земле или отдельной картинкой
  const draw = o.look && COVER[o.look];
  if (!draw) return false;
  const stage = stageOf(o);
  let art = coverArt.get(o);
  if (!art || art.stage !== stage) {
    const c = loose(o.w + PAD * 2, o.h + PAD * 2, Z, (g) => {
      g.translate(PAD, PAD);
      draw(g, o, stage, mulberry32(Math.floor(o.shade * 1e9)));
    });
    if (!c) return true;
    art = { stage, c };
    coverArt.set(o, art);
  }
  put(ctx, art.c, o.x - PAD, o.y - PAD);
  return true;
}

// контейнер на крюке крана: та же картинка, что у упавшего
const hung = new Map<number, HTMLCanvasElement>();
export function boxArt(shade: number): { c: HTMLCanvasElement; pad: number } | null {
  let c = hung.get(shade);
  if (!c) {
    const made = canvas((176 + PAD * 2) * Z, (76 + PAD * 2) * Z);
    if (!made) return null;
    made.g.scale(Z, Z);
    made.g.translate(PAD, PAD);
    paintBox(made.g, { w: 176, h: 76, shade }, 0, mulberry32(Math.floor(shade * 1e9)));
    c = made.c;
    hung.clear();
    hung.set(shade, c);
  }
  return { c, pad: PAD };
}

const COLD: readonly Paint[] = [
  ["#52646c", "#3b4a52", "#7b909a"],
  ["#5d6a55", "#454f3e", "#87957b"],
  ["#5a5c58", "#424440", "#83867f"],
];
// штабель в два яруса: холодная краска и стальные стяжки, чтобы не путать с тем, что ломается
function paintStack(g: G, o: Obstacle, _stage: number, rnd: Rnd) {
  const { w, h } = o;
  g.fillStyle = "rgba(12,10,5,0.5)";
  path(g, [w, 4, w + 17, 17, w + 17, h + 17, 17, h + 17, 0, h]);
  g.fill();
  const wide = w >= h;
  const cols = wide ? Math.max(1, Math.round(w / 200)) : Math.max(1, Math.round(w / 100));
  const rows = wide ? Math.max(1, Math.round(h / 100)) : Math.max(1, Math.round(h / 300));
  const [cw, ch] = [w / cols, h / rows];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      g.save();
      g.translate(c * cw, r * ch);
      paintBox(g, { w: cw - 1, h: ch - 1, shade: rnd() }, 0, rnd, pick(COLD, rnd()), r === rows - 1 ? 26 : 9);
      g.restore();
    }
  }
  // нижний ярус виден только с юга
  g.fillStyle = "#14150f";
  g.fillRect(0, h - 14, w, 2.5);
  // стяжки поверх крыш и угловые замки
  g.fillStyle = "rgba(18,19,14,0.85)";
  const n = Math.max(2, Math.round((wide ? w : h) / 62));
  for (let i = 1; i < n; i++) {
    if (wide) g.fillRect((w * i) / n - 2, 0, 4, h);
    else g.fillRect(0, (h * i) / n - 2, w, 4);
  }
  for (const [x, y] of [[0, 0], [w - 13, 0], [0, h - 13], [w - 13, h - 13]]) hazard(g, x, y, 13, 13, 6);
  g.strokeStyle = "#12130d";
  g.lineWidth = 3;
  g.strokeRect(0, 0, w, h);
}

type Paint = readonly [string, string, string];
function paintBox(g: G, o: Pick<Obstacle, "w" | "h" | "shade">, stage: number, rnd: Rnd, livery: Paint = liveryOf(o), FACE = 12) {
  const { w, h } = o;
  const [mid, low, hi] = livery;
  const top = h - FACE;
  g.fillStyle = "rgba(14,11,5,0.42)";
  path(g, [w, 6, w + 15, 20, w + 15, h + 14, 14, h + 14, 0, h]);
  g.fill();
  // южная стенка и крыша
  g.fillStyle = low;
  g.fillRect(0, top - 2, w, FACE + 2);
  g.fillStyle = "rgba(0,0,0,0.3)";
  g.fillRect(0, top - 2, w, FACE + 2);
  g.fillStyle = mid;
  g.fillRect(0, 0, w, top);
  // гофр поперёк длинной стороны
  const wide = w > h;
  for (let a = 9; a < (wide ? w : top) - 8; a += 9) {
    g.fillStyle = low;
    if (wide) g.fillRect(a, 5, 4, top - 10);
    else g.fillRect(5, a, w - 10, 4);
    g.fillStyle = hi;
    if (wide) g.fillRect(a - 1.6, 5, 1.6, top - 10);
    else g.fillRect(5, a - 1.6, w - 10, 1.6);
  }
  if (wide) for (let a = 6; a < w - 4; a += 9) { g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(a, top + 1, 4, FACE - 3); }
  // чёрная полоса с знаком
  const [cx, cy] = [w / 2, top / 2];
  g.fillStyle = FACE === 12 ? "rgba(25,24,18,0.88)" : "rgba(25,24,18,0.25)";
  if (wide) g.fillRect(cx - 25, 0, 50, top);
  else g.fillRect(0, cy - 25, w, 50);
  // знак только на тех, что ломаются
  if (FACE === 12) emblem(g, cx, cy, 19, "#f0b434", "#191812");
  // ржавчина
  for (let i = 0; i < 12; i++) {
    g.fillStyle = pick(["rgba(84,42,18,0.55)", "rgba(52,28,14,0.5)", "rgba(230,214,180,0.25)"], rnd());
    blot(g, rnd() * w, rnd() * top, 1.5 + rnd() * 5, rnd, 0.45);
    g.fill();
  }
  for (const [x, y] of [[0, 0], [w - 10, 0], [0, top - 10], [w - 10, top - 10]]) box(g, x, y, 10, 10, 1, "#23231b", "#12120c", 1);
  g.fillStyle = "rgba(255,240,206,0.35)";
  g.fillRect(0, 0, w, 2);
  g.strokeStyle = "#1a130a";
  g.lineWidth = 2.5;
  g.strokeRect(0, 0, w, h);
  // пробоины: рваный лист, внутри темно
  for (let i = 0; i < stage * 3; i++) {
    const x = w * (0.14 + rnd() * 0.72);
    const y = top * (0.2 + rnd() * 0.6);
    const r = 7 + rnd() * 9;
    spot(g, "16,11,6", x, y, r * 2.3, r * 2.1, 0.8);
    g.fillStyle = hi;
    blot(g, x, y, r * 1.2, rnd, 0.4);
    g.fill();
    g.fillStyle = "#130f09";
    blot(g, x + 1, y + 1, r * 0.9, rnd, 0.35);
    g.fill();
    if (stage > 1) spot(g, "255,116,34", x, y + 2, r * 0.8, r * 0.7, 0.55);
  }
}

function paintConcrete(g: G, o: Obstacle, stage: number, rnd: Rnd) {
  const { w, h } = o;
  const wide = w > h;
  g.fillStyle = "rgba(14,11,5,0.42)";
  g.fillRect(9, 11, w, h);
  g.fillStyle = "#8b8472";
  g.fillRect(0, 0, w, h);
  // скосы по длинным сторонам и светлая спинка
  g.fillStyle = "#c9c2ac";
  if (wide) g.fillRect(0, 0, w, 9);
  else g.fillRect(0, 0, 9, h);
  g.fillStyle = "#b1aa95";
  if (wide) g.fillRect(0, 9, w, h - 19);
  else g.fillRect(9, 0, w - 18, h);
  g.fillStyle = "#6d6757";
  if (wide) g.fillRect(0, h - 5, w, 5);
  else g.fillRect(w - 4, 0, 4, h);
  // полосы на концах
  if (wide) {
    hazard(g, 0, 9, 19, h - 19, 7);
    hazard(g, w - 19, 9, 19, h - 19, 7);
  } else {
    hazard(g, 9, 0, w - 18, 19, 7);
    hazard(g, 9, h - 19, w - 18, 19, 7);
  }
  for (let i = 0; i < 8 + stage * 7; i++) {
    g.fillStyle = pick(["#7d7664", "#68624f", "#d8d2bf"], rnd());
    blot(g, rnd() * w, rnd() * h, 1 + rnd() * (2.5 + stage * 1.6), rnd, 0.4);
    g.fill();
  }
  g.strokeStyle = "#2b281d";
  g.lineWidth = 2;
  g.strokeRect(0, 0, w, h);
  if (!stage) return;
  // трещины и выбитые куски с арматурой
  for (let i = 0; i < stage * 2; i++) {
    const x = wide ? w * (0.15 + rnd() * 0.7) : rnd() < 0.5 ? 2 : w - 2;
    const y = wide ? (rnd() < 0.5 ? 2 : h - 2) : h * (0.15 + rnd() * 0.7);
    g.fillStyle = "#4b4638";
    blot(g, x, y, 7 + rnd() * 6, rnd, 0.35);
    g.fill();
    g.strokeStyle = "#8a5230";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x - 7, y - 4);
    g.lineTo(x + 8, y + 3);
    g.stroke();
    g.strokeStyle = "rgba(34,30,20,0.85)";
    g.lineWidth = 1.7;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 1; k < 5; k++) g.lineTo(x + (wide ? (rnd() - 0.5) * 18 : (x < w / 2 ? 1 : -1) * k * 7), y + (wide ? (y < h / 2 ? 1 : -1) * k * 7 : (rnd() - 0.5) * 18));
    g.stroke();
  }
}

function paintBags(g: G, o: Obstacle, stage: number, rnd: Rnd) {
  const { w, h } = o;
  const wide = w > h;
  const len = wide ? w : h;
  g.fillStyle = "rgba(14,11,5,0.4)";
  g.beginPath();
  g.roundRect(7, 9, w, h, 9);
  g.fill();
  for (let k = 0; k < 3; k++) {
    const n = Math.round(len / 25);
    for (let i = 0; i <= n - (k % 2 ? 1 : 0); i++) {
      if (stage && rnd() < stage * 0.18) continue;
      const a = (i + (k % 2 ? 0.5 : 0)) * (len / n);
      const b = 5 + k * 11;
      g.save();
      if (wide) g.translate(Math.min(w - 9, Math.max(9, a)), b);
      else {
        g.translate(b, Math.min(h - 9, Math.max(9, a)));
        g.rotate(Math.PI / 2);
      }
      g.rotate((rnd() - 0.5) * 0.2);
      box(g, -13, -7, 26, 14, 6, pick(["#b39b6b", "#a18a5c", "#bfa878", "#927c51"], rnd()), "rgba(44,34,16,0.8)", 1.6);
      g.fillStyle = "rgba(255,240,200,0.25)";
      g.fillRect(-9, -5, 18, 2.6);
      g.strokeStyle = "rgba(60,46,22,0.5)";
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(9, -5);
      g.lineTo(9, 5);
      g.stroke();
      g.restore();
    }
  }
}

function paintHedgehog(g: G, o: Obstacle, _stage: number, rnd: Rnd) {
  const c = o.w / 2;
  const spin = rnd() * 0.5;
  for (const pass of [0, 1]) {
    for (let i = 0; i < 3; i++) {
      g.save();
      g.translate(c + (pass ? 0 : 7), c + (pass ? 0 : 9));
      g.rotate(spin + (i * Math.PI) / 3);
      if (!pass) {
        g.fillStyle = "rgba(14,11,5,0.42)";
        g.fillRect(-31, -5, 62, 10);
      } else {
        box(g, -31, -6, 62, 12, 1, "#6e6456", "#1b1811");
        g.fillStyle = "#a3987f";
        g.fillRect(-30, -5, 60, 2.5);
        g.fillStyle = "#4a4236";
        g.fillRect(-30, 1.5, 60, 3);
        g.fillStyle = "rgba(142,78,36,0.5)";
        g.fillRect(-30 + i * 13, -5, 14, 10);
        hazard(g, 21, -5, 9, 10, 4);
      }
      g.restore();
    }
  }
  disc(g, c, c, 7, "#2c281f");
  disc(g, c - 1, c - 1, 5, "#8d8470");
}

function paintBowl(g: G, o: Obstacle) {
  const c = o.w / 2;
  g.fillStyle = "rgba(14,11,5,0.45)";
  g.beginPath();
  g.arc(c + 7, c + 9, 24, 0, TAU);
  g.fill();
  box(g, -3, -3, o.w + 6, o.w + 6, 7, "#48513f", INK, 2.5);
  for (const [x, y] of [[3, 3], [o.w - 3, 3], [3, o.w - 3], [o.w - 3, o.w - 3]]) bolt(g, x, y, 2.6);
  disc(g, c, c, 19, "#191a13");
  g.strokeStyle = "#a7b192";
  g.lineWidth = 3.5;
  g.beginPath();
  g.arc(c, c, 17, 0, TAU);
  g.stroke();
  disc(g, c, c, 14, "#5a200a");
  spot(g, "255,150,50", c, c, 15, 15, 0.9);
}

// ---------- мелочь ----------

const small = new WeakMap<Prop, Cut | null>();
export function drawSmall(ctx: G, p: Prop, y: number) {
  const R = p.r * 2.2;
  let img = small.get(p);
  if (img === undefined) {
    img = loose(R * 2, R * 2, Z, (g) => {
      g.translate(R, R);
      g.rotate(p.kind === "tires" ? 0 : p.a);
      if (p.kind === "tires") {
        tyre(g, 4, 4, p.r * 0.9);
        tyre(g, -2, -1, p.r * 0.9, "#d9d0b8");
        tyre(g, 0, -6, p.r * 0.9);
      } else if (p.kind === "hurdle") {
        g.fillStyle = "rgba(14,11,5,0.4)";
        g.fillRect(-p.r + 4, 5, p.r * 2, 9);
        for (const x of [-p.r + 5, p.r - 8]) g.fillRect(x, -7, 4, 16);
        hazard(g, -p.r, -5, p.r * 2, 10, 8, "#e08a2a");
        g.strokeStyle = "#1c150b";
        g.lineWidth = 1.5;
        g.strokeRect(-p.r, -5, p.r * 2, 10);
      } else cone(g, 0, 0, p.r);
    });
    small.set(p, img);
  }
  if (img) put(ctx, img, p.x - R, y - R);
}

function cone(g: G, x: number, y: number, r: number) {
  g.fillStyle = "rgba(14,11,5,0.4)";
  g.fillRect(x - r + 4, y - r + 5, r * 2, r * 2);
  box(g, x - r, y - r, r * 2, r * 2, 3, "#c45f1a", "#3a1b06", 1.5);
  disc(g, x, y, r * 0.72, "#ef8a2c");
  disc(g, x, y, r * 0.5, "#efe6cc");
  disc(g, x, y, r * 0.28, "#ef8a2c");
}
