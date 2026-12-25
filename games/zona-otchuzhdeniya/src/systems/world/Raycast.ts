/**
 * Рейкасты по тайловой сетке (DDA, Amanatides–Woo). Все координаты в пикселях.
 */
import type { WorldGrid } from './WorldGrid';

export type TilePredicate = (tx: number, ty: number) => boolean;

export interface RayHit {
  /** Пройденное расстояние до препятствия (или maxDist). */
  dist: number;
  hit: boolean;
  tx: number;
  ty: number;
  /** 0 — пересекли вертикальную грань (нормаль по X), 1 — горизонтальную (нормаль по Y). */
  side: 0 | 1;
}

/**
 * Луч из (x0,y0) в направлении (dx,dy) (нормализованном) до maxDist.
 * blocks — предикат непрозрачной клетки. visit — вызывается для каждой пройденной клетки
 * (включая клетку-препятствие), удобно для «исследованных» тайлов тумана войны.
 */
export function raycast(
  grid: WorldGrid,
  x0: number,
  y0: number,
  dx: number,
  dy: number,
  maxDist: number,
  blocks: TilePredicate,
  visit?: (tx: number, ty: number) => void,
): RayHit {
  const ts = grid.tileSize;
  const x = x0 / ts;
  const y = y0 / ts;
  let tx = Math.floor(x);
  let ty = Math.floor(y);
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tMaxX = dx > 0 ? (tx + 1 - x) * tDeltaX : dx < 0 ? (x - tx) * tDeltaX : Infinity;
  let tMaxY = dy > 0 ? (ty + 1 - y) * tDeltaY : dy < 0 ? (y - ty) * tDeltaY : Infinity;
  const maxT = maxDist / ts;
  let side: 0 | 1 = 0;
  visit?.(tx, ty);
  for (let guard = 0; guard < 4096; guard++) {
    let t: number;
    if (tMaxX < tMaxY) {
      t = tMaxX;
      tMaxX += tDeltaX;
      tx += stepX;
      side = 0;
    } else {
      t = tMaxY;
      tMaxY += tDeltaY;
      ty += stepY;
      side = 1;
    }
    if (t > maxT) return { dist: maxDist, hit: false, tx, ty, side };
    if (!grid.inBounds(tx, ty)) return { dist: t * ts, hit: true, tx, ty, side };
    visit?.(tx, ty);
    if (blocks(tx, ty)) return { dist: t * ts, hit: true, tx, ty, side };
  }
  return { dist: maxDist, hit: false, tx, ty, side };
}

/** Есть ли прямая видимость между точками (стартовая клетка не проверяется). */
export function lineOfSight(grid: WorldGrid, x0: number, y0: number, x1: number, y1: number, blocks: TilePredicate): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len < 1e-6) return true;
  const hit = raycast(grid, x0, y0, dx / len, dy / len, len, blocks);
  // Если цель находится в клетке-препятствии (например, в кусте), считаем, что до неё дошли.
  if (hit.hit && hit.tx === Math.floor(x1 / grid.tileSize) && hit.ty === Math.floor(y1 / grid.tileSize)) return true;
  return !hit.hit;
}

/**
 * Обход клеток вдоль отрезка. cb получает клетку, параметр входа t∈[0,1] и грань входа.
 * Если cb возвращает true — обход прекращается.
 */
export function traverseSegment(
  grid: WorldGrid,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  cb: (tx: number, ty: number, tEnter: number, side: 0 | 1) => boolean,
): void {
  const ts = grid.tileSize;
  const dxp = x1 - x0;
  const dyp = y1 - y0;
  const len = Math.sqrt(dxp * dxp + dyp * dyp);
  if (len < 1e-6) return;
  const dx = dxp / len;
  const dy = dyp / len;
  const x = x0 / ts;
  const y = y0 / ts;
  let tx = Math.floor(x);
  let ty = Math.floor(y);
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tMaxX = dx > 0 ? (tx + 1 - x) * tDeltaX : dx < 0 ? (x - tx) * tDeltaX : Infinity;
  let tMaxY = dy > 0 ? (ty + 1 - y) * tDeltaY : dy < 0 ? (y - ty) * tDeltaY : Infinity;
  const maxT = len / ts;
  for (let guard = 0; guard < 4096; guard++) {
    let t: number;
    let side: 0 | 1;
    if (tMaxX < tMaxY) {
      t = tMaxX;
      tMaxX += tDeltaX;
      tx += stepX;
      side = 0;
    } else {
      t = tMaxY;
      tMaxY += tDeltaY;
      ty += stepY;
      side = 1;
    }
    if (t > maxT) return;
    if (cb(tx, ty, t / maxT, side)) return;
  }
}
