/**
 * Появление Бена с отрядом по конфигу (data/ai/bosses.json, brain: "ben") и объектам карты:
 * boss_zone (зона-поводок), boss_point kind=spawn (id из spawnPoints), kind=patrol (маршруты
 * route по порядку order). Точка спавна — не в прямой видимости игрока.
 *
 * Бен: HP × hpMultiplier, встроенный ПНВ (не предмет — не лутается, свечение гаснет со смертью),
 * тихий шаг; гарантированный лут и таблица ценностей (lootTable) — в снаряжение.
 * Свита: снаряжение из лоадаутов, ПНВ — обычный предмет (squadNvg.lootable; иначе — встроенный),
 * гранатомётчику — заряды в рюкзак (rockets). panzerfaustLootable=false — гранатомёт и заряды
 * исчезают со смертью гранатомётчика.
 */
import { items } from '../../../config/GameData';
import type { Rng } from '../../../core/Rng';
import { allItems, autoPlace, characterGrids, findLocation, detach } from '../../inventory/Equipment';
import { createItem, type ItemInstance } from '../../inventory/Item';
import type { Character } from '../../raid/Character';
import type { RaidWorld } from '../../raid/RaidWorld';
import { rollTable } from '../../raid/LootSpawner';
import { lineOfSight } from '../../world/Raycast';
import type { PxRect } from '../../world/TiledLoader';
import { AI_CFG } from '../AiConfig';
import { generateLoadout } from '../Loadouts';
import { Pathfinder } from '../Pathfinding';
import type { BenConfig } from '../boss/BossConfig';
import { Territory } from '../boss/Territory';
import { BenBrain } from './BenBrain';
import type { Pt } from './SquadGeometry';
import { SquadSoldierBrain } from './SquadSoldierBrain';
import { TacticalSquad } from './TacticalSquad';
import { rollGatedLoot } from '../../raid/QuestHooks';

type Brains = Map<string, { update(dt: number): void }>;

/** Цвет из строки #rrggbb (без движка — логика тестируется отдельно). */
export function hexColor(s: string): number {
  const v = parseInt(s.replace('#', ''), 16);
  return Number.isFinite(v) ? v : 0xffffff;
}

function bbox(rects: PxRect[]): PxRect {
  const x0 = Math.min(...rects.map((r) => r.x));
  const y0 = Math.min(...rects.map((r) => r.y));
  const x1 = Math.max(...rects.map((r) => r.x + r.w));
  const y1 = Math.max(...rects.map((r) => r.y + r.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function placeOrDrop(ch: Character, it: ItemInstance): void {
  const reg = items();
  if (autoPlace(reg, characterGrids(ch.equipment).map((r) => ({ grid: r.grid, owner: r.owner })), it)) return;
  const drops = (ch.tags.deathDrops as ItemInstance[] | undefined) ?? [];
  drops.push(it);
  ch.tags.deathDrops = drops;
}

/** Маршруты патруля из карты: по конфигу patrolRoutes, точки каждого — по порядку. */
export function benRoutes(w: RaidWorld, cfg: BenConfig): Pt[][] {
  const pts = w.map.bossPoints.filter((p) => p.boss === cfg.id && p.kind === 'patrol');
  const ids = cfg.patrolRoutes.length ? cfg.patrolRoutes : [...new Set(pts.map((p) => p.route))];
  return ids.map((r) => pts.filter((p) => p.route === r).sort((a, b) => a.order - b.order).map((p) => ({ x: p.x, y: p.y }))).filter((r) => r.length > 0);
}

/** Точка спавна из списка spawnPoints, не в прямой видимости игрока и не вплотную к нему. */
export function pickBenSpawn(w: RaidWorld, cfg: BenConfig, rng: Rng): Pt | null {
  const all = w.map.bossPoints.filter((p) => p.boss === cfg.id && p.kind === 'spawn');
  const pts = cfg.spawnPoints.length ? all.filter((p) => cfg.spawnPoints.includes(p.id)) : all;
  const pool = pts.length ? pts : all;
  if (!pool.length) return null;
  const g = w.grid;
  const p = w.player;
  const hidden = pool.filter((s) => Math.hypot(s.x - p.x, s.y - p.y) > 25 * g.tileSize && !lineOfSight(g, p.x, p.y, s.x, s.y, (x, y) => g.blocksVisionHard(x, y)));
  return rng.pick(hidden.length ? hidden : pool);
}

function nearWalkable(w: RaidWorld, x: number, y: number, rng: Rng, allow: (tx: number, ty: number) => boolean): Pt {
  const g = w.grid;
  const tx = g.toTile(x);
  const ty = g.toTile(y);
  if (!g.isSolid(tx, ty) && allow(tx, ty)) return { x: g.tileCenter(tx), y: g.tileCenter(ty) };
  for (let r = 1; r <= 5; r++) {
    const s = g.findWalkableIn(tx - r, ty - r, r * 2 + 1, r * 2 + 1, () => rng.next(), 25);
    if (s && allow(s.tx, s.ty)) return { x: g.tileCenter(s.tx), y: g.tileCenter(s.ty) };
  }
  return { x, y };
}

/** Основное оружие — в автоматический режим, если есть (очереди, подавление). */
function preferAuto(ch: Character): void {
  for (const s of ['primary', 'secondary'] as const) {
    const it = ch.equipment.slots[s];
    const modes = it ? items().get(it.id).weapon?.fireModes : undefined;
    if (it && modes?.includes('auto')) it.fireMode = 'auto';
  }
}

/**
 * Создать Бена с отрядом. at — точка появления (по умолчанию — из карты; отладка задаёт свою:
 * если на карте нет зоны Бункера, зоной становится квадрат вокруг точки).
 */
export function spawnBenSquad(w: RaidWorld, cfg: BenConfig, rng: Rng, brains: Brains, at?: Pt): TacticalSquad | null {
  const ts = w.grid.tileSize;
  let rects = w.map.bossZones[cfg.zone];
  if (!rects?.length) {
    if (!at) {
      console.warn(`Босс ${cfg.id}: на карте ${w.map.id} нет зоны ${cfg.zone}`);
      return null;
    }
    const half = 30 * ts;
    rects = [{ x: Math.max(0, at.x - half), y: Math.max(0, at.y - half), w: half * 2, h: half * 2 }];
  }
  const territory = new Territory(rects, ts);
  const allow = territory.filter(cfg.leashOverflowTiles);
  const spawnAt = at ?? pickBenSpawn(w, cfg, rng) ?? territory.nearestInside(rects[0].x + rects[0].w / 2, rects[0].y + rects[0].h / 2);
  const pos = nearWalkable(w, spawnAt.x, spawnAt.y, rng, at ? () => true : allow);
  let routes = benRoutes(w, cfg);
  if (!routes.length) routes = [[pos]];
  const squad = new TacticalSquad(w, cfg, territory, routes, rng.fork('squad'), new Pathfinder(w.grid));
  const groupId = squad.id;
  const zoneRect = bbox(rects);
  const reg = items() as Parameters<typeof generateLoadout>[0];

  // --- Бен ---
  const benProf = AI_CFG.profiles[cfg.profile] ?? AI_CFG.profiles.boss;
  const ben = w.spawnCharacter({ name: cfg.name, faction: 'boss', x: pos.x, y: pos.y, equipment: generateLoadout(reg, cfg.loadout, rng) });
  ben.radius = cfg.radiusMeters * ts;
  for (const part of Object.values(ben.health.parts)) {
    part.max = Math.round(part.max * cfg.hpMultiplier);
    part.baseMax = part.max;
    part.hp = part.max;
  }
  ben.stepLoudness = cfg.ben.walkStepLoudness;
  // ПНВ Бена — часть модели (не предмет); если в конфиге разрешён лут — обычный предмет в слоте
  if (cfg.ben.nvg.lootable && reg.has('nvg_sova')) ben.equipment.slots.face = createItem(reg, 'nvg_sova');
  else ben.builtinNvg = true;
  ben.nvgOn = true;
  ben.nvgGlow = { color: hexColor(cfg.ben.nvg.glowColor), intensity: cfg.ben.nvg.glowIntensity };
  preferAuto(ben);
  ben.activeSlot = ben.equipment.slots.primary ? 'primary' : 'holster';
  Object.assign(ben.tags, { isBoss: true, bossId: cfg.id, squad: groupId, group: groupId, profile: cfg.profile });
  for (const g of cfg.guaranteedLoot) if (reg.has(g.item) && rollGatedLoot(g, rng)) placeOrDrop(ben, createItem(reg, g.item, { fir: !!g.fir, examined: false }));
  if (cfg.lootTable) for (const it of rollTable(reg, cfg.lootTable, rng, { fir: false })) placeOrDrop(ben, it);
  for (const u of cfg.uniqueItems) if (reg.has(u.id) && rng.chance(u.chance)) placeOrDrop(ben, createItem(reg, u.id, { fir: false }));
  brains.set(ben.id, new BenBrain(w, ben, benProf, zoneRect, groupId, squad));

  // --- Штурмовой отряд ---
  const dir = routes[0].length > 1 ? Math.atan2(routes[0][0].y - pos.y, routes[0][0].x - pos.x) : rng.range(-Math.PI, Math.PI);
  cfg.squad.forEach((s, i) => {
    const prof = AI_CFG.profiles[s.profile] ?? AI_CFG.profiles.guard;
    const k = cfg.marchOrder.indexOf(s.role) - cfg.marchOrder.indexOf('commander');
    const want = { x: pos.x + Math.cos(dir) * k * cfg.formation.spacingMeters * ts, y: pos.y + Math.sin(dir) * k * cfg.formation.spacingMeters * ts };
    const p = nearWalkable(w, want.x, want.y, rng, at ? () => true : allow);
    const ch = w.spawnCharacter({ name: s.name, faction: 'guard', x: p.x, y: p.y, equipment: generateLoadout(reg, s.loadout, rng), facing: dir });
    ch.stepLoudness = cfg.squadStepLoudness;
    if (!cfg.squadNvg.lootable) {
      // ПНВ свиты не лутается: убираем предмет, прибор становится встроенным
      if (ch.equipment.slots.face && items().get(ch.equipment.slots.face.id).category === 'nvg') ch.equipment.slots.face = null;
      ch.builtinNvg = true;
    }
    ch.nvgOn = true;
    ch.nvgGlow = { color: hexColor(cfg.squadNvg.glowColor), intensity: cfg.squadNvg.glowIntensity };
    if (s.rockets) {
      const bp = ch.equipment.slots.backpack;
      const target = bp?.grids ? bp.grids.map((g) => ({ grid: g, owner: bp })) : characterGrids(ch.equipment).map((r) => ({ grid: r.grid, owner: r.owner }));
      const rocketId = items()
        .all()
        .find((d) => d.ammo?.rocket)?.id;
      if (rocketId) for (let n = 0; n < s.rockets; n++) if (!autoPlace(reg, target, createItem(reg, rocketId))) placeOrDrop(ch, createItem(reg, rocketId));
    }
    preferAuto(ch);
    ch.activeSlot = ch.equipment.slots.primary ? 'primary' : ch.equipment.slots.holster ? 'holster' : 'melee';
    Object.assign(ch.tags, { bossGuard: cfg.id, squad: groupId, group: groupId, profile: s.profile, squadIndex: i });
    const brain = new SquadSoldierBrain(w, ch, prof, zoneRect, groupId, squad, s.role);
    squad.addMember(ch, s.role, brain);
    brains.set(ch.id, brain);
  });

  // гранатомёт и заряды не выпадают, если так настроено (баланс)
  if (!cfg.panzerfaustLootable) {
    w.deathListeners.push((victim) => {
      if (!squad.isMember(victim)) return;
      for (const it of allItems(victim.equipment)) {
        const def = items().get(it.id);
        if (!def.weapon?.launcher && !def.ammo?.rocket) continue;
        const loc = findLocation(victim.equipment, it);
        if (loc) detach(victim.equipment, loc, it);
      }
    });
  }
  return squad;
}
