/** Движение круга по тайловой сетке с выталкиванием из непроходимых клеток. */
import type { WorldGrid } from './WorldGrid';

export interface Vec2 {
  x: number;
  y: number;
}

/** Выталкивает круг из твёрдых клеток. Возвращает true, если было столкновение. */
export function resolveCircle(grid: WorldGrid, p: Vec2, r: number, solid: (tx: number, ty: number) => boolean = (tx, ty) => grid.isSolid(tx, ty)): boolean {
  const ts = grid.tileSize;
  let collided = false;
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    const minTx = Math.floor((p.x - r) / ts);
    const maxTx = Math.floor((p.x + r) / ts);
    const minTy = Math.floor((p.y - r) / ts);
    const maxTy = Math.floor((p.y + r) / ts);
    for (let ty = minTy; ty <= maxTy; ty++)
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (!solid(tx, ty)) continue;
        const bx0 = tx * ts;
        const by0 = ty * ts;
        const nx = Math.max(bx0, Math.min(p.x, bx0 + ts));
        const ny = Math.max(by0, Math.min(p.y, by0 + ts));
        const dx = p.x - nx;
        const dy = p.y - ny;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        collided = true;
        moved = true;
        if (d2 > 1e-9) {
          const d = Math.sqrt(d2);
          const push = r - d;
          p.x += (dx / d) * push;
          p.y += (dy / d) * push;
        } else {
          // Центр внутри клетки — выталкиваем по кратчайшей оси.
          const left = p.x - bx0;
          const right = bx0 + ts - p.x;
          const top = p.y - by0;
          const bottom = by0 + ts - p.y;
          const m = Math.min(left, right, top, bottom);
          if (m === left) p.x = bx0 - r;
          else if (m === right) p.x = bx0 + ts + r;
          else if (m === top) p.y = by0 - r;
          else p.y = by0 + ts + r;
        }
      }
    if (!moved) break;
  }
  return collided;
}

/** Перемещает круг на (dx,dy) с подшагами, чтобы не проходить сквозь стены. */
export function moveCircle(grid: WorldGrid, p: Vec2, r: number, dx: number, dy: number, solid?: (tx: number, ty: number) => boolean): boolean {
  const len = Math.sqrt(dx * dx + dy * dy);
  const steps = Math.max(1, Math.ceil(len / (r * 0.5)));
  let collided = false;
  for (let i = 0; i < steps; i++) {
    p.x += dx / steps;
    p.y += dy / steps;
    if (resolveCircle(grid, p, r, solid)) collided = true;
  }
  return collided;
}
