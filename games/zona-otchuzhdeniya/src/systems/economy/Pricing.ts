/** Оценка стоимости предметов с учётом состояния (износ, ресурс) и содержимого. */
import type { ItemInstance, ItemRegistry } from '../inventory/Item';

/** Множитель состояния: изношенные/разряженные вещи дешевле. */
export function conditionFactor(reg: ItemRegistry, it: ItemInstance): number {
  const def = reg.get(it.id);
  if (def.armor || def.weapon || def.melee) {
    const max = it.maxDur ?? def.armor?.durability ?? def.weapon?.durability ?? 100;
    const f = Math.max(0, Math.min(1, (it.dur ?? max) / Math.max(1, max)));
    return 0.3 + 0.7 * f;
  }
  if (def.med) return Math.max(0.1, (it.res ?? def.med.resource) / def.med.resource);
  if (def.key) return Math.max(0.2, (it.res ?? def.key.uses) / def.key.uses);
  if (def.food) return Math.max(0.2, (it.res ?? def.food.portions) / def.food.portions);
  return 1;
}

/** Базовая стоимость предмета (одна единица × кол-во) с модулями, магазином и патронами внутри. */
export function itemValue(reg: ItemRegistry, it: ItemInstance, withContents = true): number {
  const def = reg.get(it.id);
  let v = def.price * conditionFactor(reg, it) * it.count;
  if (withContents) {
    for (const m of Object.values(it.mods ?? {})) if (m) v += itemValue(reg, m);
    if (it.mag) v += itemValue(reg, it.mag);
    for (const a of it.ammo ?? []) v += reg.has(a) ? reg.get(a).price : 0;
    if (it.chamber && reg.has(it.chamber)) v += reg.get(it.chamber).price;
    for (const g of it.grids ?? []) for (const p of g.items) v += itemValue(reg, p.item);
  }
  return v;
}

/** Есть ли у контейнера содержимое (продавать нужно пустым). */
export function hasContents(it: ItemInstance): boolean {
  return (it.grids ?? []).some((g) => g.items.length > 0);
}
