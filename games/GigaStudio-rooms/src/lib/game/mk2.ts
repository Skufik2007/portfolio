// Двухбашенные корпуса Mk.II: «Скат» (лёгкий), «Тандем» (средний), «Линкор» (тяжёлый).
// Геометрия в единицах базового радиуса (22 / 25 / 29), масштабируется под фактический радиус.
// Свет падает сверху слева в мировых координатах: грани корпуса и башен шейдятся по углу поворота.
import type { HullKind } from "./types";

const TAU = Math.PI * 2;
const C = { b: "#5f7d3f", t: "#546f39", o: "#28371b", tr: "#181b14" };
const LX = -0.55;
const LY = -0.83;
const BASE: Record<HullKind, number> = { light: 22, medium: 25, heavy: 29 };

// модель Mk.II рисуется крупнее хитбокса
export const MK2_VIS = 1.3;

// где стоят башни: доля радиуса вдоль корпуса (главная сзади и выше, вторая спереди)
export const MK2_TURRETS: Record<HullKind, { main: number; second: number }> = {
  light: { main: -3 / 22, second: 10.6 / 22 },
  medium: { main: -5.75 / 25, second: 10.9 / 25 },
  heavy: { main: -8.3 / 29, second: 14 / 29 },
};

let X: CanvasRenderingContext2D;
let ROT = 0;
let hw = 25;
let hh = 18;
const SC: Record<string, string> = {};

function sh(c: string, k: number): string {
  k = Math.round(k * 20) / 20;
  const key = c + k;
  const hit = SC[key];
  if (hit) return hit;
  const n = parseInt(c.slice(1), 16);
  const v = [n >> 16, (n >> 8) & 255, n & 255].map((x) => Math.round(k > 0 ? x + (255 - x) * k : x * (1 + k)));
  return (SC[key] = `rgb(${v.join(",")})`);
}
function rr(x: number, y: number, w: number, h: number, q: number) {
  q = Math.min(q, w / 2, h / 2);
  X.beginPath();
  X.moveTo(x + q, y);
  X.arcTo(x + w, y, x + w, y + h, q);
  X.arcTo(x + w, y + h, x, y + h, q);
  X.arcTo(x, y + h, x, y, q);
  X.arcTo(x, y, x + w, y, q);
  X.closePath();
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
// внешняя нормаль ребра k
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
// многоугольник, сдвинутый внутрь на d (наружу при d < 0)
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
function lit(x: number, y: number): number {
  const c = Math.cos(ROT);
  const s = Math.sin(ROT);
  return (x * c - y * s) * LX + (x * s + y * c) * LY;
}
// бронелист со скосами: каждая грань светлее или темнее по направлению к свету
function box(o: number[], d: number, c: string, lw = 0.8): number[] {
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
  fs(c, "rgba(0,0,0,.28)", 0.3);
  pg(o);
  fs(0, C.o, lw);
  return i;
}
function rbox(x: number, y: number, w: number, h: number, d: number, c: string) {
  return box([x, y, x + w, y, x + w, y + h, x, y + h], d, c, 0.5);
}
function dome(x: number, y: number, q: number, c: string) {
  ci(x, y, q);
  fs(sh(c, -0.22), C.o, 0.7);
  const a = Math.cos(-ROT);
  const b = Math.sin(-ROT);
  const lx = LX * a - LY * b;
  const ly = LX * b + LY * a;
  ci(x + lx * q * 0.14, y + ly * q * 0.14, q * 0.8);
  fs(c);
  ci(x + lx * q * 0.42, y + ly * q * 0.42, q * 0.22);
  fs(sh(c, 0.2));
}
function bolt(x: number, y: number) {
  ci(x, y, 0.42);
  fs("#2a3420");
  ci(x - 0.12, y - 0.12, 0.17);
  fs("rgba(255,255,255,.35)");
}
function seam(x0: number, y0: number, x1: number, y1: number) {
  X.lineWidth = 0.3;
  X.strokeStyle = "rgba(0,0,0,.35)";
  X.beginPath();
  X.moveTo(x0, y0);
  X.lineTo(x1, y1);
  X.stroke();
  X.strokeStyle = "rgba(255,255,255,.12)";
  X.beginPath();
  X.moveTo(x0 + 0.35, y0 + 0.35);
  X.lineTo(x1 + 0.35, y1 + 0.35);
  X.stroke();
}
function grill(x: number, y: number, w: number, h: number, n: number) {
  rr(x, y, w, h, 0.5);
  fs("#1c2117", C.o, 0.4);
  X.strokeStyle = "#4c5a3a";
  X.lineWidth = 0.35;
  X.beginPath();
  for (let i = 1; i < n; i++) {
    if (w >= h) {
      const v = x + (w * i) / n;
      X.moveTo(v, y + 0.4);
      X.lineTo(v, y + h - 0.4);
    } else {
      const v = y + (h * i) / n;
      X.moveTo(x + 0.4, v);
      X.lineTo(x + w - 0.4, v);
    }
  }
  X.stroke();
}
function hatch(x: number, y: number, q: number, c: string) {
  ci(x, y, q);
  fs(sh(c, 0.06), C.o, 0.5);
  ci(x, y, q * 0.7);
  fs(0, "rgba(0,0,0,.3)", 0.3);
  rr(x - q - 0.5, y - 0.7, 1.2, 1.4, 0.3);
  fs("#3a4530");
  X.strokeStyle = "#2a3420";
  X.lineWidth = 0.45;
  X.beginPath();
  X.moveTo(x + q * 0.25, y - q * 0.35);
  X.lineTo(x + q * 0.25, y + q * 0.35);
  X.stroke();
}
function cup(x: number, y: number, q: number, c: string) {
  ci(x, y, q);
  fs(sh(c, -0.15), C.o, 0.5);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU;
    X.save();
    X.translate(x + Math.cos(a) * q * 0.8, y + Math.sin(a) * q * 0.8);
    X.rotate(a);
    X.fillStyle = "#1b2a30";
    X.fillRect(-0.35, -0.6, 0.7, 1.2);
    X.fillStyle = "rgba(150,210,230,.7)";
    X.fillRect(0.05, -0.45, 0.25, 0.9);
    X.restore();
  }
  dome(x, y, q * 0.6, c);
}
function gun(x: number, y: number, L: number, w: number, k: number, fl: number, br: boolean) {
  X.save();
  X.translate(x - k, y);
  const bc = "#3b4a2c";
  rr(0, -w * 0.8, L * 0.16, w * 1.6, w * 0.3);
  fs(sh(bc, -0.1), C.o, 0.4);
  rr(0, -w / 2, L, w, w * 0.2);
  fs(bc, C.o, 0.4);
  const q = lit(0, -1) > 0 ? -1 : 1;
  X.strokeStyle = "rgba(255,255,255,.2)";
  X.lineWidth = w * 0.18;
  X.beginPath();
  X.moveTo(L * 0.17, q * w * 0.22);
  X.lineTo(L * 0.95, q * w * 0.22);
  X.stroke();
  rr(L * 0.5, -w * 0.68, L * 0.13, w * 1.36, w * 0.3);
  fs(sh(bc, 0.05), C.o, 0.35);
  if (br) {
    rr(L - w * 1.1, -w * 0.85, w * 1.5, w * 1.7, 0.3);
    fs("#262d1f", C.o, 0.35);
    X.fillStyle = "#0d0f0b";
    X.fillRect(L - w * 0.75, -w * 0.85, w * 0.22, w * 1.7);
    X.fillRect(L - w * 0.15, -w * 0.85, w * 0.22, w * 1.7);
  }
  X.restore();
}
function fan(x: number, y: number, q: number, a: number) {
  ci(x, y, q);
  fs("#2b2f27", C.o, 0.6);
  X.strokeStyle = "#c9a227";
  X.lineWidth = q * 0.13;
  for (let i = 0; i < 8; i += 2) {
    X.beginPath();
    X.arc(x, y, q * 0.86, (i / 8) * TAU, ((i + 1) / 8) * TAU);
    X.stroke();
  }
  ci(x, y, q * 0.72);
  fs("#101210");
  X.save();
  X.translate(x, y);
  X.rotate(a);
  X.fillStyle = "rgba(175,185,160,.5)";
  for (let i = 0; i < 6; i++) {
    X.rotate(TAU / 6);
    pg([0, -q * 0.08, q * 0.7, -q * 0.22, q * 0.7, q * 0.06]);
    X.fill();
  }
  X.restore();
  X.strokeStyle = "#4a5040";
  X.lineWidth = 0.35;
  X.beginPath();
  X.moveTo(x - q * 0.72, y);
  X.lineTo(x + q * 0.72, y);
  X.moveTo(x, y - q * 0.72);
  X.lineTo(x, y + q * 0.72);
  X.stroke();
  ci(x, y, q * 0.45);
  fs(0, "#4a5040", 0.3);
  ci(x, y, q * 0.18);
  fs("#6d7464", C.o, 0.3);
  for (let i = 0; i < 4; i++) {
    const b = (i / 4) * TAU + 0.4;
    bolt(x + Math.cos(b) * q * 0.98, y + Math.sin(b) * q * 0.98);
  }
}
// юбка воздушной подушки из сегментов, дышит
function skirt(o: number[], d: number, t: number) {
  const dd = d * (1 + Math.sin(t * 9) * 0.07);
  const s = ins(o, -dd);
  const n = o.length / 2;
  pg(s);
  fs("#23271f", C.o, 0.6);
  X.strokeStyle = "#0e100c";
  X.lineWidth = 0.35;
  X.beginPath();
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n;
    const q = nr(o, k);
    const ex = o[j * 2] - o[k * 2];
    const ey = o[j * 2 + 1] - o[k * 2 + 1];
    const L = Math.hypot(ex, ey);
    for (let u = 1.2; u < L; u += 2.2) {
      const px = o[k * 2] + (ex * u) / L;
      const py = o[k * 2 + 1] + (ey * u) / L;
      X.moveTo(px, py);
      X.lineTo(px + q[0] * dd * 0.95, py + q[1] * dd * 0.95);
    }
  }
  X.stroke();
}
function trk(x0: number, x1: number, y: number, w: number, ph: number) {
  rr(x0, y - w / 2, x1 - x0, w, w * 0.35);
  fs(C.tr, C.o, 0.5);
  X.save();
  X.clip();
  const p = w * 0.36;
  const o = ((ph % p) + p) % p;
  for (let x = x0 - p + o; x < x1; x += p) {
    X.fillStyle = "#2d3127";
    X.fillRect(x, y - w / 2 + 0.35, p * 0.62, w - 0.7);
    X.fillStyle = "#454a3e";
    X.fillRect(x, y - w / 2 + 0.35, p * 0.14, w - 0.7);
    X.fillStyle = "#5b6052";
    X.fillRect(x + p * 0.2, y - 0.45, p * 0.25, 0.9);
  }
  X.restore();
}
function exh(x: number, y: number) {
  rr(x - 2, y - 1.4, 4, 2.8, 0.6);
  fs("#2b2a26", C.o, 0.4);
  ci(x - 0.8, y, 0.8);
  fs("#0b0b0a");
}
function lamp(x: number, y: number) {
  rr(x - 1, y - 1.3, 2, 2.6, 0.5);
  fs("#2b3322", C.o, 0.3);
  ci(x + 0.3, y, 0.8);
  fs("#fff0b8");
}
function ant(x: number, y: number, L: number, t: number) {
  ci(x, y, 0.7);
  fs("#2a2f24", C.o, 0.25);
  const sw = Math.sin(t * 2.3 + x) * 2.2;
  X.strokeStyle = "#15180f";
  X.lineWidth = 0.35;
  X.beginPath();
  X.moveTo(x, y);
  X.quadraticCurveTo(x - L * 0.5, y + sw * 0.3, x - L, y + sw);
  X.stroke();
}
function camo(i: number[]) {
  X.save();
  pg(i);
  X.clip();
  const blobs = [
    [-0.5, -0.4, 0.35, 0.2, 0.4, 0],
    [0.15, 0.35, 0.3, 0.17, -0.3, 0],
    [0.6, -0.5, 0.25, 0.15, 0.6, 1],
    [-0.2, 0.62, 0.3, 0.16, 0.2, 1],
    [-0.78, 0.3, 0.2, 0.25, 0, 0],
    [0.3, -0.1, 0.15, 0.1, 0.9, 1],
  ];
  for (const b of blobs) {
    X.beginPath();
    X.ellipse(b[0] * hw, b[1] * hh, b[2] * hw, b[3] * hh, b[4], 0, TAU);
    X.fillStyle = b[5] ? "rgba(150,140,90,.28)" : "rgba(32,46,20,.4)";
    X.fill();
  }
  X.restore();
}
function cable(x0: number, x1: number, y: number) {
  X.lineCap = "round";
  X.beginPath();
  X.moveTo(x0, y);
  for (let x = x0; x <= x1; x += 1) X.lineTo(x, y + Math.sin(x * 0.6) * 0.35);
  X.strokeStyle = "#2c2820";
  X.lineWidth = 0.9;
  X.stroke();
  X.setLineDash([0.5, 0.5]);
  X.strokeStyle = "#6a5f4c";
  X.lineWidth = 0.3;
  X.stroke();
  X.setLineDash([]);
  X.lineCap = "butt";
}
function tool(x: number, y: number, L: number) {
  rr(x, y - 0.45, L, 0.9, 0.4);
  fs("#7a5a36", C.o, 0.2);
  rr(x + L, y - 1.1, 2.6, 2.2, 0.4);
  fs("#6f746a", C.o, 0.25);
}
function links(x: number, y: number, n: number) {
  for (let k = 0; k < n; k++) {
    rr(x, y + k * 2.9, 2.3, 2.6, 0.4);
    fs("#2d3127", C.o, 0.25);
    X.fillStyle = "#4a4f42";
    X.fillRect(x + 0.3, y + k * 2.9 + 1.1, 1.7, 0.4);
  }
}
function barbette(x: number, q: number, bolts: boolean) {
  ci(x, 0, q);
  fs(sh(C.b, -0.18), C.o, 0.5);
  if (bolts) for (let k = 0; k < 10; k++) bolt(x + Math.cos((k / 10) * TAU) * (q - 0.8), Math.sin((k / 10) * TAU) * (q - 0.8));
}

// «Скат»: плоский корпус, четыре вентилятора на пилонах
function hoverHull(t: number) {
  const o = [-hw, -hh * 0.55, -hw * 0.55, -hh * 0.95, hw * 0.45, -hh * 0.7, hw + 3, -hh * 0.2, hw + 3, hh * 0.2, hw * 0.45, hh * 0.7, -hw * 0.55, hh * 0.95, -hw, hh * 0.55];
  for (const y of [-1, 1])
    for (const px of [hw * 0.5, -hw * 0.6])
      rbox(px - 1.5, Math.min(y * hh * 0.6, y * (hh + 1.5)), 3, hh * 0.4 + 1.5, 0.5, sh(C.b, -0.08));
  skirt(o, 3, t);
  const i = box(o, 2.2, C.b);
  camo(i);
  for (const y of [-1, 1])
    for (const px of [hw * 0.5, -hw * 0.6]) fan(px, y * (hh + 1.5), 5.4, t * 28 * y * (px > 0 ? 1 : -1));
  grill(-hw * 0.82, -4, 4, 8, 6);
  seam(hw * 0.15, -hh * 0.5, hw * 0.15, hh * 0.5);
  lamp(hw + 1.8, -2);
  lamp(hw + 1.8, 2);
  exh(-hw + 0.5, -hh * 0.4);
  exh(-hw + 0.5, hh * 0.4);
  barbette(-3, 9.6, true);
}

const oM = () => [-hw + 1, -hh + 5.6, hw - 6, -hh + 5.6, hw + 1.5, -hh + 10, hw + 1.5, hh - 10, hw - 6, hh - 5.6, -hw + 1, hh - 5.6];
// «Тандем»: классический корпус, экраны, задняя башня выше передней
function vetHull(ph: number, t: number) {
  for (const y of [-1, 1]) trk(-hw - 1, hw + 1, y * (hh - 3.2), 6.6, ph);
  box(oM(), 2.6, C.b);
  seam(hw - 6, -hh + 8, hw - 6, hh - 8);
  const n = 5;
  const sw = (2 * hw - 8) / n;
  for (const y of [-1, 1]) {
    for (let k = 0; k < n; k++) {
      const x0 = -hw + 3 + k * sw;
      rbox(x0, y < 0 ? -hh - 0.3 : hh - 6.1, sw - 0.4, 6.4, 0.7, sh(C.b, -0.03));
      bolt(x0 + 1, y * (hh - 3));
      bolt(x0 + sw - 1.4, y * (hh - 3));
    }
    lamp(hw - 1.2, y * (hh - 8.6));
    exh(-hw + 1.4, y * (hh - 9.6));
  }
  links(hw - 3.4, -5.7, 4);
  grill(-hw + 3.2, -7, 6.5, 14, 7);
  cable(-hw + 12, hw - 12, -hh + 7.4);
  tool(-hw + 12, hh - 7.6, 10);
  ant(-hw + 2.5, -hh + 8, 10, t);
  barbette(-5.75, 10, false);
}

const oH = () => [-hw + 1, -hh + 9.4, hw - 7, -hh + 9.4, hw + 2, -hh + 14, hw + 2, hh - 14, hw - 7, hh - 9.4, -hw + 1, hh - 9.4];
// «Линкор»: четыре гусеничных модуля, радар, две тяжёлые башни в линию
function fortHull(ph: number, t: number) {
  for (const y of [-1, 1])
    for (const d of [hh - 2.8, hh - 8.4]) {
      trk(-hw - 1, -1, y * d, 5.4, ph);
      trk(1, hw + 1, y * d, 5.4, ph);
    }
  box(oH(), 3, C.b, 0.9);
  const n = 6;
  const sw = (2 * hw - 6) / n;
  for (const y of [-1, 1]) {
    for (let k = 0; k < n; k++) {
      const x0 = -hw + 2 + k * sw;
      rbox(x0, y < 0 ? -hh - 0.3 : hh - 5.6, sw - 0.4, 5.9, 0.7, sh(C.b, -0.03));
      bolt(x0 + 1, y * (hh - 2.7));
      bolt(x0 + sw - 1.4, y * (hh - 2.7));
    }
    lamp(hw - 0.5, y * (hh - 11.6));
    exh(-hw + 1.6, y * (hh - 12.4));
  }
  grill(-hw + 3, -6, 6, 12, 7);
  links(hw - 5, -6.2, 5);
  X.save();
  X.translate(-hw + 6, -9);
  X.rotate(t * 2);
  rr(-3, -0.6, 6, 1.2, 0.4);
  fs("#6f746a", C.o, 0.3);
  X.restore();
  ci(-hw + 6, -9, 1);
  fs("#3a3f36", C.o, 0.3);
  barbette(-8.3, 11.4, false);
}

// турели второй башни (локальные оси: ствол по +x)
function tAc(k: number, f: number) {
  gun(4, -1.7, 13, 1.1, k, f, true);
  gun(4, 1.7, 13, 1.1, k * 0.7, f, true);
  box([-6, -4.6, 2, -5.3, 5.6, -3, 5.6, 3, 2, 5.3, -6, 4.6], 1.3, C.t);
  rbox(-4.8, -6.3, 3.6, 1.6, 0.4, "#4a4e3c");
  rbox(0.2, 3.3, 2.4, 1.5, 0.3, "#3a4530");
  X.fillStyle = "rgba(150,210,230,.8)";
  X.fillRect(1.8, 3.6, 0.5, 0.9);
  hatch(-2.6, 0, 1.8, C.t);
}
function tRound(k: number, f: number) {
  X.save();
  X.scale(0.82, 0.82);
  gun(7, 0, 20, 2.1, k, f, false);
  rbox(-10.8, -3.6, 3, 7.2, 0.5, "#6b5a3a");
  X.save();
  X.scale(1.15, 1);
  dome(0, 0, 7.5, C.t);
  X.restore();
  rbox(5.4, -3, 3.6, 6, 0.8, sh(C.t, -0.04));
  for (const y of [-1, 1]) {
    ci(3.5, y * 6.3, 0.55);
    fs("#262d1f", C.o, 0.2);
    ci(2.4, y * 6.8, 0.55);
    fs("#262d1f", C.o, 0.2);
  }
  cup(-2, -3, 2.4, C.t);
  hatch(-2.4, 3.2, 1.9, C.t);
  X.fillStyle = "rgba(235,232,215,.85)";
  X.fillRect(-6.5, -1.2, 1, 2.4);
  X.restore();
}
function tHeavy(k: number, f: number, t: number) {
  X.save();
  X.scale(0.78, 0.78);
  gun(10, 0, 22, 3, k, f, true);
  box([-13, -8, 5, -9.2, 11.5, -5.5, 11.5, 5.5, 5, 9.2, -13, 8, -15, 4, -15, -4], 2.2, C.t, 0.9);
  rbox(9.5, -4.6, 4.2, 9.2, 1, sh(C.t, -0.05));
  rbox(1.5, -10.8, 3.2, 1.8, 0.4, sh(C.t, -0.1));
  rbox(1.5, 9, 3.2, 1.8, 0.4, sh(C.t, -0.1));
  grill(-13.5, -3, 2.6, 6, 4);
  cup(-5, -4.2, 3, C.t);
  hatch(-5, 4.4, 2.2, C.t);
  for (const y of [-1, 1])
    for (let i = 0; i < 4; i++) {
      ci(6 + i * 1.1, y * (7.9 - i * 0.6), 0.55);
      fs("#262d1f", C.o, 0.2);
    }
  X.fillStyle = "rgba(235,232,215,.85)";
  X.fillRect(-9.5, -8.6, 1.3, 1.8);
  X.fillRect(-9.5, 6.8, 1.3, 1.8);
  for (const p of [[2, -6], [2, 6], [-10, -6], [-10, 6], [8, 0]]) bolt(p[0], p[1]);
  ant(-11, -6, 10, t);
  X.restore();
}

// корпус главной башни из превью без ствола: ствол рисует код орудия
function hexBody(t: number, mantlet: boolean) {
  rr(-13, -5, 4.6, 10, 0.8);
  fs("#2a3020", C.o, 0.4);
  X.strokeStyle = "#4b5a38";
  X.lineWidth = 0.3;
  X.beginPath();
  for (let i = 1; i < 4; i++) {
    X.moveTo(-13 + i * 1.15, -4.6);
    X.lineTo(-13 + i * 1.15, 4.6);
  }
  X.moveTo(-13, 0);
  X.lineTo(-8.4, 0);
  X.stroke();
  box([-9, -5.5, -5, -7.5, 3, -7.5, 8.5, -3.5, 8.5, 3.5, 3, 7.5, -5, 7.5, -9, 5.5], 1.7, C.t);
  if (mantlet) rbox(6.4, -3.3, 4, 6.6, 0.9, sh(C.t, -0.05));
  for (const y of [-1, 1])
    for (let i = 0; i < 3; i++) {
      ci(4.4 + i * 1.1, y * (6.4 - i * 0.55), 0.5);
      fs("#262d1f", C.o, 0.2);
    }
  X.fillStyle = "rgba(235,232,215,.85)";
  X.fillRect(-7, -7.1, 1.1, 1.6);
  X.fillRect(-7, 5.5, 1.1, 1.6);
  cup(-3.2, -3.4, 2.7, C.t);
  hatch(-3, 3.5, 2, C.t);
  rbox(1.4, -6.7, 2.6, 1.6, 0.4, "#3a4530");
  X.fillStyle = "rgba(150,210,230,.8)";
  X.fillRect(3.3, -6.5, 0.6, 1.2);
  bolt(5, -1.8);
  bolt(5, 1.8);
  bolt(-7.6, 0);
  ant(-8, 4.6, 9, t);
}
function heavyBody(t: number, mantlet: boolean) {
  box([-13, -8, 5, -9.2, 11.5, -5.5, 11.5, 5.5, 5, 9.2, -13, 8, -15, 4, -15, -4], 2.2, C.t, 0.9);
  if (mantlet) rbox(9.5, -4.6, 4.2, 9.2, 1, sh(C.t, -0.05));
  rbox(1.5, -10.8, 3.2, 1.8, 0.4, sh(C.t, -0.1));
  rbox(1.5, 9, 3.2, 1.8, 0.4, sh(C.t, -0.1));
  grill(-13.5, -3, 2.6, 6, 4);
  cup(-5, -4.2, 3, C.t);
  hatch(-5, 4.4, 2.2, C.t);
  for (const y of [-1, 1])
    for (let i = 0; i < 4; i++) {
      ci(6 + i * 1.1, y * (7.9 - i * 0.6), 0.55);
      fs("#262d1f", C.o, 0.2);
    }
  X.fillStyle = "rgba(235,232,215,.85)";
  X.fillRect(-9.5, -8.6, 1.3, 1.8);
  X.fillRect(-9.5, 6.8, 1.3, 1.8);
  for (const p of [[2, -6], [2, 6], [-10, -6], [-10, 6]]) bolt(p[0], p[1]);
  ant(-11, -6, 10, t);
}

function setup(ctx: CanvasRenderingContext2D, kind: HullKind, r: number, rot: number) {
  X = ctx;
  ROT = rot;
  const b = BASE[kind];
  hw = b * 1.15;
  hh = b * 0.82;
  ctx.scale(r / b, r / b);
}

// корпус Mk.II; ctx уже повёрнут по корпусу (hull — мировой угол корпуса, нужен для света)
export function drawMk2Hull(ctx: CanvasRenderingContext2D, kind: HullKind, r: number, hull: number, treadPhase: number, time: number) {
  ctx.save();
  setup(ctx, kind, r, hull);
  const ph = -treadPhase * (BASE[kind] / r);
  if (kind === "light") hoverHull(time);
  else if (kind === "medium") vetHull(ph, time);
  else fortHull(ph, time);
  ctx.restore();
}

// вторая (автоматическая) башня; ctx повёрнут по корпусу, turret2 — мировой угол башни
export function drawMk2Turret2(
  ctx: CanvasRenderingContext2D,
  kind: HullKind,
  r: number,
  hull: number,
  turret2: number,
  recoil: number,
  flash: number,
  time: number,
) {
  ctx.save();
  setup(ctx, kind, r, hull);
  const b = BASE[kind];
  const x = MK2_TURRETS[kind].second * b;
  const q = kind === "light" ? 5.6 : kind === "medium" ? 7.6 : 10;
  ci(x + 0.6, 0.9, q);
  fs("rgba(0,0,0,.32)");
  ci(x, 0, q * 0.82);
  fs("#1e2419");
  ctx.translate(x, 0);
  ctx.rotate(turret2 - hull);
  ROT = turret2;
  ctx.scale(SECOND_K[kind], SECOND_K[kind]);
  if (kind === "light") tAc(recoil, flash);
  else if (kind === "medium") tRound(recoil, flash);
  else tHeavy(recoil, flash, time);
  ctx.restore();
}

// у моделей из превью главная башня мелкая для корпуса: крупнее в 1.3 раза, у тяжёлого в 1.55 (выбрано по превью)
const TURRET_K: Record<HullKind, number> = { light: 1.3, medium: 1.3, heavy: 1.55 };
export function turretK(kind: HullKind): number {
  return TURRET_K[kind];
}
// малые автоматические башни: подрастают только у тяжёлого
export const SECOND_K: Record<HullKind, number> = { light: 1, medium: 1, heavy: 1.1 };

// главная башня Mk.II: ctx уже повёрнут по башне (turret — мировой угол, для света); k — множитель размера
export function drawMk2MainBody(ctx: CanvasRenderingContext2D, kind: HullKind, r: number, turret: number, time: number, mantlet: boolean, k = 1) {
  ctx.save();
  setup(ctx, kind, r, turret);
  ctx.scale(k, k);
  if (kind === "light") {
    ctx.scale(1.02, 1.02);
    hexBody(time, mantlet);
  } else if (kind === "medium") hexBody(time, mantlet);
  else {
    ctx.scale(0.88, 0.88);
    heavyBody(time, mantlet);
  }
  ctx.restore();
}

// размеры корпуса главной башни в пространстве, где её рисует drawMk2MainBody с радиусом r:
// T — полуширина башни, front — лоб башни, mant — передний край маски ствола
export function mk2MainFrame(kind: HullKind, r: number, k = 1): { T: number; front: number; mant: number } {
  const s = (r / BASE[kind]) * (kind === "light" ? 1.02 : kind === "heavy" ? 0.88 : 1) * k;
  return kind === "heavy" ? { T: 9.2 * s, front: 11.5 * s, mant: 13.7 * s } : { T: 7.5 * s, front: 8.5 * s, mant: 10.4 * s };
}

// ===== Mk.III: корпус длиннее, три башни: главная в центре, передняя автоматическая и кормовая-автомат =====
const BASE3: Record<HullKind, number> = { light: 25, medium: 29, heavy: 33 };

// где стоят башни: доля радиуса вдоль корпуса
export const MK3_TURRETS: Record<HullKind, { main: number; second: number; rear: number }> = {
  light: { main: -2 / 25, second: 16 / 25, rear: -24 / 25 },
  medium: { main: -3 / 29, second: 20 / 29, rear: -27 / 29 },
  heavy: { main: -4 / 33, second: 25 / 33, rear: -32 / 33 },
};
// главная башня Mk.III чуть крупнее, чем у Mk.II (0.86)
export const MK3_MAIN_SCALE = 0.92;
// полуширина корпуса Mk.III в долях радиуса (у Mk.II 1.15)
export const MK3_HW = 1.3;

function setup3(ctx: CanvasRenderingContext2D, kind: HullKind, r: number, rot: number) {
  X = ctx;
  ROT = rot;
  const b = BASE3[kind];
  hw = b * MK3_HW;
  hh = b * 0.82;
  ctx.scale(r / b, r / b);
}

// отметка поколения: жёлтая полоса и три белые черты
function tierMark(x: number) {
  X.fillStyle = "rgba(201,162,39,.85)";
  X.fillRect(x - 1.2, -hh * 0.5, 2.4, hh);
  X.fillStyle = "rgba(235,232,215,.9)";
  for (let i = 0; i < 3; i++) X.fillRect(x + 2.4 + i * 1.5, -2.2, 0.8, 4.4);
}

function at3(kind: HullKind, k: "main" | "second" | "rear") {
  return MK3_TURRETS[kind][k] * BASE3[kind];
}

// «Скат-III»: ховер, шесть вентиляторов
function hoverHull3(t: number) {
  const o = [-hw, -hh * 0.55, -hw * 0.6, -hh * 0.95, hw * 0.45, -hh * 0.75, hw + 3, -hh * 0.22, hw + 3, hh * 0.22, hw * 0.45, hh * 0.75, -hw * 0.6, hh * 0.95, -hw, hh * 0.55];
  const fx = [hw * 0.55, -hw * 0.05, -hw * 0.65];
  for (const y of [-1, 1])
    for (const px of fx) rbox(px - 1.5, Math.min(y * hh * 0.6, y * (hh + 1.5)), 3, hh * 0.4 + 1.5, 0.5, sh(C.b, -0.08));
  skirt(o, 3, t);
  const i = box(o, 2.2, C.b);
  camo(i);
  for (const y of [-1, 1]) fx.forEach((px, k) => fan(px, y * (hh + 1.5), 5.4, t * 28 * y * (k % 2 ? -1 : 1)));
  grill(hw * 0.2, -3.5, 3.5, 7, 5);
  seam(hw * 0.38, -hh * 0.5, hw * 0.38, hh * 0.5);
  seam(-hw * 0.42, -hh * 0.5, -hw * 0.42, hh * 0.5);
  lamp(hw + 1.8, -2);
  lamp(hw + 1.8, 2);
  exh(-hw + 0.5, -hh * 0.4);
  exh(-hw + 0.5, hh * 0.4);
  tierMark(-hw * 0.5 + 2);
  barbette(at3("light", "main"), 9.6, true);
  barbette(at3("light", "second"), 6.2, false);
  barbette(at3("light", "rear"), 6.2, false);
}

// «Триада»: классический корпус, семь экранов на борт
function vetHull3(ph: number, t: number) {
  for (const y of [-1, 1]) trk(-hw - 1, hw + 1, y * (hh - 3.2), 6.6, ph);
  const i = box(oM(), 2.6, C.b);
  camo(i);
  seam(hw - 6, -hh + 8, hw - 6, hh - 8);
  seam(-hw * 0.45, -hh + 8, -hw * 0.45, hh - 8);
  const n = 7;
  const sw = (2 * hw - 8) / n;
  for (const y of [-1, 1]) {
    for (let k = 0; k < n; k++) {
      const x0 = -hw + 3 + k * sw;
      rbox(x0, y < 0 ? -hh - 0.3 : hh - 6.1, sw - 0.4, 6.4, 0.7, sh(C.b, -0.03));
      bolt(x0 + 1, y * (hh - 3));
      bolt(x0 + sw - 1.4, y * (hh - 3));
    }
    lamp(hw - 1.2, y * (hh - 8.6));
    exh(-hw + 1.4, y * (hh - 9.6));
  }
  links(hw - 3.4, -5.7, 4);
  cable(-hw + 14, hw - 14, -hh + 7.4);
  tool(-hw + 14, hh - 7.6, 12);
  ant(-hw * 0.45 + 3, hh - 8.5, 10, t);
  tierMark(-hw * 0.45 - 4);
  barbette(at3("medium", "main"), 10.4, false);
  barbette(at3("medium", "second"), 7.8, false);
  barbette(at3("medium", "rear"), 7.2, true);
}

// «Линкор-III»: три пары гусеничных модулей под цельным бронебортом, радар, лебёдка-якорь
function fortHull3(ph: number, t: number) {
  const seg = [[-hw - 1, -hw / 3 - 1], [-hw / 3 + 1, hw / 3 - 1], [hw / 3 + 1, hw + 1]];
  for (const y of [-1, 1]) for (const d of [hh - 2.8, hh - 8.4]) for (const [a, b] of seg) trk(a, b, y * d, 5.4, ph);
  const i = box(oH(), 3, C.b, 0.9);
  camo(i);
  const fx0 = -hw + 3;
  const fx1 = hw - 4;
  const fw = 10;
  const n = 6;
  const sw = (fx1 - fx0) / n;
  for (const y of [-1, 1]) {
    const y0 = y < 0 ? -hh - 0.3 : hh - fw + 0.3;
    box([fx0 + 2, y0, fx1 - 2, y0, fx1, y0 + 2, fx1, y0 + fw - 2, fx1 - 2, y0 + fw, fx0 + 2, y0 + fw, fx0, y0 + fw - 2, fx0, y0 + 2], 1.4, sh(C.b, -0.04), 0.6);
    for (let k = 1; k < n; k++) seam(fx0 + k * sw, y0 + 1.2, fx0 + k * sw, y0 + fw - 1.2);
    for (let k = 0; k < n; k++) {
      bolt(fx0 + k * sw + 1.6, y * (hh - 1.6));
      bolt(fx0 + (k + 1) * sw - 1.6, y * (hh - 1.6));
    }
    lamp(hw - 0.5, y * (hh - 11.6));
    exh(-hw + 1.6, y * (hh - 12.4));
  }
  links(hw - 5, -6.2, 5);
  grill(hw * 0.27, -5, 5, 10, 6);
  X.save();
  X.translate(-hw * 0.47, -hh + 12);
  X.rotate(t * 2);
  rr(-3.4, -0.6, 6.8, 1.2, 0.4);
  fs("#6f746a", C.o, 0.3);
  X.restore();
  ci(-hw * 0.47, -hh + 12, 1);
  fs("#3a3f36", C.o, 0.3);
  rbox(-hw + 3, -3.2, 4.5, 6.4, 0.6, "#3a3f36");
  X.strokeStyle = "#8a8f84";
  X.lineWidth = 0.5;
  for (let k = -2.6; k < 3; k += 1) {
    X.beginPath();
    X.moveTo(-hw + 3.4, k);
    X.lineTo(-hw + 7.1, k + 0.5);
    X.stroke();
  }
  tierMark(-hw * 0.47 + 6);
  barbette(at3("heavy", "main"), 12, true);
  barbette(at3("heavy", "second"), 10, false);
  barbette(at3("heavy", "rear"), 8.2, false);
}

// корпус Mk.III; ctx уже повёрнут по корпусу (hull — мировой угол корпуса, нужен для света)
export function drawMk3Hull(ctx: CanvasRenderingContext2D, kind: HullKind, r: number, hull: number, treadPhase: number, time: number) {
  ctx.save();
  setup3(ctx, kind, r, hull);
  const ph = -treadPhase * (BASE3[kind] / r);
  if (kind === "light") hoverHull3(time);
  else if (kind === "medium") vetHull3(ph, time);
  else fortHull3(ph, time);
  ctx.restore();
}

// малые башни Mk.III: передняя (как вторая у Mk.II) и кормовая; ctx повёрнут по корпусу, angle — мировой угол башни
export function drawMk3Turret(
  ctx: CanvasRenderingContext2D,
  kind: HullKind,
  r: number,
  hull: number,
  which: "second" | "rear",
  angle: number,
  recoil: number,
  flash: number,
  time: number,
) {
  ctx.save();
  setup3(ctx, kind, r, hull);
  const x = at3(kind, which);
  const type = which === "second" ? (kind === "light" ? "ac" : kind === "medium" ? "round" : "heavy") : kind === "heavy" ? "round" : "ac";
  const sc = which === "rear" ? (kind === "light" ? 0.85 : kind === "heavy" ? 0.9 : 1) : 1;
  ci(x + 0.6, 0.9, 7 * sc);
  fs("rgba(0,0,0,.32)");
  ctx.translate(x, 0);
  ctx.rotate(angle - hull);
  ROT = angle;
  ctx.scale(sc * SECOND_K[kind], sc * SECOND_K[kind]);
  if (type === "ac") tAc(recoil, flash);
  else if (type === "round") tRound(recoil, flash);
  else tHeavy(recoil, flash, time);
  ctx.restore();
}

// главная башня Mk.III — та же модель, что у Mk.II, в масштабе нового корпуса: радиус для drawMk2MainBody
export function mk3BodyR(kind: HullKind, r: number): number {
  return (r * BASE[kind]) / BASE3[kind];
}
