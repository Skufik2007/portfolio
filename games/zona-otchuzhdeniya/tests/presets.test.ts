import { describe, expect, it } from 'vitest';
import { items } from '../src/config/GameData';
import { Rng } from '../src/core/Rng';
import { createEquipment, slotForDef } from '../src/systems/inventory/Equipment';
import { createItem, type GridState } from '../src/systems/inventory/Item';
import { weaponSlotAccepts } from '../src/systems/inventory/InventoryOps';
import { addCurrency, countCurrency } from '../src/systems/economy/Currency';
import { TRADERS_CFG, createTradersState, restockIfNeeded, type TradersState } from '../src/systems/economy/Traders';
import { PRESETS, buildPresetItems, buyPreset, planPreset, presetComponents, type PresetBuyer } from '../src/systems/economy/Presets';
import { QUESTS } from '../src/systems/progression/Quests';

const db = items();

function traders(maxLoyalty: boolean): TradersState {
  const st = createTradersState();
  for (const def of TRADERS_CFG.traders) {
    restockIfNeeded(db, def, st[def.id], 1000, new Rng(1));
    if (maxLoyalty) {
      st[def.id].spent = 1e9;
      st[def.id].rep = 10;
    }
  }
  return st;
}

function buyer(money: number, maxLoyalty = false): PresetBuyer {
  const stash: GridState = { w: 10, h: 60, items: [] };
  addCurrency(db, stash, 'K', money);
  return {
    stash,
    equipment: createEquipment(),
    traders: traders(maxLoyalty),
    level: maxLoyalty ? 60 : 1,
    completed: maxLoyalty ? new Set(QUESTS.map((q) => q.id)) : new Set(),
  };
}

const byId = (id: string) => {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) throw new Error(id);
  return p;
};

describe('Готовые комплекты: данные', () => {
  it('все предметы существуют и подходят к слотам, модули и магазины — к оружию, калибры совпадают', () => {
    for (const p of PRESETS) {
      for (const [slot, id] of Object.entries(p.gear)) {
        expect(db.has(id), `${p.id}: ${id}`).toBe(true);
        expect(slotForDef(db.get(id)), `${p.id}: ${id} → ${slot}`).toContain(slot);
      }
      for (const [slot, w] of Object.entries(p.weapons)) {
        if (!w) continue;
        const def = db.get(w.id);
        expect(slotForDef(def), `${p.id}: ${w.id} → ${slot}`).toContain(slot);
        const gun = createItem(db, w.id);
        for (const [ms, mod] of Object.entries(w.mods ?? {})) expect(weaponSlotAccepts(db, gun, ms, createItem(db, mod)), `${p.id}: ${mod} → ${w.id}.${ms}`).toBe(true);
        if (w.mag) expect(def.weapon?.magazines, `${p.id}: ${w.mag}`).toContain(w.mag);
        expect(db.get(w.ammo).ammo?.caliber, `${p.id}: ${w.ammo}`).toBe(def.weapon?.caliber);
      }
      for (const it of p.items) expect(db.has(it.id), `${p.id}: ${it.id}`).toBe(true);
    }
  });

  it('комплекты идут от простого к топовому: дороже с каждым уровнем', () => {
    const b = buyer(0, true);
    const totals = [...PRESETS].sort((a, c) => a.tier - c.tier).map((p) => planPreset(db, p, b.traders, b.level, b.completed).total);
    for (let i = 1; i < totals.length; i++) expect(totals[i]).toBeGreaterThan(totals[i - 1]);
  });

  it('состав: штатный магазин не докупается, штатные модули тоже', () => {
    const need = presetComponents(db, byId('p_fighter'));
    expect(need.get('mag_545_30')).toBe(3); // 4 магазина, один идёт с автоматом
    expect(need.get('w_ak545')).toBe(1);
    expect(need.has('mz_fh_545')).toBe(false);
  });
});

describe('Готовые комплекты: доступность и покупка', () => {
  it('простой комплект доступен сразу, топовый — только когда доступно всё', () => {
    const b = buyer(10_000_000);
    expect(planPreset(db, byId('p_vagrant'), b.traders, b.level, b.completed).available).toBe(true);
    const top = planPreset(db, byId('p_spetsnaz'), b.traders, b.level, b.completed);
    expect(top.available).toBe(false);
    expect(top.lines.some((l) => l.reason?.includes('лояльности'))).toBe(true);
    // цена недоступного комплекта — примерная, но полная (не только по доступным частям)
    const basic = planPreset(db, byId('p_vagrant'), b.traders, b.level, b.completed);
    expect(top.total).toBeGreaterThan(basic.total * 5);
    const r = buyPreset(db, b, byId('p_spetsnaz'), 'equip');
    expect(r.ok).toBe(false);
    expect(countCurrency(b.stash, 'K')).toBe(10_000_000);

    const rich = buyer(10_000_000, true);
    expect(planPreset(db, byId('p_spetsnaz'), rich.traders, rich.level, rich.completed).available).toBe(true);
  });

  it('покупка «надеть»: деньги списаны, снаряжение надето, магазины заряжены, запас в разгрузке', () => {
    const b = buyer(500_000);
    // уровень лояльности 2 нужен для АК-545
    for (const def of TRADERS_CFG.traders) {
      b.traders[def.id].spent = 1e9;
      b.traders[def.id].rep = 10;
    }
    b.level = 60;
    const r = buyPreset(db, b, byId('p_fighter'), 'equip');
    expect(r.ok, r.reason).toBe(true);
    expect(countCurrency(b.stash, 'K')).toBe(500_000 - (r.total ?? 0));
    const eq = b.equipment.slots;
    expect(eq.primary?.id).toBe('w_ak545');
    expect(eq.primary?.mods?.scope?.id).toBe('sc_holo');
    expect(eq.primary?.mag?.ammo?.length).toBe(30);
    expect(eq.holster?.id).toBe('w_p17');
    expect(eq.armor?.id).toBe('ar_strazh3');
    const rigItems = eq.rig?.grids?.flatMap((g) => g.items.map((x) => x.item.id)) ?? [];
    expect(rigItems).toContain('mag_545_30');
    // запас на складе торговца уменьшился
    const gs = b.traders.gunsmith;
    expect(Object.values(gs.stock).some((v) => v < 0)).toBe(false);
  });

  it('покупка в тайник: всё собранное лежит в тайнике, персонаж не тронут', () => {
    const b = buyer(200_000);
    const r = buyPreset(db, b, byId('p_stalker'), 'stash');
    expect(r.ok, r.reason).toBe(true);
    expect(b.equipment.slots.primary).toBe(null);
    const ids = b.stash.items.map((x) => x.item.id);
    expect(ids).toContain('w_ko366');
    expect(ids).toContain('ar_soft2');
    // штатный магазин на 5 заменён на 10 и лежит в тайнике
    expect(ids).toContain('mag_366_5');
  });

  it('нет места — ничего не списывается и не меняется', () => {
    const b = buyer(200_000);
    b.stash.w = 2;
    b.stash.h = 2;
    const before = JSON.stringify(b);
    const r = buyPreset(db, b, byId('p_stalker'), 'stash');
    expect(r.ok).toBe(false);
    expect(JSON.stringify(b)).toBe(before);
  });

  it('сборка: патроны сначала в магазины и оружие, остаток — стаками', () => {
    const built = buildPresetItems(db, byId('p_vagrant'));
    expect(built.equip.primary?.ammo?.length).toBe(6);
    const rest = built.loose.filter((x) => x.id === 'a_12_buck').reduce((s, x) => s + x.count, 0);
    expect(rest).toBe(24);
  });
});
