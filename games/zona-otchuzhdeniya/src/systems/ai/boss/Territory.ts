/**
 * Территория (поводок) — переиспользуемый компонент: набор прямоугольников из данных карты
 * (объекты boss_zone). Используется как фильтр клеток для поиска пути: носитель не может
 * проложить путь за пределы зоны (плюс допустимый выход overflowTiles для свиты).
 */
import type { PxRect } from '../../world/TiledLoader';

export class Territory {
  constructor(
    readonly rects: PxRect[],
    private readonly ts: number,
  ) {}

  contains(x: number, y: number): boolean {
    return this.rects.some((r) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h);
  }

  containsTile(tx: number, ty: number): boolean {
    return this.contains((tx + 0.5) * this.ts, (ty + 0.5) * this.ts);
  }

  /** Расстояние от центра клетки до зоны в клетках (0 — внутри). */
  tilesOutside(tx: number, ty: number): number {
    const x = (tx + 0.5) * this.ts;
    const y = (ty + 0.5) * this.ts;
    let best = Infinity;
    for (const r of this.rects) {
      const dx = Math.max(r.x - x, 0, x - (r.x + r.w));
      const dy = Math.max(r.y - y, 0, y - (r.y + r.h));
      best = Math.min(best, Math.hypot(dx, dy) / this.ts);
    }
    return best;
  }

  /** Фильтр клеток для поиска пути: внутри зоны или не дальше overflowTiles от неё. */
  filter(overflowTiles = 0): (tx: number, ty: number) => boolean {
    return overflowTiles <= 0 ? (tx, ty) => this.containsTile(tx, ty) : (tx, ty) => this.tilesOutside(tx, ty) <= overflowTiles;
  }

  /** Ближайшая точка внутри зоны (для возврата, если носителя вытолкнули наружу). */
  nearestInside(x: number, y: number, marginPx = 0): { x: number; y: number } {
    let best = { x, y };
    let bestD = Infinity;
    for (const r of this.rects) {
      const px = Math.min(Math.max(x, r.x + marginPx), r.x + r.w - marginPx);
      const py = Math.min(Math.max(y, r.y + marginPx), r.y + r.h - marginPx);
      const d = Math.hypot(px - x, py - y);
      if (d < bestD) {
        bestD = d;
        best = { x: px, y: py };
      }
    }
    return best;
  }
}
