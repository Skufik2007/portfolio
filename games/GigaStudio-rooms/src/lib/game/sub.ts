// мини-босс Порта «Подлодка» (модель «Ракетоносец» из tank-preview/port-sub.html) и сухие доки под неё
import type { Obstacle, PortDock, PortDocks, PortLayout, Rect, SubFight, Vec } from "./types";

const TAU = Math.PI * 2;
const OL = "#101317";

// доки: у старта (плиты расходятся вверх и вниз) и между складом и дорогой (влево и вправо)
// (места на большой карте; у арены-комнаты свои, см. port.dockSites)
export const DOCKS: PortDock[] = [
  { x: 110, y: 1560, w: 300, h: 220, axis: "y", delay: 0 },
  { x: 1360, y: 1600, w: 220, h: 280, axis: "x", delay: 0.5 },
];
export const SUB_INTRO = 10;
export const SUB_OPEN0 = 1.4;
export const SUB_OPEN = 2.6;
export const SUB_ARRIVE = 5; // перископ появляется у дока
export const SUB_RISE = 8; // всплывает в доке
// в осях лодки, нос по +x
export const SUB_GUN = { x: 92, y: 0, L: 26 };
export const SUB_HATCHES: [number, number][] = [[-70, -9], [-46, -9], [-22, -9], [-70, 9], [-46, 9], [-22, 9]];
export const SUB_SAIL = { x: 40, y: 0 };
export const SUB_LEN = 250;

const ease = (u: number) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function dockOpenF(delay: number, t: number): number {
  return ease(clamp((t - SUB_OPEN0 - delay) / SUB_OPEN, 0, 1));
}

export function subPt(s: { x: number; y: number; a: number }, lx: number, ly: number): Vec {
  const c = Math.cos(s.a);
  const n = Math.sin(s.a);
  return { x: s.x + c * lx - n * ly, y: s.y + n * lx + c * ly };
}

// где лодка может всплыть: точки в глубокой воде, где корпус целиком помещается вдоль длинной стороны
export function subSpots(p: PortLayout, W: number, H: number): { x: number; y: number; vert: boolean; r: Rect }[] {
  const out: { x: number; y: number; vert: boolean; r: Rect }[] = [];
  const half = SUB_LEN / 2 + 14;
  for (const r of p.deep) {
    const x0 = Math.max(r.x, 40);
    const x1 = Math.min(r.x + r.w, W - 40);
    const y0 = Math.max(r.y, 40);
    const y1 = Math.min(r.y + r.h, H - 40);
    const w = x1 - x0;
    const h = y1 - y0;
    if (w >= half * 2 && h >= 80) {
      for (let y = y0 + 40; y <= y1 - 40; y += 220) {
        for (let x = x0 + half; x <= x1 - half; x += 170) out.push({ x, y, vert: false, r });
      }
    } else if (h >= half * 2 && w >= 80) {
      for (let x = x0 + 40; x <= x1 - 40; x += 220) {
        for (let y = y0 + half; y <= y1 - half; y += 170) out.push({ x, y, vert: true, r });
      }
    }
  }
  return out;
}

let X: CanvasRenderingContext2D;
function rr(x: number, y: number, w: number, h: number, r: number) {
  X.beginPath();
  X.roundRect(x, y, w, h, r);
}
function fs(fill: string | 0, stroke?: string, lw = 1.5) {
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

function deckGun(aim: number, rec: number, R: number, L: number, col: string) {
  X.save();
  X.rotate(aim);
  for (const s of [-1, 1]) {
    rr(-2 - rec, s * 3.5 - 2, L, 4, 1);
    fs("#2a2f35", OL, 1.2);
  }
  X.beginPath();
  X.arc(0, 0, R, 0, TAU);
  fs(col, OL, 1.8);
  X.beginPath();
  X.arc(0, 0, R - 3, Math.PI * 0.95, Math.PI * 1.6);
  X.strokeStyle = "rgba(255,255,255,.2)";
  X.lineWidth = 2;
  X.stroke();
  X.restore();
}

// люк ракетной шахты: крышка откидывается вбок, внутри головка ракеты
function hatch(x: number, y: number, r: number, open: number, col: string) {
  X.beginPath();
  X.arc(x, y, r, 0, TAU);
  fs(open > 0 ? "#0a0b0d" : col, OL, 1.2);
  if (open > 0) {
    X.save();
    X.translate(x, y - r);
    X.scale(1, 1 - open * 0.6);
    X.beginPath();
    X.arc(0, -r * open, r, 0, TAU);
    fs(col, OL, 1.2);
    X.restore();
    if (open > 0.5) {
      X.fillStyle = "#ff5a3a";
      X.beginPath();
      X.arc(x, y, r * 0.45, 0, TAU);
      X.fill();
    }
  }
}

function hullPath() {
  X.beginPath();
  X.moveTo(-124, 0);
  X.bezierCurveTo(-118, -28, -80, -30, -50, -30);
  X.lineTo(70, -30);
  X.bezierCurveTo(108, -30, 124, -16, 126, 0);
  X.bezierCurveTo(124, 16, 108, 30, 70, 30);
  X.lineTo(-50, 30);
  X.bezierCurveTo(-80, 30, -118, 28, -124, 0);
  X.closePath();
}

function body(aim: number, rec: number, open: number, up: number, flash: boolean) {
  hullPath();
  fs("#1d2126", OL, 2.2);
  X.save();
  hullPath();
  X.clip();
  X.strokeStyle = "rgba(255,255,255,.05)";
  X.lineWidth = 1;
  X.beginPath();
  for (let x = -124; x < 126; x += 9) {
    X.moveTo(x, -30);
    X.lineTo(x, 30);
  }
  for (let y = -30; y < 30; y += 9) {
    X.moveTo(-124, y);
    X.lineTo(126, y);
  }
  X.stroke();
  X.restore();
  X.strokeStyle = "rgba(255,255,255,.12)";
  X.lineWidth = 2;
  X.beginPath();
  X.moveTo(-90, -26);
  X.lineTo(90, -27);
  X.stroke();
  // крестообразная корма
  for (const s of [-1, 1]) {
    rr(-128, s * 14 - 3, 22, 6, 2);
    fs("#15181c", OL, 1.2);
  }
  X.beginPath();
  X.arc(-124, 0, 6, 0, TAU);
  fs("#2a2f35", OL, 1.2);
  // горб с шахтами
  rr(-86, -22, 82, 44, 10);
  fs(flash ? "#5a4a3a" : "#262b31", OL, 1.6);
  for (const [x, y] of SUB_HATCHES) hatch(x, y, 7, open, "#3a4048");
  // рубка с рулями
  for (const s of [-1, 1]) {
    X.beginPath();
    X.moveTo(36, s * 10);
    X.lineTo(48, s * 34);
    X.lineTo(58, s * 34);
    X.lineTo(54, s * 10);
    X.closePath();
    fs("#15181c", OL, 1.2);
  }
  rr(24, -11, 46, 22, 11);
  fs("#14171b", OL, 2);
  X.fillStyle = "rgba(255,255,255,.12)";
  X.fillRect(30, -9, 32, 2.5);
  X.fillStyle = "#3a4048";
  X.beginPath();
  X.arc(56, -3, 2.5, 0, TAU);
  X.arc(56, 4, 2.5, 0, TAU);
  X.fill();
  // выдвижная башенка в носу
  const pop = clamp((up - 0.6) / 0.4, 0, 1);
  rr(SUB_GUN.x - 12, -12, 24, 24, 4);
  fs("#0e1013", OL, 1.2);
  if (pop > 0) {
    X.save();
    X.translate(SUB_GUN.x, 0);
    X.scale(pop, pop);
    deckGun(aim, rec, 9, SUB_GUN.L, "#3a4048");
    X.restore();
  }
}

// лодка: под водой тёмный силуэт, в подходе перископ с буруном, при всплытии пена
export function drawSub(ctx: CanvasRenderingContext2D, s: SubFight, time: number) {
  X = ctx;
  const sink = s.stage === "sink" ? clamp((s.t - 2.5) / 2.5, 0, 1) : 0;
  const up = s.up * (1 - sink);
  // перископ на подходе: до прихода к точке всплытия лодку не видно
  if (s.mode === "under" || s.mode === "rings") {
    const u = s.mode === "under" ? s.ap : 1;
    const px = s.mode === "under" ? s.from.x + (s.x - s.from.x) * u : s.x;
    const py = s.mode === "under" ? s.from.y + (s.y - s.from.y) * u : s.y;
    const sp = subPt({ x: px, y: py, a: s.a }, SUB_SAIL.x, 0);
    if (s.mode === "rings" || u > 0.05) {
      // тёмная тень корпуса под водой
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(s.a);
      ctx.fillStyle = "rgba(4, 10, 16, 0.45)";
      hullPath();
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.rotate(s.a);
      for (let i = 1; i < 6; i++) {
        ctx.strokeStyle = `rgba(210,235,255,${0.5 - i * 0.08})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-i * 10, -i * 4);
        ctx.lineTo(0, 0);
        ctx.lineTo(-i * 10, i * 4);
        ctx.stroke();
      }
      ctx.fillStyle = "#2a2f35";
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = "#cfd6dc";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }
    if (s.mode === "rings") {
      for (let i = 0; i < 3; i++) {
        const r = 20 + ((s.mt * 110 + i * 45) % 140);
        ctx.strokeStyle = `rgba(200,240,255,${0.6 * (1 - r / 160)})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(s.x, s.y, r, 0, TAU);
        ctx.stroke();
      }
    }
    return;
  }
  if (up <= 0) return;
  const flash = s.parts.some((p) => p.hitFlash > 0);
  ctx.save();
  ctx.translate(s.x, s.y + Math.sin(time * 1.6) * 1.2);
  ctx.rotate(s.a);
  const k = 0.94 + 0.06 * up;
  ctx.scale(k, k);
  if (up > 0.5) {
    ctx.fillStyle = "rgba(0,0,0,.3)";
    ctx.beginPath();
    ctx.ellipse(5, 7, 128, 30, 0, 0, TAU);
    ctx.fill();
  }
  body(s.aim - s.a, s.rec, s.open, up, flash);
  // вода поверх, пока лодка не вышла целиком
  if (up < 1) {
    ctx.fillStyle = `rgba(15,42,60,${0.62 * (1 - up)})`;
    rr(-136, -40, 272, 80, 30);
    ctx.fill();
  }
  if (up > 0 && up < 1 && sink === 0) {
    ctx.strokeStyle = `rgba(220,240,255,${0.7 * Math.sin(up * Math.PI)})`;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.ellipse(0, 0, 132, 36, 0, 0, TAU);
    ctx.stroke();
  }
  if (s.stage === "sink") {
    for (const [fx, fy] of [[-46, 0], [40, 0], [-100, 10]] as const) {
      const f = 0.6 + 0.4 * Math.sin(time * 11 + fx);
      ctx.fillStyle = `rgba(255, ${Math.round(120 + 60 * f)}, 40, ${0.6 * f * (1 - sink)})`;
      ctx.beginPath();
      ctx.arc(fx, fy, 8 + 6 * f, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

// метки ракет на земле: круг с крестом, мигает до падения
export function drawSubMarks(ctx: CanvasRenderingContext2D, s: Pick<SubFight, "rockets" | "torps">, time: number) {
  for (const r of s.rockets) {
    ctx.strokeStyle = `rgba(255,60,40,${0.6 + 0.4 * Math.sin(time * 18)})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(r.tx, r.ty, 60, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(r.tx - 16, r.ty);
    ctx.lineTo(r.tx + 16, r.ty);
    ctx.moveTo(r.tx, r.ty - 16);
    ctx.lineTo(r.tx, r.ty + 16);
    ctx.stroke();
  }
  // торпеды: бурун по воде
  for (const q of s.torps) {
    ctx.save();
    ctx.translate(q.x, q.y);
    ctx.rotate(q.a);
    for (let i = 1; i < 8; i++) {
      ctx.fillStyle = `rgba(220,240,255,${0.45 - i * 0.05})`;
      ctx.beginPath();
      ctx.arc(-i * 12, 0, 3 + i * 1.2, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = "#2a2f35";
    ctx.fillRect(-10, -3, 20, 6);
    ctx.restore();
  }
}

// ракеты в полёте: дуга из шахты к метке, дымный след
export function drawSubRockets(ctx: CanvasRenderingContext2D, s: Pick<SubFight, "rockets">) {
  for (const r of s.rockets) {
    if (r.delay > 0) continue;
    const u = clamp(r.t / r.dur, 0, 1);
    const at = (q: number) => ({ x: r.sx + (r.tx - r.sx) * q, y: r.sy + (r.ty - r.sy) * q - Math.sin(q * Math.PI) * 160 });
    const p = at(u);
    const n = at(Math.min(1, u + 0.02));
    const a = Math.atan2(n.y - p.y, n.x - p.x);
    for (let j = 1; j < 7; j++) {
      ctx.fillStyle = `rgba(200,200,200,${0.35 - j * 0.045})`;
      ctx.beginPath();
      ctx.arc(p.x - Math.cos(a) * j * 12, p.y - Math.sin(a) * j * 12, 5 + j * 2, 0, TAU);
      ctx.fill();
    }
    const k = 1.4 + Math.sin(u * Math.PI) * 1.2;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(a);
    ctx.scale(k, k);
    ctx.beginPath();
    ctx.roundRect(-9, -2.5, 18, 5, 2.5);
    ctx.fillStyle = "#c9c2b0";
    ctx.fill();
    ctx.strokeStyle = OL;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = "#c0392b";
    ctx.fillRect(6, -2.5, 3, 5);
    ctx.fillStyle = "rgba(255,180,60,.9)";
    ctx.beginPath();
    ctx.moveTo(-9, -2);
    ctx.lineTo(-16, 0);
    ctx.lineTo(-9, 2);
    ctx.fill();
    ctx.restore();
  }
}

// доки: плиты расходятся (с контейнерами на них), потом края с кнехтами и маячки тревоги
export function drawDocks(ctx: CanvasRenderingContext2D, d: PortDocks, time: number, drawBox: (o: Obstacle) => void) {
  d.sites.forEach((o, i) => {
    const f = d.open[i];
    if (f <= 0) return;
    if (f < 1) {
      const vert = o.axis === "y";
      const L = vert ? o.h : o.w;
      const gap = f * L;
      ctx.fillStyle = "#0f2a3c";
      if (vert) ctx.fillRect(o.x, o.y + o.h / 2 - gap / 2, o.w, gap);
      else ctx.fillRect(o.x + o.w / 2 - gap / 2, o.y, gap, o.h);
      ctx.save();
      ctx.beginPath();
      ctx.rect(o.x, o.y, o.w, o.h);
      ctx.clip();
      for (const side of [-1, 1] as const) {
        const off = (side * gap) / 2;
        ctx.save();
        if (vert) ctx.translate(0, off);
        else ctx.translate(off, 0);
        ctx.fillStyle = "#2c2f33";
        if (vert) ctx.fillRect(o.x, side < 0 ? o.y : o.y + o.h / 2, o.w, o.h / 2);
        else ctx.fillRect(side < 0 ? o.x : o.x + o.w / 2, o.y, o.w / 2, o.h);
        // кромка плиты с жёлто-чёрной разметкой
        for (let k = 0; k < (vert ? o.w : o.h); k += 36) {
          for (const [c, dk] of [["#d9b02a", 0], ["#1a1a1a", 18]] as const) {
            ctx.fillStyle = c;
            if (vert) ctx.fillRect(o.x + k + dk, side < 0 ? o.y + o.h / 2 - 18 : o.y + o.h / 2, 18, 18);
            else ctx.fillRect(side < 0 ? o.x + o.w / 2 - 18 : o.x + o.w / 2, o.y + k + dk, 18, 18);
          }
        }
        for (const r of d.ride) {
          if (r.dock !== i || r.side !== side) continue;
          ctx.fillStyle = "rgba(0,0,0,0.32)";
          ctx.fillRect(r.o.x + 5, r.o.y + 7, r.o.w, r.o.h);
          drawBox(r.o);
        }
        ctx.restore();
      }
      ctx.restore();
    }
    // края дока с кнехтами
    ctx.fillStyle = "#4c5157";
    ctx.fillRect(o.x - 14, o.y - 14, o.w + 28, 14);
    ctx.fillRect(o.x - 14, o.y + o.h, o.w + 28, 14);
    ctx.fillRect(o.x - 14, o.y, 14, o.h);
    ctx.fillRect(o.x + o.w, o.y, 14, o.h);
    ctx.fillStyle = "#2b2e32";
    for (let x = o.x + 40; x < o.x + o.w; x += 110) {
      for (const y of [o.y - 7, o.y + o.h + 7]) {
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, TAU);
        ctx.fill();
      }
    }
    // решётка шлюза в торце: сюда лодка приходит из-под земли
    const gx = o.axis === "y" ? o.x - 2 : o.x + o.w / 2 - 40;
    const gy = o.axis === "y" ? o.y + o.h / 2 - 40 : o.y + o.h - 2;
    ctx.fillStyle = "#1a1d20";
    if (o.axis === "y") ctx.fillRect(gx - 10, gy, 12, 80);
    else ctx.fillRect(gx, gy - 2, 80, 12);
    if (d.alarm > 0 && Math.floor(time * 5) % 2 === 0) {
      for (const [x, y] of [[o.x, o.y], [o.x + o.w, o.y], [o.x, o.y + o.h], [o.x + o.w, o.y + o.h]]) {
        const gr = ctx.createRadialGradient(x, y, 4, x, y, 110);
        gr.addColorStop(0, "rgba(255,60,30,.35)");
        gr.addColorStop(1, "rgba(255,60,30,0)");
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.arc(x, y, 110, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "#ff3b2a";
        ctx.beginPath();
        ctx.arc(x, y, 8, 0, TAU);
        ctx.fill();
      }
    }
  });
}
