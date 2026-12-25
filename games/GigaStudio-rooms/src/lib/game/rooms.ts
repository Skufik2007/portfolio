// Комнаты: генерация карты одной комнаты из текстового шаблона.
// Решения по устройству: docs/rooms-design.md.
// Модуль без зависимостей во время выполнения (только типы), чтобы его можно было проверять скриптом в Node.
import type { Obstacle, PortDock, PortLayout, Rect, Vec, WorldMap } from "./types";

export const CELL = 100;
export const ROOM_COLS = 16;
export const ROOM_ROWS = 14;
export const ROOM_W = CELL * ROOM_COLS; // 1600
export const ROOM_H = CELL * ROOM_ROWS; // 1400
// арены боссов выше обычной комнаты (ширина та же, чтобы комнаты ставились друг на друга)
export type BossRoom = 5 | 10 | 15;
const BOSS_ROWS: Record<BossRoom, number> = { 5: 16, 10: 18, 15: 20 };
// в Порту «Контейнеровозу» нужен канал во всю длину корпуса, поэтому арена выше
export function bossRows(floor: Floor, boss: BossRoom): number {
  return floor === 3 && boss === 5 ? 20 : BOSS_ROWS[boss];
}
const BORDER = 26;
// дверь: две средние клетки по ширине
export const DOOR_COL0 = ROOM_COLS / 2 - 1;
export const DOOR_COL1 = ROOM_COLS / 2;

export type Floor = 1 | 2 | 3;
export type Tier = 1 | 2 | 3;

// клетки шаблона:
// . пол  # сталь  c ящики  b бочка  g газовый баллон  p опора трансформатора (парами в ряду)
// = рельс  o отстойник  ~ вода  W склад  - мост через воду  ? случайно: ящики, бочка, газ или пусто
// только в комнатах-местах (scene): H дом  R руины  P самолёт  B бетонные надолбы
// на аренах (scene: "pit"): T трибуны  X остов чемпиона  F огненная чаша  L люк подъёмника (точка появления)
// KK контейнер (две клетки)  D бетонный блок  S мешки с песком  J стальной ёж  # штабель контейнеров
// ~ ров  - мост через него
// арены боссов: VV/VV вышка с радаром  ZZZ/ZZZ сбитый вертолёт  OO цистерна с топливом  I стальная колонна
// YY/YY постамент с трофейным танком
export interface RoomTemplate {
  id: string;
  floor: Floor;
  tier: Tier; // 1: комнаты 1-4, 2: 6-9, 3: 11-14
  boss?: BossRoom; // арена босса этой комнаты этажа; в обычные комнаты не попадает
  canal?: Rect; // Порт: где откроется канал «Контейнеровоза»
  docks?: PortDock[]; // Порт: где откроются доки «Подлодки»
  scene?: Scene["kind"]; // комната-место: своя земля, постройки и живой фон; рядов может быть меньше обычного
  arena?: ArenaStyle; // для scene: "pit"
  sample?: boolean; // образец: в случайные комнаты забега не попадает
  rows: string[];
}

// вид арены: чем застелено поле и что на нём работает
// Последние три застилают арены боссов: вертодром, литейная и ворота «Цитадели»
export interface ArenaStyle {
  floor: "concrete" | "wet" | "asphalt" | "pad" | "forge" | "gates";
  crane?: boolean; // мостовой кран бросает на поле контейнеры
}

export const ROOM_TEMPLATES: RoomTemplate[] = [
  // ---------- Арена ----------
  // яма чемпиона: круг с остовом посередине
  {
    id: "arena-pit",
    floor: 1,
    tier: 1,
    scene: "pit",
    rows: [
      "TTTTTTT..TTTTTTT",
      "T..............T",
      "T.L...D..D.c.L.T",
      "T...b..........T",
      "T.KK.F....F.D..T",
      "T.L...XXXX..D..T",
      "T..D..XXXX...L.T",
      "T..D.F....F.KK.T",
      "T..........b...T",
      "T.L.cSS..SS..L.T",
      "T..............T",
      "TTTTTTT..TTTTTTT",
    ],
  },
  // ров зигзагом: два моста и настил в середине
  {
    id: "arena-moat",
    floor: 1,
    tier: 1,
    scene: "pit",
    arena: { floor: "wet" },
    rows: [
      "TTTTTTT..TTTTTTT",
      "T..............T",
      "T.L...c..c...L.T",
      "T..........KK..T",
      "~~~--~~~~......T",
      "~~~--~~~~..SS..T",
      "T......--....L.T",
      "T.L....--......T",
      "T..SS..~~~~--~~~",
      "T......~~~~--~~~",
      "T..KK..........T",
      "T.L...c..c...L.T",
      "T..............T",
      "TTTTTTT..TTTTTTT",
    ],
  },
  // контейнерный двор: штабеля не ломаются, одиночные контейнеры можно пробить
  {
    id: "arena-yard",
    floor: 1,
    tier: 1,
    scene: "pit",
    arena: { floor: "asphalt", crane: true },
    rows: [
      "TTTTTTT..TTTTTTT",
      "T..............T",
      "T.L..........L.T",
      "T...##.KK.##...T",
      "T...##....##...T",
      "T.b..........b.T",
      "T##....LL....##T",
      "T...KK....KK...T",
      "T..............T",
      "T.L.##.KK.##.L.T",
      "T...##....##...T",
      "T..............T",
      "T..............T",
      "TTTTTTT..TTTTTTT",
    ],
  },
  // яма чемпиона, вторая расстановка
  {
    id: "arena-pit-2",
    floor: 1,
    tier: 2,
    scene: "pit",
    rows: [
      "TTTTTTT..TTTTTTT",
      "T..............T",
      "T.L.KK....KK.L.T",
      "T......bD......T",
      "T..S.F....F.S..T",
      "T.LS..XXXX..SL.T",
      "T..S..XXXX..S..T",
      "T....F....F....T",
      "T......Db......T",
      "T.L.DD....DD.L.T",
      "T..............T",
      "TTTTTTT..TTTTTTT",
    ],
  },
  // бассейн с крестом мостов
  {
    id: "arena-moat-2",
    floor: 1,
    tier: 2,
    scene: "pit",
    arena: { floor: "wet" },
    rows: [
      "TTTTTTT..TTTTTTT",
      "T..............T",
      "T.L...c..c...L.T",
      "T...SS....SS...T",
      "T..............T",
      "T.L.~~~--~~~.L.T",
      "T...~~~--~~~...T",
      "T.K.--------.K.T",
      "T.K.--------.K.T",
      "T...~~~--~~~...T",
      "T.L.~~~--~~~.L.T",
      "T..............T",
      "T..............T",
      "TTTTTTT..TTTTTTT",
    ],
  },
  // двор с длинными рядами
  {
    id: "arena-yard-2",
    floor: 1,
    tier: 2,
    scene: "pit",
    arena: { floor: "asphalt", crane: true },
    rows: [
      "TTTTTTT..TTTTTTT",
      "T..............T",
      "T.L..........L.T",
      "T...###..###...T",
      "T..............T",
      "T..#.KK..KK.#..T",
      "T..#........#..T",
      "T..#...LL...#..T",
      "T..............T",
      "T.L..........L.T",
      "T...###..###...T",
      "T..............T",
      "T..............T",
      "TTTTTTT..TTTTTTT",
    ],
  },
  {
    id: "arena-maze",
    floor: 1,
    tier: 3,
    rows: [
      "................",
      ".##..?....?..##.",
      ".#............#.",
      "....###..###....",
      "..?..#....#..?..",
      ".....#.cc.#.....",
      "##.......b....##",
      "....?......?....",
      ".###...##...###.",
      "...#........#...",
      ".b.#..?..?..#.b.",
      "......c..c......",
      "..##........##..",
      "................",
    ],
  },
  {
    id: "arena-zigzag",
    floor: 1,
    tier: 3,
    rows: [
      "................",
      "..?.........?...",
      "#########.......",
      "...........b....",
      ".....?..........",
      ".......#########",
      "....c...........",
      "..b.......?.....",
      "#########.......",
      "...........cc...",
      "....?......cc...",
      ".......########.",
      "................",
      "................",
    ],
  },
  {
    id: "arena-fortress",
    floor: 1,
    tier: 3,
    rows: [
      "................",
      "..#..?....?..#..",
      "..#..........#..",
      "..####....####..",
      "................",
      ".b..#..cc..#..b.",
      "....#..cc..#....",
      "....#......#....",
      "..?.###..###.?..",
      "................",
      "##....?..?....##",
      "..c..........c..",
      "................",
      "................",
    ],
  },
  // ---------- арены боссов Арены ----------
  {
    // вертодром: вертолёт взлетает с площадки в середине и летает над всем, укрытия только для игрока;
    // цистерна, взорванная под ним, бьёт и его
    id: "arena-boss-heli",
    floor: 1,
    tier: 3,
    boss: 5,
    scene: "pit",
    arena: { floor: "pad" },
    rows: [
      "TTTTTTT..TTTTTTT",
      "T..............T",
      "T.L..c.....b.L.T",
      "T........SS....T",
      "T..VV..........T",
      "T..VV......OO..T",
      "T..............T",
      "T.D..........S.T",
      "T.D..........S.T",
      "T..............T",
      "T..........ZZZ.T",
      "T.OO.......ZZZ.T",
      "T....SS........T",
      "T.L..b....c..L.T",
      "T..............T",
      "TTTTTTT..TTTTTTT",
    ],
  },
  {
    // литейная: «Бункер» поднимается на большой платформе в середине;
    // стальные колонны прикрывают от пулемёта, от мортиры спасает только манёвр
    id: "arena-boss-super",
    floor: 1,
    tier: 3,
    boss: 10,
    scene: "pit",
    arena: { floor: "forge" },
    rows: [
      "TTTTTTT..TTTTTTT",
      "T..............T",
      "T.L..........L.T",
      "T....DD..DD....T",
      "T..I........I..T",
      "T..............T",
      "T.S...I..I...S.T",
      "T.S..........S.T",
      "T..............T",
      "T..............T",
      "T.S..........S.T",
      "T.S...I..I...S.T",
      "T..............T",
      "T..I........I..T",
      "T....DD..DD....T",
      "T.L..b....b..L.T",
      "T..............T",
      "TTTTTTT..TTTTTTT",
    ],
  },
  {
    // ворота «Цитадели»: она сносит их и давит укрытия, поэтому середина пустая, всё стоит у стен
    id: "arena-boss-citadel",
    floor: 1,
    tier: 3,
    boss: 15,
    scene: "pit",
    arena: { floor: "gates" },
    rows: [
      "TTTTTTT..TTTTTTT",
      "T..............T",
      "T..............T",
      "T..............T",
      "T.YY........YY.T",
      "T.YY........YY.T",
      "T..............T",
      "T..b.F....F.b..T",
      "T.KK........KK.T",
      "T..............T",
      "T.D..........D.T",
      "T.D..........D.T",
      "T....F....F....T",
      "T.YY........YY.T",
      "T.YY........YY.T",
      "T..b........b..T",
      "T...KK....KK...T",
      "T..c........c..T",
      "T..............T",
      "TTTTTTT..TTTTTTT",
    ],
  },
  // ---------- Промзона ----------
  {
    id: "zone-crossing",
    floor: 2,
    tier: 1,
    rows: [
      "................",
      "..p.....p...g...",
      "......oo........",
      ".....oooo...cc..",
      "......oo....cc..",
      "..?.........?...",
      "================",
      "................",
      "...?....?.......",
      ".cc........p..p.",
      ".cc...##........",
      "......##....?...",
      "..g.............",
      "................",
    ],
  },
  {
    id: "zone-pools",
    floor: 2,
    tier: 2,
    rows: [
      "................",
      ".oo.........oo..",
      "oooo...?....oooo",
      ".oo.........oo..",
      ".....p....p.....",
      "..?...cc.....?..",
      "......cc........",
      ".g...........g..",
      ".....p....p.....",
      ".oo.........oo..",
      "oooo...?....oooo",
      ".oo.........oo..",
      "................",
      "................",
    ],
  },
  {
    id: "zone-yard",
    floor: 2,
    tier: 1,
    rows: [
      "................",
      "..cc..........g.",
      "..cc....?.......",
      "....p......p....",
      "...#........###.",
      "...#............",
      "........?.......",
      "..?....oo....?..",
      ".......oo.......",
      "............cc..",
      ".p......p...cc..",
      "..b.......#.....",
      "..........#..?..",
      "................",
    ],
  },
  {
    id: "zone-pipes",
    floor: 2,
    tier: 1,
    rows: [
      "................",
      "................",
      ".#######...?....",
      "................",
      "....?......cc...",
      "..........#####.",
      "..g.............",
      "================",
      "................",
      ".#####......?...",
      "........cc......",
      "...?.......####.",
      "................",
      "................",
    ],
  },
  {
    id: "zone-depot",
    floor: 2,
    tier: 2,
    rows: [
      "................",
      ".##..?....?..##.",
      ".##..........##.",
      "......cccc......",
      "..g..........g..",
      "================",
      "................",
      "..p..........p..",
      "....##....##....",
      "....#......#....",
      "..?..........?..",
      ".cc....oo....cc.",
      ".......oo.......",
      "................",
    ],
  },
  {
    id: "zone-gasworks",
    floor: 2,
    tier: 2,
    rows: [
      "................",
      "..g..g....g..g..",
      "................",
      "...##......##...",
      "...##..cc..##...",
      ".......cc.......",
      "..p..........p..",
      "................",
      "..?...#..#...?..",
      "......#..#......",
      ".oo..........oo.",
      ".oo...?..?...oo.",
      "................",
      "................",
    ],
  },
  {
    id: "zone-substation",
    floor: 2,
    tier: 3,
    rows: [
      "................",
      "..p..p....p..p..",
      "................",
      "..###......###..",
      "..#..........#..",
      "..#..?....?..#..",
      "......####......",
      "..g...........g.",
      "================",
      "................",
      ".p..p.c..c.p..p.",
      "...#........#...",
      "...#..?..?..#...",
      "................",
    ],
  },
  {
    id: "zone-sumps",
    floor: 2,
    tier: 3,
    rows: [
      "................",
      "....oo....oo....",
      "..?.oo....oo.?..",
      "................",
      "oo....####....oo",
      "oo............oo",
      "......g..g......",
      "..cc........cc..",
      "..cc..oooo..cc..",
      "......oooo......",
      "oo............oo",
      "oo..p......p..oo",
      "................",
      "................",
    ],
  },
  // ---------- арены боссов Промзоны ----------
  {
    // бронепоезд ходит по рельсу поперёк арены из тоннеля в тоннель; укрытия по обе стороны
    id: "zone-boss-armored",
    floor: 2,
    tier: 3,
    boss: 5,
    rows: [
      "................",
      "................",
      "..cc........cc..",
      "....#......#....",
      "....#......#....",
      "..?..........?..",
      "................",
      "................",
      "================",
      "................",
      "................",
      "..?..........?..",
      "....#......#....",
      "....#......#....",
      "..cc........cc..",
      "................",
    ],
  },
  {
    // Крот роет под открытым грунтом: мало укрытий, отстойники мешают и ему
    id: "zone-boss-mole",
    floor: 2,
    tier: 3,
    boss: 10,
    rows: [
      "................",
      "................",
      "..c..........c..",
      "................",
      ".....?....?.....",
      "................",
      "..oo........oo..",
      "..oo........oo..",
      "................",
      "......c..c......",
      "................",
      "..oo........oo..",
      "..oo........oo..",
      "................",
      ".....?....?.....",
      "..c..........c..",
      "................",
      "................",
    ],
  },
  {
    // «Молох» въезжает справа по трём рельсам (середина и ±450), пробивает левую стену и уводит в погоню
    id: "zone-boss-moloh",
    floor: 2,
    tier: 3,
    boss: 15,
    rows: [
      "................",
      "................",
      "..c..........c..",
      "......?..?......",
      "................",
      "................",
      "..cc...##...cc..",
      "................",
      "................",
      "================",
      "================",
      "................",
      "................",
      "..cc...##...cc..",
      "................",
      "................",
      "......?..?......",
      "..c..........c..",
      "................",
      "................",
    ],
  },
  // ---------- Порт ----------
  {
    id: "port-piers",
    floor: 3,
    tier: 1,
    rows: [
      "................",
      "~~~~~~....~~~~~~",
      "~~~~~~....~~~~~~",
      ".......?........",
      "..cc.......cc...",
      "..cc..WW...cc...",
      "......WW........",
      "~~~~.......~~~~~",
      "~~~~...?...~~~~~",
      "................",
      "...?.......b....",
      ".WW.......WWW...",
      ".WW.......WWW...",
      "................",
    ],
  },
  {
    id: "port-canal",
    floor: 3,
    tier: 2,
    rows: [
      "................",
      "..........~~~...",
      "...cc.....~~~...",
      "...cc.....~~~.?.",
      "..........~~~...",
      ".WWW......~~~...",
      ".WWW......---...",
      "..........~~~...",
      "....?.....~~~...",
      "..........~~~.b.",
      "...b......---...",
      "..........~~~...",
      ".....?....~~~...",
      "..........~~~...",
    ],
  },
  {
    id: "port-yard",
    floor: 3,
    tier: 1,
    rows: [
      "................",
      ".##..........##.",
      ".##...cc.....##.",
      "................",
      "....WW....?.....",
      "....WW....###...",
      "................",
      "..?........~~~~~",
      "...........~~~~~",
      ".###.......~~~~~",
      "......?.........",
      "..b......##..c..",
      ".........##..c..",
      "................",
    ],
  },
  {
    id: "port-quay",
    floor: 3,
    tier: 1,
    rows: [
      "................",
      "~~~~......##....",
      "~~~~......##..?.",
      "~~~~............",
      "~~~~..cc........",
      "~~~~..cc...###..",
      "~~~~............",
      "~~~~....?.......",
      "~~~~.......WW...",
      "~~~~.......WW...",
      "~~~~..##........",
      "......##.....b..",
      "..?.............",
      "................",
    ],
  },
  {
    id: "port-basin",
    floor: 3,
    tier: 2,
    rows: [
      "................",
      "..cc........cc..",
      "................",
      "...~~~~..~~~~...",
      "...~~~~..~~~~...",
      ".#.~~~~..~~~~.#.",
      ".#.....cc.....#.",
      ".#.....cc.....#.",
      "...~~~~..~~~~...",
      "...~~~~..~~~~...",
      "...~~~~..~~~~...",
      ".?............?.",
      "....##....##....",
      "................",
    ],
  },
  {
    id: "port-bridges",
    floor: 3,
    tier: 2,
    rows: [
      "................",
      "...##....?......",
      "...##.......cc..",
      "............cc..",
      ".?...WW.........",
      ".....WW.....?...",
      "................",
      "~~-~~~~--~~~~-~~",
      "~~-~~~~--~~~~-~~",
      "................",
      "..cc....?...##..",
      "..cc........##..",
      ".......b........",
      "................",
    ],
  },
  {
    id: "port-warehouses",
    floor: 3,
    tier: 2,
    rows: [
      "................",
      ".WWW........WWW.",
      ".WWW...cc...WWW.",
      ".......cc.......",
      "................",
      "..?...~~~~...?..",
      "......~~~~......",
      ".###..~~~~..###.",
      "......~~~~......",
      "...b............",
      "................",
      ".WWW..?..?..WWW.",
      ".WWW........WWW.",
      "................",
    ],
  },
  {
    id: "port-locks",
    floor: 3,
    tier: 3,
    rows: [
      "................",
      "..##......?.##..",
      "................",
      "~~~~~~~~~~~--~~~",
      "~~~~~~~~~~~--~~~",
      "................",
      "...cc..WW....c..",
      ".......WW.......",
      ".?..........##..",
      "~~~--~~~~~~~~~~~",
      "~~~--~~~~~~~~~~~",
      "................",
      ".....##....?....",
      "................",
    ],
  },
  {
    id: "port-islands",
    floor: 3,
    tier: 3,
    rows: [
      "................",
      "~~~..........~~~",
      "~~~..##..##..~~~",
      ".....#....#.....",
      "..?..........?..",
      "~~~~~--~~--~~~~~",
      "~~~~~--~~--~~~~~",
      "................",
      ".cc..~~~~~~..cc.",
      ".....~~~~~~.....",
      "..#..~~~~~~..#..",
      "..#....?.....#..",
      "................",
      "................",
    ],
  },
  {
    id: "port-docks",
    floor: 3,
    tier: 3,
    rows: [
      "................",
      ".###..~~~~..###.",
      "......~~~~......",
      "..?...~~~~...?..",
      "......----......",
      ".WW...~~~~...WW.",
      ".WW...~~~~...WW.",
      "......~~~~......",
      "~~~..........~~~",
      "~~~..#....#..~~~",
      "~~~..#....#..~~~",
      ".....#.cc.#.....",
      ".b............b.",
      "................",
    ],
  },
  // ---------- арены боссов Порта ----------
  // море сверху, к выходу ведёт пирс; место канала и доков задано отдельно: до катсцены там двор
  {
    id: "port-boss-ship",
    floor: 3,
    tier: 3,
    boss: 5,
    canal: { x: 312, y: 400, w: 275, h: 770 },
    rows: [
      "~~~~~~~..~~~~~~~",
      "~~~~~~~..~~~~~~~",
      "~~~~~~~..~~~~~~~",
      "~~~~~~~..~~~~~~~",
      "................",
      "....#......cc...",
      "................",
      ".c......##....c.",
      "....#...##......",
      "................",
      "................",
      "......##....b...",
      "................",
      "................",
      "..##........##..",
      "..##..?..?..##..",
      "................",
      "....c......c....",
      "................",
      "................",
    ],
  },
  {
    id: "port-boss-sub",
    floor: 3,
    tier: 3,
    boss: 10,
    docks: [
      { x: 180, y: 520, w: 300, h: 220, axis: "y", delay: 0 },
      { x: 1120, y: 1080, w: 220, h: 280, axis: "x", delay: 0.5 },
    ],
    rows: [
      "~~~~~~~..~~~~~~~",
      "~~~~~~~..~~~~~~~",
      "~~~~~~~..~~~~~~~",
      "................",
      "......c..c......",
      "...............c",
      "...#......##....",
      "..........##....",
      ".......cc.......",
      "................",
      "..WW............",
      "..WW............",
      "......?.....#...",
      "................",
      "................",
      "..cc.##..##.cc..",
      "................",
      "................",
    ],
  },
  {
    id: "port-boss-colossus",
    floor: 3,
    tier: 3,
    boss: 15,
    rows: [
      "~~~~~~~..~~~~~~~",
      "~~~~~~~..~~~~~~~",
      "~~~~~~~..~~~~~~~",
      "~~~~~~~..~~~~~~~",
      "................",
      "..c..........c..",
      "................",
      ".....?....?.....",
      "................",
      "..WW........WW..",
      "..WW...cc...WW..",
      "................",
      "................",
      ".....WW..WW.....",
      "................",
      "..##........##..",
      "......c..c......",
      "................",
      "................",
      "................",
    ],
  },
];

// ---------- случайные числа ----------

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- проверка шаблона ----------

const KNOWN = new Set([".", "#", "c", "b", "g", "p", "=", "o", "~", "W", "-", "?", "H", "R", "P", "B", "T", "X", "F", "L", "K", "D", "S", "J", "V", "Z", "O", "I", "Y"]);

// ошибки формата шаблона; пустой список, если шаблон годен
export function templateErrors(t: RoomTemplate): string[] {
  const err: string[] = [];
  const need = t.boss ? bossRows(t.floor, t.boss) : t.scene ? Math.max(10, Math.min(ROOM_ROWS, t.rows.length)) : ROOM_ROWS;
  if (t.rows.length !== need) err.push(`${t.id}: рядов ${t.rows.length}, нужно ${need}`);
  t.rows.forEach((r, i) => {
    if (r.length !== ROOM_COLS) err.push(`${t.id}: ряд ${i} длиной ${r.length}, нужно ${ROOM_COLS}`);
    for (const ch of r) if (!KNOWN.has(ch)) err.push(`${t.id}: ряд ${i}, неизвестная клетка «${ch}»`);
  });
  for (const row of [0, t.rows.length - 1]) {
    for (const col of [DOOR_COL0, DOOR_COL1]) {
      const ch = t.rows[row]?.[col];
      if (ch !== "." && ch !== "=") err.push(`${t.id}: клетка двери (${row}, ${col}) занята «${ch}»`);
    }
  }
  return err;
}

// ---------- проходимость ----------

// клетка, через которую танк не проедет никогда (разрушаемое считается проходимым)
function solid(ch: string): boolean {
  return "#W~oPBTXFJVZIY".includes(ch);
}

// поиск в ширину по 4 соседям от клетки; -1 там, где не доехать
export function cellDistances(grid: string[], from: { r: number; c: number }): number[][] {
  const dist = grid.map((row) => Array.from(row, () => -1));
  if (solid(grid[from.r][from.c])) return dist;
  const q: [number, number][] = [[from.r, from.c]];
  dist[from.r][from.c] = 0;
  for (let i = 0; i < q.length; i++) {
    const [r, c] = q[i];
    for (const [dr, dc] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nc < 0 || nr >= grid.length || nc >= grid[0].length) continue;
      if (dist[nr][nc] >= 0 || solid(grid[nr][nc])) continue;
      dist[nr][nc] = dist[r][c] + 1;
      q.push([nr, nc]);
    }
  }
  return dist;
}

// вход снизу, выход сверху; высота сетки у арен боссов больше
export function entryCell(grid: string[]): { r: number; c: number } {
  return { r: grid.length - 1, c: DOOR_COL0 };
}
export const EXIT_CELL = { r: 0, c: DOOR_COL0 };

// почему расставленная комната негодна; пустой список, если всё в порядке
export function gridErrors(grid: string[]): string[] {
  const err: string[] = [];
  const d = cellDistances(grid, entryCell(grid));
  if (d[EXIT_CELL.r][EXIT_CELL.c] < 0) err.push("от входа не доехать до выхода");
  let pockets = 0;
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) if (!solid(grid[r][c]) && d[r][c] < 0) pockets++;
  }
  if (pockets) err.push(`замкнутых клеток: ${pockets}`);
  return err;
}

// ---------- сборка комнаты ----------

// оформление комнаты, на езду не влияет: территория за стенами, пол, мелочь под гусеницами, стены, фонари
export type DecorKind =
  | "container" | "bunker" | "tree" | "rubble" | "wreck" // за стенами
  | "crater" | "oil" | "crack" | "plate" | "arrow" // пол
  | "tire" | "bags" | "scrap" // мелочь, давится гусеницами
  | "wire" | "pallets" | "lamp" // у стен; фонарь даёт пятно света
  | "tunnel"; // портал рельса в боковой стене

export interface Decor {
  kind: DecorKind;
  x: number;
  y: number;
  r: number; // размер
  a: number; // поворот
  s: number; // случайное 0..1 для оттенка и формы
  crushed?: boolean;
}

export const CRUSHABLE: ReadonlySet<DecorKind> = new Set(["tire", "bags", "scrap"]);

function buildDecor(grid: string[], H: number, rnd: () => number): Decor[] {
  const out: Decor[] = [];
  const rows = grid.length;
  const add = (kind: DecorKind, x: number, y: number, r: number, a = rnd() * Math.PI * 2) => out.push({ kind, x, y, r, a, s: rnd() });

  // за стенами: полоса по бокам, что видна на широком экране
  for (const side of [-1, 1]) {
    let y = -60 + rnd() * 120;
    while (y < H + 60) {
      const x = side < 0 ? -70 - rnd() * 190 : ROOM_W + 70 + rnd() * 190;
      const v = rnd();
      if (v < 0.26) add("container", x, y, 1, rnd() < 0.5 ? 0 : Math.PI / 2);
      else if (v < 0.4) add("bunker", x, y, 46 + rnd() * 16, 0);
      else if (v < 0.7) add("tree", x, y, 28 + rnd() * 18);
      else if (v < 0.9) add("rubble", x, y, 30 + rnd() * 24);
      else add("wreck", x, y, 1);
      y += 130 + rnd() * 140;
    }
  }

  // пол и мелочь: только на пустых клетках
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < ROOM_COLS; c++) {
      if (grid[r][c] !== ".") continue;
      const x = c * CELL + 15 + rnd() * (CELL - 30);
      const y = r * CELL + 15 + rnd() * (CELL - 30);
      const v = rnd();
      if (v < 0.04) add("crater", x, y, 26 + rnd() * 22);
      else if (v < 0.075) add("oil", x, y, 18 + rnd() * 20);
      else if (v < 0.13) add("crack", x, y, 30 + rnd() * 30);
      else if (v < 0.17) add("plate", c * CELL + CELL / 2, r * CELL + CELL / 2, CELL / 2 - 6, 0);
      else if (v < 0.2) add("tire", x, y, 11 + rnd() * 3);
      else if (v < 0.225) add("bags", x, y, 16);
      else if (v < 0.255) add("scrap", x, y, 13 + rnd() * 6);
    }
  }
  // разметка у дверей: стрелки «вперёд»
  add("arrow", ROOM_W / 2, 150, 34, -Math.PI / 2);
  add("arrow", ROOM_W / 2, H - 170, 34, -Math.PI / 2);

  // у боковых стен: колючка, штабеля поддонов; фонари парами напротив друг друга
  for (let r = 1; r < rows - 1; r++) {
    for (const c of [0, ROOM_COLS - 1]) {
      if (grid[r][c] !== ".") continue;
      if ([-1, 1].some((d) => grid[r][c + d] === "~")) continue;
      const x = c === 0 ? 40 : ROOM_W - 40;
      const v = rnd();
      if (v < 0.3) add("wire", x, r * CELL + CELL / 2, CELL / 2, Math.PI / 2);
      else if (v < 0.4) add("pallets", c === 0 ? 50 : ROOM_W - 50, r * CELL + CELL / 2, 22, 0);
    }
  }
  for (let r = 3; r < rows - 2; r += 4 + Math.floor(rnd() * 2)) {
    const left = rnd() < 0.5;
    if (grid[r][left ? 0 : ROOM_COLS - 1] === "~") continue; // фонарь не стоит в воде
    add("lamp", left ? 34 : ROOM_W - 34, r * CELL + rnd() * CELL, 230 + rnd() * 60, left ? 0 : Math.PI);
  }
  // рельс уходит в тоннели в боковых стенах
  const railRows = grid.map((row, r) => (row.includes("=") ? r : -1)).filter((r) => r >= 0);
  if (railRows.length) {
    const y = ((railRows[0] + railRows[railRows.length - 1] + 1) / 2) * CELL;
    add("tunnel", 0, y, 60, 0);
    add("tunnel", ROOM_W, y, 60, Math.PI);
  }
  return out;
}

export interface RoomInfo {
  template: string;
  floor: Floor;
  boss: BossRoom | null; // арена босса: номер комнаты этажа
  mirror: boolean;
  grid: string[]; // расставленная сетка после зеркала и клеток «?»
  doorTop: Rect;
  doorBottom: Rect;
  decor: Decor[];
  scenes?: Scene[]; // места на карте: одно, на время перехода между комнатами бывает два
}

export type RoomMap = WorldMap & { room: RoomInfo };

// ---------- комнаты-места ----------

// дерево и забор валятся от танка и взрыва, куст и стог сминаются; в «яме» разлетаются шины, барьеры и конусы
export type PropKind = "tree" | "fence" | "bush" | "hay" | "tires" | "hurdle" | "cone";
export interface Prop {
  kind: PropKind;
  x: number;
  y: number;
  r: number;
  a: number;
  s: number; // случайное 0..1 для облика
  fall?: number; // секунд с начала падения
  dir?: number; // куда падает
}
export interface Crow {
  x: number;
  y: number;
  a: number;
  s: number;
  fly: number; // секунд в полёте, 0: сидит
}
export interface SceneFire {
  x: number;
  y: number;
  k: number; // размер
  t: number; // сколько ещё гореть
  s: number;
}
export interface SceneWreck {
  x: number;
  y: number;
  a: number;
  r: number;
  s: number;
  t?: number; // на аренах: сколько секунд ещё горит
}
interface SceneBase {
  y: number; // сдвиг места по карте на время перехода
  w: number;
  h: number;
  mirror: boolean;
  seed: number;
  props: Prop[];
  fires: SceneFire[];
  wrecks: SceneWreck[];
}
export interface VillageScene extends SceneBase {
  kind: "village";
  houses: Rect[];
  ruins: Rect[];
  plane: { x: number; y: number; dir: number; len: number; span: number; wing: number } | null;
  puddles: { x: number; y: number; r: number; a: number }[];
  flag: Vec;
  crows: Crow[];
  live: { flash: number; flashX: number; nextFlash: number }; // вспышки далёкого боя
}
// самый узкий проезд на аренах: танк игрока (46 px, самый большой 66) проходит с запасом на поворот
export const LANE = 80;
export const rectGap = (a: Rect, b: Rect) => Math.hypot(Math.max(0, a.x - b.x - b.w, b.x - a.x - a.w), Math.max(0, a.y - b.y - b.h, b.y - a.y - a.h));
export const LIFT_RISE = 0.75; // за столько секунд площадка поднимается
export const LIFT_HALF = 53; // половина проёма люка
// подъёмник под полем: створки расходятся, площадка везёт наверх врага или ящик, вниз увозит остовы
export interface Hatch extends Vec {
  no: number; // 0: платформа босса, на створках знак арены
  half: number; // половина проёма
  open: number; // створки: 0 закрыты, 1 разошлись
  call: number; // секунд до подъёма; 0: никого не ждёт
  rise: number; // площадка: 0 внизу, 1 вровень с полом
  gift: boolean; // наверху или в пути ящик: люк занят, маяки зелёные
  wreck: SceneWreck | null; // остов, который площадка увозит вниз
}
// ров поперёк арены: танкам не проехать, снаряды летят над водой
export interface Moat {
  bed: Rect[]; // русло вместе с тем, что под мостами
  water: Rect[]; // открытая вода
  bridges: (Rect & { horiz: boolean })[]; // horiz: едут слева направо
  rings: (Vec & { t: number })[]; // круги от взрывов на воде, t: сколько осталось
}
// мостовой кран над двором: балка ходит вдоль поля, тележка вдоль балки
export interface Crane {
  x: number;
  y: number;
  stage: "wait" | "go" | "aim" | "back";
  t: number; // секунд в этой фазе
  target: Rect | null; // куда ляжет контейнер
  load: number | null; // раскраска контейнера на крюке
  left: number; // сколько контейнеров ещё сбросит в этой комнате
}
// хозяин арены босса: где он ждёт и как выходит
export interface BossSite {
  kind: "heli" | "super" | "citadel";
  parked: boolean; // вертолёт ещё стоит на площадке, рисует его сама арена
  lift: Hatch | null; // большая платформа «Бункера» в середине поля
  broken: boolean; // «Цитадель» снесла ворота
  t: number; // секунд с начала выхода; 0: ещё не начался
  at: Vec; // сюда на выходе светят прожекторы
}
const BOSS_SITES: Partial<Record<ArenaStyle["floor"], BossSite["kind"]>> = { pad: "heli", forge: "super", gates: "citadel" };
export const BOSS_LIFT = 104; // половина проёма платформы «Бункера»
export const HOST_SIZE = 2.1; // вертолёт-босс во столько раз крупнее обычного

export interface PitScene extends SceneBase {
  kind: "pit";
  floor: ArenaStyle["floor"];
  boss: BossSite | null;
  hulk: (Vec & { dir: number }) | null; // сбитый вертолёт; dir: куда смотрит нос
  tower: Vec | null; // вышка: над ней кружит радар
  posts: Vec[]; // колонны литейной или постаменты «Цитадели»
  hub: Vec; // середина поля
  champion: 1 | -1 | 0; // остов чемпиона в середине: куда смотрит его нос; 0: остова нет
  moat: Moat | null;
  crane: Crane | null;
  bowls: Vec[]; // огненные чаши
  hatches: Hatch[];
  show: {
    cheer: number; // восторг трибун 0..1
    flare: number; // секунд чаши горят высоко
    exit: boolean; // ворота вперёд открыты
    snaps: { x: number; y: number; t: number }[]; // вспышки фотокамер
    beams: Vec[]; // куда светят два подвижных прожектора
  };
}
export type Scene = VillageScene | PitScene;

// дороги деревни ломаными: главная от двери к двери в обход самолёта и поперечная улица
export function villageRoads(w: number, h: number, mirror: boolean): Vec[][] {
  const raw: [number, number][][] = [
    [[800, h + 30], [785, h - 150], [590, h - 310], [470, h - 520], [510, 370], [700, 215], [800, 90], [800, -30]],
    [[-30, 345], [240, 355], [510, 370], [860, 345], [1240, 365], [w + 30, 350]],
  ];
  return raw.map((p) => {
    const q = p.map(([x, y]) => ({ x: mirror ? w - x : x, y }));
    const out: Vec[] = [];
    for (let i = 0; i + 1 < q.length; i++) {
      const [a, b, c, d] = [q[Math.max(0, i - 1)], q[i], q[i + 1], q[Math.min(q.length - 1, i + 2)]];
      for (let k = 0; k < 14; k++) {
        const t = k / 14;
        const f = (m: number, n: number, o: number, r: number) =>
          0.5 * (2 * n + (o - m) * t + (2 * m - 5 * n + 4 * o - r) * t * t + (3 * n - m - 3 * o + r) * t * t * t);
        out.push({ x: f(a.x, b.x, c.x, d.x), y: f(a.y, b.y, c.y, d.y) });
      }
    }
    out.push(q[q.length - 1]);
    return out;
  });
}

export function roadDistance(roads: Vec[][], x: number, y: number): number {
  let best = Infinity;
  for (const r of roads) for (const p of r) best = Math.min(best, Math.hypot(p.x - x, p.y - y));
  return best;
}

type PushFn = (x: number, y: number, w: number, h: number, kind: Obstacle["kind"], hp: number, extra?: Partial<Obstacle>) => void;

function buildVillage(grid: string[], mirror: boolean, seed: number, push: PushFn, rnd: () => number): VillageScene {
  const W = ROOM_W;
  const H = grid.length * CELL;
  const roads = villageRoads(W, H, mirror);
  const props: Prop[] = [];
  const fires: SceneFire[] = [];
  const prop = (kind: PropKind, x: number, y: number, r: number, a = 0) => props.push({ kind, x, y, r, a, s: rnd() });

  const houses = mergeCells(grid, "H").map((b) => ({ x: b.c * CELL + 12, y: b.r * CELL + 14, w: b.w * CELL - 24, h: b.h * CELL - 28 }));
  for (const q of houses) push(q.x, q.y, q.w, q.h, "crate", 160, { look: "house" });

  // руины: стены из кусков, вход со стороны середины комнаты, часть кладки уже выбита
  const ruins = mergeCells(grid, "R").map((b) => ({ x: b.c * CELL + 10, y: b.r * CELL + 10, w: b.w * CELL - 20, h: b.h * CELL - 20 }));
  const T = 20;
  for (const q of ruins) {
    const inner = q.x + q.w / 2 < W / 2 ? 1 : -1;
    const side = (len: number, open: boolean, put: (from: number, size: number) => void) => {
      const n = Math.max(3, Math.round(len / 48));
      const step = len / n;
      const mid = Math.floor(n / 2);
      for (let i = 0; i < n; i++) {
        if (open && Math.abs(i + 0.5 - n / 2) < 1.6) continue;
        if (!open && i !== mid && rnd() < 0.2) continue;
        put(i * step, step);
      }
    };
    side(q.w, false, (f, z) => push(q.x + f, q.y, z, T, "crate", 45, { look: "wall" }));
    side(q.w, false, (f, z) => push(q.x + f, q.y + q.h - T, z, T, "crate", 45, { look: "wall" }));
    const inH = q.h - T * 2;
    side(inH, inner < 0, (f, z) => push(q.x, q.y + T + f, T, z, "crate", 45, { look: "wall" }));
    side(inH, inner > 0, (f, z) => push(q.x + q.w - T, q.y + T + f, T, z, "crate", 45, { look: "wall" }));
    fires.push({ x: q.x + q.w * (0.3 + rnd() * 0.4), y: q.y + q.h * 0.42, k: 0.8, t: 1e9, s: rnd() });
  }

  for (const b of mergeCells(grid, "B")) {
    push(b.c * CELL + 14, b.r * CELL + 22, 34, 34, "steel", Infinity, { look: "block" });
    push(b.c * CELL + 54, b.r * CELL + 44, 34, 34, "steel", Infinity, { look: "block" });
  }

  // самолёт: фюзеляж поперёк комнаты, крыло там, где клетки «P» выше и ниже фюзеляжа
  let plane: VillageScene["plane"] = null;
  const cells: { r: number; c: number }[] = [];
  grid.forEach((row, r) => Array.from(row).forEach((ch, c) => ch === "P" && cells.push({ r, c })));
  if (cells.length) {
    const r0 = Math.min(...cells.map((k) => k.r));
    const r1 = Math.max(...cells.map((k) => k.r)) + 1;
    const c0 = Math.min(...cells.map((k) => k.c));
    const c1 = Math.max(...cells.map((k) => k.c)) + 1;
    const wing = (cells.find((k) => k.r === r0)?.c ?? c0) * CELL + CELL / 2;
    const x = ((c0 + c1) / 2) * CELL;
    const y = ((r0 + r1) / 2) * CELL;
    const len = (c1 - c0) * CELL - 30;
    const span = (r1 - r0) * CELL - 10;
    const dir = wing > x ? 1 : -1;
    plane = { x, y, dir, len, span, wing };
    push(x - len / 2, y - 33, len, 66, "steel", Infinity, { look: "plane" });
    push(wing - 42, y - span / 2, 84, span / 2 - 33, "steel", Infinity, { look: "plane" });
    push(wing - 42, y + 33, 84, span / 2 - 33, "steel", Infinity, { look: "plane" });
    push(x - dir * (len / 2 - 28) - 22, y - 72, 44, 144, "steel", Infinity, { look: "plane" });
    fires.push({ x: wing + dir * 34, y: y - 78, k: 1.25, t: 1e9, s: rnd() });
    fires.push({ x: x - dir * 60, y: y + 6, k: 0.8, t: 1e9, s: rnd() });
  }

  // заборы вокруг дворов: куски по 40, на дорогах и у стен их нет
  const free = (x: number, y: number, pad: number) =>
    x > 60 && y > 60 && x < W - 60 && y < H - 60 && !"cbB".includes(grid[Math.floor(y / CELL)][Math.floor(x / CELL)]) &&
    ![...houses, ...ruins].some((q) => x > q.x - pad && x < q.x + q.w + pad && y > q.y - pad && y < q.y + q.h + pad) &&
    !(plane && Math.abs(x - plane.x) < plane.len / 2 + pad && Math.abs(y - plane.y) < plane.span / 2 + pad);
  for (const q of houses) {
    const down = q.y < H / 2 ? 1 : -1;
    const fy = down > 0 ? q.y + q.h + 52 : q.y - 48;
    for (let x = q.x - 20; x < q.x + q.w + 20; x += 42) {
      if (rnd() < 0.8 && free(x + 20, fy, 20) && roadDistance(roads, x + 20, fy) > 62) prop("fence", x + 20, fy, 21, 0);
    }
    const sx = q.x + q.w / 2 < W / 2 ? q.x + q.w + 44 : q.x - 44;
    for (let y = q.y; y < q.y + q.h; y += 42) {
      if (rnd() < 0.75 && free(sx, y + 20, 20) && roadDistance(roads, sx, y + 20) > 62) prop("fence", sx, y + 20, 21, Math.PI / 2);
    }
  }

  // зелень: деревья в стороне от дорог, кусты и стога помельче
  const scatter = (kind: PropKind, n: number, r0: number, r1: number, road: number, gap: number) => {
    for (let i = 0, put = 0; i < n * 30 && put < n; i++) {
      const x = 60 + rnd() * (W - 120);
      const y = 70 + rnd() * (H - 140);
      const r = r0 + rnd() * (r1 - r0);
      if (!free(x, y, r * 0.7) || roadDistance(roads, x, y) < road + r) continue;
      if (Math.abs(x - W / 2) < 170 && y > H - 240) continue; // место у входа
      if (props.some((p) => Math.hypot(p.x - x, p.y - y) < gap + (p.kind === "fence" ? 14 : p.r))) continue;
      prop(kind, x, y, r, rnd() * Math.PI * 2);
      put++;
    }
  };
  scatter("tree", 17, 34, 50, 44, 40);
  scatter("bush", 18, 13, 20, 40, 18);
  scatter("hay", 4, 22, 26, 46, 40);

  const crows: Crow[] = [];
  for (let g = 0; g < 3; g++) {
    for (let i = 0; i < 30; i++) {
      const x = 200 + rnd() * (W - 400);
      const y = 180 + rnd() * (H - 520);
      if (!free(x, y, 50)) continue;
      for (let k = 0; k < 5; k++) crows.push({ x: x + (rnd() - 0.5) * 110, y: y + (rnd() - 0.5) * 80, a: rnd() * 6.28, s: rnd(), fly: 0 });
      break;
    }
  }
  const puddles: VillageScene["puddles"] = [];
  for (let i = 0; i < 60 && puddles.length < 6; i++) {
    const rd = roads[i % 2];
    const p = rd[4 + Math.floor(rnd() * (rd.length - 8))];
    const x = p.x + (rnd() - 0.5) * 60;
    const y = p.y + (rnd() - 0.5) * 50;
    if (!free(x, y, 40) || puddles.some((q) => Math.hypot(q.x - x, q.y - y) < 190)) continue;
    puddles.push({ x, y, r: 24 + rnd() * 26, a: rnd() * 3 });
  }
  const fx = mirror ? W - 1090 : 1090;
  return {
    kind: "village", y: 0, w: W, h: H, mirror, seed, houses, ruins, plane, puddles,
    flag: { x: fx, y: 70 }, props, crows, fires, wrecks: [],
    live: { flash: 0, flashX: W / 2, nextFlash: 2 },
  };
}

// за стенами деревни лес и остовы; внутри фонари у входа и на улице
function villageDecor(H: number, rnd: () => number): Decor[] {
  const out: Decor[] = [];
  for (const side of [-1, 1]) {
    for (let y = -80; y < H + 80; y += 46 + rnd() * 40) {
      const x = side < 0 ? -58 - rnd() * 230 : ROOM_W + 58 + rnd() * 230;
      out.push({ kind: rnd() < 0.07 ? "wreck" : "tree", x, y, r: 34 + rnd() * 22, a: rnd() * 6.28, s: rnd() });
    }
  }
  out.push({ kind: "lamp", x: 34, y: 300, r: 260, a: 0, s: rnd() });
  out.push({ kind: "lamp", x: ROOM_W - 34, y: H - 240, r: 260, a: Math.PI, s: rnd() });
  return out;
}

export const VILLAGE_TEMPLATE: RoomTemplate = {
  id: "arena-village",
  floor: 1,
  tier: 1,
  scene: "village",
  sample: true,
  rows: [
    "................",
    ".HHH.....HH.RRR.",
    ".HHH.....HH.RRR.",
    ".....c..........",
    "..b......P......",
    "......PPPPPP..B.",
    ".RRR.....P......",
    ".RRR........HHH.",
    ".RRR.....B..HHH.",
    ".....c......c.b.",
    "................",
  ],
};

export function villageRoom(seed: number): RoomMap {
  return buildRoom(VILLAGE_TEMPLATE, seed, mulberry32(seed ^ 0x51ab)() < 0.5);
}

// Арена: по краю комнаты трибуны, бронестена и шины, поле внутри; ворота в середине верха и низа.
// titan: половина ширины ворот «Цитадели» в верхней стене, pad: радиус вертолётной площадки
export const PIT = { side: 128, top: 118, bottom: 126, gate: 100, ring: 290, titan: 290, pad: 250 };
// половина ширины верхних ворот
export const topGate = (floor: ArenaStyle["floor"]) => (floor === "gates" ? PIT.titan : PIT.gate);

function buildMoat(grid: string[]): Moat | null {
  const rects = (g: string[], ch: string): Rect[] => mergeCells(g, ch).map((b) => ({ x: b.c * CELL, y: b.r * CELL, w: b.w * CELL, h: b.h * CELL }));
  const water = rects(grid, "~");
  if (!water.length) return null;
  const wet = (r: number, c: number) => grid[r]?.[c] === "~";
  const bridges = mergeCells(grid, "-").map((b) => ({
    x: b.c * CELL, y: b.r * CELL, w: b.w * CELL, h: b.h * CELL,
    // едут поперёк воды: она выше и ниже моста, значит едут вбок
    horiz: wet(b.r - 1, b.c) || wet(b.r + b.h, b.c),
  }));
  return { water, bridges, rings: [], bed: rects(grid.map((row) => row.replaceAll("-", "~")), "~") };
}

function buildPit(grid: string[], mirror: boolean, seed: number, push: PushFn, rnd: () => number, style: ArenaStyle = { floor: "concrete" }): PitScene {
  const W = ROOM_W;
  const H = grid.length * CELL;
  const taken: Rect[] = [];
  const put = (x: number, y: number, w: number, h: number, hp: number, look: NonNullable<Obstacle["look"]>) => {
    push(x - w / 2, y - h / 2, w, h, hp === Infinity ? "steel" : "crate", hp, { look });
    taken.push({ x: x - w / 2, y: y - h / 2, w, h });
  };
  const stand = (x: number, y: number, w: number, h: number) => push(x, y, w, h, "steel", Infinity, { look: "stand" });
  stand(0, 0, PIT.side, H);
  stand(W - PIT.side, 0, PIT.side, H);
  const wide = topGate(style.floor);
  for (const m of [0, 1]) {
    stand(m ? W / 2 + wide : PIT.side, 0, W / 2 - wide - PIT.side, PIT.top);
    stand(m ? W / 2 + PIT.gate : PIT.side, H - PIT.bottom, W / 2 - PIT.gate - PIT.side, PIT.bottom);
  }
  if (style.floor === "gates") push(W / 2 - wide, 0, wide * 2, PIT.top, "steel", Infinity, { look: "titan" });
  const boxes = (ch: string) => mergeCells(grid, ch).map((b) => ({ x: (b.c + b.w / 2) * CELL, y: (b.r + b.h / 2) * CELL, w: b.w, h: b.h }));
  const dir = mirror ? -1 : 1;

  const x = boxes("X")[0];
  const hub = x ? { x: x.x, y: x.y } : { x: W / 2, y: (PIT.top + H - PIT.bottom) / 2 };
  if (x) put(hub.x, hub.y, 372, 152, Infinity, "champion");
  // хозяева арен боссов и их постройки
  const host = BOSS_SITES[style.floor];
  const hatch = (at: Vec, no: number, half: number): Hatch => ({ x: at.x, y: at.y, no, half, open: 0, call: 0, rise: 0, gift: false, wreck: null });
  const at = host === "citadel" ? { x: W / 2, y: PIT.top } : { ...hub };
  const boss: BossSite | null = host ? { kind: host, parked: host === "heli", lift: host === "super" ? hatch(hub, 0, BOSS_LIFT) : null, broken: false, t: 0, at } : null;
  const v = boxes("V")[0];
  const tower = v ? { x: v.x, y: v.y } : null;
  if (tower) put(tower.x, tower.y, 176, 176, Infinity, "tower");
  const posts: Vec[] = [];
  for (const [ch, size, look] of [["I", 84, "pillar"], ["Y", 150, "plinth"]] as const) {
    for (const b of boxes(ch)) {
      put(b.x, b.y, size, size, Infinity, look);
      posts.push({ x: b.x, y: b.y });
    }
  }
  for (const b of boxes("O")) put(b.x, b.y, 176, 72, 70, "fuel");
  const z = boxes("Z")[0];
  const hulk = z ? { x: z.x, y: z.y, dir } : null;
  if (hulk) {
    // фюзеляж, хвостовая балка и крыло поперёк
    put(hulk.x + dir * 42, hulk.y, 196, 64, Infinity, "hulk");
    put(hulk.x - dir * 98, hulk.y, 92, 24, Infinity, "hulk");
    put(hulk.x + dir * 34, hulk.y, 52, 146, Infinity, "hulk");
  }
  const moat = buildMoat(grid);
  if (moat) taken.push(...moat.bed);
  // штабели у стены начинаются от шин
  for (const b of boxes("#")) {
    const l = Math.max(PIT.side + 4, b.x - (b.w * CELL) / 2 + 9);
    const r = Math.min(W - PIT.side - 4, b.x + (b.w * CELL) / 2 - 9);
    put((l + r) / 2, b.y, r - l, b.h * CELL - 18, Infinity, "stack");
  }
  // чаши чуть дальше от остова: между ними проезжает любой танк
  const bowls = boxes("F").map((b) => ({ x: b.x + Math.sign(b.x - hub.x) * 14, y: b.y + Math.sign(b.y - hub.y) * 12 }));
  for (const b of bowls) put(b.x, b.y, 36, 36, Infinity, "bowl");
  for (const b of boxes("K")) put(b.x, b.y, b.w > b.h ? 176 : 76, b.w > b.h ? 76 : 176, 170, "box");
  for (const b of boxes("J")) put(b.x + (rnd() - 0.5) * 20, b.y + (rnd() - 0.5) * 20, 44, 44, Infinity, "hedgehog");
  // блоки и мешки: по одному на клетку вдоль длинной стороны
  for (const [ch, hp, look] of [["D", 60, "concrete"], ["S", 40, "bags"]] as const) {
    for (const b of boxes(ch)) {
      const tall = b.h > b.w;
      const n = Math.max(b.w, b.h);
      const jog = (rnd() - 0.5) * 24;
      for (let i = 0; i < n; i++) {
        const k = (i - (n - 1) / 2) * (CELL - 3);
        put(b.x + (tall ? jog : k), b.y + (tall ? k : jog), tall ? 32 : 94, tall ? 94 : 32, hp, look);
      }
    }
  }
  const hatches: Hatch[] = boxes("L").map((b, i) => hatch(b, i + 1, LIFT_HALF));
  // на площадке, платформе босса и дороге к воротам мелочь не валяется
  const clear = (px: number, py: number) =>
    style.floor === "pad" ? Math.hypot(px - hub.x, py - hub.y) < PIT.pad + 40 || Math.abs(px - W / 2) < 90
    : style.floor === "forge" ? Math.abs(px - hub.x) < 360 && Math.abs(py - hub.y) < 400
    : style.floor === "gates" && Math.abs(px - W / 2) < 330;

  const props: Prop[] = [];
  const free = (px: number, py: number, pad: number) =>
    !clear(px, py) && px > PIT.side + pad && px < W - PIT.side - pad && py > PIT.top + pad && py < H - PIT.bottom - pad &&
    !"cb?".includes(grid[Math.floor(py / CELL)][Math.floor(px / CELL)]) &&
    !taken.some((q) => px > q.x - pad && px < q.x + q.w + pad && py > q.y - pad && py < q.y + q.h + pad) &&
    !hatches.some((q) => Math.abs(q.x - px) < 60 + pad && Math.abs(q.y - py) < 60 + pad) &&
    !props.some((q) => Math.hypot(q.x - px, q.y - py) < q.r + pad + 4);
  const prop = (kind: PropKind, px: number, py: number, r: number, a: number) => {
    if (free(px, py, r)) props.push({ kind, x: px, y: py, r, a, s: rnd() });
  };
  // барьеры коридором у ворот, конусы у люков, шины у стен и укрытий
  for (const [gy, d] of [[PIT.top + 74, 1], [H - PIT.bottom - 74, -1]]) {
    for (const sx of [-1, 1]) for (let i = 0; i < 2; i++) prop("hurdle", W / 2 + sx * (142 + i * 46), gy + d * i * 16, 21, sx * d * 0.35);
  }
  for (const q of hatches) for (const [dx, dy] of [[-78, -70], [78, 70], [78, -70]]) prop("cone", q.x + dx, q.y + dy, 9, rnd() * 6);
  for (let i = 0; i < 260 && props.filter((p) => p.kind === "tires").length < 13; i++) {
    const px = PIT.side + rnd() * (W - PIT.side * 2);
    const py = PIT.top + rnd() * (H - PIT.top - PIT.bottom);
    const far = Math.hypot(px - hub.x, py - hub.y);
    if ((far > PIT.ring + 46 || !x) && Math.abs(px - W / 2) > 130) prop("tires", px, py, 16 + rnd() * 3, rnd() * 6);
  }
  return {
    kind: "pit", y: 0, w: W, h: H, mirror, seed, props, hub, floor: style.floor, boss, hulk, tower, posts, champion: x ? dir : 0, moat, bowls, hatches, wrecks: [],
    crane: style.crane ? { x: hub.x, y: PIT.top + 90, stage: "wait", t: 0, target: null, load: rnd(), left: 5 } : null,
    fires: x
      ? [
          { x: hub.x - dir * 104, y: hub.y - 14, k: 1.25, t: 1e9, s: rnd() },
          { x: hub.x + dir * 58, y: hub.y + 34, k: 0.55, t: 1e9, s: rnd() },
        ]
      : hulk
        ? [{ x: hulk.x + dir * 18, y: hulk.y - 6, k: 0.85, t: 1e9, s: rnd() }]
        : [],
    show: { cheer: 0.5, flare: 0, exit: false, snaps: [], beams: [{ x: W / 2, y: H - 120 }, { ...hub }] },
  };
}

// арена по имени из ссылки ?room=
export function arenaRoom(id: string, seed: number): RoomMap {
  const t = ROOM_TEMPLATES.find((q) => q.id === `arena-${id}`) ?? ROOM_TEMPLATES[0];
  return buildRoom(t, seed, mulberry32(seed ^ 0x51ab)() < 0.5);
}

// прямоугольники из одинаковых клеток: жадно, ряд за рядом
function mergeCells(grid: string[], ch: string): { r: number; c: number; w: number; h: number }[] {
  const used = grid.map((row) => Array.from(row, () => false));
  const out: { r: number; c: number; w: number; h: number }[] = [];
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) {
      if (grid[r][c] !== ch || used[r][c]) continue;
      let w = 1;
      while (c + w < grid[r].length && grid[r][c + w] === ch && !used[r][c + w]) w++;
      let h = 1;
      outer: while (r + h < grid.length) {
        for (let k = 0; k < w; k++) if (grid[r + h][c + k] !== ch || used[r + h][c + k]) break outer;
        h++;
      }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) used[r + y][c + x] = true;
      out.push({ r, c, w, h });
    }
  }
  return out;
}

function resolveRandom(rows: string[], rnd: () => number): string[] {
  return rows.map((row) =>
    Array.from(row, (ch) => {
      if (ch !== "?") return ch;
      const v = rnd();
      return v < 0.45 ? "c" : v < 0.6 ? "b" : v < 0.7 ? "g" : ".";
    }).join(""),
  );
}

// клетка задевает прямоугольник (с запасом pad)
function cellHits(q: Rect, r: number, c: number, pad = 0): boolean {
  return c * CELL < q.x + q.w + pad && (c + 1) * CELL > q.x - pad && r * CELL < q.y + q.h + pad && (r + 1) * CELL > q.y - pad;
}

// сетка после того, как открылись канал и доки, а ворота шлюза сломаны: проходимость нужна и тогда
export function gridWithSites(map: RoomMap): string[] {
  const p = map.port;
  const sites: Rect[] = [...(p?.canalSite ? [p.canalSite] : []), ...(p?.dockSites ?? [])];
  return map.room.grid.map((row, r) => Array.from(row, (ch, c) => (sites.some((q) => cellHits(q, r, c)) ? "~" : ch)).join(""));
}

// Порт: глубокая вода, мелководье в четверть клетки у берега, набережные, мосты и маяк за стеной
const SUB = 4;
const SHORE = CELL / SUB;
function buildPort(grid: string[], mirror: boolean, canal?: Rect, docks?: PortDock[]): PortLayout {
  const rows = grid.length;
  const at = (r: number, c: number) => grid[r]?.[c]; // за краем комнаты undefined: море продолжается
  // мелкая сетка: d — глубоко, s — у берега
  const fine: string[] = [];
  for (let y = 0; y < rows * SUB; y++) {
    let line = "";
    for (let x = 0; x < ROOM_COLS * SUB; x++) {
      if (at(Math.floor(y / SUB), Math.floor(x / SUB)) !== "~") {
        line += ".";
        continue;
      }
      let shore = false;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const ch = at(Math.floor((y + dy) / SUB), Math.floor((x + dx) / SUB));
          if (ch !== undefined && ch !== "~") shore = true;
        }
      }
      line += shore ? "s" : "d";
    }
    fine.push(line);
  }
  const rects = (g: string[], ch: string, k: number): Rect[] => mergeCells(g, ch).map((b) => ({ x: b.c * k, y: b.r * k, w: b.w * k, h: b.h * k }));

  const quays: Rect[] = [];
  const Q = 14;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < ROOM_COLS; c++) {
      if (grid[r][c] !== "~") continue;
      const land = (ch: string | undefined) => ch !== undefined && ch !== "~" && ch !== "-";
      const x = c * CELL;
      const y = r * CELL;
      if (land(at(r - 1, c))) quays.push({ x, y: y - Q, w: CELL, h: Q });
      if (land(at(r + 1, c))) quays.push({ x, y: y + CELL, w: CELL, h: Q });
      if (land(at(r, c - 1))) quays.push({ x: x - Q, y, w: Q, h: CELL });
      if (land(at(r, c + 1))) quays.push({ x: x + CELL, y, w: Q, h: CELL });
    }
  }

  // мост заходит на берег на 12 px; едут поперёк воды, что по его бокам
  const bridges = mergeCells(grid, "-").map((b) => {
    const horiz = at(b.r - 1, b.c) === "~" || at(b.r + b.h, b.c) === "~";
    const lap = 12;
    return {
      x: b.c * CELL - (horiz ? lap : 0),
      y: b.r * CELL - (horiz ? 0 : lap),
      w: b.w * CELL + (horiz ? lap * 2 : 0),
      h: b.h * CELL + (horiz ? 0 : lap * 2),
      horiz,
    };
  });

  let seaRows = 0;
  while (seaRows < rows && grid[seaRows][0] === "~") seaRows++;
  return {
    deep: rects(fine, "d", SHORE),
    shallow: rects(fine, "s", SHORE),
    water: rects(grid, "~", CELL),
    quays,
    piers: [],
    bridges,
    lights: [mirror ? { x: -84, y: 130, flip: true } : { x: ROOM_W + 84, y: 130 }],
    sea: { y: seaRows * CELL },
    ...(canal ? { canalSite: canal } : {}),
    ...(docks ? { dockSites: docks } : {}),
  };
}

// ров для движка та же глубокая вода, что в Порту, но рисует его сама арена
function moatPort(m: Moat): PortLayout {
  return { deep: m.water, shallow: [], water: m.water, quays: [], piers: [], bridges: m.bridges, lights: [], sea: { y: 0 }, moat: true };
}
const DRY: PortLayout = { deep: [], shallow: [], water: [], quays: [], piers: [], bridges: [], lights: [], sea: { y: 0 }, moat: true };

// вода двух комнат на время перехода; канал и доки прошлой арены едут вместе с ней
function stackPorts(upper: PortLayout, lower: PortLayout, dy: number): PortLayout {
  const down = <R extends { y: number }>(q: R): R => ({ ...q, y: q.y + dy });
  return {
    ...upper,
    deep: [...upper.deep, ...lower.deep.map(down)],
    shallow: [...upper.shallow, ...lower.shallow.map(down)],
    water: [...upper.water, ...lower.water.map(down)],
    quays: [...upper.quays, ...lower.quays.map(down)],
    bridges: [...upper.bridges, ...lower.bridges.map(down)],
    lights: [...upper.lights, ...lower.lights.map(down)],
    ...(lower.canal ? { canal: { ...lower.canal, rect: down(lower.canal.rect), lock: down(lower.canal.lock) } } : {}),
    ...(lower.docks ? { docks: { ...lower.docks, sites: lower.docks.sites.map(down) } } : {}),
  };
}

// карта комнаты по шаблону: зеркало, случайные клетки, неровные края блоков, точки появления.
// Блоки только сжимаются внутрь своих клеток, поэтому проходы шаблона никогда не сужаются.
export function buildRoom(t: RoomTemplate, seed: number, mirror: boolean): RoomMap {
  const rnd = mulberry32(seed);
  const base = mirror ? t.rows.map((r) => Array.from(r).reverse().join("")) : t.rows;
  const grid = resolveRandom(base, rnd);
  const rows = grid.length;
  const H = rows * CELL;
  const obstacles: Obstacle[] = [];
  const push = (x: number, y: number, w: number, h: number, kind: Obstacle["kind"], hp: number, extra?: Partial<Obstacle>) =>
    obstacles.push({ x, y, w, h, kind, hp, maxHp: hp, destroyed: false, shade: rnd(), ...extra });

  // сталь и склады: слитые прямоугольники, края отступают внутрь на 4-22 px
  if (t.scene !== "pit") for (const ch of ["#", "W"] as const) {
    for (const b of mergeCells(grid, ch)) {
      const inset = () => 4 + rnd() * 18;
      const l = inset();
      const rr = inset();
      const tp = inset();
      const bt = inset();
      const x = b.c * CELL + l;
      const y = b.r * CELL + tp;
      push(x, y, b.w * CELL - l - rr, b.h * CELL - tp - bt, "steel", Infinity, ch === "W" ? { ware: true } : undefined);
    }
  }

  const scene = t.scene === "pit" ? buildPit(grid, mirror, seed, push, rnd, t.arena) : t.scene ? buildVillage(grid, mirror, seed, push, rnd) : null;

  // место мелочи внутри клетки; на аренах она не сужает проезды, а если встать негде, её нет
  const place = (x0: number, y0: number, w: number, h: number, m: number): [number, number] | null => {
    for (let i = 0; i < 40; i++) {
      const wide = scene?.kind === "pit" ? i * 2 : 0;
      const x = x0 + m - wide + rnd() * (CELL - m * 2 + wide * 2 - w);
      const y = y0 + m - wide + rnd() * (CELL - m * 2 + wide * 2 - h);
      if (scene?.kind !== "pit") return [x, y];
      const q = { x, y, w, h };
      const onHatch = scene.hatches.some((k) => rectGap(q, { x: k.x - k.half, y: k.y - k.half, w: k.half * 2, h: k.half * 2 }) < 30);
      if (!onHatch && ![...obstacles, ...(scene.moat?.water ?? [])].some((o) => rectGap(q, o) < LANE)) return [x, y];
    }
    return null;
  };
  // ящики: в клетке от одного до четырёх, вплотную, со случайным местом внутри клетки
  const cw = 34;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < ROOM_COLS; c++) {
      const ch = grid[r][c];
      const x0 = c * CELL;
      const y0 = r * CELL;
      if (ch === "c") {
        const cols = 1 + Math.floor(rnd() * 2);
        const rows = 1 + Math.floor(rnd() * 2);
        const gw = cols * cw + (cols - 1) * 6;
        const gh = rows * cw + (rows - 1) * 6;
        const at = place(x0, y0, gw, gh, 8);
        if (!at) continue;
        const [gx, gy] = at;
        for (let i = 0; i < cols; i++) for (let k = 0; k < rows; k++) push(gx + i * (cw + 6), gy + k * (cw + 6), cw, cw, "crate", 30);
      } else if (ch === "b" || ch === "g") {
        const s = 28;
        const at = place(x0, y0, s, s, 12);
        if (at) push(at[0], at[1], s, s, ch === "g" ? "gas" : "barrel", 1);
      }
    }
  }

  // опоры: парами по порядку в ряду, между ними бьёт дуга
  const pylons: { a: Obstacle; b: Obstacle }[] = [];
  for (let r = 0; r < rows; r++) {
    const cols: number[] = [];
    for (let c = 0; c < ROOM_COLS; c++) if (grid[r][c] === "p") cols.push(c);
    for (let i = 0; i + 1 < cols.length; i += 2) {
      const s = 26;
      const y = r * CELL + (CELL - s) / 2;
      push(cols[i] * CELL + (CELL - s) / 2, y, s, s, "pylon", 300);
      const a = obstacles[obstacles.length - 1];
      push(cols[i + 1] * CELL + (CELL - s) / 2, y, s, s, "pylon", 300);
      pylons.push({ a, b: obstacles[obstacles.length - 1] });
    }
  }

  // отстойники: круг по рамке каждой группы клеток «o»
  const pools: { x: number; y: number; r: number }[] = [];
  const seen = grid.map((row) => Array.from(row, () => false));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < ROOM_COLS; c++) {
      if (grid[r][c] !== "o" || seen[r][c]) continue;
      let minR = r;
      let maxR = r;
      let minC = c;
      let maxC = c;
      const q: [number, number][] = [[r, c]];
      seen[r][c] = true;
      for (let i = 0; i < q.length; i++) {
        const [y, x] = q[i];
        minR = Math.min(minR, y);
        maxR = Math.max(maxR, y);
        minC = Math.min(minC, x);
        maxC = Math.max(maxC, x);
        for (const [dy, dx] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const ny = y + dy;
          const nx = x + dx;
          if (ny < 0 || nx < 0 || ny >= rows || nx >= ROOM_COLS || seen[ny][nx] || grid[ny][nx] !== "o") continue;
          seen[ny][nx] = true;
          q.push([ny, nx]);
        }
      }
      const w = (maxC - minC + 1) * CELL;
      const h = (maxR - minR + 1) * CELL;
      pools.push({ x: minC * CELL + w / 2, y: minR * CELL + h / 2, r: (Math.min(w, h) / 2) * 0.9 });
    }
  }

  // рельс: середина рядов «=» (в комнате один рельс поперёк)
  const railRows: number[] = [];
  grid.forEach((row, r) => {
    if (row.includes("=")) railRows.push(r);
  });
  const rail = railRows.length ? { y: ((railRows[0] + railRows[railRows.length - 1] + 1) / 2) * CELL, h: 64 } : null;

  // вода, мосты, места канала и доков
  const flip = <R extends Rect>(q: R): R => (mirror ? { ...q, x: ROOM_W - q.x - q.w } : { ...q });
  const canal = t.canal && flip(t.canal);
  const docks = t.docks?.map(flip);
  const moat = scene?.kind === "pit" ? scene.moat : null;
  const port = t.floor === 3 ? buildPort(grid, mirror, canal, docks) : moat ? moatPort(moat) : undefined;
  const sites: Rect[] = [...(canal ? [canal] : []), ...(docks ?? [])];

  // стены с проёмами дверей сверху и снизу
  const dx0 = DOOR_COL0 * CELL;
  const dx1 = (DOOR_COL1 + 1) * CELL;
  // верхний ряд целиком в воде: там открытое море, стены нет
  const sea = (c0: number, c1: number) => Array.from(grid[0].slice(c0, c1)).every((ch) => ch === "~");
  const edge: Partial<Obstacle> | undefined = scene ? { look: "rampart" } : undefined;
  // у «ямы» край комнаты целиком заняли трибуны
  if (scene?.kind !== "pit") {
    if (!sea(0, DOOR_COL0)) push(0, 0, dx0, BORDER, "steel", Infinity, edge);
    if (!sea(DOOR_COL1 + 1, ROOM_COLS)) push(dx1, 0, ROOM_W - dx1, BORDER, "steel", Infinity, edge);
    push(0, H - BORDER, dx0, BORDER, "steel", Infinity, edge);
    push(dx1, H - BORDER, ROOM_W - dx1, BORDER, "steel", Infinity, edge);
    push(0, 0, BORDER, H, "steel", Infinity, edge);
    push(ROOM_W - BORDER, 0, BORDER, H, "steel", Infinity, edge);
  }
  // двери закрыты: верхняя откроется после магазина, нижняя закрыта за въехавшим танком
  // на арене «Цитадели» вместо верхней двери её ворота
  if (t.arena?.floor !== "gates") push(dx0, 0, dx1 - dx0, BORDER, "steel", Infinity, { door: "top" });
  push(dx0, H - BORDER, dx1 - dx0, BORDER, "steel", Infinity, { door: "bottom" });

  // точки появления: пустые клетки далеко от входа, разнесённые друг от друга
  const dist = cellDistances(grid, entryCell(grid));
  const cand: { r: number; c: number }[] = [];
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < ROOM_COLS - 1; c++) {
      if (grid[r][c] !== "." || dist[r][c] < 9) continue;
      // на плитах канала и доков не появляются: там скоро будет вода
      if (sites.some((q) => cellHits(q, r, c, 60))) continue;
      cand.push({ r, c });
    }
  }
  const picks: { r: number; c: number }[] = [];
  if (cand.length) {
    // первая: самая дальняя от входа, дальше каждый раз дальняя от уже выбранных
    cand.sort((a, b) => dist[b.r][b.c] - dist[a.r][a.c] || rnd() - 0.5);
    picks.push(cand[0]);
    while (picks.length < 6 && picks.length < cand.length) {
      let best = cand[0];
      let bestD = -1;
      for (const k of cand) {
        const d = Math.min(...picks.map((p) => Math.abs(p.r - k.r) + Math.abs(p.c - k.c)));
        if (d > bestD) {
          bestD = d;
          best = k;
        }
      }
      if (bestD < 3) break;
      picks.push(best);
    }
  }
  const spawns: Vec[] =
    scene?.kind === "pit" && scene.hatches.length
      ? scene.hatches.map((q) => ({ x: q.x, y: q.y }))
      : picks.map((p) => ({ x: p.c * CELL + CELL / 2, y: p.r * CELL + CELL / 2 }));

  return {
    w: ROOM_W,
    h: H,
    obstacles,
    spawns,
    playerStart: { x: ROOM_W / 2, y: H - 90 },
    loc: t.floor,
    rail,
    pylons,
    pools,
    ...(port ? { port } : {}),
    room: {
      template: t.id,
      floor: t.floor,
      boss: t.boss ?? null,
      mirror,
      grid,
      doorTop: { x: dx0, y: 0, w: dx1 - dx0, h: BORDER },
      doorBottom: { x: dx0, y: H - BORDER, w: dx1 - dx0, h: BORDER },
      decor: scene?.kind === "pit" ? [] : scene ? villageDecor(H, rnd) : buildDecor(grid, H, rnd),
      ...(scene ? { scenes: [scene] } : {}),
    },
  };
}

// сложность шаблона по номеру комнаты на этаже (1-15; 5, 10, 15 — боссы, у них свои арены)
// ---------- учебная комната: первая комната новичка ----------
// Низ и середина свободны; справа от старта бочки с ящиками для первого выстрела, слева место под метку.
export const TRAINING_TEMPLATE: RoomTemplate = {
  id: "arena-training",
  floor: 1,
  tier: 1,
  scene: "pit",
  rows: [
    "TTTTTTT..TTTTTTT",
    "T..............T",
    "T.L...c..c...L.T",
    "T..............T",
    "T..KK.b..b.KK..T",
    "T..............T",
    "T.L..SS..SS..L.T",
    "T..............T",
    "T..DD......DD..T",
    "T..............T",
    "T..............T",
    "T..............T",
    "T..............T",
    "TTTTTTT..TTTTTTT",
  ],
};

export interface TrainingRoom {
  map: RoomMap;
  target: Obstacle; // бочка, в которую просим выстрелить
  spot: Vec; // метка, до которой просим доехать
}

export function trainingRoom(seed: number): TrainingRoom {
  const map = buildRoom(TRAINING_TEMPLATE, seed, false);
  const s = map.playerStart;
  const put = (dx: number, dy: number, kind: "barrel" | "crate"): Obstacle => {
    const size = kind === "barrel" ? 28 : 34;
    const hp = kind === "barrel" ? 1 : 30;
    const o: Obstacle = { x: s.x + dx - size / 2, y: s.y + dy - size / 2, w: size, h: size, kind, hp, maxHp: hp, destroyed: false, shade: (dx & 7) / 8 };
    map.obstacles.push(o);
    return o;
  };
  // цель и метка сбоку и невысоко: на экране 800×450 плашка обучения сверху их не закрывает
  const bx = 190;
  const by = -180;
  const target = put(bx, by, "barrel");
  // вторая бочка в радиусе взрыва первой: первый же выстрел даёт цепочку
  put(bx + 60, by - 27, "barrel");
  for (const [dx, dy] of [[10, -47], [-32, -37], [56, 17], [96, 3], [100, -37]]) put(bx + dx, by + dy, "crate");
  return { map, target, spot: { x: s.x - 200, y: s.y - 200 } };
}

export function tierFor(roomNo: number): Tier {
  return roomNo <= 4 ? 1 : roomNo <= 9 ? 2 : 3;
}

// комната этажа: шаблон по сложности (если такой нет — проще), случайное зеркало, проверка проходимости.
// Негодный вариант отбрасывается и берётся другой.
// recent: шаблоны прошлых комнат по порядку, последние NO_REPEAT из них не повторяются.
export const NO_REPEAT = 2;
export function generateRoom(floor: Floor, roomNo: number, seed: number, recent: readonly string[] = []): RoomMap {
  const rnd = mulberry32(seed ^ 0x9e3779b9);
  const regular = ROOM_TEMPLATES.filter((t) => t.floor === floor && !t.boss && !t.sample);
  // комнаты 5, 10, 15: арена босса этажа, если она уже есть
  let pool = ROOM_TEMPLATES.filter((t) => t.floor === floor && t.boss === roomNo);
  // свежие шаблоны своей сложности, если кончились: проще, потом труднее
  const last2 = recent.slice(-NO_REPEAT);
  const fresh = regular.filter((t) => !last2.includes(t.id));
  const tier0 = tierFor(roomNo);
  for (const tier of [tier0, tier0 - 1, tier0 - 2, tier0 + 1, tier0 + 2]) {
    if (!pool.length) pool = fresh.filter((t) => t.tier === tier);
  }
  if (!pool.length) pool = regular;
  let last: RoomMap | null = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    const t = pool[Math.floor(rnd() * pool.length)];
    const map = buildRoom(t, (seed + attempt * 7919) >>> 0, rnd() < 0.5);
    if (!gridErrors(map.room.grid).length && map.spawns.length >= 3) return map;
    last = map;
  }
  // шаблоны проверены скриптом, сюда попадать не должны
  return last ?? buildRoom(pool[0], seed, false);
}

// две комнаты одной картой на время перехода: следующая сверху (y 0..upper.h), текущая под ней.
// Двери между ними открыты; объекты следующей комнаты те же, что в её собственной карте,
// поэтому после перехода карта просто сменяется на неё без сдвига координат.
export function stackRooms(lower: RoomMap, upper: RoomMap): RoomMap {
  const moved = new Map<Obstacle, Obstacle>();
  const dy = upper.h;
  for (const o of lower.obstacles) if (o.door !== "top") moved.set(o, { ...o, y: o.y + dy });
  return {
    ...upper,
    h: upper.h + lower.h,
    obstacles: [...upper.obstacles.filter((o) => o.door !== "bottom"), ...moved.values()],
    pylons: [
      ...upper.pylons,
      ...lower.pylons.flatMap((pp) => {
        const a = moved.get(pp.a);
        const b = moved.get(pp.b);
        return a && b ? [{ a, b }] : [];
      }),
    ],
    pools: [...upper.pools, ...lower.pools.map((pl) => ({ ...pl, y: pl.y + dy }))],
    ...(upper.port || lower.port ? { port: stackPorts(upper.port ?? DRY, lower.port ?? DRY, dy) } : {}),
    room: {
      ...upper.room,
      decor: [...upper.room.decor, ...lower.room.decor.map((d) => ({ ...d, y: d.y + dy }))],
      // списки внутри места общие с его картой, сдвигается только начало координат
      scenes: [...(upper.room.scenes ?? []), ...(lower.room.scenes ?? []).map((s) => ({ ...s, y: s.y + dy }))],
    },
  };
}
