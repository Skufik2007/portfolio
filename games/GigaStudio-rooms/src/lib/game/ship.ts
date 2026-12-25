// мини-босс Порта «Контейнеровоз» (модель «Рейдер» из tank-preview/port-ship.html) и канал под ним
import type { Obstacle, PortCanal, Rect, ShipFight } from "./types";

const TAU = Math.PI * 2;
const OL = "#101317";

// канал-тупик от северного бассейна вниз, до дороги не доходит: под ним полоса суши 110 px
// (место канала на большой карте; у арены-комнаты своё, см. port.canalSite)
export const CANAL: Rect = { x: 975, y: 1080, w: 275, h: 770 };
// ворота шлюза: закрытые — проезд поверху
export function canalLock(c: Rect): Rect {
  return { x: c.x, y: c.y + 32, w: c.w, h: 74 };
}
// где корабль встаёт носом в тупик
export function shipRest(c: Rect): { x: number; y: number } {
  return { x: c.x + c.w / 2, y: c.y + 428 };
}
// заходит сверху из-за края карты
export const SHIP_FROM_Y = -450;
export const SHIP_INTRO = 12.5;
export const SHIP_OPEN0 = 1.4; // плиты начинают расходиться
export const SHIP_OPEN = 2.6; // столько расходятся
export const SHIP_ENTRY0 = 4; // корабль трогается
export const SHIP_MOOR = 10.4; // швартуется
export const SHIP_GATE = 1; // столько сходятся створки
// башни (носовая тяжёлая спарка и кормовая спарка), рубка, колонна крана — в осях корабля, нос по +x
export const SHIP_TURRETS = [{ x: 205, y: 0, style: "heavy" as const }, { x: -150, y: 0, style: "twin" as const }];
export const SHIP_BRIDGE = { x: -312, y: -72, w: 76, h: 144 };
export const SHIP_CRANE = { x: 30, y: -78 };
export const CRANE_REACH = 560;
export const CRANE_P = 4; // цикл крана
export const BOX_W = 140; // сброшенный контейнер размером с контейнеры карты
export const BOX_H = 58;
const BOX_COLS = ["#c07a22", "#2f5f8a", "#3e7a4a", "#a8432f", "#5a6a72", "#9a8a2a"];

const ease = (u: number) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function shipOpenF(t: number): number {
  return ease(clamp((t - SHIP_OPEN0) / SHIP_OPEN, 0, 1));
}

// цикл крана: k 0..1; carry — контейнер на крюке, lift — насколько поднят, out — насколько вынесена стрела
export function craneState(t: number) {
  const k = (t % CRANE_P) / CRANE_P;
  return {
    k,
    carry: k < 0.55,
    lift: k < 0.12 ? k / 0.12 : k < 0.45 ? 1 : k < 0.55 ? 1 - (k - 0.45) / 0.1 : 0,
    out: k < 0.12 ? 0 : k < 0.45 ? ease((k - 0.12) / 0.33) : k < 0.55 ? 1 : 1 - ease((k - 0.55) / 0.45),
  };
}

// точка корабля в мире
export function shipPt(s: { x: number; y: number; a: number }, lx: number, ly: number): { x: number; y: number } {
  const c = Math.cos(s.a);
  const n = Math.sin(s.a);
  return { x: s.x + c * lx - n * ly, y: s.y + n * lx + c * ly };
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

// контейнер по центру (x, y); tier 2 — второй ярус: тень и светлая кромка
function box(x: number, y: number, w: number, h: number, col: string, tier = 1) {
  if (tier === 2) {
    X.fillStyle = "rgba(0,0,0,.4)";
    X.fillRect(x - w / 2 + 5, y - h / 2 + 5, w, h);
  }
  rr(x - w / 2, y - h / 2, w, h, 1.5);
  fs(col, OL, 1.5);
  X.strokeStyle = "rgba(0,0,0,.26)";
  X.lineWidth = 1.2;
  X.beginPath();
  if (h > w) {
    for (let k = y - h / 2 + 5; k < y + h / 2; k += 5) {
      X.moveTo(x - w / 2 + 2, k);
      X.lineTo(x + w / 2 - 2, k);
    }
  } else {
    for (let k = x - w / 2 + 5; k < x + w / 2; k += 5) {
      X.moveTo(k, y - h / 2 + 2);
      X.lineTo(k, y + h / 2 - 2);
    }
  }
  X.stroke();
  X.fillStyle = "rgba(255,255,255,.14)";
  X.fillRect(x - w / 2 + 1, y - h / 2 + 1, w - 2, 2.5);
  X.fillRect(x - w / 2 + 1, y - h / 2 + 1, 2.5, h - 2);
  if (tier === 2) {
    X.fillStyle = "rgba(255,255,255,.1)";
    X.fillRect(x - w / 2, y - h / 2, w, h);
  }
}

// башня: "twin" — спарка, "heavy" — толстая спарка; aim в осях корабля
function turret(x: number, y: number, aim: number, rec: number, style: "twin" | "heavy", col: string) {
  X.save();
  X.translate(x, y);
  X.rotate(aim);
  const R = style === "heavy" ? 27 : 21;
  X.fillStyle = "rgba(0,0,0,.35)";
  X.beginPath();
  X.arc(4, 5, R + 2, 0, TAU);
  X.fill();
  const off = style === "heavy" ? 8 : 6.5;
  const th = style === "heavy" ? 8 : 6;
  const L = style === "heavy" ? 66 : 54;
  for (const s of [-1, 1]) {
    rr(-4 - rec, s * off - th / 2, L, th, 2);
    fs("#2f353b", OL, 1.5);
    X.fillStyle = "#14171a";
    X.fillRect(L - 9 - rec, s * off - th / 2 - 1.5, 6, th + 3);
  }
  X.beginPath();
  X.arc(0, 0, R, 0, TAU);
  fs(col, OL, 2);
  X.beginPath();
  X.arc(0, 0, R - 5, Math.PI * 0.95, Math.PI * 1.6);
  X.strokeStyle = "rgba(255,255,255,.18)";
  X.lineWidth = 3;
  X.stroke();
  rr(-R + 6, -6, 12, 12, 2);
  fs("rgba(0,0,0,.28)");
  X.restore();
}

function wake(t: number, k0: number) {
  for (let i = 0; i < 5; i++) {
    const k = (t * 0.6 + i / 5) % 1;
    X.strokeStyle = `rgba(210,235,255,${0.25 * (1 - k) * k0})`;
    X.lineWidth = 3;
    X.beginPath();
    X.ellipse(-335 - k * 30, 0, 10 + k * 25, 60 + k * 30, 0, Math.PI * 0.5, Math.PI * 1.5);
    X.stroke();
  }
}

// крюк с контейнером: поднятый крупнее и с тенью дальше
// rot поворачивает контейнер так, чтобы в мире он лежал как упадёт: вдоль оси x
function hanging(x: number, y: number, lift: number, col: string, rot: number) {
  X.save();
  X.translate(x, y);
  X.rotate(rot);
  X.fillStyle = "rgba(0,0,0,.35)";
  X.fillRect(-BOX_W / 2 + lift * 16, -BOX_H / 2 + lift * 14, BOX_W, BOX_H);
  X.scale(1 + lift * 0.1, 1 + lift * 0.1);
  box(0, 0, BOX_W, BOX_H, col);
  X.strokeStyle = "#111";
  X.lineWidth = 1.5;
  rr(-BOX_W / 2 + 6, -BOX_H / 2 + 5, BOX_W - 12, BOX_H - 10, 2);
  X.stroke();
  X.restore();
}

function hullPath() {
  X.beginPath();
  X.moveTo(-318, -88);
  X.lineTo(170, -95);
  X.lineTo(340, 0);
  X.lineTo(170, 95);
  X.lineTo(-318, 88);
  X.lineTo(-328, 0);
  X.closePath();
}

// контейнер-ловушка: стенки откинуты в стороны, внутри башня
function trapBox(x: number, col: string, open: number) {
  const o = 20 * open;
  for (const s of [-1, 1]) {
    if (o > 0.5) {
      rr(x - 56, s < 0 ? -25 - o : 25, 112, o, 1);
      fs(col, OL, 1.2);
      X.strokeStyle = "rgba(0,0,0,.25)";
      X.lineWidth = 1;
      X.beginPath();
      for (let k = x - 51; k < x + 56; k += 5) {
        X.moveTo(k, s < 0 ? -25 - o : 25);
        X.lineTo(k, s < 0 ? -25 : 25 + o);
      }
      X.stroke();
    }
  }
  rr(x - 56, -25, 112, 50, 1.5);
  fs("#24282d", OL, 1.5);
  rr(x - 56, -25, 6, 50, 1);
  fs(col, OL, 1);
  rr(x + 50, -25, 6, 50, 1);
  fs(col, OL, 1);
}

// крыша закрытой ловушки: пока стенки не откинуты, это обычный контейнер
function trapLid(x: number, col: string, open: number) {
  if (open >= 1) return;
  X.globalAlpha = 1 - open;
  box(x, 0, 112, 50, col);
  X.globalAlpha = 1;
}

function smokeAt(x: number, y: number, t: number, n: number) {
  for (let i = 0; i < n; i++) {
    const k = (t * 0.35 + i / n) % 1;
    X.fillStyle = `rgba(60,62,66,${0.45 * (1 - k)})`;
    X.beginPath();
    X.arc(x - k * 60, y + Math.sin(i * 3 + t) * 6 - k * 40, 10 + k * 22, 0, TAU);
    X.fill();
  }
}

// корабль целиком в мире; hurt 0..1 — насколько разбит (дым и пожары), sink 0..1 — уходит под воду
export function drawShip(ctx: CanvasRenderingContext2D, s: ShipFight, time: number, moving: number) {
  X = ctx;
  const sink = s.stage === "sink" ? clamp((s.t - 2.5) / 3.5, 0, 1) : 0;
  const hurt = 1 - s.hp / s.maxHp;
  ctx.save();
  ctx.translate(s.x, s.y + Math.sin(time * 0.8) * 1.5);
  ctx.rotate(s.a);
  if (sink > 0) {
    ctx.globalAlpha = 1 - sink * 0.85;
    const k = 1 - sink * 0.08;
    ctx.scale(k, k);
  }
  if (moving > 0) wake(time, moving);
  ctx.save();
  ctx.translate(6, 8);
  hullPath();
  ctx.fillStyle = "rgba(0,0,0,.4)";
  ctx.fill();
  ctx.restore();
  hullPath();
  fs("#3c444c", "#2a3036", 8);
  hullPath();
  fs("#5f6973", OL, 2.5);
  // рябой камуфляж
  ctx.save();
  hullPath();
  ctx.clip();
  ctx.fillStyle = "#4a535c";
  ctx.fillRect(-330, -100, 680, 200);
  const zig = [
    [-330, -100, -250, -100, -290, 100, -330, 100],
    [-200, -100, -120, -100, -200, 100, -260, 100],
    [-40, -100, 40, -100, -60, 100, -120, 100],
    [120, -100, 200, -100, 110, 100, 40, 100],
    [260, -100, 340, -100, 280, 100, 200, 100],
  ];
  zig.forEach((p, i) => {
    ctx.fillStyle = i % 2 ? "rgba(25,28,32,.75)" : "rgba(200,206,212,.55)";
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    ctx.lineTo(p[2], p[3]);
    ctx.lineTo(p[4], p[5]);
    ctx.lineTo(p[6], p[7]);
    ctx.closePath();
    ctx.fill();
  });
  ctx.fillStyle = "#555f68";
  ctx.fillRect(-308, -76, 600, 152);
  ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,.14)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-318, -85);
  ctx.lineTo(170, -91);
  ctx.stroke();

  const cs = s.crane ? craneState(s.crane.t) : null;
  const carry = !!cs && !!s.crane?.on && cs.carry;
  // обычные контейнеры посередине: маскировка под торговца
  let i = 0;
  for (const bx of [-30, 85]) {
    for (const by of [-54, 0, 54]) {
      if (!(carry && bx === -30 && by === 54)) box(bx, by, 108, 48, BOX_COLS[i % BOX_COLS.length], i % 3 === 1 ? 2 : 1);
      i++;
    }
  }
  // контейнеры-ловушки с башнями
  trapBox(205, "#a8432f", s.traps);
  trapBox(-150, "#2f5f8a", s.traps);
  SHIP_TURRETS.forEach((tr, j) => turret(tr.x, tr.y, s.aims[j] - s.a, s.rec[j], tr.style, "#5d6670"));
  trapLid(205, "#a8432f", s.traps);
  trapLid(-150, "#2f5f8a", s.traps);

  // бронированная рубка
  const b = SHIP_BRIDGE;
  rr(b.x + 5, b.y + 6, b.w, b.h, 3);
  fs("rgba(0,0,0,.35)");
  ctx.beginPath();
  ctx.moveTo(b.x, b.y + 10);
  ctx.lineTo(b.x + b.w - 14, b.y);
  ctx.lineTo(b.x + b.w, b.y + 20);
  ctx.lineTo(b.x + b.w, b.y + b.h - 20);
  ctx.lineTo(b.x + b.w - 14, b.y + b.h);
  ctx.lineTo(b.x, b.y + b.h - 10);
  ctx.closePath();
  const flash = s.parts.some((p) => p.spart === "bridge" && p.hitFlash > 0);
  fs(flash ? "#c9a07a" : "#6b757f", OL, 2);
  ctx.fillStyle = "rgba(255,255,255,.18)";
  ctx.fillRect(b.x + 4, b.y + 10, b.w - 22, 3);
  ctx.fillStyle = "#14171a";
  for (let y = b.y + 26; y < b.y + b.h - 22; y += 18) ctx.fillRect(b.x + b.w - 7, y, 3, 10);
  ctx.strokeStyle = "rgba(0,0,0,.35)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(b.x + 10, b.y + 22, b.w - 28, b.h - 44);
  // мачта и радар
  ctx.beginPath();
  ctx.arc(b.x + 30, 0, 9, 0, TAU);
  fs("#3a434c", OL, 1.5);
  ctx.save();
  ctx.translate(b.x + 30, 0);
  ctx.rotate(s.stage === "sink" ? 0.6 : time * 2.2);
  rr(-3, -30, 6, 60, 2);
  fs("#c9ced3", OL, 1.2);
  ctx.restore();
  ctx.strokeStyle = "rgba(200,200,200,.5)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(b.x + 30, 0);
  ctx.lineTo(-320, -70);
  ctx.moveTo(b.x + 30, 0);
  ctx.lineTo(-320, 70);
  ctx.stroke();

  // поворотный кран: колонна у борта, стрела меняет вылет
  const px = SHIP_CRANE.x;
  const py = SHIP_CRANE.y;
  const rest = { x: -30, y: 54 };
  let tx = rest.x;
  let ty = rest.y;
  if (s.crane && s.crane.on && cs) {
    // точка сброса в осях корабля
    const dx = s.crane.tx - s.x;
    const dy = s.crane.ty - s.y;
    const c = Math.cos(-s.a);
    const n = Math.sin(-s.a);
    const lx = c * dx - n * dy;
    const ly = n * dx + c * dy;
    tx = rest.x + (lx - rest.x) * cs.out;
    ty = rest.y + (ly - rest.y) * cs.out;
  }
  const a = Math.atan2(ty - py, tx - px);
  const r = Math.hypot(tx - px, ty - py);
  ctx.fillStyle = "rgba(0,0,0,.3)";
  ctx.save();
  ctx.translate(px + 10, py + 12);
  ctx.rotate(a);
  ctx.fillRect(0, -8, r, 16);
  ctx.restore();
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(a);
  rr(-34, -12, 30, 24, 3);
  fs("#4a525c", OL, 1.5);
  rr(0, -7, r, 14, 3);
  fs("#e0b02a", OL, 1.5);
  ctx.strokeStyle = "rgba(0,0,0,.35)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let k = 6; k < r - 6; k += 12) {
    ctx.moveTo(k, -7);
    ctx.lineTo(k + 12, 7);
  }
  ctx.stroke();
  ctx.restore();
  ctx.beginPath();
  ctx.arc(px, py, 16, 0, TAU);
  fs("#c08f14", OL, 2);
  rr(px - 8, py - 6, 16, 12, 2);
  fs("#2c4a66", OL, 1);
  if (carry && cs) hanging(tx, ty, cs.lift, "#7a3e6e", -s.a);

  // дым и пожары по мере повреждений
  if (hurt > 0.3 || s.stage === "sink") {
    smokeAt(-200, -30, time, 4);
    if (hurt > 0.6 || s.stage === "sink") smokeAt(120, 40, time + 0.4, 4);
    for (const [fx, fy] of [[-230, 50], [60, -60], [250, 20]] as const) {
      if (hurt < 0.5 && fx !== -230) continue;
      const f = 0.6 + 0.4 * Math.sin(time * 11 + fx);
      ctx.fillStyle = `rgba(255, ${Math.round(120 + 60 * f)}, 40, ${0.6 * f})`;
      ctx.beginPath();
      ctx.arc(fx, fy, 8 + 6 * f, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
  ctx.globalAlpha = 1;
  // пузыри и круги на воде, пока тонет
  if (sink > 0 && sink < 1) {
    for (let k = 0; k < 8; k++) {
      const q = (time * 0.8 + k / 8) % 1;
      const p = shipPt(s, -280 + k * 80, Math.sin(k * 2.3) * 50);
      ctx.strokeStyle = `rgba(210,235,255,${0.4 * (1 - q) * (1 - sink)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 8 + q * 30, 0, TAU);
      ctx.stroke();
    }
  }
}

// красная рамка и тень на месте падения контейнера
export function drawCraneMark(ctx: CanvasRenderingContext2D, s: ShipFight, time: number) {
  const c = s.crane;
  if (!c || !c.on) return;
  const k = craneState(c.t).k;
  if (k <= 0.25 || k >= 0.55) return;
  ctx.fillStyle = `rgba(0,0,0,${0.15 + (k - 0.25)})`;
  ctx.fillRect(c.tx - BOX_W / 2, c.ty - BOX_H / 2, BOX_W, BOX_H);
  ctx.strokeStyle = `rgba(255,60,40,${0.6 + 0.4 * Math.sin(time * 20)})`;
  ctx.lineWidth = 4;
  ctx.strokeRect(c.tx - BOX_W / 2 - 6, c.ty - BOX_H / 2 - 6, BOX_W + 12, BOX_H + 12);
}

// плиты двора над каналом, ворота шлюза, кнехты, маячки тревоги; поверх пола Порта
export function drawCanal(ctx: CanvasRenderingContext2D, c: PortCanal, time: number, drawBox: (o: Obstacle) => void) {
  const o = c.rect;
  if (c.open < 1) {
    // вода в щели между плитами, плиты уезжают под края канала вместе с контейнерами
    const gap = c.open * o.w;
    const mid = o.x + o.w / 2;
    ctx.fillStyle = "#0f2a3c";
    ctx.fillRect(mid - gap / 2, o.y, gap, o.h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(o.x, o.y, o.w, o.h);
    ctx.clip();
    for (const side of [-1, 1] as const) {
      const x0 = side < 0 ? o.x - (gap / 2) : mid + gap / 2;
      ctx.fillStyle = "#2c2f33";
      ctx.fillRect(x0, o.y, o.w / 2, o.h);
      // кромка плиты с жёлто-чёрной разметкой
      const ex = side < 0 ? x0 + o.w / 2 - 18 : x0;
      for (let y = o.y; y < o.y + o.h; y += 36) {
        ctx.fillStyle = "#d9b02a";
        ctx.fillRect(ex, y, 18, 18);
        ctx.fillStyle = "#1a1a1a";
        ctx.fillRect(ex, y + 18, 18, 18);
      }
      ctx.strokeStyle = "rgba(255,255,255,0.05)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let y = o.y + 70; y < o.y + o.h; y += 70) {
        ctx.moveTo(x0, y);
        ctx.lineTo(x0 + o.w / 2, y);
      }
      ctx.stroke();
    }
    for (const r of c.ride) {
      const dx = (r.side * gap) / 2;
      ctx.save();
      ctx.translate(dx, 0);
      ctx.fillStyle = "rgba(0,0,0,0.32)";
      ctx.fillRect(r.o.x + 5, r.o.y + 7, r.o.w, r.o.h);
      drawBox(r.o);
      ctx.restore();
    }
    ctx.restore();
  }
  if (c.open > 0) {
    // набережные по краям канала и в тупике, с кнехтами
    ctx.fillStyle = "#4c5157";
    ctx.fillRect(o.x - 14, o.y + 24, 14, o.h - 24);
    ctx.fillRect(o.x + o.w, o.y + 24, 14, o.h - 24);
    ctx.fillRect(o.x - 14, o.y + o.h, o.w + 28, 14);
    ctx.fillStyle = "#2b2e32";
    for (let y = o.y + 90; y < o.y + o.h - 20; y += 110) {
      for (const x of [o.x - 7, o.x + o.w + 7]) {
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, TAU);
        ctx.fill();
      }
    }
    for (let x = o.x + 40; x < o.x + o.w; x += 95) {
      ctx.beginPath();
      ctx.arc(x, o.y + o.h + 7, 6, 0, TAU);
      ctx.fill();
    }
  }
  // ворота шлюза: две створки сходятся поперёк канала
  const g = c.lock;
  if (c.gate !== "open" && c.gate !== "broken") {
    const half = (g.w / 2) * c.gateK;
    for (const side of [-1, 1]) {
      const x0 = side < 0 ? g.x : g.x + g.w - half;
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fillRect(x0 + 4, g.y + 6, half, g.h);
      ctx.fillStyle = "#4e555c";
      ctx.fillRect(x0, g.y, half, g.h);
      ctx.strokeStyle = OL;
      ctx.lineWidth = 2;
      ctx.strokeRect(x0, g.y, half, g.h);
      ctx.strokeStyle = "rgba(0,0,0,0.3)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = x0 + 16; x < x0 + half - 4; x += 16) {
        ctx.moveTo(x, g.y + 4);
        ctx.lineTo(x, g.y + g.h - 4);
      }
      ctx.stroke();
      ctx.fillStyle = "#d9b02a";
      ctx.fillRect(x0, g.y, half, 6);
      ctx.fillRect(x0, g.y + g.h - 6, half, 6);
    }
    if (c.gateK >= 1) {
      ctx.fillStyle = "#1a1a1a";
      ctx.fillRect(g.x + g.w / 2 - 2, g.y, 4, g.h);
    }
  } else if (c.gate === "broken") {
    // обломки створок у стенок канала
    ctx.fillStyle = "#3a3f45";
    ctx.save();
    for (const [x, y, a] of [[g.x + 18, g.y + 40, 0.5], [g.x + g.w - 22, g.y + 36, -0.6]] as const) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a);
      ctx.fillRect(-14, -40, 28, 80);
      ctx.strokeStyle = OL;
      ctx.lineWidth = 2;
      ctx.strokeRect(-14, -40, 28, 80);
      ctx.restore();
    }
    ctx.restore();
  }
  // маячки тревоги по углам канала
  if (c.alarm > 0 && Math.floor(time * 5) % 2 === 0) {
    for (const [x, y] of [[o.x, o.y], [o.x + o.w, o.y], [o.x, o.y + o.h], [o.x + o.w, o.y + o.h]]) {
      const gr = ctx.createRadialGradient(x, y, 4, x, y, 120);
      gr.addColorStop(0, "rgba(255,60,30,.35)");
      gr.addColorStop(1, "rgba(255,60,30,0)");
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(x, y, 120, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "#ff3b2a";
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, TAU);
      ctx.fill();
    }
  }
}
