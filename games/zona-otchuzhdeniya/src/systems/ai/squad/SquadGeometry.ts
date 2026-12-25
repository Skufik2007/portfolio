/**
 * Геометрия для тактики отряда (по тайловой сетке, без движка):
 *  - тип позиции противника: комната (с выходами-дверями), коридор или открытое место;
 *  - позиция для стрельбы по точке (прямая видимость, дистанция, укрытие рядом);
 *  - укрытая точка вне линии огня угрозы;
 *  - обходной маршрут — не кратчайший: второй путь со штрафом на клетки кратчайшего;
 *  - безопасность гранаты/ракеты и реактивной струи для своих.
 */
import { lineOfSight } from '../../world/Raycast';
import type { WorldGrid } from '../../world/WorldGrid';
import type { Pathfinder, PathOptions } from '../Pathfinding';
import type { LauncherStats } from '../../inventory/Item';
import { backblastIntensity, backblastReflects } from '../../combat/Rockets';
import type { PlayerArea } from './TacticSelector';

export interface Pt {
  x: number;
  y: number;
}

/** Бойцы для проверок безопасности (живые свои). */
export interface FriendLike {
  id: string;
  x: number;
  y: number;
  alive: boolean;
}

export interface AreaExit {
  tx: number;
  ty: number;
  /** Центр двери. */
  x: number;
  y: number;
  /** Где держать выход снаружи (напротив двери, в паре клеток). */
  hold: Pt;
}

export interface AreaInfo {
  area: PlayerArea;
  tiles: number;
  exits: AreaExit[];
  /** Центр помещения (для комнаты). */
  center: Pt | null;
}

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/**
 * Что вокруг точки: заливка по проходимым клеткам без дверей (двери — выходы). Небольшая
 * замкнутая область — комната; иначе — коридор (узко вокруг точки) или открытое место.
 */
export function classifyArea(grid: WorldGrid, x: number, y: number, maxTiles = 1400): AreaInfo {
  const sx = grid.toTile(x);
  const sy = grid.toTile(y);
  if (!grid.inBounds(sx, sy) || (grid.isSolid(sx, sy) && grid.doorAt[grid.idx(sx, sy)] < 0)) return { area: 'unknown', tiles: 0, exits: [], center: null };
  const W = grid.width;
  const seen = new Set<number>([sy * W + sx]);
  const queue: number[] = [sy * W + sx];
  const doors = new Map<number, { tx: number; ty: number }>();
  let sumX = 0;
  let sumY = 0;
  let overflow = false;
  for (let qi = 0; qi < queue.length; qi++) {
    if (seen.size > maxTiles) {
      overflow = true;
      break;
    }
    const c = queue[qi];
    const cx = c % W;
    const cy = (c - cx) / W;
    sumX += cx;
    sumY += cy;
    for (const [dx, dy] of N4) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!grid.inBounds(nx, ny)) continue;
      const ni = ny * W + nx;
      if (seen.has(ni)) continue;
      if (grid.doorAt[ni] >= 0) {
        doors.set(ni, { tx: nx, ty: ny });
        continue;
      }
      if (grid.isSolid(nx, ny)) continue;
      seen.add(ni);
      queue.push(ni);
    }
  }
  if (overflow) {
    // узко вокруг точки — коридор
    let open = 0;
    for (let yy = sy - 2; yy <= sy + 2; yy++) for (let xx = sx - 2; xx <= sx + 2; xx++) if (!grid.isSolid(xx, yy)) open++;
    return { area: open <= 16 ? 'corridor' : 'open', tiles: seen.size, exits: [], center: null };
  }
  const exits: AreaExit[] = [];
  const ts = grid.tileSize;
  for (const d of doors.values()) {
    // наружная сторона двери — соседняя проходимая клетка не из комнаты
    for (const [dx, dy] of N4) {
      const ox = d.tx + dx;
      const oy = d.ty + dy;
      if (!grid.inBounds(ox, oy) || grid.isSolid(ox, oy) || seen.has(oy * W + ox) || grid.doorAt[oy * W + ox] >= 0) continue;
      let hx = ox;
      let hy = oy;
      for (let k = 0; k < 2; k++) if (!grid.isSolid(hx + dx, hy + dy)) {
        hx += dx;
        hy += dy;
      }
      exits.push({ tx: d.tx, ty: d.ty, x: grid.tileCenter(d.tx), y: grid.tileCenter(d.ty), hold: { x: grid.tileCenter(hx), y: grid.tileCenter(hy) } });
      break;
    }
  }
  const n = Math.max(1, queue.length);
  return { area: 'room', tiles: seen.size, exits, center: { x: (sumX / n + 0.5) * ts, y: (sumY / n + 0.5) * ts } };
}

/** Рядом с клеткой есть сплошная непрозрачная стена (можно прижаться). */
export function coverAdjacent(grid: WorldGrid, tx: number, ty: number): boolean {
  for (const [dx, dy] of N4) {
    const m = grid.materialAt(tx + dx, ty + dy);
    if (m && m.solid && m.opaque) return true;
  }
  return false;
}

export interface SpotOptions {
  /** Радиус поиска вокруг from, клетки. */
  searchRadius: number;
  allow?: (tx: number, ty: number) => boolean;
  /** Опасные точки — не вставать. */
  avoid?: (x: number, y: number) => boolean;
  /** Уже занятые места (не ближе полутора клеток). */
  taken?: Pt[];
  /** true — нужна прямая видимость на target, false — наоборот, укрыться от него, null — неважно. */
  needLos: boolean | null;
  /** Что перекрывает линию на target (по умолчанию — непрозрачное: стены, закрытые двери). */
  losBlocks?: (tx: number, ty: number) => boolean;
}

/** Лучшая клетка рядом с from по дистанции до target (м) и видимости; с укрытием рядом — лучше. */
export function findSpot(grid: WorldGrid, from: Pt, target: Pt, minD: number, maxD: number, o: SpotOptions): Pt | null {
  const ts = grid.tileSize;
  const fx = grid.toTile(from.x);
  const fy = grid.toTile(from.y);
  const r = Math.max(1, Math.round(o.searchRadius));
  const mid = (minD + maxD) / 2;
  let best: Pt | null = null;
  let bestScore = Infinity;
  const blocks = o.losBlocks ?? ((x: number, y: number) => grid.blocksVisionHard(x, y));
  for (let ty = fy - r; ty <= fy + r; ty++)
    for (let tx = fx - r; tx <= fx + r; tx++) {
      if (!grid.inBounds(tx, ty) || grid.isSolid(tx, ty) || grid.doorAt[grid.idx(tx, ty)] >= 0) continue;
      if (o.allow && !o.allow(tx, ty)) continue;
      const x = grid.tileCenter(tx);
      const y = grid.tileCenter(ty);
      const dFrom = Math.hypot(x - from.x, y - from.y) / ts;
      if (dFrom > r) continue;
      const d = Math.hypot(x - target.x, y - target.y) / ts;
      if (d < minD || d > maxD) continue;
      if (o.avoid?.(x, y)) continue;
      if (o.taken?.some((p) => Math.hypot(p.x - x, p.y - y) < ts * 1.5)) continue;
      if (o.needLos !== null && lineOfSight(grid, x, y, target.x, target.y, blocks) !== o.needLos) continue;
      const score = dFrom + Math.abs(d - mid) * 0.3 - (coverAdjacent(grid, tx, ty) ? 2 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
  return best;
}

export interface AltRoute {
  /** Обходной путь (точки). */
  path: Pt[];
  /** Кратчайший (для отладки и сравнения). */
  base: Pt[];
}

/**
 * Обходной маршрут: сначала кратчайший путь, затем второй — со штрафом на клетки рядом с его
 * серединой. Если второй почти совпадает с первым или слишком длинный — null.
 */
export function altRoute(pf: Pathfinder, grid: WorldGrid, from: Pt, to: Pt, opts: PathOptions, penalty = 30): AltRoute | null {
  const sx = grid.toTile(from.x);
  const sy = grid.toTile(from.y);
  const ex = grid.toTile(to.x);
  const ey = grid.toTile(to.y);
  const base = pf.find(sx, sy, ex, ey, opts);
  if (!base || base.length < 8) return null;
  const W = grid.width;
  const pen = new Set<number>();
  for (let i = 3; i < base.length - 3; i++)
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) pen.add((base[i].ty + dy) * W + (base[i].tx + dx));
  const extra = opts.extraCost;
  const alt = pf.find(sx, sy, ex, ey, { ...opts, extraCost: (tx, ty) => (pen.has(ty * W + tx) ? penalty : 0) + (extra ? extra(tx, ty) : 0) });
  if (!alt || alt.length < 4) return null;
  let overlap = 0;
  for (let i = 3; i < alt.length - 3; i++) if (pen.has(alt[i].ty * W + alt[i].tx)) overlap++;
  if (overlap / Math.max(1, alt.length - 6) > 0.6) return null;
  if (alt.length > base.length * 3.2 + 10) return null;
  const toPts = (p: Array<{ tx: number; ty: number }>) => p.map((n) => ({ x: grid.tileCenter(n.tx), y: grid.tileCenter(n.ty) }));
  return { path: toPts(pf.smooth(alt, opts.allow)), base: toPts(base) };
}

/** С какой стороны обходит маршрут относительно направления from→to: 1 — справа, −1 — слева. */
export function routeSide(from: Pt, to: Pt, path: Pt[]): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  let s = 0;
  for (const p of path) s += dx * (p.y - from.y) - dy * (p.x - from.x);
  // экранные координаты (y вниз): положительное — по часовой стрелке, то есть справа
  return s >= 0 ? 1 : -1;
}

/** Никого из своих в радиусе поражения точки (граната, ракета). */
export function blastSafe(point: Pt, radiusPx: number, friends: readonly FriendLike[]): boolean {
  return !friends.some((f) => f.alive && Math.hypot(f.x - point.x, f.y - point.y) < radiusPx);
}

/** Выстрел из гранатомёта безопасен для своих: позади никого в конусе струи и нет стены вплотную. */
export function backblastSafe(grid: WorldGrid, shooter: FriendLike & { facing: number }, bb: LauncherStats['backblast'], friends: readonly FriendLike[]): boolean {
  if (backblastReflects(grid, shooter.x, shooter.y, shooter.facing, bb)) return false;
  return !friends.some((f) => f.alive && f.id !== shooter.id && backblastIntensity(shooter.x, shooter.y, shooter.facing, f.x, f.y, bb, grid.tileSize) > 0);
}
