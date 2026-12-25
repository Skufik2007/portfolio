/**
 * Разбор карт в формате Tiled JSON (.tmj) в модель WorldGrid + списки объектов.
 * Свойства тайлов (surface/material/vegetation) берутся из встроенного тайлсета,
 * поэтому карту можно дорабатывать в Tiled без правок кода.
 */
import { WorldGrid, VEG_BUSH, type MaterialDef, type SurfaceDef } from './WorldGrid';

export interface PxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type ExtractKind = 'always' | 'random' | 'paid' | 'condition' | 'timed';

export interface ExtractDef {
  id: string;
  name: string;
  rect: PxRect;
  kind: ExtractKind;
  chance: number;
  cost: number;
  currency: string;
  condition: '' | 'no_backpack' | 'power' | 'flare';
  switchId: string;
  leaveMinute: number;
  groups: string[];
  exitTime: number;
}

export interface SpawnPoint {
  x: number;
  y: number;
  group: string;
}

export interface ContainerSpawn {
  id: string;
  tx: number;
  ty: number;
  table: string;
  name: string;
}

export interface LootSpotDef {
  id: string;
  tx: number;
  ty: number;
  table: string;
}

export interface AiZoneDef {
  name: string;
  rect: PxRect;
  faction: string;
  count: number;
  boss: string;
  /** Отображаемое имя босса (из Tiled). */
  bossName: string;
  loadout: string;
}

export interface AiWaveDef extends AiZoneDef {
  time: number;
}

export interface QuestZoneDef {
  id: string;
  name: string;
  rect: PxRect;
}

export interface QuestItemSpawn {
  tx: number;
  ty: number;
  item: string;
  name: string;
  /** Появляется только в ночном рейде. */
  night?: boolean;
}

export interface SwitchDef {
  id: string;
  name: string;
  tx: number;
  ty: number;
}

/** Точка босса из карты: спавн, патруль, укреплённая точка («крепость»). */
export interface BossPointDef {
  boss: string;
  kind: 'spawn' | 'patrol' | 'stronghold';
  x: number;
  y: number;
  /** Куда смотреть на точке (градусы; для крепости — на вход). */
  facingDeg: number | null;
  /** Имя точки (например, ben_spawn_1) — на него ссылается конфиг босса. */
  id: string;
  /** Маршрут патруля (точки одного маршрута обходятся по порядку order). */
  route: string;
  order: number;
}

export interface ParsedMap {
  id: string;
  name: string;
  raidMinutes: number;
  /** Все свойства карты из Tiled (alwaysNight, pmcMin/pmcMax и т.п.). */
  props: Record<string, string | number | boolean>;
  grid: WorldGrid;
  extracts: ExtractDef[];
  spawns: SpawnPoint[];
  containers: ContainerSpawn[];
  lootSpots: LootSpotDef[];
  aiZones: AiZoneDef[];
  aiWaves: AiWaveDef[];
  questZones: QuestZoneDef[];
  questItems: QuestItemSpawn[];
  switches: SwitchDef[];
  /** Зоны обитания боссов: id → прямоугольники (объекты boss_zone). */
  bossZones: Record<string, PxRect[]>;
  bossPoints: BossPointDef[];
}

interface TiledProp {
  name: string;
  value: string | number | boolean;
}
interface TiledObject {
  id: number;
  name: string;
  type?: string;
  class?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  properties?: TiledProp[];
}
interface TiledLayer {
  name: string;
  type: string;
  data?: number[];
  objects?: TiledObject[];
}
interface TiledTileset {
  firstgid: number;
  tiles?: Array<{ id: number; properties?: TiledProp[] }>;
}
export interface TiledMapJson {
  width: number;
  height: number;
  tilewidth: number;
  properties?: TiledProp[];
  layers: TiledLayer[];
  tilesets: TiledTileset[];
}

const GID_MASK = 0x1fffffff;

function props(list: TiledProp[] | undefined): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const p of list ?? []) out[p.name] = p.value;
  return out;
}

export interface LoadOptions {
  materials: Record<string, Omit<MaterialDef, 'id'>>;
  surfaces: Record<string, Omit<SurfaceDef, 'id'>>;
  /** Таблицы лута, контейнеры которых непроходимы. */
  solidContainerTables?: Set<string>;
}

export function parseTiledMap(json: TiledMapJson, opts: LoadOptions): ParsedMap {
  const materials: MaterialDef[] = Object.entries(opts.materials).map(([id, m]) => ({ id, ...m }));
  const surfaces: SurfaceDef[] = Object.entries(opts.surfaces).map(([id, s]) => ({ id, ...s }));
  const grid = new WorldGrid(json.width, json.height, json.tilewidth, materials, surfaces);
  const mapProps = props(json.properties);

  // gid -> свойства тайла
  const tileProps = new Map<number, Record<string, string | number | boolean>>();
  for (const ts of json.tilesets) for (const t of ts.tiles ?? []) tileProps.set(ts.firstgid + t.id, props(t.properties));

  const layer = (name: string) => json.layers.find((l) => l.name === name);
  const floor = layer('floor')?.data;
  const walls = layer('walls')?.data;
  const veg = layer('vegetation')?.data;
  if (!floor || !walls) throw new Error('Карта должна содержать слои floor и walls');

  const defaultSurface = grid.surfaceIndex('concrete');
  for (let i = 0; i < floor.length; i++) {
    const gid = floor[i] & GID_MASK;
    const p = gid ? tileProps.get(gid) : undefined;
    grid.surface[i] = p?.surface ? grid.surfaceIndex(String(p.surface)) : defaultSurface;
    const wg = walls[i] & GID_MASK;
    if (wg) {
      const wp = tileProps.get(wg);
      const mat = wp?.material ? String(wp.material) : 'concrete';
      grid.wall[i] = grid.materialIndex(mat) + 1;
    }
    if (veg) {
      const vg = veg[i] & GID_MASK;
      if (vg && tileProps.get(vg)?.vegetation === 'bush') grid.veg[i] = VEG_BUSH;
    }
  }

  const result: ParsedMap = {
    id: String(mapProps.id ?? 'map'),
    name: String(mapProps.name ?? 'Карта'),
    raidMinutes: Number(mapProps.raidMinutes ?? 40),
    props: mapProps,
    grid,
    extracts: [],
    spawns: [],
    containers: [],
    lootSpots: [],
    aiZones: [],
    aiWaves: [],
    questZones: [],
    questItems: [],
    switches: [],
    bossZones: {},
    bossPoints: [],
  };

  const ts = json.tilewidth;
  const objects = layer('objects')?.objects ?? [];
  const doorObjs: TiledObject[] = [];
  for (const o of objects) {
    const type = o.type ?? o.class ?? '';
    const p = props(o.properties);
    const tx = Math.floor((o.x + 1) / ts);
    const ty = Math.floor((o.y + 1) / ts);
    const rect: PxRect = { x: o.x, y: o.y, w: o.width, h: o.height };
    switch (type) {
      case 'door':
        doorObjs.push(o);
        break;
      case 'container': {
        const table = String(p.table ?? 'jacket');
        result.containers.push({ id: `c${o.id}`, tx, ty, table, name: o.name });
        if (opts.solidContainerTables?.has(table)) grid.blocker[grid.idx(tx, ty)] = 1;
        break;
      }
      case 'loot_spot':
        result.lootSpots.push({ id: `l${o.id}`, tx, ty, table: String(p.table ?? 'loose_common') });
        break;
      case 'player_spawn':
        result.spawns.push({ x: o.x + ts / 2, y: o.y + ts / 2, group: String(p.group ?? 'any') });
        break;
      case 'extract':
        result.extracts.push({
          id: `x${o.id}`,
          name: o.name || `Эвакуация ${o.id}`,
          rect,
          kind: (p.kind as ExtractKind) ?? 'always',
          chance: Number(p.chance ?? 1),
          cost: Number(p.cost ?? 0),
          currency: String(p.currency ?? 'money_k'),
          condition: (String(p.condition ?? '') as ExtractDef['condition']) || '',
          switchId: String(p.switchId ?? ''),
          leaveMinute: Number(p.leaveMinute ?? 0),
          groups: String(p.groups ?? '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          exitTime: Number(p.exitTime ?? 8),
        });
        break;
      case 'ai_zone':
      case 'ai_wave': {
        const zone: AiZoneDef = {
          name: o.name,
          rect,
          faction: String(p.faction ?? 'wild'),
          count: Number(p.count ?? 1),
          boss: String(p.boss ?? ''),
          bossName: String(p.bossName ?? ''),
          loadout: String(p.loadout ?? ''),
        };
        if (type === 'ai_wave') result.aiWaves.push({ ...zone, time: Number(p.time ?? 600) });
        else result.aiZones.push(zone);
        break;
      }
      case 'quest_zone':
        result.questZones.push({ id: String(p.id ?? `qz${o.id}`), name: o.name, rect });
        break;
      case 'quest_item':
        result.questItems.push({ tx, ty, item: String(p.item), name: o.name, night: p.night === true || p.night === 'true' });
        break;
      case 'switch':
        result.switches.push({ id: String(p.id ?? `sw${o.id}`), name: o.name, tx, ty });
        break;
      case 'boss_zone': {
        const id = String(p.id ?? o.name);
        (result.bossZones[id] ??= []).push(rect);
        break;
      }
      case 'boss_point':
        result.bossPoints.push({
          boss: String(p.boss ?? ''),
          kind: (String(p.kind ?? 'patrol') as BossPointDef['kind']) ?? 'patrol',
          x: o.x + ts / 2,
          y: o.y + ts / 2,
          facingDeg: p.facing !== undefined ? Number(p.facing) : null,
          id: String(p.id ?? ''),
          route: String(p.route ?? ''),
          order: Number(p.order ?? 0),
        });
        break;
      default:
        break;
    }
  }
  // Двери добавляем после стен, чтобы корректно определить ориентацию.
  const woodDoor = materials[grid.materialIndex('door_wood')];
  const metalDoor = materials[grid.materialIndex('door_metal')];
  for (const o of doorObjs) {
    const p = props(o.properties);
    const tx = Math.floor((o.x + 1) / ts);
    const ty = Math.floor((o.y + 1) / ts);
    const key = p.key ? String(p.key) : null;
    grid.addDoor(tx, ty, p.material === 'metal' ? metalDoor : woodDoor, key, o.name);
  }
  return result;
}
