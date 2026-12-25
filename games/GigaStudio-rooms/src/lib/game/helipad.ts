// Вертодром, арена вертолёта: стальная площадка с бегущими огнями, вышка с радаром, сбитый транспортник, цистерны.
import { mulberry32, PIT, type PitScene, type Prop } from "./rooms";
import { blot, bolt, box, canvas, chevron, disc, hazard, INK, K, oct, path, pick, spot, TAU, tread, type G, type Rnd } from "./scenekit";
import type { Obstacle, Vec } from "./types";

const HALF = Math.PI / 8;
const APO = Math.cos(HALF); // апофема восьмиугольника радиуса 1
const PAINT = "#eee5ca";
const GOLD = "#ebb02b";

// ---------- поле ----------

// огни по краю площадки: по три на сторону, подряд по кругу
function padLamps(s: PitScene): Vec[] {
  const r = PIT.pad - 34;
  return Array.from({ length: 24 }, (_, i) => {
    const a = (Math.floor(i / 3) / 8) * TAU - Math.PI / 2;
    const k = (((i % 3) - 1) / 3) * 2 * r * Math.sin(HALF);
    return { x: s.hub.x + Math.cos(a) * r * APO - Math.sin(a) * k, y: s.hub.y + Math.sin(a) * r * APO + Math.cos(a) * k };
  });
}

// огни дорожек от ворот к площадке: пары, ближние к площадке первыми
function laneLamps(s: PitScene): Vec[] {
  const out: Vec[] = [];
  const edge = PIT.pad * APO + 34;
  for (const [from, to, d] of [[s.hub.y + edge, s.h - PIT.bottom - 120, 1], [s.hub.y - edge, PIT.top + 140, -1]]) {
    for (let y = from; d > 0 ? y < to : y > to; y += d * 58) for (const x of [-58, 58]) out.push({ x: s.hub.x + x, y });
  }
  return out;
}

export function bakePad(g: G, s: PitScene, rnd: Rnd) {
  const { x, y } = s.hub;
  const R = PIT.pad;
  // винт сдул песок: полосы лучами от площадки
  g.lineCap = "round";
  for (let i = 0; i < 300; i++) {
    const a = rnd() * TAU;
    const d = R + 4 + rnd() * rnd() * 330;
    const l = 16 + rnd() * 80;
    g.strokeStyle = `rgba(${pick(["206,184,134", "188,164,112", "50,48,36"], rnd())},${0.08 + rnd() * 0.17})`;
    g.lineWidth = 2 + rnd() * 6;
    g.beginPath();
    g.moveTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
    g.lineTo(x + Math.cos(a) * (d + l), y + Math.sin(a) * (d + l));
    g.stroke();
  }
  // дорожка с осевой линией
  for (const [a, b] of [[y + R * APO, s.h - PIT.bottom - 96], [PIT.top + 112, y - R * APO]]) {
    g.fillStyle = "rgba(28,30,23,0.34)";
    g.fillRect(x - 74, a, 148, b - a);
    g.fillStyle = "rgba(235,176,43,0.8)";
    for (const m of [-74, 69]) g.fillRect(x + m, a, 5, b - a);
    for (let q = a + 14; q < b - 26; q += 54) g.fillRect(x - 4, q, 8, 30);
  }

  // настил приподнят: тень, чёрный борт, жёлто-чёрная кромка
  g.fillStyle = "rgba(12,11,5,0.5)";
  oct(g, x + 13, y + 17, R + 7);
  g.fill();
  g.fillStyle = "#1a1b14";
  oct(g, x, y, R + 6);
  g.fill();
  g.save();
  oct(g, x, y, R);
  g.clip();
  const side = 2 * R * Math.sin(HALF);
  for (let i = 0; i < 8; i++) {
    g.save();
    g.translate(x, y);
    g.rotate((i / 8) * TAU);
    hazard(g, -side / 2, -R * APO + 2, side, 18, 13);
    g.fillStyle = "rgba(255,255,255,0.2)";
    g.fillRect(-side / 2, -R * APO + 1, side, 2);
    g.restore();
  }
  g.restore();
  g.fillStyle = "#1a1b14";
  oct(g, x, y, R - 22);
  g.fill();
  g.save();
  oct(g, x, y, R - 26);
  g.clip();
  // стальные листы
  const P = 88;
  for (let j = -3; j < 3; j++) {
    for (let i = -3; i < 3; i++) {
      const [px, py] = [x + i * P, y + j * P];
      g.fillStyle = pick(["#4b534a", "#525a50", "#464e46", "#565e53"], rnd());
      g.fillRect(px, py, P, P);
      g.fillStyle = "rgba(255,255,255,0.12)";
      g.fillRect(px, py, P, 2);
      g.fillRect(px, py, 2, P);
      g.fillStyle = "rgba(0,0,0,0.42)";
      g.fillRect(px, py + P - 2.5, P, 2.5);
      g.fillRect(px + P - 2.5, py, 2.5, P);
      for (const [a, b] of [[10, 10], [P - 10, 10], [10, P - 10], [P - 10, P - 10]]) bolt(g, px + a, py + b, 2.4);
    }
  }
  tread(g, x - R, y - R, R * 2, R * 2);
  for (let i = 0; i < 26; i++) spot(g, pick(["30,30,22", "112,84,48", "16,16,12"], rnd()), x + (rnd() - 0.5) * R * 1.8, y + (rnd() - 0.5) * R * 1.8, 20 + rnd() * 54, 14 + rnd() * 40, 0.3);
  g.restore();

  marking(g, x, y, rnd);
  // копоть от турбин и масло в середине
  spot(g, "10,10,7", x, y + 6, 120, 84, 0.55);
  for (let i = 0; i < 7; i++) {
    g.fillStyle = "rgba(10,10,8,0.5)";
    blot(g, x + (rnd() - 0.5) * 210, y + (rnd() - 0.5) * 190, 5 + rnd() * 13, rnd, 0.4);
    g.fill();
  }
  // проушины для растяжек
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const [px, py] = [x + a * 112, y + b * 112];
    box(g, px - 10, py - 10, 20, 20, 4, "#30362a", INK);
    g.strokeStyle = "#b4bc9e";
    g.lineWidth = 3.5;
    g.beginPath();
    g.arc(px, py, 5.4, 0, TAU);
    g.stroke();
  }
  for (const q of [...padLamps(s), ...laneLamps(s)]) lampBase(g, q.x, q.y);
}

function lampBase(g: G, x: number, y: number) {
  disc(g, x + 1.5, y + 2.5, 9, "rgba(0,0,0,0.5)");
  disc(g, x, y, 8.5, "#20231a");
  disc(g, x, y, 6.6, "#8b947a");
  disc(g, x, y, 4.6, "#5a3514");
}

// краска площадки на своём холсте: потёртости стирают её, а не сталь
function marking(g: G, x: number, y: number, rnd: Rnd) {
  const R = PIT.pad;
  const made = canvas(R * 2 * K, R * 2 * K);
  if (!made) return;
  const p = made.g;
  p.scale(K, K);
  p.translate(R, R);
  p.strokeStyle = PAINT;
  p.lineWidth = 11;
  p.beginPath();
  p.arc(0, 0, R * 0.66, 0, TAU);
  p.stroke();
  p.strokeStyle = GOLD;
  p.lineWidth = 5;
  oct(p, 0, 0, R - 52);
  p.stroke();
  p.fillStyle = PAINT;
  const h = R * 0.36;
  for (const m of [-1, 1]) p.fillRect(m * R * 0.24 - 15, -h, 30, h * 2);
  p.fillRect(-R * 0.24, -14, R * 0.48, 28);
  // шевроны с четырёх сторон остриём к середине
  p.fillStyle = GOLD;
  for (let i = 0; i < 4; i++) {
    p.save();
    p.rotate((i / 4) * TAU);
    for (const d of [0, 21]) chevron(p, 0, R * 0.66 - 32 + d - 5, 21, 9);
    p.restore();
  }
  p.font = '900 34px "Arial Black", Arial, sans-serif';
  p.textAlign = "center";
  p.textBaseline = "middle";
  p.fillText("05", 0, R * 0.22);
  p.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 420; i++) {
    blot(p, (rnd() - 0.5) * R * 2, (rnd() - 0.5) * R * 2, 0.8 + rnd() * rnd() * 7, rnd, 0.4);
    p.fill();
  }
  p.strokeStyle = "#000";
  for (let i = 0; i < 46; i++) {
    const [a, b, t, l] = [(rnd() - 0.5) * R * 2, (rnd() - 0.5) * R * 2, rnd() * TAU, 24 + rnd() * 70];
    p.lineWidth = 0.8 + rnd() * 3;
    p.beginPath();
    p.moveTo(a, b);
    p.lineTo(a + Math.cos(t) * l, b + Math.sin(t) * l);
    p.stroke();
  }
  g.globalAlpha = 0.9;
  g.drawImage(made.c, x - R, y - R, R * 2, R * 2);
  g.globalAlpha = 1;
}

// ---------- вышка ----------

export function paintTower(g: G, o: Obstacle, _stage: number, rnd: Rnd) {
  const { w, h } = o;
  const c = w / 2;
  g.fillStyle = "rgba(12,10,5,0.5)";
  path(g, [w, 5, w + 17, 20, w + 17, h + 17, 18, h + 17, 0, h]);
  g.fill();
  // цоколь с полосой по кромке
  box(g, 0, 0, w, h, 5, "#3a4232", INK, 3);
  box(g, 5, 5, w - 10, h - 10, 4, "#525c48");
  tread(g, 6, 6, w - 12, h - 12);
  for (const [a, b, lw, lh] of [[4, 4, w - 8, 8], [4, h - 12, w - 8, 8], [4, 12, 8, h - 24], [w - 12, 12, 8, h - 24]]) hazard(g, a, b, lw, lh, 9);
  // по углам ящики аппаратуры, вентилятор, лестница
  box(g, 18, 18, 26, 22, 3, "#6d7760", INK, 1.5);
  for (const a of [23, 29, 35]) g.fillRect(a, 21, 2, 16);
  box(g, w - 44, 18, 27, 27, 3, "#434b38", INK, 1.5);
  disc(g, w - 30.5, 31.5, 10, "#171a12");
  g.strokeStyle = "#8f987c";
  g.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.moveTo(w - 30.5, 31.5);
    g.lineTo(w - 30.5 + Math.cos(i * 1.57 + 0.4) * 9, 31.5 + Math.sin(i * 1.57 + 0.4) * 9);
    g.stroke();
  }
  box(g, 18, h - 43, 24, 25, 2, "#23261c", INK, 1.5);
  g.fillStyle = "#8f987c";
  for (let a = h - 40; a < h - 20; a += 5) g.fillRect(20, a, 20, 2);
  box(g, w - 42, h - 40, 24, 21, 2, "#7a5a24", INK, 1.5);
  hazard(g, w - 40, h - 26, 20, 5, 4);
  // стеклянный фонарь: внутри горит свет
  g.fillStyle = "rgba(8,8,4,0.45)";
  oct(g, c + 7, c + 9, 68);
  g.fill();
  g.fillStyle = "#1d2018";
  oct(g, c, c, 68);
  g.fill();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + HALF;
    const b = a + TAU / 8;
    const at = (r: number, t: number, k: number) => [c + Math.cos(t) * r + (Math.cos(b) - Math.cos(a)) * k, c + Math.sin(t) * r + (Math.sin(b) - Math.sin(a)) * k];
    const q = g.createLinearGradient(c + Math.cos(a + HALF) * 64, c + Math.sin(a + HALF) * 64, c + Math.cos(a + HALF) * 48, c + Math.sin(a + HALF) * 48);
    q.addColorStop(0, "#fff0bd");
    q.addColorStop(1, i > 1 && i < 6 ? "#e59a34" : "#c07a22");
    g.fillStyle = q;
    path(g, [...at(64, a, 3), ...at(64, b, -3), ...at(50, b, -2), ...at(50, a, 2)]);
    g.fill();
    g.fillStyle = "rgba(255,255,255,0.4)";
    path(g, [...at(64, a, 8), ...at(64, a, 15), ...at(50, a, 10), ...at(50, a, 5)]);
    g.fill();
  }
  // крыша
  g.fillStyle = "#2a2e23";
  oct(g, c, c, 51);
  g.fill();
  g.fillStyle = "#68735a";
  oct(g, c, c, 47);
  g.fill();
  g.save();
  g.clip();
  tread(g, c - 50, c - 50, 100, 100);
  for (let i = 0; i < 12; i++) spot(g, pick(["40,38,26", "150,156,126"], rnd()), c + (rnd() - 0.5) * 90, c + (rnd() - 0.5) * 90, 10 + rnd() * 18, 8 + rnd() * 14, 0.4);
  g.restore();
  for (let i = 0; i < 8; i++) bolt(g, c + Math.cos(i * 0.785) * 40, c + Math.sin(i * 0.785) * 40, 2.4);
  disc(g, c, c, 21, "#23271c");
  disc(g, c, c, 17, "#4b5441");
}

// антенна радара кружит над крышей
export function drawRadar(ctx: G, x: number, y: number, time: number) {
  const a = time * 1.25;
  for (const pass of [0, 1]) {
    ctx.save();
    ctx.translate(x + (pass ? 0 : 9), y + (pass ? 0 : 12));
    ctx.rotate(a);
    const dish = () => {
      ctx.beginPath();
      ctx.moveTo(-50, -13);
      ctx.quadraticCurveTo(0, 15, 50, -13);
      ctx.lineTo(50, -3);
      ctx.quadraticCurveTo(0, 27, -50, -3);
      ctx.closePath();
    };
    if (!pass) {
      ctx.fillStyle = "rgba(8,8,4,0.4)";
      dish();
      ctx.fill();
      ctx.restore();
      continue;
    }
    ctx.strokeStyle = "#23261c";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-18, 6);
    ctx.lineTo(0, -30);
    ctx.lineTo(18, 6);
    ctx.stroke();
    box(ctx, -7, -37, 14, 11, 3, "#d9971f", INK, 2);
    ctx.fillStyle = "#e6dcc0";
    dish();
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = "#d06a24";
    for (const d of [-44, -16, 12, 40]) ctx.fillRect(d - 6, -20, 14, 50);
    ctx.restore();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    dish();
    ctx.stroke();
    disc(ctx, 0, 4, 8, "#2c3024");
    ctx.restore();
  }
}

// ---------- сбитый транспортник ----------

const Z = 2;
const HULK = [-176, -112, 176, 118] as const; // корпус с крыльями на полу
const BLADES = [-170, -176, 206, 180] as const; // лопасти над полом
const hulkArt = new WeakMap<Prop[], { base: HTMLCanvasElement; blades: HTMLCanvasElement }>();

export function drawHulk(ctx: G, s: PitScene, part: "base" | "blades") {
  if (!s.hulk) return;
  let art = hulkArt.get(s.props);
  if (!art) {
    const make = ([x0, y0, x1, y1]: readonly number[], draw: (g: G) => void) => {
      const made = canvas((x1 - x0) * Z, (y1 - y0) * Z);
      if (!made) return null;
      made.g.scale(Z, Z);
      made.g.translate(-x0, -y0);
      draw(made.g);
      return made.c;
    };
    const base = make(HULK, (g) => paintHulk(g, mulberry32(s.seed ^ 0x2f7)));
    const blades = make(BLADES, paintBlades);
    if (!base || !blades) return;
    art = { base, blades };
    hulkArt.set(s.props, art);
  }
  const [x0, y0, x1, y1] = part === "base" ? HULK : BLADES;
  ctx.save();
  ctx.translate(s.hulk.x, s.hulk.y + s.y);
  ctx.scale(s.hulk.dir, 1);
  ctx.drawImage(art[part], x0, y0, x1 - x0, y1 - y0);
  ctx.restore();
}

// корпус смотрит вправо; середина картинки: середина трёх клеток
function paintHulk(g: G, rnd: Rnd) {
  spot(g, "12,10,6", 20, 12, 176, 112, 0.75);
  spot(g, "12,10,6", -90, 6, 90, 60, 0.6);
  const body = [-58, -22, -42, -30, 84, -32, 116, -24, 136, -8, 140, 0, 136, 8, 116, 24, 84, 32, -42, 30, -58, 22];
  g.save();
  g.translate(10, 14);
  g.fillStyle = "rgba(8,7,3,0.5)";
  path(g, body);
  g.fill();
  g.fillRect(8, -73, 52, 146);
  g.fillRect(-144, -11, 92, 22);
  g.restore();
  // хвостовая балка с надломом и оперением
  g.fillStyle = "#4b5341";
  g.strokeStyle = INK;
  g.lineWidth = 2.5;
  path(g, [-50, -15, -98, -10, -104, -2, -98, 3, -104, 11, -50, 15]);
  g.fill();
  g.stroke();
  g.save();
  g.translate(-122, 3);
  g.rotate(0.16);
  path(g, [20, -9, 12, -2, 19, 4, 14, 10, -20, 7, -24, 0, -20, -7]);
  g.fill();
  g.stroke();
  box(g, -20, -26, 12, 52, 3, "#6a745a", INK, 2);
  hazard(g, -20, -26, 12, 9, 5);
  hazard(g, -20, 17, 12, 9, 5);
  disc(g, -14, 0, 4, "#1b1d15");
  g.restore();
  // крылья: подвески пустые, левое пробито
  box(g, 10, -73, 46, 146, 5, "#586248", INK, 2.5);
  for (const m of [-1, 1]) {
    hazard(g, 12, m * 66 - 5, 42, 10, 8);
    box(g, 2, m * 49 - 8, 62, 16, 5, "#343a2c", INK, 2);
    for (const d of [-4, 4]) disc(g, 60, m * 49 + d, 2.8, "#0e0f0a");
  }
  // фюзеляж
  const q = g.createLinearGradient(0, -32, 0, 32);
  q.addColorStop(0, "#7e8a69");
  q.addColorStop(0.45, "#5f694f");
  q.addColorStop(1, "#3a4131");
  g.fillStyle = q;
  path(g, body);
  g.fill();
  g.stroke();
  g.save();
  path(g, body);
  g.clip();
  g.fillStyle = "rgba(12,13,8,0.5)";
  for (const a of [-30, -4, 70, 96]) g.fillRect(a, -34, 2, 68);
  g.fillStyle = "rgba(235,176,43,0.85)";
  g.fillRect(76, -34, 9, 68);
  // гарь и пробоины
  for (let i = 0; i < 10; i++) spot(g, pick(["14,11,8", "74,40,20"], rnd()), -40 + rnd() * 120, (rnd() - 0.5) * 54, 14 + rnd() * 26, 10 + rnd() * 18, 0.7);
  g.fillStyle = "#0f0c08";
  for (const [a, b, r] of [[-24, 8, 14], [22, -13, 11], [56, 15, 8]]) {
    blot(g, a, b, r, rnd, 0.42);
    g.fill();
  }
  g.restore();
  // кабина: переплёт цел, стекло выбито
  g.fillStyle = "#1b2422";
  path(g, [98, -18, 118, -15, 132, -5, 132, 5, 118, 15, 98, 18]);
  g.fill();
  g.stroke();
  g.fillStyle = "rgba(170,214,204,0.6)";
  path(g, [101, -15, 112, -14, 106, -4]);
  g.fill();
  path(g, [120, 4, 130, 4, 118, 12]);
  g.fill();
  g.strokeStyle = "#7e8a69";
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(115, -15);
  g.lineTo(115, 15);
  g.moveTo(98, 0);
  g.lineTo(132, 0);
  g.stroke();
  // турбины и втулка винта
  for (const m of [-1, 1]) box(g, -6, m * 15 - 8, 44, 16, 6, "#444c3a", INK, 2);
  disc(g, 17, 0, 15, "#1b1d15");
  disc(g, 17, 0, 11, "#59624d");
  // листы обшивки вокруг
  for (let i = 0; i < 16; i++) {
    const a = rnd() * TAU;
    const d = 74 + rnd() * 74;
    g.save();
    g.translate(Math.cos(a) * d + 10, Math.sin(a) * d * 0.62);
    g.rotate(rnd() * TAU);
    const [w, h] = [7 + rnd() * 15, 5 + rnd() * 8];
    g.fillStyle = "rgba(0,0,0,0.4)";
    g.fillRect(-w / 2 + 2, -h / 2 + 3, w, h);
    g.fillStyle = pick(["#5f694f", "#3f4635", "#7e8a69", "#8a4a26"], rnd());
    g.fillRect(-w / 2, -h / 2, w, h);
    g.restore();
  }
}

// лопасти: две обломаны, остальные свисают над полом
function paintBlades(g: G) {
  for (const [a, l, cut] of [[0.36, 178, 0], [1.68, 74, 1], [2.86, 172, 0], [4.02, 160, 0], [5.42, 96, 1]]) {
    for (const pass of [0, 1]) {
      g.save();
      g.translate(17 + (pass ? 0 : 9), pass ? 0 : 13);
      g.rotate(a);
      g.fillStyle = pass ? "#2b2f24" : "rgba(8,7,3,0.42)";
      path(g, cut ? [10, -5, l, -7, l - 9, -1, l + 3, 2, l - 5, 7, 10, 5] : [10, -5, l - 6, -7, l, 0, l - 6, 7, 10, 5]);
      g.fill();
      if (pass) {
        g.strokeStyle = "#11120c";
        g.lineWidth = 1.6;
        g.stroke();
        g.fillStyle = "rgba(255,255,255,0.13)";
        g.fillRect(16, -4.5, l - 30, 2);
        if (!cut) {
          g.fillStyle = "#e0a126";
          g.fillRect(l - 26, -6.4, 13, 12.8);
        }
      }
      g.restore();
    }
  }
  disc(g, 17, 0, 10, "#3a4131");
  disc(g, 17, 0, 5.5, "#8f987c");
}

// ---------- цистерна ----------

export function paintFuel(g: G, o: Obstacle, stage: number, rnd: Rnd) {
  const { w, h } = o;
  const m = h / 2;
  g.fillStyle = "rgba(12,10,5,0.45)";
  g.beginPath();
  g.roundRect(12, 15, w, h, 26);
  g.fill();
  // рама и ложементы
  box(g, 14, 0, w - 28, h, 4, "#25271d", INK, 2);
  for (const a of [26, w - 40]) hazard(g, a, 0, 14, h, 7);
  // бак
  const q = g.createLinearGradient(0, 5, 0, h - 5);
  q.addColorStop(0, "#a83a1e");
  q.addColorStop(0.24, "#f07a45");
  q.addColorStop(0.5, "#cc4a27");
  q.addColorStop(1, "#651f10");
  box(g, 2, 6, w - 4, h - 12, 24, q, "#250d06", 3);
  g.save();
  g.beginPath();
  g.roundRect(2, 6, w - 4, h - 12, 24);
  g.clip();
  // белый пояс с огнём
  const v = g.createLinearGradient(0, 5, 0, h - 5);
  v.addColorStop(0, "#b9ae93");
  v.addColorStop(0.24, "#fff6dc");
  v.addColorStop(0.5, "#e2d8bd");
  v.addColorStop(1, "#7a705a");
  g.fillStyle = v;
  g.fillRect(w / 2 - 25, 0, 50, h);
  for (let i = 0; i < 12; i++) spot(g, pick(["60,24,12", "30,20,12"], rnd()), rnd() * w, h * (0.5 + rnd() * 0.5), 8 + rnd() * 18, 5 + rnd() * 9, 0.35);
  g.restore();
  for (const a of [w / 2 - 28, w / 2 + 25, 19, w - 22]) {
    g.fillStyle = "rgba(24,10,5,0.75)";
    g.fillRect(a, 6, 3.4, h - 12);
  }
  g.save();
  g.translate(w / 2, m + 2);
  g.fillStyle = "#1c150c";
  g.beginPath();
  g.moveTo(1, -21);
  g.bezierCurveTo(4, -10, 16, -6, 13, 7);
  g.bezierCurveTo(11, 17, -11, 17, -13, 6);
  g.bezierCurveTo(-14, -2, -8, -5, -7, -11);
  g.bezierCurveTo(-3, -9, -2, -7, -2, -5);
  g.bezierCurveTo(1, -9, 1, -15, 1, -21);
  g.fill();
  g.fillStyle = "#f0a02e";
  g.beginPath();
  g.moveTo(1, -3);
  g.bezierCurveTo(7, 3, 7, 11, 0, 12);
  g.bezierCurveTo(-8, 11, -6, 4, 1, -3);
  g.fill();
  g.restore();
  // горловины и вентиль
  for (const a of [44, w - 44]) {
    disc(g, a, m - 6, 10, "#26120a");
    disc(g, a, m - 6, 7.5, "#d9971f");
    disc(g, a, m - 6, 3, "#5a3a10");
  }
  for (let i = 0; i < stage * 3; i++) {
    const [a, b, r] = [w * (0.12 + rnd() * 0.76), h * (0.25 + rnd() * 0.5), 5 + rnd() * 6];
    spot(g, "12,8,5", a, b, r * 2.4, r * 2.2, 0.85);
    g.fillStyle = "#120c07";
    blot(g, a, b, r, rnd, 0.4);
    g.fill();
    spot(g, "255,140,40", a, b, r * 1.2, r, 0.8);
  }
}

// ---------- живое ----------

export function drawPadAir(ctx: G, s: PitScene, time: number) {
  const Y = s.y;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  // по краю бегут три огня, на взлёте площадка моргает вся
  const b = s.boss;
  const hot = !!b && b.t > 0 && b.t < 3.2;
  padLamps(s).forEach((q, i) => {
    const run = 1 - ((((time * 7 - i) % 8) + 8) % 8) / 5;
    const a = hot ? 0.45 + 0.55 * Math.max(0, Math.sin(time * 15)) : Math.max(0.28, run);
    spot(ctx, hot ? "255,96,40" : "255,190,92", q.x, q.y + Y, 15 + a * 13, 15 + a * 13, a);
  });
  laneLamps(s).forEach((q, i) => {
    const a = Math.max(0.22, 1 - ((((time * 6 + Math.floor(i / 2)) % 6) + 6) % 6) / 3);
    spot(ctx, "150,255,150", q.x, q.y + Y, 12 + a * 9, 12 + a * 9, a * 0.85);
  });
  ctx.restore();
}

// ветровой конус на стене: показывает, куда дует
export function drawSock(ctx: G, x: number, y: number, time: number, dir: number) {
  const n = 6;
  const at = (i: number) => {
    const a = 0.34 + Math.sin(time * 2.1 - i * 0.5) * 0.12;
    return [x + dir * Math.cos(a) * i * 13, y + Math.sin(a) * i * 13 + Math.sin(time * 5 - i) * i * 0.5];
  };
  for (const pass of [0, 1]) {
    for (let i = 0; i < n; i++) {
      const [ax, ay] = at(i);
      const [bx, by] = at(i + 1);
      const [ra, rb] = [13 - i * 1.25, 13 - (i + 1) * 1.25];
      const o = pass ? 0 : 10;
      ctx.fillStyle = pass ? (i % 2 ? "#efe6cc" : "#e2701f") : "rgba(8,8,4,0.4)";
      path(ctx, [ax + o, ay - ra + o, bx + o, by - rb + o, bx + o, by + rb + o, ax + o, ay + ra + o]);
      ctx.fill();
      if (!pass) continue;
      ctx.fillStyle = "rgba(20,12,4,0.22)";
      path(ctx, [ax, ay + ra * 0.2, bx, by + rb * 0.2, bx, by + rb, ax, ay + ra]);
      ctx.fill();
    }
  }
  disc(ctx, x, y, 7, "#2b2f24");
  disc(ctx, x, y, 4, "#aab394");
}
