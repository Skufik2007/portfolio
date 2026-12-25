/**
 * Ракеты гранатомёта (переиспользуемый компонент; сейчас — Panzerfaust 3 у гранатомётчика Бена).
 *
 * Ракета — медленный видимый снаряд: летит по прямой, взрывается при столкновении со стеной,
 * объектом или персонажем. Ближе дистанции взведения (armMeters) не взрывается — бьёт как болванка.
 * На предельной дальности самоликвидируется (взрыв).
 *
 * Взрыв: урон в центре с убыванием к краю радиуса, осколки (обычные снаряды-осколки), ударная
 * волна проходит сквозь тонкие укрытия (дерево, тонкий металл, стекло) с ослаблением, бетон и
 * кирпич держат. Реактивная струя бьёт назад конусом; стена вплотную позади отражает её в стрелка.
 * Логика без движка — всё проверяется юнит-тестами.
 */
import { angleDiff, segmentCircle } from '../../core/math';
import { raycast, traverseSegment } from '../world/Raycast';
import type { WorldGrid } from '../world/WorldGrid';
import type { Character } from '../raid/Character';
import type { BlastStats, LauncherStats, RocketStats } from '../inventory/Item';
import { shieldActive, shieldSegmentHit } from './Shield';

export interface Rocket {
  id: number;
  x: number;
  y: number;
  /** Точка пуска. */
  ox: number;
  oy: number;
  dx: number;
  dy: number;
  /** Скорость, px/с. */
  speedPx: number;
  traveled: number;
  ammoId: string;
  weaponId: string;
  shooterId: string;
  stats: RocketStats;
  born: number;
  /** Хвост (для отрисовки следа). */
  tailX: number;
  tailY: number;
}

export interface RocketHost {
  grid: WorldGrid;
  time: number;
  charactersAlong(x0: number, y0: number, x1: number, y1: number): Character[];
  /** Взведённая ракета взорвалась в точке (direct — в кого попала напрямую). */
  onDetonate(r: Rocket, x: number, y: number, direct: Character | null): void;
  /** Невзведённая ракета ударилась (в персонажа или в стену) и не взорвалась. */
  onDud(r: Rocket, x: number, y: number, hit: Character | null): void;
}

/** Сколько секунд после пуска ракета не задевает самого стрелка. */
const IGNORE_SHOOTER_SEC = 0.3;

export class RocketSystem {
  readonly rockets: Rocket[] = [];
  private seq = 0;

  launch(init: Omit<Rocket, 'id' | 'traveled' | 'ox' | 'oy' | 'tailX' | 'tailY'>): Rocket {
    const r: Rocket = { ...init, id: ++this.seq, traveled: 0, ox: init.x, oy: init.y, tailX: init.x, tailY: init.y };
    this.rockets.push(r);
    return r;
  }

  update(dt: number, host: RocketHost): void {
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      const res = this.step(r, dt, host);
      if (res) this.rockets.splice(i, 1);
    }
  }

  /** true — ракета закончила полёт. */
  private step(r: Rocket, dt: number, host: RocketHost): boolean {
    const len = r.speedPx * dt;
    const x0 = r.x;
    const y0 = r.y;
    const x1 = x0 + r.dx * len;
    const y1 = y0 + r.dy * len;
    r.tailX = x0;
    r.tailY = y0;
    // ближайший персонаж (щит спереди принимает ракету раньше корпуса)
    let hitT = Infinity;
    let hitCh: Character | null = null;
    for (const ch of host.charactersAlong(x0, y0, x1, y1)) {
      if (!ch.alive) continue;
      if (ch.id === r.shooterId && host.time - r.born < IGNORE_SHOOTER_SEC) continue;
      let t = segmentCircle(x0, y0, x1, y1, ch.x, ch.y, ch.radius);
      if (shieldActive(ch.shield)) {
        const ts = shieldSegmentHit(x0, y0, x1, y1, ch.x, ch.y, ch.facing, ch.shield.radiusPx, ch.shield.cfg.arcDeg);
        if (ts >= 0 && (t < 0 || ts < t)) t = ts;
      }
      if (t >= 0 && t < hitT) {
        hitT = t;
        hitCh = ch;
      }
    }
    // первая сплошная клетка на пути (сетка-рабица пропускает, низкие укрытия ракета перелетает)
    let wallT = Infinity;
    traverseSegment(host.grid, x0, y0, x1, y1, (tx, ty, tEnter) => {
      if (tEnter > hitT) return true;
      const m = host.grid.materialAt(tx, ty);
      if (!m || !m.solid || m.lowCover || m.passChance !== undefined) return false;
      wallT = tEnter;
      return true;
    });
    const t = Math.min(hitT, wallT);
    if (t === Infinity) {
      r.x = x1;
      r.y = y1;
      r.traveled += len;
      if (r.traveled >= r.stats.maxRangeMeters * (host.grid.tileSize)) {
        host.onDetonate(r, r.x, r.y, null);
        return true;
      }
      return false;
    }
    const direct = hitT <= wallT ? hitCh : null;
    // точка взрыва — чуть перед преградой, в открытой клетке
    const back = direct ? 0 : 3;
    const ix = x0 + (x1 - x0) * t - r.dx * back;
    const iy = y0 + (y1 - y0) * t - r.dy * back;
    const traveled = r.traveled + len * t;
    r.x = ix;
    r.y = iy;
    r.traveled = traveled;
    if (traveled >= r.stats.armMeters * host.grid.tileSize) host.onDetonate(r, ix, iy, direct);
    else host.onDud(r, ix, iy, direct);
    return true;
  }

  clear(): void {
    this.rockets.length = 0;
  }
}

/** Доля урона взрыва на расстоянии distMeters от центра (1 в центре, 0 на краю и дальше). */
export function blastFalloff(blast: BlastStats, distMeters: number): number {
  if (distMeters >= blast.radiusMeters) return 0;
  return Math.pow(1 - Math.max(0, distMeters) / blast.radiusMeters, blast.falloffPower);
}

/**
 * Ослабление ударной волны по пути от центра взрыва до точки: 1 — ничего на пути, 0 — перекрыто.
 * Тонкие материалы (penResist ≤ wallPassMaxPenResist) пропускают с множителем (1 − damageLoss) × wallDamageKeep,
 * не больше maxWallsPassed стен; бетон, кирпич, толстый металл держат. Стекло и сетка почти не мешают,
 * низкое укрытие (мешки, остов) прикрывает наполовину.
 */
export function blastWallFactor(grid: WorldGrid, x0: number, y0: number, x1: number, y1: number, blast: BlastStats): number {
  let k = 1;
  let walls = 0;
  traverseSegment(grid, x0, y0, x1, y1, (tx, ty) => {
    const m = grid.materialAt(tx, ty);
    if (!m || !m.solid) return false;
    if (m.lowCover) {
      k *= 0.5;
      return false;
    }
    if (m.passChance !== undefined || m.penResist <= 0) {
      k *= 1 - m.damageLoss;
      return false;
    }
    if (m.penResist > blast.wallPassMaxPenResist || ++walls > blast.maxWallsPassed) {
      k = 0;
      return true;
    }
    k *= (1 - m.damageLoss) * blast.wallDamageKeep;
    return false;
  });
  return k;
}

/**
 * Сила реактивной струи в точке (0 — вне конуса): конус назад от стрелка длиной lengthMeters
 * и раствором arcDeg, к краю слабее.
 */
export function backblastIntensity(sx: number, sy: number, facing: number, px: number, py: number, bb: LauncherStats['backblast'], tileSize: number): number {
  const dx = px - sx;
  const dy = py - sy;
  const d = Math.hypot(dx, dy);
  const L = bb.lengthMeters * tileSize;
  if (d > L || d < 1) return 0;
  const off = Math.abs(angleDiff(facing + Math.PI, Math.atan2(dy, dx)));
  if (off > (bb.arcDeg * Math.PI) / 360) return 0;
  return 1 - d / L;
}

/** Стена вплотную позади стрелка — струя отразится в него самого. */
export function backblastReflects(grid: WorldGrid, sx: number, sy: number, facing: number, bb: LauncherStats['backblast']): boolean {
  const back = facing + Math.PI;
  const hit = raycast(grid, sx, sy, Math.cos(back), Math.sin(back), bb.wallReflectMeters * grid.tileSize, (x, y) => {
    const m = grid.materialAt(x, y);
    return !!m && m.solid && !m.lowCover && m.passChance === undefined;
  });
  return hit.hit;
}
