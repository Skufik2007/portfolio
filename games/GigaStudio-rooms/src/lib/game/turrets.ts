// Башни игрока вместе с орудием: у каждого орудия своя башня на каждом поколении (Mk.I, Mk.II, Mk.III),
// и у каждого корпуса (лёгкий, средний, тяжёлый) своя версия этой башни.
// Рисуется в единицах башни: полуширина эталонной башни T = 10, ствол смотрит по +x, ось поворота в нуле.
// Размер на экране задаёт guns.ts (F.T), здесь всё масштабируется на F.T / 10.
import type { BarrelGeom } from "./barrels";
import type { AmmoKind, HullKind } from "./types";

const TAU = Math.PI * 2;
const LX = -0.55;
const LY = -0.83;
const T1 = 12.4; // отдача задана для башни Mk.I при радиусе 20

export type Gen = 1 | 2 | 3;

// геометрия орудия в единицах: где ствол выходит из башни, конец трубы, толщина, дуло, ряды стволов, катушки
export interface Geo {
  a: number;
  b: number;
  hw: number;
  tip: number;
  rows: number[];
  coils?: { xs: number[]; w: number; h: number };
}

interface Paint {
  body: string;
  ol: string;
  gun: string;
  time: number;
  k: number; // откат в единицах
  len: number; // удлинение ствола синергией
  w: number; // множитель толщины ствола синергией
}

interface Design {
  geo(h: number): Geo;
  draw(h: number, g: Geo, p: Paint): void;
}

let X: CanvasRenderingContext2D;
let ROT = 0;
let OL = "#28371b";
const SC: Record<string, string> = {};

// ---------- общие приёмы рисования ----------

function sh(c: string, k: number): string {
  if (c[0] !== "#" || c.length !== 7) return c;
  k = Math.round(k * 20) / 20;
  const key = c + k;
  const hit = SC[key];
  if (hit) return hit;
  const n = parseInt(c.slice(1), 16);
  const v = [n >> 16, (n >> 8) & 255, n & 255].map((x) => Math.round(k > 0 ? x + (255 - x) * k : x * (1 + k)));
  return (SC[key] = `rgb(${v.join(",")})`);
}
function pg(a: number[]) {
  X.beginPath();
  X.moveTo(a[0], a[1]);
  for (let i = 2; i < a.length; i += 2) X.lineTo(a[i], a[i + 1]);
  X.closePath();
}
function ci(x: number, y: number, q: number) {
  X.beginPath();
  X.arc(x, y, q, 0, TAU);
}
function el(x: number, y: number, rx: number, ry: number) {
  X.beginPath();
  X.ellipse(x, y, rx, ry, 0, 0, TAU);
}
function rr(x: number, y: number, w: number, h: number, q: number) {
  q = Math.max(0, Math.min(q, w / 2, h / 2));
  X.beginPath();
  X.moveTo(x + q, y);
  X.arcTo(x + w, y, x + w, y + h, q);
  X.arcTo(x + w, y + h, x, y + h, q);
  X.arcTo(x, y + h, x, y, q);
  X.arcTo(x, y, x + w, y, q);
  X.closePath();
}
function fs(f: string | 0, s?: string, w?: number) {
  if (f) {
    X.fillStyle = f;
    X.fill();
  }
  if (s) {
    X.strokeStyle = s;
    X.lineWidth = w || 0.8;
    X.stroke();
  }
}
// свет в осях башни: направление на источник
function ld(): [number, number] {
  const c = Math.cos(-ROT);
  const s = Math.sin(-ROT);
  return [LX * c - LY * s, LX * s + LY * c];
}
function lit(x: number, y: number): number {
  const [lx, ly] = ld();
  return x * lx + y * ly;
}
function cen(a: number[]): [number, number] {
  let x = 0;
  let y = 0;
  const n = a.length / 2;
  for (let i = 0; i < n; i++) {
    x += a[i * 2];
    y += a[i * 2 + 1];
  }
  return [x / n, y / n];
}
function nr(a: number[], k: number): [number, number] {
  const n = a.length / 2;
  const j = (k + 1) % n;
  const ex = a[j * 2] - a[k * 2];
  const ey = a[j * 2 + 1] - a[k * 2 + 1];
  const l = Math.hypot(ex, ey) || 1;
  const c = cen(a);
  let nx = ey / l;
  let ny = -ex / l;
  if (nx * ((a[j * 2] + a[k * 2]) / 2 - c[0]) + ny * ((a[j * 2 + 1] + a[k * 2 + 1]) / 2 - c[1]) < 0) {
    nx = -nx;
    ny = -ny;
  }
  return [nx, ny];
}
function ins(a: number[], d: number): number[] {
  const n = a.length / 2;
  const o: number[] = [];
  for (let k = 0; k < n; k++) {
    const p = nr(a, (k - 1 + n) % n);
    const q = nr(a, k);
    const f = d / (1 + p[0] * q[0] + p[1] * q[1]);
    o.push(a[k * 2] - (p[0] + q[0]) * f, a[k * 2 + 1] - (p[1] + q[1]) * f);
  }
  return o;
}
// сварной бронелист со скосами: грани светлее или темнее по свету
function plate(o: number[], d: number, c: string, lw = 0.8): number[] {
  const i = ins(o, d);
  const n = o.length / 2;
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n;
    const q = nr(o, k);
    pg([o[k * 2], o[k * 2 + 1], o[j * 2], o[j * 2 + 1], i[j * 2], i[j * 2 + 1], i[k * 2], i[k * 2 + 1]]);
    X.fillStyle = sh(c, lit(q[0], q[1]) * 0.34 - 0.06);
    X.fill();
  }
  pg(i);
  fs(c, "rgba(0,0,0,.25)", 0.3);
  pg(o);
  fs(0, OL, lw);
  return i;
}
function rbox(x: number, y: number, w: number, h: number, d: number, c: string, lw = 0.6) {
  return plate([x, y, x + w, y, x + w, y + h, x, y + h], d, c, lw);
}
// литая округлая башня: тёмный край, светлое пятно к свету
function cast(x: number, y: number, rx: number, ry: number, c: string, lw = 0.9) {
  const [lx, ly] = ld();
  el(x, y, rx, ry);
  fs(sh(c, -0.24), OL, lw);
  el(x + lx * rx * 0.1, y + ly * ry * 0.1, rx * 0.86, ry * 0.86);
  fs(c);
  el(x + lx * rx * 0.38, y + ly * ry * 0.38, rx * 0.34, ry * 0.28);
  fs(sh(c, 0.12));
}
function bolt(x: number, y: number, q = 0.42) {
  ci(x, y, q);
  fs("rgba(20,24,16,.85)");
  ci(x - q * 0.3, y - q * 0.3, q * 0.4);
  fs("rgba(255,255,255,.35)");
}
function rivets(x: number, y: number, r: number, n: number, a0 = 0, a1 = TAU, q = 0.38) {
  for (let i = 0; i < n; i++) {
    const a = a0 + ((a1 - a0) * (i + 0.5)) / n;
    bolt(x + Math.cos(a) * r, y + Math.sin(a) * r, q);
  }
}
function seam(x0: number, y0: number, x1: number, y1: number) {
  X.lineWidth = 0.3;
  X.strokeStyle = "rgba(0,0,0,.35)";
  X.beginPath();
  X.moveTo(x0, y0);
  X.lineTo(x1, y1);
  X.stroke();
}
function hatch(x: number, y: number, q: number, c: string) {
  ci(x, y, q);
  fs(sh(c, 0.06), OL, 0.5);
  ci(x, y, q * 0.68);
  fs(0, "rgba(0,0,0,.3)", 0.3);
  X.strokeStyle = "rgba(0,0,0,.45)";
  X.lineWidth = 0.4;
  X.beginPath();
  X.moveTo(x + q * 0.25, y - q * 0.4);
  X.lineTo(x + q * 0.25, y + q * 0.4);
  X.stroke();
}
// открытый люк: тёмный проём, крышка откинута назад
function openHatch(x: number, y: number, q: number, c: string) {
  ci(x - q * 1.3, y, q * 0.95);
  fs(sh(c, -0.12), OL, 0.4);
  ci(x - q * 1.3, y, q * 0.6);
  fs(0, "rgba(0,0,0,.25)", 0.3);
  ci(x, y, q);
  fs("#0e100c", OL, 0.5);
  ci(x + q * 0.2, y + q * 0.1, q * 0.45);
  fs("#3d3a2a");
}
function cupola(x: number, y: number, q: number, c: string) {
  ci(x, y, q);
  fs(sh(c, -0.14), OL, 0.5);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    X.save();
    X.translate(x + Math.cos(a) * q * 0.78, y + Math.sin(a) * q * 0.78);
    X.rotate(a);
    X.fillStyle = "#18242a";
    X.fillRect(-0.3, -0.55, 0.6, 1.1);
    X.fillStyle = "rgba(150,210,230,.7)";
    X.fillRect(0.02, -0.4, 0.22, 0.8);
    X.restore();
  }
  cast(x, y, q * 0.62, q * 0.62, c, 0.4);
}
function periscope(x: number, y: number, a = 0) {
  X.save();
  X.translate(x, y);
  X.rotate(a);
  rr(-0.6, -0.9, 1.4, 1.8, 0.3);
  fs("#2a2f25", OL, 0.3);
  X.fillStyle = "rgba(150,210,230,.75)";
  X.fillRect(0.5, -0.6, 0.25, 1.2);
  X.restore();
}
// труба: светлая полоса со стороны света
function tube(x: number, len: number, hw: number, c: string, y = 0, lw = 0.4) {
  if (len <= 0) return;
  rr(x, y - hw, len, hw * 2, Math.min(hw * 0.35, 0.6));
  fs(c, OL, lw);
  const q = lit(0, -1) > 0 ? -1 : 1;
  X.fillStyle = "rgba(255,255,255,.18)";
  X.fillRect(x + 0.3, y + q * hw * 0.45 - hw * 0.18, len - 0.6, hw * 0.36);
  X.fillStyle = "rgba(0,0,0,.25)";
  X.fillRect(x + 0.3, y - q * hw * 0.62 - hw * 0.15, len - 0.6, hw * 0.3);
}
function collar(x: number, w: number, hw: number, c: string, y = 0) {
  rr(x, y - hw, w, hw * 2, Math.min(w, hw) * 0.3);
  fs(sh(c, -0.05), OL, 0.35);
}
// дульный тормоз: блок с прорезями
function brake(x: number, len: number, hw: number, slots: number, y = 0) {
  rr(x, y - hw, len, hw * 2, hw * 0.25);
  fs("#262b21", OL, 0.4);
  X.fillStyle = "#0a0c08";
  for (let i = 0; i < slots; i++) X.fillRect(x + (len * (i + 0.6)) / (slots + 0.6) - 0.2, y - hw, Math.max(0.35, len * 0.12), hw * 2);
}
// пламегаситель: расширяющийся конус
function flashHider(x: number, len: number, hw: number, y = 0) {
  pg([x, y - hw, x + len, y - hw * 1.4, x + len, y + hw * 1.4, x, y + hw]);
  fs("#262b21", OL, 0.35);
  X.fillStyle = "#0a0c08";
  X.fillRect(x + len - 0.3, y - hw * 1.1, 0.3, hw * 2.2);
}
// звенья запасной гусеницы на борту
function links(x: number, y: number, n: number, vert = false) {
  for (let i = 0; i < n; i++) {
    const px = vert ? x : x + i * 1.9;
    const py = vert ? y + i * 1.9 : y;
    rr(px, py, vert ? 2.6 : 1.7, vert ? 1.7 : 2.6, 0.3);
    fs("#2a2c24", "#111", 0.25);
    X.fillStyle = "rgba(255,255,255,.12)";
    X.fillRect(px + 0.3, py + 0.3, vert ? 2 : 0.4, vert ? 0.4 : 2);
  }
}
// навесная бронеплита на болтах
function applique(x: number, y: number, w: number, h: number, c: string) {
  rbox(x, y, w, h, 0.45, sh(c, -0.04), 0.5);
  bolt(x + 0.8, y + 0.8, 0.32);
  bolt(x + w - 0.8, y + 0.8, 0.32);
  bolt(x + 0.8, y + h - 0.8, 0.32);
  bolt(x + w - 0.8, y + h - 0.8, 0.32);
}
// ящик (боекомплект, лента)
function crate(x: number, y: number, w: number, h: number, c = "#3a3f30") {
  rbox(x, y, w, h, 0.4, c, 0.45);
  seam(x + w * 0.5, y + 0.4, x + w * 0.5, y + h - 0.4);
}
function glow(x: number, y: number, q: number, col: string, a: number) {
  const g = X.createRadialGradient(x, y, 0, x, y, q);
  g.addColorStop(0, col.replace("A", String(a)));
  g.addColorStop(1, col.replace("A", "0"));
  X.fillStyle = g;
  ci(x, y, q);
  X.fill();
}

const pick = <T,>(h: number, v: [T, T, T]): T => v[Math.max(0, Math.min(2, h))];

// ================= Mk.I: литые и клёпаные башни, всё простое и грубое =================

const MK1: Partial<Record<AmmoKind, Design>> = {
  // бронебойная: круглая литая башня с кормовой нишей, длинная пушка
  ap: {
    geo(h) {
      const a = 10.5;
      const b = a + pick(h, [12, 13, 14]);
      const brk = pick(h, [1.2, 1.6, 2.8]);
      return { a, b, hw: pick(h, [1.5, 1.8, 2.05]), tip: b + brk, rows: [0] };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      const hw = g.hw * p.w;
      tube(g.a - 4 - p.k, b - g.a + 4, hw, p.gun);
      if (h === 0) collar(b - p.k, 1.2, hw * 1.15, p.gun);
      else brake(b - p.k, g.tip - g.b, hw * 1.3, h === 2 ? 2 : 1);
      collar(g.a + (b - g.a) * 0.15 - p.k, 1, hw * 1.2, p.gun);
      // кормовая ниша
      cast(-8, 0, 5, pick(h, [5.6, 6.5, 7.4]), p.body);
      if (h === 2) links(-11.5, -5.2, 6, true);
      const R = pick(h, [9.4, 10, 10.6]);
      cast(0, 0, R, R, p.body);
      rivets(0, 0, R - 1.1, h === 0 ? 8 : 12, 0, TAU, 0.34);
      if (h === 2) {
        applique(1.5, -R - 0.6, 7, 2.6, p.body);
        applique(1.5, R - 2, 7, 2.6, p.body);
      }
      // маска пушки
      const mh = pick(h, [3.2, 3.7, 4.3]);
      rr(7.2, -mh, g.a - 7.2, mh * 2, 1);
      fs(sh(p.body, -0.06), OL, 0.6);
      bolt(8.2, -mh + 1);
      bolt(8.2, mh - 1);
      if (h === 0) openHatch(-3, 3.4, 2, p.body);
      else {
        cupola(-3, -3.6, 2.8, p.body);
        hatch(-3, 3.8, 2.1, p.body);
      }
      if (h === 2) periscope(3.5, -5.5);
    },
  },

  // фугасная: угловатая рубка с короткой толстой гаубицей; у лёгкого открытая сверху
  he: {
    geo(h) {
      const a = 10.2;
      const b = a + pick(h, [7, 8, 8.5]);
      return { a, b, hw: pick(h, [2.6, 3, 3.3]), tip: b + 3.6, rows: [0] };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      const hw = g.hw * p.w;
      // откатники над и под стволом, сам ствол, тормоз
      tube(g.a - 2 - p.k, (b - g.a) * 0.6, 0.7, p.gun, -hw - 0.5);
      tube(g.a - 2 - p.k, (b - g.a) * 0.6, 0.7, p.gun, hw + 0.5);
      tube(g.a - 3 - p.k, b - g.a + 3, hw, p.gun);
      brake(b - p.k, 3.6, hw * 1.35, 3);
      const W = pick(h, [9.4, 10, 10.6]);
      const o = [-9.5, -W, 6, -W, W, -6, W, 6, 6, W, -9.5, W];
      if (h === 0) {
        // открытая рубка: тонкие стенки, внутри пол, снаряды и место наводчика
        const inner = plate(o, 1.4, p.body);
        pg(inner);
        fs("#2b2f24");
        for (let i = 0; i < 5; i++) {
          ci(-7 + i * 1.6, -6.5, 0.7);
          fs("#b08a3a", "#3a2e14", 0.25);
        }
        rr(-3, 2.5, 3, 3, 0.6);
        fs("#3a3428", OL, 0.3);
        // задней стенки нет
        X.fillStyle = "#2b2f24";
        X.fillRect(-9.6, -W + 1.4, 1.5, W * 2 - 2.8);
      } else {
        const inner = plate(o, 1.6, p.body);
        seam(inner[0] + 4, -W + 1.6, inner[0] + 4, W - 1.6);
        seam(-1, -W + 1.6, -1, W - 1.6);
        rivets(0, 0, W - 0.9, 14, 0, TAU, 0.3);
        hatch(-5.5, -4, 2.1, p.body);
        hatch(-5.5, 4, 2.1, p.body);
        ci(-1.5, 0, 1.3);
        fs(sh(p.body, -0.2), OL, 0.4);
        if (h === 2) {
          applique(-6, -W - 1.4, 10, 2.4, p.body);
          applique(-6, W - 1, 10, 2.4, p.body);
          applique(W - 1.2, -5, 2.2, 10, p.body);
        }
      }
      // широкая маска
      rbox(7.6, -4.8, g.a - 7.6, 9.6, 0.8, sh(p.body, -0.05));
    },
  },

  // пулемётная: маленькая башенка со щитом, ствол в кожухе, лента в ящике
  mg: {
    geo(h) {
      const a = 8.2;
      const b = a + pick(h, [13, 14, 14]);
      return { a, b, hw: 0.85, tip: b + 1.5, rows: [0] };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      const hw = g.hw * p.w;
      tube(g.a - 3 - p.k, b - g.a + 3, hw, p.gun);
      // кожух с отверстиями на первой половине
      const jl = (b - g.a) * 0.55;
      tube(g.a - 1 - p.k, jl, hw * 1.9, sh(p.gun, 0.05));
      X.fillStyle = "rgba(0,0,0,.55)";
      for (let i = 0; i < 6; i++) {
        ci(g.a - p.k + (jl * (i + 0.5)) / 6.5, -hw * 0.8, 0.28);
        X.fill();
        ci(g.a - p.k + (jl * (i + 0.5)) / 6.5, hw * 0.8, 0.28);
        X.fill();
      }
      flashHider(b - p.k, 1.5, hw);
      if (h === 0) {
        // открытая турель: погон, сиденье стрелка, щит
        ci(0, 0, 8);
        fs(0, "#1b1e16", 1.6);
        ci(0, 0, 8);
        fs(0, sh(p.body, -0.1), 0.8);
        rr(-4.5, -1.6, 3.2, 3.2, 0.8);
        fs("#3a3428", OL, 0.3);
      } else if (h === 1) {
        cast(-0.5, 0, 8.2, 8.2, p.body);
        rivets(-0.5, 0, 7.2, 10, 0, TAU, 0.3);
        hatch(-3.2, 0, 2.2, p.body);
      } else {
        const ins8 = plate([-8, -7.5, 4, -8.5, 8, -5, 8, 5, 4, 8.5, -8, 7.5], 1.4, p.body);
        seam(ins8[0] + 3, -6, ins8[0] + 3, 6);
        hatch(-3.5, -2.5, 2, p.body);
        periscope(2, -4.5);
        applique(-7, 7, 8, 2, p.body);
      }
      // щит: изогнутая плита спереди
      X.beginPath();
      X.arc(0, 0, 8.4, -0.9, 0.9);
      X.arc(0, 0, 6.6, 0.9, -0.9, true);
      X.closePath();
      fs(sh(p.body, h === 2 ? -0.02 : 0.04), OL, 0.5);
      rivets(0, 0, 7.5, 5, -0.8, 0.8, 0.3);
      // коробка с лентой
      crate(-2.5, 3.4, 5.5, 2.8);
      X.strokeStyle = "#b08a3a";
      X.lineWidth = 0.5;
      X.beginPath();
      X.moveTo(3, 4.3);
      X.quadraticCurveTo(5, 2.6, 6.2, 1.2);
      X.stroke();
    },
  },

  // дробовик: широкая овальная башня, два ствола рядом, патронташ на борту
  shotgun: {
    geo(h) {
      const a = 9.6;
      const b = a + pick(h, [8.5, 9.5, 10]);
      return { a, b, hw: pick(h, [1.0, 1.15, 1.3]), tip: b + 1.6, rows: [-2.4, 2.4] };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      const hw = g.hw * p.w;
      for (const y of g.rows) {
        tube(g.a - 3 - p.k, b - g.a + 3, hw, p.gun, y);
        collar(b - p.k, 1.6, hw * 1.25, "#262b21", y);
        X.fillStyle = "#0a0c08";
        X.fillRect(b + 1.3 - p.k, y - hw * 0.7, 0.3, hw * 1.4);
      }
      if (h !== 0) {
        // планка между стволами
        rr(g.a - p.k, -0.5, (b - g.a) * 0.9, 1, 0.3);
        fs(sh(p.gun, 0.1), OL, 0.25);
      }
      if (h === 2) {
        // перфорированные кожухи на стволах
        for (const y of g.rows) {
          tube(g.a - p.k, (b - g.a) * 0.55, hw * 1.45, sh(p.gun, 0.06), y);
          X.fillStyle = "rgba(0,0,0,.5)";
          for (let i = 0; i < 4; i++) {
            ci(g.a - p.k + 1 + i * (b - g.a) * 0.12, y, 0.3);
            X.fill();
          }
        }
      }
      const rx = pick(h, [8.6, 9.2, 9.6]);
      const ry = pick(h, [9.6, 10.5, 11.2]);
      cast(-0.5, 0, rx, ry, p.body);
      rivets(-0.5, 0, Math.min(rx, ry) - 1, 10, 0, TAU, 0.3);
      // патронташ: красные гильзы вдоль борта
      for (let i = 0; i < 6; i++) {
        rr(-6 + i * 1.6, ry - 3.2, 1.1, 1.8, 0.3);
        fs("#a8402c", "#3a1a10", 0.25);
        X.fillStyle = "#c9a24a";
        X.fillRect(-6 + i * 1.6, ry - 1.9, 1.1, 0.5);
      }
      // казённик и широкая маска
      rbox(-3.5, -3.6, 5, 7.2, 0.6, sh(p.body, -0.12));
      rr(6.2, -5.2, g.a - 6.2, 10.4, 1.2);
      fs(sh(p.body, -0.06), OL, 0.6);
      bolt(7.2, -4.2);
      bolt(7.2, 4.2);
      if (h === 0) openHatch(-4.5, -5, 1.8, p.body);
      else hatch(-4.5, -5.2, 2, p.body);
      if (h === 2) {
        crate(-7.5, -ry - 0.4, 6, 2.4);
        periscope(2, -7.2);
      }
    },
  },

  // ракетница: башенка с рамой и тремя направляющими, на них ракеты с оперением
  rocket: {
    geo(h) {
      const x0 = -4.5;
      const len = pick(h, [16, 17, 18]);
      return { a: x0, b: x0 + len, hw: 8.2, tip: x0 + len, rows: [-5.2, 0, 5.2] };
    },
    draw(h, g, p) {
      cast(-1, 0, 7.4, 7.4, p.body);
      rivets(-1, 0, 6.5, 8, 0, TAU, 0.3);
      hatch(-4, 0, 1.9, p.body);
      const x0 = g.a - p.k * 0.5;
      const len = g.b - g.a;
      // рама: две поперечины и боковины
      for (const x of [x0 + 1.5, x0 + len * 0.62]) {
        rr(x, -7.6, 1.2, 15.2, 0.4);
        fs("#2f3428", OL, 0.35);
      }
      if (h >= 1) {
        for (const y of [-8.2, 7.2]) {
          rr(x0 + 0.5, y, len - 1, 1, 0.3);
          fs("#2f3428", OL, 0.35);
        }
      }
      for (const y of g.rows) {
        // направляющая
        rr(x0, y - 0.45, len, 0.9, 0.2);
        fs("#20241c", OL, 0.25);
        // ракета: корпус, стабилизаторы, красная боевая часть
        const rl = len * 0.78;
        const rx = x0 + 1;
        tube(rx, rl, 1.35, "#7d8070", y, 0.3);
        pg([rx, y - 1.35, rx - 1.4, y - 2.3, rx + 1.6, y - 1.35]);
        fs("#3b3f34", OL, 0.25);
        pg([rx, y + 1.35, rx - 1.4, y + 2.3, rx + 1.6, y + 1.35]);
        fs("#3b3f34", OL, 0.25);
        pg([rx + rl, y - 1.35, rx + rl + 2.4, y, rx + rl, y + 1.35]);
        fs("#a8402c", OL, 0.3);
      }
      if (h === 2) {
        // бронещитки по бокам рамы
        applique(x0 + 2, -10.4, len * 0.6, 2, p.body);
        applique(x0 + 2, 8.4, len * 0.6, 2, p.body);
      }
    },
  },

  // ракетный залп: пакет труб на башенке; у лёгкого открытый, у тяжёлого в бронекоробе
  mlrs: {
    geo(h) {
      const x0 = -5.5;
      const len = pick(h, [17.5, 18.5, 19]);
      return { a: x0, b: x0 + len, hw: 9, tip: x0 + len, rows: [-5.5, 0, 5.5] };
    },
    draw(h, g, p) {
      cast(-2, 0, 7.6, 7.6, p.body);
      const x0 = g.a - p.k * 0.5;
      const len = g.b - g.a;
      const ys = [-7.5, -4.5, -1.5, 1.5, 4.5, 7.5];
      if (h >= 1) {
        rbox(x0 - 0.6, -9.6, len + 0.6, 19.2, 0.9, h === 2 ? sh(p.body, -0.05) : "#3a4232");
      }
      for (const y of ys) {
        tube(x0, len, 1.4, "#4a5040", y, 0.3);
        ci(x0 + len - 0.4, y, 1.0);
        fs("#0a0c08", OL, 0.25);
      }
      // хомуты
      for (const x of [x0 + len * 0.2, x0 + len * 0.6]) {
        rr(x, -9.2, 1, 18.4, 0.3);
        fs(h === 2 ? sh(p.body, -0.08) : "#2a2e24", OL, 0.3);
        rivets(x + 0.5, 0, 0, 1);
      }
      if (h === 2) {
        // крышка из бронелистов поверх задней части пакета
        rbox(x0, -9.4, len * 0.55, 18.8, 0.8, p.body);
        rivets(x0 + len * 0.27, 0, 7.5, 6, -Math.PI / 2 - 0.4, -Math.PI / 2 + 0.4, 0.3);
        rivets(x0 + len * 0.27, 0, 7.5, 6, Math.PI / 2 - 0.4, Math.PI / 2 + 0.4, 0.3);
        links(x0 + 1, -9, 4);
      }
      if (h === 0) {
        // прицел наводчика сбоку
        rr(-6, 7.6, 3, 2, 0.5);
        fs("#2a2f25", OL, 0.3);
      }
    },
  },

  // рельсотрон-прототип: клёпаный короб, банки конденсаторов, медные катушки на двух рельсах
  rail: {
    geo(h) {
      const a = 9;
      const b = a + pick(h, [15, 16.5, 17.5]);
      const len = b - a;
      return { a, b, hw: 1.3, tip: b + 2, rows: [0], coils: { xs: [0.22, 0.5, 0.78].map((k) => a + len * k), w: 2.4, h: 3.2 } };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      const k = p.k;
      // два рельса с зазором, в зазоре свечение
      for (const y of [-1.25, 1.25]) tube(g.a - 3 - k, b - g.a + 3, 0.75 * p.w, "#4a4f45", y, 0.3);
      X.fillStyle = "rgba(127,212,255,.55)";
      X.fillRect(g.a - k, -0.35, b - g.a, 0.7);
      rr(b - k, -2.2, 2, 4.4, 0.5);
      fs("#262b21", OL, 0.35);
      // медные катушки
      for (const cx of g.coils!.xs) {
        rr(cx - 1.2 - k, -3.2, 2.4, 6.4, 0.6);
        fs("#b87333", "#4a2a10", 0.35);
        X.strokeStyle = "rgba(0,0,0,.35)";
        X.lineWidth = 0.25;
        X.beginPath();
        for (let i = 1; i < 4; i++) {
          X.moveTo(cx - 1.2 - k + i * 0.6, -3);
          X.lineTo(cx - 1.2 - k + i * 0.6, 3);
        }
        X.stroke();
      }
      // корпус башни
      const W = pick(h, [8.6, 9.4, 10.2]);
      const inner = plate([-9, -W, 6, -W, 9, -5, 9, 5, 6, W, -9, W, -11, 5, -11, -5], 1.3, p.body);
      rivets(0, 0, W - 0.8, 14, 0, TAU, 0.3);
      seam(-3, inner[1], -3, -inner[1]);
      // конденсаторы: банки с горящими крышками
      const n = pick(h, [2, 3, 4]);
      for (let i = 0; i < n; i++) {
        const y = (i - (n - 1) / 2) * 3.4;
        ci(-7, y, 1.5);
        fs("#3d4a52", OL, 0.35);
        ci(-7, y, 0.8);
        fs("#9fe8ff");
      }
      // кабели к рельсам
      X.strokeStyle = "#141810";
      X.lineWidth = 0.7;
      X.beginPath();
      X.moveTo(-5.5, -1.6);
      X.bezierCurveTo(-1, -6, 4, -4, 8.5, -1.6);
      X.moveTo(-5.5, 1.6);
      X.bezierCurveTo(-1, 6, 4, 4, 8.5, 1.6);
      X.stroke();
      hatch(1, 4.6, 1.8, p.body);
      if (h === 2) {
        applique(0, -W - 1.2, 7, 2.2, p.body);
        applique(0, W - 1, 7, 2.2, p.body);
        // кожух на казённой части рельсов
        rbox(8.5, -2.6, 3.5, 5.2, 0.5, sh(p.body, -0.06));
      }
    },
  },

  // огнемётная: круглая башня, бак с горючим на корме, шланг и раструб с запальником
  flame: {
    geo(h) {
      const a = 9.2;
      const b = a + pick(h, [6, 6.5, 7]);
      return { a, b, hw: pick(h, [1.4, 1.6, 1.8]), tip: b + 2.6, rows: [0] };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      const hw = g.hw * p.w;
      tube(g.a - 3 - p.k, b - g.a + 3, hw, p.gun);
      collar(g.a + 1 - p.k, 1, hw * 1.3, p.gun);
      pg([b - p.k, -hw, b + 2.6 - p.k, -hw - 1.2, b + 2.6 - p.k, hw + 1.2, b - p.k, hw]);
      fs("#262b21", OL, 0.4);
      // запальник
      const f = 0.7 + 0.3 * Math.sin(p.time * 13);
      glow(b + 2.6 - p.k, hw + 0.6, 1.6, "rgba(255,140,40,A)", 0.7 * f);
      ci(b + 2.6 - p.k, hw + 0.6, 0.5);
      fs("#ffb050");
      // баки на корме
      const tanks = h === 2 ? [-4.6, 4.6] : [0];
      const tl = pick(h, [10, 13, 8.5]);
      for (const y of tanks) {
        X.save();
        X.translate(-11.5, y);
        rr(-2.4, -tl / 2, 4.8, tl, 2.4);
        fs("#8a3a1a", "#3a1608", 0.45);
        X.fillStyle = "rgba(255,255,255,.18)";
        X.fillRect(-1.4, -tl / 2 + 1.5, 0.9, tl - 3);
        X.fillStyle = "#3a1608";
        X.fillRect(-2.4, -tl / 2 + 1.6, 4.8, 0.5);
        X.fillRect(-2.4, tl / 2 - 2.1, 4.8, 0.5);
        X.restore();
      }
      const R = pick(h, [9, 9.6, 10.2]);
      cast(0, 0, R, R, p.body);
      rivets(0, 0, R - 1, 10, 0, TAU, 0.3);
      // шланг от бака к стволу
      X.strokeStyle = "#141810";
      X.lineWidth = 1.1;
      X.beginPath();
      X.moveTo(-8.5, h === 2 ? 4 : 2);
      X.bezierCurveTo(-4, 8, 4, 6, 8, 1.6);
      X.stroke();
      rr(6.6, -3.4, g.a - 6.6, 6.8, 1);
      fs(sh(p.body, -0.06), OL, 0.6);
      if (h === 0) openHatch(-3, -3, 1.9, p.body);
      else {
        hatch(-3, -3.4, 2, p.body);
        periscope(2.5, -5);
      }
      if (h === 2) {
        // бронекрышка над баками
        rbox(-14.6, -8.6, 4.2, 17.2, 0.6, sh(p.body, -0.04));
        rivets(-12.5, 0, 7.6, 4, -Math.PI / 2 - 0.15, -Math.PI / 2 + 0.15, 0.3);
      }
    },
  },

  // лазер: купол с рёбрами охлаждения, широкая оптическая труба с красной линзой
  laser: {
    geo(h) {
      const a = 9;
      const b = a + pick(h, [8.5, 9.5, 10]);
      return { a, b, hw: pick(h, [2.2, 2.5, 2.8]), tip: b + 1, rows: [0] };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      const hw = g.hw * p.w;
      tube(g.a - 3 - p.k, b - g.a + 3, hw, p.gun);
      // рёбра охлаждения на трубе
      const n = pick(h, [4, 6, 6]);
      for (let i = 0; i < n; i++) {
        const x = g.a + 1 - p.k + ((b - g.a - 3) * i) / n;
        rr(x, -hw - 0.7, 0.55, hw * 2 + 1.4, 0.2);
        fs("#262b21", OL, 0.2);
      }
      if (h === 2) {
        // бронекожух на первой трети трубы
        rbox(g.a - p.k, -hw - 0.9, (b - g.a) * 0.35, hw * 2 + 1.8, 0.5, sh(p.body, -0.05));
      }
      // фокусирующее кольцо и линза
      collar(b - 1.6 - p.k, 1.6, hw * 1.25, "#2f3428");
      const pulse = 0.75 + 0.25 * Math.sin(p.time * 4);
      glow(b + 0.6 - p.k, 0, hw * 1.6, "rgba(255,80,100,A)", 0.45 * pulse);
      el(b + 0.2 - p.k, 0, 0.9, hw * 0.9);
      fs("#ff5a6a", "#5a0a14", 0.3);
      el(b - p.k, -hw * 0.3, 0.35, hw * 0.3);
      fs("rgba(255,255,255,.8)");
      // радиатор на корме: веер рёбер
      for (let i = -4; i <= 4; i++) {
        X.save();
        X.translate(-8, 0);
        X.rotate(Math.PI + i * 0.16);
        rr(5, -0.3, pick(h, [3, 3.8, 4.4]), 0.6, 0.2);
        fs("#2f3428", OL, 0.2);
        X.restore();
      }
      const R = pick(h, [9, 9.6, 10.2]);
      cast(0, 0, R, R, p.body);
      rivets(0, 0, R - 1, 10, 0, TAU, 0.3);
      // блок питания и кабель
      crate(-6, 3.5, 5, 3, "#3d4a52");
      X.fillStyle = "#ff5a6a";
      ci(-2, 5, 0.45);
      X.fill();
      X.strokeStyle = "#141810";
      X.lineWidth = 0.6;
      X.beginPath();
      X.moveTo(-1, 4.2);
      X.quadraticCurveTo(4, 4.5, 6.5, hw + 0.4);
      X.stroke();
      rr(6.2, -hw - 1, g.a - 6.2, hw * 2 + 2, 0.8);
      fs(sh(p.body, -0.08), OL, 0.5);
      if (h === 0) openHatch(-3, -3.4, 1.8, p.body);
      else cupola(-3, -3.6, 2.4, p.body);
    },
  },
};

// ================= Mk.II: сварные гранёные башни, перископы, дымовые гранатомёты, корзины =================

// гранёный корпус башни: шестигранник, вытянутый назад
function hexTurret(x0: number, x1: number, W: number, nose: number): number[] {
  return [x0, -W * 0.78, x0 + 4, -W, x1 - nose, -W, x1, -W * 0.5, x1, W * 0.5, x1 - nose, W, x0 + 4, W, x0, W * 0.78];
}
// блок дымовых гранатомётов: три трубки, смотрят вперёд и наружу
function smoke(x: number, y: number, side: number) {
  for (let i = 0; i < 3; i++) {
    X.save();
    X.translate(x + i * 1.3, y);
    X.rotate(side * (0.5 + i * 0.12));
    rr(-0.2, -0.55, 2.2, 1.1, 0.4);
    fs("#2e3328", OL, 0.25);
    X.fillStyle = "#0b0d09";
    X.fillRect(1.6, -0.4, 0.4, 0.8);
    X.restore();
  }
}
// корзина на корме: рамка и решётка
function basket(x: number, y: number, w: number, h: number) {
  rr(x, y, w, h, 0.4);
  fs("rgba(20,24,16,.55)", OL, 0.45);
  X.strokeStyle = "rgba(120,130,100,.55)";
  X.lineWidth = 0.25;
  X.beginPath();
  for (let i = 1; i < 4; i++) {
    X.moveTo(x + (w * i) / 4, y + 0.3);
    X.lineTo(x + (w * i) / 4, y + h - 0.3);
  }
  for (let i = 1; i < 3; i++) {
    X.moveTo(x + 0.3, y + (h * i) / 3);
    X.lineTo(x + w - 0.3, y + (h * i) / 3);
  }
  X.stroke();
  // скатка брезента в корзине
  rr(x + w * 0.15, y + h * 0.2, w * 0.35, h * 0.6, 0.8);
  fs("#5a5138", "#2a2618", 0.3);
}
// блоки динамической защиты рядами
function era(x: number, y: number, cols: number, rows: number, w: number, h: number, c: string) {
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) rbox(x + i * (w + 0.3), y + j * (h + 0.3), w, h, 0.35, sh(c, 0.04), 0.35);
}
function antenna(x: number, y: number, len: number, t: number) {
  ci(x, y, 0.55);
  fs("#20241c", OL, 0.25);
  X.strokeStyle = "rgba(20,24,16,.8)";
  X.lineWidth = 0.25;
  X.beginPath();
  X.moveTo(x, y);
  X.lineTo(x - len, y + Math.sin(t * 2.5 + x) * 0.6);
  X.stroke();
}
// прицел наводчика: коробка со стеклом
function sight(x: number, y: number, c: string) {
  rbox(x, y - 1.2, 3, 2.4, 0.4, sh(c, -0.1), 0.35);
  X.fillStyle = "rgba(150,210,230,.85)";
  X.fillRect(x + 2.4, y - 0.8, 0.5, 1.6);
}
function grille(x: number, y: number, w: number, h: number, n: number) {
  rr(x, y, w, h, 0.4);
  fs("#1c2117", OL, 0.35);
  X.strokeStyle = "#4c5a3a";
  X.lineWidth = 0.3;
  X.beginPath();
  for (let i = 1; i < n; i++) {
    const v = x + (w * i) / n;
    X.moveTo(v, y + 0.3);
    X.lineTo(v, y + h - 0.3);
  }
  X.stroke();
}

const MK2: Partial<Record<AmmoKind, Design>> = {
  // бронебойная: гранёная башня, длинная пушка с эжектором и двухкамерным тормозом
  ap: {
    geo(h) {
      const a = 11.5;
      const b = a + pick(h, [14, 15, 16]);
      return { a, b, hw: pick(h, [1.35, 1.6, 1.85]), tip: b + 2.6, rows: [0] };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      const hw = g.hw * p.w;
      tube(g.a - 4 - p.k, b - g.a + 4, hw, p.gun);
      // эжектор посередине ствола
      const ex = g.a + (b - g.a) * 0.38 - p.k;
      tube(ex, 2.6, hw * 1.55, sh(p.gun, 0.06));
      brake(b - p.k, 2.6, hw * 1.35, 2);
      const W = pick(h, [8.6, 9.4, 10]);
      if (h >= 1) basket(-14.2, -6.5, 4.6, 13);
      plate(hexTurret(-10.5, 10, W, 4), 1.6, p.body);
      seam(-4, -W + 1.6, -4, W - 1.6);
      // маска
      rbox(8.2, -3.4, g.a - 8.2, 6.8, 0.8, sh(p.body, -0.06));
      cupola(-4, -4.4, 2.5, p.body);
      sight(1.5, -5.6, p.body);
      if (h === 0) openHatch(-4, 4.4, 1.7, p.body);
      else hatch(-4, 4.6, 1.9, p.body);
      periscope(3, 5, 0);
      if (h >= 1) {
        smoke(5, -W + 0.6, -1);
        smoke(5, W - 0.6, 1);
      }
      if (h === 2) {
        era(3, -W - 2.2, 3, 1, 1.9, 1.9, p.body);
        era(3, W + 0.3, 3, 1, 1.9, 1.9, p.body);
        era(10.2, -5, 1, 2, 1.6, 2.2, p.body);
        era(10.2, 0.6, 1, 2, 1.6, 2.2, p.body);
      }
      antenna(-9, -5, 5, p.time);
    },
  },

  // фугасная: широкая низкая башня, автомат заряжания в кормовой нише, толстая гаубица
  he: {
    geo(h) {
      const a = 11;
      const b = a + pick(h, [8.5, 9.5, 10]);
      return { a, b, hw: pick(h, [2.7, 3.1, 3.4]), tip: b + 4.2, rows: [0] };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      const hw = g.hw * p.w;
      tube(g.a - 3 - p.k, b - g.a + 3, hw, p.gun);
      // теплозащитный кожух и противовес
      tube(g.a - p.k, (b - g.a) * 0.45, hw * 1.2, sh(p.gun, 0.05));
      collar(b - 1.6 - p.k, 1.2, hw * 1.25, p.gun);
      brake(b - p.k, 4.2, hw * 1.4, 4);
      const W = pick(h, [9.2, 10, 10.6]);
      // ниша автомата заряжания: у лёгкого открытая стеллажом
      if (h === 0) {
        rr(-15, -7, 5, 14, 0.6);
        fs("#2b2f24", OL, 0.4);
        for (let j = 0; j < 4; j++) for (let i = 0; i < 2; i++) {
          ci(-13.8 + i * 2.2, -5.2 + j * 3.4, 0.9);
          fs("#b08a3a", "#3a2e14", 0.25);
        }
      } else {
        plate([-15.5, -7.5, -10, -8.5, -10, 8.5, -15.5, 7.5], 1, sh(p.body, -0.04));
        grille(-14.6, -4, 3.4, 8, 5);
      }
      const inner = plate([-10.5, -W, 7, -W, 10.5, -6, 10.5, 6, 7, W, -10.5, W], 1.7, p.body);
      seam(inner[0] + 5, -W + 1.7, inner[0] + 5, W - 1.7);
      rbox(8.6, -4.6, g.a - 8.6, 9.2, 0.8, sh(p.body, -0.06));
      cupola(-5, 4.5, 2.4, p.body);
      hatch(-5, -4.5, 2, p.body);
      sight(1, -6.4, p.body);
      if (h >= 1) {
        smoke(6, -W + 0.6, -1);
        smoke(6, W - 0.6, 1);
      }
      if (h === 2) {
        // решётчатые экраны вокруг башни
        X.strokeStyle = "rgba(30,34,26,.9)";
        X.lineWidth = 0.5;
        for (const s of [-1, 1]) {
          rr(-11, s > 0 ? W + 0.6 : -W - 2.4, 18, 1.8, 0.3);
          X.stroke();
          X.beginPath();
          for (let x = -10; x < 7; x += 1.6) {
            X.moveTo(x, s > 0 ? W + 0.6 : -W - 2.4);
            X.lineTo(x, s > 0 ? W + 2.4 : -W - 0.6);
          }
          X.stroke();
        }
      }
      antenna(-9.5, 6.5, 5, p.time);
    },
  },

  // пулемётная: спаренный пулемёт; у лёгкого дистанционный модуль, у тяжёлого бронебашня со щитом
  mg: {
    geo(h) {
      const a = 8.4;
      const b = a + pick(h, [13, 14, 14.5]);
      return { a, b, hw: 0.8, tip: b + 1.4, rows: [-1.7, 1.7] };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      const hw = g.hw * p.w;
      for (const y of g.rows) {
        tube(g.a - 3 - p.k, b - g.a + 3, hw, p.gun, y);
        tube(g.a - 1 - p.k, (b - g.a) * 0.45, hw * 1.6, sh(p.gun, 0.06), y);
        flashHider(b - p.k, 1.4, hw, y);
      }
      if (h === 0) {
        // дистанционный модуль: тумба, оптика, без люков
        ci(0, 0, 6.5);
        fs(sh(p.body, -0.2), OL, 0.6);
        plate([-5, -4.5, 5, -4.5, 8.4, -2.8, 8.4, 2.8, 5, 4.5, -5, 4.5], 1.1, p.body);
        rbox(-2, -6.8, 5, 2.6, 0.4, "#2e3a3e");
        X.fillStyle = "rgba(150,210,230,.9)";
        X.fillRect(2.4, -6.3, 0.5, 1.6);
        crate(-6.5, 4.6, 5, 2.4);
      } else {
        const W = pick(h, [7.6, 8.2, 8.8]);
        plate(hexTurret(-9, 8.4, W, 3), 1.3, p.body);
        hatch(-3.5, 0, 2, p.body);
        sight(0.5, -W + 1.6, p.body);
        crate(-7, W - 0.4, 6, 2.4);
        crate(-7, -W - 2, 6, 2.4);
        if (h === 2) {
          // щит перед стволами
          plate([6.5, -6.5, 9, -5, 9, 5, 6.5, 6.5], 0.6, sh(p.body, 0.03));
          era(-5, -W - 4.4, 3, 1, 1.8, 1.8, p.body);
        }
        smoke(3, -W + 0.4, -1);
        smoke(3, W - 0.4, 1);
      }
      antenna(-6, -3, 4, p.time);
    },
  },

  // дробовик: автоматический, два ствола под общим кожухом, коробчатые магазины по бокам
  shotgun: {
    geo(h) {
      const a = 10.2;
      const b = a + pick(h, [9, 10, 10.5]);
      return { a, b, hw: pick(h, [0.95, 1.1, 1.25]), tip: b + 1.6, rows: [-2.4, 2.4] };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      const hw = g.hw * p.w;
      for (const y of g.rows) {
        tube(g.a - 3 - p.k, b - g.a + 3, hw, p.gun, y);
        brake(b - p.k, 1.6, hw * 1.25, 2, y);
      }
      // общий кожух с прорезями
      rr(g.a - p.k, -3.8, (b - g.a) * 0.55, 7.6, 0.8);
      fs(sh(p.gun, 0.08), OL, 0.4);
      X.fillStyle = "rgba(0,0,0,.45)";
      for (let i = 0; i < 4; i++) X.fillRect(g.a + 1 - p.k + i * (b - g.a) * 0.12, -0.6, (b - g.a) * 0.06, 1.2);
      const W = pick(h, [9, 9.8, 10.4]);
      if (h >= 1) basket(-13.6, -5, 3.8, 10);
      plate([-10, -W * 0.8, -6, -W, 6, -W, 9.5, -W * 0.7, 9.5, W * 0.7, 6, W, -6, W, -10, W * 0.8], 1.6, p.body);
      // магазины торчат из бортов
      for (const s of [-1, 1]) {
        rbox(-2.5, s > 0 ? W - 0.6 : -W - 2.4, 4.5, 3, 0.5, "#3a3f30", 0.45);
        X.fillStyle = "#a8402c";
        X.fillRect(-2, s > 0 ? W + 1.6 : -W - 2.1, 3.5, 0.5);
      }
      rbox(7.6, -5, g.a - 7.6, 10, 0.8, sh(p.body, -0.06));
      cupola(-5, 0, 2.4, p.body);
      sight(1, -5.4, p.body);
      if (h === 0) openHatch(1.5, 4.6, 1.6, p.body);
      else periscope(2.5, 5, 0);
      if (h === 2) {
        era(8.2, -W - 1.8, 1, 3, 2, 1.7, p.body);
        era(8.2, W - 3.7, 1, 3, 2, 1.7, p.body);
      }
      antenna(-8.5, -5.5, 5, p.time);
    },
  },

  // ракетница: гранёная башня, пусковые блоки на кронштейнах по бокам
  rocket: {
    geo(h) {
      const x0 = -6;
      const len = pick(h, [16, 17, 18]);
      const rows = h === 0 ? [-7, 7] : [-8.2, -5.6, 5.6, 8.2];
      return { a: x0, b: x0 + len, hw: 9.6, tip: x0 + len, rows };
    },
    draw(h, g, p) {
      const x0 = g.a - p.k * 0.5;
      const len = g.b - g.a;
      // кронштейны
      for (const s of [-1, 1]) {
        rr(-2, s > 0 ? 3 : -5, 3, 2, 0.4);
        fs("#2f3428", OL, 0.3);
      }
      const W = 6.4;
      plate(hexTurret(-8.5, 8.5, W, 3), 1.2, p.body);
      cupola(-3, 0, 2.2, p.body);
      sight(2.5, -2, p.body);
      // блоки
      const pods = h === 0 ? [7] : [6.9];
      for (const s of [-1, 1]) {
        for (const cy of pods) {
          const yc = s * cy;
          const ph = h === 0 ? 2.2 : 3.4;
          rbox(x0, yc - ph, len, ph * 2, 0.6, h === 2 ? sh(p.body, -0.04) : "#3a4232", 0.5);
          for (const ry of g.rows.filter((r) => Math.sign(r) === s)) {
            rr(x0 + 1, ry - 1, len - 2, 2, 0.5);
            fs("rgba(0,0,0,.18)");
            ci(x0 + len - 0.8, ry, 0.9);
            fs("#a8402c", "#3a1a10", 0.3);
          }
          if (h === 2) rivets(x0 + len * 0.3, yc, 0, 1);
        }
      }
      if (h === 2) {
        // бронекрышки на торцах блоков
        for (const s of [-1, 1]) rbox(x0 - 1.2, s * 6.9 - 3.6, 1.6, 7.2, 0.4, sh(p.body, -0.1));
      }
      antenna(-7, 3, 4, p.time);
    },
  },

  // ракетный залп: транспортно-пусковой контейнер на башне
  mlrs: {
    geo(h) {
      const x0 = -7;
      const len = pick(h, [19, 20, 21]);
      return { a: x0, b: x0 + len, hw: 9.8, tip: x0 + len, rows: [-6.4, -2.1, 2.1, 6.4] };
    },
    draw(h, g, p) {
      plate(hexTurret(-8, 7, 7, 3), 1.2, p.body);
      const x0 = g.a - p.k * 0.5;
      const len = g.b - g.a;
      const boxes = h === 0 ? [[-9.4, 8.6], [0.8, 8.6]] : [[-9.8, 19.6]];
      for (const [y, w] of boxes) {
        rbox(x0, y, len, w, 0.9, h === 2 ? sh(p.body, -0.05) : "#3e4636", 0.6);
        // рёбра жёсткости на крышке
        for (let i = 1; i < 5; i++) seam(x0 + (len * i) / 5, y + 0.9, x0 + (len * i) / 5, y + w - 0.9);
      }
      // торец с крышками труб
      for (const ry of [-8.4, -6.4, -4.2, -2.1, 2.1, 4.2, 6.4, 8.4]) {
        rr(x0 + len - 1.4, ry - 0.8, 1.4, 1.6, 0.4);
        fs("#a8402c", "#3a1a10", 0.25);
      }
      // маркировка
      X.fillStyle = "rgba(230,225,200,.55)";
      X.fillRect(x0 + 2, -1.2, 4, 0.5);
      X.fillRect(x0 + 2, 0.7, 4, 0.5);
      if (h === 2) {
        // бронеэкраны по бортам контейнера
        rbox(x0 + 1, -11.4, len - 3, 1.8, 0.4, sh(p.body, -0.02));
        rbox(x0 + 1, 9.6, len - 3, 1.8, 0.4, sh(p.body, -0.02));
      }
      sight(-6, -9.2, p.body);
    },
  },

  // рельсотрон: гранёная башня с батареями конденсаторов по бортам, катушки-рамки на рельсах
  rail: {
    geo(h) {
      const a = 10;
      const b = a + pick(h, [16, 17.5, 18.5]);
      const len = b - a;
      return { a, b, hw: 1.3, tip: b + 2.2, rows: [0], coils: { xs: [0.2, 0.47, 0.74].map((k) => a + len * k), w: 2, h: 3.4 } };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      const k = p.k;
      for (const y of [-1.3, 1.3]) tube(g.a - 3 - k, b - g.a + 3, 0.8 * p.w, "#454b46", y, 0.3);
      X.fillStyle = "rgba(127,212,255,.6)";
      X.fillRect(g.a - k, -0.35, b - g.a, 0.7);
      rr(b - k, -2.4, 2.2, 4.8, 0.6);
      fs("#262b21", OL, 0.35);
      for (const cx of g.coils!.xs) {
        rr(cx - 1 - k, -3.4, 2, 6.8, 0.5);
        fs("#2a3038", OL, 0.35);
        X.fillStyle = "#7fd4ff";
        X.fillRect(cx - 0.25 - k, -2.9, 0.5, 5.8);
      }
      const W = pick(h, [8.6, 9.4, 10]);
      plate(hexTurret(-11, 10, W, 4), 1.5, p.body);
      // батареи конденсаторов
      const banks = h === 0 ? [-1] : [-1, 1];
      for (const s of banks) {
        rbox(-9, s > 0 ? W - 0.4 : -W - 2.6, 12, 3, 0.5, "#3a4448", 0.45);
        X.fillStyle = "#9fe8ff";
        for (let i = 0; i < 5; i++) X.fillRect(-8 + i * 2.2, s > 0 ? W + 0.8 : -W - 1.4, 1.2, 0.6);
      }
      grille(-10, -3, 3, 6, 4);
      cupola(-3, 4, 2.2, p.body);
      sight(2, -4.5, p.body);
      rbox(8.6, -3, g.a - 8.6, 6, 0.6, sh(p.body, -0.08));
      if (h === 2) {
        // кожух на казённой части рельсов
        rbox(g.a - k, -2.8, 4, 5.6, 0.5, sh(p.body, -0.04));
        era(4, -W - 2.2, 2, 1, 1.9, 1.9, p.body);
      }
      antenna(-10, 6, 5, p.time);
    },
  },

  // огнемётная: гранёная башня, два бака по бортам кормы, бронированный рукав и широкий раструб
  flame: {
    geo(h) {
      const a = 10;
      const b = a + pick(h, [6.5, 7, 7.5]);
      return { a, b, hw: pick(h, [1.5, 1.7, 1.9]), tip: b + 3, rows: [0] };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      const hw = g.hw * p.w;
      tube(g.a - 3 - p.k, b - g.a + 3, hw, p.gun);
      // щиток раструба и сам раструб
      rbox(b - 1.6 - p.k, -hw - 1.6, 1.2, hw * 2 + 3.2, 0.3, "#2a2f25");
      pg([b - p.k, -hw, b + 3 - p.k, -hw - 1.6, b + 3 - p.k, hw + 1.6, b - p.k, hw]);
      fs("#262b21", OL, 0.4);
      const f = 0.7 + 0.3 * Math.sin(p.time * 13);
      for (const s of [-1, 1]) {
        glow(b + 3 - p.k, s * (hw + 1.2), 1.4, "rgba(255,140,40,A)", 0.6 * f);
        ci(b + 3 - p.k, s * (hw + 1.2), 0.4);
        fs("#ffb050");
      }
      const W = pick(h, [8.6, 9.4, 10]);
      const tanks = h === 0 ? [W - 1] : [-(W - 1), W - 1];
      for (const y of tanks) {
        X.save();
        X.translate(-9, y);
        rr(-6, -2.2, 10, 4.4, 2.2);
        fs("#8a3a1a", "#3a1608", 0.45);
        X.fillStyle = "rgba(255,255,255,.18)";
        X.fillRect(-4.5, -1.4, 7, 0.8);
        X.fillStyle = "#3a1608";
        X.fillRect(-3.5, -2.2, 0.5, 4.4);
        X.fillRect(1.5, -2.2, 0.5, 4.4);
        X.restore();
      }
      plate(hexTurret(-9, 9.5, W - 1.4, 3.5), 1.5, p.body);
      // бронированный рукав
      rr(-6, -1.4, 14, 2.8, 1.2);
      fs("#2a2e24", OL, 0.4);
      X.strokeStyle = "rgba(0,0,0,.4)";
      X.lineWidth = 0.3;
      X.beginPath();
      for (let x = -5; x < 8; x += 1.4) {
        X.moveTo(x, -1.4);
        X.lineTo(x, 1.4);
      }
      X.stroke();
      rbox(7.8, -3.6, g.a - 7.8, 7.2, 0.7, sh(p.body, -0.06));
      cupola(-3, -4.6, 2.2, p.body);
      sight(1.5, 4.6, p.body);
      if (h === 2) {
        // бронекрышки над баками
        for (const y of tanks) rbox(-15.4, y - 2.8, 6.4, 5.6, 0.5, sh(p.body, -0.04));
        era(4, -W - 0.6, 2, 1, 1.9, 1.9, p.body);
        era(4, W - 1.4, 2, 1, 1.9, 1.9, p.body);
      }
    },
  },

  // лазер: гранёная башня с радиаторными панелями по бортам, труба с рёбрами, двойное кольцо и датчик
  laser: {
    geo(h) {
      const a = 10;
      const b = a + pick(h, [9.5, 10.5, 11]);
      return { a, b, hw: pick(h, [2.1, 2.4, 2.7]), tip: b + 1, rows: [0] };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      const hw = g.hw * p.w;
      tube(g.a - 3 - p.k, b - g.a + 3, hw, p.gun);
      for (let i = 0; i < 7; i++) {
        const x = g.a + 0.5 - p.k + ((b - g.a - 4) * i) / 7;
        rr(x, -hw - 0.9, 0.5, hw * 2 + 1.8, 0.2);
        fs("#262b21", OL, 0.2);
      }
      if (h === 2) rbox(g.a - p.k, -hw - 1.2, (b - g.a) * 0.3, hw * 2 + 2.4, 0.5, sh(p.body, -0.05));
      collar(b - 3 - p.k, 1, hw * 1.3, "#2f3428");
      collar(b - 1.6 - p.k, 1.2, hw * 1.2, "#2f3428");
      const pulse = 0.75 + 0.25 * Math.sin(p.time * 4);
      glow(b + 0.6 - p.k, 0, hw * 1.7, "rgba(255,80,100,A)", 0.45 * pulse);
      el(b + 0.2 - p.k, 0, 0.9, hw * 0.9);
      fs("#ff5a6a", "#5a0a14", 0.3);
      el(b - p.k, -hw * 0.3, 0.35, hw * 0.3);
      fs("rgba(255,255,255,.8)");
      const W = pick(h, [8.6, 9.4, 10]);
      // радиаторные панели по бортам
      for (const s of h === 0 ? [1] : [-1, 1]) grille(-9, s > 0 ? W - 0.6 : -W - 2.4, 11, 3, 8);
      plate(hexTurret(-11, 9.5, W, 4), 1.5, p.body);
      // датчик дальномера
      rbox(2, -6.4, 3.4, 2.6, 0.5, "#2e3a3e", 0.4);
      ci(5, -5.1, 0.7);
      fs("#ff5a6a");
      crate(-8, 2.5, 5, 3, "#3d4a52");
      cupola(-4, -3.5, 2.2, p.body);
      rbox(8.2, -hw - 1, g.a - 8.2, hw * 2 + 2, 0.6, sh(p.body, -0.08));
      if (h === 2) {
        era(3, W - 0.3, 3, 1, 1.9, 1.9, p.body);
        era(3, -W - 1.6, 3, 1, 1.9, 1.9, p.body);
      }
      antenna(-10, -5.5, 5, p.time);
    },
  },
};

// ================= Mk.III: клиновидные башни, гладкие панели, светящиеся полосы, датчики, активная защита =================

const PANEL = "#2b3226";
const GLOW = "#7fe0ff";

// клин: острый нос, скошенные скулы
function wedge(x0: number, x1: number, W: number): number[] {
  return [x0, -W * 0.72, x0 + 3, -W, x1 - 7, -W, x1, -W * 0.3, x1, W * 0.3, x1 - 7, W, x0 + 3, W, x0, W * 0.72];
}
// светящаяся полоса, мерцает
function strip(x: number, y: number, w: number, h: number, t: number, col = GLOW) {
  const a = 0.75 + 0.25 * Math.sin(t * 3 + x * 0.7);
  X.save();
  X.fillStyle = col;
  // ореол вторым прямоугольником: размытая тень на каждую полосу заметно дороже
  X.globalAlpha = a * 0.3;
  X.fillRect(x - 0.4, y - 0.4, w + 0.8, h + 0.8);
  X.globalAlpha = a;
  X.fillRect(x, y, w, h);
  X.restore();
}
// датчик: тёмный купол со стеклом
function sensor(x: number, y: number, q: number) {
  ci(x, y, q);
  fs("#1a1f1a", OL, 0.35);
  ci(x + q * 0.25, y - q * 0.15, q * 0.45);
  fs("#2e5a6a");
  ci(x + q * 0.35, y - q * 0.3, q * 0.15);
  fs("rgba(255,255,255,.8)");
}
// пусковая активной защиты: коробка с двумя ячейками
function aps(x: number, y: number) {
  rbox(x, y - 1.1, 2.6, 2.2, 0.3, "#30382c", 0.3);
  X.fillStyle = "#0b0d09";
  X.fillRect(x + 1.8, y - 0.8, 0.6, 0.6);
  X.fillRect(x + 1.8, y + 0.2, 0.6, 0.6);
}
// навесной модуль брони: тёмная плита с жёлтым шевроном
function armorModule(x: number, y: number, w: number, h: number) {
  rbox(x, y, w, h, 0.5, "#3a4232", 0.4);
  X.strokeStyle = "rgba(225,190,60,.75)";
  X.lineWidth = 0.35;
  X.beginPath();
  X.moveTo(x + w * 0.3, y + h * 0.3);
  X.lineTo(x + w * 0.55, y + h * 0.5);
  X.lineTo(x + w * 0.3, y + h * 0.7);
  X.stroke();
}
// гладкий корпус башни: клин, тёмная вставка и линии панелей
function hull3(x0: number, x1: number, W: number, c: string) {
  const inner = plate(wedge(x0, x1, W), 1.3, c, 0.7);
  pg(ins(inner, 2.2));
  fs(0, "rgba(0,0,0,.22)", 0.3);
  seam(x0 + 6, -W + 1.3, x0 + 6, W - 1.3);
  seam(x1 - 9, -W + 1.3, x1 - 9, W - 1.3);
  return inner;
}
// гладкоствольная труба с термокожухом из сегментов
function sleeve(x: number, len: number, hw: number, c: string, y = 0) {
  tube(x, len, hw, c, y);
  X.strokeStyle = "rgba(0,0,0,.35)";
  X.lineWidth = 0.3;
  X.beginPath();
  for (let i = 1; i < 5; i++) {
    const v = x + (len * i) / 5;
    X.moveTo(v, y - hw);
    X.lineTo(v, y + hw);
  }
  X.stroke();
}

const MK3: Partial<Record<AmmoKind, Design>> = {
  // бронебойная: клиновидная башня, гладкоствольная пушка в термокожухе без тормоза
  ap: {
    geo(h) {
      const a = 12;
      const b = a + pick(h, [15, 16, 17]);
      return { a, b, hw: pick(h, [1.3, 1.5, 1.75]), tip: b + 1.2, rows: [0] };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      const hw = g.hw * p.w;
      tube(g.a - 4 - p.k, 5, hw, p.gun);
      sleeve(g.a - p.k, b - g.a, hw, sh(p.gun, 0.05));
      collar(b - p.k, 1.2, hw * 1.1, "#262b21");
      // датчик изгиба ствола на дуле
      rr(b - 1 - p.k, -hw - 0.9, 1.2, 0.9, 0.2);
      fs("#1a1f1a", OL, 0.2);
      const W = pick(h, [8.4, 9.2, 9.8]);
      hull3(-11, 11, W, p.body);
      rbox(9, -3, g.a - 9, 6, 0.6, PANEL);
      strip(-6, -W + 1.8, 9, 0.5, p.time);
      strip(-6, W - 2.3, 9, 0.5, p.time);
      if (h === 0) {
        // необитаемая башня: только мачта датчиков
        sensor(-4, 0, 2.2);
        sensor(2, -4.6, 1.2);
      } else {
        hatch(-5, 4, 1.8, p.body);
        sensor(-5, -4, 2);
        sensor(3, -5.4, 1.3);
        aps(5, W - 1.6);
        aps(5, -W + 1.6);
      }
      if (h === 2) {
        armorModule(2, -W - 2.6, 7, 2.6);
        armorModule(2, W, 7, 2.6);
        armorModule(-12, -4, 2.4, 8);
      }
    },
  },

  // фугасная: крупнокалиберное орудие, барабан автомата заряжания сверху, перфорированный тормоз
  he: {
    geo(h) {
      const a = 11;
      const b = a + pick(h, [9, 10, 10.5]);
      return { a, b, hw: pick(h, [2.6, 3, 3.3]), tip: b + 3.8, rows: [0] };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      const hw = g.hw * p.w;
      tube(g.a - 3 - p.k, 4, hw, p.gun);
      sleeve(g.a - p.k, b - g.a, hw, sh(p.gun, 0.05));
      // перфорированный тормоз
      rr(b - p.k, -hw * 1.3, 3.8, hw * 2.6, 0.6);
      fs("#262b21", OL, 0.4);
      X.fillStyle = "#0a0c08";
      for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {
        ci(b + 0.8 + i * 1.1 - p.k, s * hw * 0.65, 0.4);
        X.fill();
      }
      const W = pick(h, [9.2, 10, 10.6]);
      hull3(-12, 10.5, W, p.body);
      rbox(8.6, -4.6, g.a - 8.6, 9.2, 0.7, PANEL);
      // барабан автомата заряжания
      ci(-5.5, 0, 4.6);
      fs(PANEL, OL, 0.5);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + p.time * 0.2;
        ci(-5.5 + Math.cos(a) * 3, Math.sin(a) * 3, 0.75);
        fs("#b08a3a", "#3a2e14", 0.2);
      }
      ci(-5.5, 0, 1.4);
      fs("#1a1f1a", OL, 0.3);
      strip(0, -W + 1.8, 7, 0.5, p.time);
      strip(0, W - 2.3, 7, 0.5, p.time);
      if (h === 0) sensor(2, -4, 1.6);
      else {
        sensor(2.5, -5, 1.8);
        hatch(3, 4.6, 1.6, p.body);
        aps(5.5, W - 1.6);
        aps(5.5, -W + 1.6);
      }
      if (h === 2) {
        armorModule(-10, -W - 2.6, 9, 2.6);
        armorModule(-10, W, 9, 2.6);
        armorModule(10.5, -6, 2, 12);
      }
    },
  },

  // пулемётная: вращающийся многоствольный пулемёт, барабан с лентой
  mg: {
    geo(h) {
      const a = 8.6;
      const b = a + pick(h, [12, 13, 13.5]);
      return { a, b, hw: 0.6, tip: b + 0.8, rows: [-1.3, 0, 1.3] };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      // блок стволов: три видимых ствола и хомуты; хомуты бегут при стрельбе
      for (const y of g.rows) tube(g.a - 2 - p.k, b - g.a + 2, 0.55 * p.w, p.gun, y, 0.25);
      for (const kx of [0.25, 0.6, 0.95]) {
        rr(g.a + (b - g.a) * kx - 0.5 - p.k, -2.2, 1, 4.4, 0.4);
        fs("#262b21", OL, 0.3);
      }
      rr(g.a - 2.5 - p.k, -2.6, 3, 5.2, 1);
      fs("#2a2f25", OL, 0.4);
      const W = pick(h, [7, 7.6, 8.2]);
      if (h === 0) {
        // модуль на тумбе
        ci(-1, 0, 6.2);
        fs(sh(p.body, -0.2), OL, 0.5);
        plate([-6, -4.6, 4, -5, 7, -2.6, 7, 2.6, 4, 5, -6, 4.6], 1, p.body);
      } else hull3(-9, 8.5, W, p.body);
      // барабан с лентой
      ci(-4, W - 1.2, 2.8);
      fs(PANEL, OL, 0.45);
      ci(-4, W - 1.2, 1.2);
      fs("#b08a3a", "#3a2e14", 0.25);
      X.strokeStyle = "#b08a3a";
      X.lineWidth = 0.45;
      X.beginPath();
      X.moveTo(-1.5, W - 1.6);
      X.quadraticCurveTo(3, W - 2, 6, 2.4);
      X.stroke();
      sensor(1, -W + 2, 1.5);
      strip(-7, -1.8, 0.5, 3.6, p.time);
      if (h === 2) {
        armorModule(-7, -W - 2.4, 8, 2.4);
        // щит перед блоком стволов
        plate([7, -4, 9, -3, 9, 3, 7, 4], 0.5, PANEL);
      }
      if (h >= 1) aps(3, -W + 1.4);
    },
  },

  // дробовик: барабанный магазин на башне, два ствола в общем корпусе с вентиляцией
  shotgun: {
    geo(h) {
      const a = 10.4;
      const b = a + pick(h, [9.5, 10.5, 11]);
      return { a, b, hw: pick(h, [0.9, 1.05, 1.2]), tip: b + 1.2, rows: [-2.2, 2.2] };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      const hw = g.hw * p.w;
      for (const y of g.rows) tube(g.a - 2 - p.k, b - g.a + 2, hw, p.gun, y);
      // общий корпус стволов
      rr(g.a - 1 - p.k, -3.6, (b - g.a) * 0.75, 7.2, 1.2);
      fs(PANEL, OL, 0.4);
      X.fillStyle = "rgba(0,0,0,.55)";
      for (let i = 0; i < 5; i++) X.fillRect(g.a + 0.5 - p.k + i * 1.4, -0.5, 0.7, 1);
      for (const y of g.rows) {
        ci(b + 0.6 - p.k, y, hw * 0.9);
        fs("#0a0c08", OL, 0.25);
      }
      const W = pick(h, [9, 9.8, 10.4]);
      hull3(-11, 10, W, p.body);
      // барабан
      ci(-4, 0, 4.4);
      fs("#3a4232", OL, 0.5);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU;
        ci(-4 + Math.cos(a) * 3.2, Math.sin(a) * 3.2, 0.6);
        fs("#a8402c", "#3a1a10", 0.2);
      }
      ci(-4, 0, 1.6);
      fs(PANEL, OL, 0.3);
      strip(2, -W + 1.8, 6, 0.5, p.time);
      strip(2, W - 2.3, 6, 0.5, p.time);
      if (h === 0) sensor(3, 0, 1.6);
      else {
        sensor(3, -4.6, 1.6);
        hatch(3.5, 4.6, 1.6, p.body);
      }
      if (h === 2) {
        armorModule(1, -W - 2.6, 7, 2.6);
        armorModule(1, W, 7, 2.6);
        aps(-11, -6.5);
        aps(-11, 4.5);
      }
    },
  },

  // ракетница: закрытый бронированный пусковой модуль на клиновидной башне, ячейки с крышками
  rocket: {
    geo(h) {
      const x0 = -5;
      const len = pick(h, [15, 16, 17]);
      const rows = h === 0 ? [-3, 3] : [-6, -2, 2, 6];
      return { a: x0, b: x0 + len, hw: h === 0 ? 5 : 8.4, tip: x0 + len, rows };
    },
    draw(h, g, p) {
      hull3(-9, 8, 7, p.body);
      const x0 = g.a - p.k * 0.5;
      const len = g.b - g.a;
      const hh = g.hw;
      rbox(x0, -hh, len, hh * 2, 0.8, h === 2 ? "#3a4232" : PANEL, 0.6);
      for (const ry of g.rows) {
        rr(x0 + 1.2, ry - 1.6, len - 2.4, 3.2, 0.8);
        fs("rgba(0,0,0,.22)", "rgba(255,255,255,.06)", 0.25);
        // откинутая крышка ячейки
        rr(x0 + len - 1, ry - 1.4, 1.6, 2.8, 0.5);
        fs("#a8402c", "#3a1a10", 0.25);
      }
      strip(x0 + 1, -hh + 0.6, len - 2, 0.4, p.time, "#ffb347");
      strip(x0 + 1, hh - 1, len - 2, 0.4, p.time, "#ffb347");
      sensor(-7, -5.5, 1.4);
      if (h === 2) {
        armorModule(x0 + 2, -hh - 2.4, len - 4, 2.4);
        armorModule(x0 + 2, hh, len - 4, 2.4);
      }
    },
  },

  // ракетный залп: модуль с сотами ячеек вертикального пуска, у тяжёлого под бронекрышками
  mlrs: {
    geo(h) {
      const x0 = -8;
      const len = pick(h, [19, 20, 21]);
      return { a: x0, b: x0 + len, hw: 9.8, tip: x0 + len, rows: [-6.6, -2.2, 2.2, 6.6] };
    },
    draw(h, g, p) {
      hull3(-9, 7, 7, p.body);
      const x0 = g.a - p.k * 0.5;
      const len = g.b - g.a;
      rbox(x0, -9.8, len, 19.6, 0.9, PANEL, 0.6);
      // соты ячеек
      const cols = pick(h, [4, 5, 5]);
      const rowsN = 4;
      const cw = (len - 3) / cols;
      const chh = 18 / rowsN;
      for (let i = 0; i < cols; i++) for (let j = 0; j < rowsN; j++) {
        const cx = x0 + 1.5 + cw * (i + 0.5);
        const cy = -9 + chh * (j + 0.5);
        const r = Math.min(cw, chh) * 0.42;
        X.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * TAU;
          if (k === 0) X.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
          else X.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        }
        X.closePath();
        fs(h === 2 && i < 2 ? "#3a4232" : "#1a1f1a", OL, 0.25);
        if (!(h === 2 && i < 2)) {
          ci(cx, cy, r * 0.4);
          fs("#a8402c");
        }
      }
      strip(x0 + 1, -9.4, len - 2, 0.4, p.time, "#ffb347");
      strip(x0 + 1, 9, len - 2, 0.4, p.time, "#ffb347");
      if (h === 2) {
        armorModule(x0 + 1, -12.2, len - 2, 2.4);
        armorModule(x0 + 1, 9.8, len - 2, 2.4);
      }
      if (h >= 1) sensor(-7.5, 0, 1.6);
    },
  },

  // рельсотрон: длинные рельсы со светящимися сегментами, энергоядро в башне, вентиляция
  rail: {
    geo(h) {
      const a = 11;
      const b = a + pick(h, [18, 19.5, 20.5]);
      const len = b - a;
      return { a, b, hw: 1.2, tip: b + 2, rows: [0], coils: { xs: [0.18, 0.45, 0.72].map((k) => a + len * k), w: 1.8, h: 3.6 } };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      const k = p.k;
      for (const y of [-1.5, 1.5]) {
        rr(g.a - 3 - k, y - 0.8 * p.w, b - g.a + 3, 1.6 * p.w, 0.4);
        fs("#3a4038", OL, 0.3);
      }
      strip(g.a - k, -0.3, b - g.a, 0.6, p.time);
      // наконечник-дефлектор
      pg([b - k, -2.6, b + 2 - k, -1.2, b + 2 - k, 1.2, b - k, 2.6]);
      fs("#262b21", OL, 0.35);
      for (const cx of g.coils!.xs) {
        rr(cx - 0.9 - k, -3.6, 1.8, 7.2, 0.4);
        fs("#20262a", OL, 0.3);
        strip(cx - 0.3 - k, -3, 0.6, 6, p.time);
      }
      const W = pick(h, [8.4, 9.2, 9.8]);
      hull3(-12, 11, W, p.body);
      // энергоядро
      const pulse = 0.7 + 0.3 * Math.sin(p.time * 5);
      glow(-5, 0, 4.2, "rgba(127,224,255,A)", 0.55 * pulse);
      ci(-5, 0, 2.6);
      fs("#1a2a30", OL, 0.4);
      ci(-5, 0, 1.4);
      fs(GLOW);
      // вентиляция
      for (const s of [-1, 1]) grille(-1, s > 0 ? W - 3 : -W + 1, 6, 2, 5);
      rbox(9, -3, g.a - 9, 6, 0.6, PANEL);
      if (h >= 1) sensor(3, 0, 1.5);
      if (h === 2) {
        armorModule(-10, -W - 2.6, 8, 2.6);
        armorModule(-10, W, 8, 2.6);
        rbox(g.a - k, -3.2, 3, 6.4, 0.5, PANEL);
      }
    },
  },

  // огнемёт: шаровой баллон под давлением на корме, три сопла под тепловым щитом
  flame: {
    geo(h) {
      const a = 10.5;
      const b = a + pick(h, [6.5, 7, 7.5]);
      return { a, b, hw: pick(h, [1.6, 1.8, 2]), tip: b + 2.2, rows: [0] };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      const hw = g.hw * p.w;
      tube(g.a - 3 - p.k, b - g.a + 3, hw * 1.6, PANEL);
      // тепловой щит
      pg([g.a - p.k, -hw * 1.6 - 1, b - 1 - p.k, -hw * 1.6 - 0.4, b - 1 - p.k, hw * 1.6 + 0.4, g.a - p.k, hw * 1.6 + 1]);
      fs(sh(p.body, -0.1), OL, 0.35);
      // три сопла
      const f = 0.7 + 0.3 * Math.sin(p.time * 13);
      for (const y of [-hw * 0.95, 0, hw * 0.95]) {
        pg([b - 1 - p.k, y - 0.5, b + 2.2 - p.k, y - 0.8, b + 2.2 - p.k, y + 0.8, b - 1 - p.k, y + 0.5]);
        fs("#262b21", OL, 0.25);
        glow(b + 2.2 - p.k, y, 1.1, "rgba(120,170,255,A)", 0.6 * f);
      }
      const W = pick(h, [8.6, 9.4, 10]);
      // шаровой баллон
      const q = pick(h, [4.2, 5, 5.6]);
      ci(-11, 0, q);
      fs("#7a2e14", "#3a1608", 0.5);
      ci(-11 - q * 0.3, -q * 0.3, q * 0.35);
      fs("rgba(255,255,255,.22)");
      X.strokeStyle = "#3a1608";
      X.lineWidth = 0.4;
      X.beginPath();
      X.ellipse(-11, 0, q * 0.35, q, 0, 0, TAU);
      X.stroke();
      hull3(-9, 10.5, W, p.body);
      strip(-4, -W + 1.8, 8, 0.5, p.time, "#ff9a4a");
      strip(-4, W - 2.3, 8, 0.5, p.time, "#ff9a4a");
      sensor(-2, -4, 1.6);
      if (h >= 1) hatch(-2, 4, 1.6, p.body);
      if (h === 2) {
        armorModule(-15, -q - 2.4, 8, 2.2);
        armorModule(-15, q + 0.2, 8, 2.2);
        aps(4, -W + 1.6);
        aps(4, W - 1.6);
      }
    },
  },

  // лазер: обтекаемый корпус излучателя со светящейся линией, кристалл на конце, веер теплоотводов
  laser: {
    geo(h) {
      const a = 10.5;
      const b = a + pick(h, [10, 11, 11.5]);
      return { a, b, hw: pick(h, [2, 2.3, 2.6]), tip: b + 1.6, rows: [0] };
    },
    draw(h, g, p) {
      const b = g.b + p.len;
      const hw = g.hw * p.w;
      // обтекаемый корпус излучателя
      pg([g.a - 3 - p.k, -hw * 1.2, b - 2 - p.k, -hw, b - p.k, -hw * 0.6, b - p.k, hw * 0.6, b - 2 - p.k, hw, g.a - 3 - p.k, hw * 1.2]);
      fs(PANEL, OL, 0.45);
      strip(g.a - 2 - p.k, -0.25, b - g.a, 0.5, p.time, "#ff6a7a");
      // кристалл
      const pulse = 0.75 + 0.25 * Math.sin(p.time * 4);
      glow(b + 0.8 - p.k, 0, hw * 1.9, "rgba(255,80,110,A)", 0.5 * pulse);
      pg([b - p.k, -hw * 0.6, b + 1.6 - p.k, 0, b - p.k, hw * 0.6]);
      fs("#ff6a8a", "#5a0a14", 0.3);
      const W = pick(h, [8.4, 9.2, 9.8]);
      // веер теплоотводов на корме
      for (let i = -3; i <= 3; i++) {
        X.save();
        X.translate(-9, 0);
        X.rotate(Math.PI + i * 0.2);
        rr(4, -0.35, pick(h, [3.4, 4.2, 4.8]), 0.7, 0.3);
        fs("#3a4440", OL, 0.2);
        X.restore();
      }
      hull3(-11, 10.5, W, p.body);
      sensor(-4, -3.6, 1.8);
      strip(-2, W - 2.3, 7, 0.5, p.time, "#ff6a7a");
      strip(-2, -W + 1.8, 7, 0.5, p.time, "#ff6a7a");
      if (h >= 1) hatch(-4, 4, 1.6, p.body);
      if (h === 2) {
        armorModule(0, -W - 2.6, 8, 2.6);
        armorModule(0, W, 8, 2.6);
        rbox(g.a - p.k, -hw * 1.3, (b - g.a) * 0.3, hw * 2.6, 0.5, "#3a4232");
      }
    },
  },
};

const DESIGNS: Partial<Record<Gen, Partial<Record<AmmoKind, Design>>>> = { 1: MK1, 2: MK2, 3: MK3 };
const HULL_IDX: Record<HullKind, number> = { light: 0, medium: 1, heavy: 2 };

export function hasTurret(weapon: AmmoKind, gen: Gen): boolean {
  return !!DESIGNS[gen]?.[weapon];
}

// геометрия в пикселях башни с полушириной T
export function turretGeo(weapon: AmmoKind, gen: Gen, look: HullKind, T: number): Geo | null {
  const d = DESIGNS[gen]?.[weapon];
  if (!d) return null;
  const g = d.geo(HULL_IDX[look]);
  const s = T / 10;
  return {
    a: g.a * s,
    b: g.b * s,
    hw: g.hw * s,
    tip: g.tip * s,
    rows: g.rows.map((y) => y * s),
    coils: g.coils && { xs: g.coils.xs.map((x) => x * s), w: g.coils.w * s, h: g.coils.h * s },
  };
}

// башня с орудием целиком; ctx уже повёрнут по башне, rot — её мировой угол (для света).
// rec — откат в пикселях эталонной башни, shape — синергия (удлинение в T1 и множитель толщины)
export function drawTurret(
  ctx: CanvasRenderingContext2D,
  weapon: AmmoKind,
  gen: Gen,
  look: HullKind,
  T: number,
  rec: number,
  shape: { len: number; w: number },
  colors: { turret: string; outline: string },
  rot: number,
  time: number,
): BarrelGeom | null {
  const d = DESIGNS[gen]?.[weapon];
  if (!d) return null;
  const h = HULL_IDX[look];
  const g = d.geo(h);
  const s = T / 10;
  X = ctx;
  ROT = rot;
  OL = colors.outline;
  const k = (rec * 10) / T1;
  ctx.save();
  ctx.scale(s, s);
  d.draw(h, g, { body: colors.turret, ol: colors.outline, gun: sh(colors.turret, -0.28), time, k, len: (shape.len * 10) / T1, w: shape.w });
  ctx.restore();
  const len = (shape.len * 10) / T1;
  return { a: (g.a - k) * s, b: (g.b + len - k) * s, hw: g.hw * shape.w * s, tip: (g.tip + len - k) * s };
}
