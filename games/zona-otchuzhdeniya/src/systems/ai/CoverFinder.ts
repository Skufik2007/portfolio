/**
 * Точки укрытий, предрассчитанные по карте: проходимые клетки, соседние с непрозрачной
 * сплошной стеной или низким укрытием. Поиск укрытия от угрозы: ближайшая к ИИ точка,
 * из которой нет прямой видимости на угрозу (или низкое укрытие между ними).
 */
import { lineOfSight } from '../world/Raycast';
import type { WorldGrid } from '../world/WorldGrid';

export interface CoverPoint {
  tx: number;
  ty: number;
  x: number;
  y: number;
  low: boolean;
}

export class CoverFinder {
  private buckets = new Map<number, CoverPoint[]>();
  private readonly bucketSize = 8;
  readonly count: number;

  constructor(private readonly grid: WorldGrid) {
    let n = 0;
    for (let ty = 1; ty < grid.height - 1; ty++)
      for (let tx = 1; tx < grid.width - 1; tx++) {
        if (grid.isSolid(tx, ty) || grid.doorAt[grid.idx(tx, ty)] >= 0) continue;
        let near = false;
        let low = false;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const m = grid.materialAt(tx + dx, ty + dy);
          if (!m || !m.solid) continue;
          if (m.opaque) near = true;
          else if (m.lowCover) low = true;
        }
        if (!near && !low) continue;
        const cp: CoverPoint = { tx, ty, x: grid.tileCenter(tx), y: grid.tileCenter(ty), low: !near && low };
        const key = this.key(Math.floor(tx / this.bucketSize), Math.floor(ty / this.bucketSize));
        let b = this.buckets.get(key);
        if (!b) {
          b = [];
          this.buckets.set(key, b);
        }
        b.push(cp);
        n++;
      }
    this.count = n;
  }

  private key(bx: number, by: number): number {
    return bx * 4096 + by;
  }

  /** Укрытие от угрозы (tx,ty в пикселях) в радиусе radiusTiles от точки (x,y). */
  find(x: number, y: number, threatX: number, threatY: number, radiusTiles: number, taken: Set<string>): CoverPoint | null {
    const g = this.grid;
    const ts = g.tileSize;
    const cx = Math.floor(x / ts / this.bucketSize);
    const cy = Math.floor(y / ts / this.bucketSize);
    const rb = Math.ceil(radiusTiles / this.bucketSize);
    let best: CoverPoint | null = null;
    let bestScore = Infinity;
    const blocksHard = (tx: number, ty: number) => g.blocksVisionHard(tx, ty);
    for (let by = cy - rb; by <= cy + rb; by++)
      for (let bx = cx - rb; bx <= cx + rb; bx++) {
        const arr = this.buckets.get(this.key(bx, by));
        if (!arr) continue;
        for (const cp of arr) {
          if (taken.has(`${cp.tx},${cp.ty}`)) continue;
          const d = Math.hypot(cp.x - x, cp.y - y) / ts;
          if (d > radiusTiles) continue;
          const dThreat = Math.hypot(cp.x - threatX, cp.y - threatY) / ts;
          if (dThreat < 4) continue;
          let covered: boolean;
          if (cp.low) {
            // низкое укрытие должно лежать между точкой и угрозой
            const nx = Math.sign(threatX - cp.x);
            const ny = Math.sign(threatY - cp.y);
            const m1 = g.materialAt(cp.tx + nx, cp.ty)?.lowCover;
            const m2 = g.materialAt(cp.tx, cp.ty + ny)?.lowCover;
            covered = !!(m1 || m2);
          } else covered = !lineOfSight(g, threatX, threatY, cp.x, cp.y, blocksHard);
          if (!covered) continue;
          // предпочитаем близкие точки, не приближаясь к угрозе
          const score = d * 1.0 + (dThreat < 8 ? (8 - dThreat) * 2 : 0) + (cp.low ? 1.5 : 0);
          if (score < bestScore) {
            bestScore = score;
            best = cp;
          }
        }
      }
    return best;
  }
}
