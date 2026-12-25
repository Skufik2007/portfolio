/**
 * Генерация лута по таблицам (data/loot/loot.json): броски, веса с учётом редкости,
 * количества для стаков, раскладка в сетку контейнера.
 */
import lootJson from '../../data/loot/loot.json';
import type { Rng } from '../../core/Rng';
import { findSpace, place, stackIntoGrid } from '../inventory/Grid';
import { createItem, type GridState, type ItemDef, type ItemInstance, type ItemRegistry } from '../inventory/Item';

export interface LootEntry {
  id?: string;
  cat?: string;
  tags?: string[];
  maxRarity?: number;
  w?: number;
  count?: [number, number];
  withDefaults?: boolean;
}

export interface LootTable {
  rolls?: [number, number];
  emptyChance?: number;
  entries?: LootEntry[];
  fixed?: LootEntry[];
}

export interface ContainerType {
  name: string;
  grid: [number, number];
  searchPerItem: number;
}

export const LOOT = lootJson as unknown as {
  rarityWeight: Record<string, number>;
  containers: Record<string, ContainerType>;
  tables: Record<string, LootTable>;
};

/** Кандидаты под фильтр записи (исключая квестовые предметы и деньги, если не указаны явно). */
function candidates(reg: ItemRegistry & { all(): ItemDef[] }, e: LootEntry): ItemDef[] {
  if (e.id) return reg.has(e.id) ? [reg.get(e.id)] : [];
  return reg.all().filter((d) => {
    if (d.category === 'quest' || d.category === 'money' || d.category === 'secure') return false;
    if (e.cat && d.category !== e.cat) return false;
    if (e.tags && !e.tags.some((t) => d.tags?.includes(t))) return false;
    if (e.maxRarity && d.rarity > e.maxRarity) return false;
    return true;
  });
}

function makeFromDef(reg: ItemRegistry, def: ItemDef, e: LootEntry, rng: Rng, fir: boolean, durRange: [number, number] = [0.4, 1]): ItemInstance {
  const count = e.count ? rng.int(e.count[0], Math.min(e.count[1], def.stack)) : def.stack > 1 && def.category === 'ammo' ? rng.int(10, Math.min(40, def.stack)) : 1;
  const opts: Parameters<typeof createItem>[2] = { count, fir, durFrac: rng.range(durRange[0], durRange[1]) };
  if (def.weapon) {
    opts.withDefaults = true;
  }
  const it = createItem(reg, def.id, opts);
  // Аптечки из лута частично израсходованы
  if (def.med && def.med.kind === 'medkit' && rng.chance(0.5)) it.res = Math.max(1, Math.round((it.res ?? 1) * rng.range(0.3, 1)));
  return it;
}

/**
 * Бросок таблицы: возвращает список предметов. luck (0..) немного повышает шансы редких предметов.
 */
export function rollTable(reg: ItemRegistry & { all(): ItemDef[] }, tableId: string, rng: Rng, opts: { fir?: boolean; luck?: number; rollsOverride?: number } = {}): ItemInstance[] {
  const table = LOOT.tables[tableId];
  if (!table) return [];
  const fir = opts.fir ?? true;
  const out: ItemInstance[] = [];
  if (table.fixed) {
    for (const e of table.fixed) {
      if (!e.id || !reg.has(e.id)) continue;
      out.push(createItem(reg, e.id, { count: e.count ? e.count[0] : 1, fir, withDefaults: e.withDefaults, examined: true }));
    }
    return out;
  }
  if (table.emptyChance && rng.chance(table.emptyChance)) return out;
  const rolls = opts.rollsOverride ?? (table.rolls ? rng.int(table.rolls[0], table.rolls[1]) : 1);
  const luck = opts.luck ?? 0;
  for (let r = 0; r < rolls; r++) {
    const entry = rng.weighted(table.entries ?? [], (e) => e.w ?? 1);
    if (!entry) continue;
    const cands = candidates(reg, entry);
    if (!cands.length) continue;
    const def = rng.weighted(cands, (d) => (LOOT.rarityWeight[String(d.rarity)] ?? 1) * (1 + luck * d.rarity));
    out.push(makeFromDef(reg, def, entry, rng, fir));
  }
  return out;
}

/** Раскладывает предметы по сетке (стаки объединяются). Возвращает не поместившиеся. */
export function fillGrid(reg: ItemRegistry, grid: GridState, list: ItemInstance[]): ItemInstance[] {
  const rest: ItemInstance[] = [];
  for (const it of list) {
    if (stackIntoGrid(reg, grid, it) <= 0) continue;
    const spot = findSpace(reg, grid, it);
    if (spot) place(grid, it, spot.x, spot.y, spot.r);
    else rest.push(it);
  }
  return rest;
}

export function containerType(table: string): ContainerType {
  return LOOT.containers[table] ?? { name: table, grid: [4, 4], searchPerItem: 0.8 };
}
