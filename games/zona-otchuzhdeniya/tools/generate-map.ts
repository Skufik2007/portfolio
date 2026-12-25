/**
 * Генератор карт «Мёртвой полосы» в формате Tiled (.tmj) + PNG-тайлсет.
 * Запуск: npm run map
 *
 * Карты детерминированы (фиксированный сид), результат можно открыть и доработать в Tiled.
 * Слои: floor (surface), decor, walls (material), vegetation (кусты), objects (двери, контейнеры,
 * спавны, эвакуации, зоны ИИ, квестовые зоны).
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tilesData from '../src/data/tiles.json';
import { Rng } from '../src/core/Rng';
import { MapBuilder, makeNoise } from './mapBuilder';
import { paintTileset, type TileSpec } from './tilePainter';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'maps');
const tiles = tilesData.tiles as TileSpec[];
const COLUMNS = tilesData.columns;

type Side = 'N' | 'S' | 'E' | 'W';

interface HouseOpts {
  wall?: string;
  floor?: string;
  doorMaterial?: 'wood' | 'metal';
  key?: string;
  partition?: boolean;
  loot?: string[];
  name?: string;
}

/** Типовой дом: две комнаты, дверь, окна, контейнеры по углам. */
function house(m: MapBuilder, x: number, y: number, w: number, h: number, side: Side, o: HouseOpts = {}): void {
  const wall = o.wall ?? 'wall_wood';
  m.room(x, y, w, h, wall, o.floor ?? 'wood_floor');
  let dx = x + Math.floor(w / 2) - 1;
  let dy = y + h - 1;
  if (side === 'N') dy = y;
  if (side === 'W' || side === 'E') {
    dx = side === 'W' ? x : x + w - 1;
    dy = y + Math.floor(h / 2);
  }
  const px = x + Math.floor(w * 0.6);
  const partition = (o.partition ?? true) && w >= 9;
  // Окна
  const winX = [x + 2, x + w - 3].filter((wx) => wx !== dx && wx !== px);
  for (const wx of winX) {
    if (side !== 'N') m.windowAt(wx, y);
    if (side !== 'S') m.windowAt(wx, y + h - 1);
  }
  if (h >= 7) {
    if (side !== 'W') m.windowAt(x, y + 2);
    if (side !== 'E') m.windowAt(x + w - 1, y + h - 3);
  }
  m.door(dx, dy, { material: o.doorMaterial ?? 'wood', key: o.key });
  if (partition) {
    m.vline(px, y + 1, y + h - 2, wall);
    const py = y + 1 + Math.floor((h - 2) / 2);
    m.door(px, py, { material: 'wood' });
  }
  const loot = o.loot ?? [];
  const spots: Array<[number, number]> = partition
    ? [
        [x + 1, y + 1],
        [px + 1, y + h - 2],
        [px - 1, y + h - 2],
        [x + w - 2, y + 1],
        [x + 1, y + h - 2],
      ]
    : [
        [x + 1, y + 1],
        [x + w - 2, y + h - 2],
        [x + w - 2, y + 1],
        [x + 1, y + h - 2],
      ];
  loot.forEach((table, i) => {
    const s = spots[i % spots.length];
    if (table.startsWith('loose')) m.lootSpot(s[0], s[1], table);
    else m.container(s[0], s[1], table);
  });
}

/** Транспортный контейнер/вагон: прямоугольник стен с проёмами. */
function box(m: MapBuilder, x: number, y: number, w: number, h: number, key: string, gaps: Array<[number, number]>): void {
  m.outline(x, y, w, h, key);
  m.fillFloor(x + 1, y + 1, w - 2, h - 2, 'metal_floor');
  for (const [gx, gy] of gaps) m.opening(gx, gy);
  m.reserve(x, y, w, h, 1);
}

function scatterVegetation(m: MapBuilder, region: { x1: number; y1: number; x2: number; y2: number }, treeP: (x: number, y: number) => number, bushP: (x: number, y: number) => number): void {
  for (let y = region.y1; y <= region.y2; y++)
    for (let x = region.x1; x <= region.x2; x++) {
      if (m.isReserved(x, y) || m.hasWall(x, y)) continue;
      const f = m.floor[m.idx(x, y)];
      if (f !== m.g('grass') && f !== m.g('grass_dark') && f !== m.g('dirt')) continue;
      if (m.rng.chance(treeP(x, y))) {
        m.setWall(x, y, 'tree');
        continue;
      }
      if (m.rng.chance(bushP(x, y))) m.setVeg(x, y, m.rng.chance(0.5) ? 'bush' : 'bush2');
      else if (m.rng.chance(0.03)) m.setDecor(x, y, 'grass_tuft');
    }
}

// =====================================================================================
// Основная карта: «Промзона Северная»
// =====================================================================================
function buildZoneNorth(): MapBuilder {
  const W = 200;
  const H = 200;
  const rng = new Rng('zone_north_v1');
  const m = new MapBuilder(W, H, tiles, rng, {
    id: 'zone_north',
    name: 'Промзона «Северная»',
    raidMinutes: 25,
    pmcMin: 2,
    pmcMax: 4,
  });
  const noise = makeNoise('zn_grass', 7);
  const forestNoise = makeNoise('zn_forest', 11);

  // --- Базовый пол: трава с пятнами ---
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) m.setFloor(x, y, noise(x, y) > 0.55 ? 'grass_dark' : 'grass');

  // --- Граница карты: лес по краю (непроходимо) ---
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) if (x < 2 || y < 2 || x >= W - 2 || y >= H - 2) m.setWall(x, y, 'tree');

  // --- Дороги ---
  m.fillFloor(2, 94, W - 4, 5, 'asphalt');
  for (let x = 2; x < W - 2; x++) m.setFloor(x, 96, 'road_line_h');
  m.reserve(2, 93, W - 4, 7);
  m.fillFloor(147, 4, 3, 90, 'dirt'); // деревенская улица N-S
  m.reserve(146, 4, 5, 90);
  m.fillFloor(105, 44, 92, 3, 'dirt'); // поперечная улица
  m.reserve(105, 43, 92, 5);
  m.fillFloor(150, 99, 4, 8, 'asphalt'); // подъезд к заводу
  m.reserve(149, 99, 6, 8);
  m.fillFloor(44, 99, 3, 28, 'dirt'); // подъезд к станции
  m.reserve(43, 99, 5, 28);
  m.path(
    [
      [2, 43],
      [18, 45],
      [34, 52],
      [48, 50],
      [60, 60],
      [74, 72],
      [86, 84],
      [92, 93],
    ],
    2,
    'dirt',
  );

  // ================= ЛЕС (северо-запад) =================
  // Хижина охотника
  m.room(22, 18, 10, 8, 'wall_wood', 'wood_floor', 2);
  m.door(25, 25, { material: 'wood' });
  m.windowAt(24, 18);
  m.windowAt(22, 21);
  m.vline(28, 19, 24, 'wall_wood');
  m.door(28, 21, { material: 'wood', key: 'key_hunter_shed', name: 'Сарай охотника' });
  m.container(23, 19, 'jacket');
  m.container(23, 24, 'ammo_box');
  m.lootSpot(26, 20, 'loose_common');
  m.object('quest_item', 27, 23, 1, 1, { item: 'q_hunter_diary' }, 'Дневник охотника');
  m.container(29, 19, 'weapon_box');
  m.container(30, 24, 'tool_box');
  m.lootSpot(30, 21, 'loose_valuable');
  m.path(
    [
      [25, 26],
      [25, 34],
      [30, 44],
    ],
    2,
    'dirt',
  );

  // Озеро с причалом
  m.circleFloor(56, 24, 10, 'sand', 1.5);
  m.circleFloor(56, 24, 8, 'water', 1.2);
  m.reserve(45, 13, 23, 23);
  m.fillFloor(62, 23, 6, 3, 'wood_floor');
  m.object('extract', 62, 23, 3, 3, { kind: 'random', chance: 0.5, groups: 'east,south', exitTime: 8 }, 'Лодочный причал');

  // Руины вышки (квестовая зона)
  m.room(38, 60, 6, 6, 'wall_concrete', 'concrete_floor', 2);
  m.opening(40, 65);
  m.opening(41, 65);
  m.opening(38, 62);
  m.windowAt(43, 62);
  m.container(39, 61, 'ammo_box');
  m.lootSpot(42, 61, 'loose_common');
  m.hline(36, 38, 67, 'sandbags');
  m.hline(43, 45, 67, 'sandbags');
  m.object('quest_zone', 38, 60, 6, 6, { id: 'qz_tower' }, 'Старая вышка');

  // Упавший вертолёт
  for (const [x, y] of [
    [76, 68],
    [77, 68],
    [78, 68],
    [79, 68],
    [80, 68],
    [78, 67],
    [78, 69],
    [74, 67],
    [82, 69],
  ])
    m.setWall(x, y, 'wreck');
  for (let i = 0; i < 12; i++) m.setDecor(72 + rng.int(0, 12), 64 + rng.int(0, 8), 'debris');
  m.reserve(71, 63, 14, 10);
  m.container(78, 70, 'weapon_box');
  m.container(75, 66, 'med_bag');
  m.lootSpot(81, 66, 'loose_valuable');
  m.object('quest_zone', 71, 63, 14, 10, { id: 'qz_crash' }, 'Место крушения');

  // Лагерь диких в лесу
  m.fillFloor(47, 73, 9, 7, 'dirt');
  m.reserve(46, 72, 11, 9);
  m.setWall(48, 74, 'crate');
  m.setWall(49, 74, 'crate');
  m.setWall(54, 78, 'barrel');
  m.setDecor(51, 76, 'stain_old');
  m.container(53, 74, 'jacket');
  m.container(48, 78, 'fridge');
  m.lootSpot(51, 78, 'loose_common');

  // Схроны (закопанные тайники)
  for (const [x, y] of [
    [12, 70],
    [52, 33],
    [86, 40],
    [30, 86],
    [66, 86],
    [90, 12],
  ]) {
    m.reserve(x - 1, y - 1, 3, 3);
    m.container(x, y, 'stash');
  }
  m.object('extract', 2, 41, 3, 5, { kind: 'always', groups: 'east,south', exitTime: 8 }, 'Лесная дорога');
  m.reserve(2, 40, 5, 7);

  // ================= ДЕРЕВНЯ (северо-восток) =================
  // Церковь
  m.room(108, 6, 14, 20, 'wall_brick', 'concrete_floor', 2);
  m.door(114, 25, { material: 'wood' });
  m.door(115, 25, { material: 'wood' });
  for (const y of [9, 12, 15, 18]) {
    m.windowAt(108, y);
    m.windowAt(121, y);
  }
  m.hline(109, 113, 20, 'wall_brick');
  m.vline(113, 20, 24, 'wall_brick');
  m.door(113, 22, { material: 'metal', key: 'key_church_crypt', name: 'Склеп' });
  m.container(109, 24, 'safe');
  m.lootSpot(110, 21, 'loose_valuable');
  m.container(120, 7, 'jacket');
  m.lootSpot(115, 9, 'loose_common');
  m.setWall(114, 8, 'crate');
  m.setWall(115, 8, 'crate');
  m.object('quest_zone', 109, 7, 12, 12, { id: 'qz_church' }, 'Церковь');

  const houses: Array<[number, number, number, number, Side, string[]]> = [
    [125, 8, 9, 7, 'S', ['jacket', 'fridge', 'loose_common']],
    [136, 8, 9, 7, 'S', ['jacket', 'loose_common', 'med_bag']],
    [108, 30, 9, 8, 'S', ['fridge', 'jacket', 'loose_common']],
    [121, 30, 9, 8, 'S', ['tool_box', 'jacket']],
    [134, 30, 10, 8, 'S', ['jacket', 'fridge', 'loose_common', 'loose_food']],
    [108, 52, 10, 8, 'N', ['jacket', 'loose_common', 'fridge']],
    [122, 52, 9, 8, 'N', ['med_bag', 'jacket']],
    [135, 52, 9, 8, 'N', ['jacket', 'tool_box', 'loose_common']],
    [110, 70, 10, 8, 'N', ['fridge', 'jacket', 'loose_food']],
    [126, 72, 9, 7, 'N', ['jacket', 'loose_common']],
    [153, 8, 9, 7, 'S', ['jacket', 'fridge']],
    [166, 8, 10, 8, 'S', ['tool_box', 'jacket', 'loose_common']],
    [153, 28, 9, 8, 'S', ['jacket', 'fridge', 'loose_common']],
    [181, 28, 10, 8, 'S', ['jacket', 'med_bag', 'loose_food']],
    [153, 70, 9, 7, 'N', ['jacket', 'loose_common']],
    [168, 74, 9, 7, 'N', ['fridge', 'jacket']],
  ];
  for (const [x, y, w, h, side, loot] of houses) house(m, x, y, w, h, side, { loot });

  // Медпункт (заперт)
  house(m, 167, 28, 10, 8, 'S', {
    wall: 'wall_brick',
    floor: 'linoleum',
    doorMaterial: 'metal',
    key: 'key_medpunkt',
    loot: ['med_bag', 'med_bag', 'loose_valuable', 'med_bag'],
  });

  // Сельпо
  m.room(156, 50, 14, 9, 'wall_brick', 'tile_floor', 2);
  m.door(160, 50, { material: 'wood' });
  for (const x of [157, 158, 162, 163, 164]) m.windowAt(x, 50);
  m.vline(165, 51, 57, 'wall_brick');
  m.door(165, 54, { material: 'metal', key: 'key_shop_storage', name: 'Склад сельпо' });
  m.container(157, 51, 'cash_register');
  m.container(164, 57, 'fridge');
  m.container(157, 57, 'fridge');
  m.lootSpot(161, 55, 'loose_food');
  m.container(168, 51, 'safe');
  m.container(168, 57, 'tool_box');
  m.lootSpot(166, 55, 'loose_valuable');

  // Амбар
  m.room(176, 56, 14, 12, 'wall_wood', 'dirt', 2);
  m.opening(176, 61);
  m.opening(176, 62);
  m.fillWall(179, 58, 2, 2, 'crate');
  m.fillWall(185, 63, 2, 3, 'crate');
  m.container(188, 57, 'tool_box');
  m.container(182, 66, 'jacket');
  m.container(177, 57, 'weapon_box');
  m.lootSpot(183, 60, 'loose_common');

  // Поле с сигнальным костром
  m.circleFloor(187, 8, 4, 'sand', 1);
  m.setDecor(187, 8, 'stain_old');
  m.reserve(181, 3, 13, 11);
  m.object('extract', 184, 5, 6, 6, { kind: 'condition', condition: 'flare', groups: 'south,west', exitTime: 10 }, 'Сигнальный костёр');

  // Колодец и заборы
  m.setWall(150, 40, 'rock');
  m.hline(106, 116, 42, 'wall_wood');
  m.hline(120, 131, 42, 'wall_wood');
  m.hline(153, 164, 42, 'wall_wood');
  m.hline(106, 116, 48, 'wall_wood');
  m.hline(173, 190, 48, 'wall_wood');

  // ================= ДОРОГА: блокпост, автобус, «Старый мост» =================
  m.object('extract', 2, 94, 4, 5, { kind: 'paid', cost: 7000, currency: 'money_k', groups: 'north,west,east,south', exitTime: 7 }, 'Блокпост');
  m.vline(7, 91, 93, 'sandbags');
  m.vline(7, 99, 101, 'sandbags');
  m.setWall(8, 92, 'sandbags');
  m.setWall(8, 100, 'sandbags');
  m.object('extract', 48, 99, 7, 3, { kind: 'timed', leaveMinute: 20, groups: 'north,west,east,south', exitTime: 6 }, 'Автобус');
  m.hline(48, 54, 102, 'wall_metal');
  m.object('extract', 193, 94, 5, 5, { kind: 'always', groups: 'west,north,south', exitTime: 8 }, 'Старый мост');
  for (const [x, y] of [
    [30, 95],
    [31, 95],
    [32, 95],
    [120, 97],
    [121, 97],
    [170, 94],
    [171, 94],
    [171, 95],
  ])
    m.setWall(x, y, 'wreck');

  // ================= АЗС =================
  m.fillFloor(60, 99, 43, 23, 'asphalt');
  m.reserve(59, 98, 45, 25);
  m.room(64, 106, 16, 10, 'wall_brick', 'tile_floor', 1);
  m.door(72, 106, { material: 'wood' });
  for (const x of [66, 67, 68, 69, 70, 74, 75, 76, 77, 78]) m.windowAt(x, 106);
  m.hline(65, 78, 111, 'wall_brick');
  m.door(68, 111, { material: 'wood' });
  m.container(65, 107, 'cash_register');
  m.container(78, 107, 'fridge');
  m.container(78, 110, 'fridge');
  m.lootSpot(72, 109, 'loose_food');
  m.lootSpot(66, 110, 'loose_common');
  m.container(78, 114, 'tool_box');
  m.container(65, 114, 'jacket');
  m.container(72, 114, 'med_bag');
  for (const [x, y] of [
    [84, 102],
    [88, 102],
    [92, 102],
    [84, 106],
    [88, 106],
    [92, 106],
  ]) {
    m.setWall(x, y, 'fuel_pump');
    m.setDecor(x + 1, y, 'oil');
  }
  m.room(82, 110, 12, 10, 'wall_metal', 'concrete_floor', 1);
  m.door(87, 110, { material: 'metal', key: 'key_gas_garage', name: 'Гараж АЗС' });
  m.fillWall(86, 114, 3, 2, 'wreck');
  m.container(83, 111, 'tool_box');
  m.container(92, 118, 'weapon_box');
  m.container(83, 118, 'tool_box');
  m.lootSpot(92, 111, 'loose_valuable');
  m.fillWall(96, 110, 3, 7, 'machinery');
  for (let y = 110; y < 117; y++) m.setDecor(95, y, 'hazard');
  m.object('quest_zone', 94, 108, 7, 11, { id: 'qz_fuel_tanks' }, 'Топливные цистерны');

  // ================= Ж/Д УЗЕЛ (юго-запад) =================
  const gravelNoise = makeNoise('zn_gravel', 5);
  for (let y = 124; y < 152; y++)
    for (let x = 2; x < 102; x++) if (!m.hasWall(x, y)) m.setFloor(x, y, gravelNoise(x, y) > 0.4 ? 'gravel' : 'dirt');
  m.reserve(2, 124, 100, 28);
  for (const ry of [128, 134, 140, 146]) {
    for (let x = 2; x < 102; x++) {
      m.setFloor(x, ry, 'rails_h');
      m.setFloor(x, ry - 1, 'gravel');
      m.setFloor(x, ry + 1, 'gravel');
    }
  }
  // Вокзал
  m.room(10, 106, 24, 12, 'wall_brick', 'tile_floor', 1);
  m.door(21, 106, { material: 'wood' });
  m.door(16, 117, { material: 'wood' });
  m.door(22, 117, { material: 'wood' });
  for (const x of [12, 14, 18, 24, 28, 31]) m.windowAt(x, 106);
  for (const x of [12, 19, 29, 31]) m.windowAt(x, 117);
  m.vline(25, 107, 116, 'wall_brick');
  m.door(25, 109, { material: 'metal', key: 'key_station_chief', name: 'Кабинет начальника станции' });
  m.door(25, 114, { material: 'wood' });
  m.hline(26, 32, 111, 'wall_brick');
  m.container(32, 107, 'safe');
  m.container(26, 110, 'computer');
  m.container(32, 110, 'jacket');
  m.object('quest_item', 29, 108, 1, 1, { item: 'q_station_journal' }, 'Журнал станции');
  m.object('switch', 32, 114, 1, 1, { id: 'rail_power' }, 'Рубильник питания дрезины');
  m.container(26, 116, 'tool_box');
  m.container(11, 107, 'jacket');
  m.container(11, 116, 'jacket');
  m.lootSpot(18, 111, 'loose_common');
  m.lootSpot(14, 113, 'loose_food');
  m.fillFloor(8, 118, 34, 6, 'concrete_floor');
  m.reserve(8, 118, 34, 6);
  // Вагоны
  box(m, 20, 126, 12, 4, 'wagon', [
    [25, 126],
    [26, 129],
  ]);
  m.container(21, 127, 'tool_box');
  m.lootSpot(30, 128, 'loose_common');
  box(m, 36, 126, 12, 4, 'wagon', []);
  m.door(41, 129, { material: 'metal' });
  m.container(37, 127, 'ammo_box');
  m.container(46, 128, 'weapon_box');
  box(m, 52, 132, 14, 4, 'wagon', [
    [58, 132],
    [59, 135],
  ]);
  m.lootSpot(53, 133, 'loose_valuable');
  m.object('quest_item', 62, 133, 1, 1, { item: 'q_waybill', night: true }, 'Накладная на спецгруз (ночью)');
  box(m, 70, 132, 12, 4, 'wagon', [[75, 132]]);
  m.container(80, 134, 'ammo_box');
  box(m, 16, 138, 12, 4, 'wagon', [[21, 141]]);
  m.container(17, 139, 'jacket');
  box(m, 40, 144, 14, 4, 'wagon', [[46, 144]]);
  m.container(52, 146, 'tool_box');
  box(m, 62, 144, 12, 4, 'wagon', [[67, 147]]);
  m.lootSpot(63, 145, 'loose_common');
  box(m, 84, 138, 12, 4, 'wagon', [[89, 138]]);
  m.container(94, 140, 'weapon_box');
  m.object('quest_zone', 50, 130, 18, 8, { id: 'qz_wagons' }, 'Грузовые вагоны');
  m.object('extract', 2, 139, 4, 3, { kind: 'condition', condition: 'power', switchId: 'rail_power', groups: 'east,north', exitTime: 8 }, 'Дрезина');

  // Склады
  const whFloor = makeNoise('zn_wh', 6);
  for (let y = 153; y < 176; y++)
    for (let x = 4; x < 100; x++) if (!m.hasWall(x, y) && whFloor(x, y) > 0.35) m.setFloor(x, y, 'asphalt');
  m.room(8, 158, 20, 12, 'wall_metal', 'concrete_floor', 2);
  m.opening(17, 158);
  m.opening(18, 158);
  m.door(27, 164, { material: 'metal' });
  m.fillWall(11, 161, 2, 2, 'crate');
  m.fillWall(15, 161, 2, 2, 'crate');
  m.fillWall(20, 165, 2, 2, 'crate');
  m.fillWall(11, 166, 2, 2, 'crate');
  m.container(26, 159, 'tool_box');
  m.container(9, 168, 'ammo_box');
  m.lootSpot(24, 167, 'loose_common');
  m.room(36, 160, 22, 14, 'wall_metal', 'concrete_floor', 2);
  m.opening(46, 160);
  m.opening(47, 160);
  m.door(57, 168, { material: 'metal' });
  for (const [x, y] of [
    [39, 163],
    [43, 163],
    [50, 163],
    [39, 168],
    [51, 168],
  ])
    m.fillWall(x, y, 2, 2, 'crate');
  m.container(37, 161, 'weapon_box');
  m.container(56, 172, 'jacket');
  m.lootSpot(46, 170, 'loose_common');
  m.room(68, 156, 16, 12, 'wall_metal', 'concrete_floor', 2);
  m.door(75, 156, { material: 'metal', key: 'key_warehouse3', name: 'Склад №3' });
  m.fillWall(71, 159, 2, 3, 'crate');
  m.fillWall(78, 162, 3, 2, 'crate');
  m.container(69, 157, 'weapon_box');
  m.container(82, 157, 'weapon_box');
  m.container(69, 166, 'ammo_box');
  m.container(82, 166, 'safe');
  m.lootSpot(75, 164, 'loose_valuable');
  // Депо
  m.room(80, 176, 10, 10, 'wall_concrete', 'concrete_floor', 2);
  m.opening(84, 176);
  m.opening(85, 176);
  m.container(81, 184, 'tool_box');
  m.lootSpot(88, 180, 'loose_common');

  // ================= ЗАВОД «ХИММАШ» (юго-восток) =================
  for (let y = 107; y < 196; y++)
    for (let x = 107; x < 196; x++) m.setFloor(x, y, noise(x * 1.7, y * 1.7) > 0.62 ? 'concrete_floor' : 'asphalt');
  m.outline(106, 106, 91, 91, 'wall_concrete');
  m.reserve(105, 105, 93, 93);
  for (let x = 150; x <= 153; x++) m.opening(x, 106);
  for (let x = 150; x <= 155; x++) m.opening(x, 196);
  m.opening(196, 150);
  m.opening(196, 151);
  m.object('extract', 150, 192, 6, 4, { kind: 'random', chance: 0.6, groups: 'north,west', exitTime: 8 }, 'Южные ворота');
  m.object('extract', 192, 149, 4, 4, { kind: 'condition', condition: 'no_backpack', groups: 'north,west', exitTime: 8 }, 'Пролом в заборе');
  // КПП
  m.room(140, 108, 5, 4, 'wall_brick', 'linoleum', 0);
  m.door(142, 111, { material: 'wood' });
  m.windowAt(144, 109);
  m.container(141, 109, 'jacket');
  m.hline(146, 148, 110, 'sandbags');
  m.hline(155, 157, 110, 'sandbags');

  // Цех А
  m.room(112, 114, 34, 22, 'wall_concrete', 'concrete_floor', 1);
  m.opening(128, 114);
  m.opening(129, 114);
  m.opening(112, 124);
  m.opening(112, 125);
  m.door(145, 130, { material: 'metal' });
  for (const x of [115, 119, 123, 133, 137, 141]) m.windowAt(x, 114);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) m.fillWall(116 + i * 7, 118 + j * 7, 3, 2, 'machinery');
  m.hline(135, 144, 128, 'wall_metal');
  m.vline(135, 128, 134, 'wall_metal');
  m.door(135, 131, { material: 'wood' });
  for (let x = 137; x <= 144; x += 2) m.setWall(x, 129, 'locker');
  m.container(136, 134, 'weapon_box');
  m.container(144, 134, 'tool_box');
  m.lootSpot(140, 132, 'loose_valuable');
  m.container(113, 115, 'tool_box');
  m.container(144, 115, 'tool_box');
  m.lootSpot(120, 131, 'loose_common');
  m.lootSpot(133, 121, 'loose_common');
  m.container(113, 134, 'jacket');

  // Цех Б
  m.room(158, 114, 34, 24, 'wall_concrete', 'metal_floor', 1);
  m.opening(172, 114);
  m.opening(173, 114);
  m.door(162, 137, { material: 'metal' });
  m.door(158, 122, { material: 'metal' });
  for (const x of [161, 165, 169, 177]) m.windowAt(x, 114);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) m.fillWall(162 + i * 8, 118 + j * 6, 4, 2, 'machinery');
  m.vline(181, 115, 124, 'wall_concrete');
  m.hline(181, 190, 124, 'wall_concrete');
  m.door(181, 119, { material: 'metal', key: 'key_factory_lab', name: 'Лаборатория' });
  m.container(182, 115, 'computer');
  m.container(190, 115, 'computer');
  m.container(190, 123, 'safe');
  m.container(182, 123, 'med_bag');
  m.lootSpot(186, 119, 'loose_valuable');
  m.object('quest_zone', 182, 115, 9, 9, { id: 'qz_lab' }, 'Заводская лаборатория');
  m.container(159, 136, 'tool_box');
  m.container(180, 136, 'ammo_box');
  m.lootSpot(176, 128, 'loose_common');
  m.lootSpot(186, 131, 'loose_common');

  // Административный корпус (логово босса)
  m.room(112, 146, 34, 22, 'wall_brick', 'linoleum', 1);
  m.hline(113, 144, 155, 'wall_brick');
  m.hline(113, 144, 158, 'wall_brick');
  for (const x of [120, 128, 136]) {
    m.vline(x, 147, 154, 'wall_brick');
    m.vline(x, 159, 166, 'wall_brick');
  }
  m.door(112, 156, { material: 'wood' });
  m.door(145, 157, { material: 'wood' });
  m.door(130, 146, { material: 'metal' });
  m.opening(129, 155);
  m.opening(130, 155);
  m.opening(131, 155);
  // Холл с входом с севера: комната N3 превращаем в холл? Нет — вход ведёт в коридор через проём.
  m.vline(129, 147, 154, 'wall_brick');
  m.vline(131, 147, 154, 'wall_brick');
  m.opening(130, 147);
  for (let y = 148; y <= 154; y++) m.clearWall(130, y);
  m.fillFloor(130, 147, 1, 8, 'tile_floor');
  m.door(116, 155, { material: 'wood' });
  m.door(124, 155, { material: 'wood' });
  m.door(133, 155, { material: 'metal', key: 'key_director', name: 'Кабинет директора' });
  m.door(140, 155, { material: 'wood' });
  m.door(116, 158, { material: 'metal', key: 'key_server', name: 'Серверная' });
  m.door(124, 158, { material: 'wood' });
  m.door(132, 158, { material: 'wood' });
  m.door(140, 158, { material: 'wood' });
  for (const x of [115, 118, 123, 126, 134, 138, 142]) {
    m.windowAt(x, 146);
    m.windowAt(x, 167);
  }
  m.windowAt(112, 150);
  m.windowAt(112, 163);
  m.windowAt(145, 150);
  m.windowAt(145, 163);
  // Комнаты
  m.container(113, 147, 'jacket');
  m.container(119, 154, 'computer');
  m.container(121, 147, 'jacket');
  m.lootSpot(127, 152, 'loose_common');
  m.container(132, 147, 'safe');
  m.container(135, 147, 'computer');
  m.object('quest_item', 134, 151, 1, 1, { item: 'q_director_docs' }, 'Документы директора');
  m.lootSpot(132, 153, 'loose_valuable');
  m.container(137, 147, 'jacket');
  m.container(144, 154, 'jacket');
  m.lootSpot(141, 150, 'loose_common');
  m.container(113, 166, 'computer');
  m.container(119, 166, 'computer');
  m.container(113, 160, 'computer');
  m.lootSpot(117, 163, 'loose_valuable');
  m.container(121, 166, 'fridge');
  m.container(127, 160, 'fridge');
  m.lootSpot(124, 163, 'loose_food');
  m.container(129, 166, 'jacket');
  m.container(135, 160, 'computer');
  m.container(137, 166, 'weapon_box');
  m.container(144, 166, 'ammo_box');
  m.container(144, 160, 'med_bag');

  // Склад C
  m.room(158, 146, 34, 24, 'wall_metal', 'concrete_floor', 1);
  m.opening(158, 156);
  m.opening(158, 157);
  m.door(170, 146, { material: 'metal' });
  m.door(180, 169, { material: 'metal' });
  for (const y of [149, 155, 161])
    for (const x of [162, 168, 174, 180, 186]) if (!(y === 155 && x === 162)) m.fillWall(x, y, 3, 3, 'crate');
  m.container(159, 147, 'weapon_box');
  m.container(190, 147, 'ammo_box');
  m.container(190, 168, 'weapon_box');
  m.container(159, 168, 'ammo_box');
  m.container(172, 167, 'tool_box');
  m.container(184, 147, 'med_bag');
  m.lootSpot(177, 153, 'loose_valuable');
  m.lootSpot(165, 159, 'loose_common');

  // Двор: контейнеры, бочки, остовы
  const ship: Array<[number, number]> = [
    [114, 176],
    [126, 181],
    [140, 174],
    [162, 176],
    [174, 183],
    [184, 175],
  ];
  ship.forEach(([x, y], i) => {
    m.outline(x, y, 8, 3, 'wall_metal');
    m.fillFloor(x + 1, y + 1, 6, 1, 'metal_floor');
    m.opening(x + 7, y + 1);
    if (i % 2 === 0) m.container(x + 1, y + 1, i % 4 === 0 ? 'weapon_box' : 'tool_box');
    else m.lootSpot(x + 2, y + 1, 'loose_common');
  });
  for (const [x, y] of [
    [150, 140],
    [151, 140],
    [134, 140],
    [135, 140],
    [135, 141],
    [150, 172],
    [150, 173],
    [120, 188],
    [170, 190],
    [188, 190],
    [148, 184],
  ])
    m.setWall(x, y, rng.chance(0.5) ? 'barrel' : 'wreck');
  for (let i = 0; i < 40; i++) {
    const x = rng.int(108, 194);
    const y = rng.int(108, 194);
    if (!m.hasWall(x, y)) m.setDecor(x, y, rng.chance(0.4) ? 'oil' : 'debris');
  }
  m.lootSpot(152, 145, 'loose_common');
  m.lootSpot(118, 142, 'loose_common');
  m.lootSpot(175, 142, 'loose_common');

  // ================= Растительность =================
  scatterVegetation(
    m,
    { x1: 2, y1: 2, x2: 103, y2: 92 },
    (x, y) => {
      const n = forestNoise(x, y);
      return 0.01 + Math.max(0, n - 0.35) * 0.22;
    },
    (x, y) => 0.015 + forestNoise(x + 50, y) * 0.06,
  );
  scatterVegetation(
    m,
    { x1: 104, y1: 2, x2: 197, y2: 92 },
    () => 0.018,
    () => 0.035,
  );
  scatterVegetation(
    m,
    { x1: 2, y1: 99, x2: 104, y2: 197 },
    (_x, y) => (y > 176 ? 0.12 : y < 124 ? 0.02 : 0.01),
    (_x, y) => (y > 176 ? 0.08 : 0.03),
  );

  // ================= Спавны =================
  const spawns: Array<[number, number, string]> = [
    [20, 3, 'north'],
    [70, 3, 'north'],
    [126, 3, 'north'],
    [172, 3, 'north'],
    [3, 20, 'west'],
    [3, 70, 'west'],
    [3, 112, 'west'],
    [3, 172, 'west'],
    [196, 20, 'east'],
    [196, 62, 'east'],
    [196, 86, 'east'],
    [20, 196, 'south'],
    [60, 196, 'south'],
    [96, 196, 'south'],
  ];
  for (const [x, y, group] of spawns) {
    for (let yy = y - 2; yy <= y + 2; yy++)
      for (let xx = x - 2; xx <= x + 2; xx++) {
        if (xx < 2 || yy < 2 || xx >= W - 2 || yy >= H - 2) continue;
        m.clearWall(xx, yy);
        m.veg[m.idx(xx, yy)] = 0;
      }
    m.object('player_spawn', x, y, 1, 1, { group });
  }

  // ================= Зоны ИИ =================
  const ai: Array<[number, number, number, number, string, number, string]> = [
    [16, 14, 20, 18, 'wild', 1, 'Хижина'],
    [44, 70, 14, 12, 'wild', 2, 'Лагерь в лесу'],
    [106, 28, 40, 34, 'wild', 3, 'Деревня (запад)'],
    [150, 26, 42, 54, 'wild', 2, 'Деревня (восток)'],
    [60, 99, 42, 22, 'wild', 2, 'АЗС'],
    [8, 104, 34, 20, 'wild', 2, 'Вокзал'],
    [6, 155, 54, 20, 'wild', 2, 'Склады'],
    [64, 150, 26, 22, 'raider', 2, 'Склад №3'],
    // на заводе хозяйничает Директор со свитой — рейдеров немного, чтобы не перебили его до игрока
    [112, 114, 34, 22, 'raider', 1, 'Цех А'],
    [158, 114, 34, 24, 'raider', 1, 'Цех Б'],
  ];
  for (const [x, y, w, h, faction, count, name] of ai) m.object('ai_zone', x, y, w, h, { faction, count }, name);
  // Директор со свитой (data/ai/bosses.json): зона обитания — вся территория завода,
  // точки спавна/патруля без дверей на пути (со щитом он ходит проёмами), «крепость» — дальний конец склада C лицом ко входу.
  m.object('boss_zone', 107, 107, 89, 89, { id: 'boss_zone_factory' }, 'Территория завода');
  const bossPoints: Array<[number, number, 'spawn' | 'patrol' | 'stronghold', number?]> = [
    [127, 122, 'spawn'],
    [165, 158, 'spawn'],
    [150, 184, 'spawn'],
    [152, 113, 'patrol'],
    [152, 128, 'patrol'],
    [124, 141, 'patrol'],
    [141, 143, 'patrol'],
    [152, 152, 'patrol'],
    [153, 166, 'patrol'],
    [127, 122, 'patrol'],
    [177, 128, 'patrol'],
    [165, 158, 'patrol'],
    [138, 189, 'patrol'],
    [170, 191, 'patrol'],
    [190, 158, 'stronghold', 180],
  ];
  for (const [x, y, kind, facing] of bossPoints) {
    if (m.hasWall(x, y)) throw new Error(`Точка босса в стене (${x},${y})`);
    m.object('boss_point', x, y, 1, 1, { boss: 'boss_director', kind, facing }, `boss_${kind}`);
  }
  m.object('ai_wave', 148, 99, 8, 5, { faction: 'raider', count: 2, time: 600 }, 'Волна рейдеров');

  // ================= Проверка связности =================
  const checkPoints: Array<{ x: number; y: number; label: string }> = spawns.map(([x, y, g]) => ({ x, y, label: `spawn ${g}` }));
  for (const [x, y, kind] of bossPoints) checkPoints.push({ x, y, label: `boss ${kind}` });
  for (const o of m.objects) {
    if (o.type === 'extract') checkPoints.push({ x: o.x / 32 + 1, y: o.y / 32 + 1, label: `extract ${o.name}` });
  }
  const bad = m.checkReachable(checkPoints);
  if (bad.length) throw new Error(`Недостижимые точки: ${bad.join(', ')}`);
  return m;
}

// =====================================================================================
// Тир: небольшая карта для проверки баллистики
// =====================================================================================
function buildRange(): MapBuilder {
  const W = 50;
  const H = 38;
  const m = new MapBuilder(W, H, tiles, new Rng('range_v1'), { id: 'range', name: 'Тир', raidMinutes: 120 });
  m.fillFloor(0, 0, W, H, 'concrete_floor');
  m.fillWall(0, 0, W, 1, 'wall_concrete');
  m.fillWall(0, H - 1, W, 1, 'wall_concrete');
  m.fillWall(0, 0, 1, H, 'wall_concrete');
  m.fillWall(W - 1, 0, 1, H, 'wall_concrete');
  // Огневой рубеж
  m.fillFloor(1, 1, 8, H - 2, 'wood_floor');
  for (let y = 3; y < H - 3; y++) if (y % 6 !== 0) m.setWall(9, y, 'sandbags');
  // Стенд материалов
  const mats = ['wall_wood', 'crate', 'wall_metal', 'window', 'wall_brick', 'wall_concrete'];
  mats.forEach((key, i) => {
    const y = 3 + i * 5;
    m.vline(22, y, y + 2, key);
    m.object('ai_zone', 24, y + 1, 1, 1, { faction: 'dummy', count: 1, loadout: 'dummy_none' }, `Мишень за: ${key}`);
  });
  // Мишени с бронёй на разных дистанциях
  const targets: Array<[number, number, string]> = [
    [16, 6, 'dummy_class2'],
    [16, 18, 'dummy_class4'],
    [16, 30, 'dummy_class5'],
    [34, 10, 'dummy_class3'],
    [34, 22, 'dummy_class6'],
    [44, 16, 'dummy_class5'],
    [44, 30, 'dummy_none'],
  ];
  for (const [x, y, loadout] of targets) m.object('ai_zone', x, y, 1, 1, { faction: 'dummy', count: 1, loadout }, `Мишень ${loadout}`);
  m.container(2, 2, 'range_ammo');
  m.container(3, 2, 'range_weapons');
  m.container(2, H - 3, 'med_bag');
  m.object('player_spawn', 5, 18, 1, 1, { group: 'range' });
  m.object('extract', 1, 16, 2, 5, { kind: 'always', groups: 'range', exitTime: 2 }, 'Выход из тира');
  return m;
}

// =====================================================================================
// Бункер «Объект-12»: подземный комплекс, всегда ночь
// =====================================================================================
function buildBunker(): MapBuilder {
  const W = 120;
  const H = 120;
  const rng = new Rng('bunker_v1');
  // Рейд игрока всегда начинается во входном тамбуре (playerSpawnGroup): внутрь — через гермодверь по ключу.
  const m = new MapBuilder(W, H, tiles, rng, { id: 'bunker', name: 'Бункер «Объект-12»', raidMinutes: 25, alwaysNight: true, pmcMin: 1, pmcMax: 2, playerSpawnGroup: 'entrance' });
  m.fillFloor(0, 0, W, H, 'concrete_floor');
  m.fillWall(0, 0, W, H, 'wall_concrete');
  const carve = (x1: number, y1: number, x2: number, y2: number, floor: string) => {
    for (let y = y1; y <= y2; y++)
      for (let x = x1; x <= x2; x++) {
        m.clearWall(x, y);
        m.setFloor(x, y, floor);
      }
    m.reserve(x1, y1, x2 - x1 + 1, y2 - y1 + 1, 0);
  };
  // Коридоры
  for (const y of [20, 58, 96]) carve(6, y, 113, y + 2, 'metal_floor');
  for (const x of [18, 58, 98]) carve(x, 6, x + 2, 113, 'metal_floor');
  // Лампы/разметка
  for (let x = 8; x < 112; x += 6) for (const y of [21, 59, 97]) m.setDecor(x, y, 'hazard');

  // --- Входной тамбур (x 4..16, y 5..16): спуск с поверхности, гермодверь в коридор x=18 ---
  carve(4, 5, 16, 16, 'concrete_floor');
  for (let x = 5; x <= 15; x += 2) m.setDecor(x, 15, 'hazard');
  m.door(17, 10, { material: 'metal', key: 'key_bunker_entrance', name: 'Гермодверь' });
  m.object('extract', 5, 6, 3, 3, { kind: 'always', groups: 'entrance', exitTime: 6 }, 'Подъём на поверхность');
  m.lootSpot(14, 6, 'loose_common');

  // --- Северная полоса (y 9..18), стена y=19 ---
  carve(22, 9, 36, 18, 'linoleum'); // казарма
  m.door(29, 19, { material: 'wood' });
  for (let x = 23; x <= 35; x += 3) m.setWall(x, 13, 'locker');
  m.container(22, 9, 'jacket');
  m.container(36, 9, 'jacket');
  m.container(22, 18, 'jacket');
  m.lootSpot(29, 16, 'loose_common');
  carve(40, 9, 54, 18, 'tile_floor'); // столовая
  m.door(47, 19, { material: 'wood' });
  m.fillWall(44, 12, 7, 1, 'crate');
  m.fillWall(44, 15, 7, 1, 'crate');
  m.container(40, 9, 'fridge');
  m.container(54, 9, 'fridge');
  m.lootSpot(47, 17, 'loose_food');
  carve(62, 9, 76, 18, 'linoleum'); // медблок
  m.door(69, 19, { material: 'metal' });
  m.hline(62, 76, 13, 'window');
  m.opening(69, 13);
  m.container(62, 9, 'med_bag');
  m.container(76, 9, 'med_bag');
  m.container(62, 18, 'med_bag');
  m.lootSpot(74, 16, 'loose_valuable');
  carve(80, 9, 94, 18, 'concrete_floor'); // арсенал
  m.door(87, 19, { material: 'metal', key: 'key_bunker_armory', name: 'Арсенал' });
  for (let x = 81; x <= 93; x += 4) m.setWall(x, 12, 'locker');
  m.container(80, 9, 'weapon_box');
  m.container(94, 9, 'weapon_box');
  m.container(80, 18, 'ammo_box');
  m.container(94, 18, 'ammo_box');
  m.container(87, 15, 'weapon_box');

  // --- Средняя полоса 1 (y 24..56), стены y=23, y=57 ---
  carve(22, 24, 56, 56, 'metal_floor'); // генераторный зал
  m.door(39, 23, { material: 'metal' });
  m.door(21, 40, { material: 'metal' });
  m.door(57, 40, { material: 'metal' });
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) m.fillWall(26 + i * 10, 28 + j * 14, 5, 4, 'machinery');
  m.object('switch', 40, 54, 1, 1, { id: 'lift_power' }, 'Рубильник грузового лифта');
  m.container(22, 24, 'tool_box');
  m.container(56, 56, 'tool_box');
  m.container(22, 56, 'tool_box');
  m.lootSpot(40, 36, 'loose_common');
  m.lootSpot(50, 46, 'loose_common');
  carve(62, 24, 96, 56, 'linoleum'); // командный центр
  m.door(79, 23, { material: 'metal', key: 'key_bunker_command', name: 'Командный центр' });
  m.door(97, 40, { material: 'wood' });
  m.door(61, 48, { material: 'wood' });
  m.vline(79, 24, 38, 'wall_concrete');
  m.hline(62, 96, 39, 'wall_concrete');
  m.door(79, 31, { material: 'wood' });
  m.door(70, 39, { material: 'wood' });
  m.door(88, 39, { material: 'metal' });
  m.container(62, 24, 'computer');
  m.container(78, 24, 'computer');
  m.container(80, 24, 'safe');
  m.container(96, 24, 'computer');
  m.container(96, 38, 'safe');
  m.object('quest_item', 86, 30, 1, 1, { item: 'q_bunker_log' }, 'Журнал реактора');
  m.lootSpot(70, 30, 'loose_valuable');
  m.container(62, 56, 'weapon_box');
  m.container(96, 56, 'ammo_box');
  m.lootSpot(79, 48, 'loose_valuable');

  // --- Средняя полоса 2 (y 62..94), стены y=61, y=95 ---
  carve(22, 62, 56, 94, 'concrete_floor'); // склад
  m.door(39, 61, { material: 'wood' });
  m.door(39, 95, { material: 'wood' });
  for (let y = 66; y <= 88; y += 6) for (let x = 25; x <= 50; x += 6) m.fillWall(x, y, 3, 3, 'crate');
  m.container(22, 62, 'ammo_box');
  m.container(56, 62, 'weapon_box');
  m.container(22, 94, 'tool_box');
  m.container(56, 94, 'ammo_box');
  m.lootSpot(47, 82, 'loose_common');
  carve(62, 62, 96, 94, 'tile_floor'); // лаборатория
  m.door(79, 61, { material: 'metal' });
  m.door(79, 95, { material: 'wood' });
  m.hline(62, 96, 78, 'window');
  m.opening(79, 78);
  m.opening(80, 78);
  m.vline(79, 62, 77, 'window');
  m.opening(79, 70);
  m.container(62, 62, 'computer');
  m.container(96, 62, 'med_bag');
  m.container(62, 94, 'computer');
  m.container(96, 94, 'safe');
  m.lootSpot(70, 86, 'loose_valuable');
  m.lootSpot(88, 70, 'loose_valuable');
  m.object('quest_item', 92, 91, 1, 1, { item: 'q_object12_archive' }, 'Архив «Объекта-12»');
  m.object('quest_zone', 62, 62, 35, 33, { id: 'qz_bunker_lab' }, 'Лаборатория «Объекта-12»');

  // --- Южная полоса (y 100..110), стена y=99 ---
  carve(22, 100, 56, 110, 'concrete_floor'); // грузовой док
  m.door(39, 99, { material: 'metal' });
  m.fillWall(26, 103, 4, 3, 'wreck');
  m.container(55, 101, 'tool_box');
  m.object('extract', 44, 104, 6, 6, { kind: 'condition', condition: 'power', switchId: 'lift_power', groups: 'a,b,c,d,entrance', exitTime: 10 }, 'Грузовой лифт');
  carve(62, 100, 96, 110, 'concrete_floor'); // камеры
  m.door(79, 99, { material: 'wood' });
  for (let x = 62; x <= 90; x += 7) {
    m.vline(x + 6, 100, 106, 'wall_metal');
    m.hline(x, x + 5, 106, 'wall_metal');
    m.door(x + 3, 106, { material: 'metal' });
  }
  m.container(64, 101, 'jacket');
  m.container(78, 101, 'jacket');
  m.lootSpot(85, 102, 'loose_common');

  // --- Западная полоса (x 4..16), стена x=17 ---
  carve(4, 24, 16, 56, 'metal_floor'); // вентиляция
  m.door(17, 40, { material: 'metal' });
  for (let y = 28; y <= 52; y += 6) m.fillWall(8, y, 5, 2, 'machinery');
  m.object('extract', 4, 25, 4, 3, { kind: 'always', groups: 'b,c,d,entrance', exitTime: 8 }, 'Вентиляционная шахта');
  carve(4, 62, 16, 94, 'concrete_floor'); // склад ГСМ
  m.door(17, 78, { material: 'wood' });
  for (let y = 64; y <= 92; y += 4) m.setWall(5, y, 'barrel');
  m.container(15, 63, 'tool_box');
  m.lootSpot(10, 80, 'loose_common');

  // --- Восточная полоса (x 102..116), стена x=101 ---
  carve(102, 24, 116, 56, 'concrete_floor'); // насосная
  m.door(101, 40, { material: 'metal' });
  m.fillWall(106, 30, 3, 8, 'machinery');
  m.object('extract', 112, 50, 4, 5, { kind: 'random', chance: 0.5, groups: 'a,c,d,entrance', exitTime: 8 }, 'Аварийный выход');
  m.container(116, 24, 'tool_box');
  carve(102, 62, 116, 94, 'water'); // дренаж
  m.door(101, 78, { material: 'wood' });
  m.object('extract', 110, 88, 5, 5, { kind: 'paid', cost: 5000, currency: 'money_k', groups: 'a,b,d,entrance', exitTime: 8 }, 'Дренажный тоннель');

  // Спавны игрока на концах коридоров
  const spawns: Array<[number, number, string]> = [
    [8, 21, 'a'],
    [8, 59, 'a'],
    [111, 21, 'b'],
    [111, 97, 'b'],
    [19, 111, 'c'],
    [99, 111, 'c'],
    [59, 8, 'd'],
    [99, 8, 'd'],
  ];
  for (const [x, y, group] of spawns) m.object('player_spawn', x, y, 1, 1, { group });
  // точка игрока — в тамбуре; остальные спавны — для ИИ-наёмников
  m.object('player_spawn', 11, 13, 1, 1, { group: 'entrance' });

  // ИИ
  const ai: Array<[number, number, number, number, string, number, string]> = [
    [22, 9, 15, 10, 'wild', 2, 'Казарма'],
    [40, 9, 15, 10, 'wild', 1, 'Столовая'],
    [22, 24, 35, 33, 'raider', 2, 'Генераторный зал'],
    [22, 62, 35, 33, 'raider', 2, 'Склад'],
    [62, 62, 35, 33, 'raider', 2, 'Лаборатория'],
    [58, 58, 40, 3, 'raider', 1, 'Центральный коридор'],
  ];
  for (const [x, y, w, h, faction, count, name] of ai) m.object('ai_zone', x, y, w, h, { faction, count }, name);

  // Бен со штурмовым отрядом (data/ai/bosses.json, boss_ben): зона — весь бункер, кроме входного тамбура;
  // два маршрута патруля по коридорам с заходом в залы (точки по порядку), две точки спавна.
  m.object('boss_zone', 18, 5, 99, 15, { id: 'boss_zone_bunker' }, 'Бункер (север)');
  m.object('boss_zone', 4, 19, 113, 95, { id: 'boss_zone_bunker' }, 'Бункер');
  const benSpawns: Array<[number, number, string]> = [
    [79, 97, 'ben_spawn_1'],
    [99, 40, 'ben_spawn_2'],
  ];
  const benRoutes: Record<string, Array<[number, number]>> = {
    bunker_route_a: [
      [19, 30],
      [19, 21],
      [39, 21],
      [39, 27],
      [44, 36],
      [59, 40],
      [59, 21],
      [99, 21],
      [99, 40],
      [99, 59],
      [79, 59],
      [59, 59],
      [19, 59],
    ],
    bunker_route_b: [
      [59, 59],
      [41, 64],
      [47, 82],
      [39, 97],
      [79, 97],
      [88, 86],
      [72, 68],
      [79, 59],
    ],
  };
  for (const [x, y, id] of benSpawns) {
    if (m.hasWall(x, y)) throw new Error(`Точка Бена в стене (${x},${y})`);
    m.object('boss_point', x, y, 1, 1, { boss: 'boss_ben', kind: 'spawn', id }, id);
  }
  for (const [route, pts] of Object.entries(benRoutes))
    pts.forEach(([x, y], order) => {
      if (m.hasWall(x, y)) throw new Error(`Точка маршрута ${route} в стене (${x},${y})`);
      m.object('boss_point', x, y, 1, 1, { boss: 'boss_ben', kind: 'patrol', route, order }, `${route}_${order}`);
    });

  const checkPoints = spawns.map(([x, y, g]) => ({ x, y, label: `spawn ${g}` }));
  for (const [x, y, id] of benSpawns) checkPoints.push({ x, y, label: id });
  for (const [route, pts] of Object.entries(benRoutes)) pts.forEach(([x, y], i) => checkPoints.push({ x, y, label: `${route} #${i}` }));
  // выход на поверхность — в тамбуре за гермодверью, проверяется отдельно ниже
  for (const o of m.objects) if (o.type === 'extract' && o.name !== 'Подъём на поверхность') checkPoints.push({ x: o.x / 32 + 1, y: o.y / 32 + 1, label: `extract ${o.name}` });
  const bad = m.checkReachable(checkPoints);
  if (bad.length) throw new Error(`Бункер: недостижимые точки: ${bad.join(', ')}`);
  // Тамбур отделён запертой гермодверью: выход на поверхность достижим из точки входа без ключа
  const badEntrance = m.checkReachable([
    { x: 11, y: 13, label: 'spawn entrance' },
    { x: 6, y: 7, label: 'extract surface' },
  ]);
  if (badEntrance.length) throw new Error(`Бункер: тамбур: ${badEntrance.join(', ')}`);
  return m;
}

function main(): void {
  mkdirSync(OUT, { recursive: true });
  const raster = paintTileset(tiles, COLUMNS);
  writeFileSync(resolve(OUT, 'tiles.png'), raster.toPNG());
  for (const [file, builder] of [
    ['zone_north.tmj', buildZoneNorth],
    ['range.tmj', buildRange],
    ['bunker.tmj', buildBunker],
  ] as const) {
    const m = builder();
    writeFileSync(resolve(OUT, file), JSON.stringify(m.toTiled('tiles.png', COLUMNS)));
    const counts: Record<string, number> = {};
    for (const o of m.objects) counts[o.type] = (counts[o.type] ?? 0) + 1;
    console.log(`${file}: ${m.width}x${m.height}, объекты:`, counts);
  }
  console.log('Готово: maps/tiles.png');
}

main();
