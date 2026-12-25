/**
 * Появление босса со свитой по конфигу (data/ai/bosses.json) и объектам карты (boss_zone, boss_point).
 * Шанс — spawnChance (через сидированный ГСЧ рейда), задержка — spawnDelaySec. Точка спавна — одна
 * из boss_point kind=spawn, не в прямой видимости игрока. Босс: множитель HP, щит, медленный шаг,
 * ограниченный поворот, громкие шаги; гарантированный лут кладётся в его снаряжение.
 */
import { items } from '../../../config/GameData';
import type { Rng } from '../../../core/Rng';
import { createShield } from '../../combat/Shield';
import { autoPlace, characterGrids } from '../../inventory/Equipment';
import { createItem, type ItemInstance } from '../../inventory/Item';
import type { Character } from '../../raid/Character';
import type { RaidWorld } from '../../raid/RaidWorld';
import { lineOfSight } from '../../world/Raycast';
import type { PxRect } from '../../world/TiledLoader';
import { AI_CFG } from '../AiConfig';
import { generateLoadout } from '../Loadouts';
import type { BossConfig } from './BossConfig';
import { BossSquad, type Pt } from './BossSquad';
import { DirectorBrain } from './DirectorBrain';
import { GuardBrain } from './GuardBrain';
import { Territory } from './Territory';
import { rollGatedLoot } from '../../raid/QuestHooks';

type Brains = Map<string, { update(dt: number): void }>;

/** Прямоугольник, охватывающий зону (для штатных функций ИИ, которым нужен один прямоугольник). */
function bbox(rects: PxRect[]): PxRect {
  const x0 = Math.min(...rects.map((r) => r.x));
  const y0 = Math.min(...rects.map((r) => r.y));
  const x1 = Math.max(...rects.map((r) => r.x + r.w));
  const y1 = Math.max(...rects.map((r) => r.y + r.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Точка спавна не в прямой видимости игрока (и не вплотную к нему). */
export function pickBossSpawn(w: RaidWorld, cfg: BossConfig, rng: Rng): Pt | null {
  const pts = w.map.bossPoints.filter((p) => p.boss === cfg.id && p.kind === 'spawn');
  if (!pts.length) return null;
  const g = w.grid;
  const p = w.player;
  const hidden = pts.filter((s) => Math.hypot(s.x - p.x, s.y - p.y) > 25 * g.tileSize && !lineOfSight(g, p.x, p.y, s.x, s.y, (x, y) => g.blocksVisionHard(x, y)));
  return rng.pick(hidden.length ? hidden : pts);
}

function nearWalkable(w: RaidWorld, x: number, y: number, rng: Rng, allow: (tx: number, ty: number) => boolean): Pt {
  const g = w.grid;
  const tx = g.toTile(x);
  const ty = g.toTile(y);
  if (!g.isSolid(tx, ty) && allow(tx, ty)) return { x: g.tileCenter(tx), y: g.tileCenter(ty) };
  for (let r = 1; r <= 4; r++) {
    const spot = g.findWalkableIn(tx - r, ty - r, r * 2 + 1, r * 2 + 1, () => rng.next(), 20);
    if (spot && allow(spot.tx, spot.ty)) return { x: g.tileCenter(spot.tx), y: g.tileCenter(spot.ty) };
  }
  return { x, y };
}

function placeOrDrop(ch: Character, it: ItemInstance): void {
  const reg = items();
  const grids = characterGrids(ch.equipment).map((r) => ({ grid: r.grid, owner: r.owner }));
  if (autoPlace(reg, grids, it)) return;
  // не влезло — выпадет рядом с телом при смерти
  const drops = (ch.tags.deathDrops as ItemInstance[] | undefined) ?? [];
  drops.push(it);
  ch.tags.deathDrops = drops;
}

let squadSeq = 0;

/**
 * Создать группу. at — точка появления (по умолчанию — точка спавна из карты; отладка задаёт свою).
 * Возвращает null, если на карте нет зоны босса.
 */
export function spawnBossSquad(w: RaidWorld, cfg: BossConfig, rng: Rng, brains: Brains, at?: Pt): BossSquad | null {
  const ts = w.grid.tileSize;
  let rects = w.map.bossZones[cfg.zone];
  if (!rects?.length) {
    if (!at) {
      console.warn(`Босс ${cfg.id}: на карте ${w.map.id} нет зоны ${cfg.zone}`);
      return null;
    }
    // спавн для проверки (тир): зона — квадрат вокруг точки
    const half = 30 * ts;
    rects = [{ x: Math.max(0, at.x - half), y: Math.max(0, at.y - half), w: half * 2, h: half * 2 }];
  }
  const territory = new Territory(rects, ts);
  const allowAny = () => true;
  const spawnAt = at ?? pickBossSpawn(w, cfg, rng) ?? territory.nearestInside(rects[0].x + rects[0].w / 2, rects[0].y + rects[0].h / 2);
  const pos = nearWalkable(w, spawnAt.x, spawnAt.y, rng, at ? allowAny : territory.filter(0));
  const patrol = w.map.bossPoints.filter((p) => p.boss === cfg.id && p.kind === 'patrol').map((p) => ({ x: p.x, y: p.y }));
  const sp = w.map.bossPoints.find((p) => p.boss === cfg.id && p.kind === 'stronghold');
  const groupId = `${cfg.id}_${++squadSeq}`;
  const squad = new BossSquad(groupId, cfg, territory, patrol.length ? patrol : [pos], sp ? { x: sp.x, y: sp.y, facingDeg: sp.facingDeg } : null, rng.fork(groupId), ts);
  const zoneRect = bbox(rects);
  const reg = items() as Parameters<typeof generateLoadout>[0];

  // --- Босс ---
  const bossProf = AI_CFG.profiles[cfg.profile] ?? AI_CFG.profiles.boss;
  const boss = w.spawnCharacter({ name: cfg.name, faction: 'boss', x: pos.x, y: pos.y, equipment: generateLoadout(reg, cfg.loadout, rng) });
  boss.radius = cfg.radiusMeters * ts;
  boss.speedMult = cfg.moveSpeedMultiplier;
  boss.turnRateDeg = cfg.turnSpeedDegPerSec;
  boss.canSprint = cfg.canSprint;
  boss.stepLoudness = cfg.loudness.stepRadiusMult;
  boss.stepProfile = 'heavy';
  boss.shield = createShield(cfg.shield, ts);
  for (const part of Object.values(boss.health.parts)) {
    part.max = Math.round(part.max * cfg.hpMultiplier);
    part.baseMax = part.max;
    part.hp = part.max;
  }
  boss.activeSlot = boss.equipment.slots.primary ? 'primary' : 'holster';
  Object.assign(boss.tags, { isBoss: true, bossId: cfg.id, squad: groupId, group: groupId, profile: cfg.profile });
  for (const g of cfg.guaranteedLoot) {
    if (!reg.has(g.item) || !rollGatedLoot(g, rng)) continue;
    placeOrDrop(boss, createItem(reg, g.item, { fir: !!g.fir, examined: false }));
  }
  squad.boss = boss;
  brains.set(boss.id, new DirectorBrain(w, boss, bossProf, zoneRect, groupId, squad));

  // --- Свита ---
  const guardProf = AI_CFG.profiles[cfg.guards.profile] ?? AI_CFG.profiles.guard;
  for (let i = 0; i < cfg.guards.count; i++) {
    const f = cfg.guards.formation[i % cfg.guards.formation.length];
    const want = squad.offsetFromBoss(f.back, f.side) ?? pos;
    const gp = nearWalkable(w, want.x, want.y, rng, at ? allowAny : territory.filter(cfg.guards.leashOverflowTiles));
    const loadout = rng.weighted(cfg.guards.loadoutPool, (x) => x.w).id;
    const g = w.spawnCharacter({ name: cfg.guardName, faction: 'guard', x: gp.x, y: gp.y, equipment: generateLoadout(reg, loadout, rng), facing: boss.facing });
    Object.assign(g.tags, { leader: boss.id, bossGuard: cfg.id, squad: groupId, group: groupId, profile: cfg.guards.profile });
    // эксклюзивные предметы свиты (механизм готов, список в конфиге пока пуст)
    for (const u of cfg.guards.uniqueItems) if (reg.has(u.id) && rng.chance(u.chance)) placeOrDrop(g, createItem(reg, u.id, { fir: false }));
    squad.guards.push(g);
    brains.set(g.id, new GuardBrain(w, g, guardProf, zoneRect, groupId, squad, i));
  }
  return squad;
}
