/**
 * Модель мира рейда: тайловая сетка с поверхностями, материалами стен, растительностью и дверями.
 * Чистый TS, без Phaser. Используется движением, обзором, звуком, баллистикой и ИИ.
 */

export interface MaterialDef {
  id: string;
  name: string;
  solid: boolean;
  opaque: boolean;
  penResist: number;
  damageLoss: number;
  ricochet: number;
  impact: string;
  soundDamp: number;
  passChance?: number;
  lowCover?: boolean;
}

export interface SurfaceDef {
  id: string;
  name: string;
  noise: number;
  speed: number;
}

export interface DoorState {
  index: number;
  tx: number;
  ty: number;
  open: boolean;
  locked: boolean;
  keyId: string | null;
  material: MaterialDef;
  name: string;
  /** true — полотно лежит горизонтально (стены слева и справа), проход по вертикали. */
  horizontal: boolean;
  /** Взломана/открыта ключом в этом рейде. */
  unlockedThisRaid: boolean;
}

export const VEG_NONE = 0;
export const VEG_BUSH = 1;

export class WorldGrid {
  readonly surface: Uint8Array;
  /** 0 — нет стены, иначе индекс материала + 1. */
  readonly wall: Uint8Array;
  readonly veg: Uint8Array;
  /** -1 — нет двери, иначе индекс в doors. */
  readonly doorAt: Int16Array;
  /** Непроходимые объекты (крупные контейнеры). */
  readonly blocker: Uint8Array;
  readonly doors: DoorState[] = [];
  /** Счётчик версий: растёт при изменении проходимости/видимости (двери). */
  version = 0;

  constructor(
    readonly width: number,
    readonly height: number,
    readonly tileSize: number,
    readonly materials: MaterialDef[],
    readonly surfaces: SurfaceDef[],
  ) {
    const n = width * height;
    this.surface = new Uint8Array(n);
    this.wall = new Uint8Array(n);
    this.veg = new Uint8Array(n);
    this.doorAt = new Int16Array(n).fill(-1);
    this.blocker = new Uint8Array(n);
  }

  get pixelWidth(): number {
    return this.width * this.tileSize;
  }

  get pixelHeight(): number {
    return this.height * this.tileSize;
  }

  inBounds(tx: number, ty: number): boolean {
    return tx >= 0 && ty >= 0 && tx < this.width && ty < this.height;
  }

  idx(tx: number, ty: number): number {
    return ty * this.width + tx;
  }

  toTile(px: number): number {
    return Math.floor(px / this.tileSize);
  }

  tileCenter(t: number): number {
    return (t + 0.5) * this.tileSize;
  }

  materialIndex(id: string): number {
    const i = this.materials.findIndex((m) => m.id === id);
    if (i < 0) throw new Error(`Неизвестный материал: ${id}`);
    return i;
  }

  surfaceIndex(id: string): number {
    const i = this.surfaces.findIndex((s) => s.id === id);
    if (i < 0) throw new Error(`Неизвестная поверхность: ${id}`);
    return i;
  }

  /** Материал стены или закрытой двери в клетке. */
  materialAt(tx: number, ty: number): MaterialDef | null {
    if (!this.inBounds(tx, ty)) return this.materials[0];
    const i = this.idx(tx, ty);
    const w = this.wall[i];
    if (w) return this.materials[w - 1];
    const d = this.doorAt[i];
    if (d >= 0 && !this.doors[d].open) return this.doors[d].material;
    return null;
  }

  /** Непроходимо для движения. */
  isSolid(tx: number, ty: number): boolean {
    if (!this.inBounds(tx, ty)) return true;
    const i = this.idx(tx, ty);
    const w = this.wall[i];
    if (w && this.materials[w - 1].solid) return true;
    if (this.blocker[i]) return true;
    const d = this.doorAt[i];
    return d >= 0 && !this.doors[d].open;
  }

  /** Блокирует обзор (стены, закрытые двери, кусты). */
  blocksVision(tx: number, ty: number): boolean {
    if (!this.inBounds(tx, ty)) return true;
    const i = this.idx(tx, ty);
    const w = this.wall[i];
    if (w && this.materials[w - 1].opaque) return true;
    if (this.veg[i] === VEG_BUSH) return true;
    const d = this.doorAt[i];
    return d >= 0 && !this.doors[d].open;
  }

  /** Блокирует обзор без учёта кустов (для «видно ли стену»). */
  blocksVisionHard(tx: number, ty: number): boolean {
    if (!this.inBounds(tx, ty)) return true;
    const i = this.idx(tx, ty);
    const w = this.wall[i];
    if (w && this.materials[w - 1].opaque) return true;
    const d = this.doorAt[i];
    return d >= 0 && !this.doors[d].open;
  }

  /** Для звука: стена/закрытая дверь в клетке гасит звук. */
  soundDampAt(tx: number, ty: number): number {
    const m = this.materialAt(tx, ty);
    return m ? m.soundDamp : 1;
  }

  surfaceAt(tx: number, ty: number): SurfaceDef {
    if (!this.inBounds(tx, ty)) return this.surfaces[0];
    return this.surfaces[this.surface[this.idx(tx, ty)]];
  }

  isBush(tx: number, ty: number): boolean {
    return this.inBounds(tx, ty) && this.veg[this.idx(tx, ty)] === VEG_BUSH;
  }

  doorAtTile(tx: number, ty: number): DoorState | null {
    if (!this.inBounds(tx, ty)) return null;
    const d = this.doorAt[this.idx(tx, ty)];
    return d >= 0 ? this.doors[d] : null;
  }

  addDoor(tx: number, ty: number, material: MaterialDef, keyId: string | null, name: string): DoorState {
    const horizontal = this.isWallish(tx - 1, ty) || this.isWallish(tx + 1, ty);
    const door: DoorState = {
      index: this.doors.length,
      tx,
      ty,
      open: false,
      locked: !!keyId,
      keyId,
      material,
      name,
      horizontal,
      unlockedThisRaid: false,
    };
    this.doors.push(door);
    this.doorAt[this.idx(tx, ty)] = door.index;
    return door;
  }

  private isWallish(tx: number, ty: number): boolean {
    if (!this.inBounds(tx, ty)) return true;
    const i = this.idx(tx, ty);
    return this.wall[i] !== 0 || this.doorAt[i] >= 0;
  }

  setDoorOpen(door: DoorState, open: boolean): void {
    if (door.open === open) return;
    door.open = open;
    this.version++;
  }

  /** Случайная проходимая клетка в прямоугольнике (в тайлах). */
  findWalkableIn(x: number, y: number, w: number, h: number, rnd: () => number, tries = 60): { tx: number; ty: number } | null {
    for (let i = 0; i < tries; i++) {
      const tx = x + Math.floor(rnd() * w);
      const ty = y + Math.floor(rnd() * h);
      if (!this.isSolid(tx, ty) && this.doorAt[this.idx(tx, ty)] < 0 && !this.isBush(tx, ty)) return { tx, ty };
    }
    return null;
  }
}
