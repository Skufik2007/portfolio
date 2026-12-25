/**
 * Валюты — это предметы (стаки купюр) в тайнике и снаряжении.
 * Основная валюта — купоны (К), дополнительные — доллары и евро.
 */
import type { ItemRegistry, GridState, ItemInstance } from '../inventory/Item';
import { countInGrid, findSpace, place, stackIntoGrid } from '../inventory/Grid';
import { createItem } from '../inventory/Item';

export const CURRENCY_ITEMS: Record<string, string> = { K: 'money_k', USD: 'money_usd', EUR: 'money_eur' };
export const CURRENCY_SYMBOL: Record<string, string> = { K: 'К', USD: '$', EUR: '€' };

export function currencyOfItem(id: string): string | null {
  for (const [cur, itemId] of Object.entries(CURRENCY_ITEMS)) if (itemId === id) return cur;
  return null;
}

/** Сумма валюты в сетке (включая вложенные кошельки и контейнеры). */
export function countCurrency(grid: GridState, currency: string): number {
  return countInGrid(grid, CURRENCY_ITEMS[currency]);
}

/**
 * Списывает сумму валюты из сетки (включая вложенные контейнеры).
 * Возвращает false и ничего не меняет, если денег не хватает.
 */
export function spendCurrency(grid: GridState, currency: string, amount: number): boolean {
  const id = CURRENCY_ITEMS[currency];
  if (countInGrid(grid, id) < amount) return false;
  let left = amount;
  const stacks: ItemInstance[] = [];
  const collect = (g: GridState) => {
    for (const p of g.items) {
      if (p.item.id === id) stacks.push(p.item);
      if (p.item.grids) for (const sub of p.item.grids) collect(sub);
    }
  };
  collect(grid);
  // Сначала тратим самые маленькие стаки
  stacks.sort((a, b) => a.count - b.count);
  for (const s of stacks) {
    if (left <= 0) break;
    const take = Math.min(left, s.count);
    s.count -= take;
    left -= take;
    if (s.count <= 0) removeDeep(grid, s);
  }
  return true;
}

function removeDeep(grid: GridState, item: ItemInstance): boolean {
  const i = grid.items.findIndex((p) => p.item === item);
  if (i >= 0) {
    grid.items.splice(i, 1);
    return true;
  }
  for (const p of grid.items) if (p.item.grids) for (const g of p.item.grids) if (removeDeep(g, item)) return true;
  return false;
}

/**
 * Добавляет валюту в сетку: сначала доливает существующие стаки, затем создаёт новые.
 * Возвращает сумму, которую не удалось разместить (нет места).
 */
export function addCurrency(reg: ItemRegistry, grid: GridState, currency: string, amount: number): number {
  const id = CURRENCY_ITEMS[currency];
  const def = reg.get(id);
  let left = amount;
  while (left > 0) {
    const it = createItem(reg, id, { count: Math.min(left, def.stack) });
    const before = it.count;
    const rest = stackIntoGrid(reg, grid, it);
    if (rest > 0) {
      const spot = findSpace(reg, grid, it);
      if (!spot) {
        left -= before - rest;
        return left;
      }
      place(grid, it, spot.x, spot.y, spot.r);
    }
    left -= before;
  }
  return 0;
}
