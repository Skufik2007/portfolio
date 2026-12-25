/**
 * Операции перемещения предметов между сетками, слотами экипировки, слотами оружия и «землёй».
 * Используются и UI (drag&drop), и логикой (подбор, лут). Чистый TS, покрыт тестами.
 */
import { canPlace, canStack, findSpace, mergeStack, place, removeFromGrid, splitStack } from './Grid';
import { gridAccepts, slotAccepts, type Equipment } from './Equipment';
import { makeUid } from '../../core/math';
import type { EquipSlot, GridState, ItemInstance, ItemRegistry } from './Item';

/** Где лежит предмет (источник перемещения). */
export type ItemSource =
  | { kind: 'grid'; grid: GridState; owner: ItemInstance | null }
  | { kind: 'slot'; eq: Equipment; slot: EquipSlot }
  | { kind: 'weaponSlot'; weapon: ItemInstance; slot: string }
  | { kind: 'external'; remove: () => void };

/** Куда кладём. */
export type ItemTarget =
  | { kind: 'grid'; grid: GridState; owner: ItemInstance | null; x: number; y: number; r: boolean }
  | { kind: 'slot'; eq: Equipment; slot: EquipSlot }
  | { kind: 'weaponSlot'; weapon: ItemInstance; slot: string }
  | { kind: 'item'; item: ItemInstance };

export interface MoveResult {
  ok: boolean;
  reason?: string;
  /** Предмет полностью поглощён (стак слит, патроны заряжены). */
  consumed?: boolean;
  /** Требуется длительная зарядка патронов в магазин. */
  loadAmmo?: { mag: ItemInstance; ammo: ItemInstance };
}

export function removeFromSource(src: ItemSource, item: ItemInstance): void {
  switch (src.kind) {
    case 'grid':
      removeFromGrid(src.grid, item);
      break;
    case 'slot':
      src.eq.slots[src.slot] = null;
      break;
    case 'weaponSlot':
      if (src.slot === 'magazine') src.weapon.mag = null;
      else if (src.weapon.mods) src.weapon.mods[src.slot] = null;
      break;
    case 'external':
      src.remove();
      break;
  }
}

/** Проверка совместимости модуля/магазина со слотом оружия. */
export function weaponSlotAccepts(reg: ItemRegistry, weapon: ItemInstance, slot: string, item: ItemInstance): boolean {
  const w = reg.get(weapon.id).weapon;
  if (!w) return false;
  if (slot === 'magazine') return !w.internalMag && w.magazines.includes(item.id);
  return !!w.slots[slot]?.includes(item.id);
}

/** Можно ли сбросить item на предмет target (стак, патроны в магазин, магазин в оружие, в контейнер). */
export function dropOnItemAction(reg: ItemRegistry, target: ItemInstance, item: ItemInstance): 'stack' | 'load' | 'insertMag' | 'mod' | 'container' | null {
  if (target === item) return null;
  const tdef = reg.get(target.id);
  const idef = reg.get(item.id);
  if (canStack(reg, target, item)) return 'stack';
  if (tdef.magazine && idef.ammo && idef.ammo.caliber === tdef.magazine.caliber && (target.ammo?.length ?? 0) < tdef.magazine.capacity) return 'load';
  if (tdef.weapon && idef.magazine && weaponSlotAccepts(reg, target, 'magazine', item)) return 'insertMag';
  if (tdef.weapon && idef.mod && weaponSlotAccepts(reg, target, idef.mod.slot, item) && !target.mods?.[idef.mod.slot]) return 'mod';
  if (tdef.weapon && idef.ammo && tdef.weapon.internalMag && idef.ammo.caliber === tdef.weapon.caliber && (target.ammo?.length ?? 0) < tdef.weapon.internalMag) return 'load';
  if (target.grids && target.grids.length && item !== target) {
    for (const g of target.grids) if (gridAccepts(reg, { grid: g, owner: target }, item) && findSpace(reg, g, item)) return 'container';
  }
  return null;
}

/** Перемещение предмета. Если не удалось — ничего не меняется. */
export function moveItem(reg: ItemRegistry, item: ItemInstance, src: ItemSource, dst: ItemTarget): MoveResult {
  switch (dst.kind) {
    case 'grid': {
      if (!gridAccepts(reg, { grid: dst.grid, owner: dst.owner }, item)) return { ok: false, reason: 'filter' };
      // Слияние стака, если бросили на такой же предмет
      const sameSpot = src.kind === 'grid' && src.grid === dst.grid;
      if (!canPlace(reg, dst.grid, item, dst.x, dst.y, dst.r, sameSpot ? item : undefined)) return { ok: false, reason: 'space' };
      removeFromSource(src, item);
      place(dst.grid, item, dst.x, dst.y, dst.r);
      return { ok: true };
    }
    case 'slot': {
      if (!slotAccepts(reg, dst.eq, dst.slot, item)) return { ok: false, reason: 'slot' };
      if (dst.eq.slots[dst.slot] && dst.eq.slots[dst.slot] !== item) return { ok: false, reason: 'occupied' };
      removeFromSource(src, item);
      dst.eq.slots[dst.slot] = item;
      return { ok: true };
    }
    case 'weaponSlot': {
      if (!weaponSlotAccepts(reg, dst.weapon, dst.slot, item)) return { ok: false, reason: 'slot' };
      const cur = dst.slot === 'magazine' ? dst.weapon.mag : dst.weapon.mods?.[dst.slot];
      if (cur && cur !== item) return { ok: false, reason: 'occupied' };
      removeFromSource(src, item);
      if (dst.slot === 'magazine') dst.weapon.mag = item;
      else {
        dst.weapon.mods = dst.weapon.mods ?? {};
        dst.weapon.mods[dst.slot] = item;
      }
      return { ok: true };
    }
    case 'item': {
      const action = dropOnItemAction(reg, dst.item, item);
      switch (action) {
        case 'stack': {
          mergeStack(reg, dst.item, item);
          if (item.count <= 0) {
            removeFromSource(src, item);
            return { ok: true, consumed: true };
          }
          return { ok: true };
        }
        case 'load':
          return { ok: true, loadAmmo: { mag: dst.item, ammo: item } };
        case 'insertMag':
          if (dst.item.mag) return { ok: false, reason: 'occupied' };
          removeFromSource(src, item);
          dst.item.mag = item;
          return { ok: true };
        case 'mod': {
          const slot = reg.get(item.id).mod!.slot;
          removeFromSource(src, item);
          dst.item.mods = dst.item.mods ?? {};
          dst.item.mods[slot] = item;
          return { ok: true };
        }
        case 'container': {
          for (const g of dst.item.grids ?? []) {
            if (!gridAccepts(reg, { grid: g, owner: dst.item }, item)) continue;
            const spot = findSpace(reg, g, item);
            if (spot) {
              removeFromSource(src, item);
              place(g, item, spot.x, spot.y, spot.r);
              return { ok: true };
            }
          }
          return { ok: false, reason: 'space' };
        }
        default:
          return { ok: false, reason: 'incompatible' };
      }
    }
  }
}

/** Зарядка одного патрона из пачки в магазин (или встроенный магазин оружия). true — если заряжен. */
export function loadOneRound(reg: ItemRegistry, mag: ItemInstance, ammo: ItemInstance, ammoSrc: ItemSource | null): boolean {
  const mdef = reg.get(mag.id);
  const cap = mdef.magazine?.capacity ?? mdef.weapon?.internalMag ?? 0;
  mag.ammo = mag.ammo ?? [];
  if (mag.ammo.length >= cap || ammo.count <= 0) return false;
  mag.ammo.push(ammo.id);
  ammo.count--;
  if (ammo.count <= 0 && ammoSrc) removeFromSource(ammoSrc, ammo);
  return true;
}

/** Разрядка магазина: возвращает пачки патронов (сгруппированы по типу). */
export function unloadMagazine(reg: ItemRegistry, mag: ItemInstance, fir: boolean): ItemInstance[] {
  const out: ItemInstance[] = [];
  const rounds = mag.ammo ?? [];
  // Верхний патрон — последний, достаём сверху
  while (rounds.length) {
    const id = rounds.pop() as string;
    const last = out[out.length - 1];
    if (last && last.id === id && last.count < reg.get(id).stack) last.count++;
    else out.push({ uid: makeUid(), id, count: 1, fir });
  }
  return out;
}

/** Разделение стака с размещением новой части в той же сетке. */
export function splitIntoGrid(reg: ItemRegistry, grid: GridState, item: ItemInstance, amount: number): ItemInstance | null {
  const part = splitStack(item, amount, makeUid());
  if (!part) return null;
  const spot = findSpace(reg, grid, part);
  if (!spot) {
    item.count += part.count;
    return null;
  }
  place(grid, part, spot.x, spot.y, spot.r);
  return part;
}
