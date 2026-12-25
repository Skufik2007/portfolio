// Вид снарядов игрока по усилениям башни. Своя связка двух усилений
// рисуется отдельным обликом, иначе слои усилений накладываются.
import { COMBO_DEFS, COMBOS, type Beam, type Bullet, type ComboId, type ModId, type ModSlot } from "./types";

const TAU = Math.PI * 2;

interface Fx {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  r: number;
  grow: number;
  color: string;
  kind: "dot" | "ring" | "flake" | "puff";
}

// след снарядов живёт только в отрисовке и на игру не влияет
const fx: Fx[] = [];
let lastT = 0;

function addFx(o: Partial<Fx> & Pick<Fx, "x" | "y" | "color">) {
  if (fx.length > 500) return;
  fx.push({ vx: 0, vy: 0, life: 0.4, max: 0.4, r: 1.5, grow: 0, kind: "dot", ...o });
}

// След рождается через равные отрезки пути снаряда, а не раз в кадр по жребию:
// иначе при быстром снаряде он рассыпается на редкие точки и выглядит дёргано.
// seg — путь снаряда с прошлой отрисовки, acc — сколько осталось до следующей порции у каждого источника
interface Seg {
  x0: number;
  y0: number;
  dx: number;
  dy: number;
  d: number;
  sp: number;
  acc: Record<string, number>;
}
const segs = new WeakMap<Bullet, { x: number; y: number; acc: Record<string, number> }>();
let cur: Seg | null = null;

function segOf(b: Bullet): Seg {
  let s = segs.get(b);
  if (!s) {
    s = { x: b.x, y: b.y, acc: {} };
    segs.set(b, s);
  }
  let dx = b.x - s.x;
  let dy = b.y - s.y;
  // скачок (снаряд не рисовался или перенесён): след через разрыв не тянем
  if (dx * dx + dy * dy > 150 * 150) {
    s.x = b.x - b.vx / 60;
    s.y = b.y - b.vy / 60;
    dx = b.x - s.x;
    dy = b.y - s.y;
  }
  const seg = { x0: s.x, y0: s.y, dx, dy, d: Math.hypot(dx, dy), sp: Math.hypot(b.vx, b.vy) || 1, acc: s.acc };
  s.x = b.x;
  s.y = b.y;
  return seg;
}

// f(x, y) — точка головы снаряда на пути; рождённые в начале отрезка частицы доживают своё время
function emit(key: string, step: number, f: (x: number, y: number) => void) {
  const s = cur;
  if (!s) return;
  let p = s.acc[key] ?? 0;
  for (; p <= s.d; p += step) {
    const t = s.d ? p / s.d : 1;
    const n = fx.length;
    f(s.x0 + s.dx * t, s.y0 + s.dy * t);
    const age = (s.d - p) / s.sp;
    for (let i = n; i < fx.length; i++) {
      const q = fx[i];
      q.x += q.vx * age;
      q.y += q.vy * age;
      q.life -= age;
    }
  }
  s.acc[key] = p - s.d;
}

function rgba(hex: string, a: number): string {
  const h = hex.replace("#", "");
  return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`;
}

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, a: number) {
  ctx.fillStyle = rgba(color, a);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

// короткая дрожащая молния из точки
function arc(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  len: number,
  a: number,
  color: string,
  w: number,
) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(x, y);
  for (let i = 1; i <= 3; i++) {
    const k = (len * i) / 3;
    ctx.lineTo(
      x + Math.cos(a) * k + (Math.random() - 0.5) * 6,
      y + Math.sin(a) * k + (Math.random() - 0.5) * 6,
    );
  }
  ctx.stroke();
}

function comboOf(ids: ModId[]): ComboId | null {
  if (ids.length < 2) return null;
  for (const c of COMBOS) {
    if (ids.includes(c.parts[0] as ModId) && ids.includes(c.parts[1] as ModId)) return c.id;
  }
  return null;
}

// то же без временных массивов: ищем по слотам напрямую
function hasMod(mods: ModSlot[], id: string): boolean {
  for (let i = 0; i < mods.length; i++) if (mods[i].id === id) return true;
  return false;
}
function comboOfSlots(mods: ModSlot[]): ComboId | null {
  if (mods.length < 2) return null;
  for (const c of COMBOS) {
    if (hasMod(mods, c.parts[0]) && hasMod(mods, c.parts[1])) return c.id;
  }
  return null;
}

// ---- облик отдельных усилений; рисуется в системе снаряда: +x вперёд ----

type Look = (ctx: CanvasRenderingContext2D, b: Bullet, t: number, big: number) => void;

const LOOKS: Record<ModId, Look> = {
  // шаровая молния с орбитой искр
  electro(ctx, _b, t, k) {
    glow(ctx, 0, 0, 9 * k, "#8fd3ff", 0.25);
    glow(ctx, 0, 0, 4.5 * k, "#bfe8ff", 1);
    glow(ctx, 0, 0, 2 * k, "#ffffff", 1);
    for (let i = 0; i < 3; i++) {
      const a = t * 12 + i * 2.1;
      glow(ctx, Math.cos(a) * 9 * k, Math.sin(a) * 9 * k, 1.6, "#e6f7ff", 1);
    }
  },
  // дрожащая кислотная капсула, пускает пузыри
  acid(ctx, b, t, k) {
    const s = 1 + Math.sin(t * 25 + b.px * 0.05) * 0.18;
    ctx.fillStyle = "#7fcf3e";
    ctx.beginPath();
    ctx.ellipse(0, 0, 6 * s * k, (4.5 / s) * k, 0, 0, TAU);
    ctx.fill();
    glow(ctx, 1.5, -1.2, 1.6, "#d9ff9e", 1);
  },
  // длинная ледяная игла
  cryo(ctx, _b, _t, k) {
    glow(ctx, -8 * k, 0, 6 * k, "#bfe9ff", 0.2);
    ctx.fillStyle = "#d8f3ff";
    ctx.beginPath();
    ctx.moveTo(4 * k, 0);
    ctx.lineTo(-20 * k, -2.5 * k);
    ctx.lineTo(-24 * k, 0);
    ctx.lineTo(-20 * k, 2.5 * k);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(4 * k, 0);
    ctx.lineTo(-16 * k, 0);
    ctx.stroke();
  },
  // ударная дуга перед снарядом
  knock(ctx, _b, _t, k) {
    glow(ctx, 0, 0, 5 * k, "#c39bff", 0.3);
    glow(ctx, 0, 0, 2.6 * k, "#efe4ff", 1);
    ctx.strokeStyle = "#d9c4ff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(-3 * k, 0, 10 * k, -1, 1);
    ctx.stroke();
    ctx.strokeStyle = "rgba(217,196,255,0.45)";
    ctx.beginPath();
    ctx.arc(-7 * k, 0, 14 * k, -0.9, 0.9);
    ctx.stroke();
  },
  // искры сыплются назад, их рисует trail
  blast(ctx, _b, _t, k) {
    glow(ctx, 0, 0, 5 * k, "#ff7a2a", 0.3);
    glow(ctx, 0, 0, 2.6 * k, "#ffd27a", 1);
  },
  // огненный шар с языками пламени назад
  fire(ctx, b, t, k) {
    glow(ctx, 0, 0, 8 * k, "#ff5a1a", 0.25);
    for (let i = 0; i < 3; i++) {
      const f = Math.sin(t * 30 + i * 2 + b.px * 0.03) * 1.5;
      ctx.fillStyle = i ? "rgba(255,150,40,0.7)" : "rgba(255,90,20,0.8)";
      ctx.beginPath();
      ctx.moveTo(3 * k, 0);
      ctx.quadraticCurveTo(-4 * k, (-4 + i * 4 + f) * k, -12 * k, (i - 1) * 3 * k + f);
      ctx.quadraticCurveTo(-4 * k, (-1 + i * 2) * k, 3 * k, 0);
      ctx.fill();
    }
    glow(ctx, 0, 0, 3.5 * k, "#ffd27a", 1);
    glow(ctx, 0.5, 0, 1.6 * k, "#ffffff", 1);
  },
  // вращающийся бирюзовый ромб с бликом
  ricochet(ctx, _b, t, k) {
    glow(ctx, 0, 0, 7 * k, "#7fe0d0", 0.25);
    ctx.save();
    ctx.rotate(t * 14);
    ctx.fillStyle = "#bff7ee";
    ctx.beginPath();
    ctx.moveTo(0, -5 * k);
    ctx.lineTo(5 * k, 0);
    ctx.lineTo(0, 5 * k);
    ctx.lineTo(-5 * k, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  },
  // узкий серебристый сердечник с конусом ударной волны
  pierce(ctx, _b, _t, k) {
    ctx.fillStyle = "#f2f2f8";
    ctx.beginPath();
    ctx.moveTo(7 * k, 0);
    ctx.lineTo(-10 * k, -1.6 * k);
    ctx.lineTo(-10 * k, 1.6 * k);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(230,230,245,0.6)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-2 * k, -6 * k);
    ctx.lineTo(8 * k, 0);
    ctx.lineTo(-2 * k, 6 * k);
    ctx.stroke();
  },
  // капсула с тремя суббоеприпасами вокруг
  cluster(ctx, _b, t, k) {
    ctx.fillStyle = "#c9a227";
    ctx.beginPath();
    ctx.ellipse(0, 0, 6 * k, 3.6 * k, 0, 0, TAU);
    ctx.fill();
    for (let i = 0; i < 3; i++) {
      const a = t * 8 + (i * TAU) / 3;
      glow(ctx, Math.cos(a) * 3 * k, Math.sin(a) * 2 * k, 1.5 * k, "#fff0a0", 1);
    }
  },
  // вытянутая трасса: чем дальше летит, тем длиннее
  kinetic(ctx, b, _t, k) {
    const len = (10 + Math.min(34, (b.travel ?? 0) * 0.06)) * k;
    ctx.strokeStyle = "rgba(255,111,154,0.35)";
    ctx.lineWidth = 6 * k;
    ctx.beginPath();
    ctx.moveTo(2, 0);
    ctx.lineTo(-len, 0);
    ctx.stroke();
    ctx.strokeStyle = "#ffd6e4";
    ctx.lineWidth = 2 * k;
    ctx.beginPath();
    ctx.moveTo(3, 0);
    ctx.lineTo(-len * 0.7, 0);
    ctx.stroke();
    glow(ctx, 2, 0, 2.4 * k, "#ffffff", 1);
  },
};

// осколок кассеты: маленький кувыркающийся обломок
function drawFrag(ctx: CanvasRenderingContext2D, b: Bullet, t: number) {
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(t * 25 + b.px * 0.1);
  glow(ctx, 0, 0, 4, "#ffd84a", 0.3);
  ctx.fillStyle = "#ffe98a";
  ctx.beginPath();
  ctx.moveTo(3, 0);
  ctx.lineTo(-2, -2);
  ctx.lineTo(-1, 2);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// ---- облики связок ----

const COMBO_LOOKS: Partial<Record<ComboId, (ctx: CanvasRenderingContext2D, b: Bullet, t: number, k: number, a: number) => void>> = {
  // лёд, обвитый молниями
  superconduct(ctx, b, t, k, a) {
    glow(ctx, 0, 0, 10 * k, "#bff4ff", 0.2);
    ctx.save();
    ctx.rotate(t * 6);
    ctx.fillStyle = "#f2fcff";
    ctx.beginPath();
    ctx.moveTo(0, -6 * k);
    ctx.lineTo(4 * k, 0);
    ctx.lineTo(0, 6 * k);
    ctx.lineTo(-4 * k, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    for (let i = 0; i < 3; i++) {
      const s = t * 9 + i * 2.1;
      arc(ctx, Math.cos(s) * 3, Math.sin(s) * 3, 10 * k, s, "#9fe0ff", 1.3);
    }
    emit("sc", 12, (x, y) => {
      const back = a + Math.PI + (Math.random() - 0.5) * 0.8;
      addFx({ x, y, vx: Math.cos(back) * 40, vy: Math.sin(back) * 40, color: "#e6fbff", r: 1.2, kind: "flake" });
    });
  },
  // кислотная капля с молниями внутри
  electrolyte(ctx, b, t, k) {
    const s = 1 + Math.sin(t * 22 + b.px * 0.05) * 0.15;
    glow(ctx, 0, 0, 10 * k, "#c6ff5a", 0.18);
    ctx.fillStyle = "#86d43f";
    ctx.beginPath();
    ctx.ellipse(0, 0, 6.5 * s * k, (5 / s) * k, 0, 0, TAU);
    ctx.fill();
    for (let i = 0; i < 2; i++) arc(ctx, 0, 0, 6 * k, Math.random() * TAU, "#e6fbff", 1.1);
    for (let i = 0; i < 2; i++) {
      const q = t * 10 + i * Math.PI;
      glow(ctx, Math.cos(q) * 10 * k, Math.sin(q) * 10 * k, 1.6, "#eaff9a", 1);
    }
  },
  // кипящая кислота, разбрасывает горячие капли
  splash(ctx, b, t, k, a) {
    const s = 1 + Math.sin(t * 30 + b.px * 0.05) * 0.22;
    glow(ctx, 0, 0, 9 * k, "#ffb347", 0.22);
    ctx.fillStyle = "#a6d93a";
    ctx.beginPath();
    ctx.ellipse(0, 0, 6 * s * k, (4.8 / s) * k, 0, 0, TAU);
    ctx.fill();
    glow(ctx, 0, 0, 2.4 * k, "#fff2a0", 1);
    const back = a + Math.PI;
    let i = 0;
    emit("splash", 5, (x, y) => {
      const d = back + (Math.random() - 0.5) * 1.6;
      const sp = 50 + Math.random() * 70;
      addFx({ x, y, vx: Math.cos(d) * sp, vy: Math.sin(d) * sp, color: i++ % 2 ? "#d8f04a" : "#ffb347", r: 1.4, life: 0.3, max: 0.3 });
    });
  },
  // ледяная игла с фиолетовой ударной дугой
  brittle(ctx, b, t, k) {
    LOOKS.cryo(ctx, b, t, k);
    ctx.strokeStyle = "#e3d9ff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(-1 * k, 0, 9 * k, -1.1, 1.1);
    ctx.stroke();
    // трещинки по игле
    ctx.strokeStyle = "rgba(170,140,255,0.8)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-6 * k, -2 * k);
    ctx.lineTo(-9 * k, 1.5 * k);
    ctx.moveTo(-13 * k, 1.8 * k);
    ctx.lineTo(-16 * k, -1.5 * k);
    ctx.stroke();
  },
  // раскалённое ядро с пульсирующим кольцом
  bowling(ctx, b, t, k, a) {
    const ph = (t * 4) % 1;
    glow(ctx, 0, 0, 7 * k, "#ff9ad5", 0.25);
    glow(ctx, 0, 0, 4.5 * k, "#ff8a5c", 1);
    glow(ctx, -1, -1.2, 1.8 * k, "#ffe0c8", 1);
    ctx.strokeStyle = rgba("#ff9ad5", 1 - ph);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, (6 + ph * 8) * k, 0, TAU);
    ctx.stroke();
    emit("bowl", 9, (x, y) => {
      const d = a + Math.PI + (Math.random() - 0.5) * 1.2;
      addFx({ x, y, vx: Math.cos(d) * 90, vy: Math.sin(d) * 90, color: "#ffcf6b", r: 1.1, life: 0.2, max: 0.2 });
    });
  },
  // ледяная игла в кислоте, за ней пар
  steam(ctx, b, t, k, a) {
    const s = 1 + Math.sin(t * 20 + b.px * 0.05) * 0.12;
    ctx.fillStyle = "rgba(127,207,62,0.55)";
    ctx.beginPath();
    ctx.ellipse(-6 * k, 0, 10 * s * k, 4.5 * k, 0, 0, TAU);
    ctx.fill();
    LOOKS.cryo(ctx, b, t, k);
    emit("steam", 8, (x, y) => {
      const d = a + Math.PI + (Math.random() - 0.5) * 0.5;
      addFx({ x: x - Math.cos(a) * 14, y: y - Math.sin(a) * 14, vx: Math.cos(d) * 20, vy: Math.sin(d) * 20 - 10, color: "#e8f3ea", r: 2.5, grow: 7, life: 0.6, max: 0.6, kind: "puff" });
    });
  },
  // ледяная игла с раскалённым остриём, сыплет и снежинки, и искры
  thermoshock(ctx, b, t, k, a) {
    LOOKS.cryo(ctx, b, t, k);
    glow(ctx, 3 * k, 0, 6 * k, "#ff5a1a", 0.35);
    glow(ctx, 3 * k, 0, 2.6 * k, "#ffd27a", 1);
    emit("thermo", 9, (x, y) => {
      const d = a + Math.PI + (Math.random() - 0.5) * 1;
      const hot = Math.random() < 0.5;
      addFx({ x, y, vx: Math.cos(d) * 50, vy: Math.sin(d) * 50, color: hot ? "#ff9a4a" : "#e6fbff", r: 1.3, life: 0.3, max: 0.3, kind: hot ? "dot" : "flake" });
    });
  },
  // горящая кислотная капсула
  napalm(ctx, b, t, k, a) {
    glow(ctx, 0, 0, 10 * k, "#ff7a2a", 0.22);
    LOOKS.acid(ctx, b, t, k);
    for (let i = 0; i < 2; i++) {
      const f = Math.sin(t * 28 + i * 3) * 2;
      ctx.fillStyle = "rgba(255,130,30,0.75)";
      ctx.beginPath();
      ctx.moveTo(-3 * k, (i ? 2 : -2) * k);
      ctx.quadraticCurveTo(-8 * k, (i ? 5 : -5) * k + f, -13 * k, f);
      ctx.lineTo(-3 * k, 0);
      ctx.fill();
    }
    emit("napalm", 9, (x, y) => {
      const d = a + Math.PI + (Math.random() - 0.5) * 1;
      addFx({ x, y, vx: Math.cos(d) * 30, vy: Math.sin(d) * 30 + 20, color: Math.random() < 0.5 ? "#c8ff8a" : "#ff9a4a", r: 1.6, life: 0.4, max: 0.4 });
    });
  },
  // ромб рикошета в молниях
  chainReaction(ctx, b, t, k) {
    LOOKS.ricochet(ctx, b, t, k);
    for (let i = 0; i < 3; i++) arc(ctx, 0, 0, 9 * k, t * 10 + (i * TAU) / 3, "#9ff0ff", 1.2);
  },
  // ромб рикошета с фиолетовой ударной дугой
  billiard(ctx, b, t, k) {
    LOOKS.ricochet(ctx, b, t, k);
    ctx.strokeStyle = b.billiard ? "#efe4ff" : "#c0b0ff";
    ctx.lineWidth = b.billiard ? 2.6 : 1.8;
    ctx.beginPath();
    ctx.arc(-2 * k, 0, 10 * k, -1, 1);
    ctx.stroke();
  },
  // раскалённый бронебойный сердечник с кольцом
  apHe(ctx, b, t, k, a) {
    glow(ctx, 0, 0, 7 * k, "#ff8a3a", 0.25);
    LOOKS.pierce(ctx, b, t, k);
    glow(ctx, 6 * k, 0, 2.6 * k, "#ffb36b", 1);
    const ph = (t * 5) % 1;
    ctx.strokeStyle = rgba("#ffc890", 1 - ph);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, (4 + ph * 7) * k, 0, TAU);
    ctx.stroke();
    emit("aphe", 11, (x, y) => {
      const d = a + Math.PI + (Math.random() - 0.5) * 0.8;
      addFx({ x, y, vx: Math.cos(d) * 80, vy: Math.sin(d) * 80, color: "#ffcf6b", r: 1.1, life: 0.2, max: 0.2 });
    });
  },
  // кассета с бирюзовой каймой: осколки потом скачут от стен
  shrapnel(ctx, b, t, k) {
    glow(ctx, 0, 0, 8 * k, "#7fe0d0", 0.2);
    LOOKS.cluster(ctx, b, t, k);
    ctx.strokeStyle = "#bff7ee";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0, 0, 7.5 * k, 5 * k, 0, 0, TAU);
    ctx.stroke();
  },
  // трасса со звуковым конусом впереди
  supersonic(ctx, b, t, k) {
    LOOKS.kinetic(ctx, b, t, k);
    ctx.strokeStyle = "rgba(255,230,240,0.85)";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-4 * k, -7 * k);
    ctx.lineTo(6 * k, 0);
    ctx.lineTo(-4 * k, 7 * k);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,230,240,0.4)";
    ctx.beginPath();
    ctx.moveTo(-9 * k, -10 * k);
    ctx.lineTo(1 * k, 0);
    ctx.lineTo(-9 * k, 10 * k);
    ctx.stroke();
  },
  // трасса с ударной дугой, дуга растёт с дальностью
  ramShell(ctx, b, t, k) {
    LOOKS.kinetic(ctx, b, t, k);
    const r = (7 + Math.min(8, (b.travel ?? 0) * 0.015)) * k;
    ctx.strokeStyle = "#ff9ac8";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(-r * 0.4, 0, r, -1, 1);
    ctx.stroke();
  },
};

// true — снаряд нарисован здесь
export function drawModBullet(
  ctx: CanvasRenderingContext2D,
  b: Bullet,
  mods: ModSlot[],
  t: number,
): boolean {
  if (b.sing) {
    // тёмное ядро с фиолетовыми кольцами
    glow(ctx, b.x, b.y, 12, "#b48cff", 0.25);
    ctx.fillStyle = "#1a0d2e";
    ctx.beginPath();
    ctx.arc(b.x, b.y, 5.5, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "#d9c4ff";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(b.x, b.y, 8 + Math.sin(t * 20) * 1.5, t * 8, t * 8 + 4);
    ctx.stroke();
    return true;
  }
  if (b.src === "frag") {
    drawFrag(ctx, b, t);
    return true;
  }
  if (!mods.length) return false;
  const a = Math.atan2(b.vy, b.vx);
  const k = b.big ? 1.25 : 1;
  const combo = comboOfSlots(mods);
  cur = segOf(b);
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(a);
  if (combo && COMBO_LOOKS[combo]) {
    COMBO_LOOKS[combo]!(ctx, b, t, k, a);
  } else {
    // без связки: облики накладываются, первый слот сверху
    for (let i = mods.length - 1; i >= 0; i--) LOOKS[mods[i].id](ctx, b, t, k);
  }
  ctx.restore();
  cur = null;
  return true;
}

// ---- луч рельсотрона ----

const RAIL_COLOR: Record<ModId, string> = {
  electro: "#8fd3ff",
  acid: "#9be15d",
  cryo: "#cfefff",
  knock: "#c39bff",
  blast: "#ff9a4a",
  fire: "#ff6a2a",
  ricochet: "#7fe0d0",
  pierce: "#e8e8f0",
  cluster: "#ffd84a",
  kinetic: "#ff6f9a",
};

function strokeLine(ctx: CanvasRenderingContext2D, len: number, color: string, w: number) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(len, 0);
  ctx.stroke();
}

// слои луча рисуются в системе луча: +x вдоль выстрела, y поперёк
const RAIL_LAYERS: Record<ModId, (ctx: CanvasRenderingContext2D, len: number, t: number, a: number) => void> = {
  // две дрожащие молнии обвивают луч
  electro(ctx, len, _t, a) {
    for (let k = 0; k < 2; k++) {
      ctx.strokeStyle = rgba(k ? "#e6f7ff" : "#8fd3ff", a);
      ctx.lineWidth = k ? 1.2 : 1.8;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      for (let x = 16; x < len; x += 16) ctx.lineTo(x, (Math.random() - 0.5) * 16);
      ctx.lineTo(len, 0);
      ctx.stroke();
    }
  },
  // кислотная струя волной вокруг луча
  acid(ctx, len, t, a) {
    for (const s of [1, -1]) {
      ctx.strokeStyle = rgba("#9be15d", a * 0.9);
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let x = 0; x <= len; x += 6) {
        const y = s * Math.sin(x * 0.09 + t * 24) * 4;
        if (x) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
  },
  // ледяные шипы торчат из луча то в одну, то в другую сторону
  cryo(ctx, len, _t, a) {
    ctx.fillStyle = rgba("#e6f8ff", a);
    for (let x = 14, i = 0; x < len; x += 24, i++) {
      const s = i % 2 ? 1 : -1;
      const h = (5 + (i % 3) * 2) * s;
      ctx.beginPath();
      ctx.moveTo(x - 3, 0);
      ctx.lineTo(x + 2, h);
      ctx.lineTo(x + 5, 0);
      ctx.closePath();
      ctx.fill();
    }
  },
  // ударные дуги бегут по лучу вперёд
  knock(ctx, len, t, a) {
    ctx.strokeStyle = rgba("#d9c4ff", a);
    ctx.lineWidth = 1.8;
    for (let x = (t * 520) % 34; x < len; x += 34) {
      ctx.beginPath();
      ctx.arc(x - 8, 0, 9, -1, 1);
      ctx.stroke();
    }
  },
  // раскалённая сердцевина, искры добавляет trail
  blast(ctx, len, _t, a) {
    strokeLine(ctx, len, rgba("#ffcf6b", a * 0.8), 3);
    glow(ctx, len, 0, 12, "#ff7a2a", a * 0.45);
    glow(ctx, len, 0, 5, "#ffe0a0", a);
  },
  // языки пламени по обе стороны луча
  fire(ctx, len, t, a) {
    for (let x = 8, i = 0; x < len; x += 14, i++) {
      const s = i % 2 ? 1 : -1;
      const h = (6 + Math.sin(t * 40 + i * 1.7) * 3) * s;
      ctx.fillStyle = rgba(i % 3 ? "#ff8a2a" : "#ffc14a", a * 0.8);
      ctx.beginPath();
      ctx.moveTo(x - 4, 0);
      ctx.quadraticCurveTo(x, h, x + 6, h * 0.4);
      ctx.lineTo(x + 4, 0);
      ctx.closePath();
      ctx.fill();
    }
  },
  // бирюзовые блики бегут по лучу
  ricochet(ctx, len, t, a) {
    ctx.fillStyle = rgba("#bff7ee", a);
    for (let x = (t * 700) % 40; x < len; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, -4);
      ctx.lineTo(x + 4, 0);
      ctx.lineTo(x, 4);
      ctx.lineTo(x - 4, 0);
      ctx.closePath();
      ctx.fill();
    }
  },
  // поперечные кольца ударной волны
  pierce(ctx, len, _t, a) {
    ctx.strokeStyle = rgba("#ffffff", a * 0.7);
    ctx.lineWidth = 1.2;
    for (let x = 30; x < len; x += 46) {
      ctx.beginPath();
      ctx.ellipse(x, 0, 2.5, 8, 0, 0, TAU);
      ctx.stroke();
    }
  },
  // суббоеприпасы вдоль луча
  cluster(ctx, len, t, a) {
    for (let x = 18, i = 0; x < len; x += 30, i++) {
      const y = Math.sin(t * 20 + i) * 4;
      glow(ctx, x, y, 2.4, "#ffe98a", a);
    }
  },
  // розовые штрихи, к концу луча ярче
  kinetic(ctx, len, _t, a) {
    for (let x = 0; x < len; x += 22) {
      const k = x / len;
      ctx.strokeStyle = rgba("#ff9ac0", a * (0.25 + 0.75 * k));
      ctx.lineWidth = 1.5 + 2.5 * k;
      ctx.beginPath();
      ctx.moveTo(x, -3 - 3 * k);
      ctx.lineTo(x + 12, 0);
      ctx.lineTo(x, 3 + 3 * k);
      ctx.stroke();
    }
  },
};

// искры, капли и снежинки сыплются с луча в мировых координатах
function railTrail(id: ModId, b: Beam, len: number, cos: number, sin: number) {
  const at = () => {
    const d = Math.random() * len;
    return { x: b.x1 + cos * d, y: b.y1 + sin * d };
  };
  if (id === "acid" && Math.random() < 0.7) {
    const p = at();
    addFx({ ...p, vx: (Math.random() - 0.5) * 20, vy: 25 + Math.random() * 25, color: "#c8ff8a", r: 1.6, life: 0.5, max: 0.5 });
  } else if (id === "cryo" && Math.random() < 0.6) {
    const p = at();
    addFx({ ...p, vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30, color: "#e6fbff", r: 1.6, kind: "flake" });
  } else if (id === "blast") {
    for (let i = 0; i < 2; i++) {
      const p = at();
      const s = Math.random() * TAU;
      const sp = 40 + Math.random() * 90;
      addFx({ ...p, vx: Math.cos(s) * sp, vy: Math.sin(s) * sp, color: Math.random() < 0.5 ? "#ffcf6b" : "#ff7a2a", r: 1.2, life: 0.25, max: 0.25 });
    }
  } else if (id === "electro" && Math.random() < 0.3) {
    const p = at();
    addFx({ ...p, color: "#bfe8ff", r: 2, grow: 6, life: 0.15, max: 0.15, kind: "ring" });
  } else if (id === "fire" && Math.random() < 0.8) {
    const p = at();
    addFx({ ...p, vx: (Math.random() - 0.5) * 20, vy: -30 - Math.random() * 30, color: Math.random() < 0.5 ? "#ff8a2a" : "#ffc14a", r: 1.6, grow: 2, life: 0.4, max: 0.4 });
  }
}

// луч рельсотрона по усилениям: ореол цвета связки (или первого слота), слои усилений, белая сердцевина
export function drawRailBeam(ctx: CanvasRenderingContext2D, b: Beam, ids: ModId[], t: number) {
  const a = Math.max(0, b.life / b.maxLife);
  const dx = b.x2 - b.x1;
  const dy = b.y2 - b.y1;
  const len = Math.hypot(dx, dy) || 1;
  const cos = dx / len;
  const sin = dy / len;
  const combo = comboOf(ids);
  const halo = combo ? COMBO_DEFS[combo].color : RAIL_COLOR[ids[0]];
  ctx.save();
  ctx.translate(b.x1, b.y1);
  ctx.rotate(Math.atan2(dy, dx));
  strokeLine(ctx, len, rgba(halo, a * 0.28), b.width * 5);
  strokeLine(ctx, len, rgba(halo, a), b.width);
  for (const id of [...ids].reverse()) RAIL_LAYERS[id](ctx, len, t, a);
  strokeLine(ctx, len, `rgba(255,255,255,${a * 0.9})`, 1.6);
  ctx.restore();
  for (const id of ids) railTrail(id, b, len, cos, sin);
}

export function drawProjectileFx(ctx: CanvasRenderingContext2D, t: number) {
  const dt = Math.max(0, Math.min(0.05, t - lastT));
  lastT = t;
  for (let i = fx.length - 1; i >= 0; i--) {
    const p = fx[i];
    p.life -= dt;
    if (p.life <= 0) {
      // swap-remove: порядок рисования не важен
      const last = fx.pop()!;
      if (i < fx.length) fx[i] = last;
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const al = p.life / p.max;
    const r = p.r + p.grow * (1 - al);
    if (p.kind === "ring") {
      ctx.strokeStyle = rgba(p.color, al);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, TAU);
      ctx.stroke();
    } else if (p.kind === "flake") {
      ctx.strokeStyle = rgba(p.color, al);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(p.x - r, p.y);
      ctx.lineTo(p.x + r, p.y);
      ctx.moveTo(p.x, p.y - r);
      ctx.lineTo(p.x, p.y + r);
      ctx.stroke();
    } else {
      ctx.fillStyle = rgba(p.color, p.kind === "puff" ? al * 0.35 : al);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, TAU);
      ctx.fill();
    }
  }
}
