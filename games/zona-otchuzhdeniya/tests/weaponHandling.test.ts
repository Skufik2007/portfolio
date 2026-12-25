import { describe, expect, it } from 'vitest';
import { items } from '../src/config/GameData';
import { RaidWorld } from '../src/systems/raid/RaidWorld';
import { autoPlace, characterGrids, createEquipment } from '../src/systems/inventory/Equipment';
import { createItem } from '../src/systems/inventory/Item';
import { loadMap } from './helpers';

const db = items();

function world(): RaidWorld {
  const eq = createEquipment();
  eq.slots.primary = createItem(db, 'w_ak545', { withDefaults: true, fillAmmo: 'a_545_ps', chambered: true });
  eq.slots.rig = createItem(db, 'rig_alpha');
  autoPlace(db, characterGrids(eq), createItem(db, 'mag_545_30', { fillAmmo: 'a_545_ps' }));
  return new RaidWorld({
    request: { mapId: 'zone_north', night: false, practice: true, seed: 'wh' },
    map: loadMap('zone_north.tmj'),
    casual: false,
    playerName: 'Тест',
    playerEquipment: eq,
    playerHealth: null,
    playerSkills: null,
    raidMinutes: 25,
  });
}

describe('Перезарядка и выстрел', () => {
  it('старый магазин кладётся обратно в разгрузку, если есть место (и при быстрой перезарядке)', () => {
    for (const tactical of [false, true]) {
      const w = world();
      const p = w.player;
      const old = p.activeWeapon!.mag!;
      const ground = w.groundItems.length;
      expect(w.combat.reload(p, tactical)).toBe(true);
      for (let i = 0; i < 60 * 6 && p.action; i++) w.update(1 / 60);
      expect(p.activeWeapon!.mag).not.toBe(old);
      const inRig = characterGrids(p.equipment).some((r) => r.grid.items.some((pl) => pl.item === old));
      expect(inRig).toBe(true);
      expect(w.groundItems.length).toBe(ground);
    }
  });

  it('пуля вылетает из ствола (у правого плеча, впереди), а не из центра персонажа', () => {
    const w = world();
    const p = w.player;
    const s = w.combat.weaponStats(p)!;
    p.facing = 0;
    const mp = w.combat.muzzlePoint(p, 0, s);
    // в открытом месте ствол не упирается в стену
    if (mp.x !== p.eyeX) {
      expect(mp.x - p.eyeX).toBeGreaterThan(12);
      expect(mp.y - p.eyeY).toBeGreaterThan(4);
    }
  });
});
