/** API для процедурной сборки карт и экспорта в формат Tiled JSON (.tmj). */
import { Rng } from '../src/core/Rng';
import type { TileSpec } from './tilePainter';

export type PropValue = string | number | boolean;
export interface TiledProp {
  name: string;
  type: 'string' | 'int' | 'float' | 'bool';
  value: PropValue;
}
export interface TiledObject {
  id: number;
  name: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: 0;
  visible: true;
  properties?: TiledProp[];
}

const TS = 32;

function toProps(props: Record<string, PropValue | undefined>): TiledProp[] {
  const out: TiledProp[] = [];
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined) continue;
    const type = typeof value === 'boolean' ? 'bool' : typeof value === 'number' ? (Number.isInteger(value) ? 'int' : 'float') : 'string';
    out.push({ name, type, value });
  }
  return out;
}

export class MapBuilder {
  readonly floor: Uint16Array;
  readonly walls: Uint16Array;
  readonly veg: Uint16Array;
  readonly decor: Uint16Array;
  /** Зарезервированные клетки (дороги, здания) — туда не ставим деревья и кусты. */
  readonly reserved: Uint8Array;
  readonly lockedDoors = new Set<number>();
  readonly objects: TiledObject[] = [];
  private nextObjectId = 1;
  private readonly gid: Record<string, number> = {};

  constructor(
    readonly width: number,
    readonly height: number,
    readonly tiles: TileSpec[],
    readonly rng: Rng,
    readonly mapProps: Record<string, PropValue>,
  ) {
    const n = width * height;
    this.floor = new Uint16Array(n);
    this.walls = new Uint16Array(n);
    this.veg = new Uint16Array(n);
    this.decor = new Uint16Array(n);
    this.reserved = new Uint8Array(n);
    for (const t of tiles) this.gid[t.key] = t.id + 1;
  }

  g(key: string): number {
    const v = this.gid[key];
    if (!v) throw new Error(`Неизвестный тайл ${key}`);
    return v;
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  idx(x: number, y: number): number {
    return y * this.width + x;
  }

  setFloor(x: number, y: number, key: string): void {
    if (this.inside(x, y)) this.floor[this.idx(x, y)] = this.g(key);
  }

  fillFloor(x: number, y: number, w: number, h: number, key: string): void {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.setFloor(xx, yy, key);
  }

  setWall(x: number, y: number, key: string): void {
    if (!this.inside(x, y)) return;
    const i = this.idx(x, y);
    this.walls[i] = this.g(key);
    this.veg[i] = 0;
  }

  fillWall(x: number, y: number, w: number, h: number, key: string): void {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.setWall(xx, yy, key);
  }

  clearWall(x: number, y: number): void {
    if (this.inside(x, y)) this.walls[this.idx(x, y)] = 0;
  }

  hasWall(x: number, y: number): boolean {
    return !this.inside(x, y) || this.walls[this.idx(x, y)] !== 0;
  }

  setVeg(x: number, y: number, key: string): void {
    if (this.inside(x, y) && !this.hasWall(x, y)) this.veg[this.idx(x, y)] = this.g(key);
  }

  setDecor(x: number, y: number, key: string): void {
    if (this.inside(x, y)) this.decor[this.idx(x, y)] = this.g(key);
  }

  reserve(x: number, y: number, w: number, h: number, margin = 0): void {
    for (let yy = y - margin; yy < y + h + margin; yy++)
      for (let xx = x - margin; xx < x + w + margin; xx++) if (this.inside(xx, yy)) this.reserved[this.idx(xx, yy)] = 1;
  }

  isReserved(x: number, y: number): boolean {
    return !this.inside(x, y) || this.reserved[this.idx(x, y)] === 1;
  }

  hline(x1: number, x2: number, y: number, key: string): void {
    for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++) this.setWall(x, y, key);
  }

  vline(x: number, y1: number, y2: number, key: string): void {
    for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) this.setWall(x, y, key);
  }

  outline(x: number, y: number, w: number, h: number, key: string): void {
    this.hline(x, x + w - 1, y, key);
    this.hline(x, x + w - 1, y + h - 1, key);
    this.vline(x, y, y + h - 1, key);
    this.vline(x + w - 1, y, y + h - 1, key);
  }

  /** Помещение: стены по периметру, пол внутри, резерв вокруг. Возвращает внутренний прямоугольник. */
  room(x: number, y: number, w: number, h: number, wallKey: string, floorKey: string, margin = 1) {
    this.fillFloor(x, y, w, h, floorKey);
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.veg[this.idx(xx, yy)] = 0;
    this.outline(x, y, w, h, wallKey);
    this.reserve(x, y, w, h, margin);
    return { x1: x + 1, y1: y + 1, x2: x + w - 2, y2: y + h - 2 };
  }

  opening(x: number, y: number): void {
    this.clearWall(x, y);
  }

  windowAt(x: number, y: number): void {
    this.setWall(x, y, 'window');
  }

  /** Дверь в проёме стены. key — id ключа, если заперта. */
  door(x: number, y: number, opts: { material?: 'wood' | 'metal'; key?: string; name?: string } = {}): void {
    this.clearWall(x, y);
    const floorHere = this.floor[this.idx(x, y)];
    if (!floorHere) this.setFloor(x, y, 'concrete_floor');
    if (opts.key) this.lockedDoors.add(this.idx(x, y));
    this.object('door', x, y, 1, 1, { material: opts.material ?? 'wood', key: opts.key }, opts.name ?? '');
  }

  object(type: string, x: number, y: number, w: number, h: number, props: Record<string, PropValue | undefined> = {}, name = ''): TiledObject {
    const obj: TiledObject = {
      id: this.nextObjectId++,
      name,
      type,
      x: x * TS,
      y: y * TS,
      width: w * TS,
      height: h * TS,
      rotation: 0,
      visible: true,
    };
    const p = toProps(props);
    if (p.length) obj.properties = p;
    this.objects.push(obj);
    return obj;
  }

  container(x: number, y: number, table: string, name = ''): void {
    if (this.hasWall(x, y)) throw new Error(`Контейнер ${table} в стене (${x},${y})`);
    this.object('container', x, y, 1, 1, { table }, name);
  }

  lootSpot(x: number, y: number, table = 'loose_common'): void {
    if (this.hasWall(x, y)) throw new Error(`Точка лута в стене (${x},${y})`);
    this.object('loot_spot', x, y, 1, 1, { table });
  }

  circleFloor(cx: number, cy: number, r: number, key: string, jitter = 0): void {
    for (let y = Math.floor(cy - r - 2); y <= cy + r + 2; y++)
      for (let x = Math.floor(cx - r - 2); x <= cx + r + 2; x++) {
        const d = Math.hypot(x - cx, y - cy) + (jitter ? (this.rng.next() - 0.5) * jitter : 0);
        if (d <= r) this.setFloor(x, y, key);
      }
  }

  /** Дорожка по ломаной. */
  path(points: Array<[number, number]>, width: number, key: string, reserveMargin = 1): void {
    for (let i = 0; i < points.length - 1; i++) {
      const [x0, y0] = points[i];
      const [x1, y1] = points[i + 1];
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
      for (let s = 0; s <= steps; s++) {
        const x = Math.round(x0 + ((x1 - x0) * s) / steps);
        const y = Math.round(y0 + ((y1 - y0) * s) / steps);
        const h = Math.floor(width / 2);
        for (let dy = -h; dy < width - h; dy++)
          for (let dx = -h; dx < width - h; dx++) {
            this.setFloor(x + dx, y + dy, key);
          }
        this.reserve(x - h, y - h, width, width, reserveMargin);
      }
    }
  }

  /** Проверка связности: все точки из списка должны быть достижимы из первой (запертые двери непроходимы). */
  checkReachable(points: Array<{ x: number; y: number; label: string }>): string[] {
    const w = this.width;
    const seen = new Uint8Array(this.width * this.height);
    const start = points[0];
    const queue: number[] = [this.idx(start.x, start.y)];
    seen[queue[0]] = 1;
    while (queue.length) {
      const i = queue.pop() as number;
      const x = i % w;
      const y = Math.floor(i / w);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx;
        const ny = y + dy;
        if (!this.inside(nx, ny)) continue;
        const ni = this.idx(nx, ny);
        if (seen[ni] || this.walls[ni] !== 0 || this.lockedDoors.has(ni)) continue;
        seen[ni] = 1;
        queue.push(ni);
      }
    }
    const bad: string[] = [];
    for (const p of points) if (!seen[this.idx(p.x, p.y)]) bad.push(`${p.label} (${p.x},${p.y})`);
    return bad;
  }

  toTiled(tilesetImage: string, columns: number): object {
    const layer = (id: number, name: string, data: Uint16Array) => ({
      id,
      name,
      type: 'tilelayer',
      width: this.width,
      height: this.height,
      x: 0,
      y: 0,
      opacity: 1,
      visible: true,
      data: Array.from(data),
    });
    const rows = Math.ceil(this.tiles.length / columns);
    return {
      compressionlevel: -1,
      width: this.width,
      height: this.height,
      infinite: false,
      orientation: 'orthogonal',
      renderorder: 'right-down',
      tilewidth: TS,
      tileheight: TS,
      type: 'map',
      version: '1.10',
      tiledversion: '1.10.2',
      nextlayerid: 6,
      nextobjectid: this.nextObjectId,
      properties: toProps(this.mapProps),
      layers: [
        layer(1, 'floor', this.floor),
        layer(2, 'decor', this.decor),
        layer(3, 'walls', this.walls),
        layer(4, 'vegetation', this.veg),
        { id: 5, name: 'objects', type: 'objectgroup', draworder: 'topdown', opacity: 1, visible: true, x: 0, y: 0, objects: this.objects },
      ],
      tilesets: [
        {
          firstgid: 1,
          name: 'zone_tiles',
          image: tilesetImage,
          imagewidth: columns * TS,
          imageheight: rows * TS,
          columns,
          tilecount: this.tiles.length,
          tilewidth: TS,
          tileheight: TS,
          margin: 0,
          spacing: 0,
          tiles: this.tiles.map((t) => {
            const spec = t as TileSpec & { surface?: string; material?: string; vegetation?: string };
            const props: Record<string, PropValue | undefined> = { key: t.key, kind: t.kind };
            if (spec.surface) props.surface = spec.surface;
            if (spec.material) props.material = spec.material;
            if (spec.vegetation) props.vegetation = spec.vegetation;
            return { id: t.id, properties: toProps(props) };
          }),
        },
      ],
    };
  }
}

/** Гладкий value-noise на хэше, [0,1]. */
export function makeNoise(seed: string, cell: number): (x: number, y: number) => number {
  const h = (ix: number, iy: number) => Rng.hash(`${seed}:${ix}:${iy}`)[0] / 4294967296;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number) => {
    const fx = x / cell;
    const fy = y / cell;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = smooth(fx - ix);
    const ty = smooth(fy - iy);
    const a = h(ix, iy);
    const b = h(ix + 1, iy);
    const c = h(ix, iy + 1);
    const d = h(ix + 1, iy + 1);
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
}
