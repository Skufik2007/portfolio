import { describe, expect, it } from 'vitest';
import { items } from '../src/config/GameData';
import { createItem, itemWeight } from '../src/systems/inventory/Item';
import { canPlace, createGrid, findSpace, place, mergeStack, splitStack } from '../src/systems/inventory/Grid';
import { autoPlace, createEquipment, findMagazines, gridAccepts, slotAccepts, equipmentWeight } from '../src/systems/inventory/Equipment';

const db = items();

describe('Данные', () => {
  it('реестр загружается и валиден', () => {
    expect(db.byCategory('weapon').length).toBeGreaterThanOrEqual(8);
    expect(db.byCategory('ammo').length).toBeGreaterThanOrEqual(21);
    expect(db.byCategory('barter').length).toBeGreaterThanOrEqual(40);
    expect(db.byCategory('key').length).toBeGreaterThanOrEqual(8);
    expect(db.byCategory('armor').length).toBe(6);
    expect(db.byCategory('helmet').length).toBe(4);
  });
  it('3–5 типов патронов на калибр (заряды гранатомёта — отдельно)', () => {
    const byCal = new Map<string, number>();
    for (const a of db.byCategory('ammo')) if (!a.ammo!.rocket) byCal.set(a.ammo!.caliber, (byCal.get(a.ammo!.caliber) ?? 0) + 1);
    for (const n of byCal.values()) {
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(5);
    }
    expect(byCal.size).toBe(7);
  });
});

describe('Сетка', () => {
  it('предметы не перекрываются, поворот работает', () => {
    const g = createGrid(4, 4);
    const rifle = createItem(db, 'w_ak545'); // 5x2 — не влезает в 4x4 ни в какой ориентации
    expect(findSpace(db, g, rifle)).toBeNull();
    const mag = createItem(db, 'mag_545_30'); // 1x2
    expect(canPlace(db, g, mag, 0, 0, false)).toBe(true);
    place(g, mag, 0, 0, false);
    const mag2 = createItem(db, 'mag_545_30');
    expect(canPlace(db, g, mag2, 0, 1, false)).toBe(false);
    expect(canPlace(db, g, mag2, 0, 1, true)).toBe(false); // повёрнутый 2x1 задевает (0,1)
    expect(canPlace(db, g, mag2, 0, 2, true)).toBe(true);
    expect(canPlace(db, g, mag2, 3, 3, true)).toBe(false); // выход за границу
  });
  it('повёрнутый предмет помещается туда, куда не влезает обычный', () => {
    const g = createGrid(2, 1);
    const mag = createItem(db, 'mag_545_30'); // 1x2
    expect(canPlace(db, g, mag, 0, 0, false)).toBe(false);
    expect(canPlace(db, g, mag, 0, 0, true)).toBe(true);
    expect(findSpace(db, g, mag)).toEqual({ x: 0, y: 0, r: true });
  });
  it('стаки объединяются и делятся', () => {
    const a = createItem(db, 'a_545_ps', { count: 50 });
    const b = createItem(db, 'a_545_ps', { count: 30 });
    mergeStack(db, a, b);
    expect(a.count).toBe(60);
    expect(b.count).toBe(20);
    const part = splitStack(a, 10, 'x1');
    expect(part?.count).toBe(10);
    expect(a.count).toBe(50);
  });
  it('FIR и не-FIR не стакаются', () => {
    const a = createItem(db, 'a_545_ps', { count: 10, fir: true });
    const b = createItem(db, 'a_545_ps', { count: 10 });
    expect(mergeStack(db, a, b)).toBe(0);
  });
});

describe('Вложенные контейнеры и экипировка', () => {
  it('кейс для патронов принимает только патроны', () => {
    const c = createItem(db, 'case_ammo');
    const ref = { grid: c.grids![0], owner: c };
    expect(gridAccepts(db, ref, createItem(db, 'a_9_pso', { count: 10 }))).toBe(true);
    expect(gridAccepts(db, ref, createItem(db, 'med_bandage'))).toBe(false);
  });
  it('контейнер нельзя положить в самого себя', () => {
    const bp = createItem(db, 'bp_assault');
    expect(gridAccepts(db, { grid: bp.grids![0], owner: bp }, bp)).toBe(false);
  });
  it('защищённый контейнер не принимает рюкзак', () => {
    const sc = createItem(db, 'sc_alpha');
    expect(gridAccepts(db, { grid: sc.grids![0], owner: sc }, createItem(db, 'bp_torba'))).toBe(false);
  });
  it('бронеразгрузка несовместима с бронежилетом', () => {
    const eq = createEquipment();
    eq.slots.armor = createItem(db, 'ar_strazh3');
    expect(slotAccepts(db, eq, 'rig', createItem(db, 'arig_shturm4'))).toBe(false);
    expect(slotAccepts(db, eq, 'rig', createItem(db, 'rig_lisa'))).toBe(true);
  });
  it('пистолет — в кобуру, автомат — в основной слот', () => {
    const eq = createEquipment();
    expect(slotAccepts(db, eq, 'holster', createItem(db, 'w_pl14'))).toBe(true);
    expect(slotAccepts(db, eq, 'primary', createItem(db, 'w_pl14'))).toBe(false);
    expect(slotAccepts(db, eq, 'primary', createItem(db, 'w_ak545'))).toBe(true);
  });
  it('автоукладка в разгрузку и поиск магазинов (самый полный первым)', () => {
    const eq = createEquipment();
    eq.slots.rig = createItem(db, 'rig_lisa');
    const m1 = createItem(db, 'mag_545_30', { fillAmmo: 'a_545_ps', fillCount: 10 });
    const m2 = createItem(db, 'mag_545_30', { fillAmmo: 'a_545_ps' });
    expect(autoPlace(db, [{ grid: eq.slots.rig.grids![0], owner: eq.slots.rig }, { grid: eq.slots.rig.grids![1], owner: eq.slots.rig }], m1)).toBe(true);
    expect(autoPlace(db, [{ grid: eq.slots.rig.grids![1], owner: eq.slots.rig }, { grid: eq.slots.rig.grids![2], owner: eq.slots.rig }], m2)).toBe(true);
    const mags = findMagazines(db, eq, db.get('w_ak545'));
    expect(mags.length).toBe(2);
    expect(mags[0].mag.ammo!.length).toBe(30);
  });
  it('вес учитывает вложенные предметы', () => {
    const eq = createEquipment();
    const w = createItem(db, 'w_ak545', { withDefaults: true, fillAmmo: 'a_545_ps' });
    eq.slots.primary = w;
    const bare = itemWeight(db, createItem(db, 'w_ak545'));
    expect(equipmentWeight(db, eq)).toBeGreaterThan(bare + 0.5);
  });
});

describe('Размер клетки инвентаря под окно', () => {
  it('большой экран — полный размер, ноутбук — меньше, но не мельче минимума', async () => {
    const { cellFor, MAX_CELL, MIN_CELL } = await import('../src/ui/inventory/ItemIcons');
    expect(cellFor(1920, 950)).toBe(MAX_CELL); // 1080p, масштаб 100%
    const laptop125 = cellFor(1536, 730);
    const laptop150 = cellFor(1280, 630);
    expect(laptop125).toBeLessThan(MAX_CELL);
    expect(laptop150).toBeLessThanOrEqual(laptop125);
    expect(laptop150).toBeGreaterThanOrEqual(MIN_CELL);
    expect(cellFor(800, 400)).toBe(MIN_CELL);
  });
});
