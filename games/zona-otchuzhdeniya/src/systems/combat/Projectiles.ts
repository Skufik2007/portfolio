/**
 * Пули как реальные снаряды (не хитскан). Каждый кадр пуля проходит отрезок; столкновения
 * проверяются рейкастом по этому отрезку (DDA по тайлам + отрезок/окружность по персонажам),
 * поэтому быстрые пули не пролетают сквозь стены.
 *
 * Материалы: если пробитие ≥ penResist — пуля проходит с потерей урона/пробития/скорости,
 * иначе — рикошет (острый угол, металл) или остановка. Низкие укрытия (мешки, остовы)
 * защищают только того, кто находится прямо за ними (см. DESIGN_NOTES.md).
 */
import { segmentCircle } from '../../core/math';
import type { Rng } from '../../core/Rng';
import { traverseSegment } from '../world/Raycast';
import type { MaterialDef, WorldGrid } from '../world/WorldGrid';
import type { Character } from '../raid/Character';
import { shieldActive, shieldSegmentHit } from './Shield';

export interface Projectile {
  active: boolean;
  x: number;
  y: number;
  /** Точка вылета (для правила низких укрытий и дистанции). */
  ox: number;
  oy: number;
  dx: number;
  dy: number;
  speed: number;
  initialSpeed: number;
  traveled: number;
  damage: number;
  penetration: number;
  armorDamage: number;
  lightBleed: number;
  heavyBleed: number;
  frag: number;
  ricochetChance: number;
  tracer: boolean;
  fragment: boolean;
  shooterId: string;
  shooterAiming: boolean;
  weaponId: string;
  ammoId: string;
  born: number;
  /** Хвост трассера (для отрисовки). */
  tailX: number;
  tailY: number;
  /** Не попадать в этого персонажа (рикошет от его щита не возвращается в него). */
  ignoreCharId?: string;
  /** Чей снаряд (осколки гранаты/ракеты — бросивший/стрелявший): для урона и статистики. */
  ownerId?: string;
  /** Множитель шанса попасть в голову (прицельный выстрел). */
  headMult?: number;
  /** Множитель шанса в голову, если цель неподвижна (винтовка). */
  stillHeadMult?: number;
}

export interface ProjectileConfig {
  maxRangePx: number;
  minSpeedPx: number;
  dragPerPx: number;
  damageFalloff: number;
  penetrationFalloff: number;
  ignoreShooterSeconds: number;
  lowCover: { blockChance: number; crouchBonus: number; shooterAdjacentPx: number; protectPx: number };
  ricochet: { maxGrazingRad: number; speedKeep: number; damageKeep: number };
}

export type ImpactKind = 'stop' | 'pass' | 'ricochet' | 'cover' | 'shield';

/** С какого наклона голова/плечо торчат из-за укрытия и в них можно попасть. */
export const LEAN_EXPOSED = 0.2;
/** Радиус высунувшейся части (голова + плечо) относительно радиуса тела. */
export const LEAN_HEAD_RADIUS = 0.55;

export interface ProjectileHost {
  grid: WorldGrid;
  rng: Rng;
  time: number;
  /** Кандидаты на попадание вдоль отрезка. */
  charactersAlong(x0: number, y0: number, x1: number, y1: number): Character[];
  /** lean — пуля попала в высунувшиеся при выглядывании голову/плечо, а не в корпус. */
  onCharacterHit(p: Projectile, ch: Character, x: number, y: number, lean: boolean): void;
  /** Попадание в щит персонажа: остановить, отразить (рикошет) или пробить (летит дальше в носителя). */
  onShieldHit?(p: Projectile, ch: Character, x: number, y: number): 'stop' | 'ricochet' | 'pierce';
  /** Свои не попадают по своим (свита босса и сам босс) — страховка к проверке линии огня ИИ. */
  friendly?(p: Projectile, ch: Character): boolean;
  onImpact(p: Projectile, x: number, y: number, mat: MaterialDef, kind: ImpactKind): void;
}

export class ProjectileSystem {
  readonly pool: Projectile[] = [];
  activeCount = 0;

  constructor(readonly cfg: ProjectileConfig) {}

  spawn(init: Omit<Projectile, 'active' | 'traveled' | 'tailX' | 'tailY' | 'ox' | 'oy' | 'initialSpeed'>): Projectile {
    let p = this.pool.find((q) => !q.active);
    if (!p) {
      p = {} as Projectile;
      this.pool.push(p);
    }
    Object.assign(p, init);
    p.ignoreCharId = init.ignoreCharId;
    p.ownerId = init.ownerId;
    p.headMult = init.headMult;
    p.stillHeadMult = init.stillHeadMult;
    p.active = true;
    p.traveled = 0;
    p.ox = init.x;
    p.oy = init.y;
    p.tailX = init.x;
    p.tailY = init.y;
    p.initialSpeed = init.speed;
    return p;
  }

  /** Текущий урон/пробитие с учётом потери скорости. */
  static currentDamage(p: Projectile, cfg: ProjectileConfig): { damage: number; penetration: number } {
    const k = 1 - p.speed / p.initialSpeed;
    return { damage: p.damage * (1 - cfg.damageFalloff * k), penetration: p.penetration * (1 - cfg.penetrationFalloff * k) };
  }

  update(dt: number, host: ProjectileHost): void {
    let count = 0;
    for (const p of this.pool) {
      if (!p.active) continue;
      this.step(p, dt, host);
      if (p.active) count++;
    }
    this.activeCount = count;
  }

  private step(p: Projectile, dt: number, host: ProjectileHost): void {
    const cfg = this.cfg;
    const x0 = p.x;
    const y0 = p.y;
    const len = p.speed * dt;
    const x1 = x0 + p.dx * len;
    const y1 = y0 + p.dy * len;
    p.tailX = x0;
    p.tailY = y0;

    // 1) Ближайший персонаж на отрезке
    let hitT = Infinity;
    let hitCh: Character | null = null;
    let hitLean = false;
    let hitShield = false;
    for (const ch of host.charactersAlong(x0, y0, x1, y1)) {
      // noHit — сквозь персонажа пули проходят (инструктор в обучении)
      if (!ch.alive || ch.id === p.ignoreCharId || ch.tags?.noHit) continue;
      if (ch.id === p.shooterId && host.time - p.born < cfg.ignoreShooterSeconds + 0.5) continue;
      if (host.friendly?.(p, ch)) continue;
      // Щит: дуга перед носителем принимает всё, что прилетает спереди (раньше корпуса)
      if (shieldActive(ch.shield)) {
        const ts = shieldSegmentHit(x0, y0, x1, y1, ch.x, ch.y, ch.facing, ch.shield.radiusPx, ch.shield.cfg.arcDeg);
        if (ts >= 0) {
          if (ts < hitT) {
            hitT = ts;
            hitCh = ch;
            hitLean = false;
            hitShield = true;
          }
          continue;
        }
      }
      let t = segmentCircle(x0, y0, x1, y1, ch.x, ch.y, ch.radius);
      let lean = false;
      // Выглянувший из-за угла: голова и плечо у точки глаз — тоже цель
      if (Math.abs(ch.lean) > LEAN_EXPOSED && (ch.eyeX !== ch.x || ch.eyeY !== ch.y)) {
        const th = segmentCircle(x0, y0, x1, y1, ch.eyeX, ch.eyeY, ch.radius * LEAN_HEAD_RADIUS);
        if (th >= 0 && (t < 0 || th < t)) {
          t = th;
          lean = true;
        }
      }
      if (t >= 0 && t < hitT) {
        hitT = t;
        hitCh = ch;
        hitLean = lean;
        hitShield = false;
      }
    }

    // 2) Материалы вдоль отрезка до персонажа
    let stopped = false;
    let redirected = false;
    traverseSegment(host.grid, x0, y0, x1, y1, (tx, ty, tEnter, side) => {
      if (tEnter > hitT) return true;
      const mat = host.grid.materialAt(tx, ty);
      if (!mat) return false;
      const ex = x0 + (x1 - x0) * tEnter;
      const ey = y0 + (y1 - y0) * tEnter;
      if (mat.lowCover) return false; // обрабатывается при попадании в персонажа
      if (mat.passChance !== undefined && host.rng.chance(mat.passChance)) return false;
      const cur = ProjectileSystem.currentDamage(p, cfg);
      if (cur.penetration >= mat.penResist) {
        const keep = 1 - mat.damageLoss;
        p.damage *= keep;
        p.penetration *= keep;
        p.speed *= 1 - mat.damageLoss * 0.5;
        host.onImpact(p, ex, ey, mat, 'pass');
        return false;
      }
      // Рикошет под острым углом
      const along = side === 0 ? Math.abs(p.dx) : Math.abs(p.dy);
      const grazing = Math.asin(Math.min(1, along));
      const ricChance = mat.ricochet + p.ricochetChance;
      if (!p.fragment && grazing < cfg.ricochet.maxGrazingRad && host.rng.chance(ricChance)) {
        if (side === 0) p.dx = -p.dx;
        else p.dy = -p.dy;
        p.x = ex - (side === 0 ? Math.sign(x1 - x0) : 0) * 1.5;
        p.y = ey - (side === 1 ? Math.sign(y1 - y0) : 0) * 1.5;
        p.speed *= cfg.ricochet.speedKeep;
        p.damage *= cfg.ricochet.damageKeep;
        p.penetration *= cfg.ricochet.damageKeep;
        host.onImpact(p, ex, ey, mat, 'ricochet');
        redirected = true;
        return true;
      }
      host.onImpact(p, ex, ey, mat, 'stop');
      p.active = false;
      stopped = true;
      return true;
    });
    if (stopped) return;
    if (redirected) {
      p.traveled += len;
      return;
    }

    // 3) Попадание в персонажа (с проверкой низкого укрытия перед ним)
    if (hitCh && hitShield) {
      const hx = x0 + (x1 - x0) * hitT;
      const hy = y0 + (y1 - y0) * hitT;
      const res = host.onShieldHit?.(p, hitCh, hx, hy) ?? 'stop';
      if (res === 'pierce') {
        // пробил: чуть дальше точки удара (внутри круга щита — повторно в щит не попадёт) и дальше в носителя
        p.x = hx + p.dx;
        p.y = hy + p.dy;
        p.traveled += len * hitT;
        return;
      }
      if (res === 'ricochet') {
        // отражение от дуги щита (нормаль — от центра носителя) и больше не в него
        const nx = (hx - hitCh.x) / Math.max(1e-6, Math.hypot(hx - hitCh.x, hy - hitCh.y));
        const ny = (hy - hitCh.y) / Math.max(1e-6, Math.hypot(hx - hitCh.x, hy - hitCh.y));
        const dot = p.dx * nx + p.dy * ny;
        p.dx -= 2 * dot * nx;
        p.dy -= 2 * dot * ny;
        p.x = hx + nx * 1.5;
        p.y = hy + ny * 1.5;
        p.ignoreCharId = hitCh.id;
        p.traveled += len * hitT;
        return;
      }
      p.active = false;
      return;
    }
    if (hitCh) {
      const hx = x0 + (x1 - x0) * hitT;
      const hy = y0 + (y1 - y0) * hitT;
      const cover = this.coverBefore(p, hitCh, hx, hy, host);
      if (cover) {
        host.onImpact(p, cover.x, cover.y, cover.mat, 'cover');
        p.active = false;
        return;
      }
      host.onCharacterHit(p, hitCh, hx, hy, hitLean);
      p.active = false;
      return;
    }

    p.x = x1;
    p.y = y1;
    p.traveled += len;
    p.speed *= Math.max(0, 1 - cfg.dragPerPx * len);
    if (p.traveled > cfg.maxRangePx || p.speed < cfg.minSpeedPx) p.active = false;
  }

  /** Низкое укрытие в пределах protectPx перед целью (и не у самого стрелка) может поймать пулю. */
  private coverBefore(p: Projectile, target: Character, hx: number, hy: number, host: ProjectileHost): { x: number; y: number; mat: MaterialDef } | null {
    const lc = this.cfg.lowCover;
    const bx = hx - p.dx * lc.protectPx;
    const by = hy - p.dy * lc.protectPx;
    let found: { x: number; y: number; mat: MaterialDef } | null = null;
    traverseSegment(host.grid, bx, by, hx, hy, (tx, ty, tEnter) => {
      const mat = host.grid.materialAt(tx, ty);
      if (!mat?.lowCover) return false;
      const cx = host.grid.tileCenter(tx);
      const cy = host.grid.tileCenter(ty);
      if (Math.hypot(cx - p.ox, cy - p.oy) <= lc.shooterAdjacentPx) return false;
      const chance = Math.min(0.95, lc.blockChance + (target.stance !== 'stand' ? lc.crouchBonus : 0));
      if (host.rng.chance(chance)) {
        found = { x: bx + (hx - bx) * tEnter, y: by + (hy - by) * tEnter, mat };
        return true;
      }
      return false;
    });
    return found;
  }

  clear(): void {
    for (const p of this.pool) p.active = false;
    this.activeCount = 0;
  }
}
