/** Пространственная сетка для быстрых запросов «кто рядом» (пули, восприятие ИИ, взаимодействие). */
export interface HasPos {
  x: number;
  y: number;
}

export class SpatialHash<T extends HasPos> {
  private cells = new Map<number, T[]>();

  constructor(private readonly cellSize: number) {}

  private key(cx: number, cy: number): number {
    return ((cx + 1024) << 12) | (cy + 1024);
  }

  clear(): void {
    this.cells.clear();
  }

  insert(obj: T): void {
    const k = this.key(Math.floor(obj.x / this.cellSize), Math.floor(obj.y / this.cellSize));
    let arr = this.cells.get(k);
    if (!arr) {
      arr = [];
      this.cells.set(k, arr);
    }
    arr.push(obj);
  }

  rebuild(objs: Iterable<T>): void {
    this.clear();
    for (const o of objs) this.insert(o);
  }

  /** Все объекты в прямоугольнике (по ячейкам — возможны лишние, фильтруйте точной проверкой). */
  queryRect(x0: number, y0: number, x1: number, y1: number, out: T[] = []): T[] {
    const cx0 = Math.floor(Math.min(x0, x1) / this.cellSize);
    const cx1 = Math.floor(Math.max(x0, x1) / this.cellSize);
    const cy0 = Math.floor(Math.min(y0, y1) / this.cellSize);
    const cy1 = Math.floor(Math.max(y0, y1) / this.cellSize);
    for (let cy = cy0; cy <= cy1; cy++)
      for (let cx = cx0; cx <= cx1; cx++) {
        const arr = this.cells.get(this.key(cx, cy));
        if (arr) for (const o of arr) out.push(o);
      }
    return out;
  }

  queryRadius(x: number, y: number, r: number, out: T[] = []): T[] {
    const tmp = this.queryRect(x - r, y - r, x + r, y + r);
    const r2 = r * r;
    for (const o of tmp) {
      const dx = o.x - x;
      const dy = o.y - y;
      if (dx * dx + dy * dy <= r2) out.push(o);
    }
    return out;
  }
}
