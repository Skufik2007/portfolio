import { describe, expect, it } from 'vitest';
import { items } from '../src/config/GameData';
import { angleDiff, degToRad, rotateTowards } from '../src/core/math';
import { Rng } from '../src/core/Rng';
import { MemoryStorage, SaveSystem } from '../src/core/SaveSystem';
import loadoutsJson from '../src/data/ai/loadouts.json';
import lootJson from '../src/data/loot/loot.json';
import { AiBrain, createBrain } from '../src/systems/ai/AiBrain';
import { AI_CFG } from '../src/systems/ai/AiConfig';
import { AiDirector } from '../src/systems/ai/AiDirector';
import { Pathfinder } from '../src/systems/ai/Pathfinding';
import { benById, type BenConfig } from '../src/systems/ai/boss/BossConfig';
import { altRoute, blastSafe, classifyArea } from '../src/systems/ai/squad/SquadGeometry';
import { SquadMemory } from '../src/systems/ai/squad/SquadMemory';
import type { TacticalSquad } from '../src/systems/ai/squad/TacticalSquad';
import { TACTIC_IDS, chooseTactic, tacticAvailable, type TacticContext } from '../src/systems/ai/squad/TacticSelector';
import { createTactic } from '../src/systems/ai/squad/Tactics';
import { VoiceController, voiceFile } from '../src/systems/ai/squad/VoiceLines';
import { RocketSystem, backblastIntensity, backblastReflects, blastFalloff, blastWallFactor, type RocketHost } from '../src/systems/combat/Rockets';
import { roundsAvailable } from '../src/systems/ballistics/WeaponStats';
import { hasEffect } from '../src/systems/health/BodyParts';
import { allItems, autoPlace, characterGrids, createEquipment, type Equipment } from '../src/systems/inventory/Equipment';
import { createItem } from '../src/systems/inventory/Item';
import { flareNvgAround } from '../src/systems/perception/NightVision';
import { normalizeProfile, PROFILE_MIGRATIONS, PROFILE_SCHEMA, type Profile } from '../src/systems/profile/Profile';
import { RaidSession } from '../src/systems/raid/RaidSession';
import { RaidWorld } from '../src/systems/raid/RaidWorld';
import type { Character } from '../src/systems/raid/Character';
import { gridFromAscii, loadMap } from './helpers';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TiledMapJson } from '../src/systems/world/TiledLoader';

const db = items();
const TS = 32;
const cfg = benById('boss_ben') as BenConfig;
const blast = db.get('a_pzf3').ammo!.rocket!.blast;
const rocketStats = db.get('a_pzf3').ammo!.rocket!;
const bb = db.get('w_pzf3').weapon!.launcher!.backblast;

function makeWorld(map: 'bunker' | 'range', seed: string, night = true, eq: Equipment = createEquipment()): RaidWorld {
  return new RaidWorld({
    request: { mapId: map, night, practice: true, seed },
    map: loadMap(`${map}.tmj`),
    casual: false,
    playerName: 'Тест',
    playerEquipment: eq,
    playerHealth: null,
    playerSkills: null,
    raidMinutes: 25,
  });
}

/** Мир бункера с Беном (шанс спавна временно 1). */
function withBen<T>(seed: string, fn: (w: RaidWorld, d: AiDirector, sq: TacticalSquad) => T, patch: (c: BenConfig) => void = () => {}): T {
  const saved = JSON.parse(JSON.stringify(cfg)) as BenConfig;
  cfg.spawnChance = 1;
  patch(cfg);
  try {
    const w = makeWorld('bunker', seed);
    const d = new AiDirector(w, createBrain, new Rng(seed), { countMult: 0 });
    w.systems.push((dt) => d.update(dt));
    return fn(w, d, d.benSquads[0]);
  } finally {
    Object.assign(cfg, saved);
  }
}

function kill(w: RaidWorld, ch: Character): void {
  const p = w.player;
  w.damageCharacter(ch, 'head', 'face', { damage: 9999, penetration: 999, armorDamagePct: 0, lightBleedChance: 0, heavyBleedChance: 0, fragmentationChance: 0 }, { attacker: p, weaponId: 'w_ak545', ammoId: '', fromAngle: Math.atan2(p.y - ch.y, p.x - ch.x), distance: Math.hypot(p.x - ch.x, p.y - ch.y), cause: 'bullet' });
}

// =====================================================================================
describe('Замена босса Бункера', () => {
  it('Коменданта больше нет: ни зоны на карте, ни лоадаута, ни лут-таблицы', () => {
    const map = loadMap('bunker.tmj');
    expect(map.aiZones.some((z) => z.faction === 'boss' || z.boss === 'kommendant')).toBe(false);
    expect((loadoutsJson as unknown as { loadouts: Record<string, unknown> }).loadouts.boss_kommendant).toBeUndefined();
    expect((lootJson as unknown as { tables: Record<string, unknown> }).tables.boss_kommendant).toBeUndefined();
    // Бен со свитой появляется в каждом рейде (у Коменданта было 0.35)
    expect(cfg.spawnChance).toBe(1);
    expect(cfg.replaces).toBe('kommendant');
  });

  it('Бен спавнится по spawnChance: 1 — всегда (с отрядом из четырёх), 0 — никогда', () => {
    for (const s of ['a', 'b', 'c']) {
      withBen(`spawn_${s}`, (w, d, sq) => {
        expect(d.benSquads.length).toBe(1);
        expect(sq.commander?.name).toBe('Бен');
        expect(sq.members.map((m) => sq.roleOf(m.id)).sort()).toEqual(['assault', 'breacher', 'grenadier', 'support']);
        expect(w.characters.some((c) => c.name === 'Комендант')).toBe(false);
        expect(sq.territory.contains(sq.commander!.x, sq.commander!.y)).toBe(true);
      });
      withBen(`none_${s}`, (_w, d) => expect(d.benSquads.length).toBe(0), (c) => (c.spawnChance = 0));
    }
  });

  it('маршруты патруля и точки спавна Бена есть на карте Бункера', () => {
    const map = loadMap('bunker.tmj');
    const pts = map.bossPoints.filter((p) => p.boss === 'boss_ben');
    for (const id of cfg.spawnPoints) expect(pts.some((p) => p.kind === 'spawn' && p.id === id)).toBe(true);
    for (const r of cfg.patrolRoutes) expect(pts.filter((p) => p.kind === 'patrol' && p.route === r).length).toBeGreaterThanOrEqual(5);
    expect(map.bossZones[cfg.zone]?.length).toBeGreaterThan(0);
  });

  it('старый сейв с данными прежнего босса загружается без ошибок', () => {
    // схема 2: до миграции закрытых локаций; в тайнике — лут Коменданта, в статистике — убийства босса и охраны
    const ak = createItem(db, 'w_ak762', { withDefaults: true });
    ak.mods = { ...ak.mods, muzzle: createItem(db, 'mz_supp_762'), scope: createItem(db, 'sc_holo') };
    const old = {
      nickname: 'Ветеран',
      difficulty: 'hardcore',
      createdAt: 1,
      level: 14,
      xp: 120000,
      stash: {
        w: 10,
        h: 40,
        items: [
          { item: createItem(db, 'key_bunker_armory'), x: 0, y: 0, r: false },
          { item: ak, x: 1, y: 0, r: false },
          { item: createItem(db, 'nvg_sova'), x: 6, y: 0, r: false },
          { item: createItem(db, 'ar_granit5'), x: 0, y: 2, r: false },
          { item: createItem(db, 'stim_ryvok'), x: 8, y: 0, r: false },
        ],
      },
      equipment: createEquipment(),
      stats: { raids: 60, survived: 30, died: 25, mia: 5, kills: 140, killsByFaction: { boss: 3, guard: 7, raider: 50 }, headshots: 20, damageDealt: 30000, lootValue: 9000000, timeInRaid: 50000 },
      examined: [],
      flags: {},
      ext: { quests: { q_gs_5: { status: 'completed', progress: { o1: 5 } } } },
    };
    const raw = JSON.stringify({ schema: 2, savedAt: 1, game: 'zona-otchuzhdeniya', data: old });
    const ss = new SaveSystem<Profile>(new MemoryStorage(), 'slot_test', PROFILE_SCHEMA, PROFILE_MIGRATIONS);
    const p = normalizeProfile(ss.parse(raw));
    expect(p.stats.killsByFaction.boss).toBe(3);
    // предметы прежнего босса не удалены и по-прежнему существуют в игре
    for (const pl of p.stash.items) expect(db.has(pl.item.id)).toBe(true);
    expect(p.stash.items).toHaveLength(5);
    // и с этим профилем можно зайти в Бункер
    const json = JSON.parse(readFileSync(resolve(__dirname, '..', 'maps', 'bunker.tmj'), 'utf8')) as TiledMapJson;
    const s = new RaidSession(p, { mapId: 'bunker', night: true, practice: true, seed: 'oldsave' }, json, false);
    for (let i = 0; i < 30; i++) s.update(1 / 30);
    expect(s.world.player.alive).toBe(true);
  });
});

// =====================================================================================
describe('Бен и отряд: снаряжение и лут', () => {
  it('ПНВ Бена — не предмет (нет в луте), у свиты ПНВ — обычный предмет', () => {
    withBen('nvg', (w, _d, sq) => {
      const ben = sq.commander!;
      expect(ben.builtinNvg).toBe(true);
      expect(ben.nvgOn).toBe(true);
      expect(ben.nvgGlow?.color).toBe(0xff2020);
      kill(w, ben);
      const body = w.bodies.find((b) => b.character === ben)!;
      expect(allItems(body.character.equipment).some((it) => db.get(it.id).category === 'nvg')).toBe(false);
      for (const m of sq.members) {
        expect(m.builtinNvg).toBe(false);
        expect(allItems(m.equipment).some((it) => it.id === 'nvg_sova')).toBe(true);
        expect(m.nvgGlow!.intensity).toBeLessThan(ben.nvgGlow!.intensity);
      }
    });
  });

  it('squadNvg.lootable = false — ПНВ свиты встроенный и не выпадает', () => {
    withBen(
      'nvg_off',
      (_w, _d, sq) => {
        for (const m of sq.members) {
          expect(m.builtinNvg).toBe(true);
          expect(allItems(m.equipment).some((it) => db.get(it.id).category === 'nvg')).toBe(false);
        }
      },
      (c) => (c.squadNvg = { ...c.squadNvg, lootable: false }),
    );
  });

  it('MP5 Бена с топовым обвесом; у свиты — G36, AA-12, C96 и Panzerfaust с тремя зарядами', () => {
    withBen('gear', (_w, _d, sq) => {
      const ben = sq.commander!;
      const mp5 = ben.equipment.slots.primary!;
      expect(mp5.id).toBe('w_mp5');
      expect(mp5.mods?.muzzle?.id).toBe('mz_supp_9');
      expect(mp5.mods?.scope?.id).toBe('sc_dot');
      expect(mp5.mods?.tactical?.id).toBe('tac_ir');
      expect(mp5.mods?.grip?.id).toBe('gr_tac');
      expect(mp5.mods?.stock?.id).toBe('st_mp5_a2');
      expect(mp5.mag?.id).toBe('mag_mp5_50');
      expect(mp5.chamber).toBe('a_9_ap');
      const inv = allItems(ben.equipment);
      expect(inv.some((it) => it.id === 'med_surgery')).toBe(true);
      expect(inv.filter((it) => db.get(it.id).grenade).length).toBeGreaterThanOrEqual(2);
      expect(inv.some((it) => it.id === 'gr_flash')).toBe(true);
      const byRole = (r: string) => sq.members.find((m) => sq.roleOf(m.id) === r)!;
      expect(byRole('assault').equipment.slots.primary?.id).toBe('w_g36');
      expect(byRole('support').equipment.slots.primary?.mag?.id).toBe('mag_g36_100');
      expect(byRole('breacher').equipment.slots.primary?.id).toBe('w_aa12');
      const gren = byRole('grenadier');
      expect(gren.equipment.slots.holster?.id).toBe('w_c96');
      expect(gren.equipment.slots.secondary?.id).toBe('w_pzf3');
      const bp = gren.equipment.slots.backpack!;
      const rockets = bp.grids!.flatMap((g) => g.items).filter((pl) => pl.item.id === 'a_pzf3');
      expect(rockets).toHaveLength(3);
      expect(sq.rocketsLeft()).toBe(3);
    });
  });

  it('panzerfaustLootable = false — гранатомёт и заряды исчезают со смертью гранатомётчика', () => {
    withBen(
      'pzf_off',
      (w, _d, sq) => {
        const gren = sq.byRole('grenadier')!;
        kill(w, gren);
        expect(allItems(gren.equipment).some((it) => it.id === 'w_pzf3' || it.id === 'a_pzf3')).toBe(false);
      },
      (c) => (c.panzerfaustLootable = false),
    );
  });
});

// =====================================================================================
describe('Panzerfaust 3: ракета, взрыв, реактивная струя', () => {
  it('урон взрыва убывает от центра к краю радиуса', () => {
    expect(blastFalloff(blast, 0)).toBe(1);
    const f = [1, 2, 3, 4, 5].map((d) => blastFalloff(blast, d));
    for (let i = 1; i < f.length; i++) expect(f[i]).toBeLessThan(f[i - 1]);
    expect(f[4]).toBeGreaterThan(0);
    expect(blastFalloff(blast, blast.radiusMeters)).toBe(0);
    expect(blastFalloff(blast, blast.radiusMeters + 2)).toBe(0);
  });

  it('бетон держит ударную волну, тонкая стена ослабляет, открыто — полностью', () => {
    const g = gridFromAscii(['..........', '....#.....', '....w.....', '....m.....', '..........', '....b.....'], TS);
    const c = (t: number) => t * TS + TS / 2;
    expect(blastWallFactor(g, c(1), c(1), c(7), c(1), blast)).toBe(0);
    expect(blastWallFactor(g, c(1), c(5), c(7), c(5), blast)).toBe(0); // кирпич тоже держит
    const kw = blastWallFactor(g, c(1), c(2), c(7), c(2), blast);
    const km = blastWallFactor(g, c(1), c(3), c(7), c(3), blast);
    for (const k of [kw, km]) {
      expect(k).toBeGreaterThan(0);
      expect(k).toBeLessThan(1);
    }
    expect(kw).toBeGreaterThan(km); // дерево держит хуже тонкого металла
    expect(blastWallFactor(g, c(1), c(4), c(7), c(4), blast)).toBe(1);
  });

  it('ракета ближе дистанции взведения не взрывается, дальше — взрывается', () => {
    const g = gridFromAscii(['...................#'], TS);
    const run = (fromTile: number): { det: number; dud: number } => {
      const rs = new RocketSystem();
      const out = { det: 0, dud: 0 };
      const host: RocketHost = { grid: g, time: 0, charactersAlong: () => [], onDetonate: () => out.det++, onDud: () => out.dud++ };
      rs.launch({ x: fromTile * TS + TS / 2, y: TS / 2, dx: 1, dy: 0, speedPx: rocketStats.speedMetersPerSec * TS, ammoId: 'a_pzf3', weaponId: 'w_pzf3', shooterId: 's', stats: rocketStats, born: 0 });
      for (let i = 0; i < 600 && rs.rockets.length; i++) rs.update(1 / 60, host);
      return out;
    };
    // стена в клетке 19: из 17 — 2,5 м (не взведена), из 5 — 13,5 м (взведена)
    expect(run(17)).toEqual({ det: 0, dud: 1 });
    expect(run(5)).toEqual({ det: 1, dud: 0 });
  });

  it('реактивная струя бьёт назад конусом; стена вплотную позади отражает её', () => {
    const sx = 10 * TS;
    const sy = 5 * TS;
    expect(backblastIntensity(sx, sy, 0, sx - 2 * TS, sy, bb, TS)).toBeGreaterThan(0);
    expect(backblastIntensity(sx, sy, 0, sx + 2 * TS, sy, bb, TS)).toBe(0); // спереди
    expect(backblastIntensity(sx, sy, 0, sx, sy + 2 * TS, bb, TS)).toBe(0); // сбоку
    expect(backblastIntensity(sx, sy, 0, sx - 5 * TS, sy, bb, TS)).toBe(0); // дальше длины струи
    const open = gridFromAscii(['..........'], TS);
    const wall = gridFromAscii(['#.........'], TS);
    expect(backblastReflects(open, 1.5 * TS, TS / 2, 0, bb)).toBe(false);
    expect(backblastReflects(wall, 1.5 * TS, TS / 2, 0, bb)).toBe(true);
  });

  it('в мире: выстрел только после подготовки 1,5 с, стоящий позади получает урон', () => {
    const eq = createEquipment();
    eq.slots.primary = createItem(db, 'w_pzf3', { withDefaults: true, fillAmmo: 'a_pzf3', chambered: true });
    const w = makeWorld('range', 'bb', false, eq);
    const p = w.player;
    const g = w.grid;
    // открытое место: игрок и 2 клетки позади свободны
    let placed = false;
    for (let ty = 5; ty < g.height - 5 && !placed; ty++)
      for (let tx = 6; tx < g.width - 12 && !placed; tx++) {
        let free = true;
        for (let k = -3; k <= 10; k++) if (g.isSolid(tx + k, ty) || g.isSolid(tx + k, ty - 1) || g.isSolid(tx + k, ty + 1)) free = false;
        if (!free) continue;
        p.x = g.tileCenter(tx);
        p.y = g.tileCenter(ty);
        placed = true;
      }
    expect(placed).toBe(true);
    const behind = w.spawnCharacter({ name: 'Позади', faction: 'wild', x: p.x - 1.5 * TS, y: p.y, equipment: createEquipment() });
    p.facing = 0;
    p.intent.lookAngle = 0;
    // без подготовки — не стреляет
    p.intent.fire = true;
    p.intent.firePressed = true;
    w.update(1 / 60);
    expect(w.combat.rockets.rockets.length).toBe(0);
    p.intent.fire = false;
    p.intent.firePressed = false;
    p.intent.aim = true;
    for (let i = 0; i < 100; i++) w.update(1 / 60);
    const hp0 = behind.health.parts.thorax.hp + behind.health.parts.stomach.hp + behind.health.parts.leftLeg.hp;
    p.intent.fire = true;
    p.intent.firePressed = true;
    w.update(1 / 60);
    expect(w.combat.rockets.rockets.length).toBe(1);
    const hp1 = behind.health.parts.thorax.hp + behind.health.parts.stomach.hp + behind.health.parts.leftLeg.hp;
    expect(hp1).toBeLessThan(hp0);
  });

  it('щит Директора держит взрыв ракеты спереди, сзади — нет', () => {
    // взрыв в 2 м перед носителем щита: ударная волна уходит в щит
    const w = makeWorld('range', 'shield', false);
    const g = w.grid;
    const p = w.player;
    // открытое место: 5 клеток вокруг без стен
    let cx = 0;
    let cy = 0;
    for (let ty = 5; ty < g.height - 5 && !cx; ty++)
      for (let tx = 5; tx < g.width - 5 && !cx; tx++) {
        let free = true;
        for (let dy = -3; dy <= 3; dy++) for (let dx = -4; dx <= 4; dx++) if (g.isSolid(tx + dx, ty + dy)) free = false;
        if (free) {
          cx = tx;
          cy = ty;
        }
      }
    expect(cx).toBeGreaterThan(0);
    p.x = g.tileCenter(cx - 20 > 0 ? cx - 20 : cx + 20);
    p.y = g.tileCenter(cy);
    const mk = (facing: number) => {
      const ch = w.spawnCharacter({ name: 'Щит', faction: 'boss', x: g.tileCenter(cx), y: g.tileCenter(cy), equipment: createEquipment(), facing });
      ch.shield = { cfg: { arcDeg: 180, radiusMeters: 0.72, durability: null, hitSlowdown: 0, staggerSec: 0, streakWindowSec: 1, streakToInterruptFire: 99, interruptFireSec: 0, accuracyPenaltyWithShield: 0, ricochetChance: 0, ricochetSpeedKeep: 0, flashFrontMult: 0.3, lootable: false }, radiusPx: 0.72 * TS, durability: null, broken: false, lastHitTime: -99, streak: 0, staggerUntil: -99, fireBlockedUntil: -99, hits: 0 };
      return ch;
    };
    const front = mk(0);
    const total = (c: Character) => Object.values(c.health.parts).reduce((s, x) => s + x.hp, 0);
    const hp = total(front);
    w.combat.explode(front.x + 2 * TS, front.y, { ...blast, fragments: 0 }, p.id, 'w_pzf3');
    expect(total(front)).toBe(hp);
    front.alive = false;
    const side = mk(Math.PI);
    const hs = total(side);
    w.combat.explode(side.x + 2 * TS, side.y, { ...blast, fragments: 0 }, p.id, 'w_pzf3');
    expect(total(side)).toBeLessThan(hs);
  });
});

// =====================================================================================
describe('Тактика отряда', () => {
  const tcfg = cfg.tactics;
  const ctx: TacticContext = {
    alive: 4,
    roles: new Set(['assault', 'support', 'breacher', 'grenadier']),
    frags: 3,
    flashes: 3,
    smokes: 1,
    rockets: 3,
    grenadeReady: true,
    rocketReady: true,
    confidence: 0.9,
    campSec: 30,
    area: 'room',
    exits: 3,
    vulnerable: true,
    distMeters: 15,
    outsideZone: false,
  };

  it('выбор приёма не повторяет последний (noRepeatLastTactics)', () => {
    for (const last of TACTIC_IDS)
      for (let s = 0; s < 30; s++) {
        const id = chooseTactic(ctx, tcfg, ['engage', last], new Rng(`nr_${last}_${s}`));
        expect(id).not.toBe(last);
        expect(id).not.toBeNull();
      }
    const two = { ...tcfg, noRepeatLastTactics: 2 };
    for (let s = 0; s < 40; s++) {
      const id = chooseTactic(ctx, two, ['holdExits', 'punishVulnerability'], new Rng(`nr2_${s}`));
      expect(['holdExits', 'punishVulnerability']).not.toContain(id);
    }
  });

  it('условия: без гранат — без гранатных приёмов, без зарядов — без ракеты, «с поводка» — ничего', () => {
    const noNades = { ...ctx, frags: 0, flashes: 0 };
    expect(tacticAvailable('grenadeThenWait', noNades, tcfg)).toBe(false);
    expect(tacticAvailable('doubleGrenade', noNades, tcfg)).toBe(false);
    expect(tacticAvailable('rocketThroughCover', { ...ctx, rockets: 0 }, tcfg)).toBe(false);
    expect(tacticAvailable('rocketThroughCover', { ...ctx, campSec: tcfg.rocketMinCampTimeSec - 1 }, tcfg)).toBe(false);
    expect(tacticAvailable('holdExits', { ...ctx, area: 'corridor' }, tcfg)).toBe(false);
    expect(tacticAvailable('punishVulnerability', { ...ctx, vulnerable: false }, tcfg)).toBe(false);
    expect(chooseTactic({ ...ctx, outsideZone: true }, tcfg, [], new Rng('out'))).toBeNull();
    // тихая пауза — только когда противника сейчас никто не видит
    expect(tacticAvailable('silentPause', { ...ctx, seen: true }, tcfg)).toBe(false);
    expect(tacticAvailable('silentPause', { ...ctx, seen: false }, tcfg)).toBe(true);
  });

  it('гранаты и ракеты не выбираются, если в радиусе поражения есть свой', () => {
    expect(blastSafe({ x: 0, y: 0 }, 7 * TS, [{ id: 'a', x: 3 * TS, y: 0, alive: true }])).toBe(false);
    expect(blastSafe({ x: 0, y: 0 }, 7 * TS, [{ id: 'a', x: 9 * TS, y: 0, alive: true }])).toBe(true);
    expect(blastSafe({ x: 0, y: 0 }, 7 * TS, [{ id: 'a', x: 3 * TS, y: 0, alive: false }])).toBe(true);
    withBen('safety', (w, _d, sq) => {
      sq.phase = 'combat';
      const friend = sq.members[0];
      // «противник» стоит вплотную к своему — ни граната, ни ракета не идут
      sq.memory.reportSeen(friend.x + TS, friend.y, w.time);
      for (let k = 0; k < 10; k++) sq.memory.reportSeen(friend.x + TS, friend.y, w.time);
      sq.rocketReadyAt = 0;
      sq.grenadeReadyAt = 0;
      expect(createTactic('grenadeThenWait').start(sq)).toBe(false);
      expect(createTactic('doubleGrenade').start(sq)).toBe(false);
      expect(createTactic('rocketThroughCover').start(sq)).toBe(false);
    });
  });

  it('Бен активируется ровно при гибели последнего бойца (activationThreshold)', () => {
    withBen('act0', (w, _d, sq) => {
      const members = [...sq.members];
      members.forEach((m, i) => {
        kill(w, m);
        w.update(1 / 60);
        expect(sq.benActivated).toBe(i === members.length - 1);
      });
      expect(sq.phase).toBe('hunt');
      expect(sq.voice.log.some((l) => l.situation === 'benActivate')).toBe(true);
    });
    withBen(
      'act1',
      (w, _d, sq) => {
        const members = [...sq.members];
        members.slice(0, members.length - 1).forEach((m, i) => {
          kill(w, m);
          w.update(1 / 60);
          expect(sq.benActivated).toBe(i === members.length - 2);
        });
      },
      (c) => (c.ben = { ...c.ben, activationThreshold: 1 }),
    );
  });

  it('память боя: достоверность падает, опасные точки дорожают для пути, «засел» считается', () => {
    const m = new SquadMemory(cfg.memory, TS, 4);
    m.reportSeen(100, 100, 0);
    expect(m.confidence(0)).toBe(1);
    expect(m.confidence(10)).toBeLessThan(1);
    m.reportSeen(110, 100, 5);
    expect(m.campSeconds(10)).toBeGreaterThanOrEqual(10);
    m.reportSeen(100 + 10 * TS, 100, 11);
    expect(m.campSeconds(11)).toBe(0);
    m.addDanger(5 * TS, 5 * TS, 'corpse', 0);
    const cost = m.pathCost(1)!;
    expect(cost(5, 5)).toBeGreaterThan(0);
    expect(cost(20, 20)).toBe(0);
    expect(m.isDangerous(5 * TS, 5 * TS, cfg.memory.corpseClearSec + 1)).toBe(false);
    // уязвимость помнится недолго
    m.noteVulnerability('reload', 0, 0, 3);
    expect(m.vulnerableNow(4, 3)).toBe(true);
    expect(m.vulnerableNow(8, 3)).toBe(false);
  });

  it('Бункер: зал с тремя дверями — комната с тремя выходами; коридор — коридор; обход — не кратчайший', () => {
    const map = loadMap('bunker.tmj');
    const g = map.grid;
    const hall = classifyArea(g, g.tileCenter(44), g.tileCenter(36));
    expect(hall.area).toBe('room');
    expect(hall.exits.length).toBe(3);
    expect(classifyArea(g, g.tileCenter(19), g.tileCenter(40)).area).toBe('corridor');
    const pf = new Pathfinder(g);
    const r = altRoute(pf, g, { x: g.tileCenter(19), y: g.tileCenter(30) }, { x: g.tileCenter(99), y: g.tileCenter(40) }, { doorCost: 2.5, bushCost: 1.8, maxNodes: 20000 });
    expect(r).not.toBeNull();
    const near = (p: { x: number; y: number }) => r!.base.some((b) => Math.hypot(b.x - p.x, b.y - p.y) < 2.5 * TS);
    const mid = r!.path.slice(1, -1);
    expect(mid.filter(near).length / Math.max(1, mid.length)).toBeLessThan(0.8);
  });
});

// =====================================================================================
describe('ПНВ: засветка и ИК-лазер', () => {
  class Probe extends AiBrain {
    acc(): number {
      return this.accuracy();
    }
    range(): number {
      return this.visionRangeTiles();
    }
  }

  function setup(): { w: RaidWorld; npc: Character; brain: Probe } {
    const eq = createEquipment();
    const ak = createItem(db, 'w_ak545', { withDefaults: true, fillAmmo: 'a_545_ps', chambered: true });
    ak.mods = { ...ak.mods, tactical: createItem(db, 'tac_light') };
    eq.slots.primary = ak;
    const w = makeWorld('range', 'nvg', true, eq);
    const g = w.grid;
    const p = w.player;
    let ok = false;
    for (let ty = 4; ty < g.height - 4 && !ok; ty++)
      for (let tx = 4; tx < g.width - 10 && !ok; tx++) {
        let free = true;
        for (let k = 0; k <= 6; k++) if (g.isSolid(tx + k, ty)) free = false;
        if (!free) continue;
        p.x = g.tileCenter(tx);
        p.y = g.tileCenter(ty);
        ok = true;
      }
    p.facing = 0;
    p.intent.lookAngle = 0;
    const npc = w.spawnCharacter({ name: 'Солдат', faction: 'guard', x: p.x + 5 * TS, y: p.y, equipment: createEquipment(), facing: Math.PI });
    npc.builtinNvg = true;
    npc.nvgOn = true;
    const brain = new Probe(w, npc, AI_CFG.profiles.ben_squad, { x: 0, y: 0, w: g.pixelWidth, h: g.pixelHeight }, 'probe');
    return { w, npc, brain };
  }

  it('фонарь в лицо засвечивает ПНВ: меткость и обзор ИИ падают на время', () => {
    const { w, npc, brain } = setup();
    const baseAcc = brain.acc();
    const baseRange = brain.range();
    expect(baseRange).toBeGreaterThan(10); // с ПНВ ночью видно далеко
    w.player.flashlightOn = true;
    w.update(1 / 60);
    expect(hasEffect(npc.health, 'nvgFlare')).toBe(true);
    expect(brain.acc()).toBeLessThan(baseAcc * 0.5);
    expect(brain.range()).toBeLessThan(5);
    w.player.flashlightOn = false;
    for (let i = 0; i < 60 * 4; i++) w.update(1 / 60);
    expect(hasEffect(npc.health, 'nvgFlare')).toBe(false);
    expect(brain.acc()).toBeCloseTo(baseAcc);
  });

  it('вспышка (светошумовая, взрыв) рядом засвечивает ПНВ; за стеной — нет', () => {
    const { w, npc } = setup();
    const hit = flareNvgAround(w, npc.x - 3 * TS, npc.y, 12 * TS, 7);
    expect(hit).toContain(npc);
    expect(hasEffect(npc.health, 'nvgFlare')).toBe(true);
    // без ПНВ засвечивать нечего
    const { w: w2, npc: n2 } = setup();
    n2.nvgOn = false;
    expect(flareNvgAround(w2, n2.x - 3 * TS, n2.y, 12 * TS, 7)).not.toContain(n2);
  });

  it('ИК-лазер помогает стрелять от бедра только в ПНВ; днём ПНВ не работает', () => {
    const eq = createEquipment();
    const mp5 = createItem(db, 'w_mp5', { withDefaults: true, fillAmmo: 'a_9_ap', chambered: true });
    mp5.mods = { ...mp5.mods, tactical: createItem(db, 'tac_ir') };
    eq.slots.primary = mp5;
    eq.slots.face = createItem(db, 'nvg_sova');
    const w = makeWorld('range', 'ir', true, eq);
    const p = w.player;
    p.nvgOn = false;
    const without = w.combat.currentSpread(p);
    p.nvgOn = true;
    const withNvg = w.combat.currentSpread(p);
    expect(withNvg).toBeLessThan(without);
    const day = makeWorld('range', 'ir_day', false, eq);
    day.player.nvgOn = true;
    expect(day.combat.currentSpread(day.player)).toBeCloseTo(without);
  });
});

// =====================================================================================
describe('Реплики на немецком', () => {
  const file = voiceFile('ben_squad')!;
  const timing = { minIntervalPerSpeakerSec: cfg.voice.minIntervalPerSpeakerSec, minIntervalGroupSec: cfg.voice.minIntervalGroupSec };

  it('все ситуации из ТЗ есть, у каждой 2–4 варианта', () => {
    for (const s of ['contact', 'lost', 'grenade', 'flashbang', 'panzerfaust', 'reload', 'flankLeft', 'flankRight', 'cover', 'advance', 'hurt', 'manDown', 'fakeRetreat', 'silence', 'sweep', 'benOrder', 'benActivate', 'benHunt', 'benHurt']) {
      const n = file.situations[s]?.length ?? 0;
      expect(n, s).toBeGreaterThanOrEqual(2);
      expect(n, s).toBeLessThanOrEqual(4);
    }
  });

  it('интервалы на бойца и на группу; force — без ожидания; подряд одна фраза не повторяется', () => {
    const w = makeWorld('range', 'voice', false);
    const a = w.spawnCharacter({ name: 'A', faction: 'guard', x: w.player.x + 64, y: w.player.y, equipment: createEquipment() });
    const b = w.spawnCharacter({ name: 'B', faction: 'guard', x: w.player.x + 96, y: w.player.y, equipment: createEquipment() });
    const vc = new VoiceController(file, timing, false);
    expect(vc.say(w, a, 'grenade')).toBe(true);
    expect(vc.say(w, a, 'grenade')).toBe(false); // тот же боец — рано
    expect(vc.say(w, b, 'grenade')).toBe(false); // группа — рано
    expect(vc.say(w, b, 'panzerfaust', { force: true })).toBe(true); // предупреждение — всегда
    w.time += 10;
    expect(vc.say(w, a, 'grenade')).toBe(true);
    const texts = vc.log.filter((l) => l.situation === 'grenade').map((l) => l.text);
    expect(texts[0]).not.toBe(texts[1]);
    // перевод по умолчанию не показывается; с настройкой — в скобках
    expect(texts[0]).not.toContain('(');
    const tr = new VoiceController(file, timing, true);
    tr.say(w, a, 'benActivate', { force: true, speaker: 'ben' });
    expect(tr.log[0].text).toMatch(/\(.+\)/);
  });
});

// =====================================================================================
describe('Оружие', () => {
  it('Mauser C96 заряжается обоймой: 10 патронов за одно действие', () => {
    const eq = createEquipment();
    eq.slots.holster = createItem(db, 'w_c96', { withDefaults: true });
    autoPlace(db, characterGrids(eq), createItem(db, 'a_9_pso', { count: 30 }));
    const w = makeWorld('range', 'c96', false, eq);
    const p = w.player;
    p.activeSlot = 'holster';
    const c96 = eq.slots.holster!;
    expect(roundsAvailable(c96)).toBe(0);
    expect(w.combat.reload(p, false)).toBe(true);
    const dur = p.action!.duration;
    for (let t = 0; t < dur + 0.05; t += 1 / 60) w.update(1 / 60);
    expect(roundsAvailable(c96)).toBe(10);
  });

  it('новые предметы в данных: размеры, цены, калибры', () => {
    for (const id of ['w_mp5', 'w_g36', 'w_aa12', 'w_c96', 'w_pzf3', 'a_pzf3', 'mag_mp5_50', 'mag_g36_100', 'mag_aa12_20', 'tac_ir']) {
      const d = db.get(id);
      expect(d.price).toBeGreaterThan(0);
      expect(d.weight).toBeGreaterThan(0);
    }
    expect([db.get('w_pzf3').w, db.get('w_pzf3').h]).toEqual([5, 1]);
    expect([db.get('a_pzf3').w, db.get('a_pzf3').h]).toEqual([3, 1]);
    expect(db.get('w_aa12').weapon!.fireModes).toContain('auto');
    expect(db.get('w_mp5').weapon!.fireModes).toEqual(['single', 'burst', 'auto']);
  });
});

// =====================================================================================
describe('Бой отряда (симуляция без движка)', () => {
  it('отряд вступает в бой без ошибок, Бен держится позади (командная позиция)', () => {
    withBen('fight', (w, _d, sq) => {
      const ben = sq.commander!;
      const p = w.player;
      w.godMode = true;
      const g = w.grid;
      const spot = g.findWalkableIn(g.toTile(ben.x) + 10, g.toTile(ben.y) - 3, 6, 6, () => 0.37, 80) ?? g.findWalkableIn(g.toTile(ben.x) - 16, g.toTile(ben.y) - 3, 6, 6, () => 0.61, 80);
      expect(spot).not.toBeNull();
      p.x = g.tileCenter(spot!.tx);
      p.y = g.tileCenter(spot!.ty);
      p.equipment.slots.primary = createItem(db, 'w_ak545', { withDefaults: true, fillAmmo: 'a_545_ps', chambered: true });
      p.activeSlot = 'primary';
      let combat = 0;
      let benFar = 0;
      let samples = 0;
      for (let i = 0; i < 60 * 40; i++) {
        p.intent.lookAngle = Math.atan2(ben.y - p.y, ben.x - p.x);
        p.intent.fire = i % 120 === 0;
        p.intent.firePressed = i % 120 === 0;
        w.update(1 / 60);
        if (sq.phase === 'combat') {
          combat++;
          if (i > 60 * 15 && ben.alive && sq.alive().length) {
            samples++;
            if (Math.hypot(ben.x - p.x, ben.y - p.y) > 9 * TS) benFar++;
          }
        }
      }
      expect(combat).toBeGreaterThan(60 * 10);
      expect(sq.voice.log.length).toBeGreaterThan(2);
      if (samples > 0) expect(benFar / samples).toBeGreaterThan(0.6);
    });
  });
});

// =====================================================================================
/** Тир (открытая площадка, день): игрок на (28,19), Бен с отрядом в 16 м восточнее. */
function benOnRange(seed: string): { w: RaidWorld; d: AiDirector; sq: TacticalSquad } {
  const w = makeWorld('range', seed, false);
  const d = new AiDirector(w, createBrain, new Rng(seed), { countMult: 0 });
  w.systems.push((dt) => d.update(dt));
  const g = w.grid;
  const ps = g.findWalkableIn(27, 18, 3, 3, () => 0.5, 40)!;
  w.player.x = g.tileCenter(ps.tx);
  w.player.y = g.tileCenter(ps.ty);
  const bs = g.findWalkableIn(43, 18, 3, 3, () => 0.5, 40)!;
  const spawn = (d as unknown as { spawnBen(c: BenConfig, at: { x: number; y: number }): TacticalSquad | null }).spawnBen.bind(d);
  const sq = spawn(cfg, { x: g.tileCenter(bs.tx), y: g.tileCenter(bs.ty) })!;
  return { w, d, sq };
}

const member = (sq: TacticalSquad, role: string): Character => sq.members.find((m) => sq.roleOf(m.id) === role)!;

/** Довести длительное действие персонажа до конца (без хода мозгов). */
function finishAction(w: RaidWorld, ch: Character): void {
  const host = w as unknown as { updateActions(c: Character, dt: number): void };
  for (let i = 0; i < 60 * 60 && ch.action; i++) host.updateActions(ch, 1 / 60);
}

describe('Отряд на открытой площадке (проверка на Тире)', () => {
  it('стоящий без маршрута отряд осматривается по кругу и замечает игрока сбоку за секунды', () => {
    const { w, sq } = benOnRange('look');
    w.godMode = true;
    let contactAt = -1;
    for (let i = 0; i < 60 * 12 && contactAt < 0; i++) {
      w.update(1 / 60);
      if (sq.phase !== 'patrol') contactAt = i / 60;
    }
    expect(contactAt).toBeGreaterThanOrEqual(0);
    expect(contactAt).toBeLessThan(12);
  });

  it('осмотр стоя: взгляд доворачивается на свой сектор (поворот 900°/с), а не дёргается на один кадр', () => {
    const { d, sq } = benOnRange('look_turn');
    // замыкающий в середине колонны смотрит в свой сектор — далеко от направления переднего
    const m = member(sq, 'support');
    const brain = d.brains.get(m.id) as unknown as { lookAroundTick(dt: number): void };
    const start = m.facing;
    let maxTurn = 0;
    for (let i = 0; i < 60 * 4; i++) {
      brain.lookAroundTick(1 / 60);
      m.facing = rotateTowards(m.facing, m.intent.lookAngle, degToRad(900) / 60);
      maxTurn = Math.max(maxTurn, Math.abs(angleDiff(m.facing, start)));
    }
    expect(maxTurn).toBeGreaterThan(Math.PI / 3);
  });

  it('РПГ — фишка гранатомётчика: без приказа бьёт из трубы по видимому противнику, крича «Panzerfaust!»', () => {
    const weights = cfg.tactics.weights as Record<string, number>;
    const saved = weights.rocketThroughCover;
    weights.rocketThroughCover = 0;
    try {
      const { w, sq } = benOnRange('rpg_free');
      w.godMode = true;
      const before = sq.rocketsLeft();
      expect(before).toBe(3);
      for (let i = 0; i < 60 * 25 && sq.rocketsLeft() >= before; i++) w.update(1 / 60);
      expect(sq.rocketsLeft()).toBeLessThan(before);
      expect(sq.voice.log.some((l) => l.situation === 'panzerfaust')).toBe(true);
    } finally {
      weights.rocketThroughCover = saved;
    }
  });

  it('РПГ: на марше труба заряжена и в руках; противник вплотную или заряды кончились — пистолет, отошёл — снова труба', () => {
    const { w, d, sq } = benOnRange('rpg_switch');
    const gr = member(sq, 'grenadier');
    const tube = gr.equipment.slots.secondary!;
    // на марше (до контакта) заряжает трубу и держит её в руках
    for (let i = 0; i < 60 * 8 && !(tube.chamber && gr.activeSlot === 'secondary'); i++) w.update(1 / 60);
    expect(tube.chamber).toBe('a_pzf3');
    expect(gr.activeSlot).toBe('secondary');
    const brain = d.brains.get(gr.id) as unknown as { maintainLauncher(o: null, visible: boolean): void; target: Character | null };
    const p = w.player;
    brain.target = p;
    gr.x = p.x + 4 * TS;
    gr.y = p.y;
    brain.maintainLauncher(null, true);
    finishAction(w, gr);
    expect(gr.activeSlot).toBe('holster');
    gr.x = p.x + 15 * TS;
    brain.maintainLauncher(null, true);
    finishAction(w, gr);
    expect(gr.activeSlot).toBe('secondary');
    // зарядов нет совсем — пистолет
    tube.chamber = null;
    for (const grid of gr.equipment.slots.backpack?.grids ?? []) grid.items = grid.items.filter((pl) => !db.get(pl.item.id).ammo?.rocket);
    brain.maintainLauncher(null, true);
    finishAction(w, gr);
    expect(gr.activeSlot).toBe('holster');
  });

  it('РПГ: себя под взрыв не ставит; спиной к стене или свой на линии — отходит туда, откуда можно бить', () => {
    const { w, d, sq } = benOnRange('rpg_self');
    const gr = member(sq, 'grenadier');
    const a = member(sq, 'assault');
    for (const o of [...sq.members, sq.commander!]) if (o !== gr && o !== a) o.alive = false;
    a.x = -9999;
    const g = w.grid;
    gr.equipment.slots.secondary!.chamber = 'a_pzf3';
    type P = { x: number; y: number };
    const brain = d.brains.get(gr.id) as unknown as { rpgCheck(from: P, at: P): string; findRpgSpot(at: P): P | null };
    const p = w.player;
    const at = (tx: number): P => ({ x: g.tileCenter(tx), y: p.y });
    expect(brain.rpgCheck(at(43), p)).toBe('ok');
    expect(brain.rpgCheck(at(32), p)).toBe('close');
    // спиной к стене Тира (x = 49) — струя отразится
    expect(g.isSolid(49, g.toTile(p.y))).toBe(true);
    expect(brain.rpgCheck(at(48), p)).toBe('wall');
    gr.x = g.tileCenter(48);
    gr.y = p.y;
    const s = brain.findRpgSpot(p);
    expect(s).not.toBeNull();
    expect(brain.rpgCheck(s!, p)).toBe('ok');
    // свой на линии огня — тоже отойти
    a.x = g.tileCenter(38);
    a.y = p.y;
    w.spatial.rebuild(w.characters.filter((c) => c.alive));
    expect(brain.rpgCheck(at(43), p)).toBe('friend');
    gr.x = g.tileCenter(43);
    const s2 = brain.findRpgSpot(p);
    expect(s2).not.toBeNull();
    expect(brain.rpgCheck(s2!, p)).toBe('ok');
  });

  it('кончились патроны: на виду — не снаряжает, за укрытием — снаряжает магазины из россыпи и берёт автомат', () => {
    const { w, d, sq } = benOnRange('rearm');
    const a = member(sq, 'assault');
    const gun = a.equipment.slots.primary!;
    const cal = db.get(gun.id).weapon!.caliber;
    for (const it of [gun.mag!, ...allItems(a.equipment)]) if (db.get(it.id).magazine) it.ammo = [];
    gun.chamber = null;
    expect(allItems(a.equipment).some((it) => db.get(it.id).ammo?.caliber === cal)).toBe(true);
    a.activeSlot = 'melee';
    const brain = d.brains.get(a.id) as unknown as { upkeepWeapon(visible: boolean): void; lastKnown: { x: number; y: number } | null };
    // противник в 6 м и на виду — магазины не снаряжает
    const p = w.player;
    a.x = p.x + 6 * TS;
    a.y = p.y;
    brain.lastKnown = { x: p.x, y: p.y };
    brain.upkeepWeapon(true);
    expect(a.action).toBeNull();
    const slotOf = (c: Character): string => c.activeSlot;
    for (let k = 0; k < 6 && slotOf(a) !== 'primary'; k++) {
      brain.upkeepWeapon(false);
      finishAction(w, a);
    }
    expect(a.activeSlot).toBe('primary');
    brain.upkeepWeapon(false);
    finishAction(w, a);
    expect(roundsAvailable(gun)).toBeGreaterThan(0);
  });

  it('автоматический огонь — очередями по 2–6 выстрелов с паузами, ошибка прицела пересчитывается', () => {
    const { w, d, sq } = benOnRange('auto_burst');
    const s = member(sq, 'support');
    for (const o of [...sq.members, sq.commander!]) if (o !== s) o.alive = false;
    const brain = d.brains.get(s.id) as unknown as { shoot(dt: number, t: Character, v: boolean, m: boolean, dT: number): void; aimOffset: number };
    // мозг ведём вручную: только стрельба по видимой цели
    d.brains.clear();
    const p = w.player;
    w.godMode = true;
    s.x = p.x + 15 * TS;
    s.y = p.y;
    s.facing = Math.PI;
    expect(s.activeWeapon?.fireMode).toBe('auto');
    const rt = w.combat.runtime(s);
    const offsets = new Set<number>();
    let run = 0;
    let maxRun = 0;
    let gaps = 0;
    let idle = 0;
    let last = rt.shots;
    for (let i = 0; i < 60 * 4; i++) {
      // как в мозгах: намерения сбрасываются каждый кадр
      s.intent.fire = false;
      s.intent.firePressed = false;
      s.intent.aim = false;
      brain.shoot(1 / 60, p, true, false, 15);
      offsets.add(brain.aimOffset);
      w.update(1 / 60);
      const fired = rt.shots - last;
      last = rt.shots;
      if (fired > 0) {
        if (idle >= 6) {
          gaps++;
          run = 0;
        }
        run += fired;
        maxRun = Math.max(maxRun, run);
        idle = 0;
      } else idle++;
    }
    expect(rt.shots).toBeGreaterThan(6);
    expect(maxRun).toBeLessThanOrEqual(7);
    expect(gaps).toBeGreaterThanOrEqual(2);
    expect(offsets.size).toBeGreaterThan(2);
  });

  it('штурм ждёт, пока взорвётся своя осколочная там, куда идёт', () => {
    const { w, d, sq } = benOnRange('frag_wait');
    const b = member(sq, 'breacher');
    const thrower = member(sq, 'support');
    const brain = d.brains.get(b.id) as unknown as { friendlyFragNear(p: { x: number; y: number }, tiles: number): boolean };
    const P = { x: w.player.x, y: w.player.y };
    expect(brain.friendlyFragNear(P, 10)).toBe(false);
    // приказ бросить — уже «вот-вот»
    sq.give(thrower, { kind: 'grenade', grenade: 'frag', at: P, until: sq.now + 8 });
    expect(brain.friendlyFragNear(P, 10)).toBe(true);
    expect(brain.friendlyFragNear({ x: P.x + 14 * TS, y: P.y }, 10)).toBe(false);
  });

  it('сильное кровотечение — лечится, даже если противник на виду; лёгкая царапина — сперва бой', () => {
    const { w, d, sq } = benOnRange('heal');
    const a = member(sq, 'assault');
    const brain = d.brains.get(a.id) as unknown as { target: Character | null; targetSeenAt: number; shouldHeal(): boolean };
    brain.target = w.player;
    brain.targetSeenAt = w.time;
    a.health.parts.leftArm.hp -= 10;
    a.health.parts.leftArm.lightBleed = true;
    expect(brain.shouldHeal()).toBe(false);
    a.health.parts.thorax.heavyBleed = true;
    expect(brain.shouldHeal()).toBe(true);
  });
});
