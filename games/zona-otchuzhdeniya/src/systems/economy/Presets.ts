/**
 * Готовые комплекты снаряжения. Комплект — это набор товаров торговцев: оружие с модулями,
 * магазины, патроны, броня, разгрузка, рюкзак, медицина, гранаты. Цена — сумма текущих цен
 * у торговцев (у каждого берётся самое дешёвое доступное предложение). Комплект можно купить,
 * только если сейчас доступна каждая его часть: лояльность, выполненные задания, наличие.
 *
 * Покупка сначала целиком проигрывается на копии тайника и экипировки: если что-то не влезет,
 * ничего не списывается.
 *
 * Базовый комплект (freeCooldownSec) выдаётся со склада бесплатно раз в N секунд; его вещи казённые —
 * торговцы их не покупают (иначе комплект превращается в бесконечные деньги).
 */
import presetsJson from '../../data/loadouts/presets.json';
import { autoPlace, characterGrids, type Equipment } from '../inventory/Equipment';
import { createItem, forEachNested, type EquipSlot, type GridState, type ItemInstance, type ItemRegistry } from '../inventory/Item';
import { loadOneRound } from '../inventory/InventoryOps';
import { countCurrency, spendCurrency } from './Currency';
import { TRADERS_CFG, listOffers, offerKey, type OfferDef, type TradersState } from './Traders';

export interface PresetWeapon {
  id: string;
  /** Модули по слотам (штатный модуль в этом слоте не докупается). */
  mods?: Record<string, string>;
  /** Магазин (по умолчанию штатный). */
  mag?: string;
  /** Сколько магазинов всего (вместе с тем, что в оружии). */
  mags?: number;
  ammo: string;
  ammoCount: number;
  /** Второй тип патронов — добивает оставшиеся магазины (например, бронебойных мало в наличии). */
  ammoExtra?: { id: string; count: number };
}

export interface PresetDef {
  id: string;
  name: string;
  tier: number;
  desc: string;
  gear: Partial<Record<EquipSlot, string>>;
  weapons: Partial<Record<EquipSlot, PresetWeapon>>;
  items: Array<{ id: string; count: number }>;
  /** Бесплатная выдача со склада раз в столько секунд (базовый комплект). */
  freeCooldownSec?: number;
}

export const PRESETS = (presetsJson as unknown as { presets: PresetDef[] }).presets;

type Registry = ItemRegistry & { all(): import('../inventory/Item').ItemDef[] };

// =============================================================== состав и цена

/** Что нужно купить для комплекта: id → количество. */
export function presetComponents(reg: ItemRegistry, p: PresetDef): Map<string, number> {
  const need = new Map<string, number>();
  const add = (id: string, n: number) => {
    if (n > 0) need.set(id, (need.get(id) ?? 0) + n);
  };
  for (const id of Object.values(p.gear)) if (id) add(id, 1);
  for (const w of Object.values(p.weapons)) {
    if (!w) continue;
    const wd = reg.get(w.id).weapon;
    add(w.id, 1);
    for (const [slot, mod] of Object.entries(w.mods ?? {})) if (wd?.defaultMods?.[slot] !== mod) add(mod, 1);
    if (wd && !wd.internalMag && wd.magazines.length) {
      const mag = w.mag ?? wd.magazines[0];
      const total = w.mags ?? 1;
      // штатный магазин идёт вместе с оружием
      add(mag, mag === wd.magazines[0] ? total - 1 : total);
    }
    add(w.ammo, w.ammoCount);
    if (w.ammoExtra) add(w.ammoExtra.id, w.ammoExtra.count);
  }
  for (const it of p.items) add(it.id, it.count);
  return need;
}

export interface PresetLine {
  id: string;
  count: number;
  /** Где покупается (null — сейчас купить нельзя). */
  trader: string | null;
  offer: OfferDef | null;
  unitPrice: number;
  /** Почему нельзя купить. */
  reason: string | null;
}

export interface PresetPlan {
  lines: PresetLine[];
  total: number;
  available: boolean;
}

/** Для каждой части — самое дешёвое доступное предложение у торговцев. */
export function planPreset(reg: ItemRegistry, p: PresetDef, traders: TradersState, playerLevel: number, completed: Set<string>): PresetPlan {
  const lines: PresetLine[] = [];
  for (const [id, count] of presetComponents(reg, p)) {
    let best: PresetLine | null = null;
    let why: string | null = null;
    /** Цена недоступного товара — для примерной стоимости комплекта. */
    let estimate = 0;
    for (const def of TRADERS_CFG.traders) {
      const st = traders[def.id];
      if (!st) continue;
      for (const v of listOffers(reg, def, st, playerLevel, completed)) {
        if (v.offer.item !== id || v.offer.barter) continue;
        if (!estimate || v.price < estimate) estimate = v.price;
        if (v.locked) {
          why = why ?? `${def.name}: ${v.locked.toLowerCase()}`;
          continue;
        }
        if (v.left < count) {
          why = why ?? `${def.name}: в наличии ${v.left} из ${count}`;
          continue;
        }
        if (!best || v.price < best.unitPrice) best = { id, count, trader: def.id, offer: v.offer, unitPrice: v.price, reason: null };
      }
    }
    lines.push(best ?? { id, count, trader: null, offer: null, unitPrice: estimate, reason: why ?? 'не продаётся за деньги' });
  }
  const available = lines.every((l) => l.trader);
  // Для недоступного комплекта сумма примерная: цены недоступных частей — по их предложениям
  const total = lines.reduce((s, l) => s + l.unitPrice * l.count, 0);
  return { lines, total, available };
}

// =============================================================== сборка предметов

export interface PresetItems {
  /** Что надеть по слотам. */
  equip: Partial<Record<EquipSlot, ItemInstance>>;
  /** Разложить по разгрузке/рюкзаку/карманам (запасные магазины, патроны, медицина, гранаты). */
  loose: ItemInstance[];
  /** Заменённые штатные детали (модули, магазины) — в тайник. */
  leftovers: ItemInstance[];
}

function stacks(reg: ItemRegistry, id: string, count: number): ItemInstance[] {
  const out: ItemInstance[] = [];
  const stack = reg.get(id).stack;
  let left = count;
  while (left > 0) {
    const n = Math.min(stack, left);
    out.push(createItem(reg, id, { count: n, examined: true }));
    left -= n;
  }
  return out;
}

export function buildPresetItems(reg: ItemRegistry, p: PresetDef): PresetItems {
  const res: PresetItems = { equip: {}, loose: [], leftovers: [] };
  for (const [slot, id] of Object.entries(p.gear) as Array<[EquipSlot, string]>) res.equip[slot] = createItem(reg, id, { examined: true });
  for (const [slot, w] of Object.entries(p.weapons) as Array<[EquipSlot, PresetWeapon]>) {
    const def = reg.get(w.id).weapon;
    const gun = createItem(reg, w.id, { withDefaults: true, examined: true });
    // модули
    for (const [ms, mod] of Object.entries(w.mods ?? {})) {
      const cur = gun.mods?.[ms] ?? null;
      if (cur?.id === mod) continue;
      if (cur) res.leftovers.push(cur);
      gun.mods = gun.mods ?? {};
      gun.mods[ms] = createItem(reg, mod, { examined: true });
    }
    // патроны: сначала в оружие/магазины, остаток — стаками
    const pools = [w.ammo, w.ammoExtra?.id].map((id, i) => {
      if (!id) return null;
      const a = createItem(reg, id, { count: 1, examined: true });
      a.count = i === 0 ? w.ammoCount : (w.ammoExtra?.count ?? 0);
      return a;
    }).filter((a): a is ItemInstance => !!a);
    if (def?.internalMag) {
      for (const ammo of pools) while (ammo.count > 0 && loadOneRound(reg, gun, ammo, null));
    } else if (def) {
      const magId = w.mag ?? def.magazines[0];
      if (gun.mag && gun.mag.id !== magId) {
        res.leftovers.push(gun.mag);
        gun.mag = null;
      }
      if (!gun.mag) gun.mag = createItem(reg, magId, { examined: true });
      const mags = [gun.mag];
      for (let i = 1; i < (w.mags ?? 1); i++) mags.push(createItem(reg, magId, { examined: true }));
      for (const ammo of pools) for (const m of mags) while (ammo.count > 0 && loadOneRound(reg, m, ammo, null));
      res.loose.push(...mags.slice(1));
    }
    for (const ammo of pools) if (ammo.count > 0) res.loose.push(...stacks(reg, ammo.id, ammo.count));
    res.equip[slot] = gun;
  }
  for (const it of p.items) res.loose.push(...stacks(reg, it.id, it.count));
  return res;
}

// =============================================================== покупка

export type PresetMode = 'equip' | 'stash';

export interface PresetBuyer {
  stash: GridState;
  equipment: Equipment;
  traders: TradersState;
  level: number;
  completed: Set<string>;
}

export interface PresetResult {
  ok: boolean;
  reason?: string;
  total?: number;
}

/** Раскладывает собранный комплект. false — не хватило места (объекты уже частично изменены!). */
function apply(reg: ItemRegistry, stash: GridState, eq: Equipment, built: PresetItems, mode: PresetMode): boolean {
  const toStash = (it: ItemInstance) => autoPlace(reg, [{ grid: stash, owner: null }], it);
  if (mode === 'stash') {
    for (const it of [...Object.values(built.equip), ...built.loose, ...built.leftovers]) if (it && !toStash(it)) return false;
    return true;
  }
  // Снятое снаряжение (вместе с содержимым) — в тайник, новое — на персонажа
  for (const [slot, it] of Object.entries(built.equip) as Array<[EquipSlot, ItemInstance]>) {
    const old = eq.slots[slot];
    if (old && !toStash(old)) return false;
    eq.slots[slot] = it;
  }
  const carry = characterGrids(eq);
  for (const it of built.loose) if (!autoPlace(reg, carry, it) && !toStash(it)) return false;
  for (const it of built.leftovers) if (!toStash(it)) return false;
  return true;
}

export function buyPreset(reg: Registry, buyer: PresetBuyer, p: PresetDef, mode: PresetMode): PresetResult {
  const plan = planPreset(reg, p, buyer.traders, buyer.level, buyer.completed);
  if (!plan.available) {
    const miss = plan.lines.find((l) => !l.trader);
    return { ok: false, reason: miss ? `Нельзя купить «${reg.get(miss.id).name}»: ${miss.reason}` : 'Комплект недоступен' };
  }
  if (countCurrency(buyer.stash, 'K') < plan.total) return { ok: false, reason: 'Недостаточно денег' };
  // Пробный прогон на копиях: оплата освобождает место в тайнике, поэтому сначала платим
  const built = buildPresetItems(reg, p);
  const trialStash: GridState = JSON.parse(JSON.stringify(buyer.stash));
  const trialEq: Equipment = JSON.parse(JSON.stringify(buyer.equipment));
  spendCurrency(trialStash, 'K', plan.total);
  if (!apply(reg, trialStash, trialEq, JSON.parse(JSON.stringify(built)) as PresetItems, mode)) return { ok: false, reason: 'Не хватает места в тайнике' };
  // По-настоящему
  spendCurrency(buyer.stash, 'K', plan.total);
  for (const l of plan.lines) {
    if (!l.trader || !l.offer) continue;
    const st = buyer.traders[l.trader];
    const key = offerKey(l.offer);
    st.stock[key] = (st.stock[key] ?? 0) - l.count;
    st.spent += l.unitPrice * l.count;
  }
  apply(reg, buyer.stash, buyer.equipment, built, mode);
  return { ok: true, total: plan.total };
}

// =============================================================== бесплатный комплект

/** Сколько секунд до следующей бесплатной выдачи (0 — можно брать). */
export function freePresetWait(p: PresetDef, lastAt: number | undefined, nowMs: number): number {
  if (!p.freeCooldownSec || lastAt === undefined) return 0;
  return Math.max(0, Math.ceil((lastAt + p.freeCooldownSec * 1000 - nowMs) / 1000));
}

/** Выдать бесплатный комплект: без денег и без наличия у торговцев; все вещи — казённые. */
export function takeFreePreset(reg: ItemRegistry, buyer: { stash: GridState; equipment: Equipment }, p: PresetDef, mode: PresetMode): PresetResult {
  if (!p.freeCooldownSec) return { ok: false, reason: 'Этот комплект не выдаётся бесплатно' };
  const built = buildPresetItems(reg, p);
  for (const it of [...Object.values(built.equip), ...built.loose, ...built.leftovers]) if (it) forEachNested(it, (x) => (x.issued = true));
  const trialStash: GridState = JSON.parse(JSON.stringify(buyer.stash));
  const trialEq: Equipment = JSON.parse(JSON.stringify(buyer.equipment));
  if (!apply(reg, trialStash, trialEq, JSON.parse(JSON.stringify(built)) as PresetItems, mode)) return { ok: false, reason: 'Не хватает места в тайнике' };
  apply(reg, buyer.stash, buyer.equipment, built, mode);
  return { ok: true, total: 0 };
}
