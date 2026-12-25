import { describe, expect, it } from 'vitest';
import { degToRad } from '../src/core/math';
import { Rng } from '../src/core/Rng';
import { createShield, registerShieldHit, shieldCovers, shieldPierceChance } from '../src/systems/combat/Shield';
import { items } from '../src/config/GameData';
import { ProjectileSystem, type ProjectileHost } from '../src/systems/combat/Projectiles';
import { CoverSlot } from '../src/systems/ai/boss/CoverSlot';
import { Territory } from '../src/systems/ai/boss/Territory';
import { Pathfinder } from '../src/systems/ai/Pathfinding';
import { BOSSES, bossById } from '../src/systems/ai/boss/BossConfig';
import { AiDirector } from '../src/systems/ai/AiDirector';
import { createBrain } from '../src/systems/ai/AiBrain';
import { RaidWorld } from '../src/systems/raid/RaidWorld';
import { createEquipment, allItems } from '../src/systems/inventory/Equipment';
import { lineOfSight } from '../src/systems/world/Raycast';
import type { Character } from '../src/systems/raid/Character';
import { gridFromAscii, loadMap } from './helpers';

const cfg = bossById('boss_director')!;
const TS = 32;

describe('Щит: дуга защиты', () => {
  // босс смотрит вправо (0); «откуда пришло» — направление от босса к стрелку
  it('спереди (0°, 45°, 89°) — блок, сбоку/сзади (91°, 135°, 180°) — проходит', () => {
    for (const a of [0, 45, 89, -45, -89]) expect(shieldCovers(0, degToRad(a), 180)).toBe(true);
    for (const a of [91, 135, 180, -91, -135]) expect(shieldCovers(0, degToRad(a), 180)).toBe(false);
  });
  it('дугу можно сузить (150°)', () => {
    expect(shieldCovers(0, degToRad(74), 150)).toBe(true);
    expect(shieldCovers(0, degToRad(80), 150)).toBe(false);
  });
  it('серия попаданий прерывает стрельбу, неразрушимый щит не ломается', () => {
    const s = createShield(cfg.shield, TS);
    for (let i = 0; i < cfg.shield.streakToInterruptFire; i++) registerShieldHit(s, 10 + i * 0.1, 1e6);
    expect(s.fireBlockedUntil).toBeGreaterThan(10);
    expect(s.broken).toBe(false);
  });
});

/** Стрельба по персонажу со щитом слева направо (пуля летит на восток). */
function shootAt(target: Partial<Character>, opts: { fragment?: boolean; penetration?: number; fromX?: number; shieldResult?: 'stop' | 'ricochet' | 'pierce' }) {
  const grid = gridFromAscii(Array.from({ length: 5 }, () => '..........'), TS);
  const hits: string[] = [];
  const ps = new ProjectileSystem({ maxRangePx: 5000, minSpeedPx: 1, dragPerPx: 0, damageFalloff: 0, penetrationFalloff: 0, ignoreShooterSeconds: 0, lowCover: { blockChance: 0, crouchBonus: 0, shooterAdjacentPx: 0, protectPx: 0 }, ricochet: { maxGrazingRad: 0, speedKeep: 1, damageKeep: 1 } });
  const host: ProjectileHost = {
    grid,
    rng: new Rng('shield'),
    time: 0,
    charactersAlong: () => [target as Character],
    onCharacterHit: () => hits.push('body'),
    onShieldHit: () => {
      hits.push('shield');
      return opts.shieldResult ?? 'stop';
    },
    onImpact: () => {},
  };
  const y = (target.y ?? 0) + 2;
  const fromX = opts.fromX ?? 0;
  ps.spawn({ x: fromX, y, dx: fromX < (target.x ?? 0) ? 1 : -1, dy: 0, speed: 900, damage: 60, penetration: opts.penetration ?? 70, armorDamage: 0, lightBleed: 0, heavyBleed: 0, frag: 0, ricochetChance: 0, tracer: false, fragment: !!opts.fragment, shooterId: 's', shooterAiming: true, weaponId: 'w', ammoId: 'a', born: 0 });
  for (let i = 0; i < 60; i++) ps.update(1 / 60, host);
  return hits;
}

describe('Щит: пули и осколки', () => {
  const bearer = (facing: number): Partial<Character> => ({ id: 'boss', alive: true, x: 5 * TS, y: 2.5 * TS, radius: 0.45 * TS, facing, lean: 0, eyeX: 5 * TS, eyeY: 2.5 * TS, stance: 'stand', shield: createShield(cfg.shield, TS) });
  it('пуля спереди попадает в щит, а не в корпус', () => {
    // стрелок слева, босс смотрит налево (π) — пуля прилетает в лицо
    expect(shootAt(bearer(Math.PI), { penetration: 1 })).toEqual(['shield']);
  });
  it('пробивший щит патрон летит дальше и попадает в носителя', () => {
    expect(shootAt(bearer(Math.PI), { penetration: 60, shieldResult: 'pierce' })).toEqual(['shield', 'body']);
  });
  it('пуля в спину — урон', () => {
    expect(shootAt(bearer(0), {})).toEqual(['body']);
  });
  it('осколки: спереди — блок, сзади — урон', () => {
    expect(shootAt(bearer(Math.PI), { fragment: true })).toEqual(['shield']);
    expect(shootAt(bearer(0), { fragment: true })).toEqual(['body']);
  });
});

describe('Щит: пробитие только сильным патроном', () => {
  const pen = (id: string) => items().get(id).ammo!.penetration;
  it('обычные и «почти бронебойные» — отлетают (шанс 0)', () => {
    for (const id of ['a_9_ap', 'a_545_ps', 'a_762_ps', 'a_545_pp', 'a_54r_lps', 'a_12_ap']) expect(shieldPierceChance(cfg.shield, pen(id))).toBe(0);
  });
  it('бронебойные пробивают: БП 7,62 — чаще всего, 5,56 БП / 5,45 БС / СНБ — всегда', () => {
    const bp = shieldPierceChance(cfg.shield, pen('a_762_bp'));
    expect(bp).toBeGreaterThan(0.5);
    expect(bp).toBeLessThan(1);
    for (const id of ['a_556_ap', 'a_545_bs', 'a_54r_snb']) expect(shieldPierceChance(cfg.shield, pen(id))).toBe(1);
  });
  it('без настройки pierce щит непробиваем', () => {
    expect(shieldPierceChance({ ...cfg.shield, pierce: undefined }, 999)).toBe(0);
  });
});

describe('Слот укрытия за щитом', () => {
  // логика компонента (у Директора за щитом двое — тут проверяем на одном месте)
  const c = { ...cfg.coverSlot, maxOccupants: 1, maxSec: 5, cooldownSec: 10 };
  it('занятый слот не занять второму; выход по таймеру; кулдаун соблюдается', () => {
    const slot = new CoverSlot(c);
    expect(slot.tryEnter('g1', 0)).toBe(true);
    expect(slot.tryEnter('g2', 1)).toBe(false);
    expect(slot.update(c.maxSec - 0.1)).toEqual([]);
    expect(slot.update(c.maxSec)).toEqual(['g1']);
    expect(slot.has('g1')).toBe(false);
    // g1 на кулдауне, g2 может войти
    expect(slot.tryEnter('g1', c.maxSec + 1)).toBe(false);
    expect(slot.tryEnter('g2', c.maxSec + 1)).toBe(true);
    slot.leave('g2', c.maxSec + 2);
    expect(slot.tryEnter('g1', c.maxSec + c.cooldownSec - 0.1)).toBe(false);
    expect(slot.tryEnter('g1', c.maxSec + c.cooldownSec)).toBe(true);
  });
});

describe('Поводок: территория', () => {
  const grid = gridFromAscii(Array.from({ length: 20 }, () => '....................'), TS);
  const terr = new Territory([{ x: 0, y: 0, w: 10 * TS, h: 20 * TS }], TS); // левая половина
  const pf = new Pathfinder(grid);
  const opts = { doorCost: 5, bushCost: 1, maxNodes: 5000, allow: terr.filter(0) };
  it('путь внутри зоны не выходит за её пределы', () => {
    const p = pf.find(1, 1, 8, 18, opts);
    expect(p).not.toBeNull();
    expect(p!.every((n) => terr.containsTile(n.tx, n.ty))).toBe(true);
    expect(pf.smooth(p!, opts.allow).every((n) => terr.containsTile(n.tx, n.ty))).toBe(true);
  });
  it('точка вне зоны недостижима', () => {
    expect(pf.find(1, 1, 15, 5, opts)).toBeNull();
  });
  it('охрана может выйти за границу не дальше допуска', () => {
    const f = terr.filter(cfg.guards.leashOverflowTiles);
    expect(f(10 + cfg.guards.leashOverflowTiles - 1, 5)).toBe(true);
    expect(f(10 + cfg.guards.leashOverflowTiles + 1, 5)).toBe(false);
  });
});

function makeWorld(seed: string): RaidWorld {
  const map = loadMap('zone_north.tmj');
  return new RaidWorld({
    request: { mapId: 'zone_north', night: false, practice: true, seed },
    map,
    casual: false,
    playerName: 'Тест',
    playerEquipment: createEquipment(),
    playerHealth: null,
    playerSkills: null,
    raidMinutes: 25,
  });
}

describe('Директор: спавн и лут', () => {
  it('в конфиге нет захардкоженного «всегда»: шанс 1 — есть всегда, 0 — никогда', () => {
    const saved = cfg.spawnChance;
    try {
      cfg.spawnChance = 1;
      for (const s of ['a', 'b', 'c']) {
        const w = makeWorld(s);
        const d = new AiDirector(w, createBrain, new Rng(s), { countMult: 0 });
        expect(d.squads.length).toBe(1);
        expect(d.squads[0].guards.length).toBe(cfg.guards.count);
      }
      cfg.spawnChance = 0;
      for (const s of ['a', 'b', 'c']) {
        const w = makeWorld(s);
        const d = new AiDirector(w, createBrain, new Rng(s), { countMult: 0 });
        expect(d.squads.length).toBe(0);
      }
    } finally {
      cfg.spawnChance = saved;
    }
  });

  it('босс на заводе, в зоне, не на виду у игрока; щит, HP×, медленный', () => {
    const w = makeWorld('spawn');
    const d = new AiDirector(w, createBrain, new Rng('spawn'), { countMult: 0 });
    const sq = d.squads[0];
    const boss = sq.boss!;
    expect(boss.name).toBe(cfg.name);
    expect(sq.territory.contains(boss.x, boss.y)).toBe(true);
    expect(boss.shield).not.toBeNull();
    expect(boss.speedMult).toBe(cfg.moveSpeedMultiplier);
    expect(boss.canSprint).toBe(false);
    expect(boss.health.parts.thorax.max).toBeGreaterThan(80 * 1.4);
    expect(lineOfSight(w.grid, w.player.x, w.player.y, boss.x, boss.y, (x, y) => w.grid.blocksVisionHard(x, y))).toBe(false);
    for (const g of sq.guards) expect(g.name).toBe(cfg.guardName);
  });

  it('гарантированный лут: документы (FIR) и ключ от бункера всегда у босса', () => {
    for (const s of ['l1', 'l2', 'l3', 'l4']) {
      const w = makeWorld(s);
      const d = new AiDirector(w, createBrain, new Rng(s), { countMult: 0 });
      const boss = d.squads[0].boss!;
      const all = [...allItems(boss.equipment), ...((boss.tags.deathDrops as Array<{ id: string; fir?: boolean }>) ?? [])];
      const docs = all.find((it) => it.id === 'q_director_secret');
      expect(docs?.fir).toBe(true);
      expect(all.some((it) => it.id === 'key_bunker_entrance')).toBe(true);
      // щит — не предмет: его нет ни в снаряжении, ни в данных предметов
      expect(all.some((it) => it.id.includes('shield'))).toBe(false);
    }
  });

  it('точки босса на карте: спавны, патруль, крепость внутри зоны', () => {
    const map = loadMap('zone_north.tmj');
    const rects = map.bossZones[cfg.zone];
    expect(rects?.length).toBeGreaterThan(0);
    const terr = new Territory(rects, map.grid.tileSize);
    const pts = map.bossPoints.filter((p) => p.boss === cfg.id);
    expect(pts.filter((p) => p.kind === 'spawn').length).toBeGreaterThanOrEqual(2);
    expect(pts.some((p) => p.kind === 'stronghold')).toBe(true);
    for (const p of pts) expect(terr.contains(p.x, p.y)).toBe(true);
    // стартовые точки игрока не видят точек спавна босса
    for (const s of map.spawns) for (const b of pts.filter((p) => p.kind === 'spawn')) expect(lineOfSight(map.grid, s.x, s.y, b.x, b.y, (x, y) => map.grid.blocksVisionHard(x, y))).toBe(false);
    expect(BOSSES.length).toBeGreaterThan(0);
  });
});
