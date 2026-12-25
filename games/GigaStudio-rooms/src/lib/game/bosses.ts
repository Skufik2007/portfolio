// Модели мини-боссов Промзоны в стиле Mk.II: бронепоезд «Гром» (вариант A, клёпаный с паровозом)
// и буровой танк «Крот» (вариант A, конический бур), финальный босс «Молох» (вариант A, стена-дробилка). Свет сверху слева, грани шейдятся по углу поворота.
import type { MolohFight, MolohWeak, Tank } from "./types";

const TAU = Math.PI * 2;
const LX = -0.55;
const LY = -0.83;
const OL = "#14160f";
const SC: Record<string, string> = {};

let X: CanvasRenderingContext2D;
let ROT = 0;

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
    X.lineWidth = w || 1;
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
function lit(x: number, y: number): number {
  const c = Math.cos(ROT);
  const s = Math.sin(ROT);
  return (x * c - y * s) * LX + (x * s + y * c) * LY;
}
// бронелист со скосами
function box(o: number[], d: number, c: string, lw = 1.3): number[] {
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
  fs(c, "rgba(0,0,0,.28)", 0.5);
  pg(o);
  fs(0, OL, lw);
  return i;
}
function rbox(x: number, y: number, w: number, h: number, d: number, c: string) {
  return box([x, y, x + w, y, x + w, y + h, x, y + h], d, c, 1);
}
function oct(q: number, k: number): number[] {
  const a = q * k;
  return [-q, -a, -a, -q, a, -q, q, -a, q, a, a, q, -a, q, -q, a];
}
function dome(x: number, y: number, q: number, c: string) {
  ci(x, y, q);
  fs(sh(c, -0.25), OL, 1);
  const a = Math.cos(-ROT);
  const b = Math.sin(-ROT);
  const lx = LX * a - LY * b;
  const ly = LX * b + LY * a;
  ci(x + lx * q * 0.14, y + ly * q * 0.14, q * 0.8);
  fs(c);
  ci(x + lx * q * 0.42, y + ly * q * 0.42, q * 0.24);
  fs(sh(c, 0.22));
}
function bolt(x: number, y: number) {
  ci(x, y, 1.05);
  fs("#1d2118");
  ci(x - 0.3, y - 0.3, 0.45);
  fs("rgba(255,255,255,.38)");
}
function seam(x0: number, y0: number, x1: number, y1: number) {
  X.lineWidth = 0.8;
  X.strokeStyle = "rgba(0,0,0,.38)";
  X.beginPath();
  X.moveTo(x0, y0);
  X.lineTo(x1, y1);
  X.stroke();
  X.strokeStyle = "rgba(255,255,255,.13)";
  X.beginPath();
  X.moveTo(x0 + 0.8, y0 + 0.8);
  X.lineTo(x1 + 0.8, y1 + 0.8);
  X.stroke();
}
function grill(x: number, y: number, w: number, h: number, n: number) {
  rr(x, y, w, h, 1);
  fs("#1a1d15", OL, 0.8);
  X.strokeStyle = "#4a5338";
  X.lineWidth = 0.9;
  X.beginPath();
  for (let i = 1; i < n; i++) {
    if (w >= h) {
      const v = x + (w * i) / n;
      X.moveTo(v, y + 1);
      X.lineTo(v, y + h - 1);
    } else {
      const v = y + (h * i) / n;
      X.moveTo(x + 1, v);
      X.lineTo(x + w - 1, v);
    }
  }
  X.stroke();
}
function hatch(x: number, y: number, q: number, c: string) {
  ci(x, y, q);
  fs(sh(c, 0.06), OL, 1);
  ci(x, y, q * 0.7);
  fs(0, "rgba(0,0,0,.3)", 0.7);
  rr(x - q - 1.2, y - 1.6, 2.6, 3.2, 0.6);
  fs("#33392a");
  X.strokeStyle = "#22281b";
  X.lineWidth = 1;
  X.beginPath();
  X.moveTo(x + q * 0.25, y - q * 0.35);
  X.lineTo(x + q * 0.25, y + q * 0.35);
  X.stroke();
}
function trk(x0: number, x1: number, y: number, w: number, ph: number) {
  rr(x0, y - w / 2, x1 - x0, w, w * 0.3);
  fs("#16180f", OL, 1);
  X.save();
  X.clip();
  const p = w * 0.3;
  const o = ((ph % p) + p) % p;
  for (let x = x0 - p + o; x < x1; x += p) {
    X.fillStyle = "#2b2e25";
    X.fillRect(x, y - w / 2 + 0.8, p * 0.64, w - 1.6);
    X.fillStyle = "#4a4e42";
    X.fillRect(x, y - w / 2 + 0.8, p * 0.14, w - 1.6);
    X.fillStyle = "#62675a";
    X.fillRect(x + p * 0.22, y - 1, p * 0.24, 2);
  }
  X.restore();
}
function brl(x: number, y: number, L: number, w: number, c: string) {
  rr(x, y - w * 0.75, L * 0.18, w * 1.5, w * 0.3);
  fs(sh(c, -0.12), OL, 0.8);
  rr(x, y - w / 2, L, w, w * 0.25);
  fs(c, OL, 0.8);
  X.strokeStyle = "rgba(255,255,255,.2)";
  X.lineWidth = w * 0.2;
  X.beginPath();
  X.moveTo(x + L * 0.2, y - w * 0.2);
  X.lineTo(x + L * 0.94, y - w * 0.2);
  X.stroke();
  rr(x + L * 0.55, y - w * 0.66, L * 0.1, w * 1.32, w * 0.3);
  fs(sh(c, 0.05), OL, 0.6);
  ci(x + L, y, w * 0.28);
  fs("#070806");
}
function lamp(x: number, y: number) {
  rr(x - 2, y - 2.6, 4, 5.2, 1);
  fs("#262b1e", OL, 0.6);
  ci(x + 0.6, y, 1.6);
  fs("#fff0b8");
}
function hazard(x: number, y: number, w: number, h: number) {
  X.save();
  rr(x, y, w, h, 0.8);
  X.clip();
  X.fillStyle = "#d9a521";
  X.fillRect(x, y, w, h);
  X.fillStyle = "#1a1a14";
  for (let k = -h; k < w + h; k += 7) {
    X.beginPath();
    X.moveTo(x + k, y + h);
    X.lineTo(x + k + 3.5, y + h);
    X.lineTo(x + k + 3.5 + h, y);
    X.lineTo(x + k + h, y);
    X.fill();
  }
  X.restore();
  rr(x, y, w, h, 0.8);
  fs(0, OL, 0.7);
}
// клубы дыма уходят по dx (назад по ходу)
function smoke(x: number, y: number, t: number, n: number, dx: number, col: string) {
  for (let i = 0; i < n; i++) {
    const k = (((t * 0.9 + i / n) % 1) + 1) % 1;
    ci(x + dx * k * 60 + Math.sin(t * 3 + i) * 2, y - k * 8, 4 + k * 11);
    X.fillStyle = `rgba(${col},${0.5 * (1 - k)})`;
    X.fill();
  }
}

// ===== бронепоезд «Гром» =====
const BODY = "#5c6244";
const RUST = "#7b4b2b";
const BURNT = "#2a2a25";
const OA = [-72, -19, -66, -25, 66, -25, 72, -19, 72, 19, 66, 25, -66, 25, -72, 19];

function under() {
  for (const x of [-50, 50])
    for (const y of [-1, 1]) {
      rr(x - 17, y * 27 - 4, 34, 8, 2);
      fs("#1b1c18", OL, 0.8);
      for (const w of [-9, 9]) {
        ci(x + w, y * 29, 3.2);
        fs("#3a3c36", OL, 0.6);
      }
    }
  rr(-80, -4, 10, 8, 2);
  fs("#26281f", OL, 0.8);
  rr(70, -4, 10, 8, 2);
  fs("#26281f", OL, 0.8);
}
function shadow(o: number[]) {
  X.save();
  X.translate(5, 7);
  pg(o);
  X.fillStyle = "rgba(0,0,0,.38)";
  X.fill();
  X.restore();
}
function deck(b: string, a: string) {
  shadow(OA);
  under();
  box(OA, 4, b);
  for (const x of [-36, 0, 36]) seam(x, -20, x, 20);
  for (const y of [-1, 1]) {
    rbox(-68, y > 0 ? 18 : -25, 136, 7, 1.6, sh(b, -0.12));
    for (let x = -62; x <= 62; x += 11) bolt(x, y * 21.5);
  }
  rbox(-64, -12, 12, 10, 1.5, a);
  rbox(-64, 2, 12, 10, 1.5, a);
  rbox(52, -6, 12, 12, 1.5, sh(b, 0.05));
}
function tbody(b: string, q: number) {
  box(oct(q, 0.45), 3.5, sh(b, 0.04));
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU + 0.39;
    bolt(Math.cos(a) * (q - 2.2), Math.sin(a) * (q - 2.2));
  }
}
function weapon(role: string, tur: number, b: string, loaded: boolean) {
  X.save();
  X.rotate(tur);
  const r0 = ROT;
  ROT += tur;
  const gc = "#33382a";
  if (role === "mortar") {
    for (const y of [-7, 7]) brl(4, y, 24, 9, gc);
    tbody(b, 16);
    hatch(-5, 0, 4.5, b);
  } else if (role === "mg") {
    for (const y of [-4, 4]) {
      brl(6, y, 34, 3.6, gc);
      X.fillStyle = "rgba(0,0,0,.55)";
      for (let x = 12; x < 30; x += 3.5) X.fillRect(x, y - 1, 1.6, 2);
    }
    tbody(b, 12.5);
    rr(-11, -15, 9, 6, 1);
    fs("#4c4a2c", OL, 0.6);
    ci(-2, 0, 3);
    fs("#1e2a2e", OL, 0.6);
  } else {
    tbody(b, 13);
    rbox(-6, -14, 30, 28, 3, sh(b, -0.05));
    for (const y of [-9.5, -3.5, 3.5, 9.5]) {
      ci(24, y, 3.6);
      fs("#0b0c09", OL, 0.6);
      if (loaded) {
        ci(24.6, y, 2);
        fs("#c23a26");
      }
    }
    seam(9, -12, 9, 12);
    X.fillStyle = "#d9a521";
    X.fillRect(-4, -12, 3, 24);
  }
  ROT = r0;
  X.restore();
}
function loco(t: number, dead: boolean) {
  const b = dead ? BURNT : BODY;
  shadow(OA);
  under();
  box(OA, 4, b);
  // путеочиститель
  pg([72, -24, 88, 0, 72, 24]);
  fs("#2a2c26", OL, 1.2);
  X.strokeStyle = "#4e5244";
  X.lineWidth = 1.6;
  X.beginPath();
  for (const y of [-14, -5, 5, 14]) {
    X.moveTo(73, y);
    X.lineTo(85 - Math.abs(y) * 0.6, y * 0.35);
  }
  X.stroke();
  // котёл: цилиндр с бандажами
  const g = X.createLinearGradient(0, -15, 0, 15);
  g.addColorStop(0, sh(b, -0.35));
  g.addColorStop(0.28, sh(b, 0.22));
  g.addColorStop(0.6, b);
  g.addColorStop(1, sh(b, -0.45));
  rr(-24, -15, 92, 30, 12);
  X.fillStyle = g;
  X.fill();
  fs(0, OL, 1.2);
  for (const x of [-8, 12, 32, 52]) {
    X.fillStyle = "rgba(0,0,0,.35)";
    X.fillRect(x, -15, 2.2, 30);
    X.fillStyle = "rgba(255,255,255,.12)";
    X.fillRect(x + 2.2, -15, 1, 30);
  }
  dome(20, 0, 7.5, sh(dead ? BURNT : RUST, 0.05));
  dome(0, 0, 6, b);
  ci(52, 0, 8.5);
  fs("#262620", OL, 1.2);
  ci(52, 0, 5.6);
  fs("#060605");
  // будка машиниста
  rbox(-68, -24, 44, 48, 5, sh(b, -0.05));
  hatch(-52, -8, 5, b);
  for (const y of [-1, 1]) {
    X.fillStyle = "#10130e";
    X.fillRect(-27, y * 15 - 1.5, 3, 3);
    X.fillRect(-27, y * 6 - 1.5, 3, 3);
  }
  rbox(-66, 10, 14, 9, 1.4, dead ? BURNT : RUST);
  if (!dead) {
    lamp(74, -17);
    lamp(74, 17);
    smoke(52, 0, t, 4, -1, "110,110,105");
  }
}

// одна часть состава в своих координатах (центр вагона, нос к +x)
export function drawGromCar(
  ctx: CanvasRenderingContext2D,
  role: string,
  turret: number,
  time: number,
  dead: boolean,
  loaded: boolean,
) {
  X = ctx;
  ROT = 0;
  if (role === "loco") {
    loco(time, dead);
    return;
  }
  const b = dead ? BURNT : BODY;
  deck(b, dead ? BURNT : RUST);
  weapon(role, dead ? 0.6 : turret, b, loaded && !dead);
}

// ===== буровой танк «Крот» =====
const MOLE = "#a7842d";

function cone(x0: number, L: number, h: number, t: number, hot: number) {
  pg([x0, -h, x0 + L, 0, x0, h]);
  const g = X.createLinearGradient(0, -h, 0, h);
  g.addColorStop(0, "#3a3e44");
  g.addColorStop(0.25, "#c9cdd2");
  g.addColorStop(0.45, "#8f949a");
  g.addColorStop(1, "#2a2d31");
  X.fillStyle = g;
  X.fill();
  X.save();
  X.clip();
  // спиральные канавки бегут к острию
  const s = (((t * 5) % 1) + 1) % 1;
  for (let i = -1; i < 7; i++) {
    const k = (i + s) / 6;
    const x = x0 + k * L;
    const hh = h * (1 - k);
    const x2 = x + L * 0.16;
    const hh2 = h * (1 - k - 0.16);
    X.beginPath();
    X.moveTo(x, -hh);
    X.quadraticCurveTo(x + L * 0.12, 0, x2, hh2);
    X.strokeStyle = "rgba(20,22,26,.85)";
    X.lineWidth = 2.2;
    X.stroke();
    X.beginPath();
    X.moveTo(x + 1.4, -hh);
    X.quadraticCurveTo(x + L * 0.12 + 1.4, 0, x2 + 1.4, hh2);
    X.strokeStyle = "rgba(255,255,255,.35)";
    X.lineWidth = 0.9;
    X.stroke();
  }
  // раскалённый бур перед тараном
  if (hot > 0) {
    X.fillStyle = `rgba(255,110,40,${0.45 * hot})`;
    X.fillRect(x0 + L * 0.4, -h, L * 0.6, h * 2);
  }
  X.restore();
  pg([x0, -h, x0 + L, 0, x0, h]);
  fs(0, OL, 1.2);
  rr(x0 - 4, -h - 2, 7, h * 2 + 4, 2);
  fs("#3d4046", OL, 1);
  for (let k = -2; k <= 2; k++) bolt(x0 - 0.5, k * h * 0.38);
  ci(x0 + L, 0, 1.8 + hot * 2);
  fs(`rgba(255,200,120,${0.5 + 0.4 * Math.sin(t * 20)})`);
}

// корпус «Крота» в своих координатах (нос к +x), hull — угол корпуса в мире (для света)
export function drawMoleBody(ctx: CanvasRenderingContext2D, r: number, hull: number, time: number, treadPhase: number, hot: number) {
  X = ctx;
  ROT = hull;
  const t = time;
  X.save();
  X.translate(6, 8);
  rr(-r, -r * 0.84, r * 1.8, r * 1.68, 8);
  X.fillStyle = "rgba(0,0,0,.38)";
  X.fill();
  X.restore();
  for (const y of [-1, 1]) trk(-r, r * 0.72, y * r * 0.64, r * 0.36, treadPhase);
  box([-r * 0.96, -r * 0.48, r * 0.56, -r * 0.48, r * 0.78, -r * 0.3, r * 0.78, r * 0.3, r * 0.56, r * 0.48, -r * 0.96, r * 0.48], 5, MOLE);
  for (const y of [-1, 1]) rbox(-r * 0.9, y > 0 ? r * 0.42 : -r * 0.5, r * 1.4, r * 0.08, 1.2, sh(MOLE, -0.15));
  hazard(-r * 0.94, -r * 0.4, r * 0.1, r * 0.8);
  grill(-r * 0.8, -r * 0.36, r * 0.3, r * 0.26, 6);
  grill(-r * 0.8, r * 0.1, r * 0.3, r * 0.26, 6);
  for (const y of [-1, 1]) {
    rr(-r * 0.42, y * r * 0.36 - 3, 7, 6, 2);
    fs("#262620", OL, 0.8);
    ci(-r * 0.42 + 3.5, y * r * 0.36, 1.8);
    fs("#060605");
  }
  smoke(-r * 0.42 + 3.5, -r * 0.36, t, 3, -1, "50,48,44");
  seam(-r * 0.45, -r * 0.44, -r * 0.45, r * 0.44);
  seam(r * 0.3, -r * 0.44, r * 0.3, r * 0.44);
  // кабина
  rbox(r * 0.32, -r * 0.44, r * 0.3, r * 0.3, 3, sh(MOLE, 0.05));
  X.fillStyle = "#1a2c33";
  X.fillRect(r * 0.56, -r * 0.4, 2.5, r * 0.22);
  hatch(r * 0.42, -r * 0.29, 3.6, MOLE);
  // бункер с камнями и раструб картечи
  X.save();
  X.translate(-r * 0.08, r * 0.05);
  box(oct(r * 0.26, 0.42), 4, "#6b6a5c");
  ci(0, 0, r * 0.17);
  fs("#3a372e", OL, 1);
  const rock = ["#7a746a", "#5e5950", "#8c867a"];
  for (let k = 0; k < 7; k++) {
    const a = k * 2.1 + 0.3;
    ci(Math.cos(a) * r * 0.09, Math.sin(a) * r * 0.09, 2.6 + (k % 3) * 0.6);
    fs(rock[k % 3], OL, 0.4);
  }
  rr(r * 0.2, -5, r * 0.18, 10, 2);
  fs("#2e3226", OL, 0.8);
  ci(r * 0.38, 0, 4);
  fs("#070806");
  X.restore();
  for (let x = -r * 0.88; x < r * 0.5; x += 10) {
    bolt(x, -r * 0.45);
    bolt(x, r * 0.45);
  }
  rbox(r * 0.72, -r * 0.42, r * 0.12, r * 0.84, 2, sh(MOLE, -0.2));
  cone(r * 0.84, r * 0.8, r * 0.43, t, hot);
}

// ===== финальный босс «Молох»: стена сцепленных тягачей на трёх рельсах =====
// модель в своих единицах (x2 в мире): фронт стены в x = 0, центр в y = 0, секции по 75
const MO_BODY = "#5d6340";
const MO_HOUSE = "#4b5034";
const MO_DARK = "#2f302a";
const MO_GUN = "#3f4430";
const MS = 2;
const MO_STEP = 75;

// зубчатый каток-дробилка на носу секции
function moRoller(v0: number, roll: number, warn: number) {
  rr(-2, v0 + 4, 42, 66, 6);
  fs(MO_DARK, OL, 1.2);
  X.save();
  rr(-2, v0 + 4, 42, 66, 6);
  X.clip();
  const p = 11;
  const o = ((roll % p) + p) % p;
  for (let y = v0 + 4 - p + o; y < v0 + 70; y += p) {
    X.fillStyle = "rgba(255,255,255,.12)";
    X.fillRect(-2, y, 42, 2);
    X.fillStyle = "rgba(0,0,0,.35)";
    X.fillRect(-2, y + 2, 42, 2);
  }
  X.restore();
  for (let y = v0 + 6 + o; y < v0 + 64; y += p) {
    pg([1, y, -8, y + 2.5, 1, y + 5]);
    fs("#9a9a8c", OL, 0.6);
  }
  if (warn > 0) {
    rr(-2, v0 + 4, 42, 66, 6);
    X.fillStyle = `rgba(255,60,30,${0.45 * warn})`;
    X.fill();
  }
  for (const yy of [v0 + 9, v0 + 65]) {
    ci(20, yy, 4);
    fs("#55554c", OL, 0.8);
    bolt(20, yy);
  }
}

function moSeg(k: number, v0: number, t: number, roll: number, warn: number, block: boolean) {
  // сцепка с соседней секцией
  rr(66, v0 - 7, 30, 14, 3);
  fs("#1b1c17", OL, 0.8);
  rbox(38, v0 + 2, 232, 71, 5, MO_BODY);
  hazard(40, v0 + 6, 5, 63);
  for (let x = 52; x < 266; x += 12) {
    bolt(x, v0 + 7);
    bolt(x, v0 + 68);
  }
  seam(150, v0 + 6, 150, v0 + 69);
  seam(215, v0 + 6, 215, v0 + 69);
  grill(162, v0 + (k % 2 ? 18 : 40), 40, 16, 7);
  const sy = v0 + 37;
  if (k % 2 === 0) {
    // труба с дымом
    ci(110, sy, 10);
    fs("#3d3f30", OL, 1);
    ci(110, sy, 6);
    fs("#0d0d0b");
    smoke(110, sy, t + k * 0.37, 3, 1, "70,70,62");
  } else hatch(110, sy, 7, MO_BODY);
  if (!block) {
    moRoller(v0, roll, warn);
    return;
  }
  // секция со слабым местом: вместо катка бронированный лоб
  rbox(-4, v0 + 6, 44, 62, 5, sh(MO_BODY, -0.2));
  hazard(-3, v0 + 8, 4, 58);
}

// башмак на рельсе
function moShoe(v: number, t: number) {
  rr(-16, v - 10, 18, 20, 3);
  fs("#1a1b16", OL, 1);
  X.fillStyle = "#8a8f96";
  X.fillRect(-16, v - 6, 6, 3);
  X.fillRect(-16, v + 3, 6, 3);
  if (Math.sin(t * 13 + v) > 0.92) {
    ci(-17, v, 2.5);
    fs("#ffd27a");
  }
}

// центральный корпус: реактор и суперпушка
function moHouse(t: number, charge: number, hot: number, gunA: number) {
  box([-30, -70, -12, -88, 210, -88, 210, 88, -12, 88, -30, 70], 8, MO_HOUSE);
  for (let x = -6; x < 205; x += 13) {
    bolt(x, -82);
    bolt(x, 82);
  }
  seam(60, -84, 60, 84);
  seam(165, -84, 165, 84);
  ci(110, 0, 44);
  fs(sh(MO_HOUSE, 0.04), OL, 1.2);
  const g = Math.max(charge, hot);
  X.save();
  X.translate(110, 0);
  X.rotate(t * (0.8 + 6 * g));
  X.strokeStyle = "#2d311f";
  X.lineWidth = 4;
  X.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = (i * TAU) / 4;
    X.moveTo(Math.cos(a) * 14, Math.sin(a) * 14);
    X.lineTo(Math.cos(a) * 36, Math.sin(a) * 36);
  }
  X.stroke();
  X.restore();
  ci(110, 0, 16);
  fs(`rgb(${Math.round(90 + 165 * g)},${Math.round(90 + 90 * g)},${Math.round(50 + 30 * g)})`, OL, 1);
  if (g > 0) {
    ci(110, 0, 30);
    fs(0, `rgba(255,140,50,${g})`, 3);
  }
  // ствол: маска, кольца, дульный тормоз
  X.save();
  X.translate(35, 0);
  X.rotate(gunA);
  ROT = gunA;
  rbox(-14, -24, 34, 48, 5, sh(MO_GUN, 0.05));
  brl(16, 0, 120, 24, MO_GUN);
  rbox(48, -15, 8, 30, 2, MO_HOUSE);
  rbox(84, -15, 8, 30, 2, MO_HOUSE);
  rbox(128, -18, 12, 36, 3, "#363a29");
  if (charge > 0) {
    ci(142, 0, 4 + 14 * charge);
    fs(`rgba(255,170,70,${0.8 * charge})`);
  }
  X.restore();
  ROT = 0;
}

// слабое место: створки разъезжаются вверх и вниз, внутри раскалённое нутро
function moWeak(w: MolohWeak, t: number) {
  const x = w.dx / MS;
  const y = w.dy / MS;
  const q = w.tank.radius / MS;
  rr(x - q - 2, y - q - 2, 2 * q + 4, 2 * q + 4, 3);
  fs("#120c08", OL, 1);
  if (w.open > 0.05) {
    const pu = 0.75 + 0.25 * Math.sin(t * 10);
    if (w.part === "core") {
      ci(x, y, q * 0.85);
      fs(`rgb(255,${Math.round(110 + 80 * pu)},40)`);
      ci(x, y, q * 0.4);
      fs(`rgba(255,240,200,${pu})`);
    } else if (w.part === "rad") {
      // радиатор: раскалённые рёбра
      for (let i = 0; i < 5; i++) {
        X.fillStyle = `rgba(255,${Math.round(80 + 70 * pu)},30,.95)`;
        X.fillRect(x - q + 2 + (i * (2 * q - 4)) / 5, y - q * 0.8, 2.4, q * 1.6);
      }
    } else {
      // люк десанта: тёмное нутро с жёлтыми лампами
      ci(x, y, q * 0.8);
      fs("#2a2416");
      for (const s of [-1, 1]) {
        ci(x + s * q * 0.45, y, 2);
        fs(`rgba(255,220,120,${pu})`);
      }
    }
  }
  const s = (q + 2) * w.open;
  const plate = sh(MO_HOUSE, -0.05);
  rbox(x - q - 2, y - q - 2 - s, 2 * q + 4, q + 2, 2, plate);
  rbox(x - q - 2, y + s, 2 * q + 4, q + 2, 2, plate);
  bolt(x - q + 1, y - q + 1 - s);
  bolt(x + q - 1, y - q + 1 - s);
  bolt(x - q + 1, y + q - 1 + s);
  bolt(x + q - 1, y + q - 1 + s);
  // расколотое: трещины светятся
  if (w.cracked) {
    X.strokeStyle = "rgba(255,150,60,.85)";
    X.lineWidth = 1;
    X.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = i * 1.7 + 0.4;
      X.moveTo(x, y);
      X.lineTo(x + Math.cos(a) * q * 0.5, y + Math.sin(a + 0.6) * q * 0.5);
      X.lineTo(x + Math.cos(a) * q * 0.95, y + Math.sin(a) * q * 0.95);
    }
    X.stroke();
  }
  if (w.open > 0.3) {
    X.setLineDash([5, 4]);
    X.lineDashOffset = -t * 20;
    ci(x, y, q + 7);
    fs(0, `rgba(255,120,40,${w.open * 0.9})`, 2);
    X.setLineDash([]);
  }
}

export function drawMoloh(ctx: CanvasRenderingContext2D, m: MolohFight, h: number, time: number) {
  X = ctx;
  ROT = 0;
  const t = time;
  X.save();
  X.translate(m.x, m.cy);
  X.scale(MS, MS);
  const vTop = -m.cy / MS - 40;
  const vBot = (h - m.cy) / MS + 40;
  // пыль из-под катков
  X.fillStyle = "rgba(0,0,0,.25)";
  X.fillRect(-14, vTop, 14, vBot - vTop);
  const roll = (-m.x / MS) * 0.9;
  const warn = m.rushWarn > 0 ? 0.5 + 0.5 * Math.sin(t * 30) : m.rushT > 0 ? 1 : 0;
  const blocks = new Set(m.weak.filter((w) => w.part !== "core").map((w) => Math.round(w.dy / MS / MO_STEP)));
  const k0 = Math.floor(vTop / MO_STEP);
  const k1 = Math.ceil(vBot / MO_STEP);
  for (let k = k0; k <= k1; k++) {
    if (k === 0) continue;
    moSeg(k, k * MO_STEP - 37, t, roll, warn, blocks.has(k));
  }
  for (const ry of m.rails) moShoe((ry - m.cy) / MS, t);
  const hot = m.pulseCharge > 0 ? 1 : m.phase === 3 ? 0.55 + 0.45 * Math.sin(t * 6) : 0;
  moHouse(t, m.charge, hot, m.gunA);
  for (const w of m.weak) moWeak(w, t);
  if (m.hp <= 0) {
    X.fillStyle = "rgba(10,8,6,.55)";
    X.fillRect(-20, vTop, 300, vBot - vTop);
  }
  X.restore();
}

// минная вагонетка и ракета роя «Молоха»
export function drawMolohMinion(ctx: CanvasRenderingContext2D, e: Tank, time: number) {
  X = ctx;
  ROT = e.hull;
  X.save();
  X.translate(e.x, e.y);
  X.rotate(e.hull);
  if (e.mpart === "cart") {
    for (const x of [-12, 12])
      for (const y of [-1, 1]) {
        rr(x - 5, y * 14 - 3, 10, 6, 2);
        fs("#16180f", OL, 0.8);
      }
    rbox(-20, -13, 40, 26, 3, MO_HOUSE);
    for (const x of [-9, 0, 9]) {
      ci(x, 0, 5);
      fs("#c9a227", OL, 0.8);
      ci(x, 0, 2);
      fs("#6b5212");
    }
    ci(15, 0, 3);
    fs(Math.sin(time * 16) > 0 ? "#ff3a2a" : "#5a1810", OL, 0.6);
  } else {
    X.fillStyle = `rgba(255,170,60,${0.6 + 0.3 * Math.sin(time * 40)})`;
    pg([-8, -3, -20 - Math.random() * 6, 0, -8, 3]);
    X.fill();
    rr(-8, -3, 16, 6, 2);
    fs("#8a8f96", OL, 0.6);
    pg([8, -3, 13, 0, 8, 3]);
    fs("#b03434", OL, 0.6);
    pg([-8, -3, -11, -7, -4, -3]);
    fs("#5a5f66");
    pg([-8, 3, -11, 7, -4, 3]);
    fs("#5a5f66");
  }
  if (e.hitFlash > 0) {
    ci(0, 0, e.radius);
    fs(`rgba(255,255,255,${Math.min(0.6, e.hitFlash * 5)})`);
  }
  X.restore();
  ROT = 0;
}
