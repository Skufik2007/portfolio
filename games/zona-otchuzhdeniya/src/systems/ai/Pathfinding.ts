/**
 * Поиск пути A* по тайловой сетке (8 направлений, без срезания углов).
 * Закрытые незапертые двери проходимы с доп. стоимостью (ИИ их открывает), запертые — нет.
 * Массивы переиспользуются между поисками (штамп поиска вместо очистки).
 */
import type { WorldGrid } from '../world/WorldGrid';

export interface PathOptions {
  doorCost: number;
  bushCost: number;
  maxNodes: number;
  /**
   * Фильтр клеток (поводок/территория): путь не заходит в клетки, где он false.
   * Стартовая клетка разрешена всегда — чтобы вернуться, если носителя вытолкнули наружу.
   */
  allow?: (tx: number, ty: number) => boolean;
  /** Доп. стоимость клетки (опасные места, обход «не кратчайшим» маршрутом). */
  extraCost?: (tx: number, ty: number) => number;
}

class MinHeap {
  private idx: number[] = [];
  private pri: number[] = [];
  get size(): number {
    return this.idx.length;
  }
  clear(): void {
    this.idx.length = 0;
    this.pri.length = 0;
  }
  push(i: number, p: number): void {
    const a = this.idx;
    const b = this.pri;
    a.push(i);
    b.push(p);
    let c = a.length - 1;
    while (c > 0) {
      const par = (c - 1) >> 1;
      if (b[par] <= b[c]) break;
      [a[par], a[c]] = [a[c], a[par]];
      [b[par], b[c]] = [b[c], b[par]];
      c = par;
    }
  }
  pop(): number {
    const a = this.idx;
    const b = this.pri;
    const top = a[0];
    const li = a.pop() as number;
    const lp = b.pop() as number;
    if (a.length) {
      a[0] = li;
      b[0] = lp;
      let c = 0;
      for (;;) {
        const l = c * 2 + 1;
        const r = l + 1;
        let m = c;
        if (l < a.length && b[l] < b[m]) m = l;
        if (r < a.length && b[r] < b[m]) m = r;
        if (m === c) break;
        [a[m], a[c]] = [a[c], a[m]];
        [b[m], b[c]] = [b[c], b[m]];
        c = m;
      }
    }
    return top;
  }
}

const DIRS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
] as const;

export class Pathfinder {
  private g: Float32Array;
  private came: Int32Array;
  private stamp: Uint32Array;
  private closed: Uint32Array;
  private search = 0;
  private heap = new MinHeap();
  /** Сколько узлов раскрыто суммарно (для профилирования). */
  expanded = 0;

  constructor(private readonly grid: WorldGrid) {
    const n = grid.width * grid.height;
    this.g = new Float32Array(n);
    this.came = new Int32Array(n);
    this.stamp = new Uint32Array(n);
    this.closed = new Uint32Array(n);
  }

  /** Проходима ли клетка для ИИ (запертые двери — нет). */
  passable(tx: number, ty: number): boolean {
    const gr = this.grid;
    if (!gr.inBounds(tx, ty)) return false;
    const i = gr.idx(tx, ty);
    const w = gr.wall[i];
    if (w && gr.materials[w - 1].solid) return false;
    if (gr.blocker[i]) return false;
    const d = gr.doorAt[i];
    if (d >= 0 && gr.doors[d].locked && !gr.doors[d].open) return false;
    return true;
  }

  private stepCost(tx: number, ty: number, opts: PathOptions): number {
    const gr = this.grid;
    const i = gr.idx(tx, ty);
    let c = 0;
    const d = gr.doorAt[i];
    if (d >= 0 && !gr.doors[d].open) c += opts.doorCost;
    if (gr.veg[i]) c += opts.bushCost - 1;
    return c;
  }

  /** Путь в тайлах от (sx,sy) до (ex,ey). null — если не найден. */
  find(sx: number, sy: number, ex: number, ey: number, opts: PathOptions): Array<{ tx: number; ty: number }> | null {
    const gr = this.grid;
    // Цель за пределами разрешённой зоны недостижима
    if (opts.allow && !opts.allow(ex, ey)) return null;
    if (!this.passable(ex, ey)) {
      const alt = this.nearestPassable(ex, ey, 3);
      if (!alt) return null;
      ex = alt.tx;
      ey = alt.ty;
    }
    if (!this.passable(sx, sy)) {
      const alt = this.nearestPassable(sx, sy, 2);
      if (!alt) return null;
      sx = alt.tx;
      sy = alt.ty;
    }
    this.search++;
    const s = this.search;
    const W = gr.width;
    const start = sy * W + sx;
    const goal = ey * W + ex;
    const heap = this.heap;
    heap.clear();
    this.g[start] = 0;
    this.stamp[start] = s;
    this.came[start] = -1;
    heap.push(start, this.h(sx, sy, ex, ey));
    let nodes = 0;
    while (heap.size) {
      const cur = heap.pop();
      if (cur === goal) return this.reconstruct(goal);
      if (this.closed[cur] === s) continue;
      this.closed[cur] = s;
      if (++nodes > opts.maxNodes) break;
      this.expanded++;
      const cx = cur % W;
      const cy = (cur - cx) / W;
      for (const [dx, dy, cost] of DIRS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (!this.passable(nx, ny)) continue;
        if (opts.allow && !opts.allow(nx, ny)) continue;
        if (dx !== 0 && dy !== 0 && (!this.passable(cx + dx, cy) || !this.passable(cx, cy + dy))) continue;
        const ni = ny * W + nx;
        if (this.closed[ni] === s) continue;
        const ng = this.g[cur] + cost + this.stepCost(nx, ny, opts) + (opts.extraCost ? opts.extraCost(nx, ny) : 0);
        if (this.stamp[ni] !== s || ng < this.g[ni]) {
          this.stamp[ni] = s;
          this.g[ni] = ng;
          this.came[ni] = cur;
          heap.push(ni, ng + this.h(nx, ny, ex, ey));
        }
      }
    }
    return null;
  }

  private h(x: number, y: number, ex: number, ey: number): number {
    const dx = Math.abs(x - ex);
    const dy = Math.abs(y - ey);
    return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy);
  }

  private reconstruct(goal: number): Array<{ tx: number; ty: number }> {
    const W = this.grid.width;
    const out: Array<{ tx: number; ty: number }> = [];
    let c = goal;
    let guard = 0;
    while (c >= 0 && guard++ < 100000) {
      out.push({ tx: c % W, ty: Math.floor(c / W) });
      c = this.came[c];
    }
    out.reverse();
    return out;
  }

  nearestPassable(tx: number, ty: number, r: number): { tx: number; ty: number } | null {
    for (let d = 1; d <= r; d++)
      for (let y = ty - d; y <= ty + d; y++)
        for (let x = tx - d; x <= tx + d; x++) if (this.passable(x, y)) return { tx: x, ty: y };
    return null;
  }

  /** Прямая проходимость между клетками (для сглаживания пути). */
  walkableLine(x0: number, y0: number, x1: number, y1: number, allow?: (tx: number, ty: number) => boolean): boolean {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 3;
    for (let i = 0; i <= steps; i++) {
      const fx = x0 + ((x1 - x0) * i) / Math.max(1, steps);
      const fy = y0 + ((y1 - y0) * i) / Math.max(1, steps);
      // проверяем «коридор» шириной в персонажа
      for (const [ox, oy] of [
        [0.3, 0.3],
        [-0.3, 0.3],
        [0.3, -0.3],
        [-0.3, -0.3],
      ]) {
        const tx = Math.floor(fx + 0.5 + ox);
        const ty = Math.floor(fy + 0.5 + oy);
        if (!this.passable(tx, ty)) return false;
        if (allow && !allow(tx, ty)) return false;
        const d = this.grid.doorAt[this.grid.idx(tx, ty)];
        if (d >= 0 && !this.grid.doors[d].open) return false;
      }
    }
    return true;
  }

  /** Сглаживание: убираем промежуточные точки, если между ними прямая проходимость. */
  smooth(path: Array<{ tx: number; ty: number }>, allow?: (tx: number, ty: number) => boolean): Array<{ tx: number; ty: number }> {
    if (path.length <= 2) return path;
    const out = [path[0]];
    let i = 0;
    while (i < path.length - 1) {
      let j = path.length - 1;
      while (j > i + 1 && !this.walkableLine(path[i].tx, path[i].ty, path[j].tx, path[j].ty, allow)) j--;
      out.push(path[j]);
      i = j;
    }
    return out;
  }
}
