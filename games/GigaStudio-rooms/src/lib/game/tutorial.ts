// Обучение первого запуска: три действия прямо на поле, пока враги ждут за дверью.
// Здесь ход обучения и рисунки на холсте (цель, метка, направление рывка);
// что именно нажимать, показывает плашка src/components/game/tutorial-plate.tsx.
import type { Obstacle, Tank, TutStep, Vec } from "./types";

export const TUT_STEPS: TutStep[] = ["fire", "drive", "dash"];

export interface Tutorial {
  step: TutStep;
  t: number; // время текущего шага
  okT: number; // шаг выполнен: сколько ещё показывать «готово»
  target: Obstacle; // бочка для первого выстрела
  spot: Vec; // метка, до которой доехать
  moved: number; // сколько проехал с начала обучения
  last: Vec;
  dashed: boolean;
}

const OK_TIME = 0.6;
const GIVE_UP = 30; // застрявшего на одном шаге дольше не держим
const SPOT_R = 46;

export function newTutorial(target: Obstacle, spot: Vec, p: Tank): Tutorial {
  return { step: "fire", t: 0, okT: 0, target, spot, moved: 0, last: { x: p.x, y: p.y }, dashed: false };
}

function stepDone(u: Tutorial, p: Tank): boolean {
  if (u.t > GIVE_UP) return true;
  if (u.step === "fire") return u.target.destroyed;
  if (u.step === "drive") return Math.hypot(p.x - u.spot.x, p.y - u.spot.y) < SPOT_R + p.radius * 0.6;
  return u.dashed;
}

// то, что игрок уже показал сам, отдельным шагом не спрашиваем
function known(u: Tutorial, step: TutStep): boolean {
  return step === "drive" ? u.moved > 320 : step === "dash" ? u.dashed : false;
}

// ok: шаг только что выполнен; end: обучение закончено
export function stepTutorial(u: Tutorial, p: Tank, dt: number): "wait" | "ok" | "end" {
  u.moved += Math.hypot(p.x - u.last.x, p.y - u.last.y);
  u.last = { x: p.x, y: p.y };
  if (u.okT > 0) {
    u.okT -= dt;
    if (u.okT > 0) return "wait";
    let i = TUT_STEPS.indexOf(u.step) + 1;
    while (i < TUT_STEPS.length && known(u, TUT_STEPS[i])) i++;
    if (i >= TUT_STEPS.length) return "end";
    u.step = TUT_STEPS[i];
    u.t = 0;
    return "wait";
  }
  u.t += dt;
  if (!stepDone(u, p)) return "wait";
  u.okT = OK_TIME;
  return "ok";
}

const TAU = Math.PI * 2;
const GOLD = "#ffd257";
const GREEN = "#8df29b";

// at: мировая точка в пиксели экрана; k: масштаб камеры
export function drawTutorial(ctx: CanvasRenderingContext2D, u: Tutorial, p: Tank, at: (x: number, y: number) => Vec, k: number, time: number) {
  if (u.okT > 0) return;
  const me = at(p.x, p.y);
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (u.step === "fire") {
    const o = u.target;
    const q = at(o.x + o.w / 2, o.y + o.h / 2);
    path(ctx, me, q, p.radius * k * 1.9, 34 * k, GOLD, time);
    reticle(ctx, q, 30 * k + 3 * Math.sin(time * 5), GOLD, time);
    pointer(ctx, q.x, q.y - 46 * k, GOLD, time);
  } else if (u.step === "drive") {
    const q = at(u.spot.x, u.spot.y);
    path(ctx, me, q, p.radius * k * 1.9, SPOT_R * k + 4, GREEN, time);
    ctx.fillStyle = "rgba(141, 242, 155, 0.16)";
    ctx.beginPath();
    ctx.arc(q.x, q.y, SPOT_R * k, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = GREEN;
    ctx.lineWidth = 3;
    ctx.stroke();
    // волна от центра метки
    const w = (time * 0.8) % 1;
    ctx.globalAlpha = 1 - w;
    ctx.beginPath();
    ctx.arc(q.x, q.y, SPOT_R * k * (0.2 + 0.9 * w), 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = 1;
    pointer(ctx, q.x, q.y - 14, GREEN, time);
  } else {
    // рывок идёт по корпусу: шевроны перед танком
    ctx.translate(me.x, me.y);
    ctx.rotate(p.hull);
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 5;
    for (let i = 0; i < 3; i++) {
      const phase = (time * 1.6 + i / 3) % 1;
      const x = (p.radius * 2.6 + phase * 110) * k;
      ctx.globalAlpha = Math.sin(phase * Math.PI);
      ctx.beginPath();
      ctx.moveTo(x - 9, -13);
      ctx.lineTo(x + 5, 0);
      ctx.lineTo(x - 9, 13);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// дверь открыта: стрелка у танка показывает, куда ехать, а у самой двери бегут шевроны
export function drawExitHint(ctx: CanvasRenderingContext2D, door: Vec, p: Tank, at: (x: number, y: number) => Vec, k: number, time: number) {
  const q = at(door.x, door.y);
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let i = 0; i < 3; i++) {
    const phase = (time * 0.9 + i / 3) % 1;
    const y = q.y + (190 - phase * 150) * k;
    ctx.globalAlpha = Math.sin(phase * Math.PI) * 0.9;
    for (const [style, width] of [["rgba(8, 10, 6, 0.6)", 11], [GREEN, 6]] as const) {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(q.x - 40 * k, y + 22 * k);
      ctx.lineTo(q.x, y);
      ctx.lineTo(q.x + 40 * k, y + 22 * k);
      ctx.stroke();
    }
  }
  ctx.restore();
  drawArrowTo(ctx, door, p, at, k, time, GREEN);
}

// стрелка рядом с танком в сторону цели; вблизи цель видна сама
export function drawArrowTo(ctx: CanvasRenderingContext2D, to: Vec, p: Tank, at: (x: number, y: number) => Vec, k: number, time: number, color: string) {
  if (Math.hypot(to.x - p.x, to.y - p.y) < 330) return;
  const me = at(p.x, p.y);
  ctx.save();
  ctx.translate(me.x, me.y);
  ctx.rotate(Math.atan2(to.y - p.y, to.x - p.x));
  ctx.translate((p.radius * 2.7 + Math.abs(Math.sin(time * 4)) * 8) * k, 0);
  ctx.fillStyle = color;
  ctx.strokeStyle = "#0d100a";
  ctx.lineWidth = 3;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(20, 0);
  ctx.lineTo(0, -13);
  ctx.lineTo(6, 0);
  ctx.lineTo(0, 13);
  ctx.closePath();
  ctx.stroke();
  ctx.fill();
  ctx.restore();
}

// бегущий пунктир от танка к цели
function path(ctx: CanvasRenderingContext2D, a: Vec, b: Vec, from: number, to: number, color: string, time: number) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < from + to + 8) return;
  const dx = (b.x - a.x) / len;
  const dy = (b.y - a.y) / len;
  ctx.setLineDash([9, 11]);
  ctx.lineDashOffset = -time * 46;
  for (const [style, width] of [["rgba(8, 10, 6, 0.6)", 7], [color, 3.5]] as const) {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(a.x + dx * from, a.y + dy * from);
    ctx.lineTo(b.x - dx * to, b.y - dy * to);
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

function reticle(ctx: CanvasRenderingContext2D, c: Vec, r: number, color: string, time: number) {
  for (const [style, width] of [["rgba(8, 10, 6, 0.6)", 7], [color, 3.5]] as const) {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    for (let i = 0; i < 4; i++) {
      const a = time * 0.7 + (i * TAU) / 4;
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, a, a + 0.95);
      ctx.stroke();
    }
  }
}

// подпрыгивающая стрелка остриём вниз в точку (x, y)
function pointer(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, time: number) {
  const dy = -Math.abs(Math.sin(time * 4)) * 9;
  ctx.fillStyle = color;
  ctx.strokeStyle = "#0d100a";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x, y + dy);
  ctx.lineTo(x - 13, y + dy - 15);
  ctx.lineTo(x - 5, y + dy - 15);
  ctx.lineTo(x - 5, y + dy - 29);
  ctx.lineTo(x + 5, y + dy - 29);
  ctx.lineTo(x + 5, y + dy - 15);
  ctx.lineTo(x + 13, y + dy - 15);
  ctx.closePath();
  ctx.stroke();
  ctx.fill();
}
