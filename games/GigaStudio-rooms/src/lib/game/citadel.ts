// Броня «Цитадели»: крепость на гусеницах, по бортам и башне зубцы, отвал в полоску, золотая кромка.
// Свои единицы: 84 на радиус босса, нос смотрит вправо. Корпус и башня рисуются по одному разу,
// живое (гусеницы, стволы, огонь) накладывает render.ts.
import { mulberry32 } from "./rooms";
import { blot, bolt, box, canvas, disc, emblem, GOLD, path, pick, spot, TAU, tread, type G } from "./scenekit";

const Z = 4; // точек холста на единицу
const LINE = "#160c0d";
export const HULL_BOX = { x: -106, y: -94, w: 250, h: 188 };
export const TURRET_BOX = { x: -48, y: -48, w: 104, h: 96 };

let hull: HTMLCanvasElement | null | undefined;
let turret: HTMLCanvasElement | null | undefined;

function art(q: { x: number; y: number; w: number; h: number }, draw: (g: G) => void): HTMLCanvasElement | null {
  const made = canvas(q.w * Z, q.h * Z);
  if (!made) return null;
  made.g.scale(Z, Z);
  made.g.translate(-q.x, -q.y);
  draw(made.g);
  return made.c;
}
export const citadelHull = () => (hull === undefined ? (hull = art(HULL_BOX, paintHull)) : hull);
export const citadelTurret = () => (turret === undefined ? (turret = art(TURRET_BOX, paintTurret)) : turret);

const octo = (g: G, a: number, b: number, k: number) => path(g, [-a + k, -b, a - k, -b, a, -b + k, a, b - k, a - k, b, -a + k, b, -a, b - k, -a, -b + k]);

// крепостной зубец
function merlon(g: G, x: number, y: number, w: number, h: number, a = 0) {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.fillStyle = "rgba(0,0,0,0.5)";
  g.fillRect(-w / 2 + 0.8, -h / 2 + 1, w, h);
  box(g, -w / 2, -h / 2, w, h, 1, "#7d776b", LINE, 1);
  box(g, -w / 2 + 1.3, -h / 2 + 1.3, w - 2.6, h - 2.6, 0.6, "#a39c8c");
  g.restore();
}

function paintHull(g: G) {
  const rnd = mulberry32(1515);
  const [a, b] = [95, 58];
  // борта закрывают гусеницы сверху
  for (const m of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const x = -92 + i * 37.4;
      box(g, x, m * 82 - 4.5, 34, 9, 1.6, "#5b574e", LINE, 1.4);
      g.fillStyle = "rgba(255,244,214,0.2)";
      g.fillRect(x + 1.4, m * 82 - 3.6, 31, 1.2);
      for (const d of [4, 30]) bolt(g, x + d, m * 82 + 0.4, 1.3);
    }
  }
  // корпус
  const q = g.createLinearGradient(0, -b, 0, b);
  q.addColorStop(0, "#4a2022");
  q.addColorStop(0.5, "#74383a");
  q.addColorStop(1, "#4a2022");
  octo(g, a, b, 22);
  g.fillStyle = q;
  g.fill();
  g.strokeStyle = LINE;
  g.lineWidth = 3;
  g.stroke();
  octo(g, a - 10, b - 10, 17);
  g.strokeStyle = "rgba(0,0,0,0.55)";
  g.lineWidth = 3.4;
  g.stroke();
  g.strokeStyle = GOLD;
  g.lineWidth = 1.7;
  g.stroke();
  // листы и заклёпки палубы
  g.save();
  octo(g, a - 12, b - 12, 16);
  g.clip();
  tread(g, -a, -b, 58, b * 2);
  g.fillStyle = "rgba(0,0,0,0.4)";
  for (const x of [-60, -37, 46, 78]) g.fillRect(x, -b, 1.2, b * 2);
  for (const y of [-31, 30]) g.fillRect(-60, y, 138, 1.2);
  for (let i = 0; i < 26; i++) {
    g.fillStyle = pick(["rgba(20,8,8,0.4)", "rgba(226,190,150,0.16)", "rgba(20,8,8,0.3)"], rnd());
    blot(g, (rnd() - 0.5) * 180, (rnd() - 0.5) * 100, 0.8 + rnd() * 2.6, rnd, 0.5);
    g.fill();
  }
  g.restore();
  // зубцы по кромке
  for (const m of [-1, 1]) {
    for (let i = 0; i < 10; i++) merlon(g, -66 + i * 14.6, m * (b - 4), 9, 7.5);
    for (const n of [-1, 1]) merlon(g, n * (a - 12.5), m * (b - 12.5), 9, 7.5, (n * m * Math.PI) / -4);
  }
  for (const y of [-29, -14.5, 0, 14.5, 29]) for (const n of [-1, 1]) merlon(g, n * (a - 4), y, 7.5, 9);
  // решётка двигателя и вытяжки
  box(g, -89, -46, 26, 92, 3, "#1a0f10", LINE, 1.6);
  g.fillStyle = "#4d4642";
  for (let y = -42; y < 42; y += 6) g.fillRect(-87, y, 22, 2.6);
  for (const m of [-1, 1]) {
    disc(g, -50, m * 13, 10.5, LINE);
    disc(g, -50, m * 13, 9, "#5b574e");
    disc(g, -50, m * 13, 7, "#120a0b");
    g.fillStyle = "#77716a";
    for (let i = 0; i < 6; i++) {
      const t = (i / 6) * TAU;
      path(g, [-50, m * 13, -50 + Math.cos(t) * 6.6, m * 13 + Math.sin(t) * 6.6, -50 + Math.cos(t + 0.5) * 6.6, m * 13 + Math.sin(t + 0.5) * 6.6]);
      g.fill();
    }
    disc(g, -50, m * 13, 2, "#2c2422");
    // выхлоп на корме
    box(g, -104, m * 36 - 5, 13, 10, 2, "#4f4a42", LINE, 1.4);
    disc(g, -103, m * 36, 3.2, "#0c0707");
    // ящики у башни и дымовые мортирки
    box(g, 10, m * 45 - 4, 24, 8, 1.4, "#6a6357", LINE, 1.2);
    g.fillStyle = GOLD;
    g.fillRect(20.5, m * 45 - 4, 3, 8);
    for (let i = 0; i < 3; i++) {
      box(g, 66 + i * 1.6, m * (33 + i * 4.6) - 1.8, 9, 3.6, 1, "#8a8374", LINE, 0.9);
      disc(g, 74 + i * 1.6, m * (33 + i * 4.6), 1.1, "#120a0b");
    }
  }
  // гнёзда огней на лбу: сами огни живые
  for (const x of [51, 63.4]) box(g, x, -28, 7.4, 56, 1.6, "#1a0f10", "#b98a1c", 1.3);
  for (const [x, y] of [[-32, -40], [-32, 40], [42, -40], [42, 40], [82, -22], [82, 22]]) bolt(g, x, y, 1.8);

  // отвал: кронштейны, полосатая плита, зубья
  const H = b + 31;
  for (const m of [-1, 1]) box(g, a - 5, m * 36 - 5, 17, 10, 1.6, "#4f4a42", LINE, 1.4);
  const nose = (y: number) => a + 8 + 16 * (1 - (y / H) ** 2);
  for (let i = -5; i <= 5; i++) {
    const y = (i * H) / 5.5;
    path(g, [nose(y) + 1, y - 5.4, nose(y) + 13, y, nose(y) + 1, y + 5.4]);
    g.fillStyle = "#b8b1a1";
    g.fill();
    g.strokeStyle = LINE;
    g.lineWidth = 1.4;
    g.stroke();
    path(g, [nose(y) + 1, y - 0.6, nose(y) + 12, y, nose(y) + 1, y + 5]);
    g.fillStyle = "rgba(0,0,0,0.28)";
    g.fill();
  }
  g.beginPath();
  g.moveTo(a + 9, -H);
  g.quadraticCurveTo(a + 41, 0, a + 9, H);
  g.lineTo(a - 1, H);
  g.quadraticCurveTo(a + 27, 0, a - 1, -H);
  g.closePath();
  g.save();
  g.clip();
  g.fillStyle = "#1c1511";
  g.fillRect(a - 2, -H, 40, H * 2);
  g.fillStyle = "#e0a52a";
  for (let y = -H - 40; y < H + 40; y += 22) {
    path(g, [a - 4, y, a + 34, y + 26, a + 34, y + 37, a - 4, y + 11]);
    g.fill();
  }
  for (let i = 0; i < 40; i++) {
    g.fillStyle = pick(["rgba(24,16,12,0.7)", "rgba(190,184,168,0.5)"], rnd());
    blot(g, a + rnd() * 28, (rnd() - 0.5) * 2 * H, 0.7 + rnd() * 2, rnd, 0.5);
    g.fill();
  }
  g.restore();
  g.strokeStyle = LINE;
  g.lineWidth = 2;
  g.stroke();
}

function paintTurret(g: G) {
  spot(g, "8,4,4", 3, 4, 47, 47, 0.8);
  // щёки у стволов
  for (const m of [-1, 1]) {
    path(g, [22, m * 20, 47, m * 21, 50, m * 27, 30, m * 38, 16, m * 34]);
    g.fillStyle = "#6a6357";
    g.fill();
    g.strokeStyle = LINE;
    g.lineWidth = 1.8;
    g.stroke();
    bolt(g, 40, m * 25.6, 1.6);
    bolt(g, 28, m * 33, 1.6);
  }
  disc(g, 0, 0, 42.5, LINE);
  disc(g, 0, 0, 41, "#4c463e");
  // зубцы кругом, как у крепостной башни
  for (let i = 0; i < 16; i++) {
    const t = ((i + 0.5) / 16) * TAU;
    merlon(g, Math.cos(t) * 37.4, Math.sin(t) * 37.4, 6.6, 9.4, t);
  }
  disc(g, 0, 0, 32.5, LINE);
  const q = g.createRadialGradient(-6, -8, 4, 0, 0, 32);
  q.addColorStop(0, "#8a4445");
  q.addColorStop(1, "#4d2224");
  g.fillStyle = q;
  g.beginPath();
  g.arc(0, 0, 31, 0, TAU);
  g.fill();
  g.strokeStyle = "rgba(0,0,0,0.35)";
  g.lineWidth = 1;
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const t = (i / 8) * TAU;
    g.moveTo(Math.cos(t) * 20, Math.sin(t) * 20);
    g.lineTo(Math.cos(t) * 30, Math.sin(t) * 30);
  }
  g.stroke();
  g.strokeStyle = GOLD;
  g.lineWidth = 2;
  g.beginPath();
  g.arc(0, 0, 29, 0, TAU);
  g.stroke();
  // знак смотрит вперёд
  g.save();
  g.rotate(Math.PI / 2);
  disc(g, 0.8, 1.6, 20, "rgba(0,0,0,0.4)");
  emblem(g, 0, 0, 20, "#e6ab30", "#2a1213");
  g.restore();
  // люк командира и перископ
  disc(g, -20, -17, 6.6, LINE);
  disc(g, -20, -17, 5.3, "#8a8374");
  g.fillStyle = "#120a0b";
  g.fillRect(-23.4, -18, 6.8, 2);
  box(g, -25, 12, 9, 7, 1.4, "#8a8374", LINE, 1.2);
}
