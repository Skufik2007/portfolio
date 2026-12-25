/**
 * Щит (переиспользуемый компонент; сейчас есть только у босса «Директор»).
 *
 * Щит — дуга окружности радиусом radiusPx перед носителем, в секторе ±arcDeg/2 от направления
 * взгляда. Всё, что прилетает в эту дугу (пули, дробь, осколки, удар ножом), останавливается щитом
 * без урона носителю — кроме сильных (бронебойных) патронов: они пробивают щит с шансом по порогу
 * пробития (pierce) и, ослабленные, летят дальше в носителя. Сбоку и сзади щит не защищает.
 *
 * Щит не предмет инвентаря: его нельзя снять, подобрать, купить — он существует только как поле
 * персонажа (Character.shield) и исчезает вместе с ним.
 *
 * Попадания в щит дают носителю короткое замедление (stagger), а серия попаданий подряд ненадолго
 * прерывает его стрельбу — есть смысл подавлять огнём.
 */
import { angleDiff, degToRad } from '../../core/math';

export interface ShieldConfig {
  arcDeg: number;
  radiusMeters: number;
  /** null — неразрушимый. */
  durability: number | null;
  /** Пробитие сильным патроном (нет — щит непробиваем). */
  pierce?: { thresholdPen: number; bandPen: number; damageKeep: number; penetrationKeep: number };
  hitSlowdown: number;
  staggerSec: number;
  streakWindowSec: number;
  streakToInterruptFire: number;
  interruptFireSec: number;
  accuracyPenaltyWithShield: number;
  ricochetChance: number;
  ricochetSpeedKeep: number;
  flashFrontMult: number;
  lootable: boolean;
}

export interface ShieldState {
  cfg: ShieldConfig;
  /** Радиус дуги щита, px. */
  radiusPx: number;
  /** Остаток прочности (null — неразрушимый). */
  durability: number | null;
  broken: boolean;
  lastHitTime: number;
  /** Попаданий подряд (в пределах streakWindowSec). */
  streak: number;
  staggerUntil: number;
  /** До этого времени носитель не стреляет (серия попаданий в щит). */
  fireBlockedUntil: number;
  hits: number;
}

export function createShield(cfg: ShieldConfig, tileSize: number): ShieldState {
  return {
    cfg,
    radiusPx: cfg.radiusMeters * tileSize,
    durability: cfg.durability,
    broken: false,
    lastHitTime: -99,
    streak: 0,
    staggerUntil: -99,
    fireBlockedUntil: -99,
    hits: 0,
  };
}

/**
 * Прикрывает ли щит направление fromAngle (откуда пришёл удар, от носителя наружу),
 * если носитель смотрит в facing. Дуга ±arcDeg/2; ровно на границе (90° при 180°) — ещё защищает.
 */
export function shieldCovers(facing: number, fromAngle: number, arcDeg: number): boolean {
  return Math.abs(angleDiff(facing, fromAngle)) <= degToRad(arcDeg / 2) + 1e-9;
}

/**
 * Где отрезок впервые входит в круг щита снаружи (параметр t ∈ [0,1]) и попадает ли точка входа
 * в защищённую дугу. -1 — не задевает щит (в т.ч. если отрезок начинается внутри круга: свои
 * выстрелы носителя проходят).
 */
export function shieldSegmentHit(x0: number, y0: number, x1: number, y1: number, cx: number, cy: number, facing: number, radius: number, arcDeg: number): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const fx = x0 - cx;
  const fy = y0 - cy;
  const a = dx * dx + dy * dy;
  const c = fx * fx + fy * fy - radius * radius;
  if (c <= 0 || a < 1e-9) return -1;
  const b = 2 * (fx * dx + fy * dy);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t < 0 || t > 1) return -1;
  const hx = x0 + dx * t;
  const hy = y0 + dy * t;
  return shieldCovers(facing, Math.atan2(hy - cy, hx - cx), arcDeg) ? t : -1;
}

/** Шанс, что патрон с таким пробитием пробьёт щит (0 — отлетит с искрами). */
export function shieldPierceChance(cfg: ShieldConfig, penetration: number): number {
  const p = cfg.pierce;
  if (!p) return 0;
  const lo = p.thresholdPen - p.bandPen;
  const hi = p.thresholdPen + p.bandPen;
  if (penetration <= lo) return 0;
  if (penetration >= hi) return 1;
  return (penetration - lo) / (hi - lo);
}

/** Щит принял попадание: замедление, серия, прочность. Возвращает true, если щит ещё цел. */
export function registerShieldHit(s: ShieldState, time: number, damage: number): boolean {
  const c = s.cfg;
  s.hits++;
  s.streak = time - s.lastHitTime <= c.streakWindowSec ? s.streak + 1 : 1;
  s.lastHitTime = time;
  s.staggerUntil = time + c.staggerSec;
  if (s.streak >= c.streakToInterruptFire) {
    s.fireBlockedUntil = time + c.interruptFireSec;
    s.streak = 0;
  }
  if (s.durability !== null) {
    s.durability = Math.max(0, s.durability - damage);
    if (s.durability <= 0) s.broken = true;
  }
  return !s.broken;
}

/** Щит действует (не сломан). */
export function shieldActive(s: ShieldState | null | undefined): s is ShieldState {
  return !!s && !s.broken;
}

/** Множитель скорости носителя в момент стаггера от попаданий. */
export function shieldSpeedFactor(s: ShieldState | null | undefined, time: number): number {
  return s && time < s.staggerUntil ? 1 - s.cfg.hitSlowdown : 1;
}
