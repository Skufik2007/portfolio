/**
 * Экипировка персонажа (слоты + карманы + быстрые слоты) и операции над ней:
 * проверка совместимости слотов, поиск предметов, автоукладка, вес, магазины для перезарядки.
 */
import { canPlace, findSpace, place, removeFromGrid, stackIntoGrid, containsGrid } from './Grid';
import {
  EQUIP_SLOTS,
  containerAccepts,
  forEachNested,
  itemWeight,
  type EquipSlot,
  type GridState,
  type ItemDef,
  type ItemInstance,
  type ItemRegistry,
} from './Item';

export interface Equipment {
  slots: Record<EquipSlot, ItemInstance | null>;
  /** Карманы: 4 отдельные ячейки 1×1. */
  pockets: GridState[];
  /** Быстрые слоты 5..0 -> uid предмета. */
  quick: Record<string, string | null>;
}

export const QUICK_KEYS = ['5', '6', '7', '8', '9', '0'];

export function createEquipment(): Equipment {
  const slots = {} as Record<EquipSlot, ItemInstance | null>;
  for (const s of EQUIP_SLOTS) slots[s] = null;
  const quick: Record<string, string | null> = {};
  for (const k of QUICK_KEYS) quick[k] = null;
  return { slots, pockets: [0, 1, 2, 3].map(() => ({ w: 1, h: 1, items: [] })), quick };
}

/** Какой слот подходит предмету по определению. */
export function slotForDef(def: ItemDef): EquipSlot[] {
  if (def.equipSlot) return [def.equipSlot];
  switch (def.category) {
    case 'helmet':
      return ['helmet'];
    case 'headphones':
      return ['headphones'];
    case 'face':
    case 'nvg':
      return ['face'];
    case 'armor':
      return ['armor'];
    case 'rig':
      return ['rig'];
    case 'backpack':
      return ['backpack'];
    case 'secure':
      return ['secure'];
    case 'armband':
      return ['armband'];
    case 'melee':
      return ['melee'];
    case 'weapon':
      return def.weapon?.class === 'pistol' ? ['holster'] : ['primary', 'secondary'];
    default:
      return [];
  }
}

/** Может ли предмет быть надет в слот с учётом конфликтов (бронеразгрузка + бронежилет). */
export function slotAccepts(reg: ItemRegistry, eq: Equipment, slot: EquipSlot, item: ItemInstance): boolean {
  const def = reg.get(item.id);
  if (!slotForDef(def).includes(slot)) return false;
  if (slot === 'rig' && def.armor) {
    const armor = eq.slots.armor;
    if (armor && armor !== item) return false;
  }
  if (slot === 'armor') {
    const rig = eq.slots.rig;
    if (rig && rig !== item && reg.get(rig.id).armor) return false;
  }
  return true;
}

export interface GridRef {
  grid: GridState;
  /** Предмет-владелец сетки (разгрузка/рюкзак/контейнер) или null для карманов/тайника. */
  owner: ItemInstance | null;
  label: string;
}

/** Сетки персонажа в порядке приоритета: разгрузка, карманы, рюкзак, защищённый контейнер. */
export function characterGrids(eq: Equipment, opts: { includeBackpack?: boolean; includeSecure?: boolean } = {}): GridRef[] {
  const out: GridRef[] = [];
  const rig = eq.slots.rig;
  if (rig?.grids) rig.grids.forEach((g) => out.push({ grid: g, owner: rig, label: 'rig' }));
  eq.pockets.forEach((g) => out.push({ grid: g, owner: null, label: 'pockets' }));
  if (opts.includeBackpack !== false) {
    const bp = eq.slots.backpack;
    if (bp?.grids) bp.grids.forEach((g) => out.push({ grid: g, owner: bp, label: 'backpack' }));
  }
  if (opts.includeSecure) {
    const sc = eq.slots.secure;
    if (sc?.grids) sc.grids.forEach((g) => out.push({ grid: g, owner: sc, label: 'secure' }));
  }
  return out;
}

/** Проверка, можно ли положить предмет в сетку, принадлежащую owner (фильтры, вложенность). */
export function gridAccepts(reg: ItemRegistry, ref: { grid: GridState; owner: ItemInstance | null }, item: ItemInstance): boolean {
  if (ref.owner) {
    if (ref.owner === item) return false;
    if (!containerAccepts(reg, reg.get(ref.owner.id), item)) return false;
  }
  // нельзя положить контейнер внутрь самого себя
  if (item.grids && containsGrid(item, ref.grid)) return false;
  return true;
}

/** Автоукладка: сначала в стаки, затем в свободное место. true — если предмет полностью уложен. */
export function autoPlace(reg: ItemRegistry, refs: Array<{ grid: GridState; owner: ItemInstance | null }>, item: ItemInstance): boolean {
  for (const ref of refs) {
    if (!gridAccepts(reg, ref, item)) continue;
    if (stackIntoGrid(reg, ref.grid, item) <= 0) return true;
  }
  for (const ref of refs) {
    if (!gridAccepts(reg, ref, item)) continue;
    const spot = findSpace(reg, ref.grid, item);
    if (spot) {
      place(ref.grid, item, spot.x, spot.y, spot.r);
      return true;
    }
  }
  return false;
}

/** Место нахождения предмета внутри экипировки. */
export type ItemLocation =
  | { kind: 'slot'; slot: EquipSlot }
  | { kind: 'grid'; grid: GridState; owner: ItemInstance | null }
  | { kind: 'mag'; weapon: ItemInstance }
  | { kind: 'mod'; weapon: ItemInstance; slot: string };

function findInItem(item: ItemInstance, target: ItemInstance): ItemLocation | null {
  if (item.grids)
    for (const g of item.grids)
      for (const p of g.items) {
        if (p.item === target) return { kind: 'grid', grid: g, owner: item };
        const deep = findInItem(p.item, target);
        if (deep) return deep;
      }
  if (item.mag) {
    if (item.mag === target) return { kind: 'mag', weapon: item };
  }
  if (item.mods)
    for (const [slot, m] of Object.entries(item.mods)) {
      if (!m) continue;
      if (m === target) return { kind: 'mod', weapon: item, slot };
      const deep = findInItem(m, target);
      if (deep) return deep;
    }
  return null;
}

/**
 * Положить купленное в тайник с подсветкой «только что куплено». Если товар влился в уже лежащую
 * стопку — подсвечивается она.
 */
export function placeFresh(reg: ItemRegistry, grid: GridState, item: ItemInstance): boolean {
  const before = new Map(grid.items.map((p) => [p.item, p.item.count]));
  item.fresh = true;
  const ok = autoPlace(reg, [{ grid, owner: null }], item);
  for (const p of grid.items) if (before.has(p.item) && before.get(p.item) !== p.item.count) p.item.fresh = true;
  return ok;
}

export function findInGrids(grids: GridState[], target: ItemInstance): ItemLocation | null {
  for (const g of grids)
    for (const p of g.items) {
      if (p.item === target) return { kind: 'grid', grid: g, owner: null };
      const deep = findInItem(p.item, target);
      if (deep) return deep;
    }
  return null;
}

export function findLocation(eq: Equipment, target: ItemInstance): ItemLocation | null {
  for (const s of EQUIP_SLOTS) {
    const it = eq.slots[s];
    if (!it) continue;
    if (it === target) return { kind: 'slot', slot: s };
    const deep = findInItem(it, target);
    if (deep) return deep;
  }
  return findInGrids(eq.pockets, target);
}

/** Извлекает предмет из его текущего места. */
export function detach(eq: Equipment | null, loc: ItemLocation, item: ItemInstance): void {
  switch (loc.kind) {
    case 'slot':
      if (eq) eq.slots[loc.slot] = null;
      break;
    case 'grid':
      removeFromGrid(loc.grid, item);
      break;
    case 'mag':
      loc.weapon.mag = null;
      break;
    case 'mod':
      if (loc.weapon.mods) loc.weapon.mods[loc.slot] = null;
      break;
  }
  if (eq) for (const k of QUICK_KEYS) if (eq.quick[k] === item.uid && loc.kind !== 'grid') eq.quick[k] = null;
}

export function findByUid(eq: Equipment, uid: string): ItemInstance | null {
  let found: ItemInstance | null = null;
  const visit = (it: ItemInstance) =>
    forEachNested(it, (x) => {
      if (x.uid === uid) found = x;
    });
  for (const s of EQUIP_SLOTS) if (eq.slots[s]) visit(eq.slots[s] as ItemInstance);
  for (const g of eq.pockets) for (const p of g.items) visit(p.item);
  return found;
}

/** Все предметы (включая вложенные) в экипировке. */
export function allItems(eq: Equipment): ItemInstance[] {
  const out: ItemInstance[] = [];
  for (const s of EQUIP_SLOTS) if (eq.slots[s]) forEachNested(eq.slots[s] as ItemInstance, (it) => out.push(it));
  for (const g of eq.pockets) for (const p of g.items) forEachNested(p.item, (it) => out.push(it));
  return out;
}

export function equipmentWeight(reg: ItemRegistry, eq: Equipment): number {
  let w = 0;
  for (const s of EQUIP_SLOTS) if (eq.slots[s]) w += itemWeight(reg, eq.slots[s] as ItemInstance);
  for (const g of eq.pockets) for (const p of g.items) w += itemWeight(reg, p.item);
  return w;
}

export interface MagCandidate {
  mag: ItemInstance;
  ref: GridRef;
  /** Магазин лежит в рюкзаке — перезарядка медленнее. */
  slow: boolean;
}

/** Совместимые снаряжённые магазины в разгрузке/карманах (и рюкзаке — медленно), самый полный первым. */
export function findMagazines(_reg: ItemRegistry, eq: Equipment, weaponDef: ItemDef, exclude?: ItemInstance): MagCandidate[] {
  const w = weaponDef.weapon;
  if (!w) return [];
  const out: MagCandidate[] = [];
  for (const ref of characterGrids(eq)) {
    for (const p of ref.grid.items) {
      const it = p.item;
      if (it === exclude || !w.magazines.includes(it.id)) continue;
      out.push({ mag: it, ref, slow: ref.label === 'backpack' });
    }
  }
  out.sort((a, b) => Number(a.slow) - Number(b.slow) || (b.mag.ammo?.length ?? 0) - (a.mag.ammo?.length ?? 0));
  return out;
}

/** Патроны калибра в доступных сетках (для заряжания встроенного магазина). */
export function findAmmoStacks(reg: ItemRegistry, eq: Equipment, caliber: string): Array<{ item: ItemInstance; ref: GridRef }> {
  const out: Array<{ item: ItemInstance; ref: GridRef }> = [];
  for (const ref of characterGrids(eq)) {
    for (const p of ref.grid.items) {
      const def = reg.get(p.item.id);
      if (def.ammo && def.ammo.caliber === caliber) out.push({ item: p.item, ref });
    }
  }
  return out;
}

/** Положить предмет в слот (без проверки — используйте slotAccepts). */
export function equip(eq: Equipment, slot: EquipSlot, item: ItemInstance): void {
  eq.slots[slot] = item;
}

/** Проверка размещения в конкретной точке сетки с фильтрами. */
export function canPlaceAt(reg: ItemRegistry, ref: { grid: GridState; owner: ItemInstance | null }, item: ItemInstance, x: number, y: number, r: boolean): boolean {
  if (!gridAccepts(reg, ref, item)) return false;
  return canPlace(reg, ref.grid, item, x, y, r, item);
}
