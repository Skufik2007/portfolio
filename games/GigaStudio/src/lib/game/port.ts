// Враги Порта: «Автопушка» (БТР 8x8), «Счетверёнка» (зенитка), «Спарка» (башня с двумя стволами),
// «Береговое орудие» (ствол без башни, опоры). Вид сверху, модели из tank-preview/port-enemies.html в масштабе 1:1.
import type { Tank } from "./types";

const TAU = Math.PI * 2;
const OL = "#101317";
let X: CanvasRenderingContext2D;

export const COASTAL_AIM = 0.7; // «Береговое орудие»: сколько светит линия прицела перед выстрелом

function rr(x: number, y: number, w: number, h: number, r: number) {
  X.beginPath();
  X.roundRect(x, y, w, h, r);
}

function fs(fill: string | CanvasGradient | 0, stroke?: string, lw = 1.5) {
  if (fill) {
    X.fillStyle = fill;
    X.fill();
  }
  if (stroke) {
    X.strokeStyle = stroke;
    X.lineWidth = lw;
    X.stroke();
  }
}

function tracks(w: number, h: number, phase: number) {
  for (const s of [-1, 1]) {
    rr(-w / 2, s * (h / 2) - 6, w, 12, 3);
    fs("#1b1d20", OL);
    X.fillStyle = "rgba(255,255,255,.12)";
    const o = ((phase % 8) + 8) % 8;
    for (let k = o - w / 2; k < w / 2; k += 8) X.fillRect(k, s * (h / 2) - 6, 2, 12);
  }
}

function wheel(x: number, y: number, w: number, h: number, phase: number) {
  X.save();
  X.translate(x, y);
  rr(-w / 2, -h / 2, w, h, 4);
  fs("#1b1d20", OL);
  X.fillStyle = "rgba(255,255,255,.15)";
  const o = ((phase % 6) + 6) % 6;
  for (let k = -w / 2 + o; k < w / 2; k += 6) X.fillRect(k, -h / 2, 1.5, h);
  X.restore();
}

function shadow(rx: number, ry: number) {
  X.fillStyle = "rgba(0,0,0,0.3)";
  X.beginPath();
  X.ellipse(5, 7, rx, ry, 0, 0, TAU);
  X.fill();
}

function flash(t: Tank) {
  if (t.hitFlash <= 0) return;
  X.beginPath();
  X.arc(0, 0, t.radius + 2, 0, TAU);
  X.fillStyle = `rgba(255,255,255,${Math.min(0.6, t.hitFlash * 5)})`;
  X.fill();
}

// откат у того ствола, что выстрелил последним: очередь идёт по стволам по кругу
function recoils(t: Tank, n: number): number[] {
  const out = new Array<number>(n).fill(0);
  out[(t.burst + 1) % n] = Math.min(4, t.recoil);
  return out;
}

// «Автопушка»: восьмиколёсный БТР, клиновидный лоб, маленькая башня с 30-мм пушкой
function autocannon(t: Tank) {
  const ph = t.treadPhase;
  const rec = Math.min(3, t.recoil);
  shadow(44, 24);
  for (const x of [-26, -10, 8, 24]) {
    wheel(x, -17, 12, 8, ph);
    wheel(x, 17, 12, 8, ph);
  }
  X.beginPath();
  X.moveTo(-36, -15);
  X.lineTo(26, -15);
  X.lineTo(38, -6);
  X.lineTo(38, 6);
  X.lineTo(26, 15);
  X.lineTo(-36, 15);
  X.closePath();
  fs("#5e6b4a", OL, 2);
  rr(22, -10, 10, 20, 2);
  fs("#4a5539", OL, 1);
  X.fillStyle = "#14171a";
  X.fillRect(30, -8, 2, 5);
  X.fillRect(30, 3, 2, 5);
  rr(-32, -11, 14, 22, 2);
  fs("#4a5539", OL, 1);
  X.fillStyle = "rgba(0,0,0,.35)";
  for (let k = -30; k < -20; k += 3) X.fillRect(k, -9, 1.5, 18);
  X.save();
  X.rotate(t.turret - t.hull);
  rr(4 - rec, -1.8, 34, 3.6, 1.5);
  fs("#2b3138", OL, 1.2);
  X.fillStyle = "#14171a";
  X.fillRect(34 - rec, -2.8, 5, 5.6);
  rr(-9, -8, 18, 16, 4);
  fs("#768561", OL, 2);
  X.fillStyle = "#3a4534";
  X.fillRect(-6, -10, 4, 3);
  X.fillRect(-6, 7, 4, 3);
  X.restore();
}

// «Счетверёнка»: гусеничная зенитка, четыре ствола на одной установке, радар на корме башни
function quad(t: Tank, time: number) {
  const rec = recoils(t, 4);
  shadow(44, 26);
  tracks(70, 46, t.treadPhase);
  rr(-36, -19, 68, 38, 4);
  fs("#7a6a48", OL, 2);
  X.fillStyle = "#14171a";
  for (let k = -34; k < 30; k += 10) X.fillRect(k, -19, 5, 3);
  rr(-34, -14, 16, 28, 2);
  fs("#5a4e34", OL, 1);
  X.save();
  X.translate(4, 0);
  X.rotate(t.turret - t.hull);
  [-7.5, -2.5, 2.5, 7.5].forEach((y, i) => {
    rr(6 - rec[i], y - 1.5, 34, 3, 1);
    fs("#2b3138", OL, 1);
    X.fillStyle = "#c9a227";
    X.fillRect(36 - rec[i], y - 1.5, 3, 3);
  });
  rr(-14, -14, 26, 28, 4);
  fs("#5a646e", OL, 2);
  rr(-10, -10, 8, 20, 2);
  fs("#3a434c", OL, 1);
  X.save();
  X.translate(-16, 0);
  X.rotate(time * 3);
  X.fillStyle = "#c9ced3";
  X.strokeStyle = OL;
  X.lineWidth = 1;
  X.fillRect(-1.5, -8, 3, 16);
  X.strokeRect(-1.5, -8, 3, 16);
  X.restore();
  X.restore();
}

// «Спарка»: тяжёлый гусеничный корпус, большая башня с двумя длинными стволами
function twin(t: Tank) {
  const rec = recoils(t, 2).map((r) => r * 2);
  shadow(46, 30);
  tracks(76, 50, t.treadPhase);
  X.beginPath();
  X.moveTo(-38, -22);
  X.lineTo(26, -22);
  X.lineTo(36, -12);
  X.lineTo(36, 12);
  X.lineTo(26, 22);
  X.lineTo(-38, 22);
  X.closePath();
  fs("#566472", OL, 2);
  X.fillStyle = "rgba(0,0,0,.35)";
  for (let k = -34; k < -14; k += 4) X.fillRect(k, -16, 2, 32);
  X.save();
  X.translate(-2, 0);
  X.rotate(t.turret - t.hull);
  [-6, 6].forEach((y, i) => {
    rr(8 - rec[i], y - 2.5, 52, 5, 2);
    fs("#3e474f", OL, 1.5);
    rr(56 - rec[i], y - 3.5, 6, 7, 1.5);
    fs("#22272c", OL, 1);
  });
  X.beginPath();
  X.moveTo(-18, -16);
  X.lineTo(10, -16);
  X.lineTo(20, -8);
  X.lineTo(20, 8);
  X.lineTo(10, 16);
  X.lineTo(-18, 16);
  X.closePath();
  fs("#6b7a88", OL, 2);
  X.beginPath();
  X.arc(-6, -6, 4, 0, TAU);
  fs("#4a5560", OL, 1);
  X.fillStyle = "#c9a227";
  X.fillRect(-16, 10, 10, 3);
  X.restore();
}

// «Береговое орудие»: открытая рубка с ящиками снарядов, длинный корабельный ствол без башни, выносные опоры на корме
function coastal(t: Tank, dep: number) {
  const rec = Math.min(10, t.recoil);
  shadow(46, 28);
  for (const s of [-1, 1]) {
    X.save();
    X.translate(-26, s * 22);
    X.strokeStyle = "#2b3138";
    X.lineWidth = 4;
    X.beginPath();
    X.moveTo(0, 0);
    X.lineTo(-6 * dep, s * 12 * dep);
    X.stroke();
    rr(-6 * dep - 5, s * 12 * dep - 3, 10, 6, 2);
    fs("#c9a227", OL, 1);
    X.restore();
  }
  tracks(76, 46, t.treadPhase);
  rr(-38, -20, 70, 40, 4);
  fs("#6b6f5a", OL, 2);
  rr(-30, -16, 34, 32, 3);
  fs("#3a3d34", OL, 1.5);
  rr(-27, -13, 28, 26, 2);
  fs("#23261f");
  X.fillStyle = "#c9a227";
  for (let k = 0; k < 4; k++) {
    X.fillRect(-25 + k * 6, -11, 4, 6);
    X.fillRect(-25 + k * 6, 5, 4, 6);
  }
  rr(2, -14, 10, 28, 2);
  fs("#5a5e4a", OL, 1.5);
  rr(8 - rec, -3.5, 62, 7, 2);
  fs("#4a4d40", OL, 1.5);
  rr(8 - rec, -5, 16, 10, 2);
  fs("#3e4136", OL, 1.5);
  rr(66 - rec, -5.5, 8, 11, 2);
  fs("#2b2d26", OL, 1.5);
}

// линия прицела «Берегового орудия»: красный пунктир от дульного среза, мигает чаще к выстрелу
function coastalAim(t: Tank, time: number, aimTime: number) {
  const k = 1 - Math.max(0, t.zt ?? 0) / aimTime;
  X.save();
  X.translate(t.x, t.y);
  X.rotate(t.hull);
  X.setLineDash([12, 8]);
  X.lineDashOffset = -time * 120;
  X.strokeStyle = `rgba(255,60,40,${0.35 + 0.45 * Math.abs(Math.sin(time * (10 + 20 * k)))})`;
  X.lineWidth = 2 + 2 * k;
  X.beginPath();
  X.moveTo(74, 0);
  X.lineTo(t.attackRange, 0);
  X.stroke();
  X.setLineDash([]);
  X.restore();
}

export function isPortEnemy(t: Tank): boolean {
  return t.kind === "autocannon" || t.kind === "quad" || t.kind === "twin" || t.kind === "coastal";
}

export function drawPortEnemy(ctx: CanvasRenderingContext2D, t: Tank, time: number) {
  const aimTime = COASTAL_AIM;
  X = ctx;
  const aiming = t.kind === "coastal" && t.zs === "aim";
  if (aiming) coastalAim(t, time, aimTime);
  X.save();
  X.translate(t.x, t.y);
  X.rotate(t.hull);
  if (t.kind === "autocannon") autocannon(t);
  else if (t.kind === "quad") quad(t, time);
  else if (t.kind === "twin") twin(t);
  else {
    // опоры выдвигаются за 0,2 с прицеливания и убираются за 0,5 с после выстрела
    const dep = aiming
      ? Math.min(1, (aimTime - (t.zt ?? 0)) / 0.2)
      : Math.max(0, Math.min(1, (t.reload - (t.reloadTime - 0.5)) / 0.5));
    coastal(t, dep);
  }
  flash(t);
  X.restore();
}
