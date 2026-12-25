// Орудия игрока: башня у каждого поколения своя и от орудия не зависит, меняется только ствол.
// Калибр и длина ствола считаются от размера башни (T — её полуширина), поэтому на маленькой
// башне Mk.II ствол тоньше и короче, чем на круглой башне Mk.I.
// Всё в локальных осях башни: ствол смотрит по +x, ось башни в нуле.
import type { BarrelGeom } from "./barrels";
import { mk2MainFrame, mk3BodyR, turretK } from "./mk2";
import { hasTurret, turretGeo, type Gen } from "./turrets";
import { rr } from "./parts";
import type { AmmoKind, HullKind } from "./types";

const TAU = Math.PI * 2;
const DARK = "#20241c";
// башня Mk.I (T = 12.4 при радиусе 20) — эталон, под который заданы отдача и накладки синергий
const T1 = 12.4;

export interface GunFrame {
  T: number; // полуширина башни
  a: number; // где ствол выходит из башни: передний край маски
  mk1: boolean;
  gen: Gen;
  look: HullKind;
}

// круглая башня Mk.I: радиус в долях радиуса танка, одинаковый для всех орудий
export const MK1_TURRET_R = 0.62;

export function gunFrame(r: number, mk2: boolean, mk3: boolean, look: HullKind): GunFrame {
  if (!mk2) {
    const T = r * MK1_TURRET_R;
    return { T, a: T * 1.08, mk1: true, gen: 1, look };
  }
  const f = mk2MainFrame(look, mk3 ? mk3BodyR(look, r) : r, turretK(look));
  return { T: f.T, a: f.mant, mk1: false, gen: mk3 ? 3 : 2, look };
}

// l — длина трубы в T, h — полутолщина в T, brake — длина дульного устройства в T
const SPEC: Partial<Record<AmmoKind, { l: number; h: number; brake: number }>> = {
  ap: { l: 1.3, h: 0.2, brake: 0.28 },
  he: { l: 0.9, h: 0.3, brake: 0.5 },
  mg: { l: 1.45, h: 0.12, brake: 0.2 },
  rail: { l: 1.75, h: 0.15, brake: 0.25 },
  laser: { l: 1.3, h: 0.19, brake: 0.25 },
  flame: { l: 0.75, h: 0.25, brake: 0.6 },
  shotgun: { l: 0.95, h: 0.17, brake: 0.22 },
};

// длина трубы от маски до дульного устройства: только от размера башни
function tubeLen(weapon: AmmoKind, F: GunFrame): number {
  return (SPEC[weapon] ?? SPEC.ap!).l * F.T;
}

// пусковые: блок лежит поверх башни, от кормы башни вперёд
function podBox(weapon: AmmoKind, F: GunFrame) {
  const T = F.T;
  return weapon === "mlrs" ? { x0: -0.55 * T, len: 1.85 * T, hh: 0.9 * T } : { x0: -0.45 * T, len: 1.7 * T, hh: 0.82 * T };
}
const ROCKET_ROWS = [-0.52, 0, 0.52];
const MLRS_ROWS = [-0.55, 0, 0.55];

// дульный срез и ряды стволов поперёк (для вылета снарядов в engine)
export function gunMuzzle(weapon: AmmoKind, F: GunFrame): { tip: number; rows: number[] } {
  const own = hasTurret(weapon, F.gen) ? turretGeo(weapon, F.gen, F.look, F.T) : null;
  if (own) return { tip: own.tip, rows: own.rows };
  const T = F.T;
  if (weapon === "rocket" || weapon === "mlrs") {
    const p = podBox(weapon, F);
    return { tip: p.x0 + p.len, rows: (weapon === "mlrs" ? MLRS_ROWS : ROCKET_ROWS).map((y) => y * T) };
  }
  const s = SPEC[weapon] ?? SPEC.ap!;
  const rows = weapon === "shotgun" ? [-0.24 * T, 0.24 * T] : [0];
  return { tip: F.a + tubeLen(weapon, F) + s.brake * T, rows };
}

// катушки рельсотрона: центры вдоль ствола и размер (их же подсвечивает зарядка)
export function railCoils(F: GunFrame, rec: number): { xs: number[]; w: number; h: number } {
  const own = hasTurret("rail", F.gen) ? turretGeo("rail", F.gen, F.look, F.T)?.coils : null;
  if (own) return { xs: own.xs.map((x) => x - recoilOf(rec, F)), w: own.w, h: own.h };
  const len = tubeLen("rail", F);
  const x0 = F.a - recoilOf(rec, F);
  return { xs: [0.22, 0.5, 0.78].map((k) => x0 + len * k), w: 0.3 * F.T, h: 0.36 * F.T };
}

function recoilOf(rec: number, F: GunFrame) {
  return (rec * F.T) / T1;
}

// труба в цвет башни: тень по краям, блик посередине, тонкий контур
export function gunTube(ctx: CanvasRenderingContext2D, x: number, len: number, h: number, base: string, outline: string, y = 0) {
  ctx.fillStyle = base;
  ctx.fillRect(x, y - h, len, h * 2);
  const g = ctx.createLinearGradient(0, y - h, 0, y + h);
  g.addColorStop(0, "rgba(0,0,0,0.38)");
  g.addColorStop(0.3, "rgba(255,255,255,0.16)");
  g.addColorStop(0.5, "rgba(255,255,255,0.05)");
  g.addColorStop(1, "rgba(0,0,0,0.45)");
  ctx.fillStyle = g;
  ctx.fillRect(x, y - h, len, h * 2);
  ctx.strokeStyle = outline;
  ctx.lineWidth = Math.max(0.5, h * 0.25);
  ctx.strokeRect(x, y - h, len, h * 2);
}

export interface GunColors {
  turret: string;
  outline: string;
}

// под башней: труба и то, что башня перекрывает. Возвращает геометрию для накладок синергий
export function drawGunUnder(
  ctx: CanvasRenderingContext2D,
  weapon: AmmoKind,
  F: GunFrame,
  rec: number,
  shape: { len: number; w: number },
  c: GunColors,
): BarrelGeom | null {
  if (weapon === "rocket" || weapon === "mlrs") return null;
  const T = F.T;
  const s = SPEC[weapon] ?? SPEC.ap!;
  const x0 = F.a - recoilOf(rec, F);
  const xs = x0 - 0.5 * T; // труба уходит под маску
  const len = tubeLen(weapon, F) + (shape.len * T) / T1;
  const h = s.h * T * shape.w;
  const end = x0 + len;
  const dark = (x: number, y: number, w: number, hh: number) => {
    ctx.fillStyle = DARK;
    ctx.fillRect(x, y - hh, w, hh * 2);
  };
  switch (weapon) {
    case "shotgun": {
      for (const y of [-0.24 * T, 0.24 * T]) {
        gunTube(ctx, xs, end - xs, h, c.turret, c.outline, y);
        dark(end, y, s.brake * T, h * 1.1);
      }
      return { a: x0, b: end, hw: 0.24 * T + h, tip: end + s.brake * T };
    }
    case "he": {
      gunTube(ctx, xs, end - xs, h, c.turret, c.outline);
      const bw = s.brake * T * 0.4;
      dark(end - bw * 0.5, 0, bw, h * 1.25);
      dark(end + bw * 0.75, 0, bw, h * 1.25);
      return { a: x0, b: end, hw: h, tip: end + s.brake * T };
    }
    case "mg": {
      gunTube(ctx, xs, end - xs, h, c.turret, c.outline);
      // кожух охлаждения на первой половине ствола
      gunTube(ctx, x0, len * 0.5, h * 1.7, c.turret, c.outline);
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      for (let i = 1; i < 5; i++) ctx.fillRect(x0 + (len * 0.5 * i) / 5, -h * 1.7, Math.max(0.6, T * 0.04), h * 3.4);
      dark(end, 0, s.brake * T, h * 1.5);
      return { a: x0, b: end, hw: h, tip: end + s.brake * T };
    }
    case "rail": {
      gunTube(ctx, xs, end - xs, h, c.turret, c.outline);
      const k = railCoils(F, rec);
      ctx.fillStyle = "#7fd4ff";
      for (const cx of k.xs) ctx.fillRect(cx - k.w / 2, -k.h * shape.w, k.w, k.h * 2 * shape.w);
      dark(end, 0, s.brake * T, h * 1.4);
      return { a: x0, b: end, hw: h, tip: end + s.brake * T };
    }
    case "laser": {
      gunTube(ctx, xs, end - xs, h, c.turret, c.outline);
      ctx.fillStyle = DARK;
      for (const kx of [0.3, 0.5, 0.7]) ctx.fillRect(x0 + len * kx, -h * 1.8, T * 0.1, h * 3.6);
      const lr = s.brake * T * 0.55;
      ctx.fillStyle = "#ff5a6a";
      ctx.beginPath();
      ctx.arc(end + lr * 0.4, 0, lr, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.8)";
      ctx.beginPath();
      ctx.arc(end + lr * 0.15, -lr * 0.3, lr * 0.35, 0, TAU);
      ctx.fill();
      return { a: x0, b: end - lr * 0.5, hw: h, tip: end + s.brake * T };
    }
    case "flame": {
      // баллон с горючим под бортом башни
      ctx.fillStyle = "#8a3a1a";
      rr(ctx, -0.95 * T, 0.55 * T, 1.3 * T, 0.5 * T, 0.25 * T);
      ctx.fill();
      gunTube(ctx, xs, end - xs, h, c.turret, c.outline);
      const nl = s.brake * T;
      ctx.fillStyle = DARK;
      ctx.beginPath();
      ctx.moveTo(end, -h);
      ctx.lineTo(end + nl, -h - 0.2 * T);
      ctx.lineTo(end + nl, h + 0.2 * T);
      ctx.lineTo(end, h);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#ff8a2a";
      ctx.beginPath();
      ctx.arc(end + nl, 0, 0.14 * T, 0, TAU);
      ctx.fill();
      return { a: x0, b: end, hw: h, tip: end + nl };
    }
    default: {
      gunTube(ctx, xs, end - xs, h, c.turret, c.outline);
      dark(end, 0, s.brake * T, h * 1.35);
      return { a: x0, b: end, hw: h, tip: end + s.brake * T };
    }
  }
}

// поверх башни: маска ствола Mk.I, ящик ленты пулемёта, пусковые блоки
export function drawGunOver(ctx: CanvasRenderingContext2D, weapon: AmmoKind, F: GunFrame, rec: number, c: GunColors): BarrelGeom | null {
  const T = F.T;
  if (weapon === "rocket" || weapon === "mlrs") {
    const p = podBox(weapon, F);
    const x0 = p.x0 - recoilOf(rec, F) * 0.5;
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    rr(ctx, x0 + 0.08 * T, -p.hh + 0.12 * T, p.len, p.hh * 2, 0.15 * T);
    ctx.fill();
    ctx.fillStyle = "#3a4232";
    ctx.strokeStyle = c.outline;
    ctx.lineWidth = Math.max(0.8, 0.1 * T);
    rr(ctx, x0, -p.hh, p.len, p.hh * 2, 0.15 * T);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = DARK;
    if (weapon === "mlrs") {
      for (const y of MLRS_ROWS)
        for (let i = 0; i < 4; i++) {
          ctx.beginPath();
          ctx.arc(x0 + p.len * (0.2 + i * 0.2), y * T, 0.17 * T, 0, TAU);
          ctx.fill();
        }
    } else {
      // три направляющие с открытыми торцами
      for (const y of ROCKET_ROWS) {
        gunTube(ctx, x0 + 0.1 * T, p.len - 0.2 * T, 0.2 * T, "#3a4232", c.outline, y * T);
        ctx.fillStyle = DARK;
        ctx.beginPath();
        ctx.arc(x0 + p.len - 0.18 * T, y * T, 0.14 * T, 0, TAU);
        ctx.fill();
      }
    }
    return { a: x0, b: x0 + p.len, hw: p.hh, tip: x0 + p.len };
  }
  if (!F.mk1) return null;
  // маска ствола на лбу круглой башни
  ctx.fillStyle = c.turret;
  ctx.strokeStyle = c.outline;
  ctx.lineWidth = 1.2;
  const mh = weapon === "shotgun" ? 0.5 * T : 0.34 * T;
  rr(ctx, 0.62 * T, -mh, F.a - 0.62 * T, mh * 2, 0.08 * T);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  ctx.fillRect(F.a - 0.12 * T, -mh, 0.12 * T, mh * 2);
  if (weapon === "mg") {
    // ящик с лентой на правом борту башни
    ctx.fillStyle = "#2c3126";
    rr(ctx, -0.2 * T, 0.28 * T, 0.95 * T, 0.5 * T, 0.12 * T);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  if (weapon === "rail") {
    ctx.fillStyle = "#9fe8ff";
    ctx.beginPath();
    ctx.arc(-0.15 * T, 0, 0.22 * T, 0, TAU);
    ctx.fill();
  }
  return null;
}
