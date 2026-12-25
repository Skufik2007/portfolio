/**
 * Операции над сетками инвентаря (Тетрис-стиль): проверка места, размещение, поиск свободного места,
 * объединение стаков. Чистая логика без UI.
 */
import { forEachNested, itemSize, type GridState, type ItemInstance, type ItemRegistry, type Placement } from './Item';

export function createGrid(w: number, h: number): GridState {
  return { w, h, items: [] };
}

/** Размер размещения в клетках. */
export function placementSize(reg: ItemRegistry, p: Placement): [number, number] {
  return itemSize(reg.get(p.item.id), p.r);
}

/** Проверка: свободна ли область (игнорируя предмет ignore). */
export function isAreaFree(reg: ItemRegistry, grid: GridState, x: number, y: number, w: number, h: number, ignore?: ItemInstance): boolean {
  if (x < 0 || y < 0 || x + w > grid.w || y + h > grid.h) return false;
  for (const p of grid.items) {
    if (ignore && p.item === ignore) continue;
    const [pw, ph] = placementSize(reg, p);
    if (x < p.x + pw && x + w > p.x && y < p.y + ph && y + h > p.y) return false;
  }
  return true;
}

export function canPlace(reg: ItemRegistry, grid: GridState, item: ItemInstance, x: number, y: number, r: boolean, ignore?: ItemInstance): boolean {
  const [w, h] = itemSize(reg.get(item.id), r);
  return isAreaFree(reg, grid, x, y, w, h, ignore);
}

export function place(grid: GridState, item: ItemInstance, x: number, y: number, r: boolean): Placement {
  const p: Placement = { item, x, y, r };
  grid.items.push(p);
  return p;
}

export function removeFromGrid(grid: GridState, item: ItemInstance): boolean {
  const i = grid.items.findIndex((p) => p.item === item);
  if (i < 0) return false;
  grid.items.splice(i, 1);
  return true;
}

/** Предмет в клетке (x,y). */
export function itemAt(reg: ItemRegistry, grid: GridState, x: number, y: number): Placement | null {
  for (const p of grid.items) {
    const [w, h] = placementSize(reg, p);
    if (x >= p.x && x < p.x + w && y >= p.y && y < p.y + h) return p;
  }
  return null;
}

/** Поиск свободного места: сначала без поворота, затем с поворотом. Сканирование сверху вниз, слева направо. */
export function findSpace(reg: ItemRegistry, grid: GridState, item: ItemInstance, allowRotate = true): { x: number; y: number; r: boolean } | null {
  const def = reg.get(item.id);
  const variants: boolean[] = allowRotate && def.w !== def.h ? [false, true] : [false];
  for (const r of variants) {
    const [w, h] = itemSize(def, r);
    if (w > grid.w || h > grid.h) continue;
    for (let y = 0; y <= grid.h - h; y++)
      for (let x = 0; x <= grid.w - w; x++) if (isAreaFree(reg, grid, x, y, w, h)) return { x, y, r };
  }
  return null;
}

/**
 * Починка сеток после обновления: если у предмета поменялся размер, в старом сохранении он может
 * вылезать за сетку или накрывать соседей. Такие предметы вынимаются и кладутся в свободное место
 * той же сетки, иначе — в запасную сетку (тайник); места нет нигде — остаются как были.
 * Обходит вложенные контейнеры. Возвращает, сколько предметов переложено.
 */
export function repairGrids(reg: ItemRegistry, grids: GridState[], fallback: GridState | null): number {
  let moved = 0;
  const fix = (grid: GridState) => {
    const kept: Placement[] = [];
    const evicted: Placement[] = [];
    for (const p of grid.items) {
      const [w, h] = placementSize(reg, p);
      if (isAreaFree(reg, { w: grid.w, h: grid.h, items: kept }, p.x, p.y, w, h)) kept.push(p);
      else evicted.push(p);
    }
    grid.items = kept;
    for (const p of evicted) {
      const target = [grid, fallback].find((g) => g && findSpace(reg, g, p.item)) ?? null;
      const s = target ? findSpace(reg, target, p.item) : null;
      if (target && s) {
        place(target, p.item, s.x, s.y, s.r);
        moved++;
      } else grid.items.push(p);
    }
    for (const p of grid.items) if (p.item.grids) for (const g of p.item.grids) fix(g);
  };
  for (const g of grids) fix(g);
  return moved;
}

/** Может ли item объединиться со стаком target. */
export function canStack(reg: ItemRegistry, target: ItemInstance, item: ItemInstance): boolean {
  if (target === item || target.id !== item.id) return false;
  const def = reg.get(item.id);
  if (def.stack <= 1) return false;
  // Деньги стакаются всегда, прочее — только при одинаковом статусе FIR.
  if (def.category !== 'money' && !!target.fir !== !!item.fir) return false;
  return target.count < def.stack;
}

/**
 * Объединяет item в стак target. Возвращает количество перенесённых единиц.
 * item.count уменьшается; если стал 0 — предмет «израсходован».
 */
export function mergeStack(reg: ItemRegistry, target: ItemInstance, item: ItemInstance, amount = item.count): number {
  if (!canStack(reg, target, item)) return 0;
  const def = reg.get(item.id);
  const moved = Math.min(amount, item.count, def.stack - target.count);
  target.count += moved;
  item.count -= moved;
  return moved;
}

/** Пытается влить предмет в существующие стаки сетки. Возвращает остаток. */
export function stackIntoGrid(reg: ItemRegistry, grid: GridState, item: ItemInstance): number {
  for (const p of grid.items) {
    if (item.count <= 0) break;
    mergeStack(reg, p.item, item);
  }
  return item.count;
}

/** Все сетки внутри предмета и его потомков (для проверки «не положить в самого себя»). */
export function containsGrid(item: ItemInstance, grid: GridState): boolean {
  let found = false;
  forEachNested(item, (it) => {
    if (it.grids && it.grids.includes(grid)) found = true;
  });
  return found;
}

/** Суммарное количество предметов id в сетке (включая вложенные контейнеры). */
export function countInGrid(grid: GridState, id: string): number {
  let n = 0;
  for (const p of grid.items) {
    forEachNested(p.item, (it) => {
      if (it.id === id) n += it.count;
    });
  }
  return n;
}

/** Разделение стака: создаёт новый экземпляр с count=amount (без размещения). */
export function splitStack(item: ItemInstance, amount: number, newUid: string): ItemInstance | null {
  if (amount <= 0 || amount >= item.count) return null;
  item.count -= amount;
  const copy: ItemInstance = { ...item, uid: newUid, count: amount };
  return copy;
}
