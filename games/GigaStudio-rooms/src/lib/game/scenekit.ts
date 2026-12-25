// Кисти комнат-мест: пятна, обломки, огонь, дым, остовы и холст земли, на который печатаются следы боя.
import type { Prop, Scene, SceneWreck } from "./rooms";
import type { Rect } from "./types";

export type G = CanvasRenderingContext2D;
export type Rnd = () => number;
export const TAU = Math.PI * 2;
export const K = 1.25; // плотность холста земли

export const pick = <T,>(list: readonly T[], u: number): T => list[Math.min(list.length - 1, Math.floor(u * list.length))];
export const ease = (u: number) => u * u * (3 - 2 * u);

export function canvas(w: number, h: number): { c: HTMLCanvasElement; g: G } | null {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const g = c.getContext("2d");
  return g ? { c, g } : null;
}

// кусок общего листа, k: точек на единицу рисунка
export interface Cut {
  c: HTMLCanvasElement;
  x: number;
  y: number;
  w: number;
  h: number;
  k: number;
}

// Мелкие картинки лежат на общих листах: соседние с одного листа видеокарта кладёт одной пачкой,
// а смена холста на каждую мелочь стоила вдвое дороже самого рисунка. Место на листе не освобождается:
// лист уходит из памяти вместе с последней своей картинкой
export function shelf(side: number) {
  let page: { c: HTMLCanvasElement; g: G; x: number; y: number; row: number } | null = null;
  return (w: number, h: number, k: number, paint: (g: G) => void): Cut | null => {
    const W = Math.ceil(w * k);
    const H = Math.ceil(h * k);
    if (page && page.x + W > side) Object.assign(page, { x: 0, y: page.y + page.row + 2, row: 0 });
    if (!page || W > side || page.y + H > side) {
      const made = canvas(Math.max(side, W), Math.max(side, H));
      if (!made) return null;
      page = { ...made, x: 0, y: 0, row: 0 };
    }
    const { c, g, x, y } = page;
    g.save();
    g.beginPath();
    g.rect(x, y, W, H);
    g.clip();
    g.translate(x, y);
    g.scale(k, k);
    paint(g);
    g.restore();
    page.x += W + 2;
    page.row = Math.max(page.row, H);
    return { c, x, y, w: W, h: H, k };
  };
}
export const put = (g: G, q: Cut, x: number, y: number) => g.drawImage(q.c, q.x, q.y, q.w, q.h, x, y, q.w / q.k, q.h / q.k);

// листы: мелочь и укрытия комнаты уходят вместе с ней, детали арен остаются на всю игру
export const loose = shelf(1536);
export const fixed = shelf(1024);

// круглые пятна разных цветов на одном листе: подряд идущие пятна видеокарта кладёт одной пачкой,
// не меняя текстуру. paint рисует пятно в клетке size×size
export function dabs(size: number, paint: (g: G, color: string) => void) {
  const SIDE = 7; // клеток в ряду листа
  const cells = new Map<string, { c: HTMLCanvasElement; x: number; y: number }>();
  let sheet: HTMLCanvasElement | null = null;
  return (g: G, color: string, x: number, y: number, rx: number, ry = rx) => {
    let s = cells.get(color);
    if (!s) {
      const n = cells.size % (SIDE * SIDE);
      if (!n || !sheet) {
        sheet = document.createElement("canvas");
        sheet.width = sheet.height = SIDE * (size + 2);
      }
      s = { c: sheet, x: (n % SIDE) * (size + 2), y: Math.floor(n / SIDE) * (size + 2) };
      const q = sheet.getContext("2d");
      q?.setTransform(1, 0, 0, 1, s.x, s.y);
      if (q) paint(q, color);
      cells.set(color, s);
    }
    g.drawImage(s.c, s.x, s.y, size, size, x - rx, y - ry, rx * 2, ry * 2);
  };
}

// мягкое круглое пятно одного цвета
const soft = dabs(64, (g, rgb) => {
  const q = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  q.addColorStop(0, `rgba(${rgb},1)`);
  q.addColorStop(0.45, `rgba(${rgb},0.5)`);
  q.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = q;
  g.fillRect(0, 0, 64, 64);
});
// видимая часть мира на главном холсте: свет и дым за краем экрана не рисуются
export const VIEW: { g: G | null; x0: number; y0: number; x1: number; y1: number } = { g: null, x0: 0, y0: 0, x1: 0, y1: 0 };
export const unseen = (g: G, x: number, y: number, r: number) =>
  g === VIEW.g && (x + r < VIEW.x0 || x - r > VIEW.x1 || y + r < VIEW.y0 || y - r > VIEW.y1);

export function spot(g: G, rgb: string, x: number, y: number, rx: number, ry: number, a: number) {
  g.globalAlpha = a;
  soft(g, rgb, x, y, rx, ry);
  g.globalAlpha = 1;
}

// неровное пятно: круг с дрожащим краем
export function blot(g: G, x: number, y: number, r: number, rnd: () => number, k = 0.25) {
  g.beginPath();
  const n = 14;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const q = r * (1 - k + rnd() * k * 2);
    if (i) g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
    else g.moveTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
  }
  g.closePath();
}

// что место сообщает движку: звуки и толчки
export interface SceneEvents {
  wood: (x: number, y: number) => void; // хруст дерева
  thud: (x: number, y: number) => void; // глухой стук: шины, конусы, барьеры
  rumble: () => void; // далёкий взрыв
  exit: () => boolean; // ворота в следующую комнату открыты
  fighting: () => boolean; // идёт бой, враги ещё есть
  free: (q: Rect) => boolean; // на это место можно поставить контейнер
  drop: (q: Rect, shade: number) => void; // контейнер упал с крана
  beep: (x: number, y: number) => void; // кран прицелился
}

// ---------- холст земли ----------

// ключ: список предметов места, он общий у всех копий сцены
const grounds = new WeakMap<Prop[], { c: HTMLCanvasElement; g: G }>();

export function ground<S extends Scene>(s: S, bake: (g: G, s: S) => void): { c: HTMLCanvasElement; g: G } | null {
  const old = grounds.get(s.props);
  if (old) return old;
  const made = canvas(s.w * K, s.h * K);
  if (!made) return null;
  made.g.scale(K, K);
  bake(made.g, s);
  grounds.set(s.props, made);
  return made;
}

// ---------- обломки ----------

export function shard(g: G, x: number, y: number, r: number, rnd: () => number, cols: readonly string[]) {
  g.save();
  g.translate(x, y);
  g.rotate(rnd() * TAU);
  g.fillStyle = "rgba(0,0,0,0.3)";
  g.fillRect(-r / 2 + 2, -r / 3 + 2, r, r * 0.6);
  g.fillStyle = pick(cols, rnd());
  g.beginPath();
  g.moveTo(-r / 2, -r * 0.3);
  g.lineTo(r * 0.4, -r * 0.35);
  g.lineTo(r / 2, r * 0.2);
  g.lineTo(-r * 0.3, r * 0.32);
  g.fill();
  g.restore();
}

export function plank(g: G, x: number, y: number, l: number, a: number, col: string) {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.fillStyle = "rgba(0,0,0,0.35)";
  g.fillRect(-l / 2 + 2, -1, l, 6);
  g.fillStyle = col;
  g.fillRect(-l / 2, -3, l, 6);
  g.fillStyle = "rgba(255,255,255,0.12)";
  g.fillRect(-l / 2, -3, l, 1.6);
  g.restore();
}

// ---------- огонь и дым ----------

// зовущий включает режим «lighter» один раз на все огни кадра
export function flame(g: G, x: number, y: number, k: number, time: number, s: number) {
  if (unseen(g, x, y, 90 * k + 10)) return;
  for (let i = 0; i < 5; i++) {
    const t = (time * (1.1 + (i % 3) * 0.23) + i / 5 + s * 7) % 1;
    const w = (1 - t) * 14 * k + 3;
    const px = x + Math.sin(i * 2.4 + s * 9) * 12 * k + Math.sin(time * 7 + i) * 2 * k;
    const py = y - t * 42 * k;
    spot(g, t < 0.3 ? "255,178,70" : t < 0.65 ? "255,112,30" : "190,50,16", px, py, w * 1.1, w * 1.9, 0.72 * (1 - t * 0.6));
  }
}

export function smoke(g: G, x: number, y: number, k: number, time: number, s: number, n: number) {
  if (unseen(g, x, y, 210 * k)) return;
  for (let i = 0; i < n; i++) {
    const t = (time * 0.17 + i / n + s) % 1;
    const r = (15 + t * 42) * k;
    spot(g, t < 0.3 ? "28,24,22" : "50,47,45", x + t * 66 * k + Math.sin(t * 7 + i * 2 + s * 9) * 9 * k, y - 18 * k - t * 120 * k, r, r, 0.85 * Math.min(1, t * 6) * (1 - t));
  }
}

export function glow(g: G, x: number, y: number, r: number, time: number, s: number, a: number) {
  if (unseen(g, x, y, r)) return;
  const f = 0.86 + 0.1 * Math.sin(time * 9 + s * 40) + 0.06 * Math.sin(time * 23 + s * 11);
  spot(g, "255,150,60", x, y, r, r * 0.92, a * f);
}

// остов подбитого танка
const hulks = new WeakMap<SceneWreck, Cut | null>();
export function drawWreckTank(ctx: G, w: SceneWreck, y: number) {
  const R = w.r * 2.3;
  let art = hulks.get(w);
  if (art === undefined) {
    art = loose(R * 2, R * 2, 2, (g) => {
      g.translate(R, R);
      paintHulk(g, w);
    });
    hulks.set(w, art);
  }
  if (art) put(ctx, art, w.x - R, y - R);
}

function paintHulk(g: G, w: SceneWreck) {
  const r = w.r;
  spot(g, "14,11,8", 0, 0, r * 2.2, r * 2.1, 0.7);
  g.rotate(w.a);
  g.fillStyle = "rgba(0,0,0,0.4)";
  g.fillRect(-r + 5, -r * 0.8 + 6, r * 2, r * 1.7);
  g.fillStyle = "#17150f";
  g.fillRect(-r, -r * 0.88, r * 2, r * 0.4);
  g.fillRect(-r * 0.8, r * 0.5, r * 1.8, r * 0.4);
  g.fillStyle = "#3a3831";
  for (let x = -r + 3; x < r - 2; x += 7) g.fillRect(x, -r * 0.88, 3, r * 0.4);
  g.fillStyle = "#3b2f25";
  g.strokeStyle = "#12100c";
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(-r * 0.92, -r * 0.55);
  g.lineTo(r * 0.72, -r * 0.55);
  g.lineTo(r * 0.98, -r * 0.2);
  g.lineTo(r * 0.98, r * 0.28);
  g.lineTo(r * 0.7, r * 0.58);
  g.lineTo(-r * 0.92, r * 0.58);
  g.closePath();
  g.fill();
  g.stroke();
  // ржавые подпалины
  g.fillStyle = "#6d432a";
  g.fillRect(-r * 0.8, -r * 0.42, r * 0.5, r * 0.2);
  g.fillRect(r * 0.32, r * 0.1, r * 0.4, r * 0.24);
  // погон сорванной башни
  g.fillStyle = "#0c0a08";
  g.beginPath();
  g.arc(-r * 0.06, 0, r * 0.4, 0, TAU);
  g.fill();
  g.strokeStyle = "#5b4d3e";
  g.lineWidth = 2.5;
  g.stroke();
}

// ---------- сталь и краска арены ----------

export const GOLD = "#d9a520";
export const INK = "#191a13";

export function path(g: G, p: readonly number[]) {
  g.beginPath();
  for (let i = 0; i < p.length; i += 2) {
    if (i) g.lineTo(p[i], p[i + 1]);
    else g.moveTo(p[i], p[i + 1]);
  }
  g.closePath();
}

export function box(g: G, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient, line = "", lw = 2) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fillStyle = fill;
  g.fill();
  if (!line) return;
  g.strokeStyle = line;
  g.lineWidth = lw;
  g.stroke();
}

export function disc(g: G, x: number, y: number, r: number, fill: string) {
  g.fillStyle = fill;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
}

export function bolt(g: G, x: number, y: number, r = 2.2) {
  disc(g, x + 0.8, y + 0.9, r, "rgba(0,0,0,0.45)");
  disc(g, x, y, r, "#8f987c");
}

// жёлто-чёрная кромка
export function hazard(g: G, x: number, y: number, w: number, h: number, step = 10, gold = GOLD) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.fillStyle = INK;
  g.fillRect(x, y, w, h);
  g.fillStyle = gold;
  const t = Math.min(w, h);
  // все полосы одним контуром: так лента стоит одну заливку
  const bar = (p: readonly number[]) => {
    for (let i = 0; i < p.length; i += 2) {
      if (i) g.lineTo(p[i], p[i + 1]);
      else g.moveTo(p[i], p[i + 1]);
    }
    g.closePath();
  };
  g.beginPath();
  if (w >= h) for (let a = x - t; a < x + w + t; a += step * 2) bar([a, y + h, a + step, y + h, a + step + t, y, a + t, y]);
  else for (let a = y - t; a < y + h + t; a += step * 2) bar([x, a, x, a + step, x + w, a + step + t, x + w, a + t]);
  g.fill();
  g.restore();
}

// шеврон остриём вверх
export function chevron(g: G, x: number, y: number, r: number, t: number) {
  path(g, [x, y - r * 0.6, x + r, y + r * 0.4, x + r, y + r * 0.4 + t, x, y - r * 0.6 + t, x - r, y + r * 0.4 + t, x - r, y + r * 0.4]);
  g.fill();
}

// знак арены: шестерня с двойным шевроном
export function emblem(g: G, x: number, y: number, r: number, ink: string, paper: string) {
  g.fillStyle = ink;
  g.beginPath();
  for (let i = 0; i < 40; i++) {
    const a = ((i - 0.5) / 40) * TAU;
    const q = i % 4 < 2 ? r : r * 0.8;
    g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
  }
  g.closePath();
  g.fill();
  disc(g, x, y, r * 0.63, paper);
  g.fillStyle = ink;
  chevron(g, x, y - r * 0.12, r * 0.42, r * 0.2);
  chevron(g, x, y + r * 0.24, r * 0.42, r * 0.2);
}

// рифлёная сталь
export function tread(g: G, x: number, y: number, w: number, h: number) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.strokeStyle = "rgba(255,255,255,0.13)";
  g.lineWidth = 1.8;
  g.beginPath();
  for (let b = y + 5, j = 0; b < y + h; b += 8, j++) {
    for (let a = x + 4 + (j % 2) * 6; a < x + w; a += 12) {
      const d = (j + Math.round(a / 12)) % 2 ? 2.6 : -2.6;
      g.moveTo(a - 2.6, b - d);
      g.lineTo(a + 2.6, b + d);
    }
  }
  g.stroke();
  g.restore();
}

export function tyre(g: G, x: number, y: number, r: number, band = "") {
  disc(g, x + 3, y + 4, r, "rgba(12,10,4,0.4)");
  disc(g, x, y, r, "#1e1f1a");
  if (band) {
    g.strokeStyle = band;
    g.lineWidth = r * 0.34;
    g.beginPath();
    g.arc(x, y, r * 0.76, 0, TAU);
    g.stroke();
  }
  disc(g, x, y, r * 0.46, "#0d0e0a");
  g.strokeStyle = "rgba(255,255,255,0.24)";
  g.lineWidth = 1.5;
  g.beginPath();
  g.arc(x, y, r * 0.8, 3.4, 5);
  g.stroke();
}

// чем вымощено поле; k: доля стальных плит
export interface Paving {
  stone: readonly string[];
  steel: readonly string[];
  k: number;
}
export function slab(g: G, x: number, y: number, w: number, h: number, rnd: Rnd, p: Paving) {
  const steel = rnd() < p.k;
  g.fillStyle = pick(steel ? p.steel : p.stone, rnd());
  g.fillRect(x + 1.5, y + 1.5, w - 3, h - 3);
  if (steel) {
    tread(g, x + 9, y + 9, w - 18, h - 18);
    for (const [a, b] of [[10, 10], [w - 10, 10], [10, h - 10], [w - 10, h - 10]]) bolt(g, x + a, y + b, 3);
  } else {
    if (rnd() < 0.5) {
      // трещина
      g.strokeStyle = "rgba(38,34,24,0.6)";
      g.lineWidth = 1.6;
      g.beginPath();
      let px = x + rnd() * w;
      let py = y + (rnd() < 0.5 ? 3 : h - 3);
      g.moveTo(px, py);
      const a = Math.atan2(y + h / 2 - py, x + w / 2 - px);
      for (let i = 0; i < 5; i++) {
        px += Math.cos(a + (rnd() - 0.5) * 1.6) * 17;
        py += Math.sin(a + (rnd() - 0.5) * 1.6) * 17;
        g.lineTo(px, py);
      }
      g.stroke();
    }
    for (const [a, b] of [[0, 0], [w, 0], [0, h], [w, h]]) {
      if (rnd() > 0.3) continue;
      g.fillStyle = "#565241";
      blot(g, x + a, y + b, 5 + rnd() * 9, rnd, 0.35);
      g.fill();
    }
  }
  g.fillStyle = "rgba(255,246,218,0.17)";
  g.fillRect(x + 1.5, y + 1.5, w - 3, 2);
  g.fillRect(x + 1.5, y + 1.5, 2, h - 3);
  g.fillStyle = "rgba(20,17,8,0.3)";
  g.fillRect(x + 1.5, y + h - 3.5, w - 3, 2);
  g.fillRect(x + w - 3.5, y + 1.5, 2, h - 3);
}

// восьмиугольник плоской стороной вверх
export function oct(g: G, x: number, y: number, r: number) {
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * TAU;
    g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  g.closePath();
}
