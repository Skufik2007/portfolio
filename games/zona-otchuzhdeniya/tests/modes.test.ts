import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { items } from '../src/config/GameData';
import { createItem } from '../src/systems/inventory/Item';
import { createTradersState, sellPrice, traderDef } from '../src/systems/economy/Traders';
import { isRanked, modeOf } from '../src/systems/profile/GameMode';
import { createBlankProfile } from '../src/systems/profile/Profile';
import { RaidSession } from '../src/systems/raid/RaidSession';
import type { TiledMapJson } from '../src/systems/world/TiledLoader';

const db = items();
const mapJson = JSON.parse(readFileSync(resolve(__dirname, '..', 'maps', 'zone_north.tmj'), 'utf8')) as TiledMapJson;

function headshot(casual: boolean) {
  const s = new RaidSession(createBlankProfile('Тест', casual ? 'casual' : 'hardcore'), { mapId: 'zone_north', night: false, practice: true, seed: 'mode' }, mapJson, casual);
  const w = s.world;
  const p = w.player;
  const npc = w.spawnCharacter({ name: 'Мародёр', faction: 'wild', x: p.x + 200, y: p.y, equipment: p.equipment });
  const stats = { damage: 200, penetration: 10, armorDamagePct: 0, lightBleedChance: 0, heavyBleedChance: 0, fragmentationChance: 0 };
  const info = { attacker: npc, weaponId: '', ammoId: '', fromAngle: 0, distance: 6, cause: 'test' };
  w.damageCharacter(p, 'head', 'head', stats, info);
  const first = { alive: !p.health.dead, head: p.health.parts.head.hp };
  w.damageCharacter(p, 'head', 'head', stats, info);
  return { first, secondAlive: !p.health.dead };
}

describe('Режимы игры', () => {
  it('«Обычный»: попадание в целую голову не убивает (1 HP), второе — убивает; хардкор — сразу', () => {
    const casual = headshot(true);
    expect(casual.first.alive).toBe(true);
    expect(casual.first.head).toBe(1);
    expect(casual.secondAlive).toBe(false);
    const hard = headshot(false);
    expect(hard.first.alive).toBe(false);
  });

  it('хардкор: больше опыта и денег, рейтинговый; «Обычный» — с промахами и без бонусов', () => {
    const n = modeOf('casual');
    const hc = modeOf('hardcore');
    expect(hc.xpMult).toBeGreaterThan(n.xpMult);
    expect(hc.moneyMult).toBeGreaterThan(n.moneyMult);
    expect(isRanked({ difficulty: 'hardcore' })).toBe(true);
    expect(isRanked({ difficulty: 'casual' })).toBe(false);
    expect(n.missShots[0]).toBeGreaterThanOrEqual(2);
    expect(hc.missShots[0]).toBeGreaterThanOrEqual(1);
    expect(n.aiLeanHeadWeight).toBeLessThan(hc.aiLeanHeadWeight);
  });

  it('бонус режима увеличивает цену продажи торговцу', () => {
    const st = createTradersState();
    const it = createItem(db, 'v_watch', { examined: true });
    const base = sellPrice(db, traderDef('fence'), st.fence, 1, it)!;
    const hc = sellPrice(db, traderDef('fence'), st.fence, 1, it, modeOf('hardcore').moneyMult)!;
    expect(hc).toBe(Math.round(base * 1.3));
  });
});
