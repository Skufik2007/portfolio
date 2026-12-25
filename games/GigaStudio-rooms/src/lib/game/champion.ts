// Остов чемпиона: подбитый тяжёлый танк в середине арены.
import { mulberry32, type PitScene, type Prop } from "./rooms";
import { blot, bolt, box, canvas, disc, emblem, path, pick, spot, TAU, type G, type Rnd } from "./scenekit";

const Z = 2; // плотность картинок
const champArt = new WeakMap<Prop[], { base: HTMLCanvasElement; guns: HTMLCanvasElement }>();
// границы картинок от центра круга, пока танк смотрит вправо
const HULL = [-246, -116, 246, 162] as const;
const GUNS = [40, -132, 232, 36] as const;

function champion(s: PitScene) {
  const old = champArt.get(s.props);
  if (old) return old;
  const make = ([x0, y0, x1, y1]: readonly number[], draw: (g: G) => void) => {
    const made = canvas((x1 - x0) * Z, (y1 - y0) * Z);
    if (!made) return null;
    made.g.scale(Z, Z);
    made.g.translate(-x0, -y0);
    draw(made.g);
    return made.c;
  };
  const base = make(HULL, (g) => paintChampion(g, mulberry32(s.seed ^ 0x77)));
  const guns = make(GUNS, paintGuns);
  if (!base || !guns) return null;
  const made = { base, guns };
  champArt.set(s.props, made);
  return made;
}

export function drawChampion(ctx: G, s: PitScene, part: "base" | "guns") {
  if (!s.champion) return;
  const art = champion(s);
  if (!art) return;
  const [x0, y0, x1, y1] = part === "base" ? HULL : GUNS;
  ctx.save();
  ctx.translate(s.hub.x, s.hub.y + s.y);
  ctx.scale(s.champion, 1);
  ctx.drawImage(art[part], x0, y0, x1 - x0, y1 - y0);
  ctx.restore();
}

export const ANCHORS = [0.42, Math.PI - 0.42, Math.PI + 0.42, -0.42]; // кольца для цепей по кругу
const TURRET = { x: 14, y: -4, a: -0.42 };

function paintGuns(g: G) {
  g.save();
  g.translate(TURRET.x, TURRET.y);
  g.rotate(TURRET.a);
  for (const [y, len, broken] of [[-19, 214, false], [19, 128, true]] as const) {
    const q = g.createLinearGradient(0, y - 9, 0, y + 9);
    q.addColorStop(0, "#8d8b7c");
    q.addColorStop(0.4, "#5d5c50");
    q.addColorStop(1, "#2c2c25");
    box(g, 50, y - 11, 46, 22, 4, "#4c4b41", "#12120d");
    if (broken) {
      g.fillStyle = q;
      path(g, [90, y - 8, len, y - 8, len - 7, y - 3, len + 4, y, len - 9, y + 3, len - 2, y + 8, 90, y + 8]);
      g.fill();
      g.strokeStyle = "#12120d";
      g.lineWidth = 2;
      g.stroke();
      disc(g, len - 4, y, 4, "#0d0c08");
    } else {
      box(g, 90, y - 8, len - 90, 16, 3, q, "#12120d");
      box(g, 132, y - 10, 24, 20, 3, "#c9942a", "#12120d");
      box(g, len - 26, y - 12, 28, 24, 4, "#4f4e43", "#12120d");
      g.fillStyle = "#15150f";
      for (const a of [-20, -11]) g.fillRect(len + a, y - 9, 4, 18);
    }
  }
  g.restore();
}

function paintChampion(g: G, rnd: Rnd) {
  // цепи к кольцам площадки
  for (const a of ANCHORS) {
    const [x1, y1] = [Math.cos(a) * 246, Math.sin(a) * 246];
    const [x0, y0] = [Math.sign(x1) * 150, Math.sign(y1) * 74];
    const n = 9;
    const t = Math.atan2(y1 - y0, x1 - x0);
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      g.save();
      g.translate(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u + Math.sin(u * Math.PI) * 6);
      g.rotate(t);
      g.strokeStyle = "rgba(0,0,0,0.5)";
      g.lineWidth = 4;
      g.beginPath();
      g.ellipse(2, 3, 7, i % 2 ? 2 : 4.4, 0, 0, TAU);
      g.stroke();
      g.strokeStyle = i % 2 ? "#8f8d7d" : "#b3b09c";
      g.lineWidth = 3;
      g.beginPath();
      g.ellipse(0, 0, 7, i % 2 ? 1.6 : 4.2, 0, 0, TAU);
      g.stroke();
      g.restore();
    }
  }
  // слетевшая гусеница
  for (let i = 0; i < 15; i++) {
    const u = i / 14;
    const x = -120 - Math.sin(u * 1.5) * 118;
    const y = 74 + u * 62 - Math.sin(u * 3) * 14;
    g.save();
    g.translate(x, y);
    g.rotate(2.6 - u * 1.5);
    g.fillStyle = "rgba(0,0,0,0.4)";
    g.fillRect(-4, -14, 13, 34);
    box(g, -5.5, -17, 11, 34, 2, "#45453b", "#15150f", 1.5);
    g.fillStyle = "#6d6c5e";
    g.fillRect(-4, -15, 3, 30);
    g.restore();
  }

  const hull = [-184, -58, 104, -62, 172, -42, 192, -14, 192, 16, 172, 44, 104, 62, -184, 58];
  // тень
  g.save();
  g.translate(14, 19);
  g.fillStyle = "rgba(10,8,4,0.5)";
  g.beginPath();
  g.roundRect(-190, -92, 376, 184, 18);
  g.fill();
  g.restore();

  // гусеницы
  for (const y of [-72, 72]) {
    box(g, -188, y - 20, 370, 40, 15, "#17170f");
    for (let x = -183; x < 176; x += 12) {
      if (y > 0 && x > -160 && x < -92) continue;
      g.fillStyle = "#45453a";
      g.fillRect(x, y - 18, 9, 36);
      g.fillStyle = "rgba(255,255,255,0.13)";
      g.fillRect(x, y - 18, 9, 3);
      g.fillStyle = "#26261e";
      g.fillRect(x + 2, y - 5, 5, 10);
    }
    if (y > 0) {
      for (const x of [-146, -112]) {
        disc(g, x, y, 14, "#33332a");
        g.strokeStyle = "#6d6c5e";
        g.lineWidth = 3;
        g.beginPath();
        g.arc(x, y, 11, 0, TAU);
        g.stroke();
        disc(g, x, y, 4, "#8d8b7c");
      }
    }
  }

  // корпус
  const q = g.createLinearGradient(0, -62, 0, 62);
  q.addColorStop(0, "#716f61");
  q.addColorStop(0.45, "#57564a");
  q.addColorStop(1, "#37372e");
  g.fillStyle = q;
  path(g, hull);
  g.fill();
  g.save();
  g.clip();
  // золотые полосы на носу и по бортам
  g.fillStyle = "#cf992b";
  for (const x of [112, 142]) {
    path(g, [x, -70, x + 15, -70, x + 45, 0, x + 15, 70, x, 70, x + 30, 0]);
    g.fill();
  }
  g.fillRect(-184, -52, 292, 5);
  g.fillRect(-184, 47, 292, 5);
  for (let i = 0; i < 46; i++) {
    g.fillStyle = pick(["rgba(48,46,36,0.9)", "rgba(92,56,28,0.6)", "rgba(20,18,12,0.7)"], rnd());
    blot(g, -184 + rnd() * 376, -60 + rnd() * 120, 1.5 + rnd() * 6, rnd, 0.45);
    g.fill();
  }
  // ржавые потёки и гарь
  for (let i = 0; i < 9; i++) spot(g, "110,62,28", -180 + rnd() * 360, -58 + rnd() * 116, 14 + rnd() * 26, 10 + rnd() * 16, 0.45);
  g.restore();
  g.strokeStyle = "#11110c";
  g.lineWidth = 3;
  path(g, hull);
  g.stroke();
  g.strokeStyle = "rgba(255,255,255,0.22)";
  g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(-180, -55);
  g.lineTo(103, -59);
  g.lineTo(168, -40);
  g.stroke();
  // швы
  g.strokeStyle = "rgba(10,10,6,0.6)";
  g.lineWidth = 2;
  g.beginPath();
  for (const x of [-62, 100]) {
    g.moveTo(x, -60);
    g.lineTo(x, 60);
  }
  g.stroke();
  for (let x = -174; x < 100; x += 21) for (const y of [-41, 41]) bolt(g, x, y, 2);

  // надгусеничные полки, одна сорвана
  for (const [x, y, l] of [[-176, -94, 104], [-62, -94, 142], [-70, 64, 104], [44, 64, 72]]) {
    box(g, x, y, l, 30, 4, "#5e5d50", "#11110c", 2.5);
    g.fillStyle = "rgba(255,255,255,0.16)";
    g.fillRect(x + 3, y + 2, l - 6, 2.5);
    g.fillStyle = "#cf992b";
    g.fillRect(x + 8, y + 12, l - 16, 5);
    for (const b of [7, l - 7]) bolt(g, x + b, y + 24, 2);
  }

  // моторный отсек: решётка, внутри ещё горит
  box(g, -176, -34, 46, 68, 4, "#201f17", "#11110c", 2.5);
  spot(g, "255,110,30", -153, 4, 26, 34, 0.6);
  g.fillStyle = "#4a493e";
  for (let y = -29; y < 30; y += 9) g.fillRect(-173, y, 40, 4);
  // погон сорванной кормовой башни
  spot(g, "8,7,4", -96, 0, 52, 48, 0.9);
  disc(g, -96, 0, 31, "#15130c");
  g.strokeStyle = "#7a7868";
  g.lineWidth = 4;
  g.beginPath();
  g.arc(-96, 0, 29, 0.5, 5.4);
  g.stroke();
  g.strokeStyle = "#2a2921";
  g.lineWidth = 3;
  g.setLineDash([3, 4]);
  g.beginPath();
  g.arc(-96, 0, 23, 0, TAU);
  g.stroke();
  g.setLineDash([]);
  spot(g, "255,96,20", -98, 4, 20, 18, 0.8);

  // носовая малая башня
  g.save();
  g.translate(128, 22);
  g.fillStyle = "rgba(8,7,4,0.45)";
  g.beginPath();
  g.arc(5, 7, 24, 0, TAU);
  g.fill();
  g.rotate(0.7);
  box(g, 14, -5, 42, 10, 3, "#4c4b41", "#11110c");
  g.restore();
  disc(g, 128, 22, 24, "#11110c");
  disc(g, 128, 22, 21.5, "#676557");
  disc(g, 124, 18, 9, "#4a493e");
  g.strokeStyle = "rgba(255,255,255,0.22)";
  g.lineWidth = 2;
  g.beginPath();
  g.arc(128, 22, 19, 3.2, 5);
  g.stroke();

  // главная башня: клин с двумя стволами, один перебит
  g.save();
  g.translate(TURRET.x, TURRET.y);
  g.rotate(TURRET.a);
  const tur = [-66, -34, -34, -54, 34, -50, 62, -30, 62, 30, 34, 50, -34, 54, -66, 34];
  g.save();
  g.translate(12, 17);
  g.fillStyle = "rgba(8,7,4,0.5)";
  path(g, tur);
  g.fill();
  g.fillRect(60, -30, 150, 16);
  g.fillRect(60, 10, 66, 16);
  g.restore();
  g.restore();
  paintGuns(g);
  g.save();
  g.translate(TURRET.x, TURRET.y);
  g.rotate(TURRET.a);
  const tq = g.createLinearGradient(-20, -54, 20, 54);
  tq.addColorStop(0, "#8b8978");
  tq.addColorStop(0.5, "#67665a");
  tq.addColorStop(1, "#45443a");
  g.fillStyle = tq;
  path(g, tur);
  g.fill();
  g.strokeStyle = "#11110c";
  g.lineWidth = 3;
  g.stroke();
  g.strokeStyle = "rgba(255,255,255,0.2)";
  g.lineWidth = 1.6;
  path(g, [-58, -30, -31, -47, 31, -44, 54, -26, 54, 26, 31, 44, -31, 47, -58, 30]);
  g.stroke();
  emblem(g, 8, 0, 25, "#cf992b", "#4b4a3f");
  for (const [x, y] of [[-46, -28], [-46, 28], [44, -30], [44, 30]]) bolt(g, x, y, 2.8);
  // открытый люк
  disc(g, -34, -18, 13, "#11110c");
  disc(g, -34, -18, 10, "#1c1a12");
  disc(g, -47, -31, 11, "#11110c");
  disc(g, -47, -31, 9, "#7a7868");
  // отметки побед
  g.strokeStyle = "#e9dfc4";
  g.lineWidth = 2.2;
  g.beginPath();
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i < 4; i++) {
      g.moveTo(-36 + k * 24 + i * 4.4, 32);
      g.lineTo(-36 + k * 24 + i * 4.4, 42);
    }
    g.moveTo(-39 + k * 24, 41);
    g.lineTo(-20 + k * 24, 33);
  }
  g.stroke();
  g.restore();

  // пробоины с рваными краями
  for (const [x, y, r] of [[62, 38, 13], [-20, 44, 9], [82, -40, 8], [-58, -40, 7], [40, 14, 8], [150, -22, 7]]) {
    spot(g, "10,8,5", x, y, r * 3, r * 2.7, 0.75);
    g.fillStyle = "#9a7a4c";
    blot(g, x, y, r * 1.15, rnd, 0.35);
    g.fill();
    g.fillStyle = "#0d0b07";
    blot(g, x + 1, y + 1, r * 0.82, rnd, 0.3);
    g.fill();
    if (r > 8) spot(g, "255,110,30", x, y + 1, r * 0.8, r * 0.7, 0.7);
  }
}
