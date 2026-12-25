/**
 * Реестр игровых данных: загружает все JSON из src/data, приводит к единому формату ItemDef
 * и проверяет ссылки (магазины, модули, калибры). Никаких магических чисел в коде логики —
 * всё берётся отсюда.
 */
import ammoJson from '../data/ammo/ammo.json';
import weaponsJson from '../data/weapons/weapons.json';
import magazinesJson from '../data/weapons/magazines.json';
import modsJson from '../data/weapons/mods.json';
import armorJson from '../data/armor/armor.json';
import gearJson from '../data/items/gear.json';
import medicalJson from '../data/items/medical.json';
import foodJson from '../data/items/food.json';
import barterJson from '../data/items/barter.json';
import keysJson from '../data/items/keys.json';
import specialJson from '../data/items/special.json';
import worldJson from '../data/balance/world.json';
import playerJson from '../data/balance/player.json';
import perceptionJson from '../data/balance/perception.json';
import combatJson from '../data/balance/combat.json';
import healthJson from '../data/balance/health.json';
import type { ItemCategory, ItemDef, ItemRegistry } from '../systems/inventory/Item';

type RawItem = Partial<ItemDef> & { id: string; name: string } & Record<string, unknown>;

export class DataError extends Error {}

export class ItemDatabase implements ItemRegistry {
  private readonly map = new Map<string, ItemDef>();

  add(def: ItemDef): void {
    if (this.map.has(def.id)) throw new DataError(`Дублирующийся id предмета: ${def.id}`);
    this.map.set(def.id, def);
  }

  get(id: string): ItemDef {
    const d = this.map.get(id);
    if (!d) throw new DataError(`Неизвестный предмет: ${id}`);
    return d;
  }

  has(id: string): boolean {
    return this.map.has(id);
  }

  all(): ItemDef[] {
    return [...this.map.values()];
  }

  byCategory(cat: ItemCategory): ItemDef[] {
    return this.all().filter((d) => d.category === cat);
  }
}

function normalize(raw: RawItem, category: ItemCategory): ItemDef {
  return {
    ...(raw as object),
    id: raw.id,
    name: raw.name,
    short: raw.short ?? raw.name,
    category: (raw.category as ItemCategory) ?? category,
    w: raw.w ?? 1,
    h: raw.h ?? 1,
    weight: raw.weight ?? 0.1,
    price: raw.price ?? 100,
    stack: raw.stack ?? 1,
    rarity: raw.rarity ?? 2,
  } as ItemDef;
}

const CALIBER_COLORS: Record<string, string> = {
  '9x19': '#8a7a3a',
  '5.45x39': '#6a7a3a',
  '5.56x45': '#7a6a3a',
  '7.62x39': '#8a5a2a',
  '7.62x54R': '#7a4a2a',
  '12x70': '#8a2a2a',
  '.366': '#6a5a3a',
  pzf3: '#4f5a3a',
};

export function buildItemDatabase(): ItemDatabase {
  const db = new ItemDatabase();
  const calibers = ammoJson.calibers as Record<string, { name: string; weightPerRound: number }>;
  for (const a of ammoJson.ammo) {
    // заряд гранатомёта крупнее патрона: свои размер, вес и цвет
    const { id, name, short, price, stackSize, rarity, caliber, w, h, weight, color, ...stats } = a as typeof a & { pellets?: number; spreadDeg?: number; w?: number; h?: number; weight?: number; color?: string };
    db.add({
      id,
      name,
      short,
      category: 'ammo',
      w: w ?? 1,
      h: h ?? 1,
      weight: weight ?? calibers[caliber]?.weightPerRound ?? 0.015,
      price,
      stack: stackSize,
      rarity,
      color: color ?? CALIBER_COLORS[caliber] ?? '#7a6a3a',
      ammo: { caliber, ...stats } as ItemDef['ammo'],
    });
  }
  for (const w of weaponsJson.weapons) db.add(normalize(w as unknown as RawItem, 'weapon'));
  for (const m of magazinesJson.magazines) db.add(normalize(m as unknown as RawItem, 'magazine'));
  for (const m of modsJson.mods) db.add(normalize(m as unknown as RawItem, 'mod'));
  for (const v of armorJson.vests) db.add(normalize(v as unknown as RawItem, 'armor'));
  for (const h of armorJson.helmets) db.add(normalize(h as unknown as RawItem, 'helmet'));
  for (const r of armorJson.armoredRigs) db.add(normalize(r as unknown as RawItem, 'rig'));
  for (const g of gearJson.items) db.add(normalize(g as unknown as RawItem, 'special'));
  for (const m of medicalJson.items) db.add(normalize(m as unknown as RawItem, 'medical'));
  for (const f of foodJson.items) db.add(normalize(f as unknown as RawItem, 'food'));
  for (const b of barterJson.items) db.add(normalize(b as unknown as RawItem, 'barter'));
  for (const k of keysJson.items) db.add(normalize(k as unknown as RawItem, 'key'));
  for (const s of specialJson.items) db.add(normalize(s as unknown as RawItem, 'special'));
  validate(db);
  return db;
}

/** Проверка ссылочной целостности данных. Бросает DataError со списком проблем. */
export function validate(db: ItemDatabase): void {
  const errors: string[] = [];
  const calibers = new Set(Object.keys(ammoJson.calibers));
  for (const def of db.all()) {
    if (def.w < 1 || def.h < 1) errors.push(`${def.id}: неверный размер`);
    if (def.ammo && !calibers.has(def.ammo.caliber)) errors.push(`${def.id}: неизвестный калибр ${def.ammo.caliber}`);
    if (def.magazine && !calibers.has(def.magazine.caliber)) errors.push(`${def.id}: неизвестный калибр магазина`);
    const w = def.weapon;
    if (w) {
      if (!calibers.has(w.caliber)) errors.push(`${def.id}: неизвестный калибр ${w.caliber}`);
      for (const m of w.magazines) {
        if (!db.has(m)) errors.push(`${def.id}: нет магазина ${m}`);
        else if (db.get(m).magazine?.caliber !== w.caliber) errors.push(`${def.id}: магазин ${m} другого калибра`);
      }
      if (!w.internalMag && w.magazines.length === 0) errors.push(`${def.id}: нет магазинов`);
      if (w.class === 'launcher' && !w.launcher) errors.push(`${def.id}: у гранатомёта нет настроек launcher`);
      for (const [slot, ids] of Object.entries(w.slots)) {
        for (const id of ids) {
          if (!db.has(id)) errors.push(`${def.id}: нет модуля ${id}`);
          else if (db.get(id).mod?.slot !== slot) errors.push(`${def.id}: модуль ${id} не для слота ${slot}`);
        }
      }
      for (const [slot, id] of Object.entries(w.defaultMods ?? {})) {
        if (!w.slots[slot]?.includes(id)) errors.push(`${def.id}: модуль по умолчанию ${id} несовместим`);
      }
    }
    if (def.grids) for (const g of def.grids) if (g.w < 1 || g.h < 1) errors.push(`${def.id}: неверная сетка`);
  }
  if (errors.length) throw new DataError(`Ошибки в данных:\n${errors.join('\n')}`);
}

/** Константы баланса (типизированы по JSON). */
export const Balance = {
  world: worldJson,
  player: playerJson,
  perception: perceptionJson,
  combat: combatJson,
  health: healthJson,
  armorMaterials: armorJson.materials as Record<string, { name: string; destructibility: number; repairLoss: number }>,
};

export type WorldBalance = typeof worldJson;
export type PlayerBalance = typeof playerJson;
export type PerceptionBalance = typeof perceptionJson;
export type CombatBalance = typeof combatJson;

let itemsSingleton: ItemDatabase | null = null;

/** Глобальный реестр предметов (ленивая инициализация). */
export function items(): ItemDatabase {
  if (!itemsSingleton) itemsSingleton = buildItemDatabase();
  return itemsSingleton;
}

export function ammoCaliberName(caliber: string): string {
  return (ammoJson.calibers as Record<string, { name: string }>)[caliber]?.name ?? caliber;
}
