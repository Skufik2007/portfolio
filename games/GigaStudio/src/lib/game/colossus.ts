// Финальный босс Порта «Колосс»: шагоход-паук на шести гидравлических ногах, собранный из портовой техники.
// Рисунок перенесён из превью (вариант B): всё рисуется в единицах эскиза, мир = эскиз * COL_K.
// Оси тела: x вперёд (нос с сенсорами и башней), y вбок.
// Высота z (в единицах эскиза) даёт параллакс от центра камеры и сдвиг тени.
import type { ColLeg, ColossusFight, Vec } from "./types";

const TAU = Math.PI * 2;
export const COL_K = 1.6; // мир / эскиз
export const COL_HP = 14000; // на 20-й волне Порта ~56500, как «Молох»
export const COL_INTRO = 6; // выход из моря
export const COL_Z = 48; // высота корпуса в бою
export const COL_REACH = 520; // насколько далеко от таза достаёт удар ноги (мир)
const KNEE_Z = 96;
const PK = 0.0008; // параллакс на единицу высоты
const SV = { x: 0.32, y: 0.45 }; // сдвиг тени на единицу высоты (эскиз)

const sk = (v: [number, number][]) => v.map(([x, y]) => [x * COL_K, y * COL_K] as [number, number]);
// тазы и стопы в покое: передняя, средняя, задняя справа (y > 0), затем слева
export const COL_HIPS = sk([[62, 80], [0, 86], [-62, 80], [62, -80], [0, -86], [-62, -80]]);
export const COL_REST = sk([[172, 192], [12, 238], [-160, 196], [172, -192], [12, -238], [-160, -196]]);
// треноги походки: пока шагает одна, другая стоит
export const COL_GAIT = [[0, 2, 4], [1, 3, 5]];
export const COL_TURRET: Vec = { x: 22 * COL_K, y: 0 };
export const COL_RAD: Vec = { x: -71 * COL_K, y: 0 };
export const COL_HATCH: Vec = { x: -112 * COL_K, y: 0 }; // люк дронов в корме
export const COL_PODS: Vec[] = [{ x: -62 * COL_K, y: -47 * COL_K }, { x: -62 * COL_K, y: 47 * COL_K }];
export const COL_PIPES = [-56, -86]; // дымовые трубы на спине, x в эскизе

export interface P3 {
  x: number;
  y: number;
  z: number;
}

export function colPt(c: { x: number; y: number; a: number }, lx: number, ly: number): Vec {
  const cs = Math.cos(c.a);
  const sn = Math.sin(c.a);
  return { x: c.x + lx * cs - ly * sn, y: c.y + lx * sn + ly * cs };
}

// где на экране (в мире) видна точка на высоте z
export function colProj(p: Vec, z: number, cam: Vec): Vec {
  return { x: p.x + (p.x - cam.x) * z * PK, y: p.y + (p.y - cam.y) * z * PK };
}

// нога: таз -> колено (высоко над землёй) -> стопа; колени выгнуты вперёд у передних ног и назад у задних
export function colLeg(c: ColossusFight, i: number): { pts: P3[]; px: number; py: number } {
  const l = c.legs[i];
  const h = colPt(c, COL_HIPS[i][0], COL_HIPS[i][1]);
  const dx = l.fx - h.x;
  const dy = l.fy - h.y;
  const d = Math.hypot(dx, dy) || 1;
  let px = -dy / d;
  let py = dx / d;
  const sgn = COL_REST[i][0] >= 0 ? 1 : -1;
  if ((px * Math.cos(c.a) + py * Math.sin(c.a)) * sgn < 0) {
    px = -px;
    py = -py;
  }
  // подломленная нога: колено почти на земле
  const kz = (l.dead ? 14 : KNEE_Z - (COL_Z - c.z) * 0.6) + l.z * 0.3;
  const b = l.dead ? 0.12 : 0.22;
  return {
    pts: [
      { x: h.x, y: h.y, z: c.z },
      { x: h.x + dx * 0.44 + px * b * d, y: h.y + dy * 0.44 + py * b * d, z: kz },
      { x: l.fx, y: l.fy, z: l.z },
    ],
    px,
    py,
  };
}

// дуло башни: side -1 левый ствол, 1 правый, 0 между стволами (на земле, без высоты)
export function colMuzzle(c: ColossusFight, side: number): Vec {
  const cs = Math.cos(c.tur);
  const sn = Math.sin(c.tur);
  const bx = 22 + cs * 150 - sn * side * 11;
  const by = sn * 150 + cs * side * 11;
  return colPt(c, bx * COL_K, by * COL_K);
}

// ---------- кисти ----------
type G = CanvasRenderingContext2D;
type Pal = { hi: string; mid: string; lo: string; line: string };
type JPal = { hi: string; lo: string; line: string };

const CB = {
  fem: { hi: "#ffd75e", mid: "#d0a020", lo: "#6a4e08", line: "#241a03" },
  femDead: { hi: "#7a6a44", mid: "#4a3e22", lo: "#1a150a", line: "#0d0a04" },
  tib: { hi: "#8a929b", mid: "#4a5057", lo: "#1a1d20", line: "#08090a" },
  tibDead: { hi: "#5a5f66", mid: "#33373c", lo: "#121416", line: "#060607" },
  joint: { hi: "#8a929b", lo: "#1d2024", line: "#08090a" },
};

const lerp = (a: Vec, b: Vec, k: number): Vec => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });

function lightDir(a: number): Vec {
  const cs = Math.cos(a);
  const sn = Math.sin(a);
  return { x: -0.6 * cs - 0.8 * sn, y: 0.6 * sn - 0.8 * cs };
}

function lit(g: G, L: Vec, cx: number, cy: number, r: number, cols: string[]) {
  const gr = g.createLinearGradient(cx + L.x * r, cy + L.y * r, cx - L.x * r, cy - L.y * r);
  cols.forEach((c, i) => gr.addColorStop(i / (cols.length - 1), c));
  return gr;
}

function seg(g: G, a: Vec, b: Vec, w1: number, w2: number, c: Pal) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy) || 1;
  const nx = -dy / d;
  const ny = dx / d;
  g.beginPath();
  g.moveTo(a.x + (nx * w1) / 2, a.y + (ny * w1) / 2);
  g.lineTo(b.x + (nx * w2) / 2, b.y + (ny * w2) / 2);
  g.lineTo(b.x - (nx * w2) / 2, b.y - (ny * w2) / 2);
  g.lineTo(a.x - (nx * w1) / 2, a.y - (ny * w1) / 2);
  g.closePath();
  const s = nx * -0.6 + ny * -0.8 > 0 ? 1 : -1;
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const w = (w1 + w2) / 4;
  const gr = g.createLinearGradient(mx + nx * w * s, my + ny * w * s, mx - nx * w * s, my - ny * w * s);
  gr.addColorStop(0, c.hi);
  gr.addColorStop(0.45, c.mid);
  gr.addColorStop(1, c.lo);
  g.fillStyle = gr;
  g.fill();
  g.strokeStyle = c.line;
  g.lineWidth = 1.4;
  g.stroke();
}

function joint(g: G, p: Vec, r: number, c: JPal) {
  const gr = g.createRadialGradient(p.x - r * 0.35, p.y - r * 0.45, r * 0.1, p.x, p.y, r);
  gr.addColorStop(0, c.hi);
  gr.addColorStop(1, c.lo);
  g.fillStyle = gr;
  g.beginPath();
  g.arc(p.x, p.y, r, 0, TAU);
  g.fill();
  g.strokeStyle = c.line;
  g.lineWidth = 1.5;
  g.stroke();
  g.fillStyle = c.line;
  g.beginPath();
  g.arc(p.x, p.y, r * 0.3, 0, TAU);
  g.fill();
}

function piston(g: G, a: Vec, b: Vec, w: number) {
  const m = lerp(a, b, 0.55);
  g.lineCap = "round";
  g.strokeStyle = "#15171a";
  g.lineWidth = w + 3;
  g.beginPath();
  g.moveTo(a.x, a.y);
  g.lineTo(b.x, b.y);
  g.stroke();
  g.strokeStyle = "#3a3f46";
  g.lineWidth = w;
  g.beginPath();
  g.moveTo(a.x, a.y);
  g.lineTo(m.x, m.y);
  g.stroke();
  g.strokeStyle = "#d3d9e0";
  g.lineWidth = w * 0.45;
  g.beginPath();
  g.moveTo(m.x, m.y);
  g.lineTo(b.x, b.y);
  g.stroke();
  g.lineCap = "butt";
}

function glowDot(g: G, x: number, y: number, r: number, c: string) {
  g.save();
  g.globalCompositeOperation = "lighter";
  const gg = g.createRadialGradient(x, y, 0, x, y, r);
  gg.addColorStop(0, c);
  gg.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = gg;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
  g.restore();
}

// голень: тёмная балка, шестигранная стопа с тремя шипами
function tibia(g: G, k: Vec, f: Vec, dead: boolean) {
  const pal = dead ? CB.tibDead : CB.tib;
  const m = lerp(k, f, 0.88);
  seg(g, k, m, 18, 13, pal);
  const dx = f.x - k.x;
  const dy = f.y - k.y;
  const d = Math.hypot(dx, dy) || 1;
  const ux = dx / d;
  const uy = dy / d;
  for (const s of [-0.55, 0, 0.55]) {
    const c = Math.cos(s);
    const sn = Math.sin(s);
    const vx = ux * c - uy * sn;
    const vy = ux * sn + uy * c;
    g.beginPath();
    g.moveTo(f.x - vy * 5, f.y + vx * 5);
    g.lineTo(f.x + vx * 24, f.y + vy * 24);
    g.lineTo(f.x + vy * 5, f.y - vx * 5);
    g.closePath();
    g.fillStyle = "#1a1d20";
    g.fill();
    g.strokeStyle = "#08090a";
    g.lineWidth = 1;
    g.stroke();
  }
  g.beginPath();
  for (let j = 0; j < 6; j++) {
    const q = (j / 6) * TAU + 0.3;
    g.lineTo(f.x + Math.cos(q) * 15, f.y + Math.sin(q) * 15);
  }
  g.closePath();
  const gr = g.createRadialGradient(f.x - 5, f.y - 6, 2, f.x, f.y, 15);
  gr.addColorStop(0, dead ? "#555b62" : "#7d858e");
  gr.addColorStop(1, "#1b1e22");
  g.fillStyle = gr;
  g.fill();
  g.strokeStyle = "#08090a";
  g.lineWidth = 1.5;
  g.stroke();
  g.fillStyle = "#0c0d0f";
  g.beginPath();
  g.arc(f.x, f.y, 4, 0, TAU);
  g.fill();
}

// бедро: жёлтая балка с чёрными полосами и поршнем; колено — гидравлика, слабое место (янтарное кольцо)
function femur(g: G, a: Vec, b: Vec, l: ColLeg, flash: boolean, t: number, i: number) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy) || 1;
  const nx = -dy / d;
  const ny = dx / d;
  const ux = dx / d;
  const uy = dy / d;
  joint(g, a, 11, CB.joint);
  seg(g, a, b, 26, 19, l.dead ? CB.femDead : CB.fem);
  g.save();
  g.beginPath();
  g.moveTo(a.x + nx * 13, a.y + ny * 13);
  g.lineTo(b.x + nx * 9.5, b.y + ny * 9.5);
  g.lineTo(b.x - nx * 9.5, b.y - ny * 9.5);
  g.lineTo(a.x - nx * 13, a.y - ny * 13);
  g.closePath();
  g.clip();
  g.fillStyle = "rgba(20,16,4,0.85)";
  for (let s = 0.06; s < 0.36; s += 0.1) {
    const p = lerp(a, b, s);
    const q = lerp(a, b, s + 0.05);
    g.beginPath();
    g.moveTo(p.x + nx * 20 + ux * 6, p.y + ny * 20 + uy * 6);
    g.lineTo(q.x + nx * 20 + ux * 6, q.y + ny * 20 + uy * 6);
    g.lineTo(q.x - nx * 20 - ux * 6, q.y - ny * 20 - uy * 6);
    g.lineTo(p.x - nx * 20 - ux * 6, p.y - ny * 20 - uy * 6);
    g.closePath();
    g.fill();
  }
  g.restore();
  const ps = lerp(a, b, 0.06);
  const pe = lerp(a, b, l.dead ? 0.4 : 0.74);
  if (l.dead) {
    // сорванный поршень висит, из колена сыплются искры
    g.strokeStyle = "#15171a";
    g.lineWidth = 8;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(ps.x - nx * 17, ps.y - ny * 17);
    g.lineTo(pe.x - nx * 24, pe.y - ny * 24);
    g.stroke();
    g.lineCap = "butt";
  } else piston(g, { x: ps.x - nx * 17, y: ps.y - ny * 17 }, { x: pe.x - nx * 13, y: pe.y - ny * 13 }, 7);
  joint(g, b, 12, CB.joint);
  if (l.dead) {
    if (Math.sin(t * 23 + i * 3) > 0.5) {
      g.fillStyle = "#ffd27a";
      for (let k = 0; k < 3; k++) {
        g.beginPath();
        g.arc(b.x + Math.sin(t * 40 + k * 2.1 + i) * 9, b.y + Math.cos(t * 33 + k * 1.7) * 9, 1.6, 0, TAU);
        g.fill();
      }
    }
    return;
  }
  // гидравлика колена: светится янтарём, после удара (нога застряла) ярче
  const p = 0.55 + 0.45 * Math.sin(t * 5 + i);
  const hot = l.stuck > 0 ? 1 : 0;
  g.strokeStyle = `rgba(255,${hot ? 150 : 180},40,${0.45 + 0.25 * p + 0.3 * hot})`;
  g.lineWidth = 2.2;
  g.beginPath();
  g.arc(b.x, b.y, 7.5, 0, TAU);
  g.stroke();
  if (hot) glowDot(g, b.x, b.y, 26, `rgba(255,150,40,${0.35 + 0.25 * p})`);
  if (flash) {
    g.fillStyle = "rgba(255,255,255,0.6)";
    g.beginPath();
    g.arc(b.x, b.y, 13, 0, TAU);
    g.fill();
  }
}

function octagon(g: G) {
  g.beginPath();
  g.moveTo(-84, -82);
  g.lineTo(80, -82);
  g.lineTo(108, -56);
  g.lineTo(108, 56);
  g.lineTo(80, 82);
  g.lineTo(-84, 82);
  g.lineTo(-112, 56);
  g.lineTo(-112, -56);
  g.closePath();
}

// контейнер с рёбрами
function boxRect(g: G, L: Vec, x: number, y: number, w: number, h: number, c: string, d: string) {
  g.fillStyle = c;
  g.fillRect(x, y, w, h);
  g.fillStyle = lit(g, L, x + w / 2, y + h / 2, Math.max(w, h) / 2, ["rgba(255,255,255,0.22)", "rgba(255,255,255,0)", "rgba(0,0,0,0.35)"]);
  g.fillRect(x, y, w, h);
  g.strokeStyle = d;
  g.lineWidth = 2;
  g.strokeRect(x, y, w, h);
  g.lineWidth = 1.2;
  g.beginPath();
  for (let i = x + 7; i < x + w - 3; i += 7) {
    g.moveTo(i, y + 2);
    g.lineTo(i, y + h - 2);
  }
  g.stroke();
}

// контейнер на спине: створки расходятся, внутри ракетная пусковая
function pod(g: G, L: Vec, x: number, y: number, w: number, h: number, c: string, d: string, k: number, t: number) {
  if (k > 0.02) {
    g.fillStyle = "#0d0f11";
    g.fillRect(x, y, w, h);
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 2; j++) {
        const cx = x + 10 + i * 16;
        const cy = y + 9 + j * 16;
        g.fillStyle = "#2b3036";
        g.beginPath();
        g.arc(cx, cy, 6, 0, TAU);
        g.fill();
        g.fillStyle = Math.sin(t * 10 + i + j * 2) > 0 ? "#e0403a" : "#8a1e1a";
        g.beginPath();
        g.arc(cx, cy, 3.4, 0, TAU);
        g.fill();
      }
    }
  }
  const off = k * (h / 2 + 2);
  boxRect(g, L, x, y - off, w, h / 2, c, d);
  boxRect(g, L, x, y + h / 2 + off, w, h / 2, c, d);
}

// радиаторы между контейнерами: при перегреве жалюзи раскрываются, внутри раскалённые соты
function radiators(g: G, heat: number, t: number) {
  const p = 0.6 + 0.4 * Math.sin(t * 7);
  for (const y0 of [-27, 14]) {
    g.fillStyle = "#16191c";
    g.fillRect(-108, y0, 74, 13);
    if (heat > 0.01) {
      g.fillStyle = `rgba(255,${(80 + 90 * p) | 0},30,${0.25 + 0.65 * heat})`;
      g.fillRect(-106, y0 + 2, 70, 9);
    }
    g.strokeStyle = "#3a4047";
    g.lineWidth = 2;
    g.beginPath();
    const o = 3 * heat;
    for (let x = -104; x < -36; x += 7) {
      g.moveTo(x - o, y0 + 1);
      g.lineTo(x + o, y0 + 12);
    }
    g.stroke();
    g.strokeStyle = "#08090a";
    g.lineWidth = 1.5;
    g.strokeRect(-108, y0, 74, 13);
    if (heat > 0.01) glowDot(g, -71, y0 + 6.5, 46, `rgba(255,110,40,${0.5 * heat * p})`);
  }
}

function drawBody(g: G, c: ColossusFight, t: number, flash: boolean) {
  const L = lightDir(c.a);
  octagon(g);
  g.fillStyle = lit(g, L, 0, 0, 110, ["#5d656d", "#383e44", "#16191c"]);
  g.fill();
  g.strokeStyle = "#08090a";
  g.lineWidth = 3;
  g.stroke();
  g.strokeStyle = "rgba(0,0,0,0.45)";
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(-100, -70);
  g.lineTo(96, -70);
  g.moveTo(-100, 70);
  g.lineTo(96, 70);
  g.moveTo(-14, -70);
  g.lineTo(-14, 70);
  g.stroke();
  g.strokeStyle = "rgba(170,178,188,0.3)";
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(-100, -68);
  g.lineTo(96, -68);
  g.moveTo(-100, 72);
  g.lineTo(96, 72);
  g.stroke();
  // жёлто-чёрная разметка на носу
  g.save();
  g.beginPath();
  g.moveTo(92, -66);
  g.lineTo(108, -50);
  g.lineTo(108, 50);
  g.lineTo(92, 66);
  g.closePath();
  g.clip();
  g.fillStyle = "#e2b11e";
  g.fillRect(88, -70, 24, 140);
  g.fillStyle = "#111";
  for (let y = -80; y < 80; y += 14) {
    g.beginPath();
    g.moveTo(88, y);
    g.lineTo(112, y + 12);
    g.lineTo(112, y + 19);
    g.lineTo(88, y + 7);
    g.closePath();
    g.fill();
  }
  g.restore();
  radiators(g, c.heat, t);
  pod(g, L, -104, -64, 84, 34, "#c8622e", "#5a2a12", c.pods, t);
  pod(g, L, -104, 30, 84, 34, "#2f6f96", "#12324a", c.pods, t);
  // трубы: при перегреве жерла раскалены
  for (const [x, r] of [[-56, 13], [-86, 10]]) {
    g.fillStyle = "#202428";
    g.beginPath();
    g.arc(x, 0, r, 0, TAU);
    g.fill();
    g.strokeStyle = "#08090a";
    g.lineWidth = 2;
    g.stroke();
    g.fillStyle = c.heat > 0.05 ? `rgb(${(60 + 190 * c.heat) | 0},${(20 + 80 * c.heat) | 0},10)` : "#050506";
    g.beginPath();
    g.arc(x, 0, r - 4, 0, TAU);
    g.fill();
    if (c.heat > 0.05) glowDot(g, x, 0, r * 2.6, `rgba(255,120,40,${0.55 * c.heat})`);
  }
  g.fillStyle = "#0c0d0f";
  for (let x = -96; x <= 90; x += 22) {
    for (const y of [-76, 76]) {
      g.beginPath();
      g.arc(x, y, 2, 0, TAU);
      g.fill();
    }
  }
  // красные сенсоры спереди
  for (const y of [-32, 0, 32]) {
    const p = 0.6 + 0.4 * Math.sin(t * 5 + y);
    g.fillStyle = `rgb(255,${(50 + 40 * p) | 0},60)`;
    g.beginPath();
    g.arc(103, y, 3.4, 0, TAU);
    g.fill();
    glowDot(g, 103, y, 10, `rgba(255,60,60,${0.5 * p})`);
  }
  // подпалины и трещины по мере урона
  const hurt = 1 - c.hp / c.maxHp;
  if (hurt > 0.35) {
    g.fillStyle = "rgba(10,8,6,0.35)";
    for (const [x, y, r] of [[40, -50, 16], [-20, 52, 12], [70, 30, 10], [-60, -10, 9]] as [number, number, number][]) {
      g.beginPath();
      g.ellipse(x, y, r * 1.3, r, 0.4, 0, TAU);
      g.fill();
    }
  }
  if (c.phase === 3 || c.stage === "death") {
    g.strokeStyle = "#0b0c0d";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(60, -78);
    g.lineTo(46, -52);
    g.lineTo(58, -40);
    g.lineTo(40, -22);
    g.moveTo(-30, 80);
    g.lineTo(-18, 58);
    g.lineTo(-34, 44);
    g.moveTo(-108, -40);
    g.lineTo(-90, -30);
    g.stroke();
    const e = 0.5 + 0.5 * Math.sin(t * 9);
    for (const [x, y] of [[48, -46], [-22, 56], [-92, -32]]) glowDot(g, x, y, 12, `rgba(255,120,40,${0.45 + 0.35 * e})`);
  }
  // башня со спаренной пушкой
  const aim = c.tur;
  const cs = Math.cos(aim);
  const sn = Math.sin(aim);
  const Lt = { x: L.x * cs + L.y * sn, y: -L.x * sn + L.y * cs };
  g.save();
  g.translate(22, 0);
  g.rotate(aim);
  g.fillStyle = "#121417";
  g.beginPath();
  g.arc(0, 0, 50, 0, TAU);
  g.fill();
  [-11, 11].forEach((y, j) => {
    const rc = -c.recoil[j] * 14;
    g.fillStyle = lit(g, Lt, 80, y, 6, ["#7a828b", "#2b3035", "#121417"]);
    g.fillRect(20 + rc, y - 5, 118, 10);
    g.strokeStyle = "#08090a";
    g.lineWidth = 1.5;
    g.strokeRect(20 + rc, y - 5, 118, 10);
    g.fillStyle = "#14171a";
    g.fillRect(132 + rc, y - 7, 16, 14);
    g.strokeRect(132 + rc, y - 7, 16, 14);
  });
  if (c.glow > 0.02) {
    // заряд главного луча: стволы раскаляются, между дулами копится свет
    const p = 0.75 + 0.25 * Math.sin(t * 30);
    g.save();
    g.globalCompositeOperation = "lighter";
    g.strokeStyle = `rgba(255,70,80,${0.5 * c.glow})`;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(30, -11);
    g.lineTo(140, -11);
    g.moveTo(30, 11);
    g.lineTo(140, 11);
    g.stroke();
    g.restore();
    glowDot(g, 152, 0, 18 + 42 * c.glow * p, `rgba(255,70,90,${0.85 * c.glow})`);
  }
  g.beginPath();
  g.moveTo(44, -30);
  g.lineTo(44, 30);
  g.lineTo(20, 44);
  g.lineTo(-34, 40);
  g.lineTo(-46, 0);
  g.lineTo(-34, -40);
  g.lineTo(20, -44);
  g.closePath();
  g.fillStyle = lit(g, Lt, 0, 0, 46, ["#6c747d", "#3d434a", "#1a1d21"]);
  g.fill();
  g.strokeStyle = "#08090a";
  g.lineWidth = 2.5;
  g.stroke();
  g.strokeStyle = "rgba(0,0,0,0.5)";
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(30, -30);
  g.lineTo(-28, -30);
  g.moveTo(30, 30);
  g.lineTo(-28, 30);
  g.stroke();
  if (c.core > 0.02) {
    // ядро: бронеплиты башни разошлись, внутри раскалённый реактор
    const k = c.core;
    const p = 0.7 + 0.3 * Math.sin(t * 9);
    g.fillStyle = "#07080a";
    g.beginPath();
    g.ellipse(-2, 0, 26 * k + 3, 24 * k + 3, 0, 0, TAU);
    g.fill();
    const cg = g.createRadialGradient(-2, 0, 0, -2, 0, 22 * k + 2);
    cg.addColorStop(0, "#fff4d0");
    cg.addColorStop(0.35, `rgba(255,160,60,${p})`);
    cg.addColorStop(1, "rgba(255,50,20,0.25)");
    g.fillStyle = cg;
    g.beginPath();
    g.arc(-2, 0, 21 * k + 2, 0, TAU);
    g.fill();
    for (const sy of [-1, 1]) {
      g.fillStyle = lit(g, Lt, -2, sy * (10 + 22 * k), 20, ["#6c747d", "#2a2f34"]);
      g.fillRect(-32, sy * (10 + 22 * k) - 8, 60, 16);
      g.strokeStyle = "#08090a";
      g.lineWidth = 1.5;
      g.strokeRect(-32, sy * (10 + 22 * k) - 8, 60, 16);
    }
    glowDot(g, -2, 0, 70 * k, `rgba(255,140,60,${0.55 * k * p})`);
  } else {
    g.fillStyle = "#22262b";
    g.beginPath();
    g.arc(-12, -14, 9, 0, TAU);
    g.fill();
    g.strokeStyle = "#08090a";
    g.lineWidth = 1.5;
    g.stroke();
    // вращающийся радар
    g.save();
    g.translate(-22, 16);
    g.rotate(t * 2.2);
    g.fillStyle = "#9aa3ad";
    g.beginPath();
    g.ellipse(0, 0, 11, 4, 0, 0, TAU);
    g.fill();
    g.strokeStyle = "#08090a";
    g.lineWidth = 1.2;
    g.stroke();
    g.restore();
  }
  g.restore();
  // маячки
  const on = Math.sin(t * 6) > 0 ? 1 : 0;
  for (const [x, y, ph] of [[104, -58, 0], [104, 58, 1], [-108, -58, 1], [-108, 58, 0]]) {
    const l2 = on ^ ph;
    g.fillStyle = l2 ? "#ffb02e" : "#5a3a10";
    g.beginPath();
    g.arc(x, y, 3.2, 0, TAU);
    g.fill();
    if (l2) glowDot(g, x, y, 16, "rgba(255,170,50,0.7)");
  }
  if (flash) {
    octagon(g);
    g.fillStyle = "rgba(255,255,255,0.28)";
    g.fill();
  }
  if (c.stage === "death") {
    octagon(g);
    g.fillStyle = `rgba(20,18,14,${0.55 * Math.min(1, c.t / 4)})`;
    g.fill();
  }
}

// ---------- тени: одной маской, чтобы перекрытия не темнели вдвойне ----------
const SH_HALF = 430; // половина стороны маски, эскиз
const SH_RES = 1.2;
let shC: HTMLCanvasElement | null = null;

function drawShadows(ctx: G, c: ColossusFight, legs: { pts: P3[] }[]) {
  if (!shC) {
    shC = document.createElement("canvas");
    shC.width = shC.height = Math.ceil(SH_HALF * 2 * SH_RES);
  }
  const s = shC.getContext("2d");
  if (!s) return;
  const K = COL_K;
  s.setTransform(1, 0, 0, 1, 0, 0);
  s.clearRect(0, 0, shC.width, shC.height);
  s.setTransform(SH_RES, 0, 0, SH_RES, SH_RES * (SH_HALF - c.x / K), SH_RES * (SH_HALF - c.y / K));
  s.fillStyle = "#000";
  s.strokeStyle = "#000";
  s.lineCap = "round";
  s.lineJoin = "round";
  const S = (q: P3) => ({ x: q.x / K + q.z * SV.x, y: q.y / K + q.z * SV.y });
  for (const L of legs) {
    for (let j = 0; j < 2; j++) {
      const a = S(L.pts[j]);
      const b = S(L.pts[j + 1]);
      s.lineWidth = j === 0 ? 24 : 16;
      s.beginPath();
      s.moveTo(a.x, a.y);
      s.lineTo(b.x, b.y);
      s.stroke();
    }
  }
  const bs = S({ x: c.x, y: c.y, z: c.z });
  s.save();
  s.translate(bs.x, bs.y);
  s.rotate(c.a);
  octagon(s);
  s.fill();
  s.translate(22, 0);
  s.rotate(c.tur);
  s.beginPath();
  s.arc(0, 0, 50, 0, TAU);
  s.fill();
  s.fillRect(20, -18, 130, 36);
  s.restore();
  ctx.save();
  ctx.globalAlpha = 0.5;
  ctx.drawImage(shC, c.x - SH_HALF * K, c.y - SH_HALF * K, SH_HALF * 2 * K, SH_HALF * 2 * K);
  ctx.restore();
}

// под танками: тени, пыль, метки ударов ног, ударные волны, тени дронов
export function drawColossusGround(ctx: G, c: ColossusFight, time: number) {
  const legs = c.legs.map((_, i) => colLeg(c, i));
  drawShadows(ctx, c, legs);
  ctx.save();
  for (const d of c.dust) {
    const k = d.t / 0.7;
    ctx.strokeStyle = `rgba(190,180,160,${0.45 * (1 - k)})`;
    ctx.lineWidth = 5 * (1 - k) + 1.5;
    ctx.beginPath();
    ctx.arc(d.x, d.y, 10 + 54 * k, 0, TAU);
    ctx.stroke();
  }
  // метка удара: красный круг сжимается к моменту удара
  for (const l of c.legs) {
    if (l.stab < 0) continue;
    const u = Math.min(1, l.stab / l.stabT);
    const pulse = 0.6 + 0.4 * Math.sin(time * 18);
    ctx.fillStyle = `rgba(255,60,50,${0.08 + 0.17 * u})`;
    ctx.beginPath();
    ctx.arc(l.mx, l.my, 70, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = `rgba(255,70,60,${0.5 + 0.45 * u * pulse})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(l.mx, l.my, 70, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([10, 7]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(l.mx, l.my, 70 + 70 * (1 - u), 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(l.mx - 20, l.my);
    ctx.lineTo(l.mx + 20, l.my);
    ctx.moveTo(l.mx, l.my - 20);
    ctx.lineTo(l.mx, l.my + 20);
    ctx.stroke();
  }
  for (const r of c.rings) {
    const a = Math.max(0, 1 - r.r / r.max);
    ctx.strokeStyle = `rgba(255,190,120,${0.75 * a})`;
    ctx.lineWidth = 10 * a + 2;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.r, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = `rgba(90,70,50,${0.5 * a})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(r.x, r.y, Math.max(0, r.r - 8), 0, TAU);
    ctx.stroke();
  }
  for (const d of c.drones) {
    if (d.t < 0) continue;
    const u = Math.min(1, d.t / d.dur);
    ctx.fillStyle = `rgba(0,0,0,${0.15 + 0.2 * u})`;
    ctx.beginPath();
    ctx.ellipse(d.sx + (d.tx - d.sx) * u, d.sy + (d.ty - d.sy) * u, 12, 8, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = `rgba(255,70,60,${0.35 + 0.4 * u})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(d.tx, d.ty, 26 - 10 * u, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}

// над танками: ноги, корпус, дым, дроны, главный луч
export function drawColossus(ctx: G, c: ColossusFight, time: number, cam: Vec) {
  const K = COL_K;
  const legs = c.legs.map((_, i) => colLeg(c, i));
  const legFlash = c.legs.map((_, i) => c.parts.some((p) => p.spart === "leg" && p.sx === i && p.hitFlash > 0));
  const hullFlash = c.parts.some((p) => p.spart !== "leg" && p.hitFlash > 0);
  const pr = (q: P3): Vec => {
    const p = colProj(q, q.z, cam);
    return { x: p.x / K, y: p.y / K };
  };
  ctx.save();
  ctx.scale(K, K);
  // голени уходят к земле: под корпусом
  legs.forEach((L, i) => tibia(ctx, pr(L.pts[1]), pr(L.pts[2]), c.legs[i].dead));
  const bp = pr({ x: c.x, y: c.y, z: c.z });
  const sc = 1 + c.z * PK;
  ctx.save();
  ctx.translate(bp.x, bp.y);
  ctx.rotate(c.a);
  ctx.scale(sc, sc);
  drawBody(ctx, c, time, hullFlash);
  ctx.restore();
  // бёдра выше корпуса: поверх
  legs.forEach((L, i) => femur(ctx, pr(L.pts[0]), pr(L.pts[1]), c.legs[i], legFlash[i], time, i));
  ctx.restore();

  ctx.save();
  for (const s of c.smoke) {
    ctx.fillStyle = s.hot ? `rgba(40,36,34,${s.a})` : `rgba(78,80,84,${s.a})`;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, TAU);
    ctx.fill();
  }
  // мины-дроны: летят дугой из кормового люка
  for (const d of c.drones) {
    if (d.t < 0) continue;
    const u = Math.min(1, d.t / d.dur);
    const x = d.sx + (d.tx - d.sx) * u;
    const y = d.sy + (d.ty - d.sy) * u - Math.sin(u * Math.PI) * 150;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(d.ty - d.sy, d.tx - d.sx));
    ctx.strokeStyle = "#1b1e22";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-11, -11);
    ctx.lineTo(11, 11);
    ctx.moveTo(-11, 11);
    ctx.lineTo(11, -11);
    ctx.stroke();
    ctx.fillStyle = "rgba(160,170,180,0.35)";
    for (const [rx, ry] of [[-11, -11], [11, 11], [-11, 11], [11, -11]]) {
      ctx.beginPath();
      ctx.arc(rx, ry, 7, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = "#3a4047";
    ctx.strokeStyle = "#0b0c0e";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 7, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = Math.sin(time * 20) > 0 ? "#ff4a3a" : "#5a1410";
    ctx.beginPath();
    ctx.arc(0, 0, 2.8, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  // главный луч: тонкий прицел при заряде, мигает перед выстрелом, потом луч через всю карту
  if (c.phase === 3 && (c.beam === "charge" || c.beam === "lock" || c.beam === "fire")) {
    const o = colProj(colMuzzle(c, 0), c.z + 6, cam);
    const ex = o.x + Math.cos(c.beamAim) * c.beamLen;
    const ey = o.y + Math.sin(c.beamAim) * c.beamLen;
    if (c.beam === "fire") {
      const pulse = 1 + 0.12 * Math.sin(time * 40);
      ctx.globalCompositeOperation = "lighter";
      ctx.lineCap = "round";
      for (const [col, w, al] of [["#ff2442", 46, 0.28], ["#ff4a5a", 20, 0.75], ["#ffffff", 7, 0.95]] as [string, number, number][]) {
        ctx.strokeStyle = col;
        ctx.globalAlpha = al;
        ctx.lineWidth = w * pulse;
        ctx.beginPath();
        ctx.moveTo(o.x, o.y);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      for (const [x, y, r] of [[o.x, o.y, 60], [ex, ey, 80]] as [number, number, number][]) {
        const gg = ctx.createRadialGradient(x, y, 0, x, y, r);
        gg.addColorStop(0, "rgba(255,210,210,0.95)");
        gg.addColorStop(1, "rgba(255,40,60,0)");
        ctx.fillStyle = gg;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fill();
      }
      ctx.globalCompositeOperation = "source-over";
    } else {
      const lock = c.beam === "lock";
      ctx.strokeStyle = `rgba(255,60,80,${lock ? (Math.sin(time * 60) > 0 ? 0.95 : 0.3) : 0.3 + 0.4 * c.glow})`;
      ctx.lineWidth = lock ? 4 : 2;
      ctx.setLineDash(lock ? [] : [16, 10]);
      ctx.beginPath();
      ctx.moveTo(o.x, o.y);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  ctx.restore();
}
