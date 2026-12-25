/**
 * Генерация снаряжения ИИ по data/ai/loadouts.json. Всё, что сгенерировано, реально лежит
 * на ИИ и выпадает с трупа.
 */
import loadoutsJson from '../../data/ai/loadouts.json';
import type { Rng } from '../../core/Rng';
import { autoPlace, characterGrids, createEquipment, type Equipment } from '../inventory/Equipment';
import { createItem, type EquipSlot, type ItemDef, type ItemInstance, type ItemRegistry } from '../inventory/Item';
import { rollTable } from '../raid/LootSpawner';
import { addCurrency } from '../economy/Currency';

interface Weighted {
  id: string;
  w?: number;
  ammo?: string[];
  mods?: Record<string, string[]>;
  /** Установленный магазин (иначе — первый совместимый). */
  mag?: string;
  /** Запасные магазины — именно эти (иначе — spareMags случайных совместимых). */
  spareMagIds?: string[];
}

/** Предмет, который кладётся всегда (заряды гранатомёта, медицина босса). in — куда класть. */
interface FixedItem {
  id: string;
  count?: number;
  in?: 'backpack' | 'any';
}

interface LoadoutDef {
  fixed?: Partial<Record<EquipSlot, string>>;
  primaryChance?: number;
  primary?: Weighted[];
  modChance?: number;
  holsterChance?: number;
  holster?: Weighted[];
  /** Второе оружие (гранатомёт за спиной). */
  secondaryChance?: number;
  secondary?: Weighted[];
  melee?: Weighted[];
  armorChance?: number;
  armor?: Weighted[];
  helmetChance?: number;
  helmet?: Weighted[];
  rigChance?: number;
  rig?: Weighted[];
  backpackChance?: number;
  backpack?: Weighted[];
  headphonesChance?: number;
  headphones?: Weighted[];
  spareMags?: [number, number];
  spareAmmo?: [number, number];
  meds?: Weighted[];
  medsCount?: [number, number];
  grenades?: Weighted[];
  grenadeChance?: number;
  /** Сколько гранат (по умолчанию одна). */
  grenadesCount?: [number, number];
  /** Предметы, которые кладутся всегда. */
  items?: FixedItem[];
  loot?: string;
  lootCount?: [number, number];
  durability?: [number, number];
  money?: [number, number];
}

const LOADOUTS = (loadoutsJson as unknown as { loadouts: Record<string, LoadoutDef> }).loadouts;

export function hasLoadout(id: string): boolean {
  return !!LOADOUTS[id];
}

type Reg = ItemRegistry & { all(): ItemDef[] };

function pick(rng: Rng, list: Weighted[] | undefined): Weighted | null {
  if (!list || !list.length) return null;
  return rng.weighted(list, (x) => x.w ?? 1);
}

function makeWeapon(reg: Reg, rng: Rng, w: Weighted, def: LoadoutDef, dur: number): { weapon: ItemInstance; ammoId: string | null } {
  const ammoId = w.ammo?.length ? rng.pick(w.ammo) : null;
  const weapon = createItem(reg, w.id, { withDefaults: true, fillAmmo: ammoId ?? undefined, chambered: !!ammoId, durFrac: dur });
  const wd = reg.get(w.id).weapon;
  if (wd && w.mag && reg.has(w.mag) && wd.magazines.includes(w.mag)) {
    weapon.mag = createItem(reg, w.mag, { fillAmmo: ammoId ?? undefined });
  }
  if (wd && w.mods) {
    for (const [slot, ids] of Object.entries(w.mods)) {
      if (!ids.length || !rng.chance(def.modChance ?? 0.5)) continue;
      const id = rng.pick(ids);
      if (wd.slots[slot]?.includes(id) && weapon.mods) weapon.mods[slot] = createItem(reg, id);
    }
  }
  return { weapon, ammoId };
}

/** Собирает экипировку ИИ. fir=false: вещи с ИИ не помечаются как FIR до обыска игроком. */
export function generateLoadout(reg: Reg, loadoutId: string, rng: Rng): Equipment {
  const eq = createEquipment();
  const def = LOADOUTS[loadoutId];
  if (!def) return eq;
  const durR = def.durability ?? [0.6, 1];
  const dur = () => rng.range(durR[0], durR[1]);
  for (const [slot, id] of Object.entries(def.fixed ?? {})) if (id && reg.has(id)) eq.slots[slot as EquipSlot] = createItem(reg, id, { durFrac: dur() });
  const slotPick = (slot: EquipSlot, chance: number | undefined, list: Weighted[] | undefined) => {
    if (eq.slots[slot] || !list || !rng.chance(chance ?? 0)) return;
    const w = pick(rng, list);
    if (w && reg.has(w.id)) eq.slots[slot] = createItem(reg, w.id, { durFrac: dur() });
  };
  slotPick('armor', def.armorChance, def.armor);
  slotPick('helmet', def.helmetChance, def.helmet);
  // бронеразгрузка несовместима с бронежилетом
  if (!eq.slots.rig && def.rig && rng.chance(def.rigChance ?? 0)) {
    const options = eq.slots.armor ? def.rig.filter((r) => !reg.get(r.id).armor) : def.rig;
    const w = pick(rng, options);
    if (w) eq.slots.rig = createItem(reg, w.id, { durFrac: dur() });
  }
  slotPick('backpack', def.backpackChance, def.backpack);
  slotPick('headphones', def.headphonesChance, def.headphones);
  const melee = pick(rng, def.melee);
  if (melee) eq.slots.melee = createItem(reg, melee.id);

  const grids = () => characterGrids(eq).map((r) => ({ grid: r.grid, owner: r.owner }));
  const addSpare = (weapon: ItemInstance, ammoId: string | null, w?: Weighted) => {
    const wd = reg.get(weapon.id).weapon;
    if (!wd || !ammoId) return;
    if (!wd.internalMag && wd.magazines.length) {
      const fixedIds = w?.spareMagIds?.filter((id) => wd.magazines.includes(id));
      if (fixedIds?.length) {
        for (const id of fixedIds) autoPlace(reg, grids(), createItem(reg, id, { fillAmmo: ammoId }));
      } else {
        const n = def.spareMags ? rng.int(def.spareMags[0], def.spareMags[1]) : 1;
        for (let i = 0; i < n; i++) {
          const mag = createItem(reg, rng.pick(wd.magazines), { fillAmmo: ammoId, fillCount: rng.chance(0.25) ? rng.int(5, 25) : undefined });
          autoPlace(reg, grids(), mag);
        }
      }
    }
    const loose = def.spareAmmo ? rng.int(def.spareAmmo[0], def.spareAmmo[1]) : 0;
    if (loose > 0 || wd.internalMag) {
      const count = Math.max(loose, wd.internalMag ? rng.int(6, 20) : 0);
      if (count > 0) autoPlace(reg, grids(), createItem(reg, ammoId, { count: Math.min(count, reg.get(ammoId).stack) }));
    }
  };
  if (def.primary && rng.chance(def.primaryChance ?? 1)) {
    const w = pick(rng, def.primary);
    if (w) {
      const { weapon, ammoId } = makeWeapon(reg, rng, w, def, dur());
      eq.slots.primary = weapon;
      addSpare(weapon, ammoId, w);
    }
  }
  if (def.secondary && rng.chance(def.secondaryChance ?? 1)) {
    const w = pick(rng, def.secondary);
    if (w) {
      const { weapon, ammoId } = makeWeapon(reg, rng, w, def, dur());
      eq.slots.secondary = weapon;
      addSpare(weapon, ammoId, w);
    }
  }
  if (def.holster && rng.chance(def.holsterChance ?? 0)) {
    const w = pick(rng, def.holster);
    if (w) {
      const { weapon, ammoId } = makeWeapon(reg, rng, w, def, dur());
      eq.slots.holster = weapon;
      addSpare(weapon, ammoId, w);
    }
  }
  if (def.meds) {
    const n = def.medsCount ? rng.int(def.medsCount[0], def.medsCount[1]) : 1;
    for (let i = 0; i < n; i++) {
      const m = pick(rng, def.meds);
      if (m) autoPlace(reg, grids(), createItem(reg, m.id));
    }
  }
  for (const fx of def.items ?? []) {
    if (!reg.has(fx.id)) continue;
    const bp = eq.slots.backpack;
    const target = fx.in === 'backpack' && bp?.grids ? bp.grids.map((g) => ({ grid: g, owner: bp })) : grids();
    for (let i = 0; i < (fx.count ?? 1); i++) autoPlace(reg, target, createItem(reg, fx.id));
  }
  if (def.grenades && rng.chance(def.grenadeChance ?? 0)) {
    const n = def.grenadesCount ? rng.int(def.grenadesCount[0], def.grenadesCount[1]) : 1;
    for (let i = 0; i < n; i++) {
      const g = pick(rng, def.grenades);
      if (g) autoPlace(reg, grids(), createItem(reg, g.id));
    }
  }
  if (def.loot) {
    const n = def.lootCount ? rng.int(def.lootCount[0], def.lootCount[1]) : 1;
    for (let i = 0; i < n; i++) for (const it of rollTable(reg, def.loot, rng, { fir: false, rollsOverride: 1 })) autoPlace(reg, grids(), it);
  }
  if (def.money) {
    const amount = rng.int(def.money[0], def.money[1]);
    const target = grids()[0];
    if (amount > 0 && target) addCurrency(reg, target.grid, 'K', amount);
  }
  return eq;
}
