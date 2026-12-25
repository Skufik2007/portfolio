import { describe, expect, it } from 'vitest';
import { items } from '../src/config/GameData';
import { createItem } from '../src/systems/inventory/Item';
import { createGrid, place } from '../src/systems/inventory/Grid';
import { createEquipment } from '../src/systems/inventory/Equipment';
import { dropOnItemAction, loadOneRound, moveItem, unloadMagazine } from '../src/systems/inventory/InventoryOps';
import { MagLoader } from '../src/systems/inventory/MagLoader';

const db = items();

describe('Магазины: ручная зарядка и порядок патронов', () => {
  it('патроны разных типов стреляют в обратном порядке зарядки (последний заряженный — первый)', () => {
    const mag = createItem(db, 'mag_545_30');
    const ps = createItem(db, 'a_545_ps', { count: 5 });
    const bs = createItem(db, 'a_545_bs', { count: 3 });
    const loader = new MagLoader(db);
    loader.startLoad(mag, ps, null, 1);
    loader.finish();
    loader.startLoad(mag, bs, null, 1);
    loader.finish();
    expect(mag.ammo).toEqual(['a_545_ps', 'a_545_ps', 'a_545_ps', 'a_545_ps', 'a_545_ps', 'a_545_bs', 'a_545_bs', 'a_545_bs']);
    expect(ps.count).toBe(0);
    // Досылание берёт верхний патрон (последний элемент)
    const fired: string[] = [];
    while (mag.ammo!.length) fired.push(mag.ammo!.pop() as string);
    expect(fired.slice(0, 3)).toEqual(['a_545_bs', 'a_545_bs', 'a_545_bs']);
    expect(fired[3]).toBe('a_545_ps');
  });
  it('зарядка занимает время: по одному патрону за loadTime', () => {
    const mag = createItem(db, 'mag_545_30');
    const ammo = createItem(db, 'a_545_ps', { count: 30 });
    const loader = new MagLoader(db);
    loader.startLoad(mag, ammo, null, 1);
    const per = db.get('mag_545_30').magazine!.loadTime;
    loader.update(per * 4 + 0.01);
    expect(mag.ammo!.length).toBe(4);
  });
  it('нельзя зарядить патрон другого калибра и больше вместимости', () => {
    const mag = createItem(db, 'mag_pl14_15');
    expect(dropOnItemAction(db, mag, createItem(db, 'a_545_ps', { count: 10 }))).toBeNull();
    const ammo = createItem(db, 'a_9_pso', { count: 50 });
    for (let i = 0; i < 20; i++) loadOneRound(db, mag, ammo, null);
    expect(mag.ammo!.length).toBe(15);
    expect(ammo.count).toBe(35);
  });
  it('разрядка группирует патроны по типам', () => {
    const mag = createItem(db, 'mag_545_30');
    mag.ammo = ['a_545_ps', 'a_545_ps', 'a_545_bs', 'a_545_bs', 'a_545_ps'];
    const packs = unloadMagazine(db, mag, true);
    expect(packs.map((p) => `${p.id}:${p.count}`)).toEqual(['a_545_ps:1', 'a_545_bs:2', 'a_545_ps:2']);
    expect(mag.ammo!.length).toBe(0);
  });
});

describe('Перемещения', () => {
  it('магазин вставляется в оружие только совместимый', () => {
    const ak = createItem(db, 'w_ak545');
    const grid = createGrid(6, 6);
    const good = createItem(db, 'mag_545_30');
    const bad = createItem(db, 'mag_762_30');
    place(grid, good, 0, 0, false);
    place(grid, bad, 1, 0, false);
    expect(moveItem(db, bad, { kind: 'grid', grid, owner: null }, { kind: 'item', item: ak }).ok).toBe(false);
    expect(moveItem(db, good, { kind: 'grid', grid, owner: null }, { kind: 'item', item: ak }).ok).toBe(true);
    expect(ak.mag).toBe(good);
    expect(grid.items.length).toBe(1);
  });
  it('перетаскивание в слот экипировки проверяет тип', () => {
    const eq = createEquipment();
    const grid = createGrid(6, 6);
    const helmet = createItem(db, 'hm_kiver3');
    place(grid, helmet, 0, 0, false);
    expect(moveItem(db, helmet, { kind: 'grid', grid, owner: null }, { kind: 'slot', eq, slot: 'armor' }).ok).toBe(false);
    expect(moveItem(db, helmet, { kind: 'grid', grid, owner: null }, { kind: 'slot', eq, slot: 'helmet' }).ok).toBe(true);
    expect(eq.slots.helmet).toBe(helmet);
  });
  it('бросок предмета в контейнер-предмет кладёт его внутрь', () => {
    const grid = createGrid(8, 8);
    const caseAmmo = createItem(db, 'case_ammo');
    const ammo = createItem(db, 'a_545_ps', { count: 30 });
    place(grid, caseAmmo, 0, 0, false);
    place(grid, ammo, 4, 0, false);
    const r = moveItem(db, ammo, { kind: 'grid', grid, owner: null }, { kind: 'item', item: caseAmmo });
    expect(r.ok).toBe(true);
    expect(caseAmmo.grids![0].items.length).toBe(1);
  });
  it('модуль ставится только в свой слот оружия', () => {
    const ak = createItem(db, 'w_ak545', { withDefaults: true });
    const grid = createGrid(6, 6);
    const scope = createItem(db, 'sc_po4');
    place(grid, scope, 0, 0, false);
    expect(moveItem(db, scope, { kind: 'grid', grid, owner: null }, { kind: 'weaponSlot', weapon: ak, slot: 'muzzle' }).ok).toBe(false);
    expect(moveItem(db, scope, { kind: 'grid', grid, owner: null }, { kind: 'weaponSlot', weapon: ak, slot: 'scope' }).ok).toBe(true);
  });
});
