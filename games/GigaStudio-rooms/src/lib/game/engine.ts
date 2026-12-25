import { Sfx } from "./audio";
import { gunFrame, gunMuzzle } from "./guns";
import { MK2_TURRETS, MK2_VIS, MK3_TURRETS, SECOND_K } from "./mk2";
import { randomMk1Variants, type Mk1Variant } from "./mk1";
import { generateMap, PORT_EXIT_HALF } from "./map";
import { CRUSHABLE, generateRoom, arenaRoom, HOST_SIZE, LANE, LIFT_RISE, PIT, rectGap, ROOM_W, stackRooms, trainingRoom, villageRoom, type Floor, type PitScene, type RoomMap, type Scene, type TrainingRoom } from "./rooms";
import { bossRemains, breakGate, dropLeaves, giftLift, liftBusy, printBoss, printTracks, warm } from "./pit";
import { BREACH, LEAF_FLY, RAMS, TRACKS } from "./throne";
import { sceneAt, sceneBlast, sceneCollapse, sceneLift, sceneWreck, updateScene, type SceneEvents } from "./scene";
import { newTutorial, stepTutorial, type Tutorial } from "./tutorial";
import { COASTAL_AIM } from "./port";
import { BEAM_DMG, inBeam, inRect, portSegWet, portShallow, portWet } from "./portmap";
import { COL_GAIT, COL_HATCH, COL_HIPS, COL_HP, COL_INTRO, COL_PIPES, COL_PODS, COL_RAD, COL_REACH, COL_REST, COL_TURRET, COL_K, COL_Z, colLeg, colMuzzle, colProj, colPt } from "./colossus";
import { Fx } from "./fx";
import { SUB_ARRIVE, SUB_GUN, SUB_HATCHES, SUB_INTRO, SUB_LEN, SUB_OPEN, SUB_OPEN0, SUB_RISE, SUB_SAIL, dockOpenF, subPt, subSpots } from "./sub";
import { BOX_H, BOX_W, CRANE_P, CRANE_REACH, SHIP_BRIDGE, SHIP_CRANE, SHIP_ENTRY0, SHIP_FROM_Y, SHIP_GATE, SHIP_INTRO, SHIP_MOOR, SHIP_OPEN, SHIP_OPEN0, SHIP_TURRETS, canalLock, craneState, shipOpenF, shipPt, shipRest } from "./ship";
import { cloudSaved } from "../cloud-save";
import { t } from "../i18n";
import { loadMeta, saveMeta, unlockedWeapons, type AchId, type CamoId, type MetaState } from "./meta";
import { renderWorld } from "./render";
import {
  AMMO,
  GUARD_ARC,
  ARC_CYCLE,
  TRAIN_LEN,
  WAGON,
  type Train,
  type ArmoredTrain,
  type MoleFight,
  type MolohAttack,
  type MolohBeam,
  type MolohFight,
  type Rect,
  type ShipFight,
  type SubFight,
  type ColossusFight,
  type PortDocks,
  type RunStats,
  type RunRecord,
  GUARD_R,
  HEAT,
  getAmmo,
  HULL_MOD_DEFS,
  HULL_MOD_IDS,
  LEGENDARY_IDS,
  EPIC_IDS,
  type LegendaryId,
  COMBO_DEFS,
  COMBOS,
  effLevel,
  type ComboId,
  HULLS,
  MK2,
  MK3,
  type HullSpec,
  MOD_DEFS,
  MOD_IDS,
  UPGRADE_DEFS,
  type AmmoKind,
  type AmmoSpec,
  type Beam,
  type BossAttack,
  type BossFight,
  type Bullet,
  type Cloud,
  type Decal,
  type Drone,
  type DroneCfg,
  type DroneWeapon,
  type HullKind,
  type HullModId,
  type HullSlot,
  type PlayerMine,
  type FloatText,
  type GameScreen,
  type GroundBlast,
  type HudState,
  type Mine,
  type ModId,
  type ModSlot,
  type Obstacle,
  type ObstacleKind,
  type OilSpot,
  type ConcretePool,
  type OfferId,
  type Particle,
  type Pickup,
  type Puddle,
  type ShopOffer,
  type ShotSrc,
  type StatId,
  type Status,
  type Tank,
  type TankKind,
  type Track,
  type Vec,
  type WeaponId,
  type WorldMap,
  type Chest,
} from "./types";

const TAU = Math.PI * 2;
const ROCKET_CONE = Math.PI / 6; // сектор захвата ракеты — ±30°
const ROCKET_SALVO_GAP = 0.22; // пауза между ракетами в залпе
const MLRS_SALVO_GAP = 0.3; // интервал между ракетами в залпе «Града»

// рывок на Shift; перезарядка зависит от корпуса
const DASH_TIME = 0.2;
const DASH_SPEED = 900; // ~180 px за рывок

const SHIELD_BROKEN_CD = 10;
const MINE_MAX = 5;
const MINE_LIFE = 15;
// опыт за технику и рост уровня танка
const ENEMY_XP: Record<EnemyKind, number> = {
  light: 10,
  medium: 18,
  heavy: 32,
  flamer: 20,
  welder: 22,
  crane: 30,
  mixer: 26,
  autocannon: 12,
  quad: 20,
  twin: 34,
  coastal: 30,
  medic: 16,
  guard: 28,
  car: 60,
  mole: 250,
  heli: 90,
  super: 160,
  boss: 400,
  moloh: 600,
  ship: 300,
};
const MEDIC_HEAL = 0.04; // «Тягач» чинит 4% брони цели в секунду
const FUEL_TANK_R = 90; // взрыв бака «Факела»
const SUB_HP = 4500; // «Подлодка»: на 14-й волне Порта ~13900
const BOSS_WAVE = 15; // большой босс первой локации
const NAV_CELL = 50; // клетка сетки обхода укрытий и воды
// прототип комнат: первая локация идёт комнатами 1600×1400 вместо одной большой карты (docs/rooms-design.md)
const ROOMS_ON = true;
const HUNT_DIST = 1000; // ближе этого враг без прямой видимости ищет игрока по сетке, а не патрулирует
// номера волн Промзоны (внутри локации) для мини-боссов и «Молоха»: в комнатах этаж короче, 15 комнат
const ZONE_ARMORED = ROOMS_ON ? 5 : 7;
const ZONE_MOLE = ROOMS_ON ? 10 : 14;
const ZONE_LAST = ROOMS_ON ? 15 : 20;
// то же для Порта: «Контейнеровоз», «Подлодка», «Колосс»
const PORT_SHIP = ROOMS_ON ? 5 : 7;
const PORT_SUB = ROOMS_ON ? 10 : 14;
const PORT_LAST = ROOMS_ON ? 15 : 20;
const STONY: ReadonlySet<Obstacle["look"]> = new Set<Obstacle["look"]>(["concrete", "bags", "plinth", "bowl"]); // бетон и песок: пыль без щепок
const LIFT_CALL = 0.95; // арены: за столько секунд до подъёма врага люк подаёт сигнал
// выход мини-босса Арены: сирена, подъём, камера возвращается к игроку, бой
const HOST_RISE = 1.3;
const HOST_BACK = 3.5;
const HOST_TIME = 4.3;
const ROOM_SIDE_VIEW = 130; // сколько территории за стеной видно сбоку при приближенной камере
const NAV_DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const SHALLOW_SPEED = 0.6; // «Порт»: на мелководье не быстрее 60% хода
const BOSS_INTRO = 7.2; // катсцена: взрывы, трещины, пролом, выезд, возврат камеры
const BOSS_BREACH = BREACH; // момент пролома стены
const GATE_LIFT = 170; // насколько камера поднимается к воротам «Цитадели» выше края карты
const BOSS_STOP_Y = 360; // докуда выезжает из пролома
const BOSS_BREACH_HALF = 290; // полуширина пролома в верхней стене, как на рисунке пролома
const BOSS_SCALE = 230 / 84; // модель нарисована в своих единицах, радиус 84
const BOSS_MG = { x: -55, y: 40 }; // угловые пулемёты в единицах модели
const BOSS_PIVOT = 4; // центр башни
const BOSS_MUZZLE = 110; // длина блока стволов от центра башни
// «Молох»: стена из секций по 150 px, три рельса через 450 px, суперпушка в центре
const MOLOH_INTRO = 7.5;
const PIPE_LIFE = 12; // упавшая труба прогорает: иначе у края карты трубы запирают танк
const PIPE_MAX = 5; // больше труб сразу не лежит, старшая рассыпается
const MOLOH_SEG_R = 90;
const MOLOH_SEG_STEP = 150;
const MOLOH_RAIL_GAP = 450;
const MOLOH_PIVOT = 70; // ось ствола от фронта стены
const MOLOH_BARREL = 284; // длина ствола
const MOLOH_CORE_X = 220; // реактор от фронта: из него идёт импульс 3-й фазы
const BASE_ZOOM = 0.8; // обычная камера: отдалена, чтобы крупные танки не закрывали обзор
const MOLOH_ZOOM = 0.7; // камера на весь бой с «Молохом» отдалена ещё сильнее
const COL_ZOOM = 0.6; // бой с «Колоссом»: размах ног ~760 px
// слабые места от фронта (dx) и центра (dy): заслонки реактора, люки десанта, радиаторы
const MOLOH_WEAK: { part: "core" | "rad" | "hatch"; dx: number; dy: number; r: number }[] = [
  { part: "core", dx: -40, dy: -110, r: 36 },
  { part: "core", dx: -40, dy: 110, r: 36 },
  { part: "hatch", dx: 12, dy: -300, r: 32 },
  { part: "hatch", dx: 12, dy: 300, r: 32 },
  { part: "rad", dx: 12, dy: -600, r: 36 },
  { part: "rad", dx: 12, dy: 600, r: 36 },
];
const LEVEL_MAX = 30;
const LEVEL_HP = 6; // +броня за уровень
const LEVEL_DMG = 0.04; // +урон за уровень
// Арена: состав комнат 1-14 (в 15-й «Цитадель»). За раз не больше одного нового вида врага;
// вертолёт и супертяж первый раз выходят боссами 5-й и 10-й комнат, дальше воюют наравне с остальными
const ARENA_ROOMS: Partial<Record<EnemyKind, number>>[] = [
  { light: 2 },
  { light: 3, medium: 1 },
  { light: 4, medium: 1 },
  { light: 3, medium: 2, flamer: 1 },
  { heli: 1, light: 2 },
  { light: 4, medium: 2, heavy: 1, flamer: 1 },
  { light: 4, medium: 3, heavy: 1, flamer: 1, medic: 1 },
  { light: 4, medium: 3, heavy: 1, flamer: 1, medic: 1, guard: 1 },
  { light: 5, medium: 3, heavy: 2, flamer: 2, medic: 1, guard: 1 },
  { super: 1, light: 3, medium: 2, heavy: 1, flamer: 1, medic: 1 },
  { heli: 1, light: 4, medium: 3, heavy: 2, flamer: 1, medic: 1, guard: 1 },
  { light: 6, medium: 4, heavy: 3, flamer: 3, medic: 2, guard: 1 },
  { heli: 1, light: 4, medium: 4, heavy: 3, flamer: 2, medic: 1, guard: 2 },
  { super: 1, light: 4, medium: 3, heavy: 3, flamer: 2, medic: 2, guard: 1 },
];
// доля урона врагов Арены по комнатам 1-15: сначала прощает ошибки, к концу этажа почти полная.
// У боссов (5, 10, 15) чуть ниже: их бой дольше, чем с обычной волной
const ARENA_DMG = [0.4, 0.45, 0.5, 0.55, 0.45, 0.6, 0.65, 0.7, 0.7, 0.7, 0.75, 0.8, 0.85, 0.9, 0.75];
const TROPHY_ROOM = 3; // здесь стоит ящик с первым усилением забега
const TROPHY_LEGENDS = false; // true: в этом ящике бывают и легендарки, а не только эпические усиления
// доплата за первую комнату: с ней хватает на любое усиление башни 1-го уровня
const FIRST_ROOM_BONUS = 90;
const SHOP_SIZE = 4;
const REROLL_BASE = 40;
const REROLL_STEP = 30; // каждый следующий сброс в этой закупке дороже
const DRONE_RANGE = 380;
// прокачка характеристик: по 5 уровней, эффект складывается
const DAMAGE_STEP = 0.2; // +урон за уровень
const RELOAD_STEP = 0.88; // множитель перезарядки за уровень
const ARMOR_STEP = 0.88; // множитель получаемого урона за уровень
const GRAV_CHARGE = 3.3; // сингулярность: 6 выстрелов ББ-пушки или ~35 пулемёта
const ARMOR_PASS = 0.3; // броня врага не режет попадание ниже этой доли
const LASER_RAMP = 2.5; // секунд на одной цели до x3 (с кинетическими x0.7)
// конец отрезка лазерного луча; k — разгон 0..1 (у пробного луча без урона 0)
type LaserHit = { target: Tank | null; obs: Obstacle | null; len: number; x: number; y: number; k: number };
const FLAME_PEN = 0.75; // огнемёт бьёт мелкими тиками: броня режет его вчетверо слабее
const SHOTGUN_HIT = 4 / 6; // какая доля дроби в среднем попадает: для урона в секунду
const RAIL_CHARGE = 0.45; // зарядка рельсотрона перед выстрелом, входит в перезарядку
// огнемёт: струя 200 px, за FLAME_PRESS с непрерывного огня дотягивается до 340 и сужается
const FLAME_RANGE = 200;
const FLAME_RANGE_MAX = 340;
const FLAME_PRESS = 1.5;
const HEAVY_TRAVERSE = 0.3; // сектор наводки орудия ПТ-САУ относительно корпуса
// Порт: стволы врагов в единицах модели (port.ts): ось башни от центра корпуса, длина до дульного среза, сдвиги стволов
const PORT_MUZZLE: Partial<Record<TankKind, { pivot: number; len: number; off: number[] }>> = {
  autocannon: { pivot: 0, len: 39, off: [0] },
  quad: { pivot: 4, len: 39, off: [-7.5, -2.5, 2.5, 7.5] },
  twin: { pivot: -2, len: 62, off: [-6, 6] },
  coastal: { pivot: 0, len: 74, off: [0] },
};
// цена следующего уровня: каждый уровень дороже первого на 75%
function levelCost(base: number, level: number): number {
  return Math.round((base * (1 + 0.75 * level)) / 5) * 5;
}

// усиления и модули: 4 уровня, каждый следующий дороже на 40% базы
function modCost(base: number, rank: number): number {
  return Math.round((base * (1 + 0.4 * rank)) / 5) * 5;
}

// насколько сильно отбрасывание действует на технику разной массы
const KNOCK_MASS: Record<TankKind, number> = {
  player: 1,
  light: 1,
  medium: 0.5,
  heavy: 0.2,
  flamer: 0.5,
  welder: 0.5,
  crane: 0.15,
  mixer: 0.2,
  autocannon: 0.8,
  quad: 0.5,
  twin: 0.2,
  coastal: 0.25,
  medic: 0.5,
  guard: 0.2,
  car: 0,
  mole: 0,
  heli: 0.1,
  super: 0,
  boss: 0,
  moloh: 0,
  ship: 0,
};
const KNOCK_FRICTION = 8; // путь отбрасывания = скорость / трение
const ICE_BASE = 45; // урон ледяного взрыва до прокачки урона
const SPIKE_DMG = 10;
const PUDDLE_MAX_R = 120; // иначе фугас с прокачкой заливает полэкрана
// старые улучшения, которые теперь стали модулями корпуса или не реализованы:
// в магазине их не предлагаем
const HIDDEN_STATS: StatId[] = ["droneDmg", "droneRate", "droneRange", "speed", "aps"];

function newStatus(): Status {
  return {
    frost: 0,
    frostT: 0,
    thawT: 0,
    chill: 0,
    chillT: 0,
    acidT: 0,
    acidDps: 0,
    acidAcc: 0,
    acidArmor: false,
    steamT: 0,
    stunT: 0,
    kvx: 0,
    kvy: 0,
    knockBoom: false,
    volley: -1,
    volleyHits: 0,
    volleyFrost: 0,
    hitN: 0,
    shockT: 0,
    charge: 0,
    frozenT: 0,
    oilT: 0,
    burnT: 0,
    burnStacks: 0,
    burnDps: 0,
    burnAcc: 0,
    armorBreakT: 0,
  };
}

// прямые попадания и взрывные снаряды: на них работают рикошет, пробивание и кассеты
const DIRECT_SRC: ShotSrc[] = ["ap", "mg", "shotgun"];
const AREA_SRC: ShotSrc[] = ["he", "rocket", "mlrs"];

interface ExplosionOpts {
  src?: ShotSrc; // орудие игрока: по нему срабатывают усиления башни
  primary?: Tank | null; // цель прямого попадания
  salvoLast?: boolean;
  quiet?: boolean; // малый взрыв усиления: меньше тряски и частиц
  noSelf?: boolean; // не задевает самого игрока
  owner?: Tank; // вражеский стрелок: для связки щита с крио
  ambush?: boolean; // выстрел из засады: шансовые эффекты срабатывают всегда
}

function angDiff(from: number, to: number): number {
  let d = (to - from) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

// расстояние от точки до отрезка — для луча рельсотрона
function segPointDist(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  px: number,
  py: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy || 1e-6;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function isMod(id: OfferId): id is ModId {
  return (MOD_IDS as string[]).includes(id);
}

function isHullMod(id: OfferId): id is HullModId {
  return (HULL_MOD_IDS as string[]).includes(id);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

// летающие: над лужами, путями и укрытиями, без столкновений с танками
function isAir(t: Tank): boolean {
  return t.kind === "heli";
}

const ENEMY_STATS: Record<
  EnemyKind,
  {
    hp: number;
    radius: number;
    speedFwd: number;
    hullRot: number;
    turretRot: number;
    armor: number;
    weapon: "mg" | "cannon" | "heli";
    reloadTime: number;
    dmg: number;
    bulletSpeed: number;
    splash: number;
    burstCount: number;
    burstInterval: number;
    mgBurstCount: number;
    mgInterval: number;
    mgDmg: number;
    mgSpeed: number;
    mgRange: number;
    keepDist: number;
    attackRange: number;
    score: number;
    money: number;
    label: string;
  }
> = {
  light: {
    hp: 35,
    radius: 17,
    speedFwd: 215,
    hullRot: 3.0,
    turretRot: 4.2,
    armor: 1,
    weapon: "mg",
    reloadTime: 1.7,
    dmg: 3,
    bulletSpeed: 640,
    splash: 0,
    burstCount: 6,
    burstInterval: 0.09,
    mgBurstCount: 0,
    mgInterval: 0,
    mgDmg: 0,
    mgSpeed: 0,
    mgRange: 0,
    keepDist: 170,
    attackRange: 360,
    score: 100,
    money: 30,
    label: "Лёгкий танк",
  },
  medium: {
    hp: 90,
    radius: 21,
    speedFwd: 140,
    hullRot: 2.0,
    turretRot: 2.7,
    armor: 4,
    weapon: "cannon",
    reloadTime: 1.8,
    dmg: 15,
    bulletSpeed: 470,
    splash: 0,
    burstCount: 0,
    burstInterval: 0,
    mgBurstCount: 0,
    mgInterval: 0,
    mgDmg: 0,
    mgSpeed: 0,
    mgRange: 0,
    keepDist: 260,
    attackRange: 450,
    score: 150,
    money: 55,
    label: "Средний танк",
  },
  heavy: {
    hp: 200,
    radius: 25,
    speedFwd: 95,
    hullRot: 1.4,
    turretRot: 1.9,
    armor: 9,
    weapon: "cannon",
    reloadTime: 2.9,
    dmg: 34,
    bulletSpeed: 390,
    splash: 72,
    burstCount: 0,
    burstInterval: 0,
    mgBurstCount: 0,
    mgInterval: 0,
    mgDmg: 0,
    mgSpeed: 0,
    mgRange: 0,
    keepDist: 300,
    attackRange: 540,
    score: 300,
    money: 100,
    label: "Тяжёлый танк",
  },
  // Порт: «Автопушка» вместо лёгкого. Восьмиколёсный БТР, очереди по 4 снаряда 30 мм
  autocannon: {
    hp: 45,
    radius: 19,
    speedFwd: 225,
    hullRot: 3.0,
    turretRot: 4.5,
    armor: 2,
    weapon: "cannon",
    reloadTime: 1.6,
    dmg: 5,
    bulletSpeed: 720,
    splash: 0,
    burstCount: 4,
    burstInterval: 0.1,
    mgBurstCount: 0,
    mgInterval: 0,
    mgDmg: 0,
    mgSpeed: 0,
    mgRange: 0,
    keepDist: 200,
    attackRange: 400,
    score: 110,
    money: 35,
    label: "Автопушка",
  },
  // Порт: «Счетверёнка» вместо среднего. Четыре ствола, очередь 16 снарядов с разлётом, потом долгая перезарядка
  quad: {
    hp: 100,
    radius: 22,
    speedFwd: 130,
    hullRot: 2.0,
    turretRot: 3.0,
    armor: 4,
    weapon: "cannon",
    reloadTime: 3.0,
    dmg: 2.6,
    bulletSpeed: 700,
    splash: 0,
    burstCount: 16,
    burstInterval: 0.06,
    mgBurstCount: 0,
    mgInterval: 0,
    mgDmg: 0,
    mgSpeed: 0,
    mgRange: 0,
    keepDist: 240,
    attackRange: 420,
    score: 160,
    money: 60,
    label: "Счетверёнка",
  },
  // Порт: «Спарка» вместо тяжёлого. Башня с двумя длинными стволами, дуплет фугасами
  twin: {
    hp: 210,
    radius: 26,
    speedFwd: 95,
    hullRot: 1.4,
    turretRot: 1.8,
    armor: 9,
    weapon: "cannon",
    reloadTime: 2.8,
    dmg: 20,
    bulletSpeed: 480,
    splash: 50,
    burstCount: 2,
    burstInterval: 0.18,
    mgBurstCount: 0,
    mgInterval: 0,
    mgDmg: 0,
    mgSpeed: 0,
    mgRange: 0,
    keepDist: 300,
    attackRange: 540,
    score: 320,
    money: 105,
    label: "Спарка",
  },
  // Порт: «Береговое орудие». Ствол без башни, наводится корпусом, встаёт на опоры и 0,7 с светит линией прицела
  coastal: {
    hp: 150,
    radius: 26,
    speedFwd: 85,
    hullRot: 1.1,
    turretRot: 0,
    armor: 6,
    weapon: "cannon",
    reloadTime: 3.4,
    dmg: 48,
    bulletSpeed: 950,
    splash: 70,
    burstCount: 0,
    burstInterval: 0,
    mgBurstCount: 0,
    mgInterval: 0,
    mgDmg: 0,
    mgSpeed: 0,
    mgRange: 0,
    keepDist: 750,
    attackRange: 1100, // бьёт издалека: снаряд 950 px/с живёт 2,2 с, долетает
    score: 280,
    money: 95,
    label: "Береговое орудие",
  },
  // «Факел»: быстро сближается и жжёт конусом, бак на корме взрывается
  flamer: {
    hp: 110,
    radius: 21,
    speedFwd: 175,
    hullRot: 2.4,
    turretRot: 3.2,
    armor: 3,
    weapon: "cannon",
    reloadTime: 0.2, // тик огня
    dmg: 3.2, // за тик: ~16 урона/с вблизи
    bulletSpeed: 400, // только для упреждения башни
    splash: 0,
    burstCount: 0,
    burstInterval: 0,
    mgBurstCount: 0,
    mgInterval: 0,
    mgDmg: 0,
    mgSpeed: 0,
    mgRange: 0,
    keepDist: 70,
    attackRange: 150,
    score: 200,
    money: 70,
    label: "Огнемётный танк",
  },
  // «Резак»: быстрый, режет пилой вплотную и делает рывок; бак на корме — корма x1.5
  welder: {
    hp: 150,
    radius: 20,
    speedFwd: 230,
    hullRot: 3.4,
    turretRot: 3.0,
    armor: 4,
    weapon: "cannon",
    reloadTime: 0.2, // тик пилы
    dmg: 8, // за тик: 40 урона/с, в рывке x1.8; удар рывком x5 разом
    bulletSpeed: 400,
    splash: 0,
    burstCount: 0,
    burstInterval: 0,
    mgBurstCount: 0,
    mgInterval: 0,
    mgDmg: 0,
    mgSpeed: 0,
    mgRange: 0,
    keepDist: 40,
    attackRange: 60,
    score: 220,
    money: 75,
    label: "Резак",
  },
  // «Кран-магнит»: медленный, магнитом тянет игрока и бочки, бочки швыряет
  crane: {
    hp: 560,
    radius: 26,
    speedFwd: 85,
    hullRot: 1.4,
    turretRot: 1.6,
    armor: 7,
    weapon: "cannon",
    reloadTime: 6, // пауза между притяжениями
    dmg: 30, // удар магнитом вплотную
    bulletSpeed: 400,
    splash: 0,
    burstCount: 0,
    burstInterval: 0,
    mgBurstCount: 0,
    mgInterval: 0,
    mgDmg: 0,
    mgSpeed: 0,
    mgRange: 0,
    keepDist: 330,
    attackRange: 440,
    score: 320,
    money: 110,
    label: "Кран-магнит",
  },
  // «Бетономешалка»: навесом кидает комья бетона с упреждением; мокрая лужа замедляет,
  // застыв — временная стенка. Каждый третий выстрел — три кома поперёк пути игрока
  mixer: {
    hp: 300,
    radius: 25,
    speedFwd: 110,
    hullRot: 1.8,
    turretRot: 2.2,
    armor: 6,
    weapon: "cannon",
    reloadTime: 2.4,
    dmg: 14, // удар кома
    bulletSpeed: 400,
    splash: 0,
    burstCount: 0,
    burstInterval: 0,
    mgBurstCount: 0,
    mgInterval: 0,
    mgDmg: 0,
    mgSpeed: 0,
    mgRange: 0,
    keepDist: 300,
    attackRange: 480,
    score: 260,
    money: 90,
    label: "Бетономешалка",
  },
  // «Тягач»: не стреляет, держится за ранеными и чинит их лучом
  medic: {
    hp: 75,
    radius: 20,
    speedFwd: 135,
    hullRot: 2.2,
    turretRot: 2.6,
    armor: 3,
    weapon: "cannon",
    reloadTime: 1,
    dmg: 0,
    bulletSpeed: 400,
    splash: 0,
    burstCount: 0,
    burstInterval: 0,
    mgBurstCount: 0,
    mgInterval: 0,
    mgDmg: 0,
    mgSpeed: 0,
    mgRange: 0,
    keepDist: 400,
    attackRange: 280, // дальность луча
    score: 250,
    money: 80,
    label: "Ремонтник",
  },
  // часть бронепоезда «Гром»: едет по путям вместе с составом
  car: {
    hp: 1100,
    radius: 46,
    speedFwd: 0,
    hullRot: 0,
    turretRot: 2,
    armor: 8,
    weapon: "cannon",
    reloadTime: 3,
    dmg: 20,
    bulletSpeed: 400,
    splash: 60,
    burstCount: 0,
    burstInterval: 0,
    mgBurstCount: 0,
    mgInterval: 0,
    mgDmg: 0,
    mgSpeed: 0,
    mgRange: 0,
    keepDist: 0,
    attackRange: 900,
    score: 600,
    money: 100,
    label: "Бронеплатформа",
  },
  // «Крот»: буровой танк, мини-босс Промзоны
  mole: {
    hp: 2666,
    radius: 55,
    speedFwd: 70,
    hullRot: 1.2,
    turretRot: 1.2,
    armor: 10,
    weapon: "cannon",
    reloadTime: 1.7,
    dmg: 40,
    bulletSpeed: 430,
    splash: 0,
    burstCount: 0,
    burstInterval: 0,
    mgBurstCount: 0,
    mgInterval: 0,
    mgDmg: 0,
    mgSpeed: 0,
    mgRange: 0,
    keepDist: 0,
    attackRange: 900,
    score: 3000,
    money: 700,
    label: "Буровой танк",
  },
  // «Заслон»: щит перед башней гасит снаряды, сам стреляет слабо
  guard: {
    hp: 170,
    radius: 23,
    speedFwd: 85,
    hullRot: 1.6,
    turretRot: 2.2,
    armor: 6,
    weapon: "cannon",
    reloadTime: 2.4,
    dmg: 15,
    bulletSpeed: 450,
    splash: 0,
    burstCount: 0,
    burstInterval: 0,
    mgBurstCount: 0,
    mgInterval: 0,
    mgDmg: 0,
    mgSpeed: 0,
    mgRange: 0,
    keepDist: 240,
    attackRange: 440,
    score: 280,
    money: 90,
    label: "Щитоносец",
  },
  heli: {
    hp: 240,
    radius: 26,
    speedFwd: 150,
    hullRot: 2.2,
    turretRot: 4.0,
    armor: 3,
    weapon: "heli",
    reloadTime: 4.6,
    dmg: 12,
    bulletSpeed: 380,
    splash: 40,
    burstCount: 5,
    burstInterval: 0.15,
    mgBurstCount: 10,
    mgInterval: 0.075,
    mgDmg: 3,
    mgSpeed: 700,
    mgRange: 330,
    keepDist: 320,
    attackRange: 640,
    score: 1000,
    money: 250,
    label: "Вертолёт",
  },
  super: {
    hp: 520,
    radius: 48,
    speedFwd: 62,
    hullRot: 1.0,
    turretRot: 1.3,
    armor: 14,
    weapon: "cannon",
    reloadTime: 8.0, // цикл мортиры: наведение, фиксация зоны, перезарядка
    dmg: 40,
    bulletSpeed: 300,
    splash: 105,
    burstCount: 0,
    burstInterval: 0,
    mgBurstCount: 12,
    mgInterval: 0.07,
    mgDmg: 3,
    mgSpeed: 700,
    mgRange: 500,
    keepDist: 380,
    attackRange: 780, // мортира не стреляет через полкарты
    score: 2500,
    money: 500,
    label: "Супертяжёлый танк",
  },
  boss: {
    hp: 6400, // к 15-й волне урон игрока уже большой: ~20700 с ростом за волну
    radius: 230,
    speedFwd: 58,
    hullRot: 0.42,
    turretRot: 1.4,
    armor: 10,
    weapon: "cannon",
    reloadTime: 1,
    dmg: 62, // база атак: каждая берёт свою долю (на 15-й ~98)
    bulletSpeed: 520,
    splash: 0,
    burstCount: 0,
    burstInterval: 0,
    mgBurstCount: 6,
    mgInterval: 0.08,
    mgDmg: 3,
    mgSpeed: 650,
    mgRange: 430,
    keepDist: 0,
    attackRange: 3000,
    score: 10000,
    money: 1000,
    label: "Цитадель",
  },
  // «Молох»: стена поперёк карты, урон по частям уходит в общий запас брони
  moloh: {
    hp: 14000, // на 20-й волне Промзоны ~56500
    radius: 90,
    speedFwd: 0,
    hullRot: 0,
    turretRot: 0,
    armor: 12,
    weapon: "cannon",
    reloadTime: 1,
    dmg: 80, // база атак (на 20-й ~208)
    bulletSpeed: 0,
    splash: 0,
    burstCount: 0,
    burstInterval: 0,
    mgBurstCount: 0,
    mgInterval: 0,
    mgDmg: 0,
    mgSpeed: 0,
    mgRange: 0,
    keepDist: 0,
    attackRange: 3000,
    score: 15000,
    money: 1500,
    label: "Молох",
  },
  // «Контейнеровоз»: корабль в канале, урон по частям уходит в общий запас брони
  ship: {
    hp: 6000, // на 7-й волне Порта ~13200
    radius: 92,
    speedFwd: 0,
    hullRot: 0,
    turretRot: 0,
    armor: 10,
    weapon: "cannon",
    reloadTime: 1,
    dmg: 40, // база атак (на 7-й ~59)
    bulletSpeed: 0,
    splash: 0,
    burstCount: 0,
    burstInterval: 0,
    mgBurstCount: 0,
    mgInterval: 0,
    mgDmg: 0,
    mgSpeed: 0,
    mgRange: 0,
    keepDist: 0,
    attackRange: 3000,
    score: 4000,
    money: 0,
    label: "Контейнеровоз",
  },
};

type EnemyKind = Exclude<TankKind, "player">;

interface EngineCallbacks {
  onHud: (hud: HudState) => void;
}

const WEAPON_AMMO: Record<string, AmmoKind> = {
  w_mg: "mg",
  w_he: "he",
  w_shotgun: "shotgun",
  w_rocket: "rocket",
  w_rail: "rail",
  w_mlrs: "mlrs",
  w_flame: "flame",
  w_laser: "laser",
};

export class Engine {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  view = { w: 800, h: 600 };
  dpr = 1;
  groundPattern: CanvasPattern | null = null;

  map: WorldMap;
  player: Tank;
  enemies: Tank[] = [];
  bullets: Bullet[] = [];
  particles: Particle[] = [];
  fx = new Fx(); // новые эффекты: выстрелы, попадания, взрывы, огнемёт, лазер
  tracks: Track[] = [];
  pickups: Pickup[] = [];
  mines: Mine[] = [];
  texts: FloatText[] = [];
  decals: Decal[] = [];
  beams: Beam[] = [];
  puddles: Puddle[] = [];
  clouds: Cloud[] = [];
  drones: Drone[] = [];
  spawnQueue: { kind: EnemyKind; t: number; at?: Vec }[] = []; // at: люк подъёмника, из которого выйдет
  boss: BossFight | null = null;
  blasts: GroundBlast[] = [];
  // отложенные взрывы бочек и баллонов от цепной реакции: срабатывают с задержкой, не за один кадр
  // tank: цистерна с топливом, flash: только вспышка
  private pendingBlasts: { kind: ObstacleKind | "tank" | "flash"; x: number; y: number; t: number }[] = [];
  private host: Tank | null = null; // мини-босс Арены: его броня на полосе сверху
  private hostT = HOST_TIME; // секунд с начала его выхода; пока он выходит, игрок и враги ждут

  cam = { x: 0, y: 0 };
  shake = 0;
  time = 0;
  score = 0;
  money = 0;
  kills = 0;
  wave = 0;
  owned: AmmoKind[] = ["ap"];
  upgrades: Record<StatId, number> = {
    armor: 0,
    speed: 0,
    reload: 0,
    damage: 0,
    range: 0,
    bulletspeed: 0,
    vitality: 0,
    aps: 0,
    droneDmg: 0,
    droneRate: 0,
    droneRange: 0,
  };
  apsCd = 0;
  empCd = 0; // перезарядка ЭМИ
  private capCharge = 0; // конденсатор: накопленный урон
  private emergencyLeft = 0; // сколько раз аварийная система ещё сработает в этой волне
  private invulnT = 0; // неуязвимость после аварийной системы
  oil: OilSpot[] = [];
  concrete: ConcretePool[] = []; // мокрый бетон «Бетономешалки»
  private wetT = 0; // игрок в мокром бетоне: едет вдвое медленнее
  private rootT = 0; // игрок застрял в схватившемся бетоне
  heat = 0; // перегрев огнемёта и лазера, с непрерывной стрельбы
  overheat = false;
  private flameTick = 0;
  flamePress = 0; // давление огнемёта: секунды непрерывной стрельбы, до FLAME_PRESS
  private laserTick = 0;
  private laserTarget: Tank | null = null;
  private laserFocus = 0; // сколько луч держится на одной цели
  // стена «Молоха» — одна цель: один удар (луч, струя, снаряд) ранит её один раз, даже задев несколько частей
  private wallKey: object | null = null;
  private wallSeen = new WeakSet<object>();
  private railCharge = 0; // сколько осталось до выстрела заряжаемого рельсотрона
  private laserPos = { x: 0, y: 0 };
  private oilLast = { x: 0, y: 0 };
  mods: ModSlot[] = [];
  hull: HullKind = "medium";
  mk1Variants: Record<HullKind, Mk1Variant> = randomMk1Variants();
  hullMods: HullSlot[] = [];
  shield = { charges: 0, broken: false, cd: 0, regenT: 0 };
  stealthOn = false;
  stealthT = 0;
  pmines: PlayerMine[] = [];
  droneCfg: DroneCfg[] = [];
  mineMod: ModId | null = null;
  t2Mod: ModId | null = null; // слот второй башни Mk.II
  dashT = 0;
  dashCd = 0;
  dashCharges = 1;
  location = 1; // 1 — первая арена, 2 — «Промзона», 3 — «Порт»
  locWave0 = 0; // «Порт»: с какой общей волны начался счёт волн локации
  // «Порт»: сетка обхода воды для наземных врагов (поиск в ширину от игрока)
  private navCols = 0;
  private navRows = 0;
  private navBlocked: Uint8Array = new Uint8Array(0);
  private navDist: Int32Array = new Int32Array(0);
  private navQueue: Int32Array = new Int32Array(0); // буфер очереди поиска в ширину, переиспользуется
  private navT = 0;
  private navBuildT = 0;
  // комнаты: следующая комната, пока открыта верхняя дверь и танк в неё едет
  private nextRoom: RoomMap | null = null;
  private roomLog: string[] = []; // шаблоны пройденных комнат: одинаковые не идут подряд
  private roomExit = false;
  private roomEntered = false; // танк уже въехал в следующую комнату, дверь за ним закрыта
  private training: TrainingRoom | null = null; // комната 1 сейчас учебная
  tut: Tutorial | null = null; // идёт обучение: враги ждут
  mk2 = false; // корпус Mk.II из мастерской
  t2Recoil = 0; // отдача и вспышка второй башни Mk.II (для отрисовки)
  t2Flash = 0;
  mk3 = false; // корпус Mk.III из мастерской после «Молоха» (вместе с mk2)
  t3Angle = 0; // кормовая башня Mk.III: мировой угол, перезарядка, отдача и вспышка
  t3Reload = 0;
  t3Recoil = 0;
  t3Flash = 0;
  interceptCd = 0; // «Ветеран-III»: перехват снаряда сзади
  exitOpen = false; // пролом открыт: въезд в него ведёт на следующую локацию
  fadeT = 0; // затемнение перехода между локациями
  private fadeSwitched = false;
  train: Train = { x: 0, dir: 1, state: "wait", t: 0 };
  armored: ArmoredTrain | null = null;
  mole: MoleFight | null = null;
  moloh: MolohFight | null = null;
  ship: ShipFight | null = null;
  sub: SubFight | null = null; // мини-босс Порта на 14-й волне
  colossus: ColossusFight | null = null; // финальный босс Порта на 20-й волне
  uiScale = 1; // масштаб HUD: миникарта на холсте рисуется в нём же
  zoom = BASE_ZOOM; // масштаб камеры: на «Молохе» отдалена сильнее
  private miniStart = -99;
  arcT = 0; // фаза цикла дуг трансформаторов
  private arcTick = 0;
  private poolTick = 0;
  private trainHitT = 0;
  private trainHit = new Set<Tank>();
  dashDir = 0;
  private teslaT = 0;
  private mineT = 0;
  private reactiveT = 0;
  private shotMul = 1; // множитель урона текущего выстрела (засада)
  // свой набор усилений для дрона, мины или осколков вместо слотов башни
  private modCtx: ModSlot[] | null = null;
  private dashHit = new Set<Tank>();
  private comboT: Partial<Record<ComboId, number>> = {}; // когда синергия последний раз подписывалась
  private synergySeq = 0;
  private synergyNew: { seq: number; ids: ComboId[] } | null = null;
  private volleyId = 0;
  private mgShots = 0;
  private mgCharge = { n: 0, sum: 0 };
  offers: ShopOffer[] = [];
  level = 1;
  xp = 0;
  private rerolls = 0;
  // легендарные усиления
  legendaries: LegendaryId[] = [];
  private legendaryOffer: LegendaryId[] | null = null;
  private offerBoss = true;
  private shotCount = 0; // «Двойной заряд»
  private waveKills = 0; // «Трофейная броня»
  epicShield = 0;
  private shopAfterLegendary = false;
  chests: Chest[] = [];
  balls: { x: number; y: number; life: number; dmg: number; hit: Set<Tank> }[] = [];
  iceFields: { x: number; y: number; r: number; t: number; dur: number; hit: Set<Tank> }[] = [];
  sings: { x: number; y: number; t: number; dur: number }[] = [];
  private gravCharge = 0; // заряд «Гравитационного ядра», с базовой перезарядки
  catalystT = 0;
  private resonanceT = 0;
  private comboN = 0; // число собранных синергий, для «Катализатора»
  waveState: "idle" | "intermission" | "active" = "idle";
  waveT = 0;
  banner: HudState["banner"] = null;
  bannerT = 0;
  bannerId = 0;
  screen: GameScreen = "menu";
  muted = false;
  // статистика забега: чей сейчас урон и сколько набрано
  run: RunStats = Engine.newRun();
  private dmgTag = "other";
  // прогресс между забегами
  meta: MetaState = loadMeta();
  achToast: HudState["achToast"] = null;
  private achSeq = 0;
  private waveHurt = false; // получен урон в этой волне

  private unlock(id: AchId) {
    if (this.tested || this.meta.done.includes(id)) return;
    this.meta.done.push(id);
    saveMeta(this.meta);
    this.achToast = { id, seq: ++this.achSeq };
    this.sfx.pickup();
  }

  // ангар: корпус, расцветка и стартовое орудие; в меню танк сразу меняется
  setHull(k: HullKind) {
    this.hull = k;
    this.meta.hull = k;
    saveMeta(this.meta);
    this.refreshMenuTank();
  }

  setCamo(c: CamoId) {
    this.meta.camo = c;
    saveMeta(this.meta);
    this.emitHud();
  }

  setStartWeapon(w: AmmoKind | null) {
    this.meta.start = w;
    saveMeta(this.meta);
    this.refreshMenuTank();
  }

  private refreshMenuTank() {
    if (this.screen === "menu") {
      const turret = this.player.turret;
      this.player = this.makePlayer();
      this.player.turret = turret;
      this.owned = [this.startGun()];
    }
    this.emitHud();
  }

  // у танка один ствол: стартовое орудие из открытых достижениями заменяет ББ-пушку
  private startGun(): AmmoKind {
    const w = this.meta.start;
    return w && unlockedWeapons(this.meta).includes(w) ? w : "ap";
  }
  record: HudState["record"] = null;

  // рекорд по счёту: сравнить с сохранённым и сохранить новый
  private saveRecord() {
    if (this.tested) return;
    // после воскрешения сравниваем с рекордом до этого забега, а не с только что записанным
    let prev: RunRecord | null = this.record ? this.record.prev : null;
    if (!this.record) {
      try {
        const raw = localStorage.getItem("steel-rubezh-record");
        if (raw) prev = JSON.parse(raw) as RunRecord;
      } catch {
        prev = null;
      }
    }
    const isNew = !prev || this.score > prev.score;
    if (isNew) {
      try {
        localStorage.setItem("steel-rubezh-record", JSON.stringify({ score: this.score, wave: Math.max(1, this.shownWave()), location: this.location }));
        cloudSaved(true); // итоги забега уходят в облако сразу
      } catch {
        // не сохранилось
      }
    }
    this.record = { prev, isNew };
  }

  private static newRun(): RunStats {
    return { time: 0, dmg: {}, kills: {}, best: 0, bestTag: "other", taken: 0, bosses: [] };
  }

  // урон внутри fn засчитывается источнику tag
  private tagged<T>(tag: string, fn: () => T): T {
    const prev = this.dmgTag;
    this.dmgTag = tag;
    try {
      return fn();
    } finally {
      this.dmgTag = prev;
    }
  }

  private runDmg(dmg: number) {
    const r = this.run;
    const tag = this.dmgTag;
    r.dmg[tag] = (r.dmg[tag] ?? 0) + dmg;
    if (dmg > r.best) {
      r.best = dmg;
      r.bestTag = tag;
    }
    if (dmg >= 1000) this.unlock("hit1000");
  }

  private runKill() {
    if (!this.tested && ++this.meta.kills >= 1000) this.unlock("kills1000");
    const tag = this.dmgTag;
    this.run.kills[tag] = (this.run.kills[tag] ?? 0) + 1;
  }
  // настройки игрока
  shakeMul = 1;
  dmgNumbers = true;

  keys = new Set<string>();
  mouse = { x: 0, y: 0, down: false };

  // ---------- сенсорное управление (два стика) ----------
  // левый стик: направление и сила 0..1; корпус разворачивается к нему и едет
  private touchMove = { x: 0, y: 0 };
  // правый стик: башня смотрит по нему, стрельба, пока стик отклонён
  private touchAim: { x: number; y: number } | null = null;
  // последний прицел, чтобы башня не дёргалась после отпускания стика
  private touchAimLast = { ang: -Math.PI / 2, dist: 260 };
  touchMode = false;
  private mouseSeen = false; // мышь уже двигали: до этого в меню башня водит стволом сама

  setTouchMove(x: number, y: number) {
    this.touchMode = true;
    this.touchMove = { x, y };
  }

  setTouchAim(v: { x: number; y: number } | null) {
    this.touchMode = true;
    this.touchAim = v;
    if (!v) this.mouse.down = false;
  }

  touchDash() {
    if (this.screen === "playing") this.tryDash();
  }
  ammoIndex = 0;

  private sfx = new Sfx();
  private onHud: (hud: HudState) => void;
  private raf = 0;
  private last = 0;
  private hudT = 0;
  private destroyed = false;
  private cleanups: (() => void)[] = [];

  constructor(canvas: HTMLCanvasElement, cb: EngineCallbacks) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2d context unavailable");
    this.ctx = ctx;
    this.onHud = cb.onHud;
    this.hull = this.meta.hull;
    this.map = this.firstRoom(!this.meta.tut);
    this.player = this.makePlayer();
    this.owned = [this.startGun()];
    this.buildGroundPattern();
    this.attach();
    this.resize();
    this.emitHud();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  // ---------- lifecycle ----------

  private attach() {
    const onKey = (e: KeyboardEvent) => this.onKeyEvent(e, true);
    const onKeyUp = (e: KeyboardEvent) => this.onKeyEvent(e, false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("resize", this.resize);
    window.addEventListener("blur", this.onBlur);
    window.addEventListener("focus", this.syncFocusAudio);
    document.addEventListener("visibilitychange", this.onBlur);
    this.cleanups.push(() => {
      window.removeEventListener("focus", this.syncFocusAudio);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("resize", this.resize);
      window.removeEventListener("blur", this.onBlur);
      document.removeEventListener("visibilitychange", this.onBlur);
    });

    // браузер включает звук только после действия игрока, а новичок попадает в бой без кнопок
    const unlockAudio = () => this.sfx.init();
    const gestures = ["pointerdown", "touchend", "keydown"] as const;
    for (const g of gestures) window.addEventListener(g, unlockAudio, true);
    this.cleanups.push(() => {
      for (const g of gestures) window.removeEventListener(g, unlockAudio, true);
    });

    const c = this.canvas;
    // слушаем всё окно: над кнопками прицел не застывает, в меню башня следит за мышью
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      this.touchMode = false; // настоящая мышь снова управляет прицелом
      this.mouseSeen = true;
      const r = c.getBoundingClientRect();
      this.mouse.x = e.clientX - r.left;
      this.mouse.y = e.clientY - r.top;
    };
    const onDown = (e: MouseEvent) => {
      if (this.screen !== "playing") return;
      if (e.button === 0) this.mouse.down = true;
    };
    const onUp = (e: MouseEvent) => {
      if (e.button === 0) this.mouse.down = false;
    };
    const onCtx = (e: Event) => e.preventDefault();
    // колесо в бою ничего не делает, но страницу не прокручивает
    const onWheel = (e: WheelEvent) => {
      if (this.screen !== "playing") return;
      e.preventDefault();
    };
    window.addEventListener("pointermove", onMove);
    c.addEventListener("mousedown", onDown);
    window.addEventListener("mouseup", onUp);
    c.addEventListener("contextmenu", onCtx);
    c.addEventListener("wheel", onWheel, { passive: false });
    this.cleanups.push(() => {
      window.removeEventListener("pointermove", onMove);
      c.removeEventListener("mousedown", onDown);
      window.removeEventListener("mouseup", onUp);
      c.removeEventListener("contextmenu", onCtx);
      c.removeEventListener("wheel", onWheel);
    });
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    for (const fn of this.cleanups) fn();
    this.cleanups = [];
  }

  // звук молчит, пока вкладка скрыта или окно без фокуса (требование 1.3 Яндекс Игр)
  private onBlur = (e: Event) => {
    if (this.screen === "playing") this.pause();
    const away = e.type === "blur" || document.hidden || !document.hasFocus();
    this.sfx.setHold("focus", away);
  };

  private syncFocusAudio = () => {
    this.sfx.setHold("focus", document.hidden);
  };

  // пауза от платформы на время рекламы: бой на паузе, звук выключен
  setExternalPause(on: boolean) {
    if (on) this.pause();
    this.sfx.setHold("platform", on);
  }

  private onKeyEvent(e: KeyboardEvent, down: boolean) {
    const code = e.code;
    if (
      [
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
        "Space",
        "KeyW",
        "KeyA",
        "KeyS",
        "KeyD",
      ].includes(code)
    ) {
      if (this.screen === "playing") e.preventDefault();
    }
    if (down) {
      // Esc не занимаем: в полноэкранном режиме им выходят из игры
      if (code === "KeyP") {
        if (this.screen === "playing") this.pause();
        else if (this.screen === "paused") this.resume();
        return;
      }
      if (code === "KeyM") {
        this.toggleMute();
        return;
      }
      if (this.screen !== "playing") return;
      if (code === "KeyE" && !e.repeat) this.fireEmp();
      const shift = code === "ShiftLeft" || code === "ShiftRight" || e.key === "Shift";
      if (shift && !e.repeat) this.tryDash();
      this.keys.add(code);
    } else {
      this.keys.delete(code);
    }
  }

  private resize = () => {
    const parent = this.canvas.parentElement;
    const w = parent ? parent.clientWidth : window.innerWidth;
    const h = parent ? parent.clientHeight : window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2) * this.sharp;
    this.view.w = Math.max(320, w);
    this.view.h = Math.max(240, h);
    this.canvas.width = Math.floor(this.view.w * this.dpr);
    this.canvas.height = Math.floor(this.view.h * this.dpr);
    this.canvas.style.width = `${this.view.w}px`;
    this.canvas.style.height = `${this.view.h}px`;
  };

  // слабая видеокарта не успевает залить большой экран: холст рисуется мельче и растягивается.
  // Если меньше 45 кадров в секунду, шаг вниз; если шаг не помог, дело не в заливке, возвращаемся.
  // Мельче точек экрана картинка мылится, поэтому туда шагаем только когда нет и 30 кадров
  autoSharp = true;
  private sharp = 1;
  private sharpWas = 0; // среднее время кадра до шага
  private sharpN = 0;
  private sharpT = 0;
  private tuneSharp(ms: number) {
    if (!this.autoSharp || this.screen !== "playing" || document.hidden || ms > 250) return;
    this.sharpN++;
    // первые кадры после шага и после паузы не считаются
    if (this.sharpN <= 30) return;
    this.sharpT += ms;
    if (this.sharpN < 150) return;
    const avg = this.sharpT / (this.sharpN - 30);
    this.sharpN = 0;
    this.sharpT = 0;
    if (this.sharpWas && avg > this.sharpWas * 0.93) {
      this.sharp /= 0.8;
      this.autoSharp = false;
    } else if (avg > (this.dpr * 0.8 < 0.99 ? 33 : 22) && this.sharp > 0.6) {
      this.sharpWas = avg;
      this.sharp *= 0.8;
    } else {
      this.sharpWas = 0;
      return;
    }
    this.resize();
  }

  // в новой комнате пробуем вернуть чёткость: просадка могла быть случайной
  private sharpTries = 3;
  private resharp() {
    if (this.sharp >= 1 || this.sharpTries <= 0) return;
    this.sharpTries--;
    this.sharp = 1;
    this.sharpWas = this.sharpN = this.sharpT = 0;
    this.autoSharp = true;
    this.resize();
  }

  private loop = (ts: number) => {
    if (this.destroyed) return;
    this.raf = requestAnimationFrame(this.loop);
    const raw = ts - this.last;
    const dt = clamp(raw / 1000, 0, 0.05);
    this.last = ts;
    // ошибка в одном кадре не должна срывать отрисовку и следующие кадры
    try {
      if (!this.held && (this.screen === "playing" || this.screen === "menu")) this.update(dt);
      // двигатель и тревога звучат только в бою
      if (this.screen !== "playing" || !this.player.alive) this.sfx.engineStop();
      // у каждого этажа свой трек; на паузе и после поражения музыка тише
      this.sfx.music.play(this.location === 3 ? "port" : this.location === 2 ? "zone" : "arena", this.screen === "paused" || this.screen === "gameover" ? 0.5 : 1);
      this.sfx.frame(dt);
    } catch (err) {
      this.frameError(err);
    }
    this.shake = Math.max(0, this.shake - 30 * dt - this.shake * 4 * dt);
    this.tuneSharp(raw);
    try {
      this.prepareRoom();
      renderWorld(this);
    } catch (err) {
      this.frameError(err);
    }
    this.hudT += dt;
    if (this.hudT >= 0.08) {
      this.hudT = 0;
      this.emitHud();
    }
  };

  // в консоль пишем одну и ту же ошибку не чаще раза в 5 секунд
  private errT = 0;
  private errMsg = "";
  private frameError(err: unknown) {
    const msg = String(err);
    const now = performance.now();
    if (msg === this.errMsg && now - this.errT < 5000) return;
    this.errMsg = msg;
    this.errT = now;
    console.error(err);
  }

  // ---------- public controls ----------

  // без аргумента — тот же корпус, что в прошлом забеге. training: с обучением на поле.
  // Из меню бой начинается в той же комнате, что видна за ним: камера просто отъезжает от танка
  start(hull?: HullKind, training = !this.meta.tut) {
    this.sfx.init();
    if (hull) this.hull = hull;
    const keepRoom = this.screen === "menu" && !!this.training === training;
    if (!keepRoom) this.mk1Variants = randomMk1Variants();
    this.reset(training, keepRoom);
    if (this.training) {
      this.tut = newTutorial(this.training.target, this.training.spot, this.player);
      this.waveT = 1e9; // волна начнётся после обучения
    }
    // мышь ещё не двигали: прицел перед танком, а не в углу экрана
    if (!this.mouseSeen) {
      this.mouse.x = this.view.w / 2;
      this.mouse.y = this.view.h * 0.35;
    }
    this.screen = "playing";
    this.emitHud();
  }

  pause() {
    if (this.screen !== "playing") return;
    this.screen = "paused";
    this.mouse.down = false;
    this.emitHud();
  }

  resume() {
    if (this.screen !== "paused") return;
    this.sfx.init();
    this.screen = "playing";
    this.emitHud();
  }

  toMenu() {
    this.reset(!this.meta.tut);
    this.screen = "menu";
    this.emitHud();
  }

  // обучение закончено или пропущено: первая волна
  finishTutorial() {
    if (!this.tut) return;
    this.tut = null;
    this.meta.tut = true;
    saveMeta(this.meta);
    this.waveT = 0.5;
    this.sfx.synergy();
    this.emitHud();
  }

  private updateTutorial(dt: number) {
    if (!this.tut) return;
    const res = stepTutorial(this.tut, this.player, dt);
    if (res === "ok") {
      this.sfx.pickup();
      this.fx.shock(this.player.x, this.player.y, this.player.radius + 60, "#8df29b", 0.45);
      this.emitHud();
    } else if (res === "end") this.finishTutorial();
  }


  applySettings(o: { shake: number; volume: number; sfxVol?: number; tankVol?: number; alertVol?: number; musicVol?: number; dmgNumbers: boolean }) {
    this.shakeMul = o.shake;
    this.dmgNumbers = o.dmgNumbers;
    this.sfx.setVolume(o.volume);
    this.sfx.setBusVolumes(o.sfxVol ?? 1, o.tankVol ?? 0.35, o.alertVol ?? 1);
    this.sfx.music.setVolume(o.musicVol ?? 0.2);
  }

  toggleMute() {
    this.muted = !this.muted;
    this.sfx.setMuted(this.muted);
    this.emitHud();
  }

  // ---------- world setup ----------

  private makePlayer(): Tank {
    const hs = this.hullSpec();
    const maxHp = hs.hp + 20 * this.upgrades.vitality;
    return {
      kind: "player",
      x: this.map.playerStart.x,
      y: this.map.playerStart.y,
      hull: -Math.PI / 2,
      turret: -Math.PI / 2,
      hp: maxHp,
      maxHp,
      radius: hs.radius,
      reload: 0,
      reloadTime: AMMO[0].cooldown,
      armor: 0,
      burst: 0,
      burstT: 0,
      burstInterval: 0,
      burstKind: "mg",
      mgReload: 0,
      alive: true,
      hitFlash: 0,
      recoil: 0,
      treadPhase: 0,
      speed: 0,
      trackT: 0,
      smokeT: 0,
      lastDamageT: -99,
      ai: "player",
      wander: { x: 0, y: 0 },
      thinkT: 0,
      strafe: 1,
      speedFwd: hs.speed,
      hullRot: hs.hullRot,
      turretRot: 3.8,
      dmg: 0,
      bulletSpeed: 0,
      splash: 0,
      keepDist: 0,
      attackRange: 0,
      score: 0,
      label: "Игрок",
      turret2: -Math.PI / 2,
      reload2: 0,
      mortarPhase: "idle",
      mortarT: 0,
      mortarAim: null,
      st: newStatus(),
    };
  }

  // Арена: сколько врагов воюет одновременно, остальные ждут за воротами
  private aliveCap(): number {
    return this.arenaRoom() ? 3 + Math.floor(this.wave / 3) : Infinity;
  }

  // номер комнаты Арены, на других этажах 0
  private arenaRoom(): number {
    return this.location === 1 && this.roomMode() ? this.wave : 0;
  }

  private makeEnemy(kind: EnemyKind, x: number, y: number): Tank {
    const s = ENEMY_STATS[kind];
    // HP растёт на 16% за волну без потолка, броня +1 каждые 5 волн; урон +8% до x2.6 к ~21-й волне
    // в Промзоне всё считается заново с 1-й волны: билд после мастерской тоже начинается с нуля
    const w = this.shownWave();
    const hpMul = 1 + (w - 1) * 0.16;
    const armorAdd = Math.floor(w / 5);
    const dmgMul = Math.min(2.6, 1 + (w - 1) * 0.08) * (ARENA_DMG[this.arenaRoom() - 1] ?? 1);
    return {
      kind,
      x,
      y,
      hull: Math.random() * TAU,
      turret: 0,
      hp: Math.round(s.hp * hpMul),
      maxHp: Math.round(s.hp * hpMul),
      radius: s.radius,
      reload: kind === "heli" ? 2.8 : kind === "super" ? 3.0 : 0.6 + Math.random(),
      reloadTime: s.reloadTime,
      armor: s.armor + armorAdd,
      burst: 0,
      burstT: 0,
      burstInterval: s.burstInterval,
      burstKind: "mg",
      mgReload: kind === "heli" ? 2.0 : 0,
      alive: true,
      hitFlash: 0,
      recoil: 0,
      treadPhase: 0,
      speed: 0,
      trackT: 0,
      smokeT: 0,
      lastDamageT: -99,
      ai: "patrol",
      wander: {
        x: 120 + Math.random() * (this.map.w - 240),
        y: 120 + Math.random() * (this.map.h - 240),
      },
      thinkT: Math.random() * 0.4,
      strafe: Math.random() < 0.5 ? -1 : 1,
      speedFwd: s.speedFwd,
      hullRot: s.hullRot,
      turretRot: s.turretRot,
      dmg: s.dmg * dmgMul,
      bulletSpeed: s.bulletSpeed,
      splash: s.splash,
      keepDist: s.keepDist,
      attackRange: s.attackRange,
      score: s.score,
      label: s.label,
      turret2: kind === "super" ? Math.random() * TAU : 0,
      reload2: kind === "super" ? 1.6 : 0,
      mortarPhase: "idle",
      mortarT: 0,
      mortarAim: null,
      tankBlown: false,
      heal: null,
      shieldMax: kind === "guard" ? Math.round(s.hp * hpMul * 0.4) : 0,
      shieldHp: kind === "guard" ? Math.round(s.hp * hpMul * 0.4) : 0,
      shieldCd: 0,
      shieldHitT: 0,
      shieldIdle: 99,
      st: newStatus(),
    };
  }

  // комната 1: она же фон меню. У новичка комната учебная, с бочками у старта
  private firstRoom(training: boolean): WorldMap {
    this.roomLog = [];
    this.readyRoom = null;
    this.training = null;
    if (!ROOMS_ON) return generateMap((Math.random() * 1e9) | 0);
    if (!training) return this.newRoom(1, 1);
    this.training = trainingRoom((Math.random() * 1e9) | 0);
    this.roomLog.push(this.training.map.room.template);
    return this.training.map;
  }

  private reset(training = false, keepRoom = false) {
    this.revived = false;
    this.tested = this.godMode;
    this.waveCash = 0;
    this.run = Engine.newRun();
    this.record = null;
    this.achToast = null;
    this.location = 1;
    this.locWave0 = 0;
    this.navCols = 0;
    this.mk2 = false;
    this.mk3 = false;
    this.moloh = null;
    this.ship = null;
    this.sub = null;
    this.colossus = null;
    this.armored = null;
    this.mole = null;
    this.host = null;
    this.hostT = HOST_TIME;
    this.initZone();
    this.wetT = 0;
    this.rootT = 0;
    this.flamePress = 0;
    this.exitOpen = false;
    this.fadeT = 0;
    this.roomExit = false;
    this.roomEntered = false;
    this.nextRoom = null;
    this.tut = null;
    const turret = this.player.turret;
    if (!keepRoom) {
      this.zoom = this.baseZoom();
      this.map = this.firstRoom(training);
      if (this.ctx) this.buildGroundPattern();
    }
    this.player = this.makePlayer();
    if (keepRoom) this.player.turret = turret;
    this.enemies = [];
    this.bullets = [];
    this.particles = [];
    this.fx.reset();
    this.tracks = [];
    this.pickups = [];
    this.mines = [];
    this.texts = [];
    this.decals = [];
    this.beams = [];
    this.spawnQueue = [];
    this.boss = null;
    this.pBurnT = 0;
    this.pBurnDps = 0;
    this.blasts = [];
    this.pendingBlasts = [];
    this.score = 0;
    this.money = 0;
    this.kills = 0;
    this.level = 1;
    this.xp = 0;
    this.rerolls = 0;
    this.legendaries = [];
    this.shotCount = 0;
    this.waveKills = 0;
    this.epicShield = 0;
    this.legendaryOffer = null;
    this.shopAfterLegendary = false;
    this.chests = [];
    this.balls = [];
    this.iceFields = [];
    this.sings = [];
    this.gravCharge = 0;
    this.catalystT = 0;
    this.resonanceT = 0;
    this.comboN = 0;
    this.wave = 0;
    this.owned = [this.startGun()];
    this.ammoIndex = 0;
    this.upgrades = {
      armor: 0,
      speed: 0,
      reload: 0,
      damage: 0,
      range: 0,
      bulletspeed: 0,
      vitality: 0,
      aps: 0,
      droneDmg: 0,
      droneRate: 0,
      droneRange: 0,
    };
    this.apsCd = 0;
    this.mods = [];
    this.hullMods = [];
    this.shield = { charges: 0, broken: false, cd: 0, regenT: 0 };
    this.stealthOn = false;
    this.stealthT = 0;
    this.pmines = [];
    this.droneCfg = [];
    this.mineMod = null;
    this.t2Mod = null;
    this.teslaT = 0;
    this.mineT = 0;
    this.reactiveT = 0;
    this.empCd = 0;
    this.capCharge = 0;
    this.emergencyLeft = 0;
    this.invulnT = 0;
    this.oil = [];
    this.concrete = [];
    this.heat = 0;
    this.overheat = false;
    this.laserTarget = null;
    this.laserFocus = 0;
    this.railCharge = 0;
    this.shotMul = 1;
    this.modCtx = null;
    this.puddles = [];
    this.comboT = {};
    this.synergyNew = null;
    this.clouds = [];
    this.dashT = 0;
    this.dashCd = 0;
    this.dashCharges = 1;
    this.mgShots = 0;
    this.mgCharge = { n: 0, sum: 0 };
    this.offers = [];
    this.drones = [];
    this.waveState = "intermission";
    this.waveT = 1;
    this.shake = 0;
    this.banner = null;
    this.bannerT = 0;
    if (!keepRoom) this.snapCamera();
    this.emitHud();
  }

  // ---------- waves ----------

  // Промзона: плотнее с первой волны; вертолёт и «Бункер» теперь эскорт
  private zoneComposition(k: number): EnemyKind[] {
    const mini = k === ZONE_ARMORED || k === ZONE_MOLE;
    const cut = mini ? 2 : 0;
    const counts: [EnemyKind, number][] = [
      ["light", Math.min(6, 3 + Math.floor(k / 3)) - cut - (k >= 3 ? 1 : 0)],
      ["medium", Math.min(5, 2 + Math.floor(k / 3)) - cut - (k >= 4 ? 1 : 0)],
      ["welder", k >= 2 ? Math.min(3, 1 + Math.floor((k - 2) / 4)) : 0],
      ["crane", k >= 4 ? Math.min(2, 1 + Math.floor((k - 4) / 7)) - (mini ? 1 : 0) : 0],
      ["mixer", k >= 3 ? Math.min(2, 1 + Math.floor((k - 3) / 6)) : 0],
      ["heavy", Math.min(4, 1 + Math.floor(k / 4)) - (mini ? 1 : 0)],
      ["flamer", Math.min(3, 1 + Math.floor(k / 5))],
      ["medic", Math.min(2, 1 + Math.floor(k / 8))],
      ["guard", Math.min(3, 1 + Math.floor(k / 6)) - (mini ? 1 : 0)],
      ["heli", ROOMS_ON ? (k === 7 || k === 11 || k === 14 ? 1 : 0) : k >= 10 && k % 4 === 2 ? 1 : 0],
      ["super", ROOMS_ON ? (k === 13 ? 1 : 0) : k === 16 || k === 19 ? 1 : 0],
    ];
    const list: EnemyKind[] = [];
    for (const [kind, n] of counts) for (let i = 0; i < n; i++) list.push(kind);
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  // Порт (3-я локация): вместо лёгкого «Автопушка», вместо среднего «Счетверёнка», вместо тяжёлого «Спарка»,
  // сверху с 3-й волны «Береговое орудие»; поддержка та же, что на арене
  private portComposition(k: number): EnemyKind[] {
    const cut = k === PORT_SHIP || k === PORT_SUB ? 2 : 0; // в волну мини-босса эскорт меньше
    const counts: [EnemyKind, number][] = [
      ["autocannon", Math.min(6, 1 + Math.ceil(k * 0.55)) - cut],
      ["quad", Math.min(5, Math.floor(k * 0.5)) - cut],
      ["twin", Math.max(0, Math.min(4, Math.floor((k - 2) / 2)))],
      ["coastal", k >= 3 ? Math.min(3, 1 + Math.floor((k - 3) / 4)) : 0],
      ["flamer", k >= 4 ? Math.min(3, 1 + Math.floor((k - 4) / 4)) : 0],
      ["medic", k >= 6 ? Math.min(2, 1 + Math.floor((k - 6) / 5)) : 0],
      ["guard", k >= 8 ? Math.min(2, 1 + Math.floor((k - 8) / 5)) : 0],
    ];
    const list: EnemyKind[] = [];
    for (const [kind, n] of counts) for (let i = 0; i < n; i++) list.push(kind);
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  // Арена комнатами: боссы 5-й и 10-й комнат выходят первыми, остальные вперемешку
  private arenaComposition(n: number): EnemyKind[] {
    const list: EnemyKind[] = [];
    for (const [kind, count] of Object.entries(ARENA_ROOMS[clamp(n, 1, ARENA_ROOMS.length) - 1])) {
      for (let i = 0; i < count; i++) list.push(kind as EnemyKind);
    }
    shuffle(list);
    const boss = n === 5 ? list.indexOf("heli") : n === 10 ? list.indexOf("super") : -1;
    if (boss > 0) list.unshift(...list.splice(boss, 1));
    return list;
  }

  private waveComposition(n: number): EnemyKind[] {
    // отладка: состав Порта на текущей карте, пока самой локации нет
    if (this.location === 3 || this.dbgPort) return this.portComposition(this.shownWave());
    if (this.location === 2) return this.zoneComposition(n - BOSS_WAVE);
    if (n === BOSS_WAVE) return ["boss"];
    if (this.roomMode()) return this.arenaComposition(n);
    const heliBoss = n >= 6 && n % 6 === 0;
    // с 10-й волны каждая 10-я — супертяжёлый босс с двумя башнями
    const superBoss = n >= 10 && n % 10 === 0;
    // с 5-й волны плотность растёт медленнее, в боссовую волну эскорт меньше
    const bossReduce = heliBoss || superBoss;
    const light = Math.max(1, Math.min(6, 1 + Math.ceil(n * 0.55)) - (bossReduce ? 2 : 0));
    const medium = Math.max(0, Math.min(5, Math.floor(n * 0.5)) - (bossReduce ? 2 : 0));
    const heavy = Math.max(
      0,
      Math.min(4, Math.floor((n - 2) / 2)) - (superBoss ? 2 : heliBoss ? 1 : 0),
    );
    const list: EnemyKind[] = [];
    for (let i = 0; i < light; i++) list.push("light");
    for (let i = 0; i < medium; i++) list.push("medium");
    for (let i = 0; i < heavy; i++) list.push("heavy");
    // «Факел» с 4-й волны (до 3), «Тягач» с 6-й (до 2), «Заслон» с 8-й (до 2)
    const flamer = n >= 4 ? Math.min(3, 1 + Math.floor((n - 4) / 4)) : 0;
    const medic = n >= 6 ? Math.min(2, 1 + Math.floor((n - 6) / 5)) : 0;
    const guard = n >= 8 ? Math.min(2, 1 + Math.floor((n - 8) / 5)) : 0;
    for (let i = 0; i < flamer; i++) list.push("flamer");
    for (let i = 0; i < medic; i++) list.push("medic");
    for (let i = 0; i < guard; i++) list.push("guard");
    if (superBoss) list.unshift("super");
    // каждая 6-я волна — босс-вертолёт, на 12-й их два
    if (heliBoss) list.unshift("heli");
    if (n === 12) list.unshift("heli");
    // перемешиваем, тяжёлые появляются не первыми
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  private startWave() {
    this.wave++;
    this.waveKills = 0;
    this.waveHurt = false;
    if (this.location >= 2 || this.shownWave() >= 10) this.unlock("wave10");
    this.epicShield = 0;
    this.host = null;
    // босс со своей катсценой: прошлая комната убирается сразу, бой идёт по карте одной арены
    // (в Порту вода канала и доков добавляется в карту комнаты, поэтому и она должна быть уже одна)
    const no = this.shownWave();
    const cut = this.location === 1 ? no === BOSS_WAVE : this.location === 2 ? no === ZONE_LAST : no === PORT_SHIP || no === PORT_SUB || no === PORT_LAST;
    if (cut) this.finalizeRoom();
    if (this.location === 1 && this.wave === BOSS_WAVE) {
      this.startBossFight();
      return;
    }
    if (this.location === 2 && this.wave - BOSS_WAVE === ZONE_LAST) {
      this.startMoloh();
      return;
    }
    // финал Порта: шагоход «Колосс» без эскорта
    if (this.location === 3 && no === PORT_LAST) {
      this.armored = null;
      this.mole = null;
      this.waveState = "active";
      this.refreshSupplies();
      this.emergencyLeft = this.hullLevel("emergency") >= 3 ? 2 : 1;
      this.spawnColossus();
      return;
    }
    const comp = this.waveComposition(this.wave);
    const total = comp.length;
    const helis = comp.filter((k) => k === "heli").length;
    const superBoss = comp.includes("super");
    // хозяин арены выходит первым и у всех на виду, остальные ждут конца катсцены
    const site = this.pit()?.boss;
    const boss = site ? comp.indexOf(site.kind as EnemyKind) : -1;
    if (boss >= 0) this.startHost(comp.splice(boss, 1)[0]);
    // в первой комнате танки выходят по одному: на первом учатся попадать
    const gap = this.arenaRoom() === 1 ? 4.5 : 0.7;
    const lead = this.sceneAt(1)?.kind === "pit" ? LIFT_CALL : 0.4;
    this.resharp();
    this.spawnQueue = comp.map((kind, i) => ({ kind, t: lead + i * gap }));
    this.armored = null;
    this.mole = null;
    this.waveState = "active";
    this.refreshSupplies();
    this.emergencyLeft = this.hullLevel("emergency") >= 3 ? 2 : 1;
    this.spawnMines();
    // комната 3: первый трофейный ящик забега стоит прямо на поле
    const trophy = this.arenaRoom() === TROPHY_ROOM ? this.findFreeSpot(44) : null;
    const arena = this.sceneAt(1);
    if (trophy && arena?.kind === "pit") {
      const at = this.pickSpawn(900);
      giftLift(arena, at.x, at.y, true);
      this.chests.push({ x: at.x, y: at.y, t: 0, ride: LIFT_RISE + 0.4, found: true });
    } else if (trophy) this.chests.push({ ...trophy, t: 0, found: true });
    // в комнатах «БОСС» только на его арене, дальше вертолёт и супертяж — обычные враги
    const bossRoom = !this.roomMode() || !!(this.map as RoomMap).room.boss;
    // на арене босса Арены с самого начала лежат два ремкомплекта
    if (bossRoom && this.arenaRoom()) {
      for (let i = 0; i < 2; i++) {
        const s = this.findFreeSpot(30);
        if (s) this.pickups.push({ ...s, t: 0 });
      }
    }
    this.showBanner(
      t("ВОЛНА {n}", { n: this.shownWave() }),
      bossRoom && superBoss
        ? t("БОСС: СУПЕРТЯЖЁЛЫЙ ТАНК")
        : bossRoom && helis > 1
          ? t("БОСС: ДВА ВЕРТОЛЁТА")
          : bossRoom && helis
            ? t("БОСС: ВЕРТОЛЁТ")
            : trophy
              ? t("найди трофейный ящик")
              : t("противников: {n}", { n: total }),
    );
    this.sfx.horn();
    // мини-боссы Промзоны: 7-я и 14-я волны
    const k = this.wave - BOSS_WAVE;
    if (this.location === 2 && k === ZONE_ARMORED) this.spawnArmored();
    else if (this.location === 2 && k === ZONE_MOLE) this.spawnMole();
    // мини-боссы Порта
    if (this.location === 3 && no === PORT_SHIP) this.spawnShip();
    if (this.location === 3 && no === PORT_SUB) this.spawnSub();
  }

  private pit(): PitScene | null {
    const s = this.sceneAt(1);
    return s?.kind === "pit" ? s : null;
  }

  // края поля: у арены с трибунами оно меньше карты, на зрителей босс не заезжает и не стреляет
  private field(): { l: number; t: number; r: number; b: number } {
    const { w, h } = this.map;
    return this.pit() ? { l: PIT.side, t: PIT.top, r: w - PIT.side, b: h - PIT.bottom } : { l: 0, t: 0, r: w, b: h };
  }

  // мини-босс Арены: вертолёт взлетает с площадки в середине поля
  private startHost(kind: EnemyKind) {
    const s = this.pit();
    if (!s?.boss) return;
    const e = this.makeEnemy(kind, s.hub.x, s.hub.y);
    e.hull = e.turret = Math.PI / 2;
    e.rideAt = { ...s.hub };
    e.ride = e.rideT = 2;
    if (kind === "heli") {
      e.size = HOST_SIZE;
      e.radius *= HOST_SIZE * 0.7; // концы лопастей не в счёт
      e.spin = 0;
    }
    this.enemies.push(e);
    this.host = e;
    this.hostT = 0;
    this.miniStart = this.time;
    s.boss.parked = false;
    this.player.speed = 0;
    this.dashT = 0;
    this.mouse.down = false;
    this.sfx.siren();
  }

  private updateHost(dt: number) {
    const s = this.pit();
    const e = this.host;
    const was = this.hostT;
    this.hostT += dt;
    if (!s?.boss || !e) return;
    const at = (k: number) => was < k && this.hostT >= k;
    s.boss.t = this.hostT < HOST_TIME ? this.hostT : 0;
    if (s.boss.lift) {
      // створки платформы расходятся, «Бункер» поднимается под вторую сирену
      if (at(0.45)) {
        this.sfx.clang(0.9);
        this.shake += 4;
      }
      if (at(1.2)) this.sfx.siren();
      for (const k of [HOST_RISE, 1.9, 2.5, 3]) {
        if (!at(k)) continue;
        this.sfx.explosion(false, 0.3);
        this.shake += 2.5;
      }
    }
    if (e.spin !== undefined) {
      e.spin += dt * 24 * Math.min(1, this.hostT / HOST_RISE) ** 2;
      if (at(0.1)) this.sfx.rotor(HOST_BACK, 0.8);
      // винт гонит пыль от площадки, мелочь вокруг разлетается
      for (const k of [0.8, 1.3, 1.8]) {
        if (!at(k)) continue;
        this.fx.shock(e.x, e.y, 150 + k * 70, "#d8c79a", 0.55);
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * TAU + k;
          this.fx.puff(e.x + Math.cos(a) * 120 * k, e.y + Math.sin(a) * 120 * k, 2, 12, "#a8966a");
        }
        if (k === 1.3) this.shake += 5;
      }
    }
    if (this.hostT > HOST_RISE && e.alive && e.ride) this.updateRide(e, dt);
    if (this.hostT >= HOST_TIME) e.spin = undefined;
  }

  // точка появления подальше от игрока; luck: чем больше, тем реже выигрывает самая дальняя; busy: занятые люки
  private pickSpawn(luck = 300, busy: readonly Vec[] = []): Vec {
    const p = this.player;
    let best = this.map.spawns[0];
    let bestScore = -Infinity;
    for (const s of this.map.spawns) {
      const d = dist(s.x, s.y, p.x, p.y);
      const score = d + Math.random() * luck - (busy.includes(s) ? 2000 : 0);
      if (d > 480 && score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  }

  // «яма»: враг заранее вызывает подъёмник, люк открывается у всех на виду
  private updateLifts() {
    const s = this.sceneAt(1);
    if (s?.kind !== "pit") return;
    const taken = this.map.spawns.filter((o) => liftBusy(s, o.x, o.y));
    let room = this.aliveCap() - this.enemies.filter((e) => e.alive).length;
    for (const q of this.spawnQueue) {
      const full = room-- <= 0;
      if (q.at && (full || taken.includes(q.at) || dist(q.at.x, q.at.y, this.player.x, this.player.y) < 130)) {
        // игрок встал на люк или на поле тесно: люк закрывается, враг выйдет позже в другом месте
        sceneLift(s, q.at.x, q.at.y);
        q.at = undefined;
        q.t = LIFT_CALL;
      }
      if (full) q.t = Math.max(q.t, LIFT_CALL);
      if (full || q.t > LIFT_CALL || q.kind === "heli") continue;
      if (!q.at) {
        // люк, на котором кто-то стоит или едет, тоже занят
        const used = this.map.spawns.filter((o) => this.enemies.some((e) => e.alive && !isAir(e) && dist(e.x, e.y, o.x, o.y) < 100));
        q.at = this.pickSpawn(900, [...taken, ...used, ...this.spawnQueue.flatMap((o) => o.at ?? [])]);
        this.sfx.clang(this.volAt(q.at.x, q.at.y) * 0.5);
        // ремкомплекты со створок съезжают в сторону
        for (const k of this.pickups) if (dist(k.x, k.y, q.at.x, q.at.y) < 74) k.x = q.at.x + (q.at.x < this.map.w / 2 ? 84 : -84);
      }
      sceneLift(s, q.at.x, q.at.y, q.t);
    }
  }

  private spawnEnemy(kind: EnemyKind, at?: Vec) {
    const p = this.player;
    const best = at ?? this.pickSpawn();
    const spread = at ? 0 : 90;
    let x = best.x + (Math.random() - 0.5) * spread;
    let y = best.y + (Math.random() - 0.5) * spread;
    x = clamp(x, 60, this.map.w - 60);
    y = clamp(y, 60, this.map.h - 60);
    let free = false;
    for (let i = 0; i < 24; i++) {
      let blocked = false;
      for (const o of this.map.obstacles) {
        if (o.destroyed) continue;
        if (
          x > o.x - 26 &&
          x < o.x + o.w + 26 &&
          y > o.y - 26 &&
          y < o.y + o.h + 26
        ) {
          blocked = true;
          break;
        }
      }
      if (!blocked && this.map.port && portWet(this.map.port, x, y, 40)) blocked = true;
      if (!blocked) {
        free = true;
        break;
      }
      x = clamp(x + (Math.random() - 0.5) * 120, 60, this.map.w - 60);
      y = clamp(y + (Math.random() - 0.5) * 120, 60, this.map.h - 60);
    }
    // места рядом не нашлось: сама точка появления всегда на суше и свободна
    if (!free) {
      x = best.x;
      y = best.y;
    }
    const e = this.makeEnemy(kind, x, y);
    e.turret = Math.atan2(p.y - y, p.x - x);
    this.enemies.push(e);
    if (at) {
      e.ride = LIFT_RISE;
      e.rideAt = { x, y };
      e.hull = this.navDir(e) ?? e.turret;
      return;
    }
    this.puffSmoke(x, y, 8);
    this.fx.shock(x, y, 44, undefined, 0.3);
  }

  // враг едет наверх: башня уже ищет игрока, но огня нет, пока площадка не встала вровень с полом
  private updateRide(e: Tank, dt: number) {
    const at = e.rideAt ?? e;
    e.x = at.x;
    e.y = at.y;
    if (e.hitFlash > 0) e.hitFlash -= dt;
    e.turret += clamp(angDiff(e.turret, Math.atan2(this.player.y - e.y, this.player.x - e.x)), -e.turretRot * dt, e.turretRot * dt);
    e.ride = Math.max(0, (e.ride ?? 0) - dt);
    if (e.ride || isAir(e)) return;
    e.speed = e.speedFwd * 0.8;
    if (e === this.host) {
      this.fx.shock(e.x, e.y, 210, "#ffb060", 0.5);
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) this.fx.puff(e.x + a * 100, e.y + b * 100, 4, 15, "#b9b2a0");
      this.sfx.clang(1);
      this.sfx.explosion(true, 0.6);
      this.shake += 10;
      return;
    }
    this.puffSmoke(e.x, e.y, 6);
    this.fx.shock(e.x, e.y, 50, undefined, 0.25);
    this.sfx.clang(this.volAt(e.x, e.y) * 0.3);
  }

  // ---------- ящики, бочки и мины ----------

  private findFreeSpot(pad: number): Vec | null {
    for (let i = 0; i < 40; i++) {
      const x = 90 + Math.random() * (this.map.w - 180);
      const y = 90 + Math.random() * ((this.roomExit && this.nextRoom ? this.nextRoom.h : this.map.h) - 180);
      if (dist(x, y, this.player.x, this.player.y) < 240) continue;
      const rail = this.map.rail;
      if (rail && Math.abs(y - rail.y) < rail.h / 2 + pad + 20) continue;
      if (this.map.pools.some((q) => dist(x, y, q.x, q.y) < q.r + pad)) continue;
      // створки подъёмников и площадку босса держим свободными
      const arena = this.pit();
      if (arena && this.map.spawns.some((q) => dist(x, y, q.x, q.y) < 70 + pad)) continue;
      if (arena?.boss && dist(x, y, arena.hub.x, arena.hub.y) < 190 + pad) continue;
      if (this.map.port && portWet(this.map.port, x, y, pad)) continue;
      let ok = true;
      for (const o of this.map.obstacles) {
        if (o.destroyed) continue;
        if (
          x > o.x - pad &&
          x < o.x + o.w + pad &&
          y > o.y - pad &&
          y < o.y + o.h + pad
        ) {
          ok = false;
          break;
        }
      }
      if (ok) return { x, y };
    }
    return null;
  }

  // к началу новой волны взорванные ящики и бочки появляются в новых местах
  private refreshSupplies() {
    const p = this.player;
    for (const o of this.map.obstacles) {
      if (o.crushed && o.destroyed) {
        const nx = clamp(p.x, o.x, o.x + o.w);
        const ny = clamp(p.y, o.y, o.y + o.h);
        if (dist(p.x, p.y, nx, ny) > p.radius + 12) {
          o.destroyed = false;
          o.crushed = false;
        }
        continue;
      }
      if (!o.destroyed || o.look || o.kind === "steel" || o.kind === "pylon") continue;
      const spot = this.findFreeSpot(30);
      if (!spot) break;
      o.x = spot.x - o.w / 2;
      o.y = spot.y - o.h / 2;
      o.destroyed = false;
      o.hp = o.maxHp;
      o.shade = Math.random();
    }
  }

  // с 4-й волны на поле появляются мины
  private spawnMines() {
    // номер волны внутри локации: на новой локации мины снова с малого числа
    const w = this.shownWave();
    const from = this.arenaRoom() ? 6 : 4; // на Арене 4-я комната уже знакомит с «Факелом», 5-я с вертолётом
    if (w < from) return;
    const count = Math.min(6, 2 + Math.floor((w - from) / 2));
    for (let i = 0; i < count; i++) {
      const spot = this.findFreeSpot(26);
      if (!spot) break;
      this.mines.push({ x: spot.x, y: spot.y, r: 9, t: Math.random() * 6 });
    }
    if (this.mines.length > 10) this.mines.splice(0, this.mines.length - 10);
  }

  private updateMines(dt: number) {
    const p = this.player;
    const keep: Mine[] = [];
    for (const m of this.mines) {
      m.t += dt;
      // наезд машиной — детонация под гусеницами
      if (p.alive && dist(m.x, m.y, p.x, p.y) < m.r + p.radius - 2) {
        this.detonateMine(m, "enemy");
        continue;
      }
      keep.push(m);
    }
    this.mines = keep;
  }

  private detonateMine(m: Mine, source: "player" | "enemy") {
    // снимаем мину с поля сразу — иначе она висит и взрывается повторно
    const i = this.mines.indexOf(m);
    if (i >= 0) this.mines.splice(i, 1);
    this.explosion(m.x, m.y, 34, 78, source);
  }

  // ---------- update ----------

  private update(dt: number) {
    this.time += dt;
    if (this.screen === "playing" && this.player.alive) this.run.time += dt;
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) this.banner = null;
    }

    if (this.screen === "menu") {
      this.updateMenuScene(dt);
      this.updateParticles(dt);
      this.fx.update(dt);
      return;
    }

    // катсцена появления босса: игрок и враги ждут
    if (this.boss && this.boss.intro < BOSS_INTRO) this.updateBossIntro(dt);
    else if (this.moloh && this.moloh.stage === "intro") this.updateMolohIntro(dt);
    else if (this.ship && this.ship.stage === "intro") this.updateShipIntro(dt);
    else if (this.sub && this.sub.stage === "intro") this.updateSubIntro(dt);
    else if (this.colossus && this.colossus.stage === "intro") this.updateColIntro(dt);
    else if (this.hostT < HOST_TIME) this.updateHost(dt);
    else {
      this.updatePlayer(dt);
      this.updatePlayerBurn(dt);
      for (const e of this.enemies) if (e.alive) this.updateEnemy(e, dt);
      this.syncLaser();
    }
    this.updateBossDeath(dt);
    this.updateMoloh(dt);
    this.updatePipes(dt);
    this.updateShip(dt);
    this.updateSub(dt);
    this.updateColossus(dt);
    this.updateBlasts(dt);
    this.updateBullets(dt);
    this.updatePuddles(dt);
    this.updateOil(dt);
    this.updateConcrete(dt);
    this.updateMines(dt);
    this.updateTutorial(dt);
    this.updateWaves(dt);
    this.updateExit(dt);
    this.updateZone(dt);
    this.updateNavTick(dt);
    this.updateRoomExit();
    this.crushRoomDecor();
    this.updateScenes(dt);
    this.updatePort();
    this.updatePickups(dt);
    this.updateLegendary(dt);
    this.updateParticles(dt);
    this.fx.update(dt);
    this.updateCamera(dt);
  }

  private mouseWorld(): { x: number; y: number } {
    return { x: this.mouse.x / this.zoom + this.cam.x, y: this.mouse.y / this.zoom + this.cam.y };
  }

  // рывок: туда, куда едем (назад, если зажат S), с неуязвимостью к пулям
  private tryDash() {
    const p = this.player;
    if (!p.alive || this.dashT > 0 || this.dashCharges <= 0) return;
    if (this.tut) this.tut.dashed = true;
    const back = this.keys.has("KeyS") || this.keys.has("ArrowDown");
    this.dashDir = p.hull + (back ? Math.PI : 0);
    // со стиком рывок идёт туда, куда он отклонён
    const tm = this.touchMove;
    if (Math.hypot(tm.x, tm.y) > 0.2) this.dashDir = Math.atan2(tm.y, tm.x);
    this.dashT = DASH_TIME;
    this.dashCharges--;
    if (this.dashCd <= 0) this.dashCd = this.dashCdMax();
    this.dashHit.clear();
    this.puffSmoke(p.x, p.y, 5);
    this.shake += 2;
    this.sfx.dash();
    // 3-й уровень постановщика мин: мина при каждом рывке
    if (this.hullLevel("mines") >= 3) this.dropMine();
  }

  dashCdMax(): number {
    return this.hullSpec().dashCd;
  }

  // форсированный двигатель 3-го уровня даёт второй заряд рывка
  dashMaxCharges(): number {
    return (this.hullLevel("engine") >= 3 ? 2 : 1) + (this.mk2 && this.hull === "light" ? 1 : 0);
  }

  // корпус с учётом Mk.II
  hullSpec(): HullSpec {
    return this.mk3 ? MK3[this.hull] : this.mk2 ? MK2[this.hull] : HULLS[this.hull];
  }

  // мастерская: новый корпус Mk.II, модули переносятся, лишние снимаются с возвратом 60%
  chooseMk2(kind: HullKind) {
    if (this.screen !== "workshop") return;
    this.hull = kind;
    this.mk2 = true;
    const hs = this.hullSpec();
    this.resetBuild();
    const p = this.player;
    p.maxHp = hs.hp + 20 * this.upgrades.vitality;
    p.hp = p.maxHp;
    p.radius = hs.radius;
    p.speedFwd = hs.speed;
    p.hullRot = hs.hullRot;
    this.dashCharges = this.dashMaxCharges();
    this.dashCd = 0;
    this.shield.charges = this.hullLevel("shield") ? this.shieldMax() : 0;
    this.puffSmoke(p.x, p.y, 10);
    this.fx.shock(p.x, p.y, 90, undefined, 0.4);
    this.screen = "playing";
    this.exitOpen = true;
    this.waveState = "intermission";
    this.waveT = 1e9;
    this.showBanner(t("КОРПУС «{name}»", { name: t(hs.name).toUpperCase() }), t("въезжай в пролом в верхней стене"));
    this.sfx.synergy();
    this.emitHud();
  }

  // мастерская после «Молоха»: корпус Mk.III. Сборка сохраняется; модули корпуса сверх новых слотов
  // снимаются с возвратом 60% цены
  chooseMk3(kind: HullKind) {
    if (this.screen !== "workshop" || !this.mk2 || this.mk3) return;
    this.hull = kind;
    this.mk3 = true;
    const hs = this.hullSpec();
    while (this.hullMods.length > hs.slots) {
      const m = this.hullMods.pop();
      if (m) this.money += Math.round(HULL_MOD_DEFS[m.id].baseCost * m.level * 0.6);
    }
    this.onHullModsChanged();
    const p = this.player;
    p.maxHp = hs.hp + 20 * this.upgrades.vitality;
    p.hp = p.maxHp;
    p.radius = hs.radius;
    p.speedFwd = hs.speed;
    p.hullRot = hs.hullRot;
    this.t3Angle = p.hull + Math.PI;
    this.t3Reload = 0;
    this.interceptCd = 0;
    this.dashCharges = this.dashMaxCharges();
    this.dashCd = 0;
    this.shield.charges = this.hullLevel("shield") ? this.shieldMax() : 0;
    this.collideTank(p);
    this.puffSmoke(p.x, p.y, 12);
    this.fx.shock(p.x, p.y, 110, undefined, 0.45);
    this.screen = "playing";
    // «Молох» пришёл по рельсам с востока: теперь этот путь свободен и ведёт в Порт
    this.exitOpen = true;
    this.waveState = "intermission";
    this.waveT = 1e9;
    this.showBanner(t("КОРПУС «{name}»", { name: t(hs.name).toUpperCase() }), t("путь «Молоха» свободен: по рельсам на восток, в Порт"));
    this.sfx.synergy();
    this.emitHud();
  }

  // новый корпус собирается с нуля: усиления, модули, прокачка, сундуки, орудия и деньги обнуляются, уровень танка остаётся
  private resetBuild() {
    this.money = 0;
    this.rerolls = 0;
    this.offers = [];
    this.legendaries = [];
    this.legendaryOffer = null;
    this.shopAfterLegendary = false;
    this.shotCount = 0;
    this.waveKills = 0;
    this.epicShield = 0;
    this.balls = [];
    this.iceFields = [];
    this.sings = [];
    this.gravCharge = 0;
    this.catalystT = 0;
    this.resonanceT = 0;
    this.comboN = 0;
    this.owned = ["ap"];
    this.ammoIndex = 0;
    for (const k of Object.keys(this.upgrades) as StatId[]) this.upgrades[k] = 0;
    this.apsCd = 0;
    this.mods = [];
    this.hullMods = [];
    this.shield = { charges: 0, broken: false, cd: 0, regenT: 0 };
    this.stealthOn = false;
    this.stealthT = 0;
    this.pmines = [];
    this.droneCfg = [];
    this.drones = [];
    this.mineMod = null;
    this.t2Mod = null;
    this.teslaT = 0;
    this.mineT = 0;
    this.reactiveT = 0;
    this.empCd = 0;
    this.capCharge = 0;
    this.emergencyLeft = 0;
    this.heat = 0;
    this.overheat = false;
    this.flamePress = 0;
    this.laserTarget = null;
    this.laserFocus = 0;
    this.railCharge = 0;
    this.shotMul = 1;
    this.modCtx = null;
    this.comboT = {};
    this.synergyNew = null;
    this.mgShots = 0;
    this.mgCharge = { n: 0, sum: 0 };
    this.onHullModsChanged();
  }

  // въезд в пролом (Промзона) или уход по рельсам на восток (Порт): затемнение, на пике грузится новая карта
  private updateExit(dt: number) {
    const p = this.player;
    if (this.fadeT <= 0) {
      if (!this.exitOpen || !p.alive) return;
      if (this.location === 2) {
        if (!this.atPortExit()) return;
      } else if (p.y > 26 + p.radius + 26 || Math.abs(p.x - this.map.w / 2) > 250) return;
      this.fadeT = 0.0001;
      this.fadeSwitched = false;
      this.sfx.horn();
    }
    this.fadeT += dt;
    if (!this.fadeSwitched && this.fadeT >= 0.8) {
      this.fadeSwitched = true;
      if (this.moloh) this.loadMolohArena();
      else if (this.location === 2) this.loadPort();
      else this.loadZone();
    }
    if (this.fadeT >= 1.8) this.fadeT = 0;
  }

  // выход в Порт: восточный край арены «Молоха» у центральных рельсов
  private atPortExit(): boolean {
    const p = this.player;
    const ry = this.map.rail ? this.map.rail.y : this.map.h / 2;
    return p.x >= this.map.w - 70 - p.radius && Math.abs(p.y - ry) < PORT_EXIT_HALF;
  }

  // смена карты: эффекты, следы и надписи старой локации не переезжают на новую
  private clearLocationFx() {
    this.fx.reset();
    this.particles = [];
    this.texts = [];
    this.beams = [];
    this.laserTarget = null;
    this.laserFocus = 0;
  }

  private loadZone() {
    this.location = 2;
    this.exitOpen = false;
    this.clearLocationFx();
    this.map = ROOMS_ON ? this.newRoom(2, 1) : generateMap((Math.random() * 1e9) | 0, 2);
    this.roomExit = false;
    this.roomEntered = false;
    this.nextRoom = null;
    this.buildGroundPattern();
    const p = this.player;
    p.x = this.map.playerStart.x;
    p.y = this.map.playerStart.y;
    p.hull = -Math.PI / 2;
    p.turret = -Math.PI / 2;
    p.speed = 0;
    this.enemies = [];
    this.bullets = [];
    this.pickups = [];
    this.chests = [];
    this.mines = [];
    this.pmines = [];
    this.puddles = [];
    this.oil = [];
    this.concrete = [];
    this.decals = [];
    this.tracks = [];
    this.blasts = [];
    this.pendingBlasts = [];
    this.balls = [];
    this.iceFields = [];
    this.sings = [];
    this.clouds = [];
    this.spawnQueue = [];
    this.initZone();
    this.waveState = "intermission";
    this.waveT = 3.5;
    this.showBanner(t("ПРОМЗОНА"), ROOMS_ON ? t("локация 2 · 15 комнат") : t("локация 2 · 20 волн"));
    this.snapCamera();
    this.emitHud();
  }

  private initZone() {
    this.train = { x: 0, dir: 1, state: "wait", t: 14 };
    this.arcT = 0;
  }

  // ---------- локация 3 «Порт» ----------
  private loadPort() {
    this.location = 3;
    this.clearLocationFx();
    this.locWave0 = this.wave;
    this.ship = null;
    this.sub = null;
    this.colossus = null;
    this.exitOpen = false;
    this.zoom = this.baseZoom();
    this.map = ROOMS_ON ? this.newRoom(3, 1) : generateMap((Math.random() * 1e9) | 0, 3);
    this.roomExit = false;
    this.roomEntered = false;
    this.nextRoom = null;
    this.buildGroundPattern();
    // комната: снизу вверх; большая карта: въезд с запада, по дороге вдоль путей, которыми пришёл «Молох»
    const p = this.player;
    p.x = this.map.playerStart.x;
    p.y = this.map.playerStart.y;
    p.hull = ROOMS_ON ? -Math.PI / 2 : 0;
    p.turret = p.hull;
    p.speed = 0;
    this.enemies = [];
    this.bullets = [];
    this.pickups = [];
    this.chests = [];
    this.mines = [];
    this.pmines = [];
    this.puddles = [];
    this.oil = [];
    this.concrete = [];
    this.decals = [];
    this.tracks = [];
    this.blasts = [];
    this.pendingBlasts = [];
    this.balls = [];
    this.iceFields = [];
    this.sings = [];
    this.clouds = [];
    this.spawnQueue = [];
    this.buildNav();
    this.waveState = "intermission";
    this.waveT = 3.5;
    this.showBanner(t("ПОРТ"), ROOMS_ON ? t("локация 3 · 15 комнат") : t("локация 3 · 20 волн"));
    this.snapCamera();
    this.emitHud();
  }

  // сетка 50 px: клетка закрыта, если в ней глубокая вода или неразрушимое укрытие (с запасом на корпус)
  private buildNav() {
    const port = this.map.port;
    const C = NAV_CELL;
    this.navCols = Math.ceil(this.map.w / C);
    this.navRows = Math.ceil(this.map.h / C);
    const n = this.navCols * this.navRows;
    this.navBlocked = new Uint8Array(n);
    this.navDist = new Int32Array(n).fill(-1);
    for (let j = 0; j < this.navRows; j++) {
      for (let i = 0; i < this.navCols; i++) {
        const x = (i + 0.5) * C;
        const y = (j + 0.5) * C;
        const wet = !!port && port.deep.some((o) => x > o.x - 22 && x < o.x + o.w + 22 && y > o.y - 22 && y < o.y + o.h + 22);
        const wall = this.map.obstacles.some((o) => !o.destroyed && (o.hp === Infinity || o.look) && x > o.x - 24 && x < o.x + o.w + 24 && y > o.y - 24 && y < o.y + o.h + 24);
        if (wet || wall) this.navBlocked[j * this.navCols + i] = 1;
      }
    }
    this.navT = 0;
    this.navBuildT = 2;
  }

  // сетка обхода на всех картах: заново раз в 2 с (стальные блоки ломает босс, «Молох» роняет трубы),
  // расстояния до игрока дважды в секунду
  private updateNavTick(dt: number) {
    if (this.fadeT > 0) return;
    if (!this.navCols || this.navCols !== Math.ceil(this.map.w / NAV_CELL) || this.navRows !== Math.ceil(this.map.h / NAV_CELL)) this.buildNav();
    this.navBuildT -= dt;
    if (this.navBuildT <= 0) this.buildNav();
    this.navT -= dt;
    if (this.navT <= 0) {
      this.navT = 0.5;
      this.updateNav();
    }
  }

  // путь корпуса к точке перекрыт: три луча, по центру и по бортам
  private pathBlocked(e: Tank, tx: number, ty: number): boolean {
    if (this.moveBlocked(e.x, e.y, tx, ty)) return true;
    const a = Math.atan2(ty - e.y, tx - e.x) + Math.PI / 2;
    const ox = Math.cos(a) * e.radius * 0.8;
    const oy = Math.sin(a) * e.radius * 0.8;
    return this.moveBlocked(e.x + ox, e.y + oy, tx + ox, ty + oy) || this.moveBlocked(e.x - ox, e.y - oy, tx - ox, ty - oy);
  }

  private navCell(x: number, y: number): number {
    const i = clamp(Math.floor(x / NAV_CELL), 0, this.navCols - 1);
    const j = clamp(Math.floor(y / NAV_CELL), 0, this.navRows - 1);
    return j * this.navCols + i;
  }

  // поиск в ширину от клетки игрока: в каждой клетке число шагов до него
  private updateNav() {
    const cols = this.navCols;
    const rows = this.navRows;
    const dist = this.navDist;
    dist.fill(-1);
    let start = this.navCell(this.player.x, this.player.y);
    if (this.navBlocked[start]) {
      // игрок прижат к укрытию: начинаем с ближайшей открытой соседней клетки
      const si = start % cols;
      const sj = (start - si) / cols;
      let found = -1;
      for (let r = 1; r <= 2 && found < 0; r++)
        for (let dj = -r; dj <= r && found < 0; dj++)
          for (let di = -r; di <= r && found < 0; di++) {
            const i = si + di;
            const j = sj + dj;
            if (i >= 0 && j >= 0 && i < cols && j < rows && !this.navBlocked[j * cols + i]) found = j * cols + i;
          }
      if (found < 0) return;
      start = found;
    }
    if (this.navQueue.length !== cols * rows) this.navQueue = new Int32Array(cols * rows);
    const q = this.navQueue;
    let head = 0;
    let tail = 0;
    q[tail++] = start;
    dist[start] = 0;
    while (head < tail) {
      const c = q[head++];
      const i = c % cols;
      const j = (c - i) / cols;
      for (const [di, dj] of NAV_DIRS) {
        const ni = i + di;
        const nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= cols || nj >= rows) continue;
        const nc = nj * cols + ni;
        if (this.navBlocked[nc] || dist[nc] >= 0) continue;
        // по диагонали только если оба соседа открыты: не срезаем угол воды
        if (di && dj && (this.navBlocked[j * cols + ni] || this.navBlocked[nj * cols + i])) continue;
        dist[nc] = dist[c] + 1;
        q[tail++] = nc;
      }
    }
  }

  // направление к игроку в обход воды: соседняя клетка с меньшим числом шагов
  private navDir(e: Tank): number | null {
    if (!this.navCols) return null;
    const cols = this.navCols;
    const c = this.navCell(e.x, e.y);
    const i = c % cols;
    const j = (c - i) / cols;
    let best = -1;
    let bestD = this.navDist[c] >= 0 ? this.navDist[c] : 1e9;
    for (const [di, dj] of NAV_DIRS) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= cols || nj >= this.navRows) continue;
      const nc = nj * cols + ni;
      const d = this.navDist[nc];
      if (d < 0 || d >= bestD) continue;
      if (di && dj && (this.navBlocked[j * cols + ni] || this.navBlocked[nj * cols + i])) continue;
      bestD = d;
      best = nc;
    }
    if (best < 0) return null;
    const bi = best % cols;
    const bj = (best - bi) / cols;
    return Math.atan2((bj + 0.5) * NAV_CELL - e.y, (bi + 0.5) * NAV_CELL - e.x);
  }

  // луч движения: укрытия и глубокая вода (для объезда; снаряды над водой летят)
  private moveBlocked(x1: number, y1: number, x2: number, y2: number): boolean {
    if (this.rayBlocked(x1, y1, x2, y2)) return true;
    const port = this.map.port;
    return !!port && portSegWet(port, x1, y1, x2, y2);
  }

  // «Порт»: мелководье тормозит наземные танки (сетка обхода теперь общая, см. updateNavTick)
  private updatePort() {
    const port = this.map.port;
    if (this.location !== 3 || !port || this.fadeT > 0) return;
    const p = this.player;
    if (p.alive && this.dashT <= 0 && portShallow(port, p.x, p.y)) {
      const cap = p.speedFwd * SHALLOW_SPEED;
      p.speed = clamp(p.speed, -cap, cap);
    }
    for (const e of this.enemies) {
      if (!e.alive || isAir(e) || !portShallow(port, e.x, e.y)) continue;
      const cap = e.speedFwd * SHALLOW_SPEED;
      e.speed = clamp(e.speed, -cap, cap);
    }
  }

  // луч маяка: +25% урона по всем, кто в нём
  private beamMul(x: number, y: number): number {
    const port = this.map.port;
    return this.location === 3 && port && inBeam(port, x, y, this.time) ? BEAM_DMG : 1;
  }

  // отладка: сразу в «Порт»
  dbgPortMap() {
    if (this.screen === "menu" || this.screen === "gameover" || this.location === 3) return;
    this.moloh = null;
    this.boss = null;
    this.armored = null;
    this.mole = null;
    this.loadPort();
    if (this.screen !== "playing") this.screen = "playing";
    this.emitHud();
  }

  // поезд по своему расписанию не ходит, пока по путям ездит бронепоезд
  private trainBlocked(): boolean {
    return !!this.armored || !!this.moloh;
  }

  // ---------- мини-босс Порта «Контейнеровоз» ----------
  // порт открывает канал под северным бассейном, корабль заходит в него и швартуется, за кормой сходятся ворота шлюза
  private spawnShip() {
    const port = this.map.port;
    const site = port?.canalSite;
    if (!port || !site) return;
    const rest = shipRest(site);
    const w = this.shownWave();
    const st = ENEMY_STATS.ship;
    const hp = Math.round(st.hp * (1 + (w - 1) * 0.16));
    const s: ShipFight = {
      stage: "intro",
      t: 0,
      hp,
      maxHp: hp,
      armor: st.armor + Math.floor(w / 5),
      dmg: st.dmg * Math.min(2.6, 1 + (w - 1) * 0.08),
      x: rest.x,
      y: SHIP_FROM_Y,
      a: Math.PI / 2,
      path: 0,
      phase: 1,
      traps: 0,
      aims: [Math.PI / 2, Math.PI / 2],
      rec: [0, 0],
      shotT: 0,
      crane: null,
      drops: [],
      lobs: [],
      parts: [],
      smokeT: 0,
    };
    // контейнеры на плитах уезжают вместе с ними (на карте они либо целиком на плитах, либо в стороне)
    const ride: { o: Obstacle; side: -1 | 1 }[] = [];
    for (const o of this.map.obstacles) {
      if (o.destroyed || this.isBorder(o)) continue;
      if (o.x + o.w <= site.x || o.x >= site.x + site.w || o.y + o.h <= site.y || o.y >= site.y + site.h) continue;
      o.destroyed = true;
      // ящики и бочки, раскиданные по плитам, просто падают в щель
      if (o.kind === "steel") ride.push({ o, side: o.x + o.w / 2 < rest.x ? -1 : 1 });
    }
    port.canal = { rect: site, lock: canalLock(site), open: 0, gate: "open", gateK: 0, alarm: SHIP_OPEN0 + SHIP_OPEN + 0.6, ride };
    this.ship = s;
    // части корабля: рубка первой (снаряд, долетевший до неё, попадает в неё), потом корпус от кормы к носу
    const part = (kind: "hull" | "bridge", lx: number, r: number) => {
      const t = this.makeEnemy("ship", s.x, s.y);
      t.spart = kind;
      t.sx = lx;
      t.radius = r;
      t.hp = t.maxHp = 1e9;
      t.mini = true;
      return t;
    };
    s.parts = [part("bridge", SHIP_BRIDGE.x + SHIP_BRIDGE.w / 2, 64)];
    for (const lx of [-230, -140, -50, 40, 130, 220]) s.parts.push(part("hull", lx, 92));
    s.parts.push(part("hull", 290, 55));
    this.enemies.push(...s.parts);
    this.placeShip(s);
    // эскорт подходит после катсцены
    for (const q of this.spawnQueue) q.t += SHIP_INTRO;
    this.bullets = this.bullets.filter((b) => !b.hostile);
    this.mouse.down = false;
    this.dashT = 0;
    this.miniStart = this.time;
    this.sfx.horn();
    this.showBanner(t("ВОЛНА {n}", { n: this.shownWave() }), t("ТРЕВОГА: В ПОРТ ВХОДИТ КОРАБЛЬ"));
    this.emitHud();
  }

  private placeShip(s: ShipFight) {
    const c = Math.cos(s.a);
    const n = Math.sin(s.a);
    for (const t of s.parts) {
      t.x = s.x + c * (t.sx ?? 0);
      t.y = s.y + n * (t.sx ?? 0);
      t.hull = s.a;
    }
  }

  // наземных выталкивает из прямоугольника на ближний берег (по x)
  private pushOffRect(o: Rect) {
    const all = [this.player, ...this.enemies];
    for (const t of all) {
      if (!t.alive || isAir(t) || t.kind === "ship") continue;
      if (t.x + t.radius < o.x || t.x - t.radius > o.x + o.w || t.y + t.radius < o.y || t.y - t.radius > o.y + o.h) continue;
      const left = t.x < o.x + o.w / 2;
      t.x = left ? o.x - t.radius - 18 : o.x + o.w + t.radius + 18;
      t.speed = 0;
      this.puffSmoke(t.x, t.y, 3);
    }
  }

  // плиты разошлись: канал становится водой, контейнеры с плит пропадают, нижняя набережная бассейна разрезана
  private finishCanal() {
    const port = this.map.port;
    const c = port?.canal;
    if (!port || !c) return;
    c.open = 1;
    const gone = new Set(c.ride.map((r) => r.o));
    this.map.obstacles = this.map.obstacles.filter((o) => !gone.has(o));
    c.ride = [];
    const r = c.rect;
    const l = c.lock;
    port.water.push(r);
    port.deep.push({ x: r.x, y: r.y, w: r.w, h: l.y - r.y }, l, { x: r.x, y: l.y + l.h, w: r.w, h: r.y + r.h - l.y - l.h });
    // набережная над входом разрезана: остаются куски слева и справа от канала
    port.quays = port.quays.flatMap((q) => {
      if (q.x >= r.x + r.w || q.x + q.w <= r.x || q.y >= r.y + r.h || q.y + q.h <= r.y) return [q];
      const left = { x: q.x, y: q.y, w: r.x - q.x, h: q.h };
      const right = { x: r.x + r.w, y: q.y, w: q.x + q.w - r.x - r.w, h: q.h };
      return [left, right].filter((k) => k.w > 0);
    });
    this.mines = this.mines.filter((m) => !portWet(port, m.x, m.y, 0));
    this.buildNav();
  }

  private setGate(open: boolean) {
    const port = this.map.port;
    const l = port?.canal?.lock;
    if (!port || !l) return;
    port.deep = port.deep.filter((r) => r !== l);
    if (open) port.deep.push(l);
    this.buildNav();
  }

  private updateShipIntro(dt: number) {
    const s = this.ship;
    const c = this.map.port?.canal;
    if (!s || !c) return;
    const t0 = s.t;
    s.t += dt;
    const t = s.t;
    if (c.alarm > 0) c.alarm -= dt;
    // сирена, пока расходятся плиты
    if (t < SHIP_OPEN0 + SHIP_OPEN && Math.floor(t0 / 1.3) !== Math.floor(t / 1.3)) this.sfx.horn();
    if (t > SHIP_OPEN0 - 0.2 && c.open < 1) {
      this.pushOffRect(c.rect);
      const f = shipOpenF(t);
      if (f > c.open) {
        c.open = f;
        this.shake = Math.max(this.shake, 2.5);
        if (Math.random() < dt * 6) this.sfx.clang(0.4);
      }
      if (f >= 1) this.finishCanal();
    }
    // заход: из верхнего моря через бассейн в канал, носом в тупик
    if (t >= SHIP_ENTRY0) {
      const rest = shipRest(c.rect);
      const u = clamp((t - SHIP_ENTRY0) / (SHIP_MOOR - SHIP_ENTRY0), 0, 1);
      s.path = (rest.y - SHIP_FROM_Y) * (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
      s.x = rest.x;
      s.y = SHIP_FROM_Y + s.path;
    }
    // ворота сходятся за кормой, стенки ловушек откидываются
    if (t >= SHIP_MOOR) {
      if (c.gate === "open") {
        c.gate = "closing";
        this.sfx.horn();
      }
      c.gateK = clamp((t - SHIP_MOOR) / SHIP_GATE, 0, 1);
      if (c.gateK >= 1 && c.gate === "closing") {
        c.gate = "closed";
        this.setGate(false);
        this.sfx.clang(1);
        this.shake += 6;
      }
      const tr = clamp((t - SHIP_MOOR - 0.5) / 0.8, 0, 1);
      if (s.traps < 1 && tr >= 1) this.sfx.clang(0.8);
      s.traps = tr;
    }
    const p = this.player;
    s.aims = s.aims.map((a0, j) => {
      const q = shipPt(s, SHIP_TURRETS[j].x, SHIP_TURRETS[j].y);
      return s.traps > 0.5 ? a0 + clamp(angDiff(a0, Math.atan2(p.y - q.y, p.x - q.x)), -1.5 * dt, 1.5 * dt) : s.a;
    });
    this.placeShip(s);
    if (t >= SHIP_INTRO) {
      s.stage = "fight";
      s.t = 0;
      s.crane = { t: 0, tx: 0, ty: 0, on: false };
      this.shipCranePick(s);
    }
  }

  private updateShip(dt: number) {
    const s = this.ship;
    if (!s || s.stage === "intro" || this.fadeT > 0) return;
    s.t += dt;
    for (let j = 0; j < s.rec.length; j++) s.rec[j] = Math.max(0, s.rec[j] - dt * 45);
    for (const t of s.parts) if (t.hitFlash > 0) t.hitFlash -= dt;
    // навесные снаряды долетают и после гибели корабля
    for (const r of s.lobs) {
      r.t += dt;
      if (r.t >= r.dur) this.explosion(r.tx, r.ty, s.dmg * 0.9, 70, "enemy");
    }
    s.lobs = s.lobs.filter((r) => r.t < r.dur);
    if (s.stage === "sink") {
      this.updateShipSink(dt);
      return;
    }
    const p = this.player;
    // фаза 2: ниже половины брони корабль таранит кормой ворота шлюза
    if (s.phase === 1 && s.hp < s.maxHp * 0.5) {
      s.phase = 2;
      s.stage = "ram";
      s.t = 0;
      this.sfx.horn();
      this.texts.push({ x: s.x, y: s.y - 120, text: t("ТАРАН!"), color: "#ff7a5c", life: 1.6, maxLife: 1.6, size: 20 });
    }
    const canal = this.map.port?.canal;
    if (s.stage === "ram" && canal) {
      const back = 70;
      const restY = shipRest(canal.rect).y;
      if (s.t < 0.9) {
        const u = s.t / 0.9;
        s.y = restY - back * u * u;
      } else {
        if (s.t - dt < 0.9) this.shipBreakGate();
        const u = clamp((s.t - 0.9) / 1.6, 0, 1);
        s.y = restY - back * (1 - (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2));
      }
      if (s.t >= 2.5) {
        s.stage = "fight";
        s.t = 0;
        s.y = restY;
      }
    }
    this.placeShip(s);
    // башни наводятся с упреждением и бьют по очереди
    const per = s.phase === 2 ? 2 : 2.6;
    const st0 = s.shotT;
    s.shotT += dt;
    SHIP_TURRETS.forEach((tr, j) => {
      const q = shipPt(s, tr.x, tr.y);
      const d = dist(q.x, q.y, p.x, p.y);
      const lt = clamp(d / 640, 0, 2);
      const lx = p.x + Math.cos(p.hull) * p.speed * lt * 0.7;
      const ly = p.y + Math.sin(p.hull) * p.speed * lt * 0.7;
      const want = Math.atan2(ly - q.y, lx - q.x);
      s.aims[j] += clamp(angDiff(s.aims[j], want), -1.8 * dt, 1.8 * dt);
      const at = (j === 0 ? 0.15 : 0.65) * per;
      const fired = Math.floor((st0 - at) / per) !== Math.floor((s.shotT - at) / per);
      if (!fired || !p.alive || this.stealthOn || Math.abs(angDiff(s.aims[j], want)) > 0.35) return;
      const heavy = tr.style === "heavy";
      const a = s.aims[j];
      // за укрытием прямой наводкой не достать: навесом поверх контейнеров по метке у игрока
      if (!this.hasLineOfSight(q.x, q.y, p.x, p.y)) {
        const ox = q.x + Math.cos(a) * 70;
        const oy = q.y + Math.sin(a) * 70;
        s.lobs.push({ sx: ox, sy: oy, tx: lx, ty: ly, delay: 0, t: 0, dur: 1.5 });
        this.muzzleFlash(ox, oy, a, 1.1);
        s.rec[j] = 9;
        this.sfx.shoot("heavy", this.volAt(q.x, q.y));
        return;
      }
      const off = heavy ? 8 : 6.5;
      for (const side of [-1, 1]) {
        const mx = q.x + Math.cos(a) * 70 - Math.sin(a) * off * side;
        const my = q.y + Math.sin(a) * 70 + Math.cos(a) * off * side;
        const sa = a + (Math.random() - 0.5) * 0.05;
        const sp = heavy ? 620 : 680;
        this.bullets.push({
          x: mx,
          y: my,
          px: mx,
          py: my,
          vx: Math.cos(sa) * sp,
          vy: Math.sin(sa) * sp,
          dmg: s.dmg * (heavy ? 0.6 : 0.42),
          splash: heavy ? 45 : 30,
          life: 3.6,
          hostile: true,
          owner: s.parts[0],
          air: false,
          color: "#ffd34d",
          big: heavy,
        });
        this.muzzleFlash(mx, my, a, heavy ? 1.1 : 0.8);
      }
      s.rec[j] = 9;
      this.sfx.shoot("heavy", this.volAt(q.x, q.y));
    });
    this.updateShipCrane(s, dt);
  }

  // цикл крана: в начале цикла выбирает место сброса у игрока, если тот в досягаемости стрелы
  private shipCranePick(s: ShipFight) {
    const c = s.crane;
    const p = this.player;
    const port = this.map.port;
    if (!c || !port) return;
    const cp = shipPt(s, SHIP_CRANE.x, SHIP_CRANE.y);
    c.on = false;
    if (!p.alive || s.stage === "sink" || dist(cp.x, cp.y, p.x, p.y) > CRANE_REACH) return;
    if (portWet(port, p.x, p.y, 30)) return;
    c.tx = p.x;
    c.ty = p.y;
    c.on = true;
  }

  private updateShipCrane(s: ShipFight, dt: number) {
    const c = s.crane;
    if (!c) return;
    const prev = c.t;
    c.t += dt * (s.phase === 2 ? 1.25 : 1);
    if (Math.floor(prev / CRANE_P) !== Math.floor(c.t / CRANE_P)) this.shipCranePick(s);
    const k0 = craneState(prev).k;
    const k = craneState(c.t).k;
    if (c.on && k0 < 0.55 && k >= 0.55) this.shipDrop(s, c.tx, c.ty);
  }

  // контейнер падает на отмеченное место; на проездах (ворота, полоса под тупиком) он не остаётся
  private shipDrop(s: ShipFight, x: number, y: number) {
    const port = this.map.port;
    if (!port?.canal) return;
    const canal = port.canal.rect;
    const lock = port.canal.lock;
    const box: Rect = { x: x - BOX_W / 2, y: y - BOX_H / 2, w: BOX_W, h: BOX_H };
    const all = [this.player, ...this.enemies];
    for (const t of all) {
      if (!t.alive || isAir(t) || t.kind === "ship") continue;
      if (!inRect(t.x, t.y, box, t.radius * 0.7)) continue;
      if (t === this.player) this.damagePlayer(s.dmg * 1.3, s.parts[0]);
      else this.damageEnemy(t, s.dmg * 0.6);
    }
    this.explosionVisual(x, y, 70, false);
    this.puffSmoke(x, y, 8);
    this.sfx.clang(1);
    this.sfx.explosion(false, this.volAt(x, y) * 0.8);
    this.shake += 8;
    const strip: Rect = { x: canal.x - 60, y: canal.y + canal.h - 10, w: canal.w + 120, h: 140 };
    const gate: Rect = { x: lock.x - 80, y: lock.y - 30, w: lock.w + 160, h: lock.h + 60 };
    const hits = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    if (hits(box, strip) || hits(box, gate) || portWet(port, x, y, 40)) return;
    if (this.map.obstacles.some((o) => !o.destroyed && hits(box, o))) return;
    const o: Obstacle = { ...box, kind: "steel", hp: Infinity, maxHp: Infinity, destroyed: false, shade: Math.random() };
    this.map.obstacles.push(o);
    s.drops.push(o);
    // кого накрыло, выталкивает к ближнему краю контейнера
    for (const t of all) {
      if (!t.alive || isAir(t) || t.kind === "ship" || !inRect(t.x, t.y, o, t.radius)) continue;
      const dl = t.x - o.x;
      const dr = o.x + o.w - t.x;
      const du = t.y - o.y;
      const dd = o.y + o.h - t.y;
      const m = Math.min(dl, dr, du, dd);
      if (m === dl) t.x = o.x - t.radius - 2;
      else if (m === dr) t.x = o.x + o.w + t.radius + 2;
      else if (m === du) t.y = o.y - t.radius - 2;
      else t.y = o.y + o.h + t.radius + 2;
    }
    // не больше пяти: самый старый разбивается
    if (s.drops.length > 5) {
      const old = s.drops.shift();
      if (old) {
        old.destroyed = true;
        this.map.obstacles = this.map.obstacles.filter((q) => q !== old);
        this.explosionVisual(old.x + old.w / 2, old.y + old.h / 2, 50, false);
      }
    }
    this.buildNav();
  }

  // таран: ворота шлюза ломаются, северный проезд пропадает
  private shipBreakGate() {
    const c = this.map.port?.canal;
    if (!c || c.gate === "broken") return;
    c.gate = "broken";
    const l = c.lock;
    this.setGate(true);
    this.pushOffRect(l);
    for (let i = 0; i < 6; i++) this.explosionVisual(l.x + 20 + Math.random() * (l.w - 40), l.y + Math.random() * l.h, 50 + Math.random() * 40, i < 2);
    this.sparks(l.x + l.w / 2, l.y + l.h / 2, 30, "#ffd27a");
    this.sfx.explosion(true, this.volAt(l.x, l.y));
    this.sfx.clang(1);
    this.shake += 18;
    this.showBanner(t("ВОРОТА ШЛЮЗА СЛОМАНЫ"), t("северный проезд потерян"));
  }

  private damageShip(e: Tank, dmg: number, trueDmg: boolean, pen: number) {
    const s = this.ship;
    if (!s || s.hp <= 0 || s.stage === "intro" || s.stage === "sink") return;
    if (this.wallKey) {
      if (this.wallSeen.has(this.wallKey)) return;
      this.wallSeen.add(this.wallKey);
    }
    dmg *= this.beamMul(e.x, e.y);
    const weak = e.spart === "bridge";
    let armor = e.st.acidT > 0 && e.st.acidArmor ? s.armor * 0.7 : s.armor;
    if (e.st.armorBreakT > 0) armor *= 0.5;
    armor *= 1 - pen;
    if (weak) dmg *= 1.5;
    dmg = trueDmg ? dmg : Math.max(dmg * ARMOR_PASS, dmg - armor);
    dmg = Math.min(dmg, s.hp);
    if (dmg <= 0) return;
    s.hp -= dmg;
    this.runDmg(dmg);
    e.hitFlash = 0.12;
    if (dmg >= 15) {
      this.texts.push({
        x: e.x + (Math.random() - 0.5) * 14,
        y: e.y - e.radius * 0.5,
        text: `-${Math.round(dmg)}`,
        color: weak ? "#ff9a5c" : "#ffe9a8",
        life: 0.7,
        maxLife: 0.7,
        size: weak ? 15 : 12,
      });
    }
    if (s.hp <= 0) this.shipDown();
  }

  private shipDown() {
    const s = this.ship;
    if (!s) return;
    s.hp = 0;
    s.stage = "sink";
    s.t = 0;
    if (s.crane) s.crane.on = false;
    for (const t of s.parts) t.alive = false;
    this.bullets = this.bullets.filter((b) => !b.hostile || b.owner !== s.parts[0]);
    // награда на восточном берегу канала: в воду не падает
    const cr = this.map.port?.canal?.rect;
    const bx = cr ? cr.x + cr.w + 70 : this.player.x;
    for (let i = 0; i < 3; i++) this.pickups.push({ x: bx, y: s.y - 80 + i * 80, t: 0 });
    this.chests.push({ x: bx + 50, y: s.y, t: 0 });
    this.kills++;
    this.addXp(ENEMY_XP.ship, s.x, s.y);
    this.addScore(ENEMY_STATS.ship.score, s.x, s.y);
    this.addMoney(300, bx, s.y - 40);
    this.run.bosses.push("«Контейнеровоз»");
    this.showBanner(t("«КОНТЕЙНЕРОВОЗ» ПОТОПЛЕН"), t("мини-босс повержен"));
    this.sfx.explosion(true, 1);
    this.shake += 20;
  }

  // горит и рвётся по всему корпусу, потом уходит под воду; канал остаётся пустым
  private updateShipSink(dt: number) {
    const s = this.ship;
    if (!s) return;
    if (s.t < 2.8 && Math.random() < dt * 9) {
      const q = shipPt(s, -300 + Math.random() * 600, (Math.random() - 0.5) * 150);
      this.explosionVisual(q.x, q.y, 40 + Math.random() * 60, Math.random() < 0.3);
      this.sfx.explosion(Math.random() < 0.3, this.volAt(q.x, q.y) * 0.7);
      this.shake += 1.5;
    }
    if (s.t >= 6.2) {
      this.enemies = this.enemies.filter((e) => e.kind !== "ship");
      this.ship = null;
    }
  }


  // ---------- мини-босс Порта «Подлодка» ----------
  // открываются два сухих дока, лодка всплывает в доке у игрока; дальше ныряет и всплывает в глубокой воде,
  // ближайшей к игроку: орудие в носу, ракеты из шахт по меткам на суше, торпеды вдоль воды к берегу
  private spawnSub() {
    const port = this.map.port;
    const sites = port?.dockSites;
    if (!port || !sites) return;
    const w = this.shownWave();
    const hp = Math.round(SUB_HP * (1 + (w - 1) * 0.16));
    const p = this.player;
    // всплывает в доке, ближнем к игроку
    const di = sites.map((o, i) => ({ i, d: dist(o.x + o.w / 2, o.y + o.h / 2, p.x, p.y) })).sort((a, b) => a.d - b.d)[0].i;
    const dk = sites[di];
    const cx = dk.x + dk.w / 2;
    const cy = dk.y + dk.h / 2;
    const vert = dk.axis === "x"; // плиты расходятся по x: док вытянут по y
    const s: SubFight = {
      stage: "intro",
      t: 0,
      hp,
      maxHp: hp,
      armor: ENEMY_STATS.ship.armor + Math.floor(w / 5),
      dmg: ENEMY_STATS.ship.dmg * Math.min(2.6, 1 + (w - 1) * 0.08),
      x: cx,
      y: cy,
      a: vert ? (p.y > cy ? Math.PI / 2 : -Math.PI / 2) : p.x > cx ? 0 : Math.PI,
      phase: 1,
      mode: "under",
      mt: 0,
      from: vert ? { x: cx, y: cy + (dk.h / 2) * (p.y > cy ? -1 : 1) } : { x: cx + (dk.w / 2) * (p.x > cx ? -1 : 1), y: cy },
      up: 0,
      ap: 0,
      open: 0,
      aim: 0,
      rec: 0,
      fired: 0,
      launched: false,
      torp: false,
      rockets: [],
      torps: [],
      parts: [],
    };
    s.aim = s.a;
    // контейнеры, стоящие на плитах доков, уезжают вместе с плитами
    const ride: PortDocks["ride"] = [];
    for (const o of this.map.obstacles) {
      if (o.destroyed || this.isBorder(o)) continue;
      sites.forEach((d, i) => {
        if (o.x + o.w <= d.x || o.x >= d.x + d.w || o.y + o.h <= d.y || o.y >= d.y + d.h) return;
        o.destroyed = true;
        const side = d.axis === "y" ? (o.y + o.h / 2 < d.y + d.h / 2 ? -1 : 1) : o.x + o.w / 2 < d.x + d.w / 2 ? -1 : 1;
        if (o.kind === "steel") ride.push({ o, dock: i, side });
      });
    }
    port.docks = { sites, open: sites.map(() => 0), alarm: SUB_OPEN0 + SUB_OPEN + 1, ride, done: false };
    this.sub = s;
    // части: шахты первыми (слабое место, пока открыты крышки), потом корпус, перископ отдельно
    const part = (kind: "hull" | "silo" | "scope", lx: number, r: number) => {
      const t = this.makeEnemy("ship", s.x, s.y);
      t.spart = kind;
      t.sx = lx;
      t.radius = r;
      t.hp = t.maxHp = 1e9;
      t.mini = true;
      t.buried = true;
      return t;
    };
    s.parts = [part("silo", -64, 24), part("silo", -26, 24), part("scope", SUB_SAIL.x, 16)];
    for (const lx of [-100, 20, 60, 100]) s.parts.push(part("hull", lx, 30));
    this.enemies.push(...s.parts);
    this.placeSub(s);
    for (const q of this.spawnQueue) q.t += SUB_INTRO;
    this.bullets = this.bullets.filter((b) => !b.hostile);
    this.mouse.down = false;
    this.dashT = 0;
    this.miniStart = this.time;
    this.sfx.horn();
    this.showBanner(t("ВОЛНА {n}", { n: this.shownWave() }), t("ТРЕВОГА: ОТКРЫВАЮТСЯ ДОКИ"));
    this.emitHud();
  }

  // где сейчас перископ: под водой идёт от from к точке всплытия
  private subScope(s: SubFight): Vec {
    const u = s.mode === "under" ? s.ap : 1;
    return subPt({ x: s.from.x + (s.x - s.from.x) * u, y: s.from.y + (s.y - s.from.y) * u, a: s.a }, SUB_SAIL.x, 0);
  }

  // части за лодкой; под водой неуязвимы, кроме перископа на подходе
  private placeSub(s: SubFight) {
    const surfaced = s.stage === "fight" && s.up > 0.5;
    const scope = this.subScope(s);
    for (const t of s.parts) {
      if (t.spart === "scope") {
        t.x = scope.x;
        t.y = scope.y;
        t.buried = !(s.stage === "fight" && ((s.mode === "under" && s.ap > 0.05) || s.mode === "rings"));
      } else {
        const q = subPt(s, t.sx ?? 0, 0);
        t.x = q.x;
        t.y = q.y;
        t.buried = !surfaced;
      }
      t.hull = s.a;
    }
  }

  // доки раскрылись: под плитами вода, лодка может туда нырять
  private finishDocks() {
    const port = this.map.port;
    const d = port?.docks;
    if (!port || !d || d.done) return;
    d.done = true;
    d.open = d.sites.map(() => 1);
    const gone = new Set(d.ride.map((r) => r.o));
    this.map.obstacles = this.map.obstacles.filter((o) => !gone.has(o));
    d.ride = [];
    for (const o of d.sites) {
      const r = { x: o.x, y: o.y, w: o.w, h: o.h };
      port.water.push(r);
      port.deep.push(r);
    }
    this.mines = this.mines.filter((m) => !portWet(port, m.x, m.y, 0));
    this.buildNav();
  }

  // ближайшая к игроку точка всплытия и откуда к ней идёт перископ (по той же воде)
  private subPickSpot(s: SubFight) {
    const port = this.map.port;
    if (!port) return;
    const p = this.player;
    const spots = subSpots(port, this.map.w, this.map.h);
    if (!spots.length) return;
    let best = spots[0];
    let bd = Infinity;
    for (const q of spots) {
      const d = dist(q.x, q.y, p.x, p.y);
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
    const half = SUB_LEN / 2 + 14;
    const r = best.r;
    s.x = best.x;
    s.y = best.y;
    if (best.vert) {
      s.a = p.y > best.y ? Math.PI / 2 : -Math.PI / 2;
      const fy = clamp(best.y - Math.sin(s.a) * 380, r.y + half, r.y + r.h - half);
      s.from = { x: best.x, y: fy };
    } else {
      s.a = p.x > best.x ? 0 : Math.PI;
      const fx = clamp(best.x - Math.cos(s.a) * 380, r.x + half, r.x + r.w - half);
      s.from = { x: fx, y: best.y };
    }
  }

  private updateSubIntro(dt: number) {
    const s = this.sub;
    const d = this.map.port?.docks;
    if (!s || !d) return;
    const t0 = s.t;
    s.t += dt;
    const t = s.t;
    if (d.alarm > 0) d.alarm -= dt;
    if (t < SUB_OPEN0 + SUB_OPEN && Math.floor(t0 / 1.3) !== Math.floor(t / 1.3)) this.sfx.horn();
    if (t > SUB_OPEN0 - 0.2 && !d.done) {
      for (const o of d.sites) this.pushOffRect(o);
      let all = true;
      d.sites.forEach((o, i) => {
        const f = dockOpenF(o.delay, t);
        if (f > d.open[i]) {
          d.open[i] = f;
          this.shake = Math.max(this.shake, 2);
          if (Math.random() < dt * 5) this.sfx.clang(0.4);
        }
        if (f < 1) all = false;
      });
      if (all) this.finishDocks();
    }
    // перископ входит в док через шлюз, круги на воде, лодка всплывает
    if (t >= SUB_ARRIVE && t < SUB_RISE - 1) {
      s.mode = "under";
      s.ap = clamp((t - SUB_ARRIVE) / (SUB_RISE - 1 - SUB_ARRIVE), 0, 1);
    } else if (t >= SUB_RISE - 1 && t < SUB_RISE) {
      s.mode = "rings";
      s.mt = t - (SUB_RISE - 1);
    } else if (t >= SUB_RISE) {
      s.mode = t < SUB_RISE + 0.6 ? "rise" : "up";
      s.up = clamp((t - SUB_RISE) / 0.6, 0, 1);
    }
    const p = this.player;
    if (s.up >= 1) s.aim += clamp(angDiff(s.aim, Math.atan2(p.y - s.y, p.x - s.x)), -2 * dt, 2 * dt);
    this.placeSub(s);
    if (t >= SUB_INTRO) {
      this.finishDocks();
      s.stage = "fight";
      s.mode = "up";
      s.up = 1;
      s.mt = 0;
      s.fired = 0;
      s.launched = false;
      s.torp = false;
      this.placeSub(s);
    }
  }

  private updateSub(dt: number) {
    const s = this.sub;
    if (!s || s.stage === "intro" || this.fadeT > 0) return;
    s.t += dt;
    s.rec = Math.max(0, s.rec - dt * 45);
    for (const t of s.parts) if (t.hitFlash > 0) t.hitFlash -= dt;
    this.updateSubShots(s, dt);
    if (s.stage === "sink") {
      this.updateSubSink(dt);
      return;
    }
    const p = this.player;
    if (s.phase === 1 && s.hp < s.maxHp * 0.5) {
      s.phase = 2;
      this.sfx.horn();
      this.texts.push({ x: s.x, y: s.y - 80, text: t("БОЕВАЯ ТРЕВОГА!"), color: "#ff7a5c", life: 1.6, maxLife: 1.6, size: 20 });
    }
    s.mt += dt;
    const under = s.phase === 2 ? 2.2 : 3;
    switch (s.mode) {
      case "under":
        s.up = 0;
        s.open = 0;
        s.ap = clamp(s.mt / under, 0, 1);
        if (s.mt >= under) this.subMode(s, "rings");
        break;
      case "rings":
        if (s.mt >= 1) this.subMode(s, "rise");
        break;
      case "rise":
        s.up = clamp(s.mt / 0.6, 0, 1);
        if (s.mt >= 0.6) this.subMode(s, "up");
        break;
      case "up": {
        s.up = 1;
        const want = Math.atan2(p.y - s.y, p.x - s.x);
        s.aim += clamp(angDiff(s.aim, want), -2.5 * dt, 2.5 * dt);
        // орудие: три выстрела за всплытие
        const shotsAt = [0.5, 1.6, 2.7];
        if (s.fired < shotsAt.length && s.mt >= shotsAt[s.fired]) {
          s.fired++;
          if (p.alive && !this.stealthOn) this.subGun(s);
        }
        // крышки шахт открываются, залп по меткам у игрока
        s.open = s.mt < 3 ? clamp((s.mt - 0.3) / 0.4, 0, 1) : clamp(1 - (s.mt - 3) / 0.4, 0, 1);
        if (!s.launched && s.mt >= 0.9) {
          s.launched = true;
          if (p.alive && !this.stealthOn) this.subLaunch(s);
        }
        if (!s.torp && s.mt >= 1.8) {
          s.torp = true;
          if (p.alive && !this.stealthOn) this.subTorpedo(s);
        }
        if (s.mt >= 3.6) this.subMode(s, "dive");
        break;
      }
      case "dive":
        s.up = clamp(1 - s.mt / 0.7, 0, 1);
        s.open = 0;
        if (s.mt >= 0.7) {
          this.subPickSpot(s);
          this.subMode(s, "under");
        }
        break;
    }
    this.placeSub(s);
  }

  private subMode(s: SubFight, mode: SubFight["mode"]) {
    s.mode = mode;
    s.mt = 0;
    if (mode === "under") s.ap = 0;
    if (mode === "rise") this.sfx.explosion(false, this.volAt(s.x, s.y) * 0.4);
    if (mode === "up") {
      s.fired = 0;
      s.launched = false;
      s.torp = false;
    }
  }

  // палубное орудие в носу: тяжёлый снаряд с упреждением
  private subGun(s: SubFight) {
    const p = this.player;
    const g = subPt(s, SUB_GUN.x, SUB_GUN.y);
    const d = dist(g.x, g.y, p.x, p.y);
    const lt = clamp(d / 700, 0, 2);
    const lx = p.x + Math.cos(p.hull) * p.speed * lt * 0.6;
    const ly = p.y + Math.sin(p.hull) * p.speed * lt * 0.6;
    const a = Math.atan2(ly - g.y, lx - g.x) + (Math.random() - 0.5) * 0.04;
    s.aim = a;
    const mx = g.x + Math.cos(a) * (SUB_GUN.L + 4);
    const my = g.y + Math.sin(a) * (SUB_GUN.L + 4);
    this.bullets.push({ x: mx, y: my, px: mx, py: my, vx: Math.cos(a) * 700, vy: Math.sin(a) * 700, dmg: s.dmg * 0.8, splash: 60, life: 2.4, hostile: true, owner: s.parts[0], air: false, color: "#ff5a3a", big: true });
    s.rec = 7;
    this.muzzleFlash(mx, my, a, 1.3);
    this.shake += 2;
    this.sfx.shoot("heavy", this.volAt(g.x, g.y));
  }

  // ракеты из шахт: одна по игроку, остальные вокруг него; метки видны до падения
  private subLaunch(s: SubFight) {
    const p = this.player;
    const n = s.phase === 2 ? 6 : 4;
    for (let j = 0; j < n; j++) {
      const [hx, hy] = SUB_HATCHES[j % SUB_HATCHES.length];
      const h = subPt(s, hx, hy);
      const ang = Math.random() * Math.PI * 2;
      const rad = j === 0 ? 0 : 90 + Math.random() * 170;
      const tx = clamp(p.x + Math.cos(ang) * rad, 40, this.map.w - 40);
      const ty = clamp(p.y + Math.sin(ang) * rad, 40, this.map.h - 40);
      s.rockets.push({ sx: h.x, sy: h.y, tx, ty, delay: j * 0.18, t: 0, dur: 1.4 });
    }
    this.sfx.shoot("mlrs", this.volAt(s.x, s.y));
  }

  // торпеды идут по воде к игроку и рвутся, когда упираются в берег
  private subTorpedo(s: SubFight) {
    const p = this.player;
    const b = subPt(s, 120, 0);
    const base = Math.atan2(p.y - b.y, p.x - b.x);
    const spread = s.phase === 2 ? [-0.22, 0.22] : [0];
    for (const da of spread) {
      const a = base + da;
      s.torps.push({ x: b.x, y: b.y, tx: b.x + Math.cos(a) * 1600, ty: b.y + Math.sin(a) * 1600, a });
    }
    this.sfx.shoot("rocket", this.volAt(b.x, b.y) * 0.6);
  }

  private updateSubShots(s: SubFight, dt: number) {
    const port = this.map.port;
    for (const r of s.rockets) {
      if (r.delay > 0) {
        r.delay -= dt;
        if (r.delay <= 0) this.sfx.shoot("rocket", this.volAt(r.sx, r.sy) * 0.5);
        continue;
      }
      r.t += dt;
      if (r.t >= r.dur) this.explosion(r.tx, r.ty, s.dmg * 0.6, 70, "enemy");
    }
    s.rockets = s.rockets.filter((r) => r.delay > 0 || r.t < r.dur);
    const wet = (x: number, y: number) => !!port && port.water.some((o) => inRect(x, y, o));
    s.torps = s.torps.filter((q) => {
      const step = 420 * dt;
      q.x += Math.cos(q.a) * step;
      q.y += Math.sin(q.a) * step;
      const p = this.player;
      const hitP = p.alive && dist(q.x, q.y, p.x, p.y) < p.radius + 10;
      const ahead = { x: q.x + Math.cos(q.a) * 14, y: q.y + Math.sin(q.a) * 14 };
      if (hitP || !wet(ahead.x, ahead.y)) {
        this.explosion(q.x, q.y, s.dmg, 90, "enemy");
        return false;
      }
      return dist(q.x, q.y, q.tx, q.ty) > 20;
    });
  }

  private damageSub(e: Tank, dmg: number, trueDmg: boolean, pen: number) {
    const s = this.sub;
    if (!s || s.hp <= 0 || s.stage !== "fight" || e.buried) return;
    if (this.wallKey) {
      if (this.wallSeen.has(this.wallKey)) return;
      this.wallSeen.add(this.wallKey);
    }
    // попадание в перископ: лодка всплывает раньше, прямо там, где шла
    if (e.spart === "scope") {
      if (s.mode === "under") {
        const q = this.subScope(s);
        s.x = q.x - Math.cos(s.a) * SUB_SAIL.x;
        s.y = q.y - Math.sin(s.a) * SUB_SAIL.x;
        this.subMode(s, "rings");
        this.texts.push({ x: e.x, y: e.y - 20, text: t("ПЕРИСКОП!"), color: "#9fe8ff", life: 1, maxLife: 1, size: 14 });
      }
      e.hitFlash = 0.12;
      return;
    }
    dmg *= this.beamMul(e.x, e.y);
    const weak = e.spart === "silo" && s.open > 0.5;
    let armor = e.st.acidT > 0 && e.st.acidArmor ? s.armor * 0.7 : s.armor;
    if (e.st.armorBreakT > 0) armor *= 0.5;
    armor *= 1 - pen;
    if (weak) dmg *= 1.5;
    dmg = trueDmg ? dmg : Math.max(dmg * ARMOR_PASS, dmg - armor);
    dmg = Math.min(dmg, s.hp);
    if (dmg <= 0) return;
    s.hp -= dmg;
    this.runDmg(dmg);
    e.hitFlash = 0.12;
    if (dmg >= 15) {
      this.texts.push({ x: e.x + (Math.random() - 0.5) * 14, y: e.y - e.radius * 0.5, text: `-${Math.round(dmg)}`, color: weak ? "#ff9a5c" : "#ffe9a8", life: 0.7, maxLife: 0.7, size: weak ? 15 : 12 });
    }
    if (s.hp <= 0) this.subDown();
  }

  private subDown() {
    const s = this.sub;
    if (!s) return;
    s.hp = 0;
    s.stage = "sink";
    s.t = 0;
    s.up = 1;
    s.open = 0;
    for (const t of s.parts) t.alive = false;
    this.bullets = this.bullets.filter((b) => !b.hostile || b.owner !== s.parts[0]);
    // награда у игрока: лодка в воде, сам он на суше
    const p = this.player;
    // точка награды: рядом с игроком, но не в воде и не за краем карты
    const land = (dx: number, dy: number) => {
      const x = clamp(p.x + dx, 40, this.map.w - 40);
      const y = clamp(p.y + dy, 40, this.map.h - 40);
      return this.map.port && portWet(this.map.port, x, y, 20) ? { x: p.x, y: p.y } : { x, y };
    };
    for (let i = 0; i < 3; i++) this.pickups.push({ ...land(Math.cos(i * 2.1) * 70, Math.sin(i * 2.1) * 70), t: 0 });
    this.chests.push({ ...land(40, -60), t: 0 });
    this.kills++;
    this.addXp(ENEMY_XP.ship, s.x, s.y);
    this.addScore(ENEMY_STATS.ship.score, s.x, s.y);
    this.addMoney(300, p.x, p.y - 40);
    this.run.bosses.push("«Подлодка»");
    this.showBanner(t("«ПОДЛОДКА» ПОТОПЛЕНА"), t("мини-босс повержен"));
    this.sfx.explosion(true, this.volAt(s.x, s.y));
    this.shake += 16;
  }

  // горит и рвётся, потом уходит под воду; ракеты и торпеды, что уже в пути, долетают
  private updateSubSink(dt: number) {
    const s = this.sub;
    if (!s) return;
    if (s.t < 2.6 && Math.random() < dt * 8) {
      const q = subPt(s, -110 + Math.random() * 220, (Math.random() - 0.5) * 50);
      this.explosionVisual(q.x, q.y, 30 + Math.random() * 50, Math.random() < 0.3);
      this.sfx.explosion(Math.random() < 0.3, this.volAt(q.x, q.y) * 0.7);
      this.shake += 1;
    }
    if (s.t >= 5.2 && !s.rockets.length && !s.torps.length) {
      this.enemies = this.enemies.filter((e) => !s.parts.includes(e));
      this.sub = null;
    }
  }

  // ---------- финальный босс Порта «Колосс» ----------
  // шагоход выходит из моря со стороны, ближней к игроку, и ходит по всей карте: над ящиками, контейнерами и водой
  private colFrom: Vec = { x: 0, y: 0 };
  private colTo: Vec = { x: 0, y: 0 };
  private colRoar = false;

  // центр камеры: от него считается параллакс высоких частей
  colCam(): Vec {
    return { x: this.cam.x + this.view.w / (2 * this.zoom), y: this.cam.y + this.view.h / (2 * this.zoom) };
  }

  private colOwner(c: ColossusFight): Tank {
    return c.parts[c.parts.length - 1];
  }

  private spawnColossus() {
    const port = this.map.port;
    if (!port) return;
    const w = this.shownWave();
    const st = ENEMY_STATS.moloh;
    const hp = Math.round(COL_HP * (1 + (w - 1) * 0.16));
    const p = this.player;
    const seaY = port.sea.y;
    const seaX = port.sea.x ?? this.map.w;
    const north = port.sea.x === undefined || p.y - seaY < seaX - p.x;
    let a: number;
    if (north) {
      const x = clamp(p.x, 520, seaX - 520);
      this.colFrom = { x, y: seaY - 780 };
      this.colTo = { x, y: clamp(p.y - 460, seaY - 60, seaY + 330) };
      a = Math.PI / 2;
    } else {
      const y = clamp(p.y, seaY + 520, this.map.h - 420);
      this.colFrom = { x: seaX + 780, y };
      this.colTo = { x: clamp(p.x + 460, seaX - 330, seaX + 60), y };
      a = Math.PI;
    }
    const c: ColossusFight = {
      stage: "intro",
      t: 0,
      hp,
      maxHp: hp,
      armor: st.armor + Math.floor(w / 5),
      dmg: st.dmg * Math.min(2.6, 1 + (w - 1) * 0.08),
      x: this.colFrom.x,
      y: this.colFrom.y,
      a,
      vx: 0,
      vy: 0,
      z: COL_Z,
      phase: 1,
      side: Math.random() < 0.5 ? 1 : -1,
      sideT: 4,
      legs: [],
      parts: [],
      tur: 0,
      recoil: [0, 0],
      gunCd: 1.5,
      gunShots: 0,
      gunGap: 0,
      stabCd: 1.2,
      rings: [],
      dust: [],
      smoke: [],
      smokeT: 0,
      pods: 0,
      podsT: 0,
      salvoFired: false,
      salvoCd: 1.5,
      rockets: [],
      drones: [],
      droneCd: 5,
      heat: 0,
      heatT: 0,
      beam: "idle",
      beamT: 2,
      beamAim: a,
      beamLen: 0,
      beamHitCd: 0,
      glow: 0,
      core: 0,
      contactCd: 0,
      deathT: 0,
    };
    const legHp = Math.round(hp * 0.05);
    for (const [lx, ly] of COL_REST) {
      const f = colPt(c, lx, ly);
      c.legs.push({ hp: legHp, maxHp: legHp, dead: false, fx: f.x, fy: f.y, z: 0, sx: f.x, sy: f.y, tx: f.x, ty: f.y, step: -1, stab: -1, stabT: 1, mx: 0, my: 0, stuck: 0 });
    }
    // части: ядро и радиаторы (слабые места, пока открыты), колени шести ног, корпус последним:
    // снаряд бьёт первую задетую часть, так слабые места не прячутся за корпусом
    const part = (kind: "core" | "rad" | "leg" | "hull", sx: number, r: number) => {
      const t = this.makeEnemy("ship", c.x, c.y);
      t.spart = kind;
      t.sx = sx;
      t.radius = r;
      t.hp = t.maxHp = 1e9;
      t.mini = true;
      t.buried = true;
      return t;
    };
    c.parts = [part("core", 0, 46), part("rad", 0, 58)];
    for (let i = 0; i < 6; i++) c.parts.push(part("leg", i, 30));
    c.parts.push(part("hull", -1, 132), part("hull", 1, 132));
    this.enemies.push(...c.parts);
    this.colossus = c;
    this.colRoar = false;
    this.placeColossus(c);
    this.bullets = this.bullets.filter((b) => !b.hostile);
    this.spawnQueue = [];
    this.mouse.down = false;
    this.dashT = 0;
    this.miniStart = this.time;
    this.sfx.horn();
    this.showBanner(t("ВОЛНА {n}", { n: this.shownWave() }), t("ФИНАЛЬНЫЙ БОСС: ШАГОХОД «КОЛОСС»"));
    this.emitHud();
  }

  // хитбоксы частей идут за телом и коленями, с тем же параллаксом, что и рисунок
  private placeColossus(c: ColossusFight) {
    const fight = c.stage === "fight";
    const cam = this.colCam();
    for (const t of c.parts) {
      let q: Vec;
      let z = c.z;
      if (t.spart === "leg") {
        const i = t.sx ?? 0;
        const k = colLeg(c, i).pts[1];
        q = k;
        z = k.z;
        t.buried = !fight || c.legs[i].dead;
      } else if (t.spart === "core") {
        q = colPt(c, COL_TURRET.x, 0);
        z = c.z + 10;
        t.buried = !fight || c.core < 0.5;
      } else if (t.spart === "rad") {
        q = colPt(c, COL_RAD.x, 0);
        t.buried = !fight || c.heat < 0.35;
      } else {
        q = colPt(c, (t.sx ?? 0) > 0 ? 58 : -62, 0);
        t.buried = !fight;
      }
      const pp = colProj(q, z, cam);
      t.x = pp.x;
      t.y = pp.y;
      t.hull = c.a;
    }
  }

  private colWet(x: number, y: number): boolean {
    const port = this.map.port;
    return !!port && portWet(port, x, y, 0);
  }

  // походка треногами: пока шагает одна тройка ног, другая стоит; сбитые ноги волочатся
  private colGait(c: ColossusFight, dt: number) {
    const stepT = c.phase === 3 ? 0.55 : 0.34;
    let stepping = false;
    for (const l of c.legs) {
      if (l.step < 0) continue;
      if (l.dead || l.stab >= 0) {
        l.step = -1;
        continue;
      }
      l.step += dt / stepT;
      if (l.step >= 1) {
        l.step = -1;
        l.fx = l.tx;
        l.fy = l.ty;
        l.z = 0;
        this.colFootDown(c, l.fx, l.fy);
      } else {
        const e = l.step * l.step * (3 - 2 * l.step);
        l.fx = l.sx + (l.tx - l.sx) * e;
        l.fy = l.sy + (l.ty - l.sy) * e;
        l.z = Math.sin(l.step * Math.PI) * 24;
        stepping = true;
      }
    }
    c.legs.forEach((l, i) => {
      if (!l.dead) return;
      const q = colPt(c, COL_REST[i][0] * 0.8, COL_REST[i][1] * 0.8);
      const dd = dist(l.fx, l.fy, q.x, q.y);
      if (dd > 120) {
        const k = (dd - 120) / dd;
        l.fx += (q.x - l.fx) * k;
        l.fy += (q.y - l.fy) * k;
        if (Math.random() < dt * 5) c.dust.push({ x: l.fx, y: l.fy, t: 0.3 });
      }
      l.z = 0;
    });
    if (stepping) return;
    const target = (i: number): Vec => {
      const q = colPt(c, COL_REST[i][0], COL_REST[i][1]);
      return { x: q.x + c.vx * 0.4, y: q.y + c.vy * 0.4 };
    };
    let best = -1;
    let need = 0;
    COL_GAIT.forEach((g, gi) => {
      let n = 0;
      for (const i of g) {
        const l = c.legs[i];
        if (l.dead || l.stab >= 0 || l.stuck > 0) continue;
        const q = target(i);
        n = Math.max(n, dist(l.fx, l.fy, q.x, q.y));
      }
      if (n > need) {
        need = n;
        best = gi;
      }
    });
    if (best < 0 || need < 38) return;
    for (const i of COL_GAIT[best]) {
      const l = c.legs[i];
      if (l.dead || l.stab >= 0 || l.stuck > 0) continue;
      const q = target(i);
      if (dist(l.fx, l.fy, q.x, q.y) < 10) continue;
      l.sx = l.fx;
      l.sy = l.fy;
      l.tx = q.x;
      l.ty = q.y;
      l.step = 0;
    }
  }

  // стопа встала: пыль или брызги, ящики под ней в щепки
  private colFootDown(c: ColossusFight, x: number, y: number) {
    if (this.colWet(x, y)) this.fx.splash(x, y, 0.6);
    else {
      this.fx.dirt(x, y, Math.random() * TAU, 0.35);
      c.dust.push({ x, y, t: 0 });
    }
    for (const o of this.map.obstacles) {
      if (o.destroyed || (o.kind !== "crate" && o.kind !== "barrel" && o.kind !== "gas")) continue;
      if (inRect(x, y, o, 22)) this.damageObstacle(o, 999, false);
    }
    if (dist(x, y, this.player.x, this.player.y) < 800) this.shake = Math.max(this.shake, 1.6);
  }

  // удар ногой: ближняя свободная нога, которая дотянется, замахивается над меткой
  private colStab(c: ColossusFight, tx: number, ty: number, raise: number): boolean {
    let best = -1;
    let bd = COL_REACH;
    c.legs.forEach((l, i) => {
      if (l.dead || l.stab >= 0 || l.step >= 0 || l.stuck > 0) return;
      const h = colPt(c, COL_HIPS[i][0], COL_HIPS[i][1]);
      const d = dist(h.x, h.y, tx, ty);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    if (best < 0) return false;
    const l = c.legs[best];
    l.stab = 0;
    l.stabT = raise;
    l.sx = l.fx;
    l.sy = l.fy;
    l.mx = clamp(tx, 30, this.map.w - 30);
    l.my = clamp(ty, 30, this.map.h - 30);
    this.sfx.clang(this.volAt(l.fx, l.fy) * 0.5);
    return true;
  }

  private colStabs(c: ColossusFight, dt: number) {
    for (const l of c.legs) {
      if (l.stuck > 0) l.stuck -= dt;
      if (l.stab < 0) continue;
      if (l.dead) {
        l.stab = -1;
        l.z = 0;
        continue;
      }
      l.stab += dt;
      if (l.stab < l.stabT) {
        // стопа поднимается и зависает над меткой
        const u = l.stab / l.stabT;
        const e = u * u * (3 - 2 * u);
        l.fx = l.sx + (l.mx - l.sx) * e;
        l.fy = l.sy + (l.my - l.sy) * e;
        l.z = 150 * Math.sin((Math.min(1, u * 1.6) * Math.PI) / 2);
      } else {
        const v = Math.min(1, (l.stab - l.stabT) / 0.1);
        l.fx = l.mx;
        l.fy = l.my;
        l.z = 150 * (1 - v * v);
        if (v >= 1) {
          l.stab = -1;
          l.z = 0;
          l.stuck = 0.8;
          this.colSlam(c, l.mx, l.my);
        }
      }
    }
  }

  // стопа бьёт в метку: прямой удар, волна по земле, ящики в щепки
  private colSlam(c: ColossusFight, x: number, y: number) {
    const p = this.player;
    if (p.alive && this.dashT <= 0 && dist(x, y, p.x, p.y) < 62 + p.radius) {
      this.damagePlayer(c.dmg * 0.9, this.colOwner(c));
      this.shake += 6;
    }
    c.rings.push({ x, y, r: 20, max: 180, hit: false });
    c.dust.push({ x, y, t: 0 });
    if (this.colWet(x, y)) this.fx.splash(x, y, 1.3);
    else this.fx.dirt(x, y, Math.random() * TAU, 1.1);
    for (const o of this.map.obstacles) {
      if (o.destroyed || (o.kind !== "crate" && o.kind !== "barrel" && o.kind !== "gas")) continue;
      if (inRect(x, y, o, 60)) this.damageObstacle(o, 999, false);
    }
    this.shake = Math.max(this.shake, dist(x, y, p.x, p.y) < 900 ? 9 : 3);
    this.sfx.explosion(false, this.volAt(x, y) * 0.8);
  }

  private updateColIntro(dt: number) {
    const c = this.colossus;
    if (!c) return;
    c.t += dt;
    const u = clamp(c.t / 4.8, 0, 1);
    const e = u * u * (3 - 2 * u);
    const px = c.x;
    const py = c.y;
    c.x = this.colFrom.x + (this.colTo.x - this.colFrom.x) * e;
    c.y = this.colFrom.y + (this.colTo.y - this.colFrom.y) * e;
    c.vx = (c.x - px) / Math.max(dt, 1e-3);
    c.vy = (c.y - py) / Math.max(dt, 1e-3);
    this.colGait(c, dt);
    this.colSmoke(c, dt);
    // из воды: пена у стоп (корпус над водой, брызги рисуются под ним)
    if (Math.random() < dt * 10) {
      const l = c.legs[Math.floor(Math.random() * c.legs.length)];
      if (this.colWet(l.fx, l.fy)) this.fx.splash(l.fx, l.fy, 0.8);
    }
    const p = this.player;
    const rel = clamp(angDiff(c.a, Math.atan2(p.y - c.y, p.x - c.x)), -1.3, 1.3);
    if (c.t > 3) c.tur += clamp(angDiff(c.tur, rel), -1.2 * dt, 1.2 * dt);
    if (c.t >= 4.9 && !this.colRoar) {
      this.colRoar = true;
      this.sfx.horn();
      this.shake += 14;
      c.heat = 1;
      this.texts.push({ x: c.x, y: c.y - 190, text: t("«КОЛОСС»"), color: "#ffb02e", life: 1.6, maxLife: 1.6, size: 26 });
    }
    c.heat = Math.max(0, c.heat - dt * 0.8);
    this.placeColossus(c);
    if (c.t >= COL_INTRO) {
      c.stage = "fight";
      c.t = 0;
      c.vx = 0;
      c.vy = 0;
      c.heat = 0;
      this.placeColossus(c);
    }
  }

  // дым из труб; при перегреве и в агонии гуще и чернее
  private colSmoke(c: ColossusFight, dt: number) {
    const hot = c.heat > 0.3 || c.phase === 3 || c.stage === "death";
    c.smokeT += dt;
    const every = hot ? 0.05 : 0.12;
    const cam = this.colCam();
    while (c.smokeT > every) {
      c.smokeT -= every;
      for (const x of COL_PIPES) {
        const q = colProj(colPt(c, x * COL_K, 0), c.z + 10, cam);
        c.smoke.push({ x: q.x, y: q.y, r: 9, a: hot ? 0.5 : 0.38, vx: 22 + Math.random() * 14, vy: -10 + Math.random() * 10, hot });
      }
    }
    for (const s of c.smoke) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.r += 19 * dt;
      s.a -= 0.13 * dt;
    }
    c.smoke = c.smoke.filter((s) => s.a > 0);
    c.dust = c.dust.filter((d) => (d.t += dt) < 0.7);
  }

  private updateColossus(dt: number) {
    const c = this.colossus;
    if (!c || c.stage === "intro" || this.fadeT > 0) return;
    c.t += dt;
    for (const t of c.parts) if (t.hitFlash > 0) t.hitFlash -= dt;
    this.updateColShots(c, dt);
    this.colSmoke(c, dt);
    if (c.stage === "death") {
      this.updateColDeath(dt);
      return;
    }
    const p = this.player;
    if (c.phase === 1 && c.hp < c.maxHp * 0.65) {
      c.phase = 2;
      c.salvoCd = 1.2;
      c.droneCd = 4;
      this.sfx.horn();
      this.texts.push({ x: c.x, y: c.y - 190, text: t("РОЙ!"), color: "#ff7a5c", life: 1.6, maxLife: 1.6, size: 22 });
    }
    if (c.phase < 3 && (c.hp < c.maxHp * 0.3 || c.legs.filter((l) => l.dead).length >= 4)) this.colAgony(c);
    const can = p.alive && !this.stealthOn;
    const toP = Math.atan2(p.y - c.y, p.x - c.x);
    const d = dist(c.x, c.y, p.x, p.y);
    const stabbing = c.legs.some((l) => l.stab >= 0);

    if (c.phase < 3) {
      // держит игрока на дистанции удара ног и обходит его; далёкого догоняет
      const alive = c.legs.filter((l) => !l.dead).length;
      const spd = (c.phase === 2 ? 100 : 86) * (0.4 + (0.6 * alive) / 6) * (stabbing ? 0.3 : 1);
      c.a += clamp(angDiff(c.a, toP), -0.7 * dt, 0.7 * dt);
      c.sideT -= dt;
      if (c.sideT <= 0) {
        c.side = -c.side;
        c.sideT = 3 + Math.random() * 3;
      }
      const fwd = d > 560 ? spd : d < 300 ? -spd * 0.6 : 0;
      const sideK = d > 700 ? 0.25 : 0.6;
      const tvx = Math.cos(c.a) * fwd - Math.sin(c.a) * spd * c.side * sideK;
      const tvy = Math.sin(c.a) * fwd + Math.cos(c.a) * spd * c.side * sideK;
      c.vx += (tvx - c.vx) * Math.min(1, dt * 2);
      c.vy += (tvy - c.vy) * Math.min(1, dt * 2);
    } else {
      // агония: брюхо почти на земле, тянется к игроку на передних ногах
      c.z = Math.max(16, c.z - dt * 30);
      const front = [0, 3].filter((i) => !c.legs[i].dead).length;
      const spd = d > 420 ? 34 * front : 0;
      const turn = c.beam === "fire" ? 0.22 : 0.6;
      c.a += clamp(angDiff(c.a, toP), -turn * dt, turn * dt);
      c.vx += (Math.cos(c.a) * spd - c.vx) * Math.min(1, dt * 2);
      c.vy += (Math.sin(c.a) * spd - c.vy) * Math.min(1, dt * 2);
    }
    const nx = c.x + c.vx * dt;
    const ny = c.y + c.vy * dt;
    const m = 240;
    c.x = clamp(nx, m, this.map.w - m);
    c.y = clamp(ny, m, this.map.h - m);
    if (c.x !== nx || c.y !== ny) c.side = -c.side;
    this.colGait(c, dt);
    this.colStabs(c, dt);

    // в агонии корпус лёг на землю: давит ящики под собой
    if (c.phase === 3) {
      for (const o of this.map.obstacles) {
        if (o.destroyed || (o.kind !== "crate" && o.kind !== "barrel" && o.kind !== "gas")) continue;
        if (dist(o.x + o.w / 2, o.y + o.h / 2, c.x, c.y) < 150) this.damageObstacle(o, 999, false);
      }
    }
    // под корпус не заехать: выталкивает, в агонии ещё и бьёт
    c.contactCd -= dt;
    const pr = 135 + p.radius;
    if (p.alive && d < pr) {
      const k = (pr - d) / (d || 1);
      p.x += (p.x - c.x) * k;
      p.y += (p.y - c.y) * k;
      if (c.phase === 3 && c.contactCd <= 0 && this.dashT <= 0) {
        c.contactCd = 0.8;
        this.damagePlayer(c.dmg * 0.3, this.colOwner(c));
      }
    }

    // ноги бьют по меткам: в 1-й фазе одна по игроку, во 2-й вторая туда, куда он отъедет
    if (c.phase < 3) {
      c.stabCd -= dt;
      if (c.stabCd <= 0 && can && c.podsT <= 0) {
        const raise = c.phase === 2 ? 0.75 : 0.9;
        const ok = this.colStab(c, p.x, p.y, raise);
        if (ok && c.phase === 2) {
          const lead = 1.1;
          this.colStab(c, p.x + Math.cos(p.hull) * p.speed * lead, p.y + Math.sin(p.hull) * p.speed * lead, raise + 0.3);
        }
        c.stabCd = ok ? (c.phase === 2 ? 2.2 : 2.6) : 0.4;
      }
    }

    // башня: спаренная пушка следит за игроком и бьёт очередью из двух снарядов
    c.recoil = [Math.max(0, c.recoil[0] - dt * 3), Math.max(0, c.recoil[1] - dt * 3)];
    if (c.phase < 3) {
      const tc = colProj(colPt(c, COL_TURRET.x, 0), c.z, this.colCam());
      const dd = dist(tc.x, tc.y, p.x, p.y);
      // упреждение неполное: от снарядов можно уйти, резко сменив курс
      const lead = dd / 540;
      const ax = p.x + Math.cos(p.hull) * p.speed * lead * 0.45;
      const ay = p.y + Math.sin(p.hull) * p.speed * lead * 0.45;
      const rel = clamp(angDiff(c.a, Math.atan2(ay - tc.y, ax - tc.x)), -1.3, 1.3);
      c.tur += clamp(angDiff(c.tur, rel), -1.6 * dt, 1.6 * dt);
      c.gunCd -= dt;
      if (c.gunCd <= 0 && can && c.heatT <= 0 && c.gunShots <= 0 && Math.abs(angDiff(c.tur, rel)) < 0.12) {
        c.gunShots = 2;
        c.gunGap = 0;
        c.gunCd = c.phase === 2 ? 3.4 : 2.8;
      }
      if (c.gunShots > 0) {
        c.gunGap -= dt;
        if (c.gunGap <= 0) {
          this.colFire(c, c.gunShots === 2 ? -1 : 1);
          c.gunShots--;
          c.gunGap = 0.18;
        }
      }
    } else c.tur = clamp(angDiff(c.a, c.beamAim), -1.3, 1.3);

    // 2-я фаза: контейнеры раскрываются пусковыми, залп по меткам, потом перегрев труб
    if (c.phase === 2) {
      c.salvoCd -= dt;
      if (c.salvoCd <= 0 && c.podsT <= 0 && c.heatT <= 0 && can) {
        c.podsT = 2.4;
        c.salvoFired = false;
        c.salvoCd = 9;
      }
    }
    if (c.podsT > 0) {
      c.podsT -= dt;
      c.pods = Math.min(1, c.pods + dt / 0.5);
      if (!c.salvoFired && c.pods >= 1) {
        c.salvoFired = true;
        this.colSalvo(c, c.phase === 3 ? 6 : 10);
      }
      if (c.podsT <= 0 && c.phase === 2) {
        c.heatT = 4.5;
        this.sfx.clang(this.volAt(c.x, c.y));
        this.texts.push({ x: c.x, y: c.y - 170, text: t("ПЕРЕГРЕВ!"), color: "#ffb35c", life: 1.6, maxLife: 1.6, size: 22 });
      }
    } else c.pods = Math.max(0, c.pods - dt / 0.6);
    if (c.heatT > 0) {
      c.heatT -= dt;
      c.heat = Math.min(1, c.heat + dt / 0.4);
    } else c.heat = Math.max(0, c.heat - dt / 0.6);

    // мины-дроны из кормового люка
    if (c.phase >= 2) {
      c.droneCd -= dt;
      if (c.droneCd <= 0 && can) {
        c.droneCd = c.phase === 3 ? 12 : 10;
        this.colDrones(c, 3);
      }
    }

    if (c.phase === 3) this.colBeam(c, dt, can);
    this.placeColossus(c);
  }

  // снаряд спаренной пушки: тяжёлый, с небольшим разлётом осколков, летит через полкарты
  private colFire(c: ColossusFight, side: number) {
    const m = colProj(colMuzzle(c, side), c.z + 6, this.colCam());
    const a = c.a + c.tur;
    const sp = 540;
    this.bullets.push({
      x: m.x,
      y: m.y,
      px: m.x,
      py: m.y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      dmg: c.dmg * 0.3,
      splash: 30,
      life: 5,
      hostile: true,
      owner: this.colOwner(c),
      air: false,
      color: "#ffd27a",
      big: true,
      size: 7,
    });
    c.recoil[side < 0 ? 0 : 1] = 1;
    this.muzzleFlash(m.x, m.y, a, 1.5);
    this.sfx.shoot("heavy", this.volAt(m.x, m.y));
    this.shake += 1.5;
  }

  // залп из контейнеров: первая ракета в игрока, вторая с упреждением, остальные вокруг
  private colSalvo(c: ColossusFight, n: number) {
    const p = this.player;
    const cam = this.colCam();
    for (let j = 0; j < n; j++) {
      const pod = COL_PODS[j % 2];
      const h = colProj(colPt(c, pod.x + ((j >> 1) % 5) * 22 - 44, pod.y), c.z + 4, cam);
      let tx = p.x;
      let ty = p.y;
      if (j === 1) {
        tx += Math.cos(p.hull) * p.speed * 1.4;
        ty += Math.sin(p.hull) * p.speed * 1.4;
      } else if (j > 1) {
        const ang = Math.random() * TAU;
        const rad = 90 + Math.random() * 240;
        tx += Math.cos(ang) * rad;
        ty += Math.sin(ang) * rad;
      }
      tx = clamp(tx, 40, this.map.w - 40);
      ty = clamp(ty, 40, this.map.h - 40);
      c.rockets.push({ sx: h.x, sy: h.y, tx, ty, delay: j * 0.12, t: 0, dur: 1.3 + dist(h.x, h.y, tx, ty) / 2400 });
    }
    this.sfx.shoot("mlrs", this.volAt(c.x, c.y));
  }

  // дроны летят дугой и садятся минами рядом с игроком
  private colDrones(c: ColossusFight, n: number) {
    const p = this.player;
    const h = colProj(colPt(c, COL_HATCH.x, COL_HATCH.y), c.z, this.colCam());
    for (let j = 0; j < n; j++) {
      let tx = p.x;
      let ty = p.y;
      for (let k = 0; k < 6; k++) {
        const ang = Math.random() * TAU;
        const rad = 110 + Math.random() * 200;
        tx = clamp(p.x + Math.cos(ang) * rad, 40, this.map.w - 40);
        ty = clamp(p.y + Math.sin(ang) * rad, 40, this.map.h - 40);
        if (!this.colWet(tx, ty)) break;
      }
      c.drones.push({ sx: h.x, sy: h.y, tx, ty, t: -j * 0.3, dur: 1.2 + Math.random() * 0.4 });
    }
    this.sfx.shoot("rocket", this.volAt(h.x, h.y) * 0.5);
  }

  private updateColShots(c: ColossusFight, dt: number) {
    const p = this.player;
    for (const r of c.rockets) {
      if (r.delay > 0) {
        r.delay -= dt;
        if (r.delay <= 0) this.sfx.shoot("rocket", this.volAt(r.sx, r.sy) * 0.5);
        continue;
      }
      r.t += dt;
      if (r.t >= r.dur) {
        this.explosion(r.tx, r.ty, c.dmg * 0.45, 72, "enemy");
        if (this.colWet(r.tx, r.ty)) this.fx.splash(r.tx, r.ty, 1);
      }
    }
    c.rockets = c.rockets.filter((r) => r.delay > 0 || r.t < r.dur);
    c.drones = c.drones.filter((d) => {
      d.t += dt;
      if (d.t < d.dur) return true;
      if (this.colWet(d.tx, d.ty)) this.fx.splash(d.tx, d.ty, 0.5);
      else {
        this.mines.push({ x: d.tx, y: d.ty, r: 9, t: 0 });
        if (this.mines.length > 12) this.mines.splice(0, this.mines.length - 12);
        this.fx.dirt(d.tx, d.ty, Math.random() * TAU, 0.3);
        this.sfx.clang(this.volAt(d.tx, d.ty) * 0.4);
      }
      return false;
    });
    for (const r of c.rings) {
      r.r += 320 * dt;
      if (!r.hit && p.alive && this.dashT <= 0 && Math.abs(dist(r.x, r.y, p.x, p.y) - r.r) < 14 + p.radius) {
        r.hit = true;
        this.damagePlayer(c.dmg * 0.25, this.colOwner(c));
      }
    }
    c.rings = c.rings.filter((r) => r.r < r.max);
  }

  // главный луч: заряд с прицелом -> замер -> луч через всю карту (за складом не достаёт) -> ядро открыто
  private colBeam(c: ColossusFight, dt: number, can: boolean) {
    const p = this.player;
    const o = colProj(colMuzzle(c, 0), c.z + 6, this.colCam());
    const want = Math.atan2(p.y - o.y, p.x - o.x);
    const lim = (a: number) => c.a + clamp(angDiff(c.a, a), -1.3, 1.3);
    const ray = () => {
      // башня выше контейнеров: то, над чем стоит дуло и что вплотную под корпусом, лучу не мешает
      const ca = Math.cos(c.beamAim);
      const sa = Math.sin(c.beamAim);
      let len = 4200;
      let obs: Obstacle | null = null;
      for (const ob of this.map.obstacles) {
        if (ob.destroyed || inRect(o.x, o.y, ob, 4)) continue;
        const t = this.rayRectT(o.x, o.y, ca, sa, len, ob);
        if (t < len && t > 90) {
          len = t;
          obs = ob;
        }
      }
      // ящики и бочки луч прожигает насквозь, стены и склады держат
      if (c.beam === "fire" && obs && (obs.kind === "crate" || obs.kind === "barrel" || obs.kind === "gas")) this.damageObstacle(obs, 999, false);
      c.beamLen = len;
    };
    c.beamT -= dt;
    if (c.beam !== "core") c.core = Math.max(0, c.core - dt / 0.4);
    if (c.beam === "idle") {
      c.glow = Math.max(0, c.glow - dt * 2);
      c.beamAim = lim(c.beamAim + clamp(angDiff(c.beamAim, want), -1.4 * dt, 1.4 * dt));
      if (c.beamT <= 0 && can) {
        c.beam = "charge";
        c.beamT = 2.4;
        this.sfx.horn();
      }
    } else if (c.beam === "charge") {
      c.beamAim = lim(c.beamAim + clamp(angDiff(c.beamAim, want), -1.4 * dt, 1.4 * dt));
      c.glow = 1 - Math.max(0, c.beamT) / 2.4;
      ray();
      if (c.beamT <= 0) {
        c.beam = "lock";
        c.beamT = 0.45;
      }
    } else if (c.beam === "lock") {
      ray();
      if (c.beamT <= 0) {
        c.beam = "fire";
        c.beamT = 2.8;
        this.shake += 10;
        this.sfx.shoot("laser", 1);
        this.sfx.explosion(true, 0.6);
      }
    } else if (c.beam === "fire") {
      c.glow = 1;
      c.beamAim = lim(c.beamAim + clamp(angDiff(c.beamAim, want), -0.26 * dt, 0.26 * dt));
      ray();
      const ex = o.x + Math.cos(c.beamAim) * c.beamLen;
      const ey = o.y + Math.sin(c.beamAim) * c.beamLen;
      if (Math.random() < dt * 16) this.fx.armorHit(ex, ey, c.beamAim + Math.PI, 0.4);
      this.shake = Math.max(this.shake, 3);
      c.beamHitCd -= dt;
      if (p.alive && this.dashT <= 0 && c.beamHitCd <= 0 && segPointDist(o.x, o.y, ex, ey, p.x, p.y) < p.radius + 18) {
        c.beamHitCd = 0.15;
        this.damagePlayer(c.dmg * 0.2, this.colOwner(c));
      }
      if (Math.floor((c.beamT + dt) * 5) !== Math.floor(c.beamT * 5)) this.sfx.shoot("laser", this.volAt(ex, ey) * 0.6);
      if (c.beamT <= 0) {
        c.beam = "core";
        c.beamT = 4.2;
        c.podsT = 1.6;
        c.salvoFired = false;
        this.sfx.clang(this.volAt(c.x, c.y));
        this.texts.push({ x: c.x, y: c.y - 170, text: t("ЯДРО ОТКРЫТО!"), color: "#ffb35c", life: 1.8, maxLife: 1.8, size: 22 });
      }
    } else {
      c.glow = Math.max(0, c.glow - dt);
      c.core = Math.min(1, c.core + dt / 0.4);
      if (c.beamT <= 0) {
        c.beam = "idle";
        c.beamT = 1.6;
      }
    }
  }

  // ноги подломились: корпус оседает, дальше ползёт на передних и бьёт главным лучом
  private colAgony(c: ColossusFight) {
    c.phase = 3;
    const cam = this.colCam();
    c.legs.forEach((l, i) => {
      l.stab = -1;
      l.step = -1;
      l.z = 0;
      l.stuck = 0;
      if (i === 0 || i === 3 || l.dead) return;
      l.dead = true;
      const k = colProj(colLeg(c, i).pts[1], 60, cam);
      this.fx.boom(k.x, k.y, 46, false);
    });
    c.podsT = 0;
    c.heatT = 0;
    c.gunShots = 0;
    c.beam = "idle";
    c.beamT = 2.2;
    c.beamAim = c.a + c.tur;
    this.shake += 16;
    this.sfx.explosion(true, this.volAt(c.x, c.y));
    this.texts.push({ x: c.x, y: c.y - 190, text: t("АГОНИЯ!"), color: "#ff5c4a", life: 1.8, maxLife: 1.8, size: 22 });
    this.placeColossus(c);
  }

  private damageColossus(e: Tank, dmgIn: number, trueDmg: boolean, pen: number) {
    const c = this.colossus;
    if (!c || c.hp <= 0 || c.stage !== "fight" || e.buried) return;
    if (this.wallKey) {
      if (this.wallSeen.has(this.wallKey)) return;
      this.wallSeen.add(this.wallKey);
    }
    let dmg = dmgIn * this.beamMul(e.x, e.y);
    let armor = e.st.acidT > 0 && e.st.acidArmor ? c.armor * 0.7 : c.armor;
    if (e.st.armorBreakT > 0) armor *= 0.5;
    armor *= 1 - pen;
    let mul = 1;
    let weak = false;
    if (e.spart === "core") {
      // ядро открыто после луча: брони почти нет
      weak = true;
      mul = 2.5;
      armor *= 0.2;
    } else if (e.spart === "rad") {
      weak = true;
      mul = 2;
      armor *= 0.5;
    } else if (e.spart === "leg") {
      armor *= 0.6;
      const l = c.legs[e.sx ?? 0];
      // застрявшая после удара нога: гидравлика под нагрузкой
      if (l && l.stuck > 0) {
        mul = 1.5;
        weak = true;
      }
    }
    dmg *= mul;
    dmg = trueDmg ? dmg : Math.max(dmg * ARMOR_PASS, dmg - armor);
    if (dmg <= 0) return;
    e.hitFlash = 0.12;
    if (e.spart === "leg") {
      // нога копит урон отдельно; в корпус проходит 35% того, что она реально приняла, сбитая нога снимает ещё 3% здоровья
      const l = c.legs[e.sx ?? 0];
      if (!l || l.dead) return;
      const took = Math.min(dmg, l.hp);
      l.hp -= dmg;
      dmg = took * 0.35;
      if (l.hp <= 0) {
        l.dead = true;
        l.step = -1;
        l.stab = -1;
        l.z = 0;
        e.buried = true;
        dmg += c.maxHp * 0.03;
        this.fx.boom(e.x, e.y, 56, false);
        this.sfx.explosion(false, this.volAt(e.x, e.y));
        this.shake += 6;
        this.texts.push({ x: e.x, y: e.y - 24, text: t("НОГА!"), color: "#ffb35c", life: 1, maxLife: 1, size: 15 });
      }
    }
    dmg = Math.min(dmg, c.hp);
    c.hp -= dmg;
    this.runDmg(dmg);
    if (dmg >= 15) {
      this.texts.push({ x: e.x + (Math.random() - 0.5) * 14, y: e.y - e.radius * 0.3, text: `-${Math.round(dmg)}`, color: weak ? "#ff9a5c" : "#ffe9a8", life: 0.7, maxLife: 0.7, size: weak ? 15 : 12 });
    }
    if (c.hp <= 0) this.colDown();
  }

  private colDown() {
    const c = this.colossus;
    if (!c) return;
    c.hp = 0;
    c.stage = "death";
    c.t = 0;
    c.deathT = 0;
    c.beam = "idle";
    c.glow = 0;
    c.podsT = 0;
    c.gunShots = 0;
    for (const l of c.legs) {
      l.stab = -1;
      l.step = -1;
      l.z = 0;
    }
    for (const t of c.parts) t.alive = false;
    this.bullets = this.bullets.filter((b) => !b.hostile || !b.owner || !c.parts.includes(b.owner));
    this.kills++;
    this.addXp(ENEMY_XP.ship * 3, c.x, c.y);
    this.addScore(ENEMY_STATS.ship.score * 5, c.x, c.y);
    this.run.bosses.push("«Колосс»");
    this.showBanner(t("«КОЛОСС» ПОВЕРЖЕН"), t("Порт взят"));
    this.sfx.explosion(true, this.volAt(c.x, c.y));
    this.shake += 18;
  }

  // рвётся по частям, ноги подламываются, корпус рушится; потом экран победы
  private updateColDeath(dt: number) {
    const c = this.colossus;
    if (!c) return;
    c.z = Math.max(0, c.z - dt * 16);
    c.core = Math.max(0, c.core - dt);
    c.heat = Math.min(1, c.heat + dt);
    c.pods = Math.max(0, c.pods - dt);
    if (c.t > 0.8) for (const l of c.legs) l.dead = true;
    if (c.t < 3 && Math.random() < dt * 10) {
      const q = colProj(colPt(c, (Math.random() - 0.5) * 340, (Math.random() - 0.5) * 260), c.z, this.colCam());
      this.explosionVisual(q.x, q.y, 40 + Math.random() * 60, Math.random() < 0.3);
      this.sfx.explosion(Math.random() < 0.3, this.volAt(q.x, q.y) * 0.7);
      this.shake += 1;
    }
    if (c.t >= 3.2 && c.deathT === 0) {
      c.deathT = 1;
      this.fx.boom(c.x, c.y, 240, true);
      this.sfx.explosion(true, 1);
      this.shake += 22;
    }
    if (c.t >= 6 && !c.rockets.length && !c.rings.length && !c.drones.length) {
      this.enemies = this.enemies.filter((e) => !c.parts.includes(e));
      this.colossus = null;
      if (this.player.alive && this.screen === "playing") {
        this.screen = "victory";
        this.saveRecord();
        saveMeta(this.meta);
        this.mouse.down = false;
        this.emitHud();
      }
    }
  }

  // ---------- мини-боссы Промзоны ----------
  private spawnArmored() {
    const rail = this.map.rail;
    if (!rail) return;
    const roles = ["mortar", "mg", "rocket", "loco"] as const;
    const cars = roles.map((role, i) => {
      const c = this.makeEnemy("car", -999, rail.y);
      c.role = role;
      c.hull = 0;
      c.turret = Math.PI;
      c.reload = 2 + i * 0.7;
      // локомотив крепче
      if (role === "loco") c.hp = c.maxHp = Math.round(c.maxHp * 1.3);
      return c;
    });
    this.enemies.push(...cars);
    this.armored = { x: -4 * WAGON + 30, dir: 1, stopT: 0, stopCd: 9, cars, done: false };
    this.train.state = "wait";
    this.miniStart = this.time;
    this.sfx.horn();
    this.showBanner(t("ВОЛНА {n}", { n: this.shownWave() }), t("МИНИ-БОСС: БРОНЕПОЕЗД «ГРОМ»"));
  }

  private updateArmored(dt: number) {
    const ar = this.armored;
    const rail = this.map.rail;
    if (!ar || !rail) return;
    const len = 4 * WAGON;
    const moving = !ar.done && ar.stopT <= 0;
    if (!ar.done) {
      if (ar.stopT > 0) ar.stopT -= dt;
      else {
        ar.stopCd -= dt;
        if (ar.stopCd <= 0) {
          ar.stopCd = 9 + Math.random() * 4;
          ar.stopT = 4;
        }
        ar.x += ar.dir * 130 * dt;
        if (ar.dir > 0 && ar.x + len > this.map.w - 20) ar.dir = -1;
        else if (ar.dir < 0 && ar.x < 20) ar.dir = 1;
      }
    }
    ar.cars.forEach((c, i) => {
      c.x = ar.x + (i + 0.5) * WAGON;
      c.y = rail.y;
    });
    // состав сталкивает всех с путей, на ходу ещё и бьёт
    const x0 = ar.x;
    const x1 = ar.x + len;
    const onRail = (t: Tank) => t.x > x0 - t.radius && t.x < x1 + t.radius && Math.abs(t.y - rail.y) < rail.h / 2 + t.radius * 0.6;
    const push = (t: Tank) => {
      t.y = rail.y + (t.y < rail.y ? -1 : 1) * (rail.h / 2 + t.radius + 6);
      t.speed = 0;
    };
    const p = this.player;
    if (p.alive && onRail(p)) {
      if (moving && this.trainHitT <= 0) {
        this.trainHitT = 1;
        this.damagePlayer(p.maxHp * 0.25, null, true);
        this.shake += 10;
        this.sfx.clang(1);
      }
      push(p);
    }
    for (const e of this.enemies) {
      if (e.alive && !isAir(e) && e.kind !== "car" && onRail(e)) push(e);
    }
  }

  private updateCar(e: Tank, dt: number) {
    if (e.hitFlash > 0) e.hitFlash -= dt;
    const p = this.player;
    const a = Math.atan2(p.y - e.y, p.x - e.x);
    e.turret += clamp(angDiff(e.turret, a), -2 * dt, 2 * dt);
    if (e.burst > 0) {
      e.burstT -= dt;
      if (e.burstT <= 0) {
        e.burst--;
        e.burstT = e.role === "mg" ? 0.08 : 0.22;
        const sa = e.turret + (Math.random() - 0.5) * (e.role === "mg" ? 0.12 : 0.25);
        if (e.role === "mg") this.carShot(e, sa, 650, e.dmg * 0.15, { life: 0.8, color: "#ffe9a0" });
        else this.carShot(e, sa, 380, e.dmg * 0.5, { big: true, air: true, splash: 45, life: 2.2, color: "#ff8a5c" });
      }
    }
    e.reload -= dt;
    if (e.reload > 0 || e.st.stunT > 0 || !p.alive || this.stealthOn || e.role === "loco") return;
    const d = dist(e.x, e.y, p.x, p.y);
    if (e.role === "mortar") {
      // залп из трёх мин: круги видны 1.4 с
      e.reload = 3.4;
      let loud = true;
      for (let i = 0; i < 3; i++) {
        const x = clamp(p.x + (Math.random() - 0.5) * 160, 40, this.map.w - 40);
        const y = clamp(p.y + (Math.random() - 0.5) * 160, 40, this.map.h - 40);
        this.blasts.push({ x, y, r: 60, t: 0, delay: 1.4 + i * 0.15, dmg: e.dmg, loud });
        loud = false;
      }
      this.muzzleFlash(e.x, e.y, e.turret, 1.2, "he");
      this.sfx.shoot("heavy", this.volAt(e.x, e.y));
    } else if (e.role === "mg") {
      if (d > 560) return;
      e.reload = 2.2;
      e.burst = 8;
      e.burstT = 0;
    } else {
      e.reload = 4.6;
      e.burst = 4;
      e.burstT = 0;
    }
  }

  private carShot(
    e: Tank,
    a: number,
    speed: number,
    dmg: number,
    o: { big?: boolean; air?: boolean; splash?: number; life?: number; color?: string; size?: number },
  ) {
    const mx = e.x + Math.cos(a) * (e.radius * 0.6);
    const my = e.y + Math.sin(a) * (e.radius * 0.6);
    this.bullets.push({
      x: mx,
      y: my,
      px: mx,
      py: my,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      dmg,
      splash: o.splash ?? 0,
      life: o.life ?? 1.5,
      hostile: true,
      owner: e,
      air: !!o.air,
      color: o.color ?? "#ffd0a0",
      big: !!o.big,
      size: o.size,
    });
    this.muzzleFlash(mx, my, a, 0.6, o.big ? "rocket" : "mg");
    this.sfx.shoot(o.big ? "rocket" : "mg", this.volAt(e.x, e.y) * 0.7);
  }

  private spawnMole() {
    const x = this.map.w / 2;
    const y = 380;
    const e = this.makeEnemy("mole", x, y);
    e.buried = true;
    e.hull = Math.PI / 2;
    this.enemies.push(e);
    this.mole = { tank: e, state: "rise", t: 1.8, target: { x, y }, rises: 1, chargeT: 0, chargeCd: 5, contactCd: 0 };
    this.miniStart = this.time;
    this.showBanner(t("ВОЛНА {n}", { n: this.shownWave() }), t("МИНИ-БОСС: БУРОВОЙ ТАНК «КРОТ»"));
  }

  private updateMole(e: Tank, dt: number) {
    const m = this.mole;
    if (!m) return;
    if (e.hitFlash > 0) e.hitFlash -= dt;
    const p = this.player;
    m.t -= dt;
    if (m.contactCd > 0) m.contactCd -= dt;
    const phase2 = e.hp < e.maxHp * 0.5;
    const toP = Math.atan2(p.y - e.y, p.x - e.x);
    if (m.state === "surface") {
      e.buried = false;
      if (m.chargeT > 0) m.chargeT -= dt;
      m.chargeCd -= dt;
      if (m.chargeCd <= 0 && e.st.stunT <= 0) {
        m.chargeCd = 4 + Math.random() * 1.5;
        m.chargeT = 0.8;
        this.sfx.horn();
      }
      const turn = m.chargeT > 0 ? 0.4 : e.hullRot;
      e.hull += clamp(angDiff(e.hull, this.steer(e, toP)), -turn * dt, turn * dt);
      const sp = (e.st.stunT > 0 ? 0 : m.chargeT > 0 ? 280 : e.speedFwd) * this.slowMul(e);
      e.speed += clamp(sp - e.speed, -500 * dt, 500 * dt);
      e.x += Math.cos(e.hull) * e.speed * dt;
      e.y += Math.sin(e.hull) * e.speed * dt;
      e.treadPhase += e.speed * dt;
      this.collideTank(e);
      this.layTracks(e, dt);
      e.turret = e.hull;
      // таран буром
      if (p.alive && this.dashT <= 0 && m.contactCd <= 0 && dist(e.x, e.y, p.x, p.y) < e.radius + p.radius + 6) {
        m.contactCd = 1;
        this.damagePlayer(e.dmg * 0.5, e);
        p.x += Math.cos(toP) * 50;
        p.y += Math.sin(toP) * 50;
        this.collideTank(p);
        this.shake += 8;
      }
      // картечь из камней веером с носа
      e.reload -= dt;
      if (e.reload <= 0 && e.st.stunT <= 0 && p.alive && !this.stealthOn) {
        e.reload = phase2 ? 1.2 : 1.7;
        const n = phase2 ? 9 : 7;
        for (let i = 0; i < n; i++) {
          const a = e.hull + (i / (n - 1) - 0.5) * 0.75 + (Math.random() - 0.5) * 0.06;
          this.carShot(e, a, 420 + Math.random() * 60, e.dmg * 0.18, { life: 1.3, color: "#a07a52", size: 6 });
        }
        this.shake += 2;
      }
      if (m.t <= 0) {
        m.state = "dig";
        m.t = 1;
        e.speed = 0;
      }
    } else if (m.state === "dig") {
      if (Math.random() < 30 * dt) this.debris(e.x + (Math.random() - 0.5) * e.radius * 1.6, e.y + (Math.random() - 0.5) * e.radius * 1.6);
      this.shake += 4 * dt;
      if (m.t <= 0) {
        m.state = "under";
        m.t = 3.5;
        e.buried = true;
      }
    } else if (m.state === "under") {
      // бугор земли ползёт к игроку
      e.x = clamp(e.x + Math.cos(toP) * 150 * dt, 60, this.map.w - 60);
      e.y = clamp(e.y + Math.sin(toP) * 150 * dt, 60, this.map.h - 60);
      if (Math.random() < 8 * dt) this.debris(e.x, e.y);
      if (m.t <= 0) {
        m.state = "rise";
        m.t = 1.2;
        m.target = { x: p.x, y: p.y };
      }
    } else {
      const k = Math.min(1, 5 * dt);
      e.x += (m.target.x - e.x) * k;
      e.y += (m.target.y - e.y) * k;
      if (m.t <= 0) {
        e.x = m.target.x;
        e.y = m.target.y;
        this.moleErupt(e);
        if (phase2 && m.rises === 0) {
          // в ярости выныривает дважды подряд
          m.rises = 1;
          m.t = 1.2;
          m.target = { x: p.x, y: p.y };
        } else {
          m.rises = 0;
          m.state = "surface";
          m.t = 7 + Math.random() * 2;
          e.buried = false;
          e.reload = 1;
          e.hull = Math.atan2(p.y - e.y, p.x - e.x);
        }
      }
    }
  }

  // выход из-под земли: удар по кругу r90 и кольцо камней
  private moleErupt(e: Tank) {
    const p = this.player;
    this.explosionVisual(e.x, e.y, 110, true);
    this.sfx.explosion(true, this.volAt(e.x, e.y));
    this.shake += 12;
    for (let i = 0; i < 10; i++) this.debris(e.x + (Math.random() - 0.5) * 120, e.y + (Math.random() - 0.5) * 120);
    if (p.alive && dist(e.x, e.y, p.x, p.y) < 90 + p.radius) {
      this.damagePlayer(e.dmg * 0.6, e);
      const a = Math.atan2(p.y - e.y, p.x - e.x);
      p.x += Math.cos(a) * 80;
      p.y += Math.sin(a) * 80;
      this.collideTank(p);
    }
    for (let i = 0; i < 10; i++) {
      this.carShot(e, (i / 10) * TAU, 360, e.dmg * 0.18, { life: 0.9, color: "#a07a52", size: 6 });
    }
  }

  // полоса брони мини-босса на HUD
  private miniHud(): HudState["boss"] {
    const co = this.colossus;
    if (co && co.hp > 0) {
      return {
        name: t("«КОЛОСС»"),
        sub: t("хозяин Порта"),
        hp: Math.round(co.hp),
        maxHp: co.maxHp,
        phase: co.phase,
        tag: co.phase === 3 ? t("агония") : co.phase === 2 ? t("рой") : t("охота"),
        title: (co.stage === "intro" && co.t >= 4.4) || (co.stage === "fight" && co.t < 1.5 && co.phase === 1),
        bar: co.stage !== "intro" || co.t > 4.4,
      };
    }
    const mo = this.moloh;
    if (mo && mo.hp > 0) {
      return {
        name: t("«МОЛОХ»"),
        sub: t("хозяин Промзоны"),
        hp: Math.round(mo.hp),
        maxHp: mo.maxHp,
        phase: mo.phase === 3 ? 3 : 1, // на полосе: 3 — «реактор вразнос»
        title: (mo.stage === "intro" && mo.t >= 4.5) || (mo.stage === "chase" && mo.t < 1.5),
        bar: mo.stage !== "intro" || mo.t > 7,
      };
    }
    const su = this.sub;
    if (su && su.hp > 0) {
      const el = this.time - this.miniStart;
      return {
        name: t("«ПОДЛОДКА»"),
        sub: t("мини-босс Порта"),
        hp: Math.round(su.hp),
        maxHp: su.maxHp,
        phase: su.phase,
        title: el > SUB_RISE - 0.4 && el < SUB_INTRO + 2.5,
        bar: el > SUB_RISE,
      };
    }
    const sp = this.ship;
    if (sp && sp.hp > 0) {
      const el = this.time - this.miniStart;
      return {
        name: t("«КОНТЕЙНЕРОВОЗ»"),
        sub: t("мини-босс Порта"),
        hp: Math.round(sp.hp),
        maxHp: sp.maxHp,
        phase: sp.phase,
        title: el > SHIP_MOOR - 0.4 && el < SHIP_INTRO + 2.5,
        bar: el > SHIP_MOOR,
      };
    }
    const ar = this.armored;
    if (ar && !ar.done) {
      const hp = ar.cars.reduce((s, c) => s + Math.max(0, c.hp), 0);
      const max = ar.cars.reduce((s, c) => s + c.maxHp, 0);
      return { name: t("БРОНЕПОЕЗД «ГРОМ»"), sub: t("мини-босс Промзоны"), hp: Math.round(hp), maxHp: max, phase: 1, title: this.time - this.miniStart < 3, bar: true };
    }
    const m = this.mole;
    if (m && m.tank.alive) {
      const mt = m.tank;
      return { name: t("«КРОТ»"), sub: t("буровой танк"), hp: Math.round(Math.max(0, mt.hp)), maxHp: mt.maxHp, phase: mt.hp < mt.maxHp * 0.5 ? 2 : 1, title: this.time - this.miniStart < 3, bar: true };
    }
    const h = this.host;
    if (h?.alive) {
      const el = this.time - this.miniStart;
      return {
        name: h.kind === "heli" ? t("«КРОКОДИЛ»") : t("«БУНКЕР»"),
        sub: t("мини-босс Арены"),
        hp: Math.round(Math.max(0, h.hp)),
        maxHp: h.maxHp,
        phase: 1,
        title: el > HOST_RISE && el < HOST_TIME,
        bar: el > HOST_RISE,
      };
    }
    return null;
  }

  // ---------- Промзона: поезд, дуги трансформаторов, отстойники ----------
  private updateZone(dt: number) {
    if (this.location !== 2 || this.fadeT > 0) return;
    this.updateArmored(dt);
    const rail = this.map.rail;
    const tr = this.train;
    if (this.trainHitT > 0) this.trainHitT -= dt;
    if (rail && !this.trainBlocked()) {
      tr.t -= dt;
      if (tr.state === "wait" && tr.t <= 0 && this.waveState === "active") {
        tr.state = "warn";
        tr.t = 2.5;
        tr.dir = Math.random() < 0.5 ? 1 : -1;
        this.sfx.horn();
      } else if (tr.state === "warn" && tr.t <= 0) {
        tr.state = "run";
        tr.x = tr.dir > 0 ? -TRAIN_LEN : this.map.w;
        this.trainHit.clear();
      } else if (tr.state === "run") {
        tr.x += tr.dir * 820 * dt;
        this.trainHits(tr.x, tr.x + TRAIN_LEN, rail);
        if ((tr.dir > 0 && tr.x > this.map.w) || (tr.dir < 0 && tr.x + TRAIN_LEN < 0)) {
          tr.state = "wait";
          tr.t = 22 + Math.random() * 10;
        }
      }
    }

    // дуги: за 2.2 с до конца цикла бегут искры, последние 1.2 с бьёт дуга
    this.arcT = (this.arcT + dt) % ARC_CYCLE;
    if (this.arcT > ARC_CYCLE - 1.2) {
      this.arcTick -= dt;
      if (this.arcTick <= 0) {
        this.arcTick = 0.2;
        const p = this.player;
        for (const { a, b } of this.map.pylons) {
          if (a.destroyed || b.destroyed) continue;
          const ax = a.x + a.w / 2;
          const ay = a.y + a.h / 2;
          const bx = b.x + b.w / 2;
          const by = b.y + b.h / 2;
          if (p.alive && segDist(p.x, p.y, ax, ay, bx, by) < p.radius + 6) {
            this.damagePlayer(25, null, true);
            this.crackle(p.x, p.y, 16);
          }
          for (const e of this.enemies) {
            if (!e.alive || isAir(e) || e.kind === "boss" || e.kind === "car" || e.kind === "moloh" || e.kind === "ship" || e.buried) continue;
            if (segDist(e.x, e.y, ax, ay, bx, by) < e.radius + 6) {
              this.damageEnemy(e, 25, true);
              this.crackle(e.x, e.y, 16);
            }
          }
        }
      }
    } else this.arcTick = 0;

    // отстойники: тормозят и разъедают любой наземный танк
    const pools = this.map.pools;
    if (!pools.length) return;
    this.poolTick -= dt;
    const tick = this.poolTick <= 0;
    if (tick) this.poolTick = 0.5;
    const inPool = (t: Tank) => pools.some((q) => dist(t.x, t.y, q.x, q.y) < q.r);
    const p = this.player;
    if (p.alive && this.dashT <= 0 && inPool(p)) {
      p.speed *= 1 - 2.5 * dt;
      if (tick) this.damagePlayer(4, null, true);
    }
    for (const e of this.enemies) {
      if (!e.alive || isAir(e) || e.kind === "boss" || e.kind === "car" || e.kind === "moloh" || e.kind === "ship" || e.buried || !inPool(e)) continue;
      e.speed *= 1 - 2.5 * dt;
      if (tick) this.damageEnemy(e, 4, true);
    }
  }

  // состав сносит всё на путях и ловит снаряды
  private trainHits(x0: number, x1: number, rail: { y: number; h: number }) {
    const p = this.player;
    const onRail = (t: Tank) => t.x > x0 - t.radius && t.x < x1 + t.radius && Math.abs(t.y - rail.y) < rail.h / 2 + t.radius * 0.6;
    const push = (t: Tank) => {
      const side = t.y < rail.y ? -1 : 1;
      t.y = rail.y + side * (rail.h / 2 + t.radius + 6);
      t.speed = 0;
    };
    if (p.alive && onRail(p)) {
      if (this.trainHitT <= 0) {
        this.trainHitT = 1;
        this.damagePlayer(p.maxHp * 0.45, null, true);
        this.shake += 14;
        this.sfx.explosion(true, 1);
        this.sparks(p.x, p.y, 14, "#ffd0a0");
      }
      push(p);
    }
    for (const e of this.enemies) {
      if (!e.alive || isAir(e) || e.kind === "boss" || !onRail(e)) continue;
      if (!this.trainHit.has(e)) {
        this.trainHit.add(e);
        this.damageEnemy(e, 400, true);
        this.sparks(e.x, e.y, 10, "#ffd0a0");
        this.sfx.clang(this.volAt(e.x, e.y));
      }
      if (e.alive) push(e);
    }
    this.bullets = this.bullets.filter((b) => {
      if (b.arc || b.air) return true;
      if (b.x < x0 || b.x > x1 || Math.abs(b.y - rail.y) > rail.h / 2 + 6) return true;
      this.sparks(b.x, b.y, 2, "#dfe6ee");
      return false;
    });
  }

  // номер волны на экране: на второй локации счёт с 1
  shownWave(): number {
    if (this.location === 3) return this.wave - this.locWave0;
    return this.location === 2 ? this.wave - BOSS_WAVE : this.wave;
  }

  private updateDashCharges(dt: number) {
    const max = this.dashMaxCharges();
    if (this.dashCharges >= max) {
      this.dashCd = 0;
      return;
    }
    this.dashCd -= dt;
    if (this.dashCd <= 0) {
      this.dashCharges++;
      this.dashCd = this.dashCharges < max ? this.dashCdMax() : 0;
    }
  }

  private updateDash(dt: number) {
    const p = this.player;
    this.dashT -= dt;
    p.x += Math.cos(this.dashDir) * DASH_SPEED * dt;
    p.y += Math.sin(this.dashDir) * DASH_SPEED * dt;
    p.treadPhase += DASH_SPEED * dt;
    this.collideTank(p);
    this.layTracks(p, dt);
    // рывок: за кормой рвётся пыльный шлейф
    if (Math.random() < dt * 40) this.fx.puff(p.x - Math.cos(this.dashDir) * p.radius, p.y - Math.sin(this.dashDir) * p.radius, 1, 7, "#9aa58e");
    const ram = this.hullLevel("ram");
    for (const e of this.enemies) {
      if (!e.alive || isAir(e) || this.dashHit.has(e)) continue;
      if (dist(e.x, e.y, p.x, p.y) > e.radius + p.radius + 4) continue;
      this.dashHit.add(e);
      // без модуля тарана рывок только расталкивает врагов
      if (ram) this.ramHit(e, ram);
      else this.knock(e, Math.cos(this.dashDir), Math.sin(this.dashDir), 40, false);
    }
    if (this.dashT <= 0) {
      const back = Math.abs(angDiff(this.dashDir, p.hull)) > 1.5;
      p.speed = p.speedFwd * (back ? -0.65 : 1);
      // «Тесла + Таран»: после рывка мгновенный разряд по всем вокруг
      const tl = this.hullLevel("tesla");
      if (tl && ram) {
        this.comboFx("shockRam", p.x, p.y, 150 + 30 * (tl - 1));
        this.teslaStrike(tl, true);
      }
    }
  }

  private ramHit(e: Tank, lvl: number) {
    const dx = Math.cos(this.dashDir);
    const dy = Math.sin(this.dashDir);
    const dmg = this.hullSpec().ramDmg * (1 + 0.25 * (lvl - 1)) * this.dmgMul();
    this.damageEnemy(e, dmg);
    this.knock(e, dx, dy, 90, false);
    e.st.stunT = 0.8;
    this.sparks(e.x, e.y, 12, "#ff9a7a");
    this.texts.push({ x: e.x, y: e.y - e.radius - 4, text: t("ТАРАН"), color: "#ff9a7a", life: 0.8, maxLife: 0.8, size: 12 });
    this.sfx.clang(1);
    this.sfx.explosion(false, 0.5);
    this.shake += 5;
    if (this.modLevel("blast")) this.comboFx("blastRam", e.x, e.y, 50);
    // таран применяет оба усиления башни на 50% силы — как попадание ББ
    if (e.alive) {
      this.onDirectHit(e, {
        x: e.x,
        y: e.y,
        px: e.x,
        py: e.y,
        vx: dx,
        vy: dy,
        dmg: dmg * 0.5,
        splash: 0,
        life: 0,
        hostile: false,
        air: false,
        color: "#ff9a7a",
        big: false,
        src: "ap",
      });
    } else if (lvl >= 2) {
      // убийство тараном возвращает заряд рывка
      this.dashCharges = Math.min(this.dashMaxCharges(), this.dashCharges + 1);
    }
  }

  private updatePlayer(dt: number) {
    const p = this.player;
    if (!p.alive) return;
    const k = this.keys;
    let rot = 0;
    if (k.has("KeyA") || k.has("ArrowLeft")) rot -= 1;
    if (k.has("KeyD") || k.has("ArrowRight")) rot += 1;
    // стик: корпус доворачивает к направлению пальца; если тянуть почти назад, едем задом
    const tm = this.touchMove;
    const tmMag = Math.hypot(tm.x, tm.y);
    let touchThr = 0;
    if (tmMag > 0.2 && rot === 0) {
      const want = Math.atan2(tm.y, tm.x);
      let d = angDiff(p.hull, want);
      const rev = Math.abs(d) > 2.3;
      if (rev) d = angDiff(p.hull, want + Math.PI);
      rot = clamp(d / Math.max(1e-4, p.hullRot * dt), -1, 1);
      if (Math.abs(d) < 1.1) touchThr = rev ? -1 : 1;
    }
    p.hull += rot * p.hullRot * dt;

    this.updateDashCharges(dt);
    let thr = touchThr;
    if (k.has("KeyW") || k.has("ArrowUp")) thr = 1;
    if (k.has("KeyS") || k.has("ArrowDown")) thr = -1;
    const adr = this.has("adrenaline") && p.hp < p.maxHp * 0.4;
    // в мокром бетоне вдвое медленнее; схватившийся бетон держит на месте, вырваться можно рывком
    const top = p.speedFwd * (1 + 0.1 * this.hullLevel("engine")) * (adr ? 1.15 : 1) * (this.wetT > 0 ? 0.5 : 1);
    const target = this.rootT > 0 ? 0 : thr > 0 ? top : thr < 0 ? -top * 0.65 : 0;
    if (this.rootT > 0) p.speed = 0;
    p.speed += clamp(target - p.speed, -700 * dt, 700 * dt);
    if (this.dashT > 0) {
      this.updateDash(dt);
    } else if (Math.abs(p.speed) > 2) {
      p.x += Math.cos(p.hull) * p.speed * dt;
      p.y += Math.sin(p.hull) * p.speed * dt;
      p.treadPhase += p.speed * dt;
      this.collideTank(p);
      this.layTracks(p, dt);
    }

    // правый стик ставит «виртуальную мышь» вокруг танка: дальность по силе отклонения,
    // поэтому прицел, перекрестие и наведение ракет работают как с мышью
    if (this.touchMode) {
      const ta = this.touchAim;
      const taMag = ta ? Math.hypot(ta.x, ta.y) : 0;
      if (ta && taMag > 0.15) this.touchAimLast = { ang: Math.atan2(ta.y, ta.x), dist: 140 + 300 * Math.min(1, taMag) };
      this.mouse.down = !!ta && taMag > 0.35 && this.screen === "playing";
      const { ang, dist } = this.touchAimLast;
      this.mouse.x = (p.x + Math.cos(ang) * dist - this.cam.x) * this.zoom;
      this.mouse.y = (p.y + Math.sin(ang) * dist - this.cam.y) * this.zoom;
    }
    const mw = this.mouseWorld();
    const aim = Math.atan2(mw.y - p.y, mw.x - p.x);
    const turn = clamp(angDiff(p.turret, aim), -p.turretRot * dt, p.turretRot * dt);
    p.turret += turn;

    // звук танка: двигатель по скорости, гусеницы, привод башни, тревога низкой прочности
    if (this.screen === "playing") {
      this.sfx.setTank(this.hull, this.mk3 ? 3 : this.mk2 ? 2 : 1);
      const w = dt > 0 ? Math.abs(turn) / (p.turretRot * dt) : 0;
      this.sfx.tank(Math.abs(p.speed) / Math.max(1, top), thr !== 0 ? 1 : 0, rot !== 0 ? 1 : 0, w, dt);
      this.sfx.setAlarm(p.hp <= p.maxHp * 0.15 ? 2 : p.hp <= p.maxHp * 0.3 ? 1 : 0);
    }

    const spec = getAmmo(this.owned[this.ammoIndex]);
    p.reloadTime = spec.cooldown * Math.pow(RELOAD_STEP, this.upgrades.reload) * (adr ? 0.7 : 1);
    if (p.reload > 0) {
      p.reload -= dt;
      // сигнал «орудие готово» у медленных орудий
      if (p.reload <= 0 && p.reloadTime >= 1) this.sfx.reloadReady(spec.kind);
    }
    // огнемёт и лазер стреляют, пока не перегреются
    const heat = HEAT[spec.kind];
    const firing = this.mouse.down && !(heat && this.overheat);
    if (heat) this.updateHeat(dt, heat, firing);
    // огнемёт: давление растёт при непрерывной стрельбе, перегрев сбрасывает его
    if (spec.kind === "flame") {
      if (this.overheat) this.flamePress = 0;
      else if (firing) this.flamePress = Math.min(FLAME_PRESS, this.flamePress + dt);
      else this.flamePress = Math.max(0, this.flamePress - 3 * dt);
    } else this.flamePress = 0;
    if (!(firing && spec.kind === "laser")) this.laserRelease();
    // рельсотрон сначала копит энергию, выстрел уходит в конце зарядки
    if (this.railCharge > 0) {
      if (spec.kind !== "rail") this.railCharge = 0;
      else {
        this.railCharge -= dt;
        this.railChargeFx(dt);
        if (this.railCharge <= 0) {
          this.railCharge = 0;
          this.tagged(spec.kind, () => this.shootNow(spec));
        }
      }
    }
    if (firing && p.reload <= 0) {
      // перезарядка идёт с начала зарядки: темп стрельбы рельсотрона прежний
      if (spec.kind === "rail") {
        this.railCharge = RAIL_CHARGE;
        this.sfx.railCharge(RAIL_CHARGE, this.volAt(p.x, p.y));
      } else this.tagged(spec.kind, () => this.shootNow(spec));
      p.reload = p.reloadTime;
    }
    // залп (ракетница / ракетный залп) — добиваем очередь с паузой
    if (p.burst > 0) {
      p.burstT -= dt;
      if (p.burstT <= 0) this.launchPlayerSalvoShot(true);
    }
    if (this.mk2) this.updateTurret2(dt, spec);
    if (this.mk3) this.updateTurret3(dt, spec);
    // КАЗ перезаряжается само
    if (this.hullLevel("aps") > 0 && this.apsCd > 0)
      this.apsCd = Math.max(0, this.apsCd - dt);
    if (p.recoil > 0) p.recoil = Math.max(0, p.recoil - 60 * dt);
    if (p.hitFlash > 0) p.hitFlash -= dt;

    this.updateRepair(dt);
    this.updateShield(dt);
    this.updateStealth(dt);
    this.updateHullActives(dt);
    this.updateTesla(dt);
    this.updateMineLayer(dt);
    this.updateDrones(dt);
    if (this.reactiveT > 0) this.reactiveT -= dt;
    if (p.hp / p.maxHp < 0.35) {
      p.smokeT -= dt;
      if (p.smokeT <= 0) {
        p.smokeT = 0.14;
        this.puffSmoke(p.x + (Math.random() - 0.5) * 10, p.y - 6, 1);
      }
    }
  }

  private firePlayer(spec: AmmoSpec) {
    const p = this.player;
    // ракетница: очередь из 3 ракет — первая сразу, остальные с паузой
    if (spec.kind === "rocket") {
      p.burst = (spec.pellets ?? 1) - 1;
      p.burstKind = "rocket";
      p.burstInterval = ROCKET_SALVO_GAP;
      p.burstT = ROCKET_SALVO_GAP;
      this.launchPlayerSalvoShot(false);
      return;
    }
    // «Град»: залп из 8 ракет веером с интервалом, после отстрела — перезарядка
    if (spec.kind === "mlrs") {
      p.burst = (spec.pellets ?? 8) - 1;
      p.burstKind = "mlrs";
      p.burstInterval = MLRS_SALVO_GAP;
      p.burstT = MLRS_SALVO_GAP;
      this.launchPlayerSalvoShot(false);
      return;
    }
    // рельсотрон: мгновенный луч, прошивающий цели на линии
    if (spec.kind === "rail") {
      this.fireRail(spec);
      return;
    }
    if (spec.kind === "flame") {
      this.fireFlame(spec);
      return;
    }
    if (spec.kind === "laser") {
      this.fireLaser(spec);
      return;
    }
    const dmgMul = this.dmgMul();
    const spdMul = this.spdMul();
    const rangeMul = 1 + 0.15 * this.upgrades.range;
    const pellets = spec.pellets ?? 1;
    const mz = this.muzzle(spec.kind);
    const { x: px, y: py } = this.gunAt(p.turret, mz.tip);
    const boost = this.splashBoost(spec);
    const volley = ++this.volleyId;
    // каждая 4-я пуля пулемёта разрывная (если стоит усиление)
    const mark = spec.kind === "mg" && ++this.mgShots % 4 === 0;
    for (let i = 0; i < pellets; i++) {
      const fan = pellets > 1 ? (i / (pellets - 1) - 0.5) * spec.spread * 2 : 0;
      const a = p.turret + fan + (Math.random() - 0.5) * 2 * spec.spread * 0.35;
      const { x: mx, y: my } = this.gunAt(a, mz.tip, mz.rows[i % mz.rows.length]);
      this.bullets.push({
        x: mx,
        y: my,
        px: mx,
        py: my,
        vx: Math.cos(a) * spec.speed * spdMul,
        vy: Math.sin(a) * spec.speed * spdMul,
        dmg: spec.damage * dmgMul * boost.dmg * this.shotMul,
        ambush: this.shotMul > 1,
        splash: spec.splash * boost.r,
        // скорость снаряда не должна менять дальность полёта — компенсируем временем жизни
        life: (spec.life * rangeMul) / spdMul,
        hostile: false,
        air: false,
        color: spec.color,
        big: spec.kind === "he",
        homing: spec.homing,
        src: spec.kind,
        volley,
        mark,
        tr: spec.kind !== "mg" || this.mgShots % 3 === 0,
      });
    }
    p.recoil = 6;
    this.muzzleFlash(px, py, p.turret, spec.kind === "mg" ? 0.5 : spec.kind === "he" ? 1.18 : 1, spec.kind);
    if (spec.kind === "ap" || spec.kind === "he" || spec.kind === "shotgun" || (spec.kind === "mg" && this.mgShots % 2 === 0)) this.fx.casing(p.x, p.y, p.turret, spec.kind === "mg" ? 0.7 : spec.kind === "shotgun" ? 0.8 : 1, spec.kind === "shotgun");
    this.shake +=
      spec.kind === "mg"
        ? 0.6
        : spec.kind === "shotgun"
          ? 4
          : spec.kind === "he"
            ? 5
            : 2.5;
    this.sfx.shoot(spec.kind, this.volAt(p.x, p.y), true);
  }

  private launchPlayerSalvoShot(fromQueue: boolean) {
    const p = this.player;
    if (fromQueue && p.burst > 0) p.burst--;
    if (p.burstKind === "mlrs") {
      const spec = getAmmo("mlrs");
      this.launchMlrsRocket(spec, (spec.pellets ?? 8) - 1 - p.burst);
    } else {
      const spec = getAmmo("rocket");
      this.launchRocket(spec, (spec.pellets ?? 3) - 1 - p.burst);
    }
    if (fromQueue) p.burstT = p.burstInterval;
  }

  private launchRocket(spec: AmmoSpec, tube: number) {
    const p = this.player;
    const dmgMul = this.dmgMul();
    const spdMul = this.spdMul();
    const rangeMul = 1 + 0.15 * this.upgrades.range;
    // ракеты выходят поочерёдно из трёх стволов пусковой установки
    const mz = this.muzzle("rocket");
    const side = mz.rows[tube % mz.rows.length];
    const a = p.turret + (Math.random() - 0.5) * 2 * spec.spread * 0.35;
    const { x: mx, y: my } = this.gunAt(a, mz.tip, side);
    const boost = this.splashBoost(spec);
    this.bullets.push({
      x: mx,
      y: my,
      px: mx,
      py: my,
      vx: Math.cos(a) * spec.speed * spdMul,
      vy: Math.sin(a) * spec.speed * spdMul,
      dmg: spec.damage * dmgMul * boost.dmg * this.shotMul,
        ambush: this.shotMul > 1,
      splash: spec.splash * boost.r,
      life: (spec.life * rangeMul) / spdMul,
      hostile: false,
      air: false,
      color: spec.color,
      big: true,
      homing: true,
      src: "rocket",
      // с разрывным усилением ракета без цели взрывается в конце полёта
      fuse: this.modLevel("blast") > 0,
      // захват цели — только если она в стартовом секторе ±30°
      target: this.acquireRocketTarget(mx, my, a),
    });
    this.muzzleFlash(mx, my, a, 0.9, "rocket");
    this.shake += 3;
    this.sfx.shoot("rocket", this.volAt(p.x, p.y), true);
    p.recoil = 6;
  }

  // ракета «Града»: летит прямо, свой угол в веере направляющих
  private launchMlrsRocket(spec: AmmoSpec, idx: number) {
    const p = this.player;
    const dmgMul = this.dmgMul();
    const spdMul = this.spdMul();
    const rangeMul = 1 + 0.15 * this.upgrades.range;
    // залп «Града» летит прямо перед машиной, без веера
    const a = p.turret + (Math.random() - 0.5) * 0.05;
    const mz = this.muzzle("mlrs");
    const side = mz.rows[idx % mz.rows.length];
    const { x: mx, y: my } = this.gunAt(a, mz.tip, side);
    const boost = this.splashBoost(spec);
    this.bullets.push({
      x: mx,
      y: my,
      px: mx,
      py: my,
      vx: Math.cos(a) * spec.speed * spdMul,
      vy: Math.sin(a) * spec.speed * spdMul,
      dmg: spec.damage * dmgMul * boost.dmg * this.shotMul,
        ambush: this.shotMul > 1,
      splash: spec.splash * boost.r,
      life: (spec.life * rangeMul) / spdMul,
      hostile: false,
      air: false,
      color: spec.color,
      big: true,
      src: "mlrs",
      salvoLast: idx === (spec.pellets ?? 8) - 1,
    });
    this.muzzleFlash(mx, my, a, 0.7, "mlrs");
    this.shake += 1.4;
    this.sfx.shoot("mlrs", this.volAt(p.x, p.y), true);
  }

  // вторая башня Mk.II: сама берёт ближайшего врага в радиусе и стреляет копией орудия (60% урона).
  // Орудия без обычного снаряда (ракеты, рельса, огнемёт, лазер) заменяет бронебойной пушкой.
  private updateTurret2(dt: number, main: AmmoSpec) {
    const p = this.player;
    if (this.t2Recoil > 0) this.t2Recoil = Math.max(0, this.t2Recoil - 6 * dt);
    if (this.t2Flash > 0) this.t2Flash -= dt;
    if (p.reload2 > 0) p.reload2 -= dt;
    const spec = ["ap", "he", "mg", "shotgun"].includes(main.kind) ? main : getAmmo("ap");
    const off = (this.mk3 ? MK3_TURRETS : MK2_TURRETS)[this.hull].second * p.radius * MK2_VIS;
    const tx = p.x + Math.cos(p.hull) * off;
    const ty = p.y + Math.sin(p.hull) * off;
    const spdMul = this.spdMul();
    const rangeMul = 1 + 0.15 * this.upgrades.range;
    const range = spec.speed * spec.life * rangeMul * 0.85;
    let best: Tank | null = null;
    let bd = range * range;
    for (const e of this.enemies) {
      if (!e.alive || e.buried) continue;
      const d = (e.x - tx) ** 2 + (e.y - ty) ** 2;
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    const des = best ? Math.atan2(best.y - ty, best.x - tx) : p.turret;
    p.turret2 += clamp(angDiff(p.turret2, des), -4 * dt, 4 * dt);
    if (!best || p.reload2 > 0 || Math.abs(angDiff(p.turret2, des)) > 0.12) return;
    p.reload2 = spec.cooldown * Math.pow(RELOAD_STEP, this.upgrades.reload) * 1.15;
    const mods = this.ownedModSlot(this.t2Mod);
    this.withMods(mods, () => this.fireTurret2(spec, tx, ty, spdMul, rangeMul, mods));
  }

  // «Якорь» «Крепости-III»: игрока не отбрасывает и не тащит
  private anchored(): boolean {
    return this.mk3 && this.hull === "heavy";
  }

  // «Глиссер» «Ховера-III»: не вязнет в бетоне
  private gliding(): boolean {
    return this.mk3 && this.hull === "light";
  }

  // кормовая башня Mk.III: сама бьёт ближайшего врага в заднем полукруге, 40% урона, без усилений.
  // У «Ветерана-III» она же раз в 5 с сбивает вражеский снаряд, подлетающий сзади.
  private updateTurret3(dt: number, main: AmmoSpec) {
    const p = this.player;
    if (this.t3Recoil > 0) this.t3Recoil = Math.max(0, this.t3Recoil - 6 * dt);
    if (this.t3Flash > 0) this.t3Flash -= dt;
    if (this.t3Reload > 0) this.t3Reload -= dt;
    if (this.interceptCd > 0) this.interceptCd -= dt;
    const off = MK3_TURRETS[this.hull].rear * p.radius * MK2_VIS;
    const tx = p.x + Math.cos(p.hull) * off;
    const ty = p.y + Math.sin(p.hull) * off;
    const back = p.hull + Math.PI;
    const muz = (10 + p.radius * 0.4) * MK2_VIS * SECOND_K[this.hull];
    if (this.hull === "medium" && this.interceptCd <= 0) {
      for (let i = 0; i < this.bullets.length; i++) {
        const b = this.bullets[i];
        if (!b.hostile || b.air) continue;
        const dx = b.x - p.x;
        const dy = b.y - p.y;
        if (dx * dx + dy * dy > 150 * 150) continue;
        if (Math.abs(angDiff(back, Math.atan2(dy, dx))) > Math.PI / 2) continue;
        if (dx * b.vx + dy * b.vy >= 0) continue; // летит не к танку
        this.bullets.splice(i, 1);
        this.interceptCd = 5;
        this.t3Angle = Math.atan2(b.y - ty, b.x - tx);
        this.t3Recoil = 1.6;
        this.t3Flash = 0.07;
        this.sparks(b.x, b.y, 10, "#ffd27a");
        this.texts.push({ x: b.x, y: b.y - 20, text: t("ПЕРЕХВАТ"), color: "#ffd27a", life: 0.8, maxLife: 0.8, size: 12 });
        this.sfx.clang(this.volAt(b.x, b.y) * 0.6);
        return;
      }
    }
    const spec = ["ap", "he", "mg", "shotgun"].includes(main.kind) ? main : getAmmo("ap");
    const spdMul = this.spdMul();
    const rangeMul = 1 + 0.15 * this.upgrades.range;
    const range = spec.speed * spec.life * rangeMul * 0.8;
    let best: Tank | null = null;
    let bd = range * range;
    for (const e of this.enemies) {
      if (!e.alive || e.buried) continue;
      const d = (e.x - tx) ** 2 + (e.y - ty) ** 2;
      if (d >= bd) continue;
      if (Math.abs(angDiff(back, Math.atan2(e.y - ty, e.x - tx))) > Math.PI / 2) continue;
      bd = d;
      best = e;
    }
    const des = best ? Math.atan2(best.y - ty, best.x - tx) : back;
    this.t3Angle += clamp(angDiff(this.t3Angle, des), -4.5 * dt, 4.5 * dt);
    // башня не уходит за пределы заднего полукруга
    const rel = angDiff(back, this.t3Angle);
    if (Math.abs(rel) > Math.PI / 2) this.t3Angle = back + Math.sign(rel) * (Math.PI / 2);
    if (!best || this.t3Reload > 0 || Math.abs(angDiff(this.t3Angle, des)) > 0.12) return;
    this.t3Reload = spec.cooldown * Math.pow(RELOAD_STEP, this.upgrades.reload) * 1.3;
    const pellets = spec.pellets ?? 1;
    const volley = ++this.volleyId;
    for (let i = 0; i < pellets; i++) {
      const fan = pellets > 1 ? (i / (pellets - 1) - 0.5) * spec.spread * 2 : 0;
      const a = this.t3Angle + fan + (Math.random() - 0.5) * 2 * spec.spread * 0.35;
      const mx = tx + Math.cos(a) * muz;
      const my = ty + Math.sin(a) * muz;
      this.bullets.push({
        x: mx,
        y: my,
        px: mx,
        py: my,
        vx: Math.cos(a) * spec.speed * spdMul,
        vy: Math.sin(a) * spec.speed * spdMul,
        dmg: spec.damage * this.dmgMul() * 0.4,
        splash: spec.splash,
        life: (spec.life * rangeMul) / spdMul,
        hostile: false,
        air: false,
        color: spec.color,
        big: spec.kind === "he",
        src: spec.kind,
        volley,
        mods: [],
      });
    }
    this.t3Recoil = 1.6;
    this.t3Flash = 0.07;
    this.muzzleFlash(tx + Math.cos(this.t3Angle) * muz, ty + Math.sin(this.t3Angle) * muz, this.t3Angle, 0.5, spec.kind);
    this.sfx.shoot(spec.kind, this.volAt(p.x, p.y) * 0.5, true);
  }

  private fireTurret2(spec: AmmoSpec, tx: number, ty: number, spdMul: number, rangeMul: number, mods: ModSlot[]) {
    const p = this.player;
    const pellets = spec.pellets ?? 1;
    const muz = (14 + p.radius * 0.5) * MK2_VIS * SECOND_K[this.hull];
    const volley = ++this.volleyId;
    for (let i = 0; i < pellets; i++) {
      const fan = pellets > 1 ? (i / (pellets - 1) - 0.5) * spec.spread * 2 : 0;
      const a = p.turret2 + fan + (Math.random() - 0.5) * 2 * spec.spread * 0.35;
      const mx = tx + Math.cos(a) * muz;
      const my = ty + Math.sin(a) * muz;
      this.bullets.push({
        x: mx,
        y: my,
        px: mx,
        py: my,
        vx: Math.cos(a) * spec.speed * spdMul,
        vy: Math.sin(a) * spec.speed * spdMul,
        dmg: spec.damage * this.dmgMul() * 0.6,
        splash: spec.splash,
        life: (spec.life * rangeMul) / spdMul,
        hostile: false,
        air: false,
        color: spec.color,
        big: spec.kind === "he",
        src: spec.kind,
        volley,
        mods,
      });
    }
    this.t2Recoil = 1.6;
    this.t2Flash = 0.07;
    this.muzzleFlash(tx + Math.cos(p.turret2) * muz, ty + Math.sin(p.turret2) * muz, p.turret2, 0.6, spec.kind);
    this.sfx.shoot(spec.kind, this.volAt(p.x, p.y) * 0.6, true);
  }

  // точка на стволе главной башни: d вдоль ствола, side поперёк (в осях башни, как в guns.ts).
  // У Mk.II башня сдвинута к корме и вся модель нарисована крупнее (MK2_VIS)
  // дуло орудия в осях башни (guns.ts): tip — вдоль ствола, rows — стволы поперёк
  private muzzle(kind: AmmoKind = this.owned[this.ammoIndex]): { tip: number; rows: number[] } {
    return gunMuzzle(kind, gunFrame(this.player.radius, this.mk2, this.mk3, this.hull));
  }

  private gunAt(a: number, d: number, side = 0): { x: number; y: number } {
    const p = this.player;
    const off = this.mk2 ? (this.mk3 ? MK3_TURRETS : MK2_TURRETS)[this.hull].main * p.radius * MK2_VIS : 0;
    const k = this.mk2 ? MK2_VIS : 1;
    return {
      x: p.x + Math.cos(p.hull) * off + (Math.cos(a) * d - Math.sin(a) * side) * k,
      y: p.y + Math.sin(p.hull) * off + (Math.sin(a) * d + Math.cos(a) * side) * k,
    };
  }

  private shootNow(spec: AmmoSpec) {
    // первый выстрел из невидимости — засада
    this.shotMul = this.consumeStealth() * this.dischargeCapacitor(spec);
    const before = this.bullets.length;
    // «Двойной заряд»: 5-й выстрел снарядом дублируется, у остальных орудий бьёт вдвое
    const twin = this.has("twin") && ++this.shotCount % 5 === 0;
    const dup = twin && ["ap", "he", "mg", "shotgun"].includes(spec.kind);
    if (twin && !dup) this.shotMul *= 2;
    this.firePlayer(spec);
    if (dup) {
      const p = this.player;
      const t = p.turret;
      p.turret += 0.06;
      this.firePlayer(spec);
      p.turret = t;
    }
    this.shotMul = 1;
    // выстрел заряжает ядро на базовую перезарядку орудия: пулемёт копит дольше, рельсотрон быстрее
    // лучи и огнемёт не заряжают ядро: сингулярность несёт только физический снаряд
    const physical = spec.kind !== "rail" && spec.kind !== "laser" && spec.kind !== "flame";
    if (physical && this.has("gravity") && (this.gravCharge += spec.cooldown) >= GRAV_CHARGE) {
      this.gravCharge = 0;
      const b = this.bullets.slice(before).find((x) => !x.hostile);
      if (b) b.sing = true;
    }
  }

  // доля зарядки рельсотрона 0..1: для отрисовки
  railChargeFrac(): number {
    return this.railCharge > 0 ? 1 - this.railCharge / RAIL_CHARGE : 0;
  }

  // зарядка: искры стягиваются к дулу, растёт тряска
  private railChargeFx(dt: number) {
    const p = this.player;
    const k = this.railChargeFrac();
    const a = p.turret;
    const { x: mx, y: my } = this.gunAt(a, this.muzzle("rail").tip);
    const n = Math.random() < (2 + 6 * k) * dt * 10 ? 1 + Math.floor(k * 2) : 0;
    for (let i = 0; i < n; i++) {
      const pa = Math.random() * TAU;
      const d = 34 + Math.random() * 30;
      const life = 0.22 + Math.random() * 0.08;
      // с трением 2.4/с частица проходит v/2.4*(1-e^-2.4t): подгоняем скорость, чтобы долетела до дула
      const sp = (d * 2.4) / (1 - Math.exp(-2.4 * life));
      this.addParticle({
        x: mx + Math.cos(pa) * d,
        y: my + Math.sin(pa) * d,
        vx: -Math.cos(pa) * sp,
        vy: -Math.sin(pa) * sp,
        life,
        maxLife: life,
        size: 1.6 + Math.random() * 1.4,
        grow: 0,
        color: Math.random() < 0.5 ? "#9fe8ff" : "#e6fbff",
        kind: "spark",
        rot: 0,
        vr: 0,
      });
    }
    this.shake = Math.max(this.shake, 1.5 + 3 * k);
  }

  // рельсотрон: луч поражает все цели на своём пути
  private fireRail(spec: AmmoSpec) {
    const p = this.player;
    const dmgMul = this.dmgMul();
    const rangeMul = 1 + 0.15 * this.upgrades.range;
    const a = p.turret;
    const { x: sx, y: sy } = this.gunAt(a, this.muzzle("rail").tip);
    this.railShot(sx, sy, a, 640 * rangeMul, spec.damage * dmgMul * this.shotMul, spec.color, 5);
    this.muzzleFlash(sx, sy, a, 2.2, "rail");
    // сильная отдача (вспышку и кольцо даёт fx.muzzle)
    this.shake += 12;
    p.recoil = 16;
    this.sfx.rail(this.volAt(p.x, p.y), true);
  }

  // ---- огнемёт и лазер ----

  private updateHeat(dt: number, h: { max: number; cool: number }, firing: boolean) {
    if (this.overheat) {
      this.heat -= (h.max / h.cool) * dt;
      if (this.heat <= 0) {
        this.heat = 0;
        this.overheat = false;
      }
    } else if (firing) {
      this.heat += dt;
      if (this.heat >= h.max) {
        this.heat = h.max;
        this.overheat = true;
        const p = this.player;
        this.texts.push({ x: p.x, y: p.y - 34, text: t("ПЕРЕГРЕВ"), color: "#ff8a5a", life: 1, maxLife: 1, size: 12 });
        {
          const g = this.gunAt(p.turret, this.muzzle().tip * 0.8);
          this.puffSmoke(g.x, g.y, 4);
        }
      }
    } else this.heat = Math.max(0, this.heat - dt * 1.5);
  }

  // первое препятствие на луче
  private rayWall(sx: number, sy: number, a: number, len: number): { len: number; obs: Obstacle | null } {
    let obs: Obstacle | null = null;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // рамка луча на полную длину: препятствия вне рамки пропускаем
    const ex = sx + ca * len;
    const ey = sy + sa * len;
    const bx0 = Math.min(sx, ex);
    const bx1 = Math.max(sx, ex);
    const by0 = Math.min(sy, ey);
    const by1 = Math.max(sy, ey);
    for (const o of this.map.obstacles) {
      if (o.destroyed) continue;
      if (o.x > bx1 || o.x + o.w < bx0 || o.y > by1 || o.y + o.h < by0) continue;
      const t = this.rayRectT(sx, sy, ca, sa, len, o);
      if (t < len) {
        len = t;
        obs = o;
      }
    }
    return { len, obs };
  }

  // угол отражения от грани препятствия в точке (x, y)
  private reflectAngle(a: number, x: number, y: number, o: Obstacle): number {
    const vertical =
      Math.min(Math.abs(x - o.x), Math.abs(x - o.x - o.w)) < Math.min(Math.abs(y - o.y), Math.abs(y - o.y - o.h));
    return vertical ? Math.PI - a : -a;
  }

  private fireFlame(spec: AmmoSpec) {
    const p = this.player;
    const a = p.turret;
    const press = this.flamePress / FLAME_PRESS;
    const range =
      (FLAME_RANGE + (FLAME_RANGE_MAX - FLAME_RANGE) * press) *
      (1 + 0.15 * this.upgrades.range) *
      (this.modLevel("pierce") ? 1.4 : 1);
    // под давлением струя уже
    const half = spec.spread * (1 - 0.35 * press);
    const { x: sx, y: sy } = this.gunAt(a, this.muzzle("flame").tip);
    const dmg = spec.damage * this.dmgMul() * this.shotMul;
    const tick = ++this.flameTick;
    const wall = this.rayWall(sx, sy, a, range);
    this.flameCone(sx, sy, a, half, range, dmg, press);
    if (wall.obs) {
      this.damageObstacle(wall.obs, dmg * 0.5, true);
      // рикошет: струя отражается от стены и достаёт за углом
      if (this.modLevel("ricochet") && wall.len < range - 30) {
        const hx = sx + Math.cos(a) * (wall.len - 2);
        const hy = sy + Math.sin(a) * (wall.len - 2);
        this.flameCone(hx, hy, this.reflectAngle(a, hx, hy, wall.obs), half, range - wall.len, dmg * 0.7, press);
        if (tick % 5 === 0) this.onBounce(hx, hy, dmg * 3);
      }
    }
    // кассетные: горящие капли летят дальше струи
    const cl = this.modLevel("cluster");
    if (cl && tick % 5 === 0) {
      const d = Math.min(wall.len, range) * 0.8;
      this.spawnFrags(sx + Math.cos(a) * d, sy + Math.sin(a) * d, a, 0.35, dmg * 5, null, -cl);
    }
    p.recoil = 2;
    this.shake += 0.25;
    if (tick % 2 === 0) this.sfx.shoot("flame", this.volAt(p.x, p.y), true);
  }

  // конус огня: урон всем в конусе, кого не закрывает препятствие
  private flameCone(sx: number, sy: number, a: number, half: number, range: number, dmg: number, press = 0) {
    const wall = this.rayWall(sx, sy, a, range);
    const cryo = this.modLevel("cryo") > 0;
    const acid = this.modLevel("acid") > 0;
    // струя рисуется после поиска цели (fx.flame): крио и кислота красят её в свою стихию
    if (this.modLevel("electro") && Math.random() < 0.3) {
      const d = Math.random() * Math.min(wall.len, range);
      this.crackle(sx + Math.cos(a) * d, sy + Math.sin(a) * d, 16);
    }
    // «Огнемёт + масло»: струя поджигает масляный след
    for (const o of this.oil) {
      const d = dist(sx, sy, o.x, o.y);
      if (d < range && Math.abs(angDiff(a, Math.atan2(o.y - sy, o.x - sx))) < half + 0.2) o.fire = 3;
    }
    // пробивные снимают броню целиком
    const pen = this.armorPen() ? 1 : FLAME_PEN;
    const key = {};
    let hitD = 0;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = dist(sx, sy, e.x, e.y);
      if (d > range + e.radius) continue;
      const ea = Math.atan2(e.y - sy, e.x - sx);
      if (Math.abs(angDiff(a, ea)) > half + e.radius / Math.max(d, 1)) continue;
      if (this.rayWall(sx, sy, ea, d).len < d - e.radius) continue;
      if (!isAir(e) && (!hitD || d - e.radius * 0.6 < hitD)) hitD = Math.max(12, d - e.radius * 0.6);
      e.st.hitN++;
      const n = e.st.hitN;
      // кинетические: на дальнем конце струи урон выше
      // под давлением дальний конец струи жжёт до +30%
      const far = 1 + 0.3 * press * Math.min(1, d / range);
      this.hitOnce(key, e, dmg * far * this.kineticMul(d * 2.4), false, pen);
      if (n % 3 === 0) this.sparks(e.x, e.y, 1, "#ffb36b");
      if (!e.alive) {
        // разрывные: враг, погибший в струе, взрывается
        if (this.modLevel("blast")) this.miniBlast(e.x, e.y, 40, dmg * 6);
        continue;
      }
      const el = this.modLevel("electro");
      if (el && n % 5 === 0) this.electroBurst(e.x, e.y, e, 1, dmg * 5 * (0.25 + 0.1 * (el - 1)), 140);
      const ac = this.modLevel("acid");
      if (ac && n % 10 === 0) {
        this.spawnPuddle(e.x, e.y, 30 * (1 + 0.3 * (ac - 1)), 3, dmg * 2 * (1 + 0.35 * (ac - 1)));
      }
      if (cryo) {
        this.chill(e);
        if (n % 4 === 0) this.addFrost(e, 1);
      }
      if (e.alive) this.knock(e, Math.cos(a), Math.sin(a), 5, true);
      if (this.modLevel("fire") && n % 5 === 0) this.applyBurn(e, dmg * 5 * this.burnPct());
    }
    this.fx.flame(sx, sy, a, half, Math.min(range, wall.len + 8), press, hitD, this.player.reloadTime, cryo ? "cryo" : acid ? "acid" : "fire");
  }

  private fireLaser(spec: AmmoSpec) {
    const p = this.player;
    const base = spec.damage * this.dmgMul() * this.shotMul;
    this.laserTick++;
    let k = 0;
    const { pts, hit } = this.laserTrace((sx, sy, a, range) => {
      const h = this.laserSeg(sx, sy, a, range, base);
      k = Math.max(k, h.k);
      return h;
    });
    if (!hit.target) this.laserRelease();
    k = Math.min(1, k);
    // с усилениями луч тот же, но с ореолом, спиралями и частицами их цветов
    const ids = this.mods.map((m) => m.id);
    const cols = ids.map((id) => MOD_DEFS[id].color);
    this.fx.laserTick(pts, k, !!hit.target, !hit.target && !!hit.obs, this.time, this.player.reloadTime, ids, cols);
    if (this.laserTick % 2 === 0) this.sfx.shoot("laser", this.volAt(p.x, p.y), true);
  }

  // путь луча от дула по текущему углу башни: [x, y, ...]; рикошет отражает луч без цели от стены один раз
  private laserTrace(seg: (sx: number, sy: number, a: number, range: number) => LaserHit): { pts: number[]; hit: LaserHit } {
    const a = this.player.turret;
    const range = 520 * (1 + 0.15 * this.upgrades.range);
    const o = this.gunAt(a, this.muzzle("laser").tip);
    let hit = seg(o.x, o.y, a, range);
    const pts = [o.x, o.y, hit.x, hit.y];
    if (!hit.target && hit.obs && this.modLevel("ricochet") && hit.len < range - 30) {
      const na = this.reflectAngle(a, hit.x, hit.y, hit.obs);
      hit = seg(hit.x - Math.cos(a) * 2, hit.y - Math.sin(a) * 2, na, range - hit.len);
      pts.push(hit.x, hit.y);
    }
    return { pts, hit };
  }

  // геометрия отрезка луча без урона: первая цель, стена, с пробивными вторая цель
  private laserProbe(sx: number, sy: number, a: number, range: number) {
    const wall = this.rayWall(sx, sy, a, range);
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const first = (skip: Tank | null, from: number): { t: Tank; at: number } | null => {
      let best: { t: Tank; at: number } | null = null;
      for (const e of this.enemies) {
        if (!e.alive || e === skip) continue;
        const along = (e.x - sx) * cos + (e.y - sy) * sin;
        const perp = Math.abs((e.y - sy) * cos - (e.x - sx) * sin);
        const r = e.radius + 3;
        if (perp > r || along < from) continue;
        const at = Math.max(0, along - Math.sqrt(r * r - perp * perp));
        if (at < wall.len && (!best || at < best.at)) best = { t: e, at };
      }
      return best;
    };
    const f = first(null, 0);
    let s: { t: Tank; at: number } | null = null;
    if (f && this.modLevel("pierce")) {
      const q = first(f.t, f.at + f.t.radius);
      if (q && !(this.isWall(q.t) && this.isWall(f.t))) s = q;
    }
    const len = s ? s.at : f ? f.at : wall.len;
    return { wall, f, s, len, x: sx + cos * len, y: sy + sin * len };
  }

  private laserProbeHit = (sx: number, sy: number, a: number, range: number): LaserHit => {
    const q = this.laserProbe(sx, sy, a, range);
    return { target: q.f?.t ?? null, obs: q.f ? null : q.wall.obs, len: q.len, x: q.x, y: q.y, k: 0 };
  };

  // отрезок луча с уроном: первая цель получает урон с разгоном, с пробивными луч идёт во вторую
  private laserSeg(sx: number, sy: number, a: number, range: number, base: number): LaserHit {
    const { wall, f, s, len, x, y } = this.laserProbe(sx, sy, a, range);
    let mult = 1;
    if (f) {
      const t = f.t;
      if (t !== this.laserTarget) {
        this.laserRelease();
        this.laserTarget = t;
      } else this.laserFocus += this.player.reloadTime;
      mult = this.laserMul();
      this.laserPos = { x: t.x, y: t.y };
      this.laserHit(t, base, mult, a);
      // пробивные: разгон у второй цели вдвое слабее
      if (s) this.damageEnemy(s.t, base * (1 + (mult - 1) / 2), false, Math.max(0.5, this.armorPen()));
    }
    if (!f && wall.obs) this.damageObstacle(wall.obs, base * 0.5, true, false, { x, y, a, k: 0.25 });
    return { target: f?.t ?? null, obs: f ? null : wall.obs, len, x, y, k: (mult - 1) / 2 };
  }

  // луч лазера каждый кадр строится заново от дула: держится за ствол при езде и поворотах
  // и не гаснет между тиками стрельбы, даже если кадр длиннее тика
  private syncLaser() {
    const L = this.fx.laser;
    if (!L) return;
    if (this.owned[this.ammoIndex] !== "laser") {
      this.fx.laser = null;
      return;
    }
    const { pts } = this.laserTrace(this.laserProbeHit);
    L.pts = pts;
    if (this.mouse.down && !this.overheat) L.t = this.time;
  }

  // урон лазера по цели фокуса и работа усилений
  private laserHit(t: Tank, base: number, mult: number, a: number) {
    const dmg = base * mult;
    const n = this.laserTick;
    this.damageEnemy(t, dmg, false, Math.max(0.5, this.armorPen()));
    if (!t.alive) return;
    const hot = mult >= 2;
    const max = mult > 2.95;
    const el = this.modLevel("electro");
    if (el && hot && n % 5 === 0) this.electroBurst(t.x, t.y, t, max ? 2 : 1, dmg * 2 * (0.25 + 0.1 * (el - 1)), 150);
    const ac = this.modLevel("acid");
    if (ac && n % 10 === 0) {
      this.spawnPuddle(t.x, t.y, 25 + 10 * Math.min(3, this.laserFocus), 3, dmg * 1.5 * (1 + 0.35 * (ac - 1)));
    }
    if (this.modLevel("cryo")) {
      this.chill(t);
      if (n % (max ? 3 : 5) === 0) this.addFrost(t, 1);
    }
    if (t.alive) this.knock(t, Math.cos(a), Math.sin(a), 4, true);
    const bl = this.modLevel("blast");
    if (bl && max && n % 6 === 0) this.miniBlast(t.x, t.y, 45 * (1 + 0.2 * (bl - 1)), dmg * 3 * (0.35 + 0.1 * (bl - 1)));
    if (this.modLevel("fire") && hot && n % 5 === 0) this.applyBurn(t, dmg * 5 * this.burnPct());
  }

  // разгон лазера: x1 -> x3 за LASER_RAMP секунд на одной цели
  private laserMul(): number {
    const ramp = LASER_RAMP * (this.modLevel("kinetic") ? 0.7 : 1);
    return 1 + 2 * Math.min(1, this.laserFocus / ramp);
  }

  // луч ушёл с цели: разгон сбрасывается, кассетные разлетаются осколками
  private laserRelease() {
    if (this.laserTarget && this.laserFocus > 0.5 && this.modLevel("cluster")) {
      const spec = getAmmo("laser");
      const mult = this.laserMul();
      this.spawnFrags(this.laserPos.x, this.laserPos.y, Math.random() * TAU, Math.PI, spec.damage * this.dmgMul() * 10, this.laserTarget, Math.floor(mult) - 1);
    }
    this.laserTarget = null;
    this.laserFocus = 0;
  }

  // луч рельсотрона: танка игрока или дрона
  private railShot(
    sx: number,
    sy: number,
    a: number,
    maxLen: number,
    dmg: number,
    color: string,
    width: number,
    depth = 0, // номер отражения от стены (рикошет)
    travelled = 0, // путь луча до этого отрезка: для кинетических
  ) {
    let len = maxLen;
    // ищем ближайшее препятствие на линии — луч в него упирается
    let hitObs: Obstacle | null = null;
    const rca = Math.cos(a);
    const rsa = Math.sin(a);
    const rbx0 = Math.min(sx, sx + rca * len);
    const rbx1 = Math.max(sx, sx + rca * len);
    const rby0 = Math.min(sy, sy + rsa * len);
    const rby1 = Math.max(sy, sy + rsa * len);
    for (const o of this.map.obstacles) {
      if (o.destroyed) continue;
      if (o.x > rbx1 || o.x + o.w < rbx0 || o.y > rby1 || o.y + o.h < rby0) continue;
      const t = this.rayRectT(sx, sy, rca, rsa, len, o);
      if (t < len) {
        len = t;
        hitObs = o;
      }
    }
    const ex = sx + Math.cos(a) * len;
    const ey = sy + Math.sin(a) * len;
    // с усилениями луч живёт дольше, чтобы их облик успели разглядеть
    const rail = (this.modCtx ?? this.mods).map((m) => m.id);
    const life = rail.length ? 0.32 : 0.16;
    this.beams.push({
      x1: sx,
      y1: sy,
      x2: ex,
      y2: ey,
      life,
      maxLife: life,
      color,
      width,
      rail,
    });
    // пробивные: рельсотрон и так прошивает, поэтому броня не действует и урон выше
    const pb = this.modLevel("pierce");
    const pen = pb ? 1 : 0;
    const pbMul = pb ? 1 + 0.1 * pb : 1;
    const pierced: Tank[] = [];
    const key = {};
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (segPointDist(sx, sy, ex, ey, e.x, e.y) < e.radius + 6) {
        // «раскол» проверяем до урона: цель с 3+ стаками изморози взрывается льдом
        const shatter = this.modLevel("cryo") > 0 && e.st.frost >= 3;
        // кинетические: дальний враг на луче получает больше
        const along = travelled + Math.max(0, (e.x - sx) * Math.cos(a) + (e.y - sy) * Math.sin(a));
        this.hitOnce(key, e, dmg * pbMul * this.kineticMul(along), false, pen);
        this.fx.armorHit(e.x, e.y, a, 0.8);
        this.sfx.hit(this.volAt(e.x, e.y));
        if (shatter && e.alive) this.iceBurst(e, 1);
        pierced.push(e);
      }
    }
    this.railMods(pierced, sx, sy, ex, ey, a, dmg, !!hitObs);
    if (hitObs) {
      this.damageObstacle(hitObs, dmg * 0.6, true, false, { x: ex, y: ey, a, k: 0.8 });
      this.sfx.clang(this.volAt(ex, ey));
      // рикошет: луч отражается от стены, по разу за уровень
      if (depth < Math.round(this.modLevel("ricochet")) && maxLen - len > 30) {
        const vertical = Math.min(Math.abs(ex - hitObs.x), Math.abs(ex - hitObs.x - hitObs.w)) <
          Math.min(Math.abs(ey - hitObs.y), Math.abs(ey - hitObs.y - hitObs.h));
        const na = vertical ? Math.PI - a : -a;
        this.onBounce(ex, ey, dmg);
        this.railShot(
          ex - Math.cos(a) * 2,
          ey - Math.sin(a) * 2,
          na,
          maxLen - len,
          dmg * 0.7,
          color,
          width,
          depth + 1,
          travelled + len,
        );
      }
    }
  }

  // ближайшее пересечение луча с прямоугольником препятствия (метод встречённых интервалов)
  private rayRectT(
    x: number,
    y: number,
    dx: number,
    dy: number,
    len: number,
    o: Obstacle,
  ): number {
    const invx = 1 / (dx || 1e-9);
    const invy = 1 / (dy || 1e-9);
    let t1 = (o.x - x) * invx;
    let t2 = (o.x + o.w - x) * invx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    let u1 = (o.y - y) * invy;
    let u2 = (o.y + o.h - y) * invy;
    if (u1 > u2) [u1, u2] = [u2, u1];
    const tmin = Math.max(t1, u1);
    const tmax = Math.min(t2, u2);
    if (tmin > tmax || tmax < 0 || tmin > len) return Infinity;
    return Math.max(0, tmin);
  }

  private acquireRocketTarget(x: number, y: number, a: number): Tank | null {
    let best: Tank | null = null;
    let bd = Infinity;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = dist(x, y, e.x, e.y);
      if (d > 1100) continue;
      if (Math.abs(angDiff(a, Math.atan2(e.y - y, e.x - x))) > ROCKET_CONE)
        continue;
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  private updateEnemy(e: Tank, dt: number) {
    const p = this.player;
    this.updateStatus(e, dt);
    if (!e.alive) return;
    if (e.ride) {
      this.updateRide(e, dt);
      return;
    }
    if (e.kind === "moloh" || e.kind === "ship") return; // часть стены «Молоха» или корабля: их двигают свои update
    if (e.st.frozenT > 0) return; // глыба льда: не едет и не стреляет
    if (e.kind === "boss") {
      this.updateBoss(e, dt);
      return;
    }
    if (e.kind === "car") {
      this.updateCar(e, dt);
      return;
    }
    if (e.kind === "mole") {
      this.updateMole(e, dt);
      return;
    }
    const slowMul = this.slowMul(e);
    // на масле корпус заносит: поворачивает вдвое хуже
    const turn = e.hullRot * (e.st.oilT > 0 ? 0.45 : 1);
    if (e.reload > 0) e.reload -= dt;
    if (e.mgReload > 0) e.mgReload -= dt;
    if (e.recoil > 0) e.recoil = Math.max(0, e.recoil - 60 * dt);
    if (e.hitFlash > 0) e.hitFlash -= dt;
    if (e.burst > 0) {
      e.burstT -= dt;
      if (e.burstT <= 0) this.fireBurstShot(e);
    }
    if (e.kind === "guard") this.updateGuardShield(e, dt);

    e.thinkT -= dt;
    const d = dist(e.x, e.y, p.x, p.y);
    if (e.thinkT <= 0) {
      e.thinkT = 0.3 + Math.random() * 0.25;
      const los = this.hasLineOfSight(e.x, e.y, p.x, p.y);
      // «Резак» чует игрока дальше и не теряет его за укрытием вблизи
      const sense = e.kind === "welder" ? 760 : 560;
      if (p.alive && d < sense && (los || (e.kind === "welder" && d < 360)) && !this.stealthOn) {
        e.ai = d < e.keepDist + 160 ? "attack" : "chase";
      } else {
        e.ai = "patrol";
      }
      if (
        e.ai === "patrol" &&
        (dist(e.x, e.y, e.wander.x, e.wander.y) < 50 || Math.random() < 0.1)
      ) {
        for (let i = 0; i < 12; i++) {
          e.wander = {
            x: 120 + Math.random() * (this.map.w - 240),
            y: 120 + Math.random() * (this.map.h - 240),
          };
          // в Порту точки патруля только на суше; везде только там, куда есть прямой путь
          if (this.map.port && portWet(this.map.port, e.wander.x, e.wander.y, 60)) continue;
          if (i < 11 && this.pathBlocked(e, e.wander.x, e.wander.y)) continue;
          break;
        }
      }
      if (Math.random() < 0.3) e.strafe = Math.random() < 0.5 ? -1 : 1;
    }

    let tx = e.wander.x;
    let ty = e.wander.y;
    let throttle = 0.55;
    // игрок рядом (в комнате — всегда), но за укрытием: враг не бродит наугад, а ищет его по сетке обхода
    const hunt =
      e.ai === "patrol" && p.alive && !this.stealthOn && (d < HUNT_DIST || this.roomMode()) && e.kind !== "medic" && e.kind !== "crane" && e.kind !== "coastal";
    if (hunt) {
      tx = p.x;
      ty = p.y;
      throttle = 0.7;
    }
    if (e.ai !== "patrol") {
      tx = p.x;
      ty = p.y;
      if (e.ai === "attack") {
        if (d > e.keepDist + 80) throttle = 0.85;
        else if (d < e.keepDist - 80) throttle = -0.5;
        else throttle = e.kind === "light" || e.kind === "autocannon" ? 0.5 : 0.1;
        if ((e.kind === "light" || e.kind === "autocannon") && d < e.keepDist + 40) {
          tx = p.x + Math.cos(e.hull + Math.PI / 2) * 120 * e.strafe;
          ty = p.y + Math.sin(e.hull + Math.PI / 2) * 120 * e.strafe;
        }
      } else {
        throttle = 0.95;
      }
    }
    if (e.kind === "medic") {
      const g = this.updateMedic(e, d, dt);
      tx = g.x;
      ty = g.y;
      throttle = g.throttle;
    }
    if (e.kind === "crane" && e.zs && e.zs !== "idle") throttle = 0;
    // «Резак» не держит дистанцию: всегда прёт на игрока, а перед рывком притормаживает и доворачивает
    if (e.kind === "welder" && e.ai !== "patrol") throttle = e.zs === "aim" ? 0.15 : 1;
    // «Береговое орудие» на опорах стоит намертво
    if (e.kind === "coastal" && e.zs === "aim") throttle = 0;

    if (e.kind === "heli") {
      // вертолёт летит по орбите вокруг игрока, игнорируя укрытия
      // невидимого игрока вертолёт ищет там, где видел последним
      const c = this.stealthOn ? e.wander : p;
      const orbit = Math.atan2(e.y - c.y, e.x - c.x) + e.strafe * 0.7;
      const hx = c.x + Math.cos(orbit) * e.keepDist;
      const hy = c.y + Math.sin(orbit) * e.keepDist;
      const hdes = Math.atan2(hy - e.y, hx - e.x);
      e.hull += clamp(angDiff(e.hull, hdes), -turn * dt, turn * dt);
      // перед ракетным залпом и во время него зависает: это окно, чтобы попасть, и знак, что пора уходить
      const hover = d < e.attackRange && (e.reload < 1.1 || (e.burst > 0 && e.burstKind === "rocket"));
      const htarget = e.speedFwd * (p.alive ? 1 : 0.3) * (hover ? 0.2 : 1) * slowMul;
      e.speed += clamp(htarget - e.speed, -400 * dt, 400 * dt);
      e.x += Math.cos(e.hull) * e.speed * dt;
      e.y += Math.sin(e.hull) * e.speed * dt;
      const m = 70;
      if (e.x < m || e.x > this.map.w - m || e.y < m || e.y > this.map.h - m) {
        e.strafe *= -1;
        e.x = clamp(e.x, m, this.map.w - m);
        e.y = clamp(e.y, m, this.map.h - m);
      }
    } else {
      let desired = Math.atan2(ty - e.y, tx - e.x);
      // к игроку напрямую мешают укрытия или вода: едем по сетке обхода
      const port = this.map.port;
      if ((e.ai !== "patrol" || hunt) && (this.pathBlocked(e, tx, ty) || (port && portSegWet(port, e.x, e.y, tx, ty, 20)))) {
        const nav = this.navDir(e);
        if (nav !== null) desired = nav;
      } else if (e.ai === "patrol" && this.pathBlocked(e, tx, ty) && dist(e.x, e.y, tx, ty) < 260) {
        // точка патруля за укрытием вблизи: выбрать другую при следующем раздумье
        e.wander = { x: e.x, y: e.y };
      }
      // страховка: если танк секунду пытается ехать, но почти не сдвинулся, он сдаёт назад с разворотом
      e.stuckT = (e.stuckT ?? 0) + dt;
      if (e.stuckT >= 1) {
        const moved = dist(e.x, e.y, e.stuckX ?? e.x, e.stuckY ?? e.y);
        if (moved < 14 && Math.abs(throttle) > 0.3 && !(e.unstickT && e.unstickT > 0)) {
          e.unstickT = 0.7;
          e.unstickDir = throttle > 0 ? -1 : 1;
          e.strafe = Math.random() < 0.5 ? -1 : 1;
        }
        e.stuckT = 0;
        e.stuckX = e.x;
        e.stuckY = e.y;
      }
      if (e.unstickT && e.unstickT > 0) {
        e.unstickT -= dt;
        desired = e.hull + e.strafe * 1.2;
        throttle = 0.7 * (e.unstickDir ?? -1);
      }
      // «Резак» вплотную не объезжает: луч объезда упирается в укрытие за спиной игрока и уводит пилу
      const steered = e.kind === "welder" && e.ai !== "patrol" && d < 120 ? desired : this.steer(e, desired);
      e.hull += clamp(
        angDiff(e.hull, steered),
        -turn * dt,
        turn * dt,
      );
      const align = Math.abs(angDiff(e.hull, desired));
      if (align > 1.6) throttle *= 0.25;
      const targetSpeed = e.speedFwd * throttle * slowMul;
      e.speed += clamp(targetSpeed - e.speed, -500 * dt, 500 * dt);
      if (Math.abs(e.speed) > 2) {
        e.x += Math.cos(e.hull) * e.speed * dt;
        e.y += Math.sin(e.hull) * e.speed * dt;
        e.treadPhase += e.speed * dt;
        this.collideTank(e);
        this.layTracks(e, dt);
      }
    }

    // башня — с упреждением
    const t = clamp(d / e.bulletSpeed, 0, 1.4);
    const leadX = p.x + Math.cos(p.hull) * p.speed * t * 0.85;
    const leadY = p.y + Math.sin(p.hull) * p.speed * t * 0.85;
    let aim = Math.atan2(leadY - e.y, leadX - e.x);
    // стрела «Тягача» смотрит на того, кого чинит
    if (e.kind === "medic") aim = e.heal ? Math.atan2(e.heal.y - e.y, e.heal.x - e.x) : e.hull;
    e.turret += clamp(
      angDiff(e.turret, aim),
      -e.turretRot * dt,
      e.turretRot * dt,
    );
    // ПТ-САУ: орудие ходит в маске рубки на ±0.3 рад, дальше доворачивает весь корпус
    if (e.kind === "heavy") {
      const off = angDiff(e.hull, e.turret);
      e.turret = e.hull + clamp(off, -HEAVY_TRAVERSE, HEAVY_TRAVERSE);
      if (e.ai === "attack" && Math.abs(angDiff(e.hull, aim)) > HEAVY_TRAVERSE) {
        e.hull += clamp(angDiff(e.hull, aim), -turn * dt, turn * dt);
      }
    }
    // «Береговое орудие»: ствол жёстко в корпусе, в бою доворачивает весь корпус; на опорах прицел зафиксирован
    if (e.kind === "coastal") {
      if (e.ai === "attack" && e.zs !== "aim") e.hull += clamp(angDiff(e.hull, aim), -turn * dt, turn * dt);
      e.turret = e.hull;
    }

    const aimed = Math.abs(angDiff(aim, e.turret));
    if (e.kind === "coastal") this.updateCoastal(e, d, aimed, dt);
    else if (e.kind === "welder") this.updateWelder(e, d, dt);
    else if (e.kind === "crane") this.updateCrane(e, d, aimed, dt);
    else if (e.kind === "mixer") this.updateMixer(e, d, aimed);
    else if (p.alive && e.burst <= 0 && e.st.stunT <= 0 && !this.stealthOn) {
      if (e.kind === "light" || e.kind === "autocannon" || e.kind === "quad" || e.kind === "twin") {
        // очереди: пулемёт лёгкого, 30 мм «Автопушки», 16 снарядов «Счетверёнки», дуплет «Спарки»
        if (
          e.reload <= 0 &&
          d < e.attackRange &&
          aimed < (e.kind === "twin" ? 0.08 : 0.18) &&
          this.hasLineOfSight(e.x, e.y, p.x, p.y)
        ) {
          e.burst = ENEMY_STATS[e.kind].burstCount;
          e.burstKind = e.kind === "twin" ? "shell" : "mg";
          e.burstT = 0;
          e.reload = e.reloadTime;
        }
      } else if (e.kind === "heli") {
        if (e.reload <= 0 && d < e.attackRange && aimed < 0.2) {
          e.burst = ENEMY_STATS.heli.burstCount;
          e.burstKind = "rocket";
          e.burstT = 0;
          e.reload = e.reloadTime + Math.random() * 0.9;
        } else if (
          e.mgReload <= 0 &&
          d < ENEMY_STATS.heli.mgRange &&
          aimed < 0.22
        ) {
          e.burst = ENEMY_STATS.heli.mgBurstCount;
          e.burstKind = "mg";
          e.burstT = 0;
          e.mgReload = 2.2; // паузы между очередями: в них и стреляют по вертолёту
        }
      } else if (e.kind === "flamer") {
        this.flamerFire(e, d, aimed, dt);
      } else if (
        e.kind !== "super" &&
        e.kind !== "medic" &&
        e.reload <= 0 &&
        d < e.attackRange &&
        aimed < 0.08 &&
        this.hasLineOfSight(e.x, e.y, p.x, p.y)
      ) {
        this.fireEnemy(e);
        e.reload = e.reloadTime;
      }
    }
    if (e.kind === "super") this.updateSuperBoss(e, p, d, dt);

    if (e.hp / e.maxHp < 0.35) {
      e.smokeT -= dt;
      if (e.smokeT <= 0) {
        e.smokeT = 0.16;
        this.puffSmoke(e.x + (Math.random() - 0.5) * 10, e.y - 6, 1);
      }
    }
  }

  private fireEnemy(e: Tank) {
    if (e.kind === "guard") {
      this.guardLaser(e);
      return;
    }
    const coastal = e.kind === "coastal";
    // «Береговое орудие» бьёт точно по линии, которую светило
    const a = e.turret + (Math.random() - 0.5) * ((coastal ? 0 : 0.05) + this.steamSpread(e));
    const muzzle = PORT_MUZZLE[e.kind]?.len ?? e.radius + 14;
    const mx = e.x + Math.cos(a) * muzzle;
    const my = e.y + Math.sin(a) * muzzle;
    const color =
      e.kind === "light" ? "#ffb35c" : e.kind === "medium" ? "#ff7a6b" : coastal ? "#ff3b2a" : "#ff5566";
    if (coastal) this.shake += 3;
    this.bullets.push({
      x: mx,
      y: my,
      px: mx,
      py: my,
      vx: Math.cos(a) * e.bulletSpeed,
      vy: Math.sin(a) * e.bulletSpeed,
      dmg: e.dmg,
      splash: e.splash,
      life: 2.2,
      hostile: true,
      owner: e,
      air: false,
      color,
      big: e.kind === "heavy" || coastal,
    });
    e.recoil = coastal ? 10 : 6;
    this.muzzleFlash(mx, my, a, e.kind === "light" ? 0.6 : coastal ? 1.6 : 1, "ap");
    this.sfx.shoot(coastal ? "heavy" : e.kind, this.volAt(e.x, e.y));
  }

  // «Береговое орудие»: навёлся корпусом, встал на опоры и светит линией прицела, потом мощный выстрел по этой линии
  private updateCoastal(e: Tank, d: number, aimed: number, dt: number) {
    const p = this.player;
    if (e.zs === "aim") {
      // оглушение срывает выстрел
      if (e.st.stunT > 0) {
        e.zs = "idle";
        return;
      }
      e.zt = (e.zt ?? 0) - dt;
      if (e.zt <= 0) {
        e.zs = "idle";
        e.reload = e.reloadTime;
        this.fireEnemy(e);
      }
      return;
    }
    if (!p.alive || e.reload > 0 || e.st.stunT > 0 || this.stealthOn) return;
    if (d < e.attackRange && aimed < 0.06 && this.hasLineOfSight(e.x, e.y, p.x, p.y)) {
      e.zs = "aim";
      e.zt = COASTAL_AIM;
    }
  }

  // «Заслон»: мгновенный лазерный луч, упирается в стены; перед выстрелом виден прицельный лазер
  private guardLaser(e: Tank) {
    const p = this.player;
    const a = e.turret + (Math.random() - 0.5) * 0.04;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const sx = e.x + cos * (e.radius + 14);
    const sy = e.y + sin * (e.radius + 14);
    let len = this.rayWall(sx, sy, a, e.attackRange + 80).len;
    const hit = p.alive && this.dashT <= 0 && segPointDist(sx, sy, sx + cos * len, sy + sin * len, p.x, p.y) < p.radius + 2;
    if (hit) {
      len = Math.max(0, (p.x - sx) * cos + (p.y - sy) * sin - p.radius * 0.5);
      this.damagePlayer(e.dmg, e);
    }
    const ex = sx + cos * len;
    const ey = sy + sin * len;
    this.fx.ray(sx, sy, ex, ey, hit);
    e.recoil = 3;
    this.sfx.shoot("laser", this.volAt(e.x, e.y) * 0.8);
  }

  // «Резак»: вплотную режет пилой (40 урона/с); с 60-360 px, развернувшись к игроку, за 0.35 с раскручивает
  // пилу и делает рывок x2.5 скорости, на ходу доворачивая к цели. Первое касание в рывке — удар x5 с отбросом.
  private updateWelder(e: Tank, d: number, dt: number) {
    const p = this.player;
    e.zt = (e.zt ?? 0) - dt;
    e.zcd = (e.zcd ?? 0.8) - dt;
    const can = p.alive && e.st.stunT <= 0 && !this.stealthOn;
    const toP = Math.atan2(p.y - e.y, p.x - e.x);
    const facing = Math.abs(angDiff(e.hull, toP));
    if (e.zs === "aim") {
      if (e.zt <= 0) {
        e.zs = "go";
        e.zt = 0.6;
        e.zhit = false;
        this.sfx.shoot("mg", this.volAt(e.x, e.y) * 0.8);
      }
    } else if (e.zs === "go") {
      // в рывке немного доворачивает за игроком: боковым шагом не увернуться, нужен рывок или укрытие
      if (can && !e.zhit) e.hull += clamp(angDiff(e.hull, toP), -1.6 * dt, 1.6 * dt);
      const sp = e.speedFwd * 2.5 * this.slowMul(e);
      e.x += Math.cos(e.hull) * sp * dt;
      e.y += Math.sin(e.hull) * sp * dt;
      e.treadPhase += sp * dt;
      this.collideTank(e);
      if (Math.random() < 0.5) this.sparks(e.x - Math.cos(e.hull) * e.radius, e.y - Math.sin(e.hull) * e.radius, 1, "#ffd27a");
      if (e.zt <= 0) {
        e.zs = "idle";
        e.zcd = 1.3;
      }
    } else if (can && e.zcd <= 0 && d > 60 && d < 360 && facing < 0.6 && this.hasLineOfSight(e.x, e.y, p.x, p.y)) {
      e.zs = "aim";
      e.zt = 0.35;
    }
    if (!can || d > e.radius + p.radius + 18 || facing > 0.8) return;
    const cx = e.x + Math.cos(e.hull) * (e.radius + 12);
    const cy = e.y + Math.sin(e.hull) * (e.radius + 12);
    // таран пилой на полном ходу: один тяжёлый удар за рывок, отбрасывает игрока
    if (e.zs === "go" && !e.zhit) {
      e.zhit = true;
      e.zt = Math.min(e.zt ?? 0, 0.12);
      if (this.dashT <= 0) {
        this.damagePlayer(e.dmg * 5, e);
        if (!this.anchored()) {
          const l = d || 1;
          p.x += ((p.x - e.x) / l) * 55;
          p.y += ((p.y - e.y) / l) * 55;
          this.collideTank(p);
        }
        this.shake += 9;
        this.sparks(cx, cy, 18, "#ffd27a");
        this.texts.push({ x: p.x, y: p.y - 40, text: t("РАСПИЛ!"), color: "#ffb35c", life: 0.9, maxLife: 0.9, size: 15 });
        this.sfx.clang(1);
      }
      e.reload = e.reloadTime;
      return;
    }
    if (e.reload > 0) return;
    e.reload = e.reloadTime;
    this.sparks(cx, cy, 6, "#ffd27a");
    this.sfx.clang(this.volAt(e.x, e.y) * 0.35);
    this.shake += 1.2;
    // рывок игрока проскакивает мимо пилы
    if (this.dashT <= 0) this.damagePlayer(e.dmg * (e.zs === "go" ? 1.8 : 1), e);
  }

  // «Кран-магнит»: 0.8 с выдвигает стрелу, 1.8 с тянет игрока и бочки в конусе; вплотную бьёт плитой.
  // Притянутые бочки швыряет в игрока. 12% брони урона за притяжение сбивают магнит.
  private updateCrane(e: Tank, d: number, aimed: number, dt: number) {
    const p = this.player;
    const can = p.alive && e.st.stunT <= 0 && !this.stealthOn;
    e.zcd = (e.zcd ?? 2 + Math.random() * 2) - dt;
    e.zthrow = (e.zthrow ?? 1.5 + Math.random() * 1.5) - dt;
    if (!e.zs || e.zs === "idle") {
      // между притяжениями швыряет танкетки с палубы; живых от одного крана не больше трёх
      if (can && e.zthrow <= 0 && d < e.attackRange + 160) {
        const mine = this.enemies.filter((q) => q.alive && q.mini && q.zowner === e).length;
        e.zthrow = mine >= 3 ? 1.5 : 4.5 + Math.random() * 1.5;
        if (mine < 3) this.throwTankette(e);
      }
      if (can && e.zcd <= 0 && d < e.attackRange && aimed < 0.3 && this.hasLineOfSight(e.x, e.y, p.x, p.y)) {
        e.zs = "aim";
        e.zt = 0.8;
        e.zacc = 0;
        e.zgrab = 0;
        this.sfx.railCharge(0.8, this.volAt(e.x, e.y) * 0.5);
      }
      return;
    }
    e.zt = (e.zt ?? 0) - dt;
    const stop = () => {
      e.zs = "idle";
      e.zcd = e.reloadTime;
    };
    if (e.zs === "aim") {
      if (e.zt <= 0) {
        e.zs = "pull";
        e.zt = 1.8;
        e.zlock = e.turret;
        this.sfx.clang(this.volAt(e.x, e.y) * 0.6);
      }
      return;
    }
    // притяжение
    const a = e.zlock ?? e.turret;
    e.turret = a;
    const tipX = e.x + Math.cos(a) * (e.radius + 86);
    const tipY = e.y + Math.sin(a) * (e.radius + 86);
    if ((e.zacc ?? 0) >= e.maxHp * 0.1 || e.st.stunT > 0) {
      this.sparks(tipX, tipY, 14, "#6fc6ff");
      this.texts.push({ x: e.x, y: e.y - e.radius - 14, text: t("МАГНИТ СБИТ"), color: "#9fe8ff", life: 1, maxLife: 1, size: 13 });
      this.throwGrab(e, tipX, tipY);
      stop();
      return;
    }
    const inCone = (x: number, y: number, r: number) =>
      dist(e.x, e.y, x, y) < e.attackRange + 40 + r && Math.abs(angDiff(a, Math.atan2(y - e.y, x - e.x))) < 0.35;
    if (can && this.dashT <= 0 && inCone(p.x, p.y, p.radius) && this.hasLineOfSight(e.x, e.y, p.x, p.y)) {
      const dx = e.x - p.x;
      const dy = e.y - p.y;
      const l = Math.hypot(dx, dy) || 1;
      p.x += (dx / l) * 170 * dt;
      p.y += (dy / l) * 170 * dt;
      this.collideTank(p);
      if (l < e.radius + p.radius + 70) {
        // удар плитой: отбрасывает и отпускает
        this.damagePlayer(e.dmg, e);
        p.x -= (dx / l) * 60;
        p.y -= (dy / l) * 60;
        this.collideTank(p);
        this.sparks(p.x, p.y, 10, "#6fc6ff");
        this.sfx.clang(1);
        this.shake += 5;
        this.throwGrab(e, tipX, tipY);
        stop();
        return;
      }
    }
    // бочки и баллоны едут к магниту и прилипают
    for (const o of this.map.obstacles) {
      if (o.destroyed || (o.kind !== "barrel" && o.kind !== "gas")) continue;
      const ox = o.x + o.w / 2;
      const oy = o.y + o.h / 2;
      if (!inCone(ox, oy, 0)) continue;
      const l = dist(ox, oy, tipX, tipY);
      if (l < 40) {
        o.destroyed = true;
        e.zgrab = (e.zgrab ?? 0) + 1;
        this.sfx.clang(this.volAt(ox, oy) * 0.5);
        continue;
      }
      const k = Math.min(1, (220 * dt) / l);
      o.x += (tipX - ox) * k;
      o.y += (tipY - oy) * k;
    }
    if (e.zt <= 0) {
      this.throwGrab(e, tipX, tipY);
      stop();
    }
  }

  // куда приедет игрок через t секунд, если не сменит курс
  private leadPlayer(t: number): Vec {
    const p = this.player;
    return {
      x: clamp(p.x + Math.cos(p.hull) * p.speed * t, 40, this.map.w - 40),
      y: clamp(p.y + Math.sin(p.hull) * p.speed * t, 40, this.map.h - 40),
    };
  }

  // кран швыряет танкетку с палубы: падает с упреждением, бьёт по площади и едет в бой
  private throwTankette(e: Tank) {
    const p = this.player;
    const a = Math.atan2(p.y - e.y, p.x - e.x);
    const sx = e.x + Math.cos(a) * 20;
    const sy = e.y + Math.sin(a) * 20;
    const dur = 1.25;
    const aim = this.leadPlayer(dur * 0.8);
    this.bullets.push({
      x: sx,
      y: sy,
      px: sx,
      py: sy,
      vx: 0,
      vy: 0,
      dmg: e.dmg * 1.1,
      splash: 64,
      life: 3,
      hostile: true,
      owner: e,
      air: true,
      color: "#8a8f5a",
      big: true,
      arc: { sx, sy, tx: aim.x, ty: aim.y, t: 0, dur, h: 230, warn: true, size: 9, cluster: 0, tank: true, rot: Math.random() * TAU },
    });
    e.turret = a;
    this.sfx.shoot("heavy", this.volAt(sx, sy) * 0.8);
    this.sfx.clang(this.volAt(sx, sy) * 0.5);
  }

  // танкетка приземлилась: маленький быстрый лёгкий танк, без денег за убийство
  private landTankette(b: Bullet) {
    const arc = b.arc;
    if (!arc) return;
    let x = arc.tx;
    let y = arc.ty;
    for (let i = 0; i < 16; i++) {
      const blocked = this.map.obstacles.some((o) => !o.destroyed && x > o.x - 16 && x < o.x + o.w + 16 && y > o.y - 16 && y < o.y + o.h + 16);
      if (!blocked) break;
      x = clamp(arc.tx + (Math.random() - 0.5) * 50 * (i + 1), 50, this.map.w - 50);
      y = clamp(arc.ty + (Math.random() - 0.5) * 50 * (i + 1), 50, this.map.h - 50);
    }
    const t = this.makeEnemy("light", x, y);
    t.mini = true;
    t.zowner = b.owner;
    t.hp = t.maxHp = Math.round(t.maxHp * 0.45);
    t.radius = 14;
    t.speedFwd = 240;
    t.dmg *= 0.6;
    t.score = 40;
    t.label = "Танкетка";
    t.hull = Math.atan2(this.player.y - y, this.player.x - x);
    t.turret = t.hull;
    t.reload = 0.9;
    this.enemies.push(t);
    this.puffSmoke(x, y, 6);
  }

  // кран швыряет притянутые бочки навесом в игрока, с упреждением: первая точно в точку встречи
  private throwGrab(e: Tank, sx: number, sy: number) {
    const n = e.zgrab ?? 0;
    e.zgrab = 0;
    for (let i = 0; i < n; i++) {
      const dur = 0.95;
      const aim = this.leadPlayer(dur + i * 0.15);
      const spread = i ? 70 : 0;
      const tx = clamp(aim.x + (Math.random() - 0.5) * spread, 40, this.map.w - 40);
      const ty = clamp(aim.y + (Math.random() - 0.5) * spread, 40, this.map.h - 40);
      this.bullets.push({
        x: sx,
        y: sy,
        px: sx,
        py: sy,
        vx: 0,
        vy: 0,
        dmg: e.dmg * 1.6,
        splash: 100,
        life: 3,
        hostile: true,
        owner: e,
        air: true,
        color: "#c0392b",
        big: true,
        arc: { sx, sy, tx, ty, t: -i * 0.15, dur: 0.95, h: 170, warn: true, size: 9, cluster: 0, barrel: true, rot: Math.random() * TAU },
      });
    }
    if (n) this.sfx.shoot("heavy", this.volAt(sx, sy));
  }

  // «Бетономешалка»: башенка-сопло на носу кидает ком бетона навесом в точку встречи с игроком.
  // Каждый третий выстрел — три кома поперёк курса игрока: перекрывает дорогу. Стены не мешают, ком летит поверху.
  private updateMixer(e: Tank, d: number, aimed: number) {
    const p = this.player;
    if (!p.alive || this.stealthOn || e.st.stunT > 0 || e.reload > 0 || d > e.attackRange || aimed > 0.15) return;
    e.reload = e.reloadTime + Math.random() * 0.4;
    e.zn = (e.zn ?? 0) + 1;
    const a = e.turret;
    // сопло на башенке: ось башни в 28 px перед центром по корпусу, ствол ещё 30 px
    const sx = e.x + Math.cos(e.hull) * 28 + Math.cos(a) * 30;
    const sy = e.y + Math.sin(e.hull) * 28 + Math.sin(a) * 30;
    const dur = 0.9 + d / 1400;
    const aim = this.leadPlayer(dur);
    const pts: Vec[] = [aim];
    if (e.zn % 3 === 0) {
      // поперёк курса игрока, чтобы стенки встали у него на пути
      const side = p.hull + Math.PI / 2;
      for (const s of [-1, 1]) {
        pts.push({
          x: clamp(aim.x + Math.cos(side) * 62 * s, 40, this.map.w - 40),
          y: clamp(aim.y + Math.sin(side) * 62 * s, 40, this.map.h - 40),
        });
      }
    }
    pts.forEach((q, i) => {
      this.bullets.push({
        x: sx,
        y: sy,
        px: sx,
        py: sy,
        vx: 0,
        vy: 0,
        dmg: e.dmg,
        splash: 44,
        life: 3,
        hostile: true,
        owner: e,
        air: true,
        color: "#9b9a92",
        big: true,
        arc: { sx, sy, tx: q.x, ty: q.y, t: -i * 0.08, dur, h: 150, warn: true, size: 7, cluster: 0, concrete: true },
      });
    });
    e.recoil = 5;
    this.muzzleFlash(sx, sy, a, 0.7);
    this.sfx.shoot("heavy", this.volAt(e.x, e.y) * 0.6);
  }

  // ком бетона упал: мокрая лужа на 3.5 с
  private landConcrete(x: number, y: number) {
    this.concrete.push({ x, y, r: 40, t: 0, wet: 3.5 });
    if (this.concrete.length > 24) this.concrete.shift();
    this.debris(x, y);
  }

  // мокрый бетон замедляет игрока; застыв, лужа становится стенкой на 9 с.
  // Если игрок стоит в луже, когда она схватывается, он застревает на 0.8 с, а стенки не будет.
  private updateConcrete(dt: number) {
    const p = this.player;
    this.wetT = 0;
    if (this.rootT > 0) this.rootT = Math.max(0, this.rootT - dt);
    for (const c of this.concrete) {
      c.t += dt;
      const inside = p.alive && dist(c.x, c.y, p.x, p.y) < c.r + p.radius * 0.3;
      if (inside && !this.gliding()) this.wetT = 1;
      if (c.t < c.wet) continue;
      const half = c.r * 0.8;
      const hits = (t: Tank) => Math.abs(t.x - c.x) < half + t.radius && Math.abs(t.y - c.y) < half + t.radius;
      if (p.alive && hits(p)) {
        if (inside && !this.gliding()) {
          this.rootT = 0.8;
          this.texts.push({ x: p.x, y: p.y - 40, text: t("ЗАСТРЯЛ!"), color: "#c9c6b8", life: 0.9, maxLife: 0.9, size: 14 });
        }
      } else if (!this.enemies.some((e) => e.alive && !isAir(e) && hits(e))) {
        const w = half * 2;
        this.map.obstacles.push({
          x: clamp(c.x - half, 20, this.map.w - 20 - w),
          y: clamp(c.y - half, 20, this.map.h - 20 - w),
          w,
          h: w,
          kind: "crate",
          hp: 110,
          maxHp: 110,
          destroyed: false,
          shade: Math.random(),
          cast: 9,
        });
        this.sfx.clang(this.volAt(c.x, c.y) * 0.4);
      }
      this.puffSmoke(c.x, c.y, 3);
    }
    this.concrete = this.concrete.filter((c) => c.t < c.wet);
    // застывшие стенки крошатся по таймеру; разбитые и рассыпавшиеся убираем с карты
    let gone = false;
    for (const o of this.map.obstacles) {
      if (o.cast === undefined || o.destroyed) continue;
      o.cast -= dt;
      if (o.cast <= 0) {
        o.destroyed = true;
        this.debris(o.x + o.w / 2, o.y + o.h / 2);
      }
    }
    for (const o of this.map.obstacles) if (o.cast !== undefined && o.destroyed) gone = true;
    if (gone) this.map.obstacles = this.map.obstacles.filter((o) => o.cast === undefined || !o.destroyed);
  }

  // «Факел»: вблизи жжёт конусом, тик раз в 0.2 с, попадание поджигает
  private flamerFire(e: Tank, d: number, aimed: number, dt: number) {
    const p = this.player;
    if (d > e.attackRange + p.radius || aimed > 0.35) return;
    if (!this.hasLineOfSight(e.x, e.y, p.x, p.y)) return;
    const a = e.turret;
    const sx = e.x + Math.cos(a) * (e.radius + 12);
    const sy = e.y + Math.sin(a) * (e.radius + 12);
    // струя нового огнемёта: упирается в игрока, если он в конусе (LOS уже проверен)
    const toP = Math.atan2(p.y - sy, p.x - sx);
    const hitD = Math.abs(angDiff(a, toP)) <= 0.4 ? Math.min(dist(sx, sy, p.x, p.y), e.attackRange) : 0;
    this.fx.flame(sx, sy, a, 0.25, e.attackRange, 0, hitD, dt);
    if (e.reload > 0) return;
    e.reload = e.reloadTime;
    this.sfx.shoot("flame", this.volAt(e.x, e.y) * 0.8);
    // во время рывка струя не достаёт
    if (this.dashT > 0) return;
    if (Math.abs(angDiff(a, Math.atan2(p.y - sy, p.x - sx))) > 0.4) return;
    this.damagePlayer(e.dmg, e);
    this.burnPlayer(e.dmg * 1.5);
  }

  // горение игрока: 2 с после струи «Факела», урон раз в 0.5 с
  private pBurnT = 0;
  private pBurnDps = 0;
  private pBurnTick = 0;

  private burnPlayer(dps: number) {
    this.pBurnT = 2;
    this.pBurnDps = Math.max(this.pBurnDps, dps);
  }

  private updatePlayerBurn(dt: number) {
    if (this.pBurnT <= 0) return;
    const p = this.player;
    this.pBurnT -= dt;
    this.pBurnTick -= dt;
    this.fx.burnOn(p.x, p.y, dt);
    if (this.pBurnTick <= 0) {
      this.pBurnTick = 0.5;
      this.damagePlayer(this.pBurnDps * 0.5, null, true);
    }
    if (this.pBurnT <= 0) this.pBurnDps = 0;
  }

  // «Тягач»: встаёт за самым раненым союзником со стороны от игрока и чинит лучом;
  // если чинить некого, держится подальше от игрока
  private updateMedic(e: Tank, d: number, dt: number): { x: number; y: number; throttle: number } {
    const p = this.player;
    let best: Tank | null = null;
    let bestK = 0.98;
    for (const o of this.enemies) {
      if (!o.alive || o === e || o.kind === "boss" || isAir(o) || o.kind === "super" || o.kind === "car" || o.kind === "mole" || o.kind === "moloh" || o.kind === "ship") continue;
      const k = o.hp / o.maxHp;
      if (k < bestK && dist(o.x, o.y, e.x, e.y) < 900) {
        bestK = k;
        best = o;
      }
    }
    e.heal = null;
    // вплотную к игроку чинить некогда: отъезжает
    if (d < 230 || !best) {
      if (d < e.keepDist) {
        const a = Math.atan2(e.y - p.y, e.x - p.x);
        return { x: e.x + Math.cos(a) * 200, y: e.y + Math.sin(a) * 200, throttle: 0.95 };
      }
      if (!best) return { x: e.wander.x, y: e.wander.y, throttle: 0.5 };
    }
    if (
      dist(e.x, e.y, best.x, best.y) < e.attackRange &&
      e.st.stunT <= 0 &&
      this.hasLineOfSight(e.x, e.y, best.x, best.y)
    ) {
      e.heal = best;
      best.hp = Math.min(best.maxHp, best.hp + best.maxHp * MEDIC_HEAL * dt);
      if (Math.random() < 6 * dt) this.sparks(best.x, best.y, 1, "#8ee6a1");
    }
    const a = Math.atan2(best.y - p.y, best.x - p.x);
    const gx = best.x + Math.cos(a) * 150;
    const gy = best.y + Math.sin(a) * 150;
    return { x: gx, y: gy, throttle: dist(e.x, e.y, gx, gy) > 60 ? 0.9 : 0 };
  }

  // щит «Заслона»: после пробития 4 с перезарядки, без попаданий 2.5 с восстанавливается
  private updateGuardShield(e: Tank, dt: number) {
    if (e.shieldHitT! > 0) e.shieldHitT! -= dt;
    e.shieldIdle! += dt;
    if (e.shieldCd! > 0) {
      e.shieldCd! -= dt;
      if (e.shieldCd! <= 0) {
        e.shieldHp = e.shieldMax;
        this.fx.shock(e.x, e.y, GUARD_R, "#8fd3ff", 0.3);
      }
    } else if (e.shieldIdle! > 2.5 && e.shieldHp! < e.shieldMax!) {
      e.shieldHp = Math.min(e.shieldMax!, e.shieldHp! + e.shieldMax! * 0.15 * dt);
    }
  }

  // щит принимает удар, если источник перед башней; оглушённый «Заслон» без щита
  private guardAbsorb(e: Tank, sx: number, sy: number, dmg: number): boolean {
    if (!e.alive || e.shieldHp! <= 0 || e.st.stunT > 0) return false;
    if (Math.abs(angDiff(e.turret, Math.atan2(sy - e.y, sx - e.x))) > GUARD_ARC) return false;
    e.shieldHp! -= dmg;
    e.shieldHitT = 0.2;
    e.shieldIdle = 0;
    if (e.shieldHp! <= 0) {
      e.shieldHp = 0;
      e.shieldCd = 4;
      this.fx.shock(e.x, e.y, GUARD_R + 20, "#8fd3ff", 0.35);
      this.sparks(e.x + Math.cos(e.turret) * GUARD_R * 0.7, e.y + Math.sin(e.turret) * GUARD_R * 0.7, 10, "#bfe9ff");
      this.texts.push({ x: e.x, y: e.y - e.radius - 10, text: t("ЩИТ ПРОБИТ"), color: "#8fd3ff", life: 0.9, maxLife: 0.9, size: 12 });
    }
    return true;
  }

  // снаряд игрока гаснет о щит, даже если летел в того, кто прячется за «Заслоном»
  private guardBlock(b: Bullet): boolean {
    for (const e of this.enemies) {
      if (e.kind !== "guard" || !e.alive || e.shieldHp! <= 0) continue;
      const d = dist(b.x, b.y, e.x, e.y);
      if (d > GUARD_R) continue;
      if (b.vx * (e.x - b.x) + b.vy * (e.y - b.y) <= 0) continue;
      if (!this.guardAbsorb(e, b.x, b.y, b.dmg * this.kineticMul(b.travel ?? 0))) continue;
      this.sparks(b.x, b.y, 4, "#bfe9ff");
      return true;
    }
    return false;
  }

  // бак «Факела»: взрыв по соседям и по самому огнемётчику, всех поджигает
  private blowFuelTank(e: Tank) {
    const bx = e.x - Math.cos(e.hull) * e.radius * 0.8;
    const by = e.y - Math.sin(e.hull) * e.radius * 0.8;
    const dmg = e.maxHp * 0.6;
    this.explosionVisual(bx, by, FUEL_TANK_R, true);
    this.sfx.explosion(true, this.volAt(bx, by));
    this.shake += 5;
    this.texts.push({ x: bx, y: by - 30, text: t("БАК!"), color: "#ff9a3a", life: 0.9, maxLife: 0.9, size: 14 });
    for (const o of this.enemies) {
      if (!o.alive || isAir(o) || dist(o.x, o.y, bx, by) > FUEL_TANK_R + o.radius) continue;
      this.damageEnemy(o, dmg, true);
      if (o.alive) this.applyBurn(o, dmg * 0.1);
    }
  }

  private fireBurstShot(e: Tank) {
    const mg = e.burstKind === "mg";
    const isSuper = e.kind === "super";
    const isHeli = e.kind === "heli";
    // у супертяжа очереди ведёт кормовая башня, у остальных — основная
    const ta = isSuper ? e.turret2 : e.turret;
    // «Счетверёнка» поливает с разлётом, «Спарка» бьёт кучно
    const spread = e.kind === "quad" ? 0.26 : e.kind === "twin" ? 0.04 : mg ? 0.12 : 0.09;
    const a = ta + (Math.random() - 0.5) * (spread + this.steamSpread(e));
    let mx = e.x + Math.cos(a) * (e.radius + 14);
    let my = e.y + Math.sin(a) * (e.radius + 14);
    const port = PORT_MUZZLE[e.kind];
    if (port) {
      // стволы портовых машин: ось башни, длина ствола, сдвиги стволов поперёк; стреляют по очереди
      const off = port.off[e.burst % port.off.length];
      const px = e.x + Math.cos(e.hull) * port.pivot;
      const py = e.y + Math.sin(e.hull) * port.pivot;
      mx = px + Math.cos(ta) * port.len - Math.sin(ta) * off;
      my = py + Math.sin(ta) * port.len + Math.cos(ta) * off;
    }
    if (mg) {
      const speed = isHeli
        ? ENEMY_STATS.heli.mgSpeed
        : isSuper
          ? ENEMY_STATS.super.mgSpeed
          : e.bulletSpeed;
      const dmg = isHeli
        ? ENEMY_STATS.heli.mgDmg * Math.min(1, e.dmg / ENEMY_STATS.heli.dmg)
        : isSuper
          ? ENEMY_STATS.super.mgDmg
          : e.dmg;
      this.bullets.push({
        x: mx,
        y: my,
        px: mx,
        py: my,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        dmg,
        splash: 0,
        life: isHeli ? 0.5 : isSuper ? 0.68 : 0.62,
        hostile: true,
        owner: e,
        air: isHeli,
        color: "#ffe9a0",
        big: false,
      });
      if (port) e.recoil = 3;
      this.muzzleFlash(mx, my, a, e.kind === "autocannon" ? 0.6 : 0.4, "mg");
      this.sfx.shoot("mg", this.volAt(e.x, e.y) * 0.7);
    } else if (e.burstKind === "shell") {
      // фугас «Спарки»: наземный, рвётся о стены и укрытия
      this.bullets.push({
        x: mx,
        y: my,
        px: mx,
        py: my,
        vx: Math.cos(a) * e.bulletSpeed,
        vy: Math.sin(a) * e.bulletSpeed,
        dmg: e.dmg,
        splash: e.splash,
        life: 2.2,
        hostile: true,
        owner: e,
        air: false,
        color: "#ff5566",
        big: true,
      });
      e.recoil = 8;
      this.muzzleFlash(mx, my, a, 1);
      this.sfx.shoot("heavy", this.volAt(e.x, e.y) * 0.8);
    } else {
      this.bullets.push({
        x: mx,
        y: my,
        px: mx,
        py: my,
        vx: Math.cos(a) * e.bulletSpeed,
        vy: Math.sin(a) * e.bulletSpeed,
        dmg: e.dmg,
        splash: e.splash,
        life: 2.4,
        hostile: true,
        owner: e,
        air: true,
        color: "#ff8a5c",
        big: true,
      });
      this.muzzleFlash(mx, my, a, 0.8);
      this.sfx.shoot("heavy", this.volAt(e.x, e.y) * 0.8);
      this.shake += 1.2;
    }
    e.burst--;
    e.burstT = e.burstInterval;
  }

  // ---------- босс-супертяжёлый ----------

  private updateSuperBoss(e: Tank, p: Tank, d: number, dt: number) {
    const s = ENEMY_STATS.super;
    // фугасная мортира: зона ведёт игрока → замирает → навесной выстрел
    if (e.mortarPhase === "idle") {
      if (p.alive && !this.stealthOn && e.reload <= 0 && d < e.attackRange) {
        e.mortarPhase = "track";
        e.mortarT = 1.5;
        e.mortarAim = { x: p.x, y: p.y };
      }
    }
    if (e.mortarPhase === "track") {
      if (p.alive && e.mortarAim) {
        e.mortarAim.x = p.x;
        e.mortarAim.y = p.y;
      }
      e.mortarT -= dt;
      if (e.mortarT <= 0) {
        if (p.alive && e.mortarAim) {
          // пушка замирает: зона больше не сопровождает игрока
          e.mortarPhase = "lock";
          e.mortarT = 0.7;
        } else {
          e.mortarPhase = "idle";
          e.mortarAim = null;
          e.reload = 1.5;
        }
      }
    } else if (e.mortarPhase === "lock") {
      e.mortarT -= dt;
      if (e.mortarT <= 0) {
        if (e.mortarAim) this.fireMortar(e, e.mortarAim.x, e.mortarAim.y);
        e.mortarPhase = "idle";
        e.mortarAim = null;
        e.reload = e.reloadTime;
      }
    }

    // кормовой пулемёт — только задняя полусфера (сектор ~80°)
    const toP = Math.atan2(p.y - e.y, p.x - e.x);
    const rearBase = e.hull + Math.PI;
    const rearOk =
      p.alive && !this.stealthOn && Math.abs(angDiff(rearBase, toP)) < 0.7 && d < s.mgRange;
    const des2 = rearOk ? toP : rearBase;
    e.turret2 += clamp(angDiff(e.turret2, des2), -3.0 * dt, 3.0 * dt);
    if (
      rearOk &&
      e.reload2 <= 0 &&
      e.burst <= 0 &&
      Math.abs(angDiff(des2, e.turret2)) < 0.25
    ) {
      e.burst = s.mgBurstCount;
      e.burstKind = "mg";
      e.burstT = 0;
      e.reload2 = 1.6;
    }
  }

  // навесной снаряд мортиры: летит по дуге в зафиксированную зону
  private fireMortar(e: Tank, tx: number, ty: number) {
    const a = Math.atan2(ty - e.y, tx - e.x);
    const mx = e.x + Math.cos(a) * e.radius * 0.45;
    const my = e.y + Math.sin(a) * e.radius * 0.45;
    this.bullets.push({
      x: mx,
      y: my,
      px: mx,
      py: my,
      vx: 0,
      vy: 0,
      dmg: e.dmg,
      splash: e.splash,
      life: 1.2,
      hostile: true,
      owner: e,
      air: true,
      color: "#ff9a5c",
      big: true,
      arc: { sx: mx, sy: my, tx, ty, t: 0, dur: 1.0, h: 150 },
    });
    this.muzzleFlash(mx, my, a, 1.4);
    this.sfx.shoot("heavy", this.volAt(e.x, e.y));
    this.shake += 3;
    e.recoil = 10;
  }

  private steer(e: Tank, desired: number): number {
    const look = 95;
    const blocked = (a: number) =>
      this.moveBlocked(
        e.x,
        e.y,
        e.x + Math.cos(a) * look,
        e.y + Math.sin(a) * look,
      );
    if (!blocked(desired)) return desired;
    if (!blocked(desired + 0.85)) return desired + 0.85;
    if (!blocked(desired - 0.85)) return desired - 0.85;
    return desired + Math.PI * 0.55 * (e.strafe || 1);
  }

  // ---------- большой босс локации ----------

  // точка модели босса (в её единицах) в мире
  private bossPoint(e: Tank, lx: number, ly: number): Vec {
    const c = Math.cos(e.hull);
    const s = Math.sin(e.hull);
    const x = lx * BOSS_SCALE;
    const y = ly * BOSS_SCALE;
    return { x: e.x + c * x - s * y, y: e.y + s * x + c * y };
  }

  private startBossFight() {
    const p = this.player;
    // игрок уходит в дальний угол: босс проломит верхнюю стену посередине
    p.x = this.map.playerStart.x;
    p.y = this.map.playerStart.y;
    p.speed = 0;
    p.hull = -Math.PI / 2;
    this.puffSmoke(p.x, p.y, 6);
    this.bullets = [];
    this.spawnQueue = [];
    this.waveState = "active";
    this.mouse.down = false;
    this.dashT = 0;
    this.refreshSupplies();
    this.emergencyLeft = this.hullLevel("emergency") >= 3 ? 2 : 1;
    const e = this.makeEnemy("boss", this.map.w / 2, -420);
    e.hull = Math.PI / 2;
    e.turret = Math.PI / 2;
    this.enemies.push(e);
    const cx = this.map.w / 2;
    const cracks: Vec[][] = [];
    for (let i = 0; i < 10; i++) {
      let x = cx + (Math.random() - 0.5) * 140;
      let y = 6 + Math.random() * 16;
      // трещины расходятся по стене в обе стороны, пара уходит в землю
      let a = i >= 8 ? Math.PI / 2 : (i % 2 ? 0 : Math.PI) + (Math.random() - 0.5) * 0.9;
      const line: Vec[] = [{ x, y }];
      const n = 6 + Math.floor(Math.random() * 5);
      for (let k = 0; k < n; k++) {
        a += (Math.random() - 0.5) * 0.9;
        const len = 16 + Math.random() * 20;
        x += Math.cos(a) * len;
        y = clamp(y + Math.sin(a) * len, 2, 90);
        line.push({ x, y });
      }
      cracks.push(line);
    }
    this.boss = {
      tank: e,
      name: "ЦИТАДЕЛЬ",
      sub: "хозяин первого рубежа",
      intro: 0,
      cracks,
      phase: 1,
      atk: "none",
      last: "none",
      atkT: 0,
      atkN: 0,
      pts: [],
      cd: 1.2,
      spin: 0,
      spinV: 1,
      heat: 0,
      mgA: [e.hull, e.hull],
      mgCd: [1, 1.4],
      mgBurst: [0, 0],
      mgT: [0, 0],
      wall: null,
      contactCd: 0,
      deathT: 0,
      deathX: 0,
      deathY: 0,
    };
    this.sfx.explosion(true, 0.3);
    if (this.pit()) this.sfx.siren();
    this.emitHud();
  }

  // «Цитадель» таранит ворота изнутри, вышибает их и выезжает; створки летят на поле
  private updateGate(t0: number, t: number, e: Tank) {
    const s = this.pit();
    if (!s?.boss) return;
    const cx = this.map.w / 2;
    const at = (k: number) => t0 < k && t >= k;
    s.boss.t = t < BOSS_INTRO ? t : 0;
    s.boss.at = { x: e.x, y: clamp(e.y, PIT.top, this.map.h) };
    for (const k of RAMS) {
      if (!at(k)) continue;
      this.sfx.explosion(k > 1.6, 0.3 + k * 0.2);
      this.sfx.clang(0.5 + k * 0.15);
      this.shake += 5 + k * 3;
      this.sparks(cx, PIT.top - 20, 6 + k * 5, "#ffb35c");
      for (const d of [-190, -60, 70, 200]) this.fx.puff(cx + d, PIT.top + 4, 2, 10, "#8b8472");
    }
    if (at(BOSS_BREACH)) {
      for (const o of this.map.obstacles) if (o.look === "titan") o.destroyed = true;
      breakGate(s);
    }
    if (at(BOSS_BREACH + LEAF_FLY)) {
      dropLeaves(s, this.sceneEv);
      this.sfx.clang(1);
      this.sfx.explosion(true, 0.6);
      this.shake += 14;
      for (const m of [-1, 1]) for (let i = 0; i < 7; i++) this.fx.puff(cx + m * 400 + (Math.random() - 0.5) * 280, 290 + (Math.random() - 0.5) * 170, 2, 14, "#8b8472");
    }
  }

  // катсцена: взрывы за стеной, трещины, пролом, выезд, имя внизу
  private updateBossIntro(dt: number) {
    const b = this.boss;
    if (!b) return;
    const e = b.tank;
    const p = this.player;
    const t0 = b.intro;
    b.intro += dt;
    const t = b.intro;
    const cx = this.map.w / 2;
    this.updateGate(t0, t, e);
    if (t < BOSS_BREACH && this.pit()) {
      e.speed = 0;
    } else if (t < BOSS_BREACH) {
      // взрывы всё ближе и громче, со стены сыплется пыль
      if (Math.random() < dt * (1.2 + t * 1.6)) {
        this.sfx.explosion(t > 1.6, 0.25 + t * 0.2);
        this.shake += 3 + t * 2.5;
        this.puffSmoke(cx + (Math.random() - 0.5) * 420, 34 + Math.random() * 20, 2);
      }
    } else if (t0 < BOSS_BREACH) {
      // пролом: гигантский взрыв, куски стены летят на арену
      for (let i = 0; i < 8; i++) {
        this.explosionVisual(cx + (Math.random() - 0.5) * 460, 10 + Math.random() * 80, 80 + Math.random() * 70, true);
      }
      for (let i = 0; i < 6; i++) this.debris(cx + (Math.random() - 0.5) * 400, 30 + Math.random() * 60);
      this.fx.shock(cx, 20, 420, "#ffb35c", 0.6);
      this.sfx.explosion(true, 1);
      this.shake += 30;
      // в арене-комнате пролом настоящий: верхняя стена посередине исчезает, позже это выход с этажа
      if (this.roomMode()) {
        const l = cx - BOSS_BREACH_HALF;
        const r = cx + BOSS_BREACH_HALF;
        for (const o of this.map.obstacles) {
          if (o.destroyed || o.y > 40 || o.y + o.h > 60 || o.x >= r || o.x + o.w <= l) continue;
          // куски стены по краям пролома остаются
          if (o.x < l) o.w = l - o.x;
          else if (o.x + o.w > r) {
            o.w = o.x + o.w - r;
            o.x = r;
          } else o.destroyed = true;
        }
        this.buildNav();
      }
    }
    const stop = Math.max(BOSS_STOP_Y, this.field().t + this.bossMargin(e));
    if (t > BOSS_BREACH + 0.15 && e.y < stop) {
      // выезд: пыль из-под гусениц, давит всё на пути
      e.speed = 240;
      e.y = Math.min(stop, e.y + e.speed * dt);
      e.treadPhase += e.speed * dt;
      this.shake = Math.max(this.shake, 4);
      if (Math.random() < dt * 10) {
        this.puffSmoke(e.x + (Math.random() - 0.5) * e.radius * 1.6, e.y - e.radius * 0.9, 2);
      }
      this.bossCrush(e);
      this.bossTracks(e, dt);
    } else e.speed = 0;
    if (t0 < 4.4 && t >= 4.4) this.sfx.horn();
    if (t > 5) {
      const a = Math.atan2(p.y - e.y, p.x - e.x);
      e.turret += clamp(angDiff(e.turret, a), -1.2 * dt, 1.2 * dt);
    }
    b.spin += b.spinV * dt;
  }

  private updateBoss(e: Tank, dt: number) {
    const b = this.boss;
    if (!b) return;
    const p = this.player;
    b.intro += dt;
    if (e.recoil > 0) e.recoil = Math.max(0, e.recoil - 4 * dt);
    if (e.hitFlash > 0) e.hitFlash -= dt;
    b.contactCd -= dt;
    if (b.phase === 1 && e.hp < e.maxHp * 0.5) {
      b.phase = 2;
      this.showBanner(t("{name} В ЯРОСТИ", { name: t(b.name) }), t("огонь чаще, ход быстрее"));
      for (let i = 0; i < 4; i++) {
        this.explosionVisual(e.x + (Math.random() - 0.5) * e.radius, e.y + (Math.random() - 0.5) * e.radius, 70, true);
      }
      this.sfx.explosion(true, 1);
      this.shake += 18;
      b.cd = Math.min(b.cd, 0.6);
    }
    const rage = b.phase === 2;
    const stunned = e.st.stunT > 0;
    const toP = Math.atan2(p.y - e.y, p.x - e.x);

    // прёт прямо на игрока и давит укрытия; на очереди сбавляет ход
    if (!stunned && p.alive) {
      const turn = e.hullRot * (rage ? 1.25 : 1) * (e.st.oilT > 0 ? 0.45 : 1);
      e.hull += clamp(angDiff(e.hull, toP), -turn * dt, turn * dt);
      let thr = Math.abs(angDiff(e.hull, toP)) > 1.2 ? 0.3 : 1;
      if (b.atk === "gatling") thr *= 0.5;
      const target = e.speedFwd * (rage ? 1.3 : 1) * thr * this.slowMul(e);
      e.speed += clamp(target - e.speed, -120 * dt, 120 * dt);
    } else e.speed += clamp(-e.speed, -200 * dt, 200 * dt);
    e.x += Math.cos(e.hull) * e.speed * dt;
    e.y += Math.sin(e.hull) * e.speed * dt;
    e.treadPhase += e.speed * dt;
    const m = this.bossMargin(e);
    const f = this.field();
    e.x = clamp(e.x, f.l + m, f.r - m);
    e.y = clamp(e.y, f.t + m, f.b - m);
    this.bossCrush(e);
    this.bossTracks(e, dt);

    // отвал сбивает игрока
    if (p.alive) {
      const dd = dist(e.x, e.y, p.x, p.y);
      const min = e.radius + p.radius;
      if (dd > 0 && dd < min) {
        p.x += ((p.x - e.x) / dd) * (min - dd);
        p.y += ((p.y - e.y) / dd) * (min - dd);
        this.collideTank(p);
        if (b.contactCd <= 0 && Math.abs(e.speed) > 10) {
          this.damagePlayer(e.dmg * 0.8, e);
          b.contactCd = 0.9;
          this.shake += 6;
          this.sfx.clang(1);
        }
      }
    }

    // блок стволов: раскрутка и нагрев; на очереди башня ведёт медленно
    const firing = b.atk === "gatling" && b.atkT > 0.9;
    const tr = firing ? (rage ? 0.95 : 0.7) : e.turretRot;
    if (!stunned) e.turret += clamp(angDiff(e.turret, toP), -tr * dt, tr * dt);
    const spinning = b.atk === "gatling";
    b.spinV += clamp((spinning ? 22 : 1.2) - b.spinV, -10 * dt, 14 * dt);
    b.spin += b.spinV * dt;
    b.heat = clamp(b.heat + (spinning ? 0.9 : -0.35) * dt, 0, 1);

    this.updateBossMg(e, b, dt, stunned, rage);
    if (!stunned && p.alive) {
      if (b.atk === "none") {
        b.cd -= dt;
        if (b.cd <= 0 && !this.stealthOn) this.bossPick(b);
      } else this.bossAttack(e, b, dt, rage);
    }

    // подбитый дымит, в ярости ещё и искрит
    if (rage || e.hp / e.maxHp < 0.7) {
      e.smokeT -= dt;
      if (e.smokeT <= 0) {
        e.smokeT = rage ? 0.07 : 0.18;
        const q = this.bossPoint(e, (Math.random() - 0.5) * 150, (Math.random() - 0.5) * 100);
        this.puffSmoke(q.x, q.y, 1);
        if (rage && Math.random() < 0.3) this.sparks(q.x, q.y, 3, "#ffb35c");
      }
    }
  }

  // угловые пулемёты: короткие очереди, если игрок прижался к борту
  private updateBossMg(e: Tank, b: BossFight, dt: number, stunned: boolean, rage: boolean) {
    const p = this.player;
    const s = ENEMY_STATS.boss;
    for (let i = 0; i < 2; i++) {
      const q = this.bossPoint(e, BOSS_MG.x, i ? BOSS_MG.y : -BOSS_MG.y);
      const a = Math.atan2(p.y - q.y, p.x - q.x);
      const near = p.alive && !this.stealthOn && !stunned && dist(q.x, q.y, p.x, p.y) < s.mgRange;
      const rest = e.hull + Math.PI + (i ? 0.9 : -0.9);
      b.mgA[i] += clamp(angDiff(b.mgA[i], near ? a : rest), -3.2 * dt, 3.2 * dt);
      b.mgCd[i] -= dt;
      if (near && b.mgBurst[i] <= 0 && b.mgCd[i] <= 0 && Math.abs(angDiff(b.mgA[i], a)) < 0.25) {
        b.mgBurst[i] = s.mgBurstCount;
        b.mgT[i] = 0;
        b.mgCd[i] = rage ? 1.1 : 1.6;
      }
      if (b.mgBurst[i] > 0) {
        b.mgT[i] -= dt;
        if (b.mgT[i] <= 0) {
          const sa = b.mgA[i] + (Math.random() - 0.5) * 0.12;
          const len = 24 * BOSS_SCALE;
          const mx = q.x + Math.cos(sa) * len;
          const my = q.y + Math.sin(sa) * len;
          this.bossShot(e, mx, my, sa, s.mgSpeed, e.dmg * 0.12, false, "#ffe9a0", 0.75);
          this.muzzleFlash(mx, my, sa, 0.5, "mg");
          this.sfx.shoot("mg", this.volAt(q.x, q.y) * 0.7);
          b.mgBurst[i]--;
          b.mgT[i] = s.mgInterval;
        }
      }
    }
  }

  private bossShot(e: Tank, x: number, y: number, a: number, speed: number, dmg: number, big: boolean, color: string, life: number, size?: number) {
    this.bullets.push({
      x,
      y,
      px: x,
      py: y,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      dmg,
      splash: 0,
      life,
      hostile: true,
      owner: e,
      air: false,
      color,
      big,
      size,
    });
  }

  // навесной снаряд из блока стволов: красный круг на месте падения
  private bossMortar(e: Tank, tx: number, ty: number, dur: number, splash: number, dmg: number, size: number, cluster = 0) {
    const pv = this.bossPoint(e, BOSS_PIVOT, 0);
    const a = e.turret;
    const len = BOSS_MUZZLE * BOSS_SCALE * 0.8;
    const mx = pv.x + Math.cos(a) * len;
    const my = pv.y + Math.sin(a) * len;
    const f = this.field();
    tx = clamp(tx, f.l + 40, f.r - 40);
    ty = clamp(ty, f.t + 40, f.b - 40);
    this.bullets.push({
      x: mx,
      y: my,
      px: mx,
      py: my,
      vx: 0,
      vy: 0,
      dmg,
      splash,
      life: dur + 1,
      hostile: true,
      owner: e,
      air: true,
      color: "#ff9a5c",
      big: true,
      arc: { sx: mx, sy: my, tx, ty, t: 0, dur, h: 180 + dur * 120, warn: true, size, cluster },
    });
    this.muzzleFlash(mx, my, a, 1.2);
  }

  // кассета раскрывается над точкой падения: суббоеприпасы кольцом вокруг
  private clusterBurst(b: Bullet) {
    const arc = b.arc;
    if (!arc || !arc.cluster) return;
    const n = arc.cluster;
    const f = this.field();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + Math.random() * 0.4;
      const r = 120 + Math.random() * 60;
      const tx = clamp(arc.tx + Math.cos(a) * r, f.l + 40, f.r - 40);
      const ty = clamp(arc.ty + Math.sin(a) * r, f.t + 40, f.b - 40);
      this.bullets.push({
        x: arc.tx,
        y: arc.ty,
        px: arc.tx,
        py: arc.ty,
        vx: 0,
        vy: 0,
        dmg: b.dmg * 0.45,
        splash: 46,
        life: 2,
        hostile: true,
        owner: b.owner,
        air: true,
        color: "#ffb35c",
        big: true,
        arc: { sx: arc.tx, sy: arc.ty, tx, ty, t: 0, dur: 0.75 + Math.random() * 0.15, h: 110, warn: true, size: 4 },
      });
    }
  }

  private bossPick(b: BossFight) {
    const pool: BossAttack[] = ["gatling", "carpet", "wall", "chase", "cluster"];
    const opts = pool.filter((a) => a !== b.last);
    b.atk = opts[Math.floor(Math.random() * opts.length)];
    b.atkT = 0;
    b.atkN = 0;
    b.pts = [];
    b.wall = null;
  }

  private bossAttack(e: Tank, b: BossFight, dt: number, rage: boolean) {
    const p = this.player;
    const first = b.atkT === 0;
    b.atkT += dt;
    const vol = this.volAt(e.x, e.y);
    const done = (pause: number) => {
      b.last = b.atk;
      b.atk = "none";
      b.cd = pause * (rage ? 0.6 : 1);
    };

    if (b.atk === "gatling") {
      // раскрутка 0.9 с, потом очередь веером; обгоняй поворот башни вбок
      if (first) this.sfx.railCharge(0.9, vol);
      const n = rage ? 20 : 14;
      const gap = rage ? 0.075 : 0.1;
      while (b.atkN < n && b.atkT >= 0.9 + b.atkN * gap) {
        const pv = this.bossPoint(e, BOSS_PIVOT, 0);
        const a = e.turret + (Math.random() - 0.5) * 0.08;
        const side = ((b.atkN % 4) - 1.5) * 8 * BOSS_SCALE;
        const len = BOSS_MUZZLE * BOSS_SCALE;
        const x = pv.x + Math.cos(a) * len - Math.sin(a) * side;
        const y = pv.y + Math.sin(a) * len + Math.cos(a) * side;
        // снаряд под калибр стволов
        this.bossShot(e, x, y, a, 480, e.dmg * 0.6, true, "#ff9a4a", 2.8, 11);
        this.muzzleFlash(x, y, a, 2.4);
        this.sfx.shoot("heavy", vol * 0.6);
        e.recoil = 1;
        this.shake += 0.8;
        b.atkN++;
      }
      if (b.atkN >= n) done(1.4);
    } else if (b.atk === "carpet") {
      // шахматка из красных кругов вокруг игрока, всё падает разом
      if (first) {
        const size = rage ? 5 : 4;
        const par = Math.random() < 0.5 ? 0 : 1;
        for (let i = 0; i < size; i++) {
          for (let j = 0; j < size; j++) {
            if ((i + j + par) % 2) continue;
            b.pts.push({ x: p.x + (i - (size - 1) / 2) * 120, y: p.y + (j - (size - 1) / 2) * 120 });
          }
        }
        this.sfx.shoot("heavy", vol);
        this.shake += 3;
        e.recoil = 1;
      }
      const step = 0.06;
      while (b.atkN < b.pts.length && b.atkT >= b.atkN * step) {
        const q = b.pts[b.atkN];
        this.bossMortar(e, q.x, q.y, 1.5 - b.atkN * step, 62, e.dmg * 0.8, 8);
        b.atkN++;
      }
      if (b.atkN >= b.pts.length) done(1.6);
    } else if (b.atk === "chase") {
      // снаряды подряд в текущую точку игрока: стоять нельзя
      const n = rage ? 7 : 5;
      const gap = rage ? 0.4 : 0.5;
      if (b.atkN < n && b.atkT >= b.atkN * gap) {
        this.bossMortar(e, p.x, p.y, 1.05, 66, e.dmg * 0.7, 8);
        this.sfx.shoot("heavy", vol * 0.8);
        e.recoil = 1;
        b.atkN++;
      }
      if (b.atkN >= n) done(1.3);
    } else if (b.atk === "cluster") {
      // большой медленный снаряд, над землёй раскрывается кольцом
      const n = rage ? 2 : 1;
      if (b.atkN < n && b.atkT >= b.atkN * 1.0) {
        this.bossMortar(e, p.x, p.y, 1.7, 80, e.dmg, 14, rage ? 12 : 10);
        this.sfx.shoot("heavy", vol);
        this.shake += 4;
        e.recoil = 1;
        b.atkN++;
      }
      if (b.atkN >= n) done(1.8);
    } else if (b.atk === "wall") {
      // стена разрывов катится от босса к игроку, в ней одна дыра
      if (first) {
        const dir = Math.atan2(p.y - e.y, p.x - e.x);
        const dist = Math.hypot(p.x - e.x, p.y - e.y);
        const off = e.radius + 50;
        // дыра рядом с игроком, но целиком на поле: у трибуны из неё есть куда уйти
        const f = this.field();
        const side = (Math.random() - 0.5) * 260;
        const gx = clamp(e.x + Math.cos(dir) * dist - Math.sin(dir) * side, f.l + 115, f.r - 115);
        const gy = clamp(e.y + Math.sin(dir) * dist + Math.cos(dir) * side, f.t + 115, f.b - 115);
        b.wall = {
          dir,
          gap: (gy - e.y) * Math.cos(dir) - (gx - e.x) * Math.sin(dir),
          row: 0,
          t: 0,
          x: e.x + Math.cos(dir) * off,
          y: e.y + Math.sin(dir) * off,
        };
        this.shake += 4;
      }
      const w = b.wall;
      const rows = 16;
      if (w) {
        w.t -= dt;
        if (w.t <= 0 && w.row < rows) {
          w.t = rage ? 0.2 : 0.26;
          const cx = w.x + Math.cos(w.dir) * w.row * 75;
          const cy = w.y + Math.sin(w.dir) * w.row * 75;
          const nx = -Math.sin(w.dir);
          const ny = Math.cos(w.dir);
          const half = rage ? 95 : 115;
          const f = this.field();
          let loud = true;
          for (let s = -1000; s <= 1000; s += 72) {
            if (Math.abs(s - w.gap) < half) continue;
            const x = cx + nx * s;
            const y = cy + ny * s;
            if (x < f.l + 30 || y < f.t + 30 || x > f.r - 30 || y > f.b - 30) continue;
            this.blasts.push({ x, y, r: 46, t: 0, delay: 0.6, dmg: e.dmg * 0.45, loud });
            loud = false;
          }
          w.row++;
        }
      }
      if (!w || w.row >= rows) done(1.4);
    }
  }

  // наземные разрывы огненного вала: сначала круг, потом взрыв
  private updateBlasts(dt: number) {
    // цепная реакция бочек и баллонов: не больше трёх взрывов за кадр
    if (this.pendingBlasts.length) {
      const queue = this.pendingBlasts;
      this.pendingBlasts = [];
      const later: typeof queue = [];
      let fired = 0;
      for (const q of queue) {
        q.t -= dt;
        if (q.t > 0 || fired >= 3) later.push(q);
        else {
          fired++;
          this.obstacleBlast(q.kind, q.x, q.y);
        }
      }
      // взрывы выше могли добавить новые записи в this.pendingBlasts
      this.pendingBlasts = later.concat(this.pendingBlasts);
    }
    if (!this.blasts.length) return;
    const owner = this.boss?.tank;
    const keep: GroundBlast[] = [];
    let boom = false;
    for (const g of this.blasts) {
      g.t += dt;
      if (g.t < g.delay) {
        keep.push(g);
        continue;
      }
      this.explosion(g.x, g.y, g.dmg, g.r, "enemy", { owner, quiet: !g.loud });
      boom = true;
    }
    this.blasts = keep;
    // десятки разрывов разом не должны трясти экран без меры
    if (boom) this.shake = Math.min(this.shake, 10);
  }

  // ближе к краю поля босс не подъезжает; у трибун оставляет проезд, иначе запер бы игрока у ворот или в углу
  private bossMargin(e: Tank): number {
    return this.pit() ? e.radius + this.player.radius * 2 + 6 : e.radius * 0.8;
  }

  // широкие следы на полу арены
  private bossTrail = 0;
  private bossTracks(e: Tank, dt: number) {
    const s = this.pit();
    this.bossTrail += Math.abs(e.speed) * dt;
    if (!s || this.bossTrail < 17) return;
    this.bossTrail = 0;
    printBoss(s, e.x, e.y, e.hull, TRACKS);
  }

  // босс давит всё на пути; стальной блок разлетается обломками вперёд
  private bossCrush(e: Tank) {
    for (const o of this.map.obstacles) {
      if (o.destroyed || o.look === "stand" || o.w >= this.map.w - 1 || o.h >= this.map.h - 1) continue;
      const nx = clamp(e.x, o.x, o.x + o.w);
      const ny = clamp(e.y, o.y, o.y + o.h);
      if (dist(e.x, e.y, nx, ny) > e.radius * 0.95) continue;
      const cx = o.x + o.w / 2;
      const cy = o.y + o.h / 2;
      if (o.kind === "barrel") {
        this.damageObstacle(o, 999, false);
        continue;
      }
      o.destroyed = true;
      const vol = this.volAt(cx, cy);
      if (o.look) this.collapse(o, cx, cy, false);
      else this.debris(cx, cy);
      if (o.kind !== "steel") {
        if (!o.look) this.sfx.wood(vol);
        continue;
      }
      o.crushed = !o.pipe && !o.look; // упавшая труба и постройки арены не возвращаются
      this.sparks(cx, cy, 10, "#dfe6ee");
      this.sfx.clang(vol);
      this.shake += 5;
      // шрапнель от ограждения: укрытия тают, бой всё открытее
      const n = 5 + Math.min(4, Math.floor((o.w * o.h) / 4000));
      for (let i = 0; i < n; i++) {
        const a = e.hull + (Math.random() - 0.5) * 1.1;
        this.bossShot(e, cx, cy, a, 380 + Math.random() * 160, e.dmg * 0.25, false, "#c9d2dc", 0.7);
      }
    }
  }

  private bossDown(e: Tank) {
    const b = this.boss;
    for (let i = 0; i < 5; i++) {
      this.explosionVisual(
        e.x + (Math.random() - 0.5) * e.radius * 1.4,
        e.y + (Math.random() - 0.5) * e.radius * 1.2,
        90 + Math.random() * 60,
        true,
      );
    }
    this.sfx.explosion(true, 1);
    this.shake += 24;
    this.blasts = [];
    this.bullets = this.bullets.filter((x) => !x.hostile);
    for (let i = 0; i < 4; i++) this.pickups.push({ x: e.x + (i - 1.5) * 40, y: e.y + 70, t: 0 });

    if (b) {
      b.deathT = 2.4;
      b.deathX = e.x;
      b.deathY = e.y;
      b.atk = "none";
    }
  }

  // остов горит и рвётся, потом последний взрыв; только тогда волна зачищена
  private updateBossDeath(dt: number) {
    const b = this.boss;
    if (!b || b.tank.alive) return;
    b.deathT -= dt;
    if (Math.random() < dt * 9) {
      this.explosionVisual(b.deathX + (Math.random() - 0.5) * 360, b.deathY + (Math.random() - 0.5) * 280, 50 + Math.random() * 70, true);
      this.sfx.explosion(Math.random() < 0.4, this.volAt(b.deathX, b.deathY) * 0.7);
      this.shake += 3;
    }
    if (b.deathT <= 0) {
      this.explosionVisual(b.deathX, b.deathY, 220, true);
      this.sfx.explosion(true, 1);
      this.shake += 30;
      const s = this.pit();
      if (s) bossRemains(s, b.deathX, b.deathY, b.tank.hull);
      else this.decals.push({ x: b.deathX, y: b.deathY, r: 300, a: 0.5 });
      this.boss = null;
    }
  }

  // ---------- финальный босс Промзоны «Молох» ----------

  private startMoloh() {
    const p = this.player;
    const cy = this.map.rail ? this.map.rail.y : this.map.h / 2;
    // поезд не застывает на рельсах во время боя: уводим его в ожидание
    this.initZone();
    this.bullets = [];
    this.spawnQueue = [];
    this.armored = null;
    this.mole = null;
    this.waveState = "active";
    this.mouse.down = false;
    this.dashT = 0;
    this.refreshSupplies();
    this.emergencyLeft = this.hullLevel("emergency") >= 3 ? 2 : 1;
    // стена въедет справа: игрок не должен оказаться под катками
    if (p.x > this.map.w - 900) {
      p.x = this.map.w - 900;
      this.puffSmoke(p.x, p.y, 6);
    }
    p.speed = 0;
    const w = this.shownWave();
    const hp = Math.round(ENEMY_STATS.moloh.hp * (1 + (w - 1) * 0.16));
    const m: MolohFight = {
      stage: "intro",
      t: 0,
      hp,
      maxHp: hp,
      armor: ENEMY_STATS.moloh.armor + Math.floor(w / 5),
      dmg: ENEMY_STATS.moloh.dmg * Math.min(2.6, 1 + (w - 1) * 0.08),
      x: this.map.w + 700,
      cy,
      rails: [cy - MOLOH_RAIL_GAP, cy, cy + MOLOH_RAIL_GAP],
      railK: 0,
      speed: 0,
      phase: 1,
      rushCd: 3.5,
      rushWarn: 0,
      rushT: 0,
      atk: "none",
      last: "none",
      atkT: 0,
      atkN: 0,
      cd: 2,
      gunA: Math.PI,
      charge: 0,
      lines: [],
      hooks: [],
      beams: [],
      sweep: null,
      openCore: 0,
      openRad: 0,
      openHatch: 0,
      weak: [],
      segs: [],
      pulseCd: 4,
      pulseCharge: 0,
      pulseR: -1,
      pulseHit: false,
      recoil: 0,
      contactCd: 0,
      hole: false,
      deathT: 0,
      smokeT: 0,
    };
    this.moloh = m;
    this.buildMolohParts(m);
    this.sfx.horn();
    this.emitHud();
  }

  // стена — цепочка невидимых целей с общим запасом брони: секции корпуса и слабые места
  // слабые места идут в списке врагов первыми: снаряд, долетевший до них, попадает в них, а не в корпус
  private buildMolohParts(m: MolohFight) {
    this.enemies = this.enemies.filter((e) => e.kind !== "moloh");
    const part = (kind: NonNullable<Tank["mpart"]>, r: number, y: number) => {
      const t = this.makeEnemy("moloh", m.x, y);
      t.mpart = kind;
      t.radius = r;
      t.hp = t.maxHp = 1e9;
      t.hull = Math.PI;
      t.wander = { x: 0, y };
      return t;
    };
    const old = m.weak;
    m.weak = MOLOH_WEAK.map((d, i) => ({
      part: d.part,
      dx: d.dx,
      dy: d.dy,
      tank: part(d.part, d.r, m.cy + d.dy),
      acc: old[i]?.acc ?? 0,
      cracked: old[i]?.cracked ?? false,
      open: 0,
    }));
    m.segs = [part("seg", 100, m.cy)]; // корпус с пушкой
    const k0 = -Math.ceil(m.cy / MOLOH_SEG_STEP);
    const k1 = Math.ceil((this.map.h - m.cy) / MOLOH_SEG_STEP);
    for (let k = k0; k <= k1; k++) m.segs.push(part("seg", MOLOH_SEG_R, m.cy + k * MOLOH_SEG_STEP));
    this.enemies.push(...m.weak.map((q) => q.tank), ...m.segs);
    this.placeMoloh(m);
  }

  private placeMoloh(m: MolohFight) {
    for (const w of m.weak) {
      w.tank.x = m.x + w.dx;
      w.tank.y = m.cy + w.dy;
    }
    m.segs.forEach((s, i) => {
      s.x = m.x + (i ? 70 : -10);
      s.y = s.wander.y;
    });
  }

  private molohMuzzle(m: MolohFight): Vec {
    return {
      x: m.x + MOLOH_PIVOT + Math.cos(m.gunA) * MOLOH_BARREL,
      y: m.cy + Math.sin(m.gunA) * MOLOH_BARREL,
    };
  }

  // рамка карты: её стена не давит
  private isBorder(o: Obstacle): boolean {
    return o.hp === Infinity && (o.x <= 0 || o.y <= 0 || o.x + o.w >= this.map.w || o.y + o.h >= this.map.h);
  }

  private molohSmash(o: Obstacle) {
    const cx = o.x + o.w / 2;
    const cy = o.y + o.h / 2;
    // бочки и баллоны рвутся о стену и ранят её
    if (o.kind === "barrel" || o.kind === "gas") {
      this.damageObstacle(o, 999, false);
      return;
    }
    o.destroyed = true;
    this.debris(cx, cy);
    const vol = this.volAt(cx, cy);
    if (o.kind === "steel" || o.kind === "pylon") {
      this.sparks(cx, cy, 10, "#dfe6ee");
      this.sfx.clang(vol);
      this.shake += 3;
    } else this.sfx.wood(vol);
  }

  // катки давят всё перед собой
  private molohCrush(m: MolohFight) {
    for (const o of this.map.obstacles) {
      if (o.destroyed || this.isBorder(o) || o.x + o.w < m.x - 16) continue;
      this.molohSmash(o);
    }
    for (const mi of [...this.mines]) if (mi.x > m.x - 16) this.detonateMine(mi, "enemy");
    for (const pk of this.pickups) pk.x = Math.min(pk.x, m.x - 30);
    for (const c of this.chests) c.x = Math.min(c.x, m.x - 40);
  }

  // катсцена: боковые рельсы выезжают из бетона, справа въезжает стена
  private updateMolohIntro(dt: number) {
    const m = this.moloh;
    if (!m) return;
    const t0 = m.t;
    m.t += dt;
    const t = m.t;
    const W = this.map.w;
    const k = clamp((t - 0.8) / 2.2, 0, 1);
    if (k > m.railK) {
      m.railK = k;
      const tip = W * (1 - k);
      for (const ry of [m.rails[0], m.rails[2]]) {
        if (Math.random() < dt * 30) this.sparks(tip, ry + (Math.random() - 0.5) * 50, 3, "#ffd27a");
        if (Math.random() < dt * 8) this.puffSmoke(tip + 20, ry, 1);
        for (const o of this.map.obstacles) {
          if (o.destroyed || this.isBorder(o) || o.x + o.w < tip) continue;
          if (o.y > ry + 40 || o.y + o.h < ry - 40) continue;
          this.molohSmash(o);
        }
      }
      if (Math.random() < dt * 7) this.sfx.clang(0.5);
      this.shake = Math.max(this.shake, 2.5);
    }
    const stop = W - 460;
    if (t > 3 && m.x > stop) {
      m.speed = 460;
      m.x = Math.max(stop, m.x - m.speed * dt);
      this.shake = Math.max(this.shake, 4);
      this.molohCrush(m);
    } else m.speed = 0;
    if (t0 < 3 && t >= 3) this.sfx.explosion(true, 0.6);
    if (t0 < 4.4 && t >= 4.4) this.sfx.horn();
    this.placeMoloh(m);
    if (t >= MOLOH_INTRO) {
      m.stage = "chase";
      m.t = 0;
    }
  }

  private updateMoloh(dt: number) {
    const m = this.moloh;
    if (!m) return;
    if (m.hp <= 0) {
      this.updateMolohDeath(dt);
      return;
    }
    if (m.stage === "intro" || this.fadeT > 0) return;
    const p = this.player;
    m.t += dt;
    m.contactCd -= dt;
    m.openCore = Math.max(0, m.openCore - dt);
    m.openRad = Math.max(0, m.openRad - dt);
    m.openHatch = Math.max(0, m.openHatch - dt);
    if (m.stage === "arena" && m.phase === 2 && m.hp < m.maxHp * 0.3) {
      m.phase = 3;
      this.showBanner(t("РЕАКТОР ВРАЗНОС"), t("ядро открыто · от импульса спасает контейнер или рывок"));
      for (let i = 0; i < 5; i++) {
        this.explosionVisual(m.x + 60 + Math.random() * 220, m.cy + (Math.random() - 0.5) * 320, 80, true);
      }
      this.sfx.explosion(true, 1);
      this.shake += 20;
      m.pulseCd = 3;
      m.cd = Math.min(m.cd, 1);
    }
    this.molohMove(m, dt);
    this.placeMoloh(m);
    this.molohCrush(m);

    // катки сбивают и отбрасывают
    const lim = m.x - p.radius - 14;
    if (p.alive && p.x > lim) {
      p.x = lim;
      p.speed = 0;
      if (m.contactCd <= 0) {
        m.contactCd = 0.8;
        this.damagePlayer(m.dmg * 0.5, m.segs[0] ?? null);
        p.x -= 40;
        this.collideTank(p);
        this.sparks(lim + p.radius, p.y, 10, "#ffd0a0");
        this.sfx.clang(1);
        this.shake += 8;
      }
    }
    // десант и прочие враги за стену не заезжают
    for (const e of this.enemies) {
      if (e.alive && e.kind !== "moloh" && e.x > m.x - e.radius - 10) e.x = m.x - e.radius - 10;
    }
    // створки слабых мест
    for (const w of m.weak) {
      const want = w.part === "core" ? m.openCore > 0 || m.phase === 3 : w.part === "rad" ? m.openRad > 0 : m.openHatch > 0;
      const prev = w.open;
      w.open = clamp(w.open + (want ? 4 : -3) * dt, 0, 1);
      if (prev < 0.5 && w.open >= 0.5) this.sfx.clang(this.volAt(w.tank.x, w.tank.y) * 0.6);
    }
    // ствол возвращается в походное положение, заряд гаснет
    if (m.atk !== "gun" && m.atk !== "sweep" && m.stage !== "shot") {
      m.gunA += clamp(angDiff(m.gunA, Math.PI), -dt, dt);
      m.charge = Math.max(0, m.charge - dt * 2);
    }

    if (m.stage === "chase") {
      // прижал к левому краю: суперпушка пробивает стену вдоль центральных рельсов
      if (m.x < 760 || m.t > 50) {
        m.stage = "shot";
        m.t = 0;
        m.rushWarn = 0;
        m.rushT = 0;
        this.sfx.railCharge(1.5, 1);
        this.showBanner(t("СУПЕРПУШКА"), t("уйди с линии рельсов"));
      }
    } else if (m.stage === "shot") this.molohBreachShot(m);
    else if (m.stage === "breach") {
      if (p.alive && p.x < 44 && Math.abs(p.y - m.cy) < 100) {
        this.fadeT = 0.0001;
        this.fadeSwitched = false;
        this.sfx.horn();
      }
    } else if (m.stage === "arena") {
      this.updateMolohHooks(m, dt);
      this.updateMolohMinions(dt);
      if (m.phase === 3) this.molohPulse(m, dt);
      if (m.atk === "none") {
        m.cd -= dt;
        if (m.cd <= 0 && p.alive && m.rushWarn <= 0 && m.rushT <= 0) this.molohPick(m);
      } else this.molohAttack(m, dt);
    }
    this.updateMolohBeams(m, dt);

    // подбитая стена дымит и искрит
    m.smokeT -= dt;
    if (m.smokeT <= 0) {
      const hurt = m.hp / m.maxHp;
      m.smokeT = hurt < 0.3 ? 0.06 : hurt < 0.6 ? 0.12 : 0.3;
      const y = Math.random() * this.map.h;
      this.puffSmoke(m.x + 120 + Math.random() * 300, y, 1);
      if (hurt < 0.6 && Math.random() < 0.4) this.sparks(m.x + 20 + Math.random() * 200, y, 3, "#ffb35c");
    }
  }

  private molohMove(m: MolohFight, dt: number) {
    const p = this.player;
    const rage = m.phase === 3;
    let target = 0;
    if (m.stage === "chase") target = 35;
    else if (m.stage === "breach") target = 14;
    else if (m.stage === "arena") {
      // игрок далеко — догоняет быстрее
      const gap = m.x - p.x;
      target = (gap > 1000 ? 110 : gap > 650 ? 55 : 30) * (rage ? 1.3 : 1);
      if (m.atk === "gun" || m.atk === "sweep") target *= 0.3;
    }
    const canRush = m.stage === "chase" || (m.stage === "arena" && m.atk === "none");
    if (m.rushT > 0) {
      m.rushT -= dt;
      target = 320;
    } else if (m.rushWarn > 0) {
      // катки краснеют, потом рывок
      m.rushWarn -= dt;
      target *= 0.3;
      if (m.rushWarn <= 0) {
        m.rushT = 0.6;
        this.sfx.clang(1);
        this.sfx.explosion(false, 0.5);
        this.shake += 6;
      }
    } else if (canRush) {
      m.rushCd -= dt;
      if (m.rushCd <= 0) {
        m.rushWarn = 0.8;
        m.rushCd = (m.stage === "arena" ? 5.5 : 3) + Math.random() * 1.5;
      }
    }
    m.speed += clamp(target - m.speed, -500 * dt, 700 * dt);
    let dx = -m.speed * dt;
    // откат после выстрела суперпушки
    if (m.recoil > 0) {
      const r = Math.min(m.recoil, 600 * dt);
      m.recoil -= r;
      dx += r;
    }
    m.x = clamp(m.x + dx, m.stage === "arena" ? 500 : 240, this.map.w + 300);
  }

  // первый выстрел: луч вдоль центральных рельсов пробивает левую стену
  private molohBreachShot(m: MolohFight) {
    const t = m.t;
    m.gunA = Math.PI;
    if (!m.beams.length && !m.hole) {
      m.charge = Math.min(1, t / 1.5);
      const mz = this.molohMuzzle(m);
      m.lines = [{ x: mz.x, y: mz.y, a: Math.PI, lock: t > 1.1 }];
      if (t >= 1.5) {
        m.lines = [];
        m.charge = 0;
        this.molohFire(m, mz.x, mz.y, Math.PI, mz.x + 60, m.dmg * 1.5, 1).kill = true;
      }
    } else if (!m.hole && t >= 1.62) {
      m.hole = true;
      this.molohBreakWall(m);
      m.stage = "breach";
      m.t = 0;
    }
  }

  private molohBreakWall(m: MolohFight) {
    const o = this.map.obstacles.find((q) => q.x === 0 && q.y === 0 && q.w < q.h);
    const top = m.cy - 110;
    const bot = m.cy + 110;
    if (o) {
      o.h = top;
      this.map.obstacles.push({ x: 0, y: bot, w: o.w, h: this.map.h - bot, kind: "steel", hp: Infinity, maxHp: Infinity, destroyed: false, shade: o.shade });
    }
    for (let i = 0; i < 6; i++) this.explosionVisual(20 + Math.random() * 40, m.cy + (Math.random() - 0.5) * 220, 60 + Math.random() * 50, true);
    for (let i = 0; i < 8; i++) this.debris(40 + Math.random() * 80, m.cy + (Math.random() - 0.5) * 240);
    this.fx.shock(20, m.cy, 260, "#ffb35c", 0.5);
    this.sfx.explosion(true, 1);
    this.shake += 24;
    this.showBanner(t("СТЕНА ПРОБИТА"), t("уходи в пролом слева"));
  }

  private molohFire(m: MolohFight, x: number, y: number, a: number, len: number, dmg: number, dur: number): MolohBeam {
    const b: MolohBeam = { x, y, a, len, w: 70, t: 0, dur, dmg, hit: false };
    m.beams.push(b);
    this.molohBeamSmash(b);
    this.muzzleFlash(x, y, a, 3);
    this.sfx.shoot("rail", 1);
    this.sfx.explosion(true, 0.7);
    this.shake += 18;
    return b;
  }

  // луч сжигает ящики, бочки и баллоны на пути (контейнеры держат)
  private molohBeamSmash(b: MolohBeam) {
    const ex = b.x + Math.cos(b.a) * b.len;
    const ey = b.y + Math.sin(b.a) * b.len;
    for (const o of this.map.obstacles) {
      if (o.destroyed || o.hp === Infinity) continue;
      if (segDist(o.x + o.w / 2, o.y + o.h / 2, b.x, b.y, ex, ey) < b.w / 2 + Math.max(o.w, o.h) / 2) this.damageObstacle(o, 999, false);
    }
  }

  private updateMolohBeams(m: MolohFight, dt: number) {
    const p = this.player;
    m.beams = m.beams.filter((b) => {
      b.t += dt;
      const ex = b.x + Math.cos(b.a) * b.len;
      const ey = b.y + Math.sin(b.a) * b.len;
      // рывок проскакивает сквозь луч
      if (!b.hit && p.alive && this.dashT <= 0 && segDist(p.x, p.y, b.x, b.y, ex, ey) < b.w / 2 + p.radius * 0.7) {
        b.hit = true;
        if (b.kill) {
          // луч, пробивающий стену, убивает сразу: щит, аварийная система и трофейная броня не спасают
          this.invulnT = 0;
          this.emergencyLeft = 0;
          this.epicShield = 0;
          this.damagePlayer(p.maxHp * 100, null, true);
        } else this.damagePlayer(b.dmg, m.segs[0] ?? null);
        this.sparks(p.x, p.y, 14, "#ffd27a");
        this.shake += 10;
      }
      return b.t < b.dur;
    });
  }

  private molohPick(m: MolohFight) {
    const lights = this.enemies.filter((e) => e.alive && e.kind === "light").length;
    const pool: MolohAttack[] = ["gun", "sweep", "mortar", "carts", "hooks"];
    if (lights < 4) pool.push("drop");
    if (m.phase === 3) pool.push("pipes", "rockets");
    const opts = pool.filter((a) => a !== m.last);
    m.atk = opts[Math.floor(Math.random() * opts.length)];
    m.atkT = 0;
    m.atkN = 0;
    m.sweep = null;
  }

  private molohAttack(m: MolohFight, dt: number) {
    const p = this.player;
    const rage = m.phase === 3;
    const first = m.atkT === 0;
    m.atkT += dt;
    const t = m.atkT;
    const done = (open?: "core" | "rad" | "hatch", dur = 3) => {
      if (open === "core") m.openCore = dur;
      if (open === "rad") m.openRad = dur;
      if (open === "hatch") m.openHatch = dur;
      m.last = m.atk;
      m.atk = "none";
      m.lines = [];
      m.sweep = null;
      m.cd = (1.5 + Math.random() * 0.5) * (rage ? 0.7 : 1);
    };
    const pv = { x: m.x + MOLOH_PIVOT, y: m.cy };

    if (m.atk === "gun") {
      if (first) this.sfx.railCharge(1.5, 1);
      if (rage) {
        // ядро вразнос: тройной луч вдоль трёх рельсов
        m.gunA += clamp(angDiff(m.gunA, Math.PI), -2 * dt, 2 * dt);
        if (t < 1.5) {
          m.charge = t / 1.5;
          m.lines = m.rails.map((ry) => ({ x: m.x - 30, y: ry, a: Math.PI, lock: t > 1.1 }));
        } else if (m.atkN === 0) {
          m.atkN = 1;
          m.lines = [];
          m.charge = 0;
          for (const ry of m.rails) this.molohFire(m, m.x - 30, ry, Math.PI, m.x + 40, m.dmg * 1.5, 1);
          m.recoil = 250;
        }
      } else {
        // ствол ведёт игрока в секторе ±40°, за 0.4 с до выстрела линия замирает
        if (t < 1.1) {
          const want = Math.PI + clamp(angDiff(Math.PI, Math.atan2(p.y - pv.y, p.x - pv.x)), -0.7, 0.7);
          m.gunA += clamp(angDiff(m.gunA, want), -1.3 * dt, 1.3 * dt);
        }
        if (t < 1.5) {
          m.charge = t / 1.5;
          const mz = this.molohMuzzle(m);
          m.lines = [{ x: mz.x, y: mz.y, a: m.gunA, lock: t > 1.1 }];
        } else if (m.atkN === 0) {
          m.atkN = 1;
          m.lines = [];
          m.charge = 0;
          const mz = this.molohMuzzle(m);
          this.molohFire(m, mz.x, mz.y, m.gunA, 5200, m.dmg * 1.5, 1);
          m.recoil = 250;
        }
      }
      if (t >= 2.5) done(rage ? undefined : "core", 3);
    } else if (m.atk === "sweep") {
      // веер: луч ведётся дугой ±50° за 2 с
      if (first) {
        const s = Math.random() < 0.5 ? 1 : -1;
        m.sweep = { from: Math.PI - 0.87 * s, to: Math.PI + 0.87 * s };
        this.sfx.railCharge(1, 1);
      }
      const sw = m.sweep;
      if (!sw) {
        done();
        return;
      }
      if (t < 1) {
        m.gunA += clamp(angDiff(m.gunA, sw.from), -2.5 * dt, 2.5 * dt);
        m.charge = t;
        m.lines = [sw.from, sw.to].map((a) => ({ x: pv.x + Math.cos(a) * MOLOH_BARREL, y: pv.y + Math.sin(a) * MOLOH_BARREL, a, lock: false }));
      } else if (t < 3) {
        m.gunA = sw.from + (sw.to - sw.from) * ((t - 1) / 2);
        m.charge = 0.6;
        const mz = this.molohMuzzle(m);
        if (m.atkN === 0) {
          m.atkN = 1;
          m.lines = [];
          this.molohFire(m, mz.x, mz.y, m.gunA, 5200, m.dmg, 2);
        }
        const b = m.beams.find((q) => q.dur === 2);
        if (b) {
          b.x = mz.x;
          b.y = mz.y;
          b.a = m.gunA;
          this.molohBeamSmash(b);
        }
      } else done("rad", 3.5);
    } else if (m.atk === "drop") {
      // десант: из люков выезжают лёгкие танки, люки пока открыты
      if (first) {
        m.openHatch = 4;
        this.sfx.clang(1);
      }
      if (m.atkN === 0 && t >= 0.7) {
        m.atkN = 1;
        const lights = this.enemies.filter((e) => e.alive && e.kind === "light").length;
        const n = Math.max(2, Math.min(4, 6 - lights));
        const hatches = m.weak.filter((q) => q.part === "hatch");
        for (let i = 0; i < n; i++) {
          const h = hatches[i % hatches.length];
          const e = this.makeEnemy("light", m.x - 70, m.cy + h.dy + (i < 2 ? -30 : 30));
          e.hull = Math.PI;
          e.turret = Math.PI;
          e.speed = 160;
          this.enemies.push(e);
          this.puffSmoke(e.x, e.y, 6);
        }
        this.sfx.clang(1);
      }
      if (t >= 1.4) done();
    } else if (m.atk === "mortar") {
      // залп мортир из труб по площади вокруг игрока
      const n = rage ? 12 : 9;
      if (first) this.sfx.shoot("heavy", 1);
      while (m.atkN < n && t >= m.atkN * 0.1) {
        const a = Math.random() * TAU;
        const r = m.atkN ? 60 + Math.random() * 260 : 0;
        const tx = clamp(p.x + Math.cos(a) * r, 40, m.x - 80);
        const ty = clamp(p.y + Math.sin(a) * r, 40, this.map.h - 40);
        const sy = clamp(p.y + (Math.random() - 0.5) * 500, 60, this.map.h - 60);
        this.molohMortar(m, m.x + 220, sy, tx, ty);
        m.atkN++;
      }
      if (m.atkN >= n && t >= 1.6) done("rad", 3);
    } else if (m.atk === "carts") {
      // минные вагонетки по трём рельсам: рвутся рядом с танком, их можно расстрелять
      if (first) this.sfx.clang(1);
      if (t < 0.9) m.lines = m.rails.map((ry) => ({ x: m.x - 30, y: ry, a: Math.PI, lock: false, c: "rgba(255, 210, 80, 0.55)" }));
      else if (m.atkN === 0) {
        m.atkN = 1;
        m.lines = [];
        for (const ry of m.rails) this.spawnMolohMinion(m, "cart", m.x - 50, ry, Math.PI);
        this.sfx.explosion(false, 0.5);
      }
      if (t >= 1.4) done("hatch", 4);
    } else if (m.atk === "hooks") {
      // крюки на тросах: зацепив, тянут к каткам, рывок рвёт трос
      if (first) {
        m.hooks = [-300, 0, 300].map((oy) => ({ oy, x: m.x - 20, y: m.cy + oy, a: Math.PI, state: "aim" as const, t: 0, len: 0 }));
        this.sfx.clang(1);
      }
      if (t < 0.8) {
        m.lines = m.hooks.map((h) => {
          const oy = m.cy + h.oy;
          if (t < 0.5) h.a = Math.atan2(p.y - oy, p.x - (m.x - 20));
          return { x: m.x - 20, y: oy, a: h.a, lock: t >= 0.5, len: 1500, c: "rgba(200, 210, 220, 0.5)" };
        });
      } else if (m.atkN === 0) {
        m.atkN = 1;
        m.lines = [];
        for (const h of m.hooks) h.state = "fly";
        this.sfx.shoot("rocket", 1);
      }
      if (t >= 0.8 && !m.hooks.length) done("hatch", 4);
      else if (t > 6) {
        m.hooks = [];
        done("hatch", 4);
      }
    } else if (m.atk === "pipes") {
      // 3-я фаза: отстреливает дымовые трубы, упавшая труба лежит горящим укрытием
      while (m.atkN < 4 && t >= m.atkN * 0.35) {
        const a = Math.random() * TAU;
        const r = m.atkN ? 160 + Math.random() * 200 : 0;
        const tx = clamp(p.x + Math.cos(a) * r, 120, m.x - 220);
        const ty = clamp(p.y + Math.sin(a) * r, 120, this.map.h - 120);
        const sx = m.x + 220;
        const sy = clamp(ty + (Math.random() - 0.5) * 300, 60, this.map.h - 60);
        this.bullets.push({
          x: sx,
          y: sy,
          px: sx,
          py: sy,
          vx: 0,
          vy: 0,
          dmg: m.dmg,
          splash: 120,
          life: 3,
          hostile: true,
          owner: m.segs[0],
          air: true,
          color: "#ff9a5c",
          big: true,
          arc: { sx, sy, tx, ty, t: 0, dur: 1.8, h: 520, warn: true, size: 16, cluster: 0, pipe: true },
        });
        this.muzzleFlash(sx, sy, Math.PI, 2);
        this.sfx.shoot("heavy", 1);
        this.shake += 3;
        m.atkN++;
      }
      if (m.atkN >= 4 && t >= 2.4) done("rad", 3);
    } else if (m.atk === "rockets") {
      // 3-я фаза: ракетный рой из люков, ракеты слабо доворачивают, их можно сбить
      if (first) {
        m.openHatch = 3;
        this.sfx.clang(1);
      }
      const hs = m.weak.filter((q) => q.part === "hatch");
      while (m.atkN < 10 && t >= 0.4 + m.atkN * 0.1) {
        const h = hs[m.atkN % hs.length];
        this.spawnMolohMinion(m, "rocket", m.x - 30, m.cy + h.dy, Math.PI + (Math.random() - 0.5) * 1.6);
        this.sfx.shoot("rocket", 0.6);
        m.atkN++;
      }
      if (m.atkN >= 10) done();
    }
  }

  private spawnMolohMinion(m: MolohFight, kind: "cart" | "rocket", x: number, y: number, a: number) {
    const e = this.makeEnemy("moloh", x, y);
    e.mpart = kind;
    e.radius = kind === "cart" ? 24 : 12;
    e.hp = e.maxHp = Math.round(m.maxHp * (kind === "cart" ? 0.006 : 0.0015));
    e.hull = a;
    e.reload = kind === "rocket" ? 5 : 0;
    e.speed = kind === "cart" ? 300 : 330;
    this.enemies.push(e);
  }

  // вагонетка или ракета рвётся; расстрелянная вагонетка ранит всех вокруг, в том числе стену
  private molohMinionBoom(e: Tank, shot: boolean) {
    if (!e.alive) return;
    e.alive = false;
    const m = this.moloh;
    if (e.mpart === "rocket" && shot) {
      this.smallBlastVisual(e.x, e.y, 30);
      this.sfx.explosion(false, this.volAt(e.x, e.y) * 0.4);
      return;
    }
    const cart = e.mpart === "cart";
    this.explosion(e.x, e.y, (m?.dmg ?? 80) * (cart ? 0.9 : 0.35), cart ? 110 : 50, shot ? "barrel" : "enemy", { owner: m?.segs[0] });
  }

  private updateMolohMinions(dt: number) {
    const p = this.player;
    let dead = false;
    for (const e of this.enemies) {
      if (!e.alive || (e.mpart !== "cart" && e.mpart !== "rocket")) continue;
      if (e.hitFlash > 0) e.hitFlash -= dt;
      const rocket = e.mpart === "rocket";
      if (rocket) {
        e.reload -= dt;
        if (p.alive) e.hull += clamp(angDiff(e.hull, Math.atan2(p.y - e.y, p.x - e.x)), -1.6 * dt, 1.6 * dt);
      } else e.treadPhase += e.speed * dt;
      e.x += Math.cos(e.hull) * e.speed * dt;
      e.y += Math.sin(e.hull) * e.speed * dt;
      const near = p.alive && dist(e.x, e.y, p.x, p.y) < p.radius + (rocket ? 16 : 50);
      const out = e.x < 40 || e.y < 40 || e.y > this.map.h - 40 || (rocket && e.reload <= 0);
      const wall = this.map.obstacles.some((o) => !o.destroyed && e.x > o.x && e.x < o.x + o.w && e.y > o.y && e.y < o.y + o.h);
      if (near || out || wall) {
        this.molohMinionBoom(e, false);
        dead = true;
      }
    }
    if (dead) this.enemies = this.enemies.filter((e) => e.alive || (e.mpart !== "cart" && e.mpart !== "rocket"));
  }

  // крюки: летят, цепляют, тянут; рывок рвёт трос
  private updateMolohHooks(m: MolohFight, dt: number) {
    const p = this.player;
    m.hooks = m.hooks.filter((h) => {
      const ox = m.x - 20;
      const oy = m.cy + h.oy;
      if (h.state === "aim") {
        h.x = ox;
        h.y = oy;
        return true;
      }
      if (h.state === "fly") {
        h.len += 1100 * dt;
        h.x = ox + Math.cos(h.a) * h.len;
        h.y = oy + Math.sin(h.a) * h.len;
        if (p.alive && this.dashT <= 0 && dist(h.x, h.y, p.x, p.y) < p.radius + 12) {
          h.state = "hold";
          h.t = 2;
          this.damagePlayer(m.dmg * 0.3, m.segs[0] ?? null);
          this.sparks(p.x, p.y, 8, "#dfe6ee");
          this.sfx.clang(1);
          this.texts.push({ x: p.x, y: p.y - 44, text: t("РЫВОК: ПОРВАТЬ ТРОС"), color: "#ffd27a", life: 1.4, maxLife: 1.4, size: 14 });
        } else if (h.len > 1500 || this.map.obstacles.some((o) => !o.destroyed && h.x > o.x && h.x < o.x + o.w && h.y > o.y && h.y < o.y + o.h)) {
          h.state = "back";
          this.sparks(h.x, h.y, 4, "#dfe6ee");
        }
        return true;
      }
      if (h.state === "hold") {
        h.t -= dt;
        h.x = p.x;
        h.y = p.y;
        if (!p.alive || h.t <= 0) h.state = "back";
        else if (this.dashT > 0) {
          h.state = "back";
          this.sparks(p.x, p.y, 10, "#dfe6ee");
          this.sfx.clang(0.8);
          this.texts.push({ x: p.x, y: p.y - 44, text: t("ТРОС ПОРВАН"), color: "#dfe6ee", life: 1, maxLife: 1, size: 13 });
        } else {
          const dx = ox - p.x;
          const dy = oy - p.y;
          const d = Math.hypot(dx, dy) || 1;
          p.x += (dx / d) * 260 * dt;
          p.y += (dy / d) * 260 * dt;
          this.collideTank(p);
        }
        if (h.state === "back") h.len = dist(ox, oy, h.x, h.y);
        return true;
      }
      h.len -= 1600 * dt;
      if (h.len <= 0) return false;
      const a = Math.atan2(h.y - oy, h.x - ox);
      h.x = ox + Math.cos(a) * h.len;
      h.y = oy + Math.sin(a) * h.len;
      return true;
    });
  }

  // трубы прогорают сами: стена не доезжает до левого края, и без этого они лежали бы там вечно.
  // Считается и после гибели «Молоха»: танк не должен остаться запертым
  private updatePipes(dt: number) {
    let gone = false;
    for (const o of this.map.obstacles) {
      if (o.pipeT === undefined || o.destroyed) continue;
      o.pipeT -= dt;
      if (o.pipeT > 0) continue;
      this.pipeBreak(o);
      gone = true;
    }
    if (!gone) return;
    this.map.obstacles = this.map.obstacles.filter((o) => !o.pipe || !o.destroyed);
    this.buildNav();
  }

  private pipeBreak(o: Obstacle) {
    o.destroyed = true;
    this.debris(o.x + o.w / 2, o.y + o.h / 2);
    this.puffSmoke(o.x + o.w / 2, o.y + o.h / 2, 5);
  }

  // упавшая труба: горящее укрытие на PIPE_LIFE секунд, стена раздавит её, если доедет раньше
  private molohPipeLand(x: number, y: number) {
    const horiz = Math.random() < 0.5;
    const w = horiz ? 180 : 46;
    const h = horiz ? 46 : 180;
    const live = this.map.obstacles.filter((o) => o.pipe && !o.destroyed);
    if (live.length >= PIPE_MAX) this.pipeBreak(live[0]);
    this.map.obstacles.push({
      x: clamp(x - w / 2, 40, this.map.w - 40 - w),
      y: clamp(y - h / 2, 40, this.map.h - 40 - h),
      w,
      h,
      kind: "steel",
      hp: Infinity,
      maxHp: Infinity,
      destroyed: false,
      shade: Math.random(),
      pipe: true,
      pipeT: PIPE_LIFE,
    });
    this.debris(x, y);
    this.puffSmoke(x, y, 6);
  }

  private molohMortar(m: MolohFight, sx: number, sy: number, tx: number, ty: number) {
    this.bullets.push({
      x: sx,
      y: sy,
      px: sx,
      py: sy,
      vx: 0,
      vy: 0,
      dmg: m.dmg * 0.7,
      splash: 60,
      life: 2.6,
      hostile: true,
      owner: m.segs[0],
      air: true,
      color: "#ff9a5c",
      big: true,
      arc: { sx, sy, tx, ty, t: 0, dur: 1.5, h: 360, warn: true, size: 8, cluster: 0 },
    });
    this.muzzleFlash(sx, sy, Math.PI, 1.2);
  }

  // 3-я фаза: импульс реактора кольцом по всей арене; спасает контейнер или рывок
  private molohPulse(m: MolohFight, dt: number) {
    const p = this.player;
    const cx = m.x + MOLOH_CORE_X;
    if (m.pulseR >= 0) {
      m.pulseR += 700 * dt;
      const d = dist(cx, m.cy, p.x, p.y);
      if (!m.pulseHit && p.alive && Math.abs(d - m.pulseR) < 24 + p.radius) {
        m.pulseHit = true;
        if (this.dashT <= 0 && !this.rayBlocked(cx, m.cy, p.x, p.y)) {
          this.damagePlayer(m.dmg * 0.6, m.segs[0] ?? null);
          this.sparks(p.x, p.y, 12, "#ffb35c");
          this.shake += 8;
        }
      }
      if (m.pulseR > 5400) m.pulseR = -1;
    } else if (m.pulseCharge > 0) {
      m.pulseCharge -= dt;
      if (m.pulseCharge <= 0) {
        m.pulseR = 60;
        m.pulseHit = false;
        this.sfx.explosion(true, 1);
        this.shake += 12;
      }
    } else {
      m.pulseCd -= dt;
      if (m.pulseCd <= 0) {
        m.pulseCd = 7;
        m.pulseCharge = 1.2;
        this.sfx.railCharge(1.2, 1);
      }
    }
  }

  // урон по любой части стены уходит в общий запас брони
  private isWall(e: Tank): boolean {
    return e.kind === "moloh" && e.mpart !== "cart" && e.mpart !== "rocket";
  }

  // урон под ключом удара: по стене «Молоха» засчитывается один раз на ключ
  private hitOnce(key: object, e: Tank, dmg: number, trueDmg = false, pen = 0) {
    this.wallKey = key;
    this.damageEnemy(e, dmg, trueDmg, pen);
    this.wallKey = null;
  }

  private damageMoloh(e: Tank, dmg: number, trueDmg: boolean, pen: number) {
    if (e.mpart === "cart" || e.mpart === "rocket") {
      e.hp -= dmg;
      e.hitFlash = 0.12;
      if (e.hp <= 0) this.molohMinionBoom(e, true);
      return;
    }
    const m = this.moloh;
    if (!m || m.hp <= 0 || m.stage === "intro") return;
    if (this.wallKey) {
      if (this.wallSeen.has(this.wallKey)) return;
      this.wallSeen.add(this.wallKey);
    }
    const w = e.mpart === "seg" ? null : m.weak.find((q) => q.tank === e) ?? null;
    const open = !!w && w.open > 0.6;
    // до пролома стена почти неуязвима: за весь заход можно снести не больше четверти
    const early = m.stage !== "arena";
    const mul = (open ? 1.5 : w?.cracked ? 1.2 : 0.6) * (early ? 0.25 : 1);
    let armor = e.st.acidT > 0 && e.st.acidArmor ? m.armor * 0.7 : m.armor;
    if (e.st.armorBreakT > 0) armor *= 0.5;
    armor *= 1 - pen;
    dmg *= mul;
    dmg = trueDmg ? dmg : Math.max(dmg * ARMOR_PASS, dmg - armor);
    const floor = early ? m.maxHp * 0.75 : 0;
    dmg = Math.min(dmg, Math.max(0, m.hp - floor));
    if (dmg <= 0) return;
    m.hp -= dmg;
    this.runDmg(dmg);
    e.hitFlash = 0.12;
    if (w) {
      w.acc += dmg;
      if (!w.cracked && w.acc >= m.maxHp * 0.08) {
        w.cracked = true;
        this.texts.push({ x: e.x, y: e.y - e.radius - 18, text: t("ТРЕЩИНА"), color: "#ff9a5c", life: 1.2, maxLife: 1.2, size: 14 });
        this.sparks(e.x, e.y, 16, "#ffb35c");
        this.sfx.clang(1);
      }
    }
    if (dmg >= 15) {
      this.texts.push({
        x: e.x + (Math.random() - 0.5) * 14,
        y: e.y - e.radius - 6,
        text: `-${Math.round(dmg)}`,
        color: open ? "#ff9a5c" : w?.cracked ? "#ffc27a" : "#ffe9a8",
        life: 0.7,
        maxLife: 0.7,
        size: open ? 15 : 12,
      });
    }
    if (m.hp <= 0) this.molohDown();
  }

  private molohDown() {
    const m = this.moloh;
    if (!m) return;
    m.hp = 0;
    m.deathT = 3;
    m.atk = "none";
    m.beams = [];
    m.lines = [];
    m.hooks = [];
    m.pulseR = -1;
    m.pulseCharge = 0;
    m.charge = 0;
    for (const e of this.enemies) if (e.kind === "moloh") e.alive = false;
    this.bullets = this.bullets.filter((b) => !b.hostile);
    this.blasts = [];
    const x = m.x - 140;
    for (let i = 0; i < 4; i++) this.pickups.push({ x: x - 40, y: m.cy - 90 + i * 60, t: 0 });

    this.kills++;
    this.addXp(ENEMY_XP.moloh, x, m.cy);
    this.addScore(ENEMY_STATS.moloh.score, x, m.cy);
    this.addMoney(ENEMY_STATS.moloh.money, x, m.cy - 30);
    this.run.bosses.push("«Молох»");
    this.unlock("moloh");
    this.showBanner(t("«МОЛОХ» ПОВЕРЖЕН"), t("Промзона зачищена"));
    this.sfx.explosion(true, 1);
    this.shake += 24;
  }

  // стена горит и рвётся по всей длине, потом последний залп взрывов
  private updateMolohDeath(dt: number) {
    const m = this.moloh;
    if (!m) return;
    m.deathT -= dt;
    if (Math.random() < dt * 12) {
      const x = m.x + Math.random() * 420;
      const y = Math.random() * this.map.h;
      this.explosionVisual(x, y, 50 + Math.random() * 80, true);
      this.sfx.explosion(Math.random() < 0.4, this.volAt(x, y) * 0.7);
      this.shake += 2;
    }
    if (m.deathT <= 0) {
      for (let i = 0; i < 10; i++) this.explosionVisual(m.x + 200, ((i + 0.5) * this.map.h) / 10, 180, true);
      for (let i = 0; i < 6; i++) this.decals.push({ x: m.x + 150, y: ((i + 0.5) * this.map.h) / 6, r: 220, a: 0.5 });
      this.sfx.explosion(true, 1);
      this.shake += 30;
      this.enemies = this.enemies.filter((e) => e.kind !== "moloh");
      this.moloh = null;
    }
  }

  // въезд в пролом: длинная арена, две карты в ширину, стена въезжает следом
  private loadMolohArena() {
    const m = this.moloh;
    if (!m) return;
    this.clearLocationFx();
    this.map = generateMap((Math.random() * 1e9) | 0, 2, true);
    this.buildGroundPattern();
    const p = this.player;
    p.x = this.map.playerStart.x;
    p.y = this.map.playerStart.y;
    p.hull = Math.PI;
    p.turret = Math.PI;
    p.speed = 0;
    this.enemies = [];
    this.bullets = [];
    this.pickups = [];
    this.chests = [];
    this.mines = [];
    this.pmines = [];
    this.puddles = [];
    this.oil = [];
    this.concrete = [];
    this.decals = [];
    this.tracks = [];
    this.blasts = [];
    this.pendingBlasts = [];
    this.balls = [];
    this.iceFields = [];
    this.sings = [];
    this.clouds = [];
    const cy = this.map.rail ? this.map.rail.y : this.map.h / 2;
    m.stage = "arena";
    m.t = 0;
    m.cy = cy;
    m.rails = [cy - MOLOH_RAIL_GAP, cy, cy + MOLOH_RAIL_GAP];
    m.railK = 1;
    m.x = this.map.w + 260;
    m.speed = 100;
    m.recoil = 0;
    m.rushWarn = 0;
    m.rushT = 0;
    m.rushCd = 6;
    m.atk = "none";
    m.cd = 3;
    m.beams = [];
    m.lines = [];
    m.hooks = [];
    m.charge = 0;
    m.gunA = Math.PI;
    m.hole = false;
    m.phase = m.hp < m.maxHp * 0.3 ? 3 : 2;
    this.buildMolohParts(m);
    this.showBanner(t("«МОЛОХ» НАСТИГАЕТ"), t("бей по раскрытым слабым местам"));
    this.snapCamera();
    this.emitHud();
  }

  // ---------- bullets / damage ----------

  private updateBullets(dt: number) {
    const alive: Bullet[] = [];
    for (const b of this.bullets) {
      b.px = b.x;
      b.py = b.y;
      // навесной снаряд мортиры: движется по дуге, столкновений по пути нет
      if (b.arc) {
        b.arc.t += dt;
        // t < 0 — залп с задержкой: снаряд ещё ждёт у ствола
        const k = Math.max(0, Math.min(1, b.arc.t / b.arc.dur));
        b.x = b.arc.sx + (b.arc.tx - b.arc.sx) * k;
        b.y = b.arc.sy + (b.arc.ty - b.arc.sy) * k;
        if (k >= 1) {
          this.explosion(b.arc.tx, b.arc.ty, b.dmg, b.splash, "enemy", { owner: b.owner });
          if (b.arc.cluster) this.clusterBurst(b);
          if (b.arc.pipe) this.molohPipeLand(b.arc.tx, b.arc.ty);
          if (b.arc.tank) this.landTankette(b);
          if (b.arc.concrete) this.landConcrete(b.arc.tx, b.arc.ty);
          continue;
        }
        // КАЗ может сбить снаряд уже у цели
        if (
          this.hullLevel("aps") > 0 &&
          this.apsCd <= 0 &&
          k > 0.7 &&
          dist(b.x, b.y, this.player.x, this.player.y) <
            this.player.radius + 30
        ) {
          this.apsCd = this.kazCdMax();
          this.apsInterceptFx(b.x, b.y);
          this.onApsIntercept(b);
          continue;
        }
        alive.push(b);
        continue;
      }
      if (b.homing && !b.hostile && b.target && b.target.alive) {
        const cur = Math.atan2(b.vy, b.vx);
        const des = Math.atan2(b.target.y - b.y, b.target.x - b.x);
        const sp = Math.hypot(b.vx, b.vy);
        const na = cur + clamp(angDiff(cur, des), -3.2 * dt, 3.2 * dt);
        b.vx = Math.cos(na) * sp;
        b.vy = Math.sin(na) * sp;
      }
      const ox = b.x;
      const oy = b.y;
      b.x += b.vx * dt;
      if (b.src === "rocket" || b.src === "mlrs") this.fx.rocketTrail(b.x, b.y, b.vx, b.vy, dt);
      b.y += b.vy * dt;
      if (!b.hostile && !b.arc) {
        const ms = b.mods ?? this.mods;
        if (ms.length) b.trail = this.fx.modTrail(ox, oy, b.x, b.y, b.vx, b.vy, ms.map((m) => m.id), b.trail ?? 0);
      }
      if (!b.hostile) b.travel = (b.travel ?? 0) + Math.hypot(b.vx, b.vy) * dt;
      else if (!b.deflected && this.hullLevel("deflector")) this.deflect(b);
      b.life -= dt;
      if (b.life <= 0) {
        if (b.sing) this.spawnSing(b.x, b.y);
        if (b.air && b.splash > 0) {
          this.explosion(b.x, b.y, b.dmg * 0.6, b.splash * 0.8, "enemy");
        } else if (b.fuse && !b.hostile) {
          this.withMods(b.mods, () =>
            this.explosion(b.x, b.y, b.dmg, b.splash, "player", {
              src: b.src,
              quiet: b.src === "sub",
              noSelf: b.src === "sub",
            }),
          );
        } else if (!b.air && b.splash <= 0 && !b.sing && !b.arc) {
          this.fx.dirt(b.x, b.y, Math.atan2(b.vy, b.vx), b.src === "ap" ? 1 : b.hostile ? 0.6 : 0.35);
        }
        continue;
      }
      if (b.x < 0 || b.y < 0 || b.x > this.map.w || b.y > this.map.h) {
        // рикошет от края карты
        if (!b.hostile && this.withMods(b.mods, () => this.wallBounce(b, b.x < 0 || b.x > this.map.w))) {
          alive.push(b);
          continue;
        }
        if (b.sing) this.spawnSing(clamp(b.x, 8, this.map.w - 8), clamp(b.y, 8, this.map.h - 8));
        if (b.air && b.splash > 0) {
          const cx = clamp(b.x, 8, this.map.w - 8);
          const cy = clamp(b.y, 8, this.map.h - 8);
          this.explosion(cx, cy, b.dmg * 0.6, b.splash * 0.8, "enemy");
        } else {
          this.fx.armorHit(clamp(b.x, 0, this.map.w), clamp(b.y, 0, this.map.h), Math.atan2(b.vy, b.vx), 0.35);
        }
        continue;
      }
      // у снарядов дрона и осколков брони — свои усиления вместо слотов башни
      if (!b.hostile && this.guardBlock(b)) continue;
      const tag = b.drone ? "drone" : (b.src ?? "other");
      const hit = this.withMods(b.hostile ? null : b.mods, () => this.tagged(tag, () => this.bulletHit(b)));
      if (hit) {
        if (b.sing) this.spawnSing(b.x, b.y);
        continue;
      }
      alive.push(b);
    }
    this.bullets = alive;
  }

  private bulletHit(b: Bullet): boolean {
    // препятствия (снаряды вертолёта летят поверх укрытий)
    if (!b.air) {
      for (const o of this.map.obstacles) {
        if (o.destroyed) continue;
        const pad = o.kind === "barrel" ? 4 : 3;
        if (
          b.x > o.x - pad &&
          b.x < o.x + o.w + pad &&
          b.y > o.y - pad &&
          b.y < o.y + o.h + pad
        ) {
          // рикошет: ось отражения — та, по которой снаряд вошёл в препятствие
          if (!b.hostile && !(o.kind !== "steel" && o.hp <= b.dmg)) {
            const fromSide = b.px <= o.x - pad || b.px >= o.x + o.w + pad;
            const dmg = b.dmg;
            if (this.wallBounce(b, fromSide)) {
              // ящик и бочку рикошет не пробивает, но ранит; добивающий снаряд разбивает их как обычно
              if (o.kind !== "steel") this.damageObstacle(o, dmg, true, false, { x: b.x, y: b.y, a: Math.atan2(b.vy, b.vx), k: 0.5 });
              return false;
            }
          }
          this.hitObstacle(o, b);
          return true;
        }
      }
      // мины: любой не-воздушный снаряд подрывает их
      for (const m of this.mines) {
        if (dist(b.x, b.y, m.x, m.y) < m.r + 4) {
          this.detonateMine(m, b.hostile ? "enemy" : "player");
          return true;
        }
      }
    }
    // танки
    if (b.hostile) {
      const p = this.player;
      // КАЗ: сбивает крупный снаряд (не пули) на подлёте, если готов
      if (
        p.alive &&
        this.hullLevel("aps") > 0 &&
        this.apsCd <= 0 &&
        (b.big || b.dmg >= 10) &&
        dist(b.x, b.y, p.x, p.y) < p.radius + 16
      ) {
        this.apsCd = this.kazCdMax();
        this.apsInterceptFx(b.x, b.y);
        this.onApsIntercept(b);
        return true;
      }
      if (p.alive && dist(b.x, b.y, p.x, p.y) < p.radius + (b.size ?? 4)) {
        // во время рывка пули проходят насквозь, взрывы — нет
        if (this.dashT > 0 && b.splash <= 0) return false;
        if (b.splash > 0) {
          this.explosion(b.x, b.y, b.dmg, b.splash, "enemy", { owner: b.owner });
        } else {
          this.damagePlayer(b.dmg, b.owner ?? null);
          this.fx.armorHit(b.x, b.y, Math.atan2(b.vy, b.vx), 0.6);
          this.sfx.hit(this.volAt(b.x, b.y));
        }
        return true;
      }
    } else {
      for (const e of this.enemies) {
        if (!e.alive || e.buried || b.skip?.includes(e)) continue;
        if (dist(b.x, b.y, e.x, e.y) < e.radius + 4) {
          const dmg = b.dmg * this.kineticMul(b.travel ?? 0);
          const pen = this.armorPen();
          // пробивные: снаряд проходит насквозь, пока не исчерпает пробития
          const canPierce =
            (b.src === "ap" || b.src === "mg" || b.src === "shotgun" || AREA_SRC.includes(b.src!)) &&
            (b.pierced ?? 0) < Math.round(this.modLevel("pierce"));
          if (b.splash > 0 && !canPierce) {
            this.explosion(b.x, b.y, dmg, b.splash, "player", {
              src: b.src,
              primary: e,
              salvoLast: b.salvoLast,
              ambush: b.ambush,
              quiet: b.src === "sub",
              noSelf: b.src === "sub",
            });
            return true;
          }
          // взрывной снаряд при пробитии бьёт половиной урона и летит дальше, взорвётся позже
          this.hitOnce(b, e, b.splash > 0 ? dmg * 0.5 : dmg, false, pen);
          // «Отражатель»: снаряд, отражённый дефлектором, отбрасывает
          if (b.reflected && this.modLevel("knock") && e.alive) {
            const l = Math.hypot(b.vx, b.vy) || 1;
            this.knock(e, b.vx / l, b.vy / l, 80, false);
            this.comboFx("repulsor", e.x, e.y, 30);
          }
          if (b.src === "spike") this.sparks(b.x, b.y, 6, "#cfefff");
          else this.fx.armorHit(b.x, b.y, Math.atan2(b.vy, b.vx), b.src === "ap" ? 1 : b.src === "mg" ? 0.35 : b.src === "shotgun" ? 0.3 : 0.6);
          this.sfx.hit(this.volAt(b.x, b.y));
          if (b.splash <= 0) this.onDirectHit(e, b, dmg);
          if (!e.alive && !b.bounced && this.has("swarm")) this.swarmBounce(b, e);
          if (canPierce) {
            this.onPierce(b, e, dmg);
            return false;
          }
          if (b.src === "ap" && this.ricochetTo(b, e)) return false;
          return true;
        }
      }
    }
    return false;
  }

  private hitObstacle(o: Obstacle, b: Bullet) {
    const cx = clamp(b.x, o.x, o.x + o.w);
    const cy = clamp(b.y, o.y, o.y + o.h);
    const opts: ExplosionOpts | undefined = b.hostile
      ? undefined
      : { src: b.src, salvoLast: b.salvoLast, quiet: b.src === "sub", noSelf: b.src === "sub" };
    if (o.kind === "steel") {
      this.fx.armorHit(cx, cy, Math.atan2(b.vy, b.vx), 0.5);
      this.sfx.clang(this.volAt(b.x, b.y));
      if (b.splash > 0) this.explosion(b.x, b.y, b.dmg * 0.6, b.splash, b.hostile ? "enemy" : "player", opts);
      else if (!b.hostile) this.onImpact(b, cx, cy);
      return;
    }
    if (b.splash > 0) {
      this.explosion(b.x, b.y, b.dmg, b.splash, b.hostile ? "enemy" : "player", opts);
      return;
    }
    this.damageObstacle(o, b.dmg, !b.hostile, false, { x: cx, y: cy, a: Math.atan2(b.vy, b.vx), k: 0.6 });
    if (!b.hostile) this.onImpact(b, cx, cy);
  }

  // defer: взрыв бочки или баллона от другого взрыва откладывается (цепная реакция идёт по кадрам)
  // at — точка и направление удара: по ней рисуются щепки или искры (без неё попадание без эффекта)
  private damageObstacle(o: Obstacle, dmg: number, byPlayer: boolean, defer = false, at?: { x: number; y: number; a: number; k: number }) {
    if (o.destroyed || o.hp === Infinity) return;
    o.hp -= dmg;
    const cx = o.x + o.w / 2;
    const cy = o.y + o.h / 2;
    if (o.hp <= 0) {
      o.destroyed = true;
      if (o.kind === "barrel") {
        if (byPlayer) {
          this.addScore(25, cx, cy);
          this.addMoney(20, cx, cy - 20);
        }
        if (defer) this.pendingBlasts.push({ kind: o.kind, x: cx, y: cy, t: 0.06 + Math.random() * 0.06 });
        else this.obstacleBlast(o.kind, cx, cy);
      } else if (o.kind === "gas") {
        // газовый баллон: крупнее бочки, поджигает всех рядом
        if (byPlayer) this.addScore(25, cx, cy);
        if (defer) this.pendingBlasts.push({ kind: o.kind, x: cx, y: cy, t: 0.06 + Math.random() * 0.06 });
        else this.obstacleBlast(o.kind, cx, cy);
      } else if (o.kind === "pylon") {
        // опора трансформатора: пара гаснет навсегда, разряд оглушает врагов вокруг
        this.explosionVisual(cx, cy, 70, true);
        this.sfx.explosion(true, this.volAt(cx, cy));
        this.fx.shock(cx, cy, 160, "#8fd3ff", 0.45);
        for (const e of this.enemies) {
          if (!e.alive || e.kind === "boss" || e.kind === "moloh" || e.kind === "ship" || dist(e.x, e.y, cx, cy) > 160 + e.radius) continue;
          e.st.stunT = Math.max(e.st.stunT, 2);
          this.crackle(e.x, e.y, 18);
        }
        if (byPlayer) {
          this.addScore(60, cx, cy);
          this.addMoney(15, cx, cy - 20);
        }
      } else if (o.cast !== undefined) {
        // застывший бетон: без награды, иначе его выгодно фармить
        this.fx.dirt(cx, cy, at?.a ?? 0, 1);
        this.sfx.clang(this.volAt(cx, cy) * 0.4);
      } else if (o.look) {
        this.collapse(o, cx, cy, byPlayer);
      } else {
        this.fx.crateBreak(cx, cy, Math.max(o.w, o.h));
        this.sfx.wood(this.volAt(cx, cy));
        if (byPlayer) {
          this.addScore(10, cx, cy);
          this.addMoney(10, cx, cy - 20);
        }
        if (Math.random() < 0.08) this.pickups.push({ x: cx, y: cy, t: 0 });
      }
    } else if (at) {
      if (o.look === "box" || o.look === "fuel") this.fx.armorHit(at.x, at.y, at.a, at.k);
      else if (o.look) {
        this.fx.dirt(at.x, at.y, at.a, at.k);
        if (!STONY.has(o.look)) this.fx.crateHit(at.x, at.y, at.a, at.k);
      } else if (o.kind === "crate") this.fx.crateHit(at.x, at.y, at.a, at.k);
      else if (o.cast !== undefined) this.fx.dirt(at.x, at.y, at.a, at.k * 0.6);
      else this.fx.armorHit(at.x, at.y, at.a, at.k * 0.5);
    }
  }

  // укрытие комнаты-места рушится: обломки, пыль, обходы открываются сразу
  private collapse(o: Obstacle, cx: number, cy: number, byPlayer: boolean) {
    if (o.look === "fuel") {
      // цистерна: главный взрыв и две вспышки вслед по концам бака
      const s = this.sceneAt(cy);
      if (s) sceneCollapse(s, o);
      this.pendingBlasts.push({ kind: "tank", x: cx, y: cy, t: 0.05 }, { kind: "flash", x: cx - 62, y: cy, t: 0.16 }, { kind: "flash", x: cx + 62, y: cy, t: 0.28 });
      if (byPlayer) this.addScore(25, cx, cy);
      this.navBuildT = Math.min(this.navBuildT, 0.1);
      return;
    }
    const house = o.look === "house";
    const metal = o.look === "box";
    const big = house || metal;
    const vol = this.volAt(cx, cy);
    const s = this.sceneAt(cy);
    if (s) sceneCollapse(s, o);
    for (let i = 0; i < (house ? 9 : metal ? 5 : 1); i++) {
      const x = big ? o.x + Math.random() * o.w : cx;
      const y = big ? o.y + Math.random() * o.h : cy;
      this.fx.debris(x, y, big ? 1.6 : 1);
      this.fx.puff(x, y, big ? 4 : 3, big ? 16 : 8, metal ? "#4a443a" : "#a08f72");
    }
    if (big) {
      this.fx.shock(cx, cy, Math.max(o.w, o.h) * 0.7, metal ? "#ffb060" : "#d8c39a", 0.45);
      this.sfx.explosion(true, vol * 0.7);
      this.shake += house ? 9 : 6;
    }
    if (metal) {
      for (const k of [0.25, 0.75]) this.fx.armorHit(o.x + o.w * k, cy, Math.random() * TAU, 1);
      this.sfx.clang(vol);
    } else if (o.look && STONY.has(o.look)) this.sfx.explosion(false, vol * 0.35);
    else this.sfx.wood(vol);
    if (byPlayer) this.addScore(house ? 40 : metal ? 20 : 5, cx, cy);
    this.navBuildT = Math.min(this.navBuildT, 0.1);
  }

  private sceneAt(y: number): Scene | undefined {
    return this.roomMode() ? sceneAt((this.map as RoomMap).room.scenes, y) : undefined;
  }

  private sceneEv: SceneEvents = {
    wood: (x, y) => {
      this.fx.crateHit(x, y, Math.random() * TAU, 0.5);
      this.sfx.wood(this.volAt(x, y) * 0.6);
      if (dist(x, y, this.player.x, this.player.y) < 120) this.shake += 1.5;
    },
    thud: (x, y) => {
      this.fx.dirt(x, y, Math.random() * TAU, 0.6);
      this.sfx.wood(this.volAt(x, y) * 0.35);
    },
    rumble: () => this.sfx.explosion(true, 0.05),
    exit: () => this.roomExit || this.exitOpen,
    fighting: () => this.screen === "playing" && !this.tut && !this.roomExit && this.enemies.some((e) => e.alive),
    beep: (x, y) => this.sfx.clang(this.volAt(x, y) * 0.5),
    free: (q) => {
      const near = (r: Rect, pad: number) => q.x < r.x + r.w + pad && q.x + q.w > r.x - pad && q.y < r.y + r.h + pad && q.y + q.h > r.y - pad;
      const at = (v: Vec, pad: number) => near({ x: v.x, y: v.y, w: 0, h: 0 }, pad);
      return (
        // контейнер не должен оставить щель, в которую игрок не пролезет
        !this.map.obstacles.some((o) => !o.destroyed && rectGap(q, o) < LANE) &&
        !this.map.spawns.some((v) => at(v, 60)) &&
        !this.pickups.some((v) => at(v, 16)) &&
        !this.chests.some((v) => at(v, 30))
      );
    },
    drop: (q, shade) => this.craneDrop(q, shade),
  };

  // контейнер с мостового крана: бьёт всех, кто не отъехал, и остаётся укрытием
  private craneDrop(q: Rect, shade: number) {
    const cx = q.x + q.w / 2;
    const cy = q.y + q.h / 2;
    const under = [this.player, ...this.enemies].filter((t) => t.alive && !isAir(t) && !t.ride && inRect(t.x, t.y, q, t.radius * 0.7));
    for (const t of under) {
      if (t === this.player) this.damagePlayer(22 * (1 + 0.08 * (this.shownWave() - 1)));
      else this.damageEnemy(t, 200);
    }

    const o: Obstacle = { ...q, kind: "crate", hp: 170, maxHp: 170, destroyed: false, shade, look: "box" };
    this.map.obstacles.push(o);
    for (const t of under) {
      if (!t.alive) continue;
      const side = Math.min(t.x - q.x, q.x + q.w - t.x);
      const up = Math.min(t.y - q.y, q.y + q.h - t.y);
      if (up <= side) t.y = t.y < cy ? q.y - t.radius - 2 : q.y + q.h + t.radius + 2;
      else t.x = t.x < cx ? q.x - t.radius - 2 : q.x + q.w + t.radius + 2;
    }
    for (const k of [0.1, 0.5, 0.9]) this.puffSmoke(q.x + q.w * k, q.y + q.h, 4);
    this.fx.shock(cx, cy, 120, "#ffb060", 0.4);
    this.sfx.clang(this.volAt(cx, cy));
    this.sfx.explosion(true, this.volAt(cx, cy) * 0.5);
    this.shake += dist(cx, cy, this.player.x, this.player.y) < 500 ? 8 : 3;
    this.buildNav();
  }

  private updateScenes(dt: number) {
    const scenes = this.roomMode() ? (this.map as RoomMap).room.scenes : undefined;
    if (!scenes?.length) return;
    const tanks = [this.player, ...this.enemies];
    for (const s of scenes) updateScene(s, tanks, dt, this.sceneEv);
  }

  // сам взрыв разрушенной бочки или баллона (сразу или из очереди цепной реакции)
  private obstacleBlast(kind: ObstacleKind | "tank" | "flash", cx: number, cy: number) {
    if (kind === "barrel") {
      this.explosion(cx, cy, 45, 95, "barrel");
    } else if (kind === "flash") {
      this.explosionVisual(cx, cy, 80, true);
      this.sfx.explosion(true, this.volAt(cx, cy) * 0.8);
      this.shake += 5;
    } else if (kind === "tank") {
      // огонь достаёт и вертолёт над цистерной; врагам достаётся сильнее, чем игроку
      this.explosion(cx, cy, 55, 140, "barrel");
      this.fx.shock(cx, cy, 170, "#ffb84a", 0.5);
      for (const e of this.enemies) {
        if (!e.alive || dist(e.x, e.y, cx, cy) > 150 + e.radius) continue;
        this.tagged("barrel", () => this.damageEnemy(e, 70));
        if (e.alive && !isAir(e)) this.applyBurn(e, 14);
      }
      this.shake += 8;
    } else if (kind === "gas") {
      this.explosion(cx, cy, 140, 110, "barrel");
      this.fx.shock(cx, cy, 130, "#ffb84a", 0.4);
      for (const e of this.enemies) {
        if (e.alive && !isAir(e) && dist(e.x, e.y, cx, cy) < 110 + e.radius) this.applyBurn(e, 14);
      }
      this.shake += 6;
    }
  }

  private explosion(
    x: number,
    y: number,
    dmg: number,
    radius: number,
    source: "player" | "enemy" | "barrel",
    opts?: ExplosionOpts,
  ) {
    const tag = source === "barrel" ? "barrel" : this.dmgTag === "other" && opts?.src ? opts.src : this.dmgTag;
    this.tagged(tag, () => this.explosionBody(x, y, dmg, radius, source, opts));
  }

  private explosionBody(
    x: number,
    y: number,
    dmg: number,
    radius: number,
    source: "player" | "enemy" | "barrel",
    opts?: ExplosionOpts,
  ) {
    if (opts?.quiet) {
      this.smallBlastVisual(x, y, radius);
      this.sfx.explosion(false, this.volAt(x, y) * 0.35);
      this.shake += 1;
    } else {
      this.explosionVisual(x, y, radius, radius >= 70 || source !== "player");
      this.sfx.explosion(radius > 80, this.volAt(x, y));
      this.shake += radius > 80 ? 10 : 6;
    }

    const hit: Tank[] = [];
    const hurtTank = (t: Tank, factor: number): boolean => {
      const d = dist(x, y, t.x, t.y);
      if (d > radius + t.radius) return false;
      const falloff = 1 - clamp((d - t.radius) / radius, 0, 1) * 0.65;
      const amount = dmg * falloff * factor;
      if (amount < 1) return false;
      // «Крепость-II» держит взрывы лучше
      if (t.kind === "player") this.damagePlayer(amount * (this.mk2 && this.hull === "heavy" ? (this.mk3 ? 0.6 : 0.7) : 1), opts?.owner ?? null, source === "player");
      else {
        this.damageEnemy(t, amount, false, source === "player" ? this.armorPen() : 0);
        hit.push(t);
      }
      return true;
    };

    let molohHit = false; // стена «Молоха» — одна цель: взрыв ранит её один раз
    let shipHit = false; // корабль тоже
    for (const e of this.enemies) {
      if (!e.alive) continue;
      // свои разрывы босса его не ранят
      if (source === "enemy" && (e.kind === "boss" || e.kind === "moloh" || e.kind === "ship")) continue;
      if (e.kind === "moloh" && e.mpart !== "cart" && e.mpart !== "rocket") {
        if (!molohHit && hurtTank(e, 1)) molohHit = true;
        continue;
      }
      if (e.kind === "ship") {
        if (!shipHit && hurtTank(e, 1)) shipHit = true;
        continue;
      }
      const factor = source === "enemy" ? 0.5 : 1;
      hurtTank(e, factor);
    }
    if (this.player.alive && !opts?.noSelf) {
      const factor = source === "player" ? 0.35 : 1;
      hurtTank(this.player, factor);
    }
    if (source === "player") {
      // «Брызги»: взрыв в кислотной луже разбрызгивает её
      if (this.modLevel("acid") > 0 && this.modLevel("blast") > 0) {
        const pd = this.puddleAt(x, y);
        if (pd && !pd.splashed) {
          pd.splashed = true;
          pd.r = Math.min(pd.r * 1.5, PUDDLE_MAX_R * 1.15);
          this.comboFx("splash", pd.x, pd.y, pd.r);
        }
      }
      if (opts?.src) this.onAreaHit(x, y, dmg, radius, opts, hit);
    }
    for (const o of this.map.obstacles) {
      if (o.destroyed || o.kind === "steel") continue;
      const cx = o.x + o.w / 2;
      const cy = o.y + o.h / 2;
      if (dist(x, y, cx, cy) < radius + Math.max(o.w, o.h) / 2) {
        this.damageObstacle(o, dmg * 0.9, source === "player", true);
      }
    }
    const scene = radius >= 40 ? this.sceneAt(y) : undefined;
    if (scene) sceneBlast(scene, x, y, radius, this.sceneEv);
  }

  // trueDmg — периодический урон кислоты: броня его не режет
  // pen — доля брони, которую снаряд не замечает (пробивные)
  private damageEnemy(e: Tank, dmg: number, trueDmg = false, pen = 0) {
    if (!e.alive) return;
    if (e.kind === "moloh") {
      this.damageMoloh(e, dmg, trueDmg, pen);
      return;
    }
    if (e.kind === "ship") {
      if (this.sub && this.sub.parts.includes(e)) this.damageSub(e, dmg, trueDmg, pen);
      else if (this.colossus && this.colossus.parts.includes(e)) this.damageColossus(e, dmg, trueDmg, pen);
      else this.damageShip(e, dmg, trueDmg, pen);
      return;
    }
    // «Крот» под землёй неуязвим; бур спереди держит удар, корма слабая
    if (e.buried) return;
    dmg *= this.beamMul(e.x, e.y);
    if (e.kind === "mole") {
      const toP = Math.atan2(this.player.y - e.y, this.player.x - e.x);
      const off = Math.abs(angDiff(e.hull, toP));
      dmg *= off < 0.8 ? 0.5 : off > Math.PI - 0.95 ? 1.3 : 1;
    }
    // «Заслон»: удар спереди принимает щит
    if (e.kind === "guard" && this.guardAbsorb(e, this.player.x, this.player.y, dmg)) return;
    // «Факел»: попадание со стороны кормы рвёт бак (один раз)
    let blow = false;
    if (e.kind === "flamer" && !e.tankBlown) {
      const toP = Math.atan2(this.player.y - e.y, this.player.x - e.x);
      if (Math.abs(angDiff(e.hull + Math.PI, toP)) < 0.9) blow = e.tankBlown = true;
    }
    // 3-й уровень кислоты разъедает броню на 30%, «Термошок» на 50%
    let armor = e.st.acidT > 0 && e.st.acidArmor ? e.armor * 0.7 : e.armor;
    if (e.st.armorBreakT > 0) armor *= 0.5;
    armor *= 1 - pen;
    // 3-й уровень масла: враг на масле получает +15% урона
    if (e.st.oilT > 0 && this.hullLevel("oil") >= 3) dmg *= 1.15;
    // у большого босса уязвима корма: игрок за кормой бьёт в 1.5 раза сильнее
    let rear = false;
    if (e.kind === "boss" || e.kind === "welder") {
      const toP = Math.atan2(this.player.y - e.y, this.player.x - e.x);
      rear = Math.abs(angDiff(e.hull + Math.PI, toP)) < 0.95;
      if (rear) dmg *= 1.5;
    }
    // часть урона проходит всегда: иначе пулемёт и молнии не берут тяжёлых
    dmg = trueDmg ? dmg : Math.max(dmg * ARMOR_PASS, dmg - armor);
    e.hp -= dmg;
    this.runDmg(dmg);
    if (e.kind === "crane" && e.zs === "pull") e.zacc = (e.zacc ?? 0) + dmg;
    e.hitFlash = 0.12;
    if (dmg >= 15) {
      this.texts.push({
        x: e.x + (Math.random() - 0.5) * 14,
        y: e.y - e.radius - 6,
        text: `-${Math.round(dmg)}`,
        color: rear ? "#ff9a5c" : "#ffe9a8",
        life: 0.7,
        maxLife: 0.7,
        size: 12,
      });
    }
    if (e.hp <= 0) {
      e.alive = false;
      if (e.ride) {
        this.texts.push({ x: e.x, y: e.y - 40, text: t("НА ВЫЕЗДЕ!"), color: "#ffd27a", life: 1.1, maxLife: 1.1, size: 14 });
        this.addScore(50, e.x, e.y - 58);
      }
      this.kills++;
      this.runKill();
      if (e.kind === "boss") {
        this.run.bosses.push("«Цитадель»");
        this.unlock("citadel");
      }
      else if (this.location === 1 && e.kind === "heli") this.run.bosses.push("Вертолёт");
      else if (this.location === 1 && e.kind === "super") this.run.bosses.push("«Бункер»");
      if (e.kind !== "player") this.addXp(ENEMY_XP[e.kind as EnemyKind], e.x, e.y);
      if (e.kind === "boss") {
        this.bossDown(e);
      } else if (e.kind === "super") {
        this.explosionVisual(e.x, e.y, 140, true);
        this.explosionVisual(e.x + 20, e.y - 14, 80, true);
        this.sfx.explosion(true, this.volAt(e.x, e.y));
        this.shake += 14;
        this.pickups.push({ x: e.x - 20, y: e.y, t: 0 });
        this.pickups.push({ x: e.x + 20, y: e.y, t: 0 });
        if (this.dropsChest(e)) this.chests.push({ x: e.x, y: e.y + 26, t: 0 });
      } else if (e.kind === "heli") {
        this.explosionVisual(e.x, e.y, 90, true);
        this.sfx.explosion(true, this.volAt(e.x, e.y));
        this.shake += 8;
        this.pickups.push({ x: e.x - 18, y: e.y, t: 0 });
        this.pickups.push({ x: e.x + 18, y: e.y, t: 0 });
        if (this.dropsChest(e)) this.chests.push({ x: e.x, y: e.y + 26, t: 0 });
      } else if (e.kind === "car" || e.kind === "mole") {
        this.explosionVisual(e.x, e.y, 120, true);
        this.sfx.explosion(true, this.volAt(e.x, e.y));
        this.shake += 12;
        const ar = this.armored;
        const won = e.kind === "mole" || (!!ar && ar.cars.every((c) => !c.alive));
        if (won) {
          const oy = e.kind === "car" ? 70 : 30;
          this.pickups.push({ x: e.x - 24, y: e.y + oy, t: 0 });
          this.pickups.push({ x: e.x + 24, y: e.y + oy, t: 0 });
          this.chests.push({ x: e.x, y: e.y + oy + 30, t: 0 });
          if (ar) {
            ar.done = true;
            this.addMoney(300, e.x, e.y - 40);
          }
          this.run.bosses.push(e.kind === "mole" ? "«Крот»" : "Бронепоезд «Гром»");
          this.unlock(e.kind === "mole" ? "mole" : "grom");
          this.showBanner(e.kind === "mole" ? t("«КРОТ» УНИЧТОЖЕН") : t("БРОНЕПОЕЗД РАЗБИТ"), t("мини-босс повержен"));
        }
      } else {
        this.explosionVisual(e.x, e.y, 60, true);
        if (!isAir(e)) this.fx.tankDeath(e.x, e.y, e.turret, e.radius);
        this.sfx.explosion(true, this.volAt(e.x, e.y));
      }
      const scene = isAir(e) || e.kind === "boss" ? undefined : this.sceneAt(e.y);
      if (scene) sceneWreck(scene, e); // остов рисуется со своей гарью
      else this.decals.push({ x: e.x, y: e.y, r: 30 + e.radius, a: isAir(e) ? 0.15 : 0.4 });
      if (this.decals.length > 70) this.decals.shift();
      this.addScore(e.score, e.x, e.y);
      if (!e.mini) this.addMoney(Math.round(ENEMY_STATS[e.kind as EnemyKind].money * 0.75), e.x, e.y - 22);
      this.onLegendaryKill(e);
      this.onEpicKill(e);
      // горящий враг при смерти поджигает соседей
      if (e.st.burnT > 0 && e.st.burnDps > 0) {
        for (const o of this.enemies) {
          if (o.alive && dist(o.x, o.y, e.x, e.y) < 60 + o.radius + e.radius) this.applyBurn(o, e.st.burnDps);
        }
        this.fx.shock(e.x, e.y, 60 + e.radius, "#ff7a3a", 0.35);
      }
      // «Тягач» всегда оставляет ремкомплект
      if (e.kind === "medic") this.pickups.push({ x: e.x + 14, y: e.y, t: 0 });
      if (!isAir(e) && !e.mini && Math.random() < 0.25)
        this.pickups.push({ x: e.x, y: e.y, t: 0 });
      // «Ремонт + Кислота»: металлолом из погибших в кислоте идёт на ремонт
      if (e.st.acidT > 0 && this.hullLevel("repair") && this.modLevel("acid") && this.player.alive) {
        const p = this.player;
        p.hp = Math.min(p.maxHp, p.hp + 5);
        this.texts.push({ x: p.x, y: p.y - 26, text: "+5 HP", color: "#8ee6a1", life: 0.7, maxLife: 0.7, size: 11 });
        this.comboFx("recycling", e.x, e.y, 36);
      }
    }
    if (blow) this.blowFuelTank(e);
  }

  // from — стрелок (если известен), self — свой же взрыв: его щит не держит
  private damagePlayer(dmg: number, from: Tank | null = null, self = false) {
    const p = this.player;
    if (!p.alive) return;
    if (this.godMode || this.tut) return;
    // аварийная система: короткая неуязвимость
    if (this.invulnT > 0) return;
    if (!self) {
      this.breakStealth();
      if (this.shieldBlock(from)) {
        // «Накопитель»: удар в щит заряжает конденсатор вдвое
        this.chargeCapacitor(dmg, this.hullLevel("shield") > 0 ? 2 : 1);
        return;
      }
      this.chargeCapacitor(dmg, 1);
    }
    dmg *= Math.pow(ARMOR_STEP, this.upgrades.armor);
    dmg *= this.beamMul(p.x, p.y);
    // «Ветеран-II»: экраны; у «Ветерана-III» толще
    if (this.mk2 && this.hull === "medium") dmg *= this.mk3 ? 0.85 : 0.88;
    // «Трофейная броня»: щит съедает урон первым
    if (this.epicShield > 0) {
      const a = Math.min(this.epicShield, dmg);
      this.epicShield -= a;
      dmg -= a;
      this.sparks(p.x, p.y, 3, "#c58cff");
      if (dmg <= 0) return;
    }
    this.run.taken += Math.min(dmg, Math.max(0, p.hp));
    this.waveHurt = true;
    p.hp -= dmg;
    p.lastDamageT = this.time;
    p.hitFlash = 0.18;
    this.shake += 4;
    this.sfx.playerHit(dmg / p.maxHp);
    this.tryEmergency();
    const rb = this.hullLevel("reactive");
    if (!self && rb && this.reactiveT <= 0 && p.hp > 0) this.reactiveBurst(rb);
    if (p.hp <= 0) {
      p.hp = 0;
      p.alive = false;
      this.explosionVisual(p.x, p.y, 80, true);
      this.sfx.explosion(true, 1);
      this.decals.push({ x: p.x, y: p.y, r: 55, a: 0.45 });
      this.screen = "gameover";
      this.saveRecord();
      saveMeta(this.meta);
      this.mouse.down = false;
      this.emitHud();
    }
  }

  private addScore(v: number, x: number, y: number) {
    this.score += v;
    this.texts.push({
      x,
      y: y - 24,
      text: `+${v}`,
      color: "#8ee6a1",
      life: 0.9,
      maxLife: 0.9,
      size: 14,
    });
  }

  private addMoney(v: number, x: number, y: number) {
    this.money += v;
    this.texts.push({
      x,
      y: y - 24,
      text: `+${v}$`,
      color: "#ffd166",
      life: 1,
      maxLife: 1,
      size: 13,
    });
  }

  private apsInterceptFx(x: number, y: number) {
    this.fx.shock(x, y, 46, "#bfe3ff", 0.3);
    this.sparks(x, y, 12, "#9fd8ff");
    this.texts.push({
      x,
      y: y - 8,
      text: t("КАЗ"),
      color: "#9fd8ff",
      life: 0.8,
      maxLife: 0.8,
      size: 11,
    });
    this.sfx.clang(this.volAt(x, y));
    this.sfx.explosion(false, this.volAt(x, y) * 0.45);
    this.shake += 1.5;
  }

  // ---------- усиления башни ----------
  // Числа и правила по башням — в docs/design.md

  modLevel(id: ModId): number {
    const l = effLevel(this.modRank(id));
    // «Катализ»: усиления на уровень выше максимума
    return l && this.catalystT > 0 ? l + 1 : l;
  }

  // купленный уровень 1..4 (для магазина), без пересчёта в силу эффекта
  modRank(id: ModId): number {
    return (this.modCtx ?? this.mods).find((m) => m.id === id)?.level ?? 0;
  }

  // выполнить с другим набором усилений (дрон, мина, осколки брони)
  private withMods<T>(mods: ModSlot[] | null | undefined, fn: () => T): T {
    if (!mods) return fn();
    const prev = this.modCtx;
    this.modCtx = mods;
    try {
      return fn();
    } finally {
      this.modCtx = prev;
    }
  }

  // слот дрона или мины: усиление, которое уже стоит в башне, с его уровнем
  private ownedModSlot(id: ModId | null): ModSlot[] {
    if (!id) return [];
    const lv = this.mods.find((m) => m.id === id)?.level ?? 0;
    return lv ? [{ id, level: lv }] : [];
  }

  private dmgMul(): number {
    const cat = this.has("catalyst") ? 1 + 0.06 * this.comboN : 1;
    return (1 + DAMAGE_STEP * this.upgrades.damage) * (1 + LEVEL_DMG * (this.level - 1)) * cat;
  }

  xpNext(): number {
    return 40 + 30 * (this.level - 1);
  }

  private addXp(v: number, x: number, y: number) {
    if (this.level >= LEVEL_MAX) return;
    this.xp += v;
    this.texts.push({ x, y: y - 40, text: `+${v} XP`, color: "#9fd8ff", life: 0.9, maxLife: 0.9, size: 11 });
    while (this.level < LEVEL_MAX && this.xp >= this.xpNext()) {
      this.xp -= this.xpNext();
      this.level++;
      const p = this.player;
      p.maxHp += LEVEL_HP;
      p.hp = Math.min(p.maxHp, p.hp + LEVEL_HP + 15);
      this.texts.push({ x: p.x, y: p.y - 44, text: t("УРОВЕНЬ {n}", { n: this.level }), color: "#ffe08a", life: 1.6, maxLife: 1.6, size: 16 });
      this.fx.shock(p.x, p.y, p.radius + 60, "#ffe08a", 0.45);
      this.sparks(p.x, p.y, 18, "#ffe08a");
      this.sfx.synergy();
    }
    if (this.level >= LEVEL_MAX) this.xp = 0;
  }

  // разрывное усиление: у взрывных снарядов больше радиус и урон взрыва
  private splashBoost(spec: AmmoSpec): { dmg: number; r: number } {
    const lv = this.modLevel("blast");
    if (!lv || spec.splash <= 0) return { dmg: 1, r: 1 };
    const step = spec.kind === "mlrs" ? 0.15 : 0.25;
    return { dmg: 1 + 0.2 * lv, r: 1 + step * lv };
  }

  // ---- зажигательные, рикошет, пробивные, кассетные, кинетические ----

  private spdMul(): number {
    return (1 + 0.1 * this.upgrades.bulletspeed) * (this.modLevel("kinetic") ? 1.4 : 1);
  }

  // кинетические: +1% урона за каждые 10 px полёта
  private kineticMul(travel: number): number {
    const lv = this.modLevel("kinetic");
    if (!lv) return 1;
    return 1 + Math.min(0.4 + 0.15 * (lv - 1), travel * 0.001);
  }

  // какая доля брони врага не действует (пробивные)
  private armorPen(): number {
    const lv = this.modLevel("pierce");
    return lv >= 3 ? 1 : lv ? 0.5 : 0;
  }

  private burnPct(): number {
    return 0.15 + 0.05 * (Math.max(1, this.modLevel("fire")) - 1);
  }

  // поджог: dps — урон в секунду за стак
  private applyBurn(e: Tank, dps: number, stacks = 1) {
    if (!e.alive) return;
    const st = e.st;
    const max = this.modLevel("fire") >= 3 ? 4 : 3;
    st.burnStacks = Math.min(max, (st.burnT > 0 ? st.burnStacks : 0) + stacks);
    st.burnDps = st.burnT > 0 ? Math.max(st.burnDps, dps) : dps;
    st.burnT = 3;
  }

  // отскок от стены или края карты; vertical — стена слева или справа
  private wallBounce(b: Bullet, vertical: boolean): boolean {
    const src = b.src;
    const lv = this.modLevel("ricochet");
    if (!lv || !src) return false;
    // пулемёт и осколки («Шрапнель») отскакивают один раз
    const max = src === "mg" || src === "frag" ? 1 : Math.round(lv);
    if (src !== "frag" && !DIRECT_SRC.includes(src) && !AREA_SRC.includes(src)) return false;
    if ((b.bounces ?? 0) >= max) return false;
    b.bounces = (b.bounces ?? 0) + 1;
    b.x = clamp(b.px, 1, this.map.w - 1);
    b.y = clamp(b.py, 1, this.map.h - 1);
    if (vertical) b.vx = -b.vx;
    else b.vy = -b.vy;
    b.dmg *= 0.7;
    b.life = Math.max(b.life, 0.35);
    b.skip = undefined;
    // искры металла о бетон: сноп назад по отражённому ходу (угол падения восстанавливаем из скорости)
    this.fx.armorHit(b.x, b.y, vertical ? Math.atan2(b.vy, -b.vx) : Math.atan2(-b.vy, b.vx), 0.35);
    if (src === "frag") this.comboFx("shrapnel", b.x, b.y, 18);
    else {
      this.onBounce(b.x, b.y, b.dmg);
      // «Бильярд»: следующий толчок вдвое сильнее
      if (this.modLevel("knock")) b.billiard = true;
    }
    return true;
  }

  // ББ после попадания отскакивает в ближайшего врага
  private ricochetTo(b: Bullet, from: Tank): boolean {
    const lv = this.modLevel("ricochet");
    if (!lv || (b.bounces ?? 0) >= Math.round(lv)) return false;
    let best: Tank | null = null;
    let bd = 280;
    for (const t of this.enemies) {
      if (!t.alive || t === from) continue;
      const d = dist(b.x, b.y, t.x, t.y);
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    if (!best) return false;
    const sp = Math.hypot(b.vx, b.vy);
    const a = Math.atan2(best.y - b.y, best.x - b.x);
    b.vx = Math.cos(a) * sp;
    b.vy = Math.sin(a) * sp;
    b.bounces = (b.bounces ?? 0) + 1;
    b.dmg *= 0.7;
    b.life = Math.max(b.life, bd / sp + 0.1);
    b.skip = [from];
    this.onBounce(b.x, b.y, b.dmg);
    return true;
  }

  // «Цепная реакция»: каждый отскок бьёт молнией
  private onBounce(x: number, y: number, dmg: number) {
    if (!this.modLevel("electro")) return;
    this.electroBurst(x, y, null, 1, dmg * 0.35, 160);
    this.comboFx("chainReaction", x, y, 26);
  }

  private onPierce(b: Bullet, e: Tank, dmg: number) {
    b.pierced = (b.pierced ?? 0) + 1;
    (b.skip ??= []).push(e);
    // «Сверхзвук»: пробивание не снижает урон
    if (this.modLevel("kinetic")) this.comboFx("supersonic", e.x, e.y, 24);
    else b.dmg *= 0.75;
    // взрывной снаряд после пробития взорвётся в конце полёта, если не встретит цель
    if (b.splash > 0) b.fuse = true;
    // «Бронебойно-фугасный»: взрыв на каждом пробитом
    // (у прямых попаданий его уже дал blastOnHit, у взрывных снарядов — здесь)
    if (this.modLevel("blast")) {
      if (b.splash > 0) this.miniBlast(e.x, e.y, 38, dmg * 0.35);
      this.comboFx("apHe", e.x, e.y, 38);
    }
  }

  // кассетные: осколки веером по курсу a (spread — полуширина веера)
  private spawnFrags(x: number, y: number, a: number, spread: number, dmg: number, from: Tank | null, nAdd = 0) {
    const lv = this.modLevel("cluster");
    if (!lv) return;
    const n = Math.round(2 + lv + nAdd);
    if (n <= 0) return;
    const pct = 0.25 + 0.05 * (lv - 1);
    // осколки несут остальные усиления, но не кассету: иначе цепочка без конца
    const mods = (this.modCtx ?? this.mods).filter((m) => m.id !== "cluster");
    const volley = ++this.volleyId;
    for (let i = 0; i < n; i++) {
      const fa = a + (n > 1 ? (i / (n - 1) - 0.5) * 2 * spread : 0) + (Math.random() - 0.5) * 0.15;
      const sp = 460 + Math.random() * 80;
      this.bullets.push({
        x,
        y,
        px: x,
        py: y,
        vx: Math.cos(fa) * sp,
        vy: Math.sin(fa) * sp,
        dmg: dmg * pct,
        splash: 0,
        life: 0.3,
        hostile: false,
        air: false,
        color: "#ffd84a",
        big: false,
        src: "frag",
        volley,
        mods,
        skip: from ? [from] : undefined,
      });
    }
  }

  // прямое попадание снаряда без взрыва: ББ, пулемёт, дробовик, ледяной шип, осколок
  private onDirectHit(e: Tank, b: Bullet, hitDmg = b.dmg) {
    const src = b.src;
    if (!src || src === "sub") return;
    if (src === "spike") {
      this.addFrost(e, 1);
      return;
    }
    // осколок кассеты работает как дробина: эффекты ограничены его залпом
    const kind = src === "frag" ? "shotgun" : src;
    if (kind !== "ap" && kind !== "mg" && kind !== "shotgun") return;
    const st = e.st;
    const len = Math.hypot(b.vx, b.vy) || 1;
    // сколько дробин этого залпа уже попало в цель
    let pellets = 1;
    if (kind === "shotgun") {
      if (st.volley !== b.volley) {
        st.volley = b.volley ?? -1;
        st.volleyHits = 0;
        st.volleyFrost = 0;
      }
      pellets = ++st.volleyHits;
    }
    if (kind === "mg") st.hitN++;

    const el = this.modLevel("electro");
    if (el) {
      const pct = 0.25 + 0.1 * (el - 1);
      const n = 2 + (el - 1);
      if (kind === "ap") {
        this.electroBurst(e.x, e.y, e, n, b.dmg * pct, 140);
      } else if (kind === "mg") {
        // пулемёт копит заряд: каждое 5-е попадание — разряд
        this.mgCharge.n++;
        this.mgCharge.sum += b.dmg;
        if (this.mgCharge.n >= 5) {
          this.electroBurst(e.x, e.y, e, n, this.mgCharge.sum * pct, 140);
          this.mgCharge = { n: 0, sum: 0 };
        } else e.st.shockT = Math.max(e.st.shockT, 0.15);
      } else if (pellets === 4) {
        // «короткое замыкание»: 4 дробины в одну цель — молния по всем вокруг
        this.electroBurst(e.x, e.y, e, 99, b.dmg * 4 * pct, 150);
      } else if (b.ambush || Math.random() < 0.25) {
        this.electroBurst(e.x, e.y, e, 1, b.dmg * pct * 2, 140);
      } else e.st.shockT = Math.max(e.st.shockT, 0.15);
    }

    const ac = this.modLevel("acid");
    if (ac) {
      const rm = 1 + 0.3 * (ac - 1);
      const dm = 1 + 0.35 * (ac - 1);
      if (kind === "ap") {
        this.spawnPuddle(b.x, b.y, 35 * rm, 3, b.dmg * 0.2 * dm);
      } else if (kind === "mg") {
        this.applyAcid(e, b.dmg * dm);
        if (st.hitN % 15 === 0) this.spawnPuddle(e.x, e.y, 35 * rm, 3, b.dmg * dm);
      } else {
        this.applyAcid(e, b.dmg * 0.25 * dm);
        if (pellets === 3) this.spawnPuddle(e.x, e.y, 40 * rm, 3, b.dmg * 0.5 * dm);
      }
    }

    if (this.modLevel("cryo") && e.alive) {
      this.chill(e);
      if (kind === "ap") this.addFrost(e, 1);
      else if (kind === "mg") {
        if (st.hitN % 3 === 0) this.addFrost(e, 1);
      } else if (st.volleyFrost < 2) {
        // не больше 2 стаков за залп, иначе один выстрел сразу даёт взрыв
        st.volleyFrost++;
        this.addFrost(e, 1);
      }
    }

    const fl = this.modLevel("fire");
    if (fl) {
      const pct = this.burnPct();
      if (kind === "ap") this.applyBurn(e, b.dmg * pct);
      else if (kind === "mg") {
        if (st.hitN % 4 === 0) this.applyBurn(e, b.dmg * 4 * pct);
      } else if (pellets === 1) this.applyBurn(e, b.dmg * 2 * pct); // стак за залп
    }

    let disp = kind === "ap" ? 60 : kind === "mg" ? 6 : 25;
    if (this.modLevel("knock")) {
      // «Бильярд»: после отскока от стены толчок вдвое сильнее
      if (b.billiard) {
        disp *= 2;
        this.comboFx("billiard", e.x, e.y, 30);
      }
      // «Таранный снаряд»: толчок растёт вместе с уроном кинетических
      const km = this.kineticMul(b.travel ?? 0);
      if (km > 1) {
        disp *= km;
        if (km > 1.2) this.comboFx("ramShell", e.x, e.y, 30);
      }
    }
    if (e.alive) this.knock(e, b.vx / len, b.vy / len, disp, true);
    this.blastOnHit(b, b.x, b.y);

    // кассетные: ББ на каждом попадании, пулемёт на каждом 6-м, дробовик при 3 дробинах в цель
    if (src !== "frag" && this.modLevel("cluster")) {
      const go = kind === "ap" || (kind === "mg" && st.hitN % 6 === 0) || (kind === "shotgun" && pellets === 3);
      if (go) {
        const a = Math.atan2(b.vy, b.vx);
        this.spawnFrags(b.x + Math.cos(a) * 6, b.y + Math.sin(a) * 6, a, 0.7, hitDmg * (kind === "shotgun" ? 3 : kind === "mg" ? 4 : 1), e);
      }
    }
  }

  // снаряд без взрыва попал в препятствие
  private onImpact(b: Bullet, x: number, y: number) {
    const src = b.src;
    if (src !== "ap" && src !== "mg" && src !== "shotgun" && src !== "frag") return;
    const ac = this.modLevel("acid");
    if (ac && src === "ap") {
      this.spawnPuddle(x, y, 35 * (1 + 0.3 * (ac - 1)), 3, b.dmg * 0.2 * (1 + 0.35 * (ac - 1)));
    }
    this.blastOnHit(b, x, y);
  }

  private blastOnHit(b: Bullet, x: number, y: number) {
    const bl = this.modLevel("blast");
    if (!bl) return;
    const rm = 1 + 0.2 * (bl - 1);
    const pm = 0.1 * (bl - 1);
    if (b.src === "ap") this.miniBlast(x, y, 40 * rm, b.dmg * (0.35 + pm));
    // пулемёт: каждая 4-я пуля несёт взрыв за все 4, как у ББ
    else if (b.src === "mg" && b.mark) this.miniBlast(x, y, 28 * rm, b.dmg * 4 * (0.35 + pm));
    else if (b.src === "shotgun" || b.src === "frag") this.miniBlast(x, y, 22 * rm, b.dmg * (0.2 + pm));
  }

  // взрыв снаряда игрока: фугас, ракетница, «Град»
  private onAreaHit(
    x: number,
    y: number,
    dmg: number,
    radius: number,
    opts: ExplosionOpts,
    hit: Tank[],
  ) {
    const src = opts.src;
    if (src !== "he" && src !== "rocket" && src !== "mlrs") return;
    // эпицентр: цель прямого попадания или ближайший задетый
    let center = opts.primary && opts.primary.alive ? opts.primary : null;
    if (!center) {
      let bd = Infinity;
      for (const t of hit) {
        const d = dist(x, y, t.x, t.y);
        if (t.alive && d < bd) {
          bd = d;
          center = t;
        }
      }
    }

    const el = this.modLevel("electro");
    if (el) {
      const pct = (src === "he" ? 0.2 : 0.25) + 0.1 * (el - 1);
      if (src === "he") {
        this.electroBurst(x, y, null, 3 + (el - 1), dmg * pct, 140 + radius);
      } else if (src === "rocket") {
        this.electroBurst(x, y, null, 1 + (el - 1), dmg * pct, 140 + radius * 0.5);
      } else {
        if (opts.ambush || Math.random() < 0.3) this.electroBurst(x, y, null, 1, dmg * pct, 140);
        // «грозовой разряд» последней ракеты залпа
        if (opts.salvoLast) this.electroBurst(x, y, null, 99, dmg * 8 * 0.15, 240);
      }
    }

    const ac = this.modLevel("acid");
    if (ac) {
      const rm = 1 + 0.3 * (ac - 1);
      const dm = 1 + 0.35 * (ac - 1);
      if (src === "he") this.spawnPuddle(x, y, radius * 0.7 * rm, 5, dmg * 0.2 * dm);
      else if (src === "rocket") this.spawnPuddle(x, y, 30 * rm, 3, dmg * 0.2 * dm);
      else this.spawnPuddle(x, y, 30 * rm, 3, dmg * 0.1 * dm);
    }

    if (this.modLevel("cryo")) {
      for (const t of hit) {
        if (!t.alive) continue;
        this.chill(t);
        if (src === "he") this.addFrost(t, t === center ? 2 : 1);
        else if (src === "rocket") {
          if (t === center) this.addFrost(t, 2);
        } else this.addFrost(t, 1, 0.6);
      }
      if (src === "rocket") this.spawnSpikes(x, y, 2, center);
    }

    if (this.modLevel("knock")) {
      const disp = src === "he" ? 90 : src === "rocket" ? 40 : 18;
      for (const t of hit) {
        if (!t.alive) continue;
        const d = dist(x, y, t.x, t.y);
        const a = d > 1 ? Math.atan2(t.y - y, t.x - x) : Math.random() * TAU;
        this.knock(t, Math.cos(a), Math.sin(a), disp, true);
      }
    }

    if (this.modLevel("fire")) {
      const pct = this.burnPct() * (src === "mlrs" ? 0.6 : 1);
      for (const t of hit) this.applyBurn(t, dmg * pct);
    }

    // кассетные: фугас разбрасывает осколки во все стороны, ракета чуть меньше, «Град» редко
    if (this.modLevel("cluster") && (src !== "mlrs" || opts.ambush || Math.random() < 0.3)) {
      const nAdd = src === "he" ? 0 : src === "rocket" ? -1 : -2 - (this.modLevel("cluster") - 1);
      this.spawnFrags(x, y, Math.random() * TAU, Math.PI, dmg, null, nAdd);
    }

    // 3-й уровень разрывных: фугас разбрасывает 3 суббоеприпаса
    if (src === "he" && this.modLevel("blast") >= 3) {
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * TAU + Math.random() * 0.8;
        const sp = 260 + Math.random() * 120;
        this.bullets.push({
          x,
          y,
          px: x,
          py: y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          dmg: dmg * 0.35,
          splash: 40,
          life: 0.22,
          hostile: false,
          air: false,
          color: "#ffb36b",
          big: false,
          src: "sub",
          fuse: true,
          mods: this.modCtx ?? undefined,
        });
      }
    }
  }

  private railMods(
    pierced: Tank[],
    sx: number,
    sy: number,
    ex: number,
    ey: number,
    a: number,
    dmg: number,
    hitWall: boolean,
  ) {
    const el = this.modLevel("electro");
    if (el) {
      const pct = 0.25 + 0.1 * (el - 1);
      for (const t of pierced) this.electroBurst(t.x, t.y, t, 1, dmg * pct, 140);
      this.chainLightning(ex, ey, 3 + (el - 1), dmg * pct);
    }
    const ac = this.modLevel("acid");
    if (ac) {
      // кислотная полоса по всей длине луча
      this.puddles.push({
        x: (sx + ex) / 2,
        y: (sy + ey) / 2,
        r: 11 * (1 + 0.3 * (ac - 1)),
        t: 0,
        dur: 3,
        dps: dmg * 0.1 * (1 + 0.35 * (ac - 1)),
        armor: ac >= 3,
        splashed: false,
        line: { x1: sx, y1: sy, x2: ex, y2: ey },
      });
    }
    if (this.modLevel("cryo")) {
      for (const t of pierced) {
        if (!t.alive) continue;
        this.chill(t);
        this.addFrost(t, 2);
      }
    }
    for (const t of pierced) {
      if (t.alive) this.knock(t, Math.cos(a), Math.sin(a), 120, true);
    }
    const bl = this.modLevel("blast");
    if (bl) {
      const rm = 1 + 0.2 * (bl - 1);
      const pm = 0.1 * (bl - 1);
      for (const t of pierced) this.miniBlast(t.x, t.y, 30 * rm, dmg * (0.25 + pm));
      this.miniBlast(ex, ey, 60 * rm, dmg * (0.5 + pm));
      if (this.modLevel("pierce") && pierced.length) this.comboFx("apHe", ex, ey, 40);
    }
    if (this.modLevel("fire")) {
      for (const t of pierced) this.applyBurn(t, dmg * this.burnPct(), 2);
    }
    // кассетные: от стены осколки летят назад веером, в пустоте — вперёд
    if (this.modLevel("cluster")) {
      this.spawnFrags(ex, ey, hitWall ? a + Math.PI : a, 0.9, dmg * 0.6, null);
    }
  }

  private miniBlast(x: number, y: number, r: number, dmg: number) {
    this.explosion(x, y, dmg, r, "player", { src: "sub", quiet: true, noSelf: true });
  }

  // ---- электро ----

  private electroBurst(
    x: number,
    y: number,
    exclude: Tank | null,
    nIn: number,
    dmg: number,
    radius: number,
  ) {
    const n = Math.round(this.has("storm") ? nIn + 2 : nIn);
    // сначала разряд по самой цели: молнию видно, даже когда рядом никого нет
    if (exclude && exclude.alive) {
      const a = Math.random() * TAU;
      const r = exclude.radius + 14;
      this.zap(exclude.x + Math.cos(a) * r, exclude.y + Math.sin(a) * r, exclude, dmg * 0.5, true);
    }
    const targets = this.enemies
      .filter((t) => t.alive && t !== exclude && dist(x, y, t.x, t.y) < radius + t.radius)
      .sort((p, q) => dist(x, y, p.x, p.y) - dist(x, y, q.x, q.y))
      .slice(0, n);
    for (const t of targets) this.zap(x, y, t, dmg, true);
    if (!exclude && !targets.length) this.crackle(x, y, 22);
    this.sfx.zap(this.volAt(x, y));
  }

  // пустой разряд: молнии в никуда, без урона
  private crackle(x: number, y: number, r: number) {
    this.fx.crackle(x, y, r);
  }

  // синергия сработала: вспышка её цвета, имя подписывается не чаще раза в 2 с
  private comboFx(id: ComboId, x: number, y: number, r = 40) {
    const def = COMBO_DEFS[id];
    if (this.has("catalyst")) {
      if (this.catalystT <= 0) {
        const p = this.player;
        this.texts.push({ x: p.x, y: p.y - 40, text: t("КАТАЛИЗ"), color: "#ffe08a", life: 1, maxLife: 1, size: 12 });
      }
      this.catalystT = 3;
    }
    // «Призма»: при трёх усилениях синергия вызывает резонанс
    if (this.has("prism") && this.mods.length >= 3 && this.resonanceT <= 0) {
      this.resonanceT = 1;
      this.fx.prism(x, y, 70);
      this.explosion(x, y, this.gunDps() * 0.5, 60, "player", { src: "he", noSelf: true, quiet: true });
    }
    // эффект синергии: две её стихии, кольцо её цвета, плашка с названием не чаще раза в 2 с
    const last = this.comboT[id] ?? -99;
    const label = this.time - last > 2;
    if (label) this.comboT[id] = this.time;
    this.fx.synergy(x, y, def.parts, def.color, t(def.name), label);
    void r;
  }

  // id всего, что сейчас стоит в башне и корпусе
  private ownedIds(): string[] {
    return [...this.mods.map((m) => m.id), ...this.hullMods.map((m) => m.id)];
  }

  activeCombos(): ComboId[] {
    const owned = this.ownedIds();
    return COMBOS.filter((c) => owned.includes(c.parts[0]) && owned.includes(c.parts[1])).map((c) => c.id);
  }

  // после покупки: новые синергии показываются плашкой
  private checkNewCombos(before: ComboId[]) {
    const fresh = this.activeCombos().filter((id) => !before.includes(id));
    if (!fresh.length) return;
    this.synergyNew = { seq: ++this.synergySeq, ids: fresh };
    this.sfx.synergy();
    this.emitHud();
  }

  private chainLightning(x: number, y: number, jumps: number, dmg: number) {
    const used = new Set<Tank>();
    let cx = x;
    let cy = y;
    for (let i = 0; i < Math.round(jumps); i++) {
      let best: Tank | null = null;
      let bd = 200;
      const wallUsed = [...used].some((u) => this.isWall(u));
      for (const t of this.enemies) {
        if (!t.alive || used.has(t) || (wallUsed && this.isWall(t))) continue;
        const d = dist(cx, cy, t.x, t.y);
        if (d < bd) {
          bd = d;
          best = t;
        }
      }
      if (!best) break;
      used.add(best);
      this.zap(cx, cy, best, dmg, true);
      cx = best.x;
      cy = best.y;
    }
    if (used.size) this.sfx.zap(this.volAt(x, y));
  }

  // одна молния; spread — можно ли растечься по луже («Электролит»)
  // charge — молния копит заряды «Сердца бури» (шаровая молния их не копит)
  private zap(x: number, y: number, t: Tank, dmg: number, spread: boolean, charge = true) {
    let d = dmg;
    // связки молний работают, только если в башне стоят электро-патроны
    // (молнии теслы без них — просто урон)
    const electric = this.modLevel("electro") > 0;
    // «Сверхпроводимость»: по цели с изморозью молния бьёт сильнее и добавляет стак
    const frosty = electric && this.modLevel("cryo") > 0 && t.st.frost > 0;
    if (frosty) d *= 1.5;
    if (frosty) this.fx.bolt(x, y, t.x, t.y, "#e6fbff", 3.2, 0.2);
    else this.fx.bolt(x, y, t.x, t.y, "#8fd3ff", 2.2, 0.14);
    t.st.shockT = 0.35;
    if (frosty) this.comboFx("superconduct", t.x, t.y, 30);
    this.damageEnemy(t, d);
    if (frosty) this.addFrost(t, 1);
    if (charge && electric && t.alive && this.has("storm") && ++t.st.charge >= 3) {
      t.st.charge = 0;
      this.spawnBall(t);
    }
    if (spread && electric && this.modLevel("acid") > 0) {
      const pd = this.puddleAt(t.x, t.y);
      if (pd) {
        let hit = false;
        for (const o of this.enemies) {
          if (o.alive && o !== t && !isAir(o) && this.inPuddle(pd, o.x, o.y)) {
            this.fx.bolt(t.x, t.y, o.x, o.y, "#c6ff5a", 2.4, 0.16);
            this.zap(o.x, o.y, o, d * 0.6, false);
            hit = true;
          }
        }
        if (hit) this.comboFx("electrolyte", pd.x, pd.y, pd.r);
      }
    }
  }

  // ---- кислота ----

  private spawnPuddle(x: number, y: number, rIn: number, dur: number, dps: number) {
    const armor = this.modLevel("acid") >= 3;
    const r = Math.min(rIn, PUDDLE_MAX_R);
    // лужа рядом с существующей продлевает её, а не плодит новые
    for (const pd of this.puddles) {
      if (!pd.line && dist(pd.x, pd.y, x, y) < pd.r * 0.6) {
        pd.dur = Math.max(pd.dur, pd.t + dur);
        pd.dps = Math.max(pd.dps, dps);
        pd.r = Math.max(pd.r, r);
        return;
      }
    }
    this.puddles.push({ x, y, r, t: 0, dur, dps, armor, splashed: false });
    if (this.puddles.length > 40) this.puddles.shift();
  }

  private inPuddle(pd: Puddle, x: number, y: number): boolean {
    if (pd.line) return segPointDist(pd.line.x1, pd.line.y1, pd.line.x2, pd.line.y2, x, y) < pd.r;
    return dist(pd.x, pd.y, x, y) < pd.r;
  }

  private puddleAt(x: number, y: number): Puddle | null {
    for (const pd of this.puddles) if (this.inPuddle(pd, x, y)) return pd;
    return null;
  }

  private applyAcid(e: Tank, dps: number, armor = this.modLevel("acid") >= 3) {
    if (isAir(e)) return; // вертолёт над лужами не висит
    const st = e.st;
    st.acidDps = st.acidT > 0 ? Math.max(st.acidDps, dps) : dps;
    st.acidT = Math.max(st.acidT, 2);
    if (armor) st.acidArmor = true;
  }

  private updatePuddles(dt: number) {
    this.puddles = this.puddles.filter((pd) => (pd.t += dt) < pd.dur);
    if (this.has("acidlife")) {
      // лужи ползут к ближайшему врагу
      for (const pd of this.puddles) {
        if (pd.line) continue;
        let best: Tank | null = null;
        let bd = 320;
        for (const e of this.enemies) {
          if (!e.alive || isAir(e)) continue;
          const d = dist(pd.x, pd.y, e.x, e.y);
          if (d < bd) {
            bd = d;
            best = e;
          }
        }
        if (best && bd > 6) {
          pd.x += ((best.x - pd.x) / bd) * 28 * dt;
          pd.y += ((best.y - pd.y) / bd) * 28 * dt;
        }
      }
    }
    this.clouds = this.clouds.filter((c) => (c.t += dt) < c.dur);
    for (const e of this.enemies) {
      if (!e.alive || isAir(e)) continue;
      // «Напалм»: лужи горят, горение в луже не спадает
      const napalm = this.modLevel("fire") > 0 && this.modLevel("acid") > 0;
      for (const pd of this.puddles) {
        if (!this.inPuddle(pd, e.x, e.y)) continue;
        this.applyAcid(e, pd.dps, pd.armor);
        if (napalm) {
          if (e.st.burnT <= 0) {
            this.applyBurn(e, pd.dps * 0.75);
            this.comboFx("napalm", e.x, e.y, 26);
          } else e.st.burnT = Math.max(e.st.burnT, 1);
        }
      }
      for (const c of this.clouds) {
        if (dist(c.x, c.y, e.x, e.y) < c.r) {
          e.st.steamT = 0.3;
          // «Живая кислота» + «Пар»: пар разъедает броню
          if (this.has("acidlife")) this.applyAcid(e, e.st.acidDps, true);
        }
      }
    }
  }

  // ---- крио ----

  private chill(e: Tank) {
    const lv = this.modLevel("cryo");
    if (!lv) return;
    e.st.chill = 0.15 + 0.05 * (lv - 1);
    e.st.chillT = 2;
  }

  private addFrost(e: Tank, n: number, burstMul = 1) {
    if (!e.alive || this.modLevel("cryo") <= 0) return;
    const st = e.st;
    if (st.thawT > 0) return;
    // «Гололёд»: на масле изморозь копится вдвое быстрее
    if (st.oilT > 0 && this.hullLevel("oil")) {
      n *= 2;
      this.comboFx("oilIce", e.x, e.y, 24);
    }
    st.frost += n;
    st.frostT = 3;
    if (st.frost >= 5) this.iceBurst(e, burstMul);
  }

  private iceBurst(e: Tank, mul: number) {
    const st = e.st;
    const lv = Math.max(1, this.modLevel("cryo"));
    st.frost = 0;
    st.frostT = 0;
    st.thawT = 3; // ограничитель цепочки
    const x = e.x;
    const y = e.y;
    this.fx.ice(x, y, 70);
    this.texts.push({ x, y: y - e.radius - 4, text: t("ЛЁД"), color: "#bfe9ff", life: 0.8, maxLife: 0.8, size: 12 });
    this.sfx.freeze(this.volAt(x, y));
    this.shake += 3;
    // «Термошок»: лёд по горящему — двойной урон и броня вдвое слабее на 3 с
    if (st.burnT > 0 && this.modLevel("fire")) {
      mul *= 2;
      st.armorBreakT = 3;
      this.comboFx("thermoshock", x, y, 60);
    }
    this.damageEnemy(e, ICE_BASE * this.dmgMul() * (1 + 0.3 * (lv - 1)) * mul);
    this.spawnSpikes(x, y, 6, e);
    if (this.has("zero")) this.iceFields.push({ x, y, r: 75, t: 0, dur: 3, hit: new Set() });
    // «Пар»: ледяной взрыв в кислотной луже
    if (this.modLevel("acid") > 0 && this.puddleAt(x, y)) {
      this.clouds.push({ x, y, r: 80, t: 0, dur: 4 });
      this.comboFx("steam", x, y, 80);
    }
  }

  private spawnSpikes(x: number, y: number, n: number, from: Tank | null) {
    const off = (from?.radius ?? 8) + 6;
    const base = Math.random() * TAU;
    for (let i = 0; i < n; i++) {
      const a = base + (i / n) * TAU + (Math.random() - 0.5) * 0.3;
      const sx = x + Math.cos(a) * off;
      const sy = y + Math.sin(a) * off;
      this.bullets.push({
        x: sx,
        y: sy,
        px: sx,
        py: sy,
        vx: Math.cos(a) * 520,
        vy: Math.sin(a) * 520,
        dmg: SPIKE_DMG * this.dmgMul(),
        splash: 0,
        life: 0.4,
        hostile: false,
        air: false,
        color: "#cfefff",
        big: false,
        src: "spike",
        mods: this.modCtx ?? undefined,
      });
    }
  }

  // ---- отталкивание ----

  // fromMod — толчок от усиления (нужен его уровень), иначе фиксированный (рывок)
  private knock(e: Tank, dx: number, dy: number, disp: number, fromMod: boolean) {
    let d = disp;
    if (fromMod) {
      const lv = this.modLevel("knock");
      if (!lv) return;
      d *= 1 + 0.3 * (lv - 1);
    }
    const v = d * KNOCK_FRICTION * KNOCK_MASS[e.kind];
    if (v <= 0) return;
    e.st.kvx += dx * v;
    e.st.kvy += dy * v;
    e.st.knockBoom = false;
  }

  private knockImpact(e: Tank, speed: number, wall: boolean, other: Tank | null) {
    const st = e.st;
    const kn = this.modLevel("knock");
    if (wall) {
      // удар о стену — со 2-го уровня отталкивания
      if (speed > 200 && kn >= 2) {
        this.damageEnemy(e, speed * 0.06 * (1 + 0.25 * (kn - 2)));
        this.sparks(e.x, e.y, 8, "#e0c3ff");
        this.sfx.clang(this.volAt(e.x, e.y));
        this.shake += 1.5;
        // «Хрупкость»: промёрзший враг раскалывается о стену
        if (e.alive && this.modLevel("cryo") > 0 && st.frost >= 3) {
          this.comboFx("brittle", e.x, e.y, 50);
          // с «Абсолютным нулём» лёгкий танк разбивается сразу
          if (this.has("zero") && e.kind === "light") this.damageEnemy(e, e.hp + 1, true);
          else this.iceBurst(e, 1);
        }
      }
      st.kvx = 0;
      st.kvy = 0;
      return;
    }
    // «Таран»: отброшенный враг врезается в другого и взрывается
    if (other && speed > 200 && !st.knockBoom && kn && this.modLevel("blast")) {
      st.knockBoom = true;
      this.comboFx("bowling", e.x, e.y, 55);
      this.miniBlast(e.x, e.y, 50, 25 * this.dmgMul());
      st.kvx *= 0.3;
      st.kvy *= 0.3;
    }
  }

  // ---- состояния врага ----

  private updateStatus(e: Tank, dt: number) {
    const st = e.st;
    if (st.burnT > 0) {
      st.burnT -= dt;
      this.fx.burnOn(e.x, e.y, dt);
      st.burnAcc += st.burnDps * st.burnStacks * dt;
      // урон огня, как и кислоты, наносится порциями и броню не замечает
      if (st.burnAcc >= 5 || st.burnT <= 0) {
        const amount = st.burnAcc;
        st.burnAcc = 0;
        if (amount > 0.5) this.tagged("burn", () => this.damageEnemy(e, amount, true));
        if (!e.alive) return;
      }
      if (st.burnT <= 0) st.burnStacks = 0;
    }
    if (st.armorBreakT > 0) st.armorBreakT -= dt;
    if (st.oilT > 0) st.oilT -= dt;
    if (st.acidT > 0) {
      st.acidT -= dt;
      st.acidAcc += st.acidDps * dt;
      // урон кислоты копится и наносится порциями
      if (st.acidAcc >= 5 || st.acidT <= 0) {
        const amount = st.acidAcc;
        st.acidAcc = 0;
        if (amount > 0.5) this.tagged("acid", () => this.damageEnemy(e, amount, true));
        if (!e.alive) return;
      }
      if (st.acidT <= 0) {
        st.acidDps = 0;
        st.acidArmor = false;
      }
    }
    if (st.frost > 0) {
      st.frostT -= dt;
      if (st.frostT <= 0) st.frost = 0;
    }
    if (st.thawT > 0) st.thawT -= dt;
    if (st.chillT > 0) {
      st.chillT -= dt;
      if (st.chillT <= 0) st.chill = 0;
    }
    if (st.stunT > 0) st.stunT -= dt;
    if (st.steamT > 0) st.steamT -= dt;
    if (st.shockT > 0) st.shockT -= dt;
    if (st.frozenT > 0) st.frozenT -= dt;
    const kv = Math.hypot(st.kvx, st.kvy);
    if (kv > 4) {
      e.x += st.kvx * dt;
      e.y += st.kvy * dt;
      if (!isAir(e)) {
        const c = this.collideTank(e);
        if (c.wall || c.other) this.knockImpact(e, kv, c.wall, c.other);
      }
      // «Скольжение»: по маслу отброшенный враг тормозит вдвое медленнее
      const slide = st.oilT > 0 && this.hullLevel("oil") && this.modLevel("knock");
      if (slide && kv > 150) this.comboFx("oilSlide", e.x, e.y, 22);
      const f = Math.exp(-KNOCK_FRICTION * (slide ? 0.5 : 1) * dt);
      st.kvx *= f;
      st.kvy *= f;
    } else {
      st.kvx = 0;
      st.kvy = 0;
    }
  }

  private slowMul(e: Tank): number {
    const st = e.st;
    if (st.stunT > 0) return 0;
    const cold = st.chillT > 0 ? 1 - st.chill : 1;
    const acid = st.acidT > 0 && !isAir(e) ? 0.9 : 1;
    const oil = st.oilT > 0 ? 0.75 : 1;
    return cold * acid * oil;
  }

  private steamSpread(e: Tank): number {
    return e.st.steamT > 0 ? 0.35 : 0;
  }

  // ---------- легендарные усиления ----------
  // Описание — в types.ts (LEGENDARY_DEFS) и docs/design.md

  has(id: LegendaryId): boolean {
    return this.legendaries.includes(id);
  }

  modSlotsMax(): number {
    return this.has("prism") ? 3 : 2;
  }

  // shopAfter — открыт по концу волны, после выбора идём в магазин; boss — ящик выпал из босса
  private openLegendary(shopAfter: boolean, boss: boolean) {
    const legs = boss || TROPHY_LEGENDS ? shuffle(LEGENDARY_IDS.filter((id) => !this.has(id))) : [];
    const epics = shuffle(EPIC_IDS.filter((id) => !this.has(id)));
    if (!legs.length && !epics.length) {
      // всё собрано: ящик платит деньгами
      this.addMoney(500, this.player.x, this.player.y);
      if (shopAfter) this.screen = "shop";
      return;
    }
    // каждая карточка: эпик с шансом 60%, иначе легендарка (если в пуле что-то осталось);
    // за босса хотя бы одна легендарка есть всегда
    const offer: LegendaryId[] = [];
    const sure = boss ? Math.floor(Math.random() * 3) : -1;
    for (let i = 0; i < 3; i++) {
      const epic = epics.length > 0 && (!legs.length || (i !== sure && Math.random() < 0.6));
      const id = epic ? epics.shift() : legs.shift();
      if (id) offer.push(id);
    }
    this.legendaryOffer = offer;
    this.offerBoss = boss;
    this.shopAfterLegendary = shopAfter;
    this.screen = "legendary";
    this.mouse.down = false;
    this.sfx.synergy();
    this.emitHud();
  }

  chooseLegendary(id: LegendaryId) {
    if (this.screen !== "legendary" || !this.legendaryOffer?.includes(id)) return;
    this.legendaries.push(id);
    this.legendaryOffer = null;
    this.screen = this.shopAfterLegendary ? "shop" : "playing";
    this.shopAfterLegendary = false;
    this.sfx.pickup();
    this.emitHud();
  }

  private updateLegendary(dt: number) {
    if (this.catalystT > 0) this.catalystT -= dt;
    if (this.resonanceT > 0) this.resonanceT -= dt;
    const p = this.player;
    for (const c of this.chests) {
      c.t += dt;
      if (c.ride) c.ride = Math.max(0, c.ride - dt);
    }
    const chest = this.chests.findIndex((c) => p.alive && !c.ride && dist(c.x, c.y, p.x, p.y) < p.radius + 18);
    if (chest >= 0) {
      const [c] = this.chests.splice(chest, 1);
      const arena = this.sceneAt(c.y);
      if (arena?.kind === "pit") giftLift(arena, c.x, c.y, false);
      this.openLegendary(false, !c.found);
      return;
    }
    this.updateBalls(dt);
    this.updateIceFields(dt);
    this.updateSings(dt);
  }

  // шаровая молния: катится от врага к врагу, каждого бьёт один раз
  private spawnBall(from: Tank) {
    if (this.balls.length >= 4) return;
    this.balls.push({ x: from.x, y: from.y, life: 2.5, dmg: this.gunDps() * 0.6, hit: new Set([from]) });
    this.sfx.zap(this.volAt(from.x, from.y));
    // с «Электролитом» разряд проходит по всем лужам на экране
    if (this.modLevel("acid") > 0) {
      const v = this.view;
      for (const pd of this.puddles) {
        if (pd.x < this.cam.x || pd.y < this.cam.y || pd.x > this.cam.x + v.w / this.zoom || pd.y > this.cam.y + v.h / this.zoom) continue;
        let hit = false;
        for (const o of this.enemies) {
          if (o.alive && !isAir(o) && this.inPuddle(pd, o.x, o.y)) {
            this.zap(pd.x, pd.y, o, this.gunDps() * 0.3, false, false);
            hit = true;
          }
        }
        if (hit) this.comboFx("electrolyte", pd.x, pd.y, pd.r);
      }
    }
  }

  private updateBalls(dt: number) {
    const frosty = this.modLevel("cryo") > 0;
    this.balls = this.balls.filter((b) => {
      b.life -= dt;
      let best: Tank | null = null;
      let bd = 400;
      for (const e of this.enemies) {
        if (!e.alive || b.hit.has(e)) continue;
        const d = dist(b.x, b.y, e.x, e.y);
        if (d < bd) {
          bd = d;
          best = e;
        }
      }
      if (!best) return (b.life -= dt * 3) > 0; // целей нет — быстро гаснет
      const step = Math.min(bd, 260 * dt);
      b.x += ((best.x - b.x) / bd) * step;
      b.y += ((best.y - b.y) / bd) * step;
      if (bd < best.radius + 8) {
        b.hit.add(best);
        this.zap(b.x, b.y, best, b.dmg, true, false);
        // со «Сверхпроводимостью» шар морозит
        if (frosty) {
          this.chill(best);
          this.addFrost(best, 2);
          this.comboFx("superconduct", best.x, best.y, 30);
        }
        this.sfx.zap(this.volAt(b.x, b.y) * 0.7);
      }
      return b.life > 0;
    });
  }

  private updateIceFields(dt: number) {
    this.iceFields = this.iceFields.filter((f) => {
      f.t += dt;
      for (const e of this.enemies) {
        if (!e.alive || isAir(e) || f.hit.has(e)) continue;
        if (dist(f.x, f.y, e.x, e.y) > f.r + e.radius * 0.5) continue;
        f.hit.add(e);
        e.st.frozenT = 1.5;
        e.st.kvx = 0;
        e.st.kvy = 0;
      }
      return f.t < f.dur;
    });
  }

  private spawnSing(x: number, y: number) {
    this.sings.push({ x, y, t: 0, dur: 1 });
    this.sfx.freeze(this.volAt(x, y) * 0.6);
  }

  private updateSings(dt: number) {
    this.sings = this.sings.filter((g) => {
      g.t += dt;
      if (g.t < g.dur) {
        // стягивание: тяжёлых слабее, но всех хоть немного
        for (const e of this.enemies) {
          if (!e.alive || isAir(e)) continue;
          const d = dist(g.x, g.y, e.x, e.y);
          if (d > 170 || d < 10) continue;
          const v = 240 * Math.max(0.25, KNOCK_MASS[e.kind]);
          e.st.kvx = ((g.x - e.x) / d) * v;
          e.st.kvy = ((g.y - e.y) / d) * v;
          e.st.knockBoom = false; // «Кегли» могут сработать снова
        }
        return true;
      }
      this.explosion(g.x, g.y, this.gunDps() * 1.0, 110, "player", { src: "he", noSelf: true });
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const d = dist(g.x, g.y, e.x, e.y);
        if (d > 150) continue;
        const a = Math.atan2(e.y - g.y, e.x - g.x);
        this.knock(e, Math.cos(a), Math.sin(a), 110, false);
      }
      this.shake += 5;
      return false;
    });
  }

  // эпические усиления при убийстве врага
  private onEpicKill(e: Tank) {
    if (this.has("looter") && Math.random() < 0.15) this.pickups.push({ x: e.x, y: e.y, t: 0 });
    if (this.has("trophy") && ++this.waveKills % 10 === 0) {
      this.epicShield += 25;
      const p = this.player;
      this.texts.push({ x: p.x, y: p.y - 40, text: t("+25 щит"), color: "#c58cff", life: 1, maxLife: 1, size: 13 });
    }
  }

  // «Рикошетный рой»: снаряд перескакивает в ближайшего врага с половиной урона
  private swarmBounce(b: Bullet, from: Tank) {
    let best: Tank | null = null;
    let bd = 450;
    for (const o of this.enemies) {
      if (!o.alive || o === from || o.buried) continue;
      const d = dist(from.x, from.y, o.x, o.y);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    if (!best) return;
    const sp = Math.hypot(b.vx, b.vy) || 600;
    const a = Math.atan2(best.y - from.y, best.x - from.x);
    this.bullets.push({
      ...b,
      x: from.x,
      y: from.y,
      px: from.x,
      py: from.y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      dmg: b.dmg * 0.5,
      life: bd / sp + 0.2,
      bounced: true,
      sing: false,
      homing: false,
      target: undefined,
      pierced: 0,
      skip: [from],
    });
    this.sparks(from.x, from.y, 4, "#c58cff");
  }

  // последний босс своего вида в волне: ни живых на карте, ни ждущих в очереди появления
  // (на 12-й волне два вертолёта, второй может появиться уже после гибели первого)
  private lastOfKind(e: Tank): boolean {
    return !this.enemies.some((o) => o.alive && o.kind === e.kind) && !this.spawnQueue.some((q) => q.kind === e.kind);
  }

  // вертолёт и супертяж роняют ящик на Арене; в комнатах только на своей арене босса, дальше они обычные враги
  private dropsChest(e: Tank): boolean {
    return this.location === 1 && this.lastOfKind(e) && (!this.roomMode() || !!(this.map as RoomMap).room.boss);
  }

  private onLegendaryKill(e: Tank) {
    // замёрзший враг разлетается ледяными осколками
    if (this.has("zero") && e.st.frozenT > 0) {
      this.spawnSpikes(e.x, e.y, 8, e);
      this.fx.ice(e.x, e.y, 55);
    }
    // погибший в кислоте взрывается гейзером
    if (this.has("acidlife") && e.st.acidT > 0 && !isAir(e)) {
      const dps = Math.max(e.st.acidDps, 8);
      this.spawnPuddle(e.x, e.y, 60, 4, dps);
      this.fx.shock(e.x, e.y, 60, "#9be15d", 0.35);
      this.sparks(e.x, e.y, 14, "#b6f25f");
      // с «Брызгами» гейзер разбрасывает ещё 3 лужи
      if (this.modLevel("blast") > 0) {
        const base = Math.random() * TAU;
        for (let i = 0; i < 3; i++) {
          const a = base + (i / 3) * TAU;
          this.spawnPuddle(e.x + Math.cos(a) * 55, e.y + Math.sin(a) * 55, 30, 3, dps * 0.6);
        }
        this.comboFx("splash", e.x, e.y, 70);
      }
    }
  }

  // ---------- модули корпуса ----------
  // Числа и правила — в docs/design.md

  hullLevel(id: HullModId): number {
    return effLevel(this.hullRank(id));
  }

  hullRank(id: HullModId): number {
    return this.hullMods.find((m) => m.id === id)?.level ?? 0;
  }

  // примерный урон основной пушки в секунду: от него считается тесла
  private gunDps(): number {
    const spec = getAmmo(this.owned[this.ammoIndex]);
    const cd = spec.cooldown * Math.pow(RELOAD_STEP, this.upgrades.reload);
    const pellets = (spec.pellets ?? 1) * (spec.kind === "shotgun" ? SHOTGUN_HIT : 1);
    return (spec.damage * pellets * this.dmgMul()) / cd;
  }

  private updateRepair(dt: number) {
    const p = this.player;
    if (p.hp >= p.maxHp) return;
    const rl = this.hullLevel("repair");
    const delay = rl >= 3 ? 2 : rl ? 3 : 5;
    let rate = rl ? 10 + 2 * (rl - 1) : 6;
    // «Невидимость + Ремонт»: в невидимости чинимся вдвое быстрее
    if (rl && this.stealthOn) rate *= 2;
    if (this.time - p.lastDamageT > delay) {
      p.hp = Math.min(p.maxHp, p.hp + rate * dt);
    } else if (rl && this.hullLevel("shield") && !this.shield.broken && this.shield.charges >= this.shieldMax()) {
      // «Щит + Ремонт»: при полном щите ремонт идёт и в бою, на половине скорости
      p.hp = Math.min(p.maxHp, p.hp + rate * 0.5 * dt);
    }
  }

  // ---- щит ----

  shieldMax(): number {
    const sl = this.hullLevel("shield");
    if (!sl) return 0;
    return 3 + (sl >= 2 ? 1 : 0) + this.hullSpec().shieldBonus;
  }

  private updateShield(dt: number) {
    if (!this.hullLevel("shield")) return;
    const sh = this.shield;
    const max = this.shieldMax();
    if (sh.broken) {
      sh.cd -= dt;
      if (sh.cd <= 0) {
        sh.broken = false;
        sh.charges = max;
      }
    } else if (sh.charges < max && this.time - this.player.lastDamageT > 3) {
      sh.regenT += dt;
      if (sh.regenT >= 2) {
        sh.regenT = 0;
        sh.charges++;
      }
    }
  }

  // щит принял попадание; true — урон заблокирован
  private shieldBlock(from: Tank | null): boolean {
    const sh = this.shield;
    const sl = this.hullLevel("shield");
    if (!sl || sh.broken || sh.charges <= 0) return false;
    const p = this.player;
    sh.charges--;
    sh.regenT = 0;
    p.lastDamageT = this.time;
    this.fx.shock(p.x, p.y, p.radius + 18, undefined, 0.25);
    this.sparks(p.x, p.y, 6, "#7cc4ff");
    this.sfx.clang(0.8);
    // «Щит + Крио»: стрелок поблизости получает стак изморози
    if (from && from.alive && this.modLevel("cryo") && dist(from.x, from.y, p.x, p.y) < 300) {
      this.fx.frostRay(p.x, p.y, from.x, from.y);
      this.comboFx("frostShield", from.x, from.y, 30);
      this.chill(from);
      this.addFrost(from, 1);
    }
    if (sh.charges <= 0) {
      sh.broken = true;
      sh.cd = SHIELD_BROKEN_CD;
      this.texts.push({ x: p.x, y: p.y - 30, text: t("ЩИТ СЛОМАН"), color: "#7cc4ff", life: 1, maxLife: 1, size: 12 });
      // импульс разрушения: 3-й уровень, или сразу при отталкивающих снарядах
      const knockMod = this.modLevel("knock") > 0;
      if (sl >= 3 || knockMod) this.pulse(160, knockMod ? 105 : 70);
      if (knockMod) this.comboFx("impulse", p.x, p.y, 160);
    }
    return true;
  }

  // отталкивающая волна вокруг танка
  private pulse(r: number, disp: number) {
    const p = this.player;
    this.fx.shock(p.x, p.y, r, undefined, 0.35);
    this.shake += 3;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = dist(p.x, p.y, e.x, e.y);
      if (d > r + e.radius) continue;
      const a = Math.atan2(e.y - p.y, e.x - p.x);
      this.knock(e, Math.cos(a), Math.sin(a), disp, false);
    }
  }

  // ---- невидимость ----

  private updateStealth(dt: number) {
    const sv = this.hullLevel("stealth");
    if (!sv || this.stealthOn) return;
    this.stealthT += dt;
    if (this.stealthT < (sv >= 2 ? 4 : 5)) return;
    this.stealthOn = true;
    const p = this.player;
    // враги теряют цель и едут туда, где видели танк последним
    for (const e of this.enemies) {
      if (e.alive && e.ai !== "patrol") e.wander = { x: p.x, y: p.y };
    }
    this.puffSmoke(p.x, p.y, 4);
  }

  private breakStealth() {
    this.stealthOn = false;
    this.stealthT = 0;
  }

  // выстрел снимает невидимость; первый выстрел из неё — засада
  private consumeStealth(): number {
    if (!this.stealthOn) return 1;
    this.breakStealth();
    const p = this.player;
    this.texts.push({ x: p.x, y: p.y - 30, text: t("ЗАСАДА"), color: "#c9b8ff", life: 0.9, maxLife: 0.9, size: 13 });
    return this.hullLevel("stealth") >= 3 ? 2.5 : 2;
  }

  // ---- тесла ----

  private updateTesla(dt: number) {
    const tl = this.hullLevel("tesla");
    if (!tl) return;
    this.teslaT -= dt;
    if (this.teslaT > 0) return;
    this.teslaT = 0.8;
    this.teslaStrike(tl, false);
  }

  // all — разряд по всем в радиусе (после тарана)
  private teslaStrike(lvl: number, all: boolean) {
    const p = this.player;
    const r = 150 + 30 * (lvl - 1);
    const n = all ? 99 : Math.round(2 + (lvl - 1));
    const dmg = this.gunDps() * 0.2 * 0.8;
    const acid = this.modLevel("acid") > 0;
    const targets = this.enemies
      .filter((e) => {
        if (!e.alive) return false;
        if (dist(p.x, p.y, e.x, e.y) < r + e.radius) return true;
        // «Тесла + Кислота»: враг в луже, которая касается зоны теслы
        if (!acid || isAir(e)) return false;
        const pd = this.puddleAt(e.x, e.y);
        return !!pd && dist(p.x, p.y, pd.x, pd.y) < r + pd.r;
      })
      .sort((a, b) => dist(p.x, p.y, a.x, a.y) - dist(p.x, p.y, b.x, b.y))
      // «Перегрузка» (ЭМИ + тесла): оглушённые в зоне не считаются в лимит целей
      .filter((e, i) => i < n || (this.hullLevel("emp") > 0 && e.st.stunT > 0));
    if (this.hullLevel("emp") && targets.some((e, i) => i >= n)) this.comboFx("empTesla", p.x, p.y, r);
    for (const e of targets) {
      this.zap(p.x, p.y, e, dmg, true);
      // «Проводник»: цель за пределами зоны достали через лужу
      if (dist(p.x, p.y, e.x, e.y) >= r + e.radius) this.comboFx("conductor", e.x, e.y, 30);
    }
    if (targets.length) this.sfx.zap(0.7);
  }

  // ---- КАЗ ----

  kazCdMax(): number {
    // 3 уровня КАЗ: 12 → 8,5 → 5 с
    return 12 - 3.5 * (Math.max(1, this.hullLevel("aps")) - 1);
  }

  private onApsIntercept(b: Bullet) {
    // «КАЗ + Тесла»: перехват бьёт молнией в стрелка
    if (this.hullLevel("tesla") && b.owner && b.owner.alive) {
      this.zap(this.player.x, this.player.y, b.owner, this.gunDps() * 0.5, false);
      this.comboFx("counterZap", b.owner.x, b.owner.y, 30);
      this.sfx.zap(0.8);
    }
    // «КАЗ + Отталкивание»: малая отталкивающая волна
    if (this.modLevel("knock")) {
      this.pulse(120, 50);
      this.comboFx("apsWave", this.player.x, this.player.y, 120);
    }
  }

  // ---- дефлектор ----

  private deflectR(): number {
    return 100 + 15 * (this.hullLevel("deflector") - 1);
  }

  // вражеский снаряд вошёл в поле: замедляется и уходит в сторону, на 3-м уровне иногда отражается
  private deflect(b: Bullet) {
    const p = this.player;
    if (!p.alive || b.arc) return;
    const d = dist(b.x, b.y, p.x, p.y);
    if (d > this.deflectR()) return;
    b.deflected = true;
    const lv = this.hullLevel("deflector");
    // срабатывает не всегда: 35/45/55% снарядов, остальные летят как летели
    if (Math.random() >= 0.25 + 0.1 * lv) return;
    if (lv >= 3 && Math.random() < 0.2) {
      // отражение: снаряд разворачивается и летит во врагов
      b.vx = -b.vx;
      b.vy = -b.vy;
      b.hostile = false;
      b.reflected = true;
      b.owner = undefined;
      b.color = "#9fe8ff";
      b.life = Math.max(b.life, 1);
      this.fx.shock(b.x, b.y, 22, "#9fe8ff", 0.2);
      return;
    }
    // уводим снаряд от танка: поворот в ту сторону, куда он и так проходит
    const a = Math.atan2(b.vy, b.vx);
    const toP = Math.atan2(p.y - b.y, p.x - b.x);
    // 0.22 рад: снаряд, летевший точно в центр, на дистанции поля уходит примерно на корпус в сторону, задевающий всё равно может попасть
    const turn = angDiff(toP, a) >= 0 ? 0.22 : -0.22;
    const sp = Math.hypot(b.vx, b.vy) * 0.7;
    b.vx = Math.cos(a + turn) * sp;
    b.vy = Math.sin(a + turn) * sp;
    b.life /= 0.7; // медленнее, но долетает так же далеко
    this.sparks(b.x, b.y, 3, "#9fe8ff");
  }

  // ---- аварийная система ----

  private tryEmergency() {
    const lv = this.hullLevel("emergency");
    const p = this.player;
    if (!lv || this.emergencyLeft <= 0 || p.hp >= p.maxHp * 0.25) return;
    this.emergencyLeft--;
    p.hp = Math.max(p.hp, 1) + 35 + 15 * (lv - 1);
    p.hp = Math.min(p.hp, p.maxHp);
    this.invulnT = 1.5;
    this.fx.shock(p.x, p.y, p.radius + 70, "#ffd166", 0.5);
    this.sparks(p.x, p.y, 20, "#ffd166");
    this.texts.push({ x: p.x, y: p.y - 40, text: t("АВАРИЙНАЯ СИСТЕМА"), color: "#ffd166", life: 1.4, maxLife: 1.4, size: 13 });
    this.sfx.synergy();
    // «Последний рубеж»: щит восстанавливается
    if (this.hullLevel("shield")) {
      this.shield.broken = false;
      this.shield.charges = this.shieldMax();
      this.comboFx("lastStand", p.x, p.y, 70);
    }
  }

  // ---- ЭМИ ----

  empCdMax(): number {
    return 15 - 3 * (Math.max(1, this.hullLevel("emp")) - 1);
  }

  fireEmp() {
    const lv = this.hullLevel("emp");
    const p = this.player;
    if (!lv || this.empCd > 0 || !p.alive || this.screen !== "playing") return;
    this.empCd = this.empCdMax();
    const r = 200;
    const stun = 1.2 + 0.4 * (lv - 1);
    this.fx.shock(p.x, p.y, r, "#7fb8ff", 0.45);
    this.fx.shock(p.x, p.y, r * 0.6, "#e6f2ff", 0.3);
    this.crackle(p.x, p.y, 60);
    this.shake += 5;
    this.sfx.zap(1);
    // сжигаем вражеские снаряды в радиусе
    this.bullets = this.bullets.filter((b) => {
      if (!b.hostile || dist(b.x, b.y, p.x, p.y) > r) return true;
      this.sparks(b.x, b.y, 3, "#7fb8ff");
      return false;
    });
    const electro = this.modLevel("electro") > 0;
    let arcs = false;
    for (const e of this.enemies) {
      if (!e.alive || dist(p.x, p.y, e.x, e.y) > r + e.radius) continue;
      e.st.stunT = Math.max(e.st.stunT, stun);
      e.st.shockT = Math.max(e.st.shockT, stun);
      // «Грозовой импульс»: оглушённые получают молнию
      if (electro) {
        this.zap(p.x, p.y, e, this.gunDps() * 0.4, true);
        arcs = true;
      }
    }
    if (arcs) this.comboFx("empArc", p.x, p.y, r);
  }

  // ---- конденсатор ----

  private capCap(): number {
    return 1 + 0.25 * (Math.max(1, this.hullLevel("capacitor")) - 1);
  }

  // урон основного выстрела без бонусов: от него считается доля заряда
  private shotBase(spec: AmmoSpec): number {
    return spec.damage * (spec.pellets ?? 1) * this.dmgMul();
  }

  private chargeCapacitor(dmg: number, mul: number) {
    const lv = this.hullLevel("capacitor");
    if (!lv) return;
    const spec = getAmmo(this.owned[this.ammoIndex]);
    const max = this.shotBase(spec) * this.capCap();
    this.capCharge = Math.min(max, this.capCharge + dmg * (0.5 + 0.1 * (lv - 1)) * mul);
    if (mul > 1) this.comboFx("capShield", this.player.x, this.player.y, 30);
  }

  // множитель урона выстрела; заряд тратится целиком
  private dischargeCapacitor(spec: AmmoSpec): number {
    if (!this.hullLevel("capacitor") || this.capCharge <= 0) return 1;
    const base = this.shotBase(spec);
    const bonus = Math.min(this.capCap(), this.capCharge / base);
    this.capCharge = 0;
    const p = this.player;
    if (bonus > 0.3) {
      {
        const g = this.gunAt(p.turret, this.muzzle().tip);
        this.sparks(g.x, g.y, 8, "#f0a0ff");
      }
      this.texts.push({ x: p.x, y: p.y - 34, text: `+${Math.round(bonus * 100)}%`, color: "#f0a0ff", life: 0.8, maxLife: 0.8, size: 12 });
    }
    // «Разрядник»: выстрел с полным зарядом выпускает 4 молнии
    if (bonus >= this.capCap() - 0.01 && this.modLevel("electro")) {
      this.electroBurst(p.x, p.y, null, 4, base * 0.4, 320);
      this.comboFx("capArc", p.x, p.y, 40);
    }
    return 1 + bonus;
  }

  capacitorFrac(): number {
    if (!this.hullLevel("capacitor")) return 0;
    const spec = getAmmo(this.owned[this.ammoIndex]);
    return Math.min(1, this.capCharge / (this.shotBase(spec) * this.capCap()));
  }

  // ---- масляный распылитель ----

  private updateOil(dt: number) {
    const lv = this.hullLevel("oil");
    const p = this.player;
    if (lv && p.alive && dist(p.x, p.y, this.oilLast.x, this.oilLast.y) > 16) {
      this.oilLast = { x: p.x, y: p.y };
      // пятно ложится за кормой
      const bx = p.x - Math.cos(p.hull) * p.radius * 0.8;
      const by = p.y - Math.sin(p.hull) * p.radius * 0.8;
      this.oil.push({ x: bx, y: by, r: 16 + 4 * (lv - 1), t: 0, dur: 5 + (lv - 1), });
      if (this.oil.length > 160) this.oil.shift();
    }
    if (!this.oil.length) return;
    this.oil = this.oil.filter((o) => {
      if (o.fire) o.fire = Math.max(0, o.fire - dt);
      return (o.t += dt) < o.dur;
    });
    // «Горящий след»: масло горит
    const burning = lv > 0 && this.modLevel("fire") > 0;
    for (const e of this.enemies) {
      if (!e.alive || isAir(e)) continue;
      for (const o of this.oil) {
        if (dist(o.x, o.y, e.x, e.y) < o.r + e.radius * 0.5) {
          e.st.oilT = 0.3;
          if ((burning || (o.fire ?? 0) > 0) && e.st.burnT <= 0.5) {
            this.applyBurn(e, this.gunDps() * 0.12);
            if (burning) this.comboFx("oilFire", e.x, e.y, 24);
          }
          break;
        }
      }
    }
  }

  // таймеры модулей корпуса, которые идут сами
  private updateHullActives(dt: number) {
    if (this.empCd > 0) this.empCd = Math.max(0, this.empCd - dt);
    if (this.invulnT > 0) {
      this.invulnT -= dt;
      const p = this.player;
      // мигающий золотой контур, пока танк неуязвим
      if (Math.floor(this.invulnT * 8) !== Math.floor((this.invulnT + dt) * 8)) {
        this.fx.shock(p.x, p.y, p.radius + 14, "#ffd166", 0.2);
      }
    }
    // полный конденсатор искрит у ствола
    if (this.capacitorFrac() >= 1 && Math.random() < dt * 8) {
      const p = this.player;
      {
        const g = this.gunAt(p.turret, this.muzzle().tip);
        this.sparks(g.x, g.y, 1, "#f0a0ff");
      }
    }
  }

  // ---- реактивная броня ----

  private reactiveBurst(lvl: number) {
    const p = this.player;
    this.reactiveT = 1.5;
    const n = Math.round(4 + (lvl - 1));
    // осколки несут эффект первого слота башни
    const mods = this.mods.length ? [this.mods[0]] : [];
    const base = Math.random() * TAU;
    for (let i = 0; i < n; i++) {
      const a = base + (i / n) * TAU;
      const sx = p.x + Math.cos(a) * (p.radius + 6);
      const sy = p.y + Math.sin(a) * (p.radius + 6);
      this.bullets.push({
        x: sx,
        y: sy,
        px: sx,
        py: sy,
        vx: Math.cos(a) * 480,
        vy: Math.sin(a) * 480,
        dmg: 12 * this.dmgMul() * (1 + 0.25 * (lvl - 1)),
        splash: 0,
        life: 0.35,
        hostile: false,
        air: false,
        color: "#ffb08a",
        big: false,
        src: "ap",
        mods,
      });
    }
    this.sparks(p.x, p.y, 10, "#ffb08a");
  }

  // ---- постановщик мин ----

  private updateMineLayer(dt: number) {
    const ml = this.hullLevel("mines");
    if (ml) {
      this.mineT -= dt;
      if (this.mineT <= 0) {
        this.mineT = ml >= 2 ? 4 : 5;
        this.dropMine();
      }
    }
    const keep: PlayerMine[] = [];
    for (const m of this.pmines) {
      m.t += dt;
      let boom = m.t >= MINE_LIFE;
      if (!boom && m.t > 0.5) {
        for (const e of this.enemies) {
          if (e.alive && !isAir(e) && dist(m.x, m.y, e.x, e.y) < e.radius + 10) {
            boom = true;
            break;
          }
        }
      }
      if (boom) this.detonatePlayerMine(m);
      else keep.push(m);
    }
    this.pmines = keep;
  }

  private dropMine() {
    const p = this.player;
    const back = p.radius + 12;
    const m: PlayerMine = {
      x: p.x - Math.cos(p.hull) * back,
      y: p.y - Math.sin(p.hull) * back,
      t: 0,
      mod: this.ownedModSlot(this.mineMod)[0] ?? null,
    };
    this.pmines.push(m);
    // лишние старые мины взрываются
    while (this.pmines.length > MINE_MAX) {
      const old = this.pmines.shift();
      if (old) this.detonatePlayerMine(old);
    }
  }

  // мина работает как фугас: усиление в её слоте срабатывает по правилам фугаса
  private detonatePlayerMine(m: PlayerMine) {
    this.withMods(m.mod ? [m.mod] : [], () => {
      const bl = this.modLevel("blast");
      const dmg = 60 * this.dmgMul() * (1 + 0.2 * bl);
      const r = 70 * (1 + 0.25 * bl);
      this.explosion(m.x, m.y, dmg, r, "player", { src: "he", noSelf: true });
    });
  }

  // ---- ангар дронов ----

  private updateDrones(dt: number) {
    const count = Math.round(this.hullLevel("hangar"));
    const p = this.player;
    while (this.droneCfg.length < count) this.droneCfg.push({ weapon: "mg", mod: null });
    while (this.drones.length < count) {
      this.drones.push({ x: p.x, y: p.y, angle: 0, rotor: 0, bob: Math.random() * TAU, cd: 1, slot: this.drones.length });
    }
    if (this.drones.length > count) this.drones.length = count;
    this.drones.forEach((d, i) => {
      const orbit = this.time * 0.9 + (i / Math.max(1, count)) * TAU;
      const tx = p.x + Math.cos(orbit) * 56;
      const ty = p.y + Math.sin(orbit) * 56;
      const k = Math.min(1, dt * 6);
      d.x += (tx - d.x) * k;
      d.y += (ty - d.y) * k;
      d.rotor += dt * 40;
      d.bob += dt * 3;
      d.cd -= dt;
      let best: Tank | null = null;
      let bd = DRONE_RANGE;
      for (const e of this.enemies) {
        const dd = dist(d.x, d.y, e.x, e.y);
        if (e.alive && dd < bd) {
          bd = dd;
          best = e;
        }
      }
      if (!best) return;
      const want = Math.atan2(best.y - d.y, best.x - d.x);
      d.angle += clamp(angDiff(d.angle, want), -6 * dt, 6 * dt);
      if (d.cd <= 0 && Math.abs(angDiff(d.angle, want)) < 0.2) {
        const cfg = this.droneCfg[i];
        this.withMods(this.ownedModSlot(cfg.mod), () => this.fireDrone(d, cfg.weapon, best));
      }
    });
  }

  // дрон стреляет ослабленной версией пушки танка
  private fireDrone(d: Drone, weapon: DroneWeapon, target: Tank) {
    const spec = getAmmo(weapon);
    d.cd = spec.cooldown * 1.6;
    const dmg = spec.damage * 0.4 * this.dmgMul();
    const a = d.angle;
    // маленькая вспышка у ствола дрона
    this.muzzleFlash(d.x + Math.cos(a) * 8, d.y + Math.sin(a) * 8, a, 0.4, weapon);
    const mods = this.modCtx ?? [];
    if (weapon === "rail") {
      this.tagged("drone", () => this.railShot(d.x, d.y, a, DRONE_RANGE, dmg, spec.color, 2.5));
      this.sfx.rail(0.35);
      return;
    }
    const pellets = weapon === "shotgun" ? 4 : 1;
    const boost = this.splashBoost(spec);
    const volley = ++this.volleyId;
    for (let i = 0; i < pellets; i++) {
      const fan = pellets > 1 ? (i / (pellets - 1) - 0.5) * spec.spread * 2 : 0;
      const sa = a + fan + (Math.random() - 0.5) * spec.spread * 0.5;
      this.bullets.push({
        x: d.x,
        y: d.y,
        px: d.x,
        py: d.y,
        vx: Math.cos(sa) * spec.speed,
        vy: Math.sin(sa) * spec.speed,
        dmg: dmg * boost.dmg,
        splash: spec.splash * boost.r,
        life: Math.max(spec.life, DRONE_RANGE / spec.speed),
        hostile: false,
        air: false,
        color: spec.color,
        big: false,
        homing: weapon === "rocket",
        target: weapon === "rocket" ? target : undefined,
        src: weapon,
        volley,
        mods,
        drone: true,
      });
    }
    this.sfx.shoot(weapon, 0.3);
  }

  // ---------- particles / fx ----------

  private smallBlastVisual(x: number, y: number, r: number) {
    this.fx.boom(x, y, r * 0.8, false, true);
  }

  private addParticle(p: Particle) {
    if (this.particles.length > 600) this.particles.shift();
    this.particles.push(p);
  }

  private sparks(x: number, y: number, n: number, color: string) {
    this.fx.burst(x, y, n, color);
  }


  // где горит запальник огнемёта игрока (если огнемёт в руках)
  flamePilot(): { x: number; y: number } | null {
    const p = this.player;
    if (!p.alive || this.screen === "menu" || this.owned[this.ammoIndex] !== "flame") return null;
    return this.gunAt(p.turret, this.muzzle("flame").tip);
  }

  private muzzleFlash(x: number, y: number, a: number, scale: number, kind?: string) {
    this.fx.muzzle(x, y, a, scale, kind);
  }

  private puffSmoke(x: number, y: number, n: number) {
    this.fx.puff(x, y, n);
  }

  private debris(x: number, y: number) {
    this.fx.debris(x, y);
  }

  private explosionVisual(x: number, y: number, r: number, big: boolean) {
    this.fx.scarred = this.sceneAt(y)?.kind === "pit";
    this.fx.boom(x, y, r, big);
  }

  private layTracks(t: Tank, dt: number) {
    t.trackT += Math.abs(t.speed) * dt;
    if (t.trackT < 11) return;
    t.trackT = 0;
    const off = t.radius * 0.66;
    const cos = Math.cos(t.hull);
    const sin = Math.sin(t.hull);
    this.tracks.push({ x: t.x - sin * off, y: t.y + cos * off, angle: t.hull, life: 6 });
    this.tracks.push({ x: t.x + sin * off, y: t.y - cos * off, angle: t.hull, life: 6 });
    if (this.tracks.length > 480) this.tracks.splice(0, this.tracks.length - 480);
  }

  private updateParticles(dt: number) {
    const keep: Particle[] = [];
    for (const p of this.particles) {
      p.life -= dt;
      if (p.life <= 0) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 1 - 2.4 * dt;
      p.vy *= 1 - 2.4 * dt;
      if (p.grow) p.size = Math.max(1, p.size + p.grow * dt);
      if (p.vr) p.rot += p.vr * dt;
      keep.push(p);
    }
    this.particles = keep;

    const tracks: Track[] = [];
    for (const t of this.tracks) {
      t.life -= dt;
      if (t.life > 0) tracks.push(t);
    }
    this.tracks = tracks;
    // на аренах бледнеющие следы пачками печатаются на пол и остаются там
    const s = tracks.length > 60 && !this.roomExit ? this.sceneAt(1) : undefined;
    if (s?.kind === "pit") {
      const n = tracks.findIndex((q) => q.life > 4.5);
      if (n >= 60) printTracks(s, tracks.splice(0, n));
    }

    const beams: Beam[] = [];
    for (const b of this.beams) {
      b.life -= dt;
      if (b.life > 0) beams.push(b);
    }
    this.beams = beams;

    const texts: FloatText[] = [];
    for (const t of this.texts) {
      t.life -= dt;
      if (t.life <= 0) continue;
      t.y -= 26 * dt;
      texts.push(t);
    }
    // всплывающих цифр не больше 80: в мясорубке старые уходят первыми
    this.texts = texts.length > 80 ? texts.slice(texts.length - 80) : texts;
  }

  // ---------- pickups / waves ----------

  private updatePickups(dt: number) {
    const keep: Pickup[] = [];
    for (const pk of this.pickups) {
      pk.t += dt;
      const p = this.player;
      if (p.alive && dist(pk.x, pk.y, p.x, p.y) < p.radius + 14) {
        // ускоренный ремонт: ремкомплекты лечат на 50% больше
        const heal = this.hullLevel("repair") ? 52 : 35;
        p.hp = Math.min(p.maxHp, p.hp + heal);
        this.texts.push({
          x: pk.x,
          y: pk.y - 18,
          text: `+${heal} HP`,
          color: "#8ee6a1",
          life: 0.9,
          maxLife: 0.9,
          size: 13,
        });
        this.sfx.pickup();
        continue;
      }
      keep.push(pk);
    }
    this.pickups = keep;
  }

  private updateWaves(dt: number) {
    if (this.waveState === "intermission") {
      this.waveT -= dt;
      if (this.waveT <= 0) this.startWave();
      return;
    }
    if (this.waveState === "active") {
      if (this.hostT < HOST_TIME) return;
      for (const q of this.spawnQueue) q.t -= dt;
      this.updateLifts();
      while (this.spawnQueue.length && this.spawnQueue[0].t <= 0) {
        if (this.enemies.filter((e) => e.alive).length >= this.aliveCap()) {
          // места нет: следующий выйдет через полсекунды после того, как освободится
          this.spawnQueue[0].t = 0.5;
          break;
        }
        const q = this.spawnQueue.shift();
        if (!q) break;
        this.spawnEnemy(q.kind, q.at);
        const s = q.at && this.sceneAt(1);
        if (s && q.at) sceneLift(s, q.at.x, q.at.y);
      }
      // мёртвый игрок волну не зачищает: иначе магазин откроется поверх экрана поражения
      if (this.screen === "gameover" || !this.player.alive) return;
      // после победы над финальным боссом волна уже не зачищается: экран победы не перекрывается магазином
      if (this.screen === "playing" && !this.spawnQueue.length && !this.boss && !this.moloh && !this.ship && !this.sub && !this.colossus && !this.enemies.some((e) => e.alive)) {
        const bonus = 200 + this.wave * 50;
        const cash = 45 + this.shownWave() * 11 + (this.arenaRoom() === 1 ? FIRST_ROOM_BONUS : 0);
        this.addScore(bonus, this.player.x, this.player.y - 40);
        this.addMoney(cash, this.player.x, this.player.y - 64);
        this.waveCash = cash; // в магазине можно удвоить за рекламу
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 15);
        if (!this.waveHurt && (this.location >= 2 || this.shownWave() >= 10)) this.unlock("nohit");
        saveMeta(this.meta);
        this.rerolls = 0;
        this.offers = this.rollOffers();
        this.showBanner(
          t("ВОЛНА {n} ЗАЧИЩЕНА", { n: this.shownWave() }),
          t("+{bonus} очков · +{cash}$", { bonus, cash }),
        );
        this.waveState = "intermission";
        this.waveT = 1e9; // ждём закрытия магазина
        // вражеские снаряды и залпы в полёте не должны долететь после магазина
        this.bullets = this.bullets.filter((b) => !b.hostile);
        this.blasts = [];
        this.catalystT = 0; // иначе магазин увидит уровни усилений выше максимума
        if (this.finalBossWave()) {
          // финальный босс локации: сразу мастерская, сборка там всё равно обнуляется
          this.chests = [];
          this.screen = "workshop";
        } else if (this.chests.length) {
          // неподобранный ящик открывается сам
          const boss = this.chests.some((c) => !c.found);
          this.chests = [];
          this.openLegendary(true, boss);
        } else this.screen = "shop";
        this.mouse.down = false;
        this.emitHud();
      }
    }
  }

  enemiesLeft(): number {
    return this.enemies.filter((e) => e.alive && e.kind !== "moloh" && e.kind !== "ship").length + this.spawnQueue.length;
  }

  // ---------- shop / upgrades ----------

  private rollOffers(): ShopOffer[] {
    const pool: OfferId[] = [];
    (Object.keys(this.upgrades) as StatId[]).forEach((id) => {
      if (HIDDEN_STATS.includes(id)) return;
      if (this.upgrades[id] < UPGRADE_DEFS[id].maxLevel) pool.push(id);
    });
    (Object.keys(WEAPON_AMMO) as WeaponId[]).forEach((id) => {
      if (!this.owned.includes(WEAPON_AMMO[id])) pool.push(id);
    });
    const mods = shuffle(MOD_IDS.filter((id) => this.modRank(id) < MOD_DEFS[id].maxLevel));
    const hullMods = shuffle(
      HULL_MOD_IDS.filter((id) => this.hullRank(id) < HULL_MOD_DEFS[id].maxLevel),
    );
    const affordable = (id: OfferId) => this.makeOffer(id).cost <= this.money;
    // первая закупка забега: усиление башни сразу по карману, эффект виден с первого же выстрела
    if (this.arenaRoom() === 1) mods.sort((a, b) => Number(affordable(b)) - Number(affordable(a)));
    // в каждой закупке хотя бы одно усиление башни и один модуль корпуса
    const picks: OfferId[] = [];
    if (mods.length) picks.push(mods[0]);
    if (hullMods.length) picks.push(hullMods[0]);
    const rest = shuffle([...pool, ...mods.slice(1), ...hullMods.slice(1)]);
    // хотя бы один товар всегда по карману, если такой вообще есть
    if (!picks.some(affordable)) {
      const i = rest.findIndex(affordable);
      if (i > 0) rest.unshift(...rest.splice(i, 1));
    }
    picks.push(...rest.slice(0, SHOP_SIZE - picks.length));
    return shuffle(picks).map((id) => this.makeOffer(id));
  }

  private makeOffer(id: OfferId): ShopOffer {
    if (isMod(id) || isHullMod(id)) {
      const hull = isHullMod(id);
      const def = hull ? HULL_MOD_DEFS[id] : MOD_DEFS[id as ModId];
      const level = hull ? this.hullRank(id) : this.modRank(id as ModId);
      return {
        id,
        name: def.name,
        desc: def.desc,
        cost: modCost(def.baseCost, level),
        weapon: false,
        mod: !hull,
        hullMod: hull,
        level,
        maxLevel: def.maxLevel,
      };
    }
    const def = UPGRADE_DEFS[id];
    const level = def.weapon ? 0 : this.upgrades[id as StatId];
    return {
      id,
      name: def.name,
      desc: def.desc,
      cost: levelCost(def.baseCost, level),
      weapon: def.weapon,
      mod: false,
      hullMod: false,
      level,
      maxLevel: def.maxLevel,
    };
  }

  // замена могла снять другое усиление или модуль — пересчитываем карточки
  rerollCost(): number {
    return REROLL_BASE + REROLL_STEP * this.rerolls;
  }

  // новый ассортимент за деньги
  rerollShop() {
    if (this.screen !== "shop") return;
    const cost = this.rerollCost();
    if (this.money < cost) return;
    this.money -= cost;
    this.rerolls++;
    this.offers = this.rollOffers();
    this.sfx.click();
    this.emitHud();
  }

  private refreshOffers() {
    this.offers = this.offers.map((o) => (o.weapon ? o : this.makeOffer(o.id)));
  }

  // replace — индекс слота, который занимает новое усиление или модуль, если слоты полны
  buyUpgrade(id: OfferId, replace?: number) {
    const before = this.activeCombos();
    this.buyOffer(id, replace);
    this.checkNewCombos(before);
    this.comboN = this.activeCombos().length;
  }

  private buyOffer(id: OfferId, replace?: number) {
    if (this.screen !== "shop") return;
    const offer = this.offers.find((o) => o.id === id);
    if (!offer || offer.level >= offer.maxLevel) return;
    if (this.money < offer.cost) return;
    if (isMod(id)) {
      const slot = this.mods.find((m) => m.id === id);
      if (slot) slot.level++;
      else if (this.mods.length < this.modSlotsMax()) this.mods.push({ id, level: 1 });
      else if (replace !== undefined && replace >= 0 && replace < this.mods.length)
        this.mods[replace] = { id, level: 1 };
      else return;
      this.money -= offer.cost;
      // усиление, снятое с башни, пропадает и из слотов мин и дронов
      if (this.mineMod && !this.modLevelOwned(this.mineMod)) this.mineMod = null;
    if (this.t2Mod && !this.modLevelOwned(this.t2Mod)) this.t2Mod = null;
      for (const c of this.droneCfg) if (c.mod && !this.modLevelOwned(c.mod)) c.mod = null;
      this.refreshOffers();
      this.sfx.pickup();
      this.emitHud();
      return;
    }
    if (isHullMod(id)) {
      const slots = this.hullSpec().slots;
      const slot = this.hullMods.find((m) => m.id === id);
      if (slot) slot.level++;
      else if (this.hullMods.length < slots) this.hullMods.push({ id, level: 1 });
      else if (replace !== undefined && replace >= 0 && replace < this.hullMods.length)
        this.hullMods[replace] = { id, level: 1 };
      else return;
      this.money -= offer.cost;
      this.onHullModsChanged();
      this.refreshOffers();
      this.sfx.pickup();
      this.emitHud();
      return;
    }
    this.money -= offer.cost;
    if (offer.weapon) {
      // у танка один ствол: новое орудие заменяет текущее, переключения в бою нет
      const kind = WEAPON_AMMO[id];
      this.owned = [kind];
      this.ammoIndex = 0;
      offer.level = 1; // карточка помечается купленной — повторно купить нельзя
    } else {
      this.upgrades[id as StatId]++;
      if (id === "vitality") {
        // живучесть увеличивает корпус и сразу доливает 20 HP
        this.player.maxHp += 20;
        this.player.hp += 20;
      }
      offer.level = this.upgrades[id as StatId];
      offer.cost = levelCost(UPGRADE_DEFS[id].baseCost, offer.level);
    }
    this.sfx.pickup();
    this.emitHud();
  }

  private modLevelOwned(id: ModId): number {
    return this.mods.find((m) => m.id === id)?.level ?? 0;
  }

  // после покупки или замены модуля корпуса
  private onHullModsChanged() {
    // щит: новый или прокачанный — сразу полный
    if (this.hullLevel("shield")) {
      this.shield.broken = false;
      this.shield.charges = this.shieldMax();
    } else this.shield.charges = 0;
    if (!this.hullLevel("stealth")) this.breakStealth();
    const drones = Math.round(this.hullLevel("hangar"));
    this.droneCfg.length = Math.min(this.droneCfg.length, drones);
    if (this.drones.length > drones) this.drones.length = drones;
    this.dashCharges = Math.min(this.dashCharges, this.dashMaxCharges());
    if (this.dashCharges < this.dashMaxCharges() && this.dashCd <= 0) this.dashCd = this.dashCdMax();
  }

  // слоты мин и дронов: можно положить только усиление, которое стоит в башне
  setMineMod(id: ModId | null) {
    if (id && !this.modLevelOwned(id)) return;
    this.mineMod = id;
    this.sfx.click();
    this.emitHud();
  }

  setT2Mod(id: ModId | null) {
    if (id && !this.modLevelOwned(id)) return;
    this.t2Mod = id;
    this.sfx.click();
    this.emitHud();
  }

  setDrone(i: number, patch: Partial<DroneCfg>) {
    const c = this.droneCfg[i];
    if (!c) return;
    if (patch.mod !== undefined && patch.mod && !this.modLevelOwned(patch.mod)) return;
    Object.assign(c, patch);
    this.sfx.click();
    this.emitHud();
  }

  // волна «Цитадели»: после неё мастерская Mk.II, где сборка начинается заново,
  // поэтому ни ящика, ни магазина. После «Молоха» Mk.III сборку сохраняет: магазин есть, но финальные боссы этажей ящик не роняют
  private finalBossWave(): boolean {
    return this.location === 1 && this.wave === BOSS_WAVE && !this.mk2;
  }

  closeShop() {
    if (this.screen !== "shop") return;
    this.sfx.init();
    this.waveCash = 0;
    if (this.finalBossWave()) {
      this.screen = "workshop";
      this.emitHud();
      return;
    }
    // после «Молоха» из его обломков собирается Mk.III
    if (this.location === 2 && this.mk2 && !this.mk3 && this.wave - BOSS_WAVE >= ZONE_LAST && !this.moloh) {
      this.screen = "workshop";
      this.emitHud();
      return;
    }
    this.screen = "playing";
    if (this.roomMode()) {
      this.openRoomExit();
      this.emitHud();
      return;
    }
    this.waveState = "intermission";
    this.waveT = 1.6;
    this.emitHud();
  }

  // ---------- комнаты ----------

  private roomMode(): boolean {
    return ROOMS_ON && "room" in this.map;
  }

  private newRoom(floor: Floor, no: number): RoomMap {
    const m = generateRoom(floor, no, (Math.random() * 1e9) | 0, this.roomLog);
    this.roomLog.push(m.room.template);
    return m;
  }

  // следующая комната строится и рисуется, пока открыт магазин: на выезде из него кадр не дёргается
  private readyRoom: RoomMap | null = null;
  private shopFrames = 0;
  private prepareRoom() {
    if (this.screen !== "shop") {
      this.shopFrames = 0;
      return;
    }
    if (++this.shopFrames !== 30 || this.readyRoom || !this.roomMode() || this.shownWave() >= 15 || this.finalBossWave()) return;
    this.readyRoom = this.newRoom(this.location as Floor, this.shownWave() + 1);
    for (const s of this.readyRoom.room.scenes ?? []) if (s.kind === "pit") warm(s);
  }

  // после магазина: над комнатой появляется следующая, двери между ними открыты.
  // Всё живое сдвигается вниз на высоту комнаты вместе с камерой, на экране ничего не дёргается.
  private openRoomExit() {
    // танк мог простоять всю волну у нижней двери: прошлая комната ещё под картой, её нужно убрать
    this.finalizeRoom();
    const cur = this.map as RoomMap;
    const next = this.readyRoom ?? this.newRoom(this.location as Floor, this.shownWave() + 1);
    this.readyRoom = null;
    this.nextRoom = next;
    this.map = stackRooms(cur, next);
    const dy = next.h;
    this.player.y += dy;
    this.cam.y += dy;
    for (const d of this.drones) d.y += dy;
    for (const k of this.pickups) k.y += dy;
    for (const k of this.texts) k.y += dy;
    // следы боя прошлой комнаты остаются в ней: проще убрать, чем двигать
    this.bullets = [];
    this.particles = [];
    this.fx.reset();
    this.decals = [];
    this.tracks = [];
    this.oil = [];
    this.puddles = [];
    this.concrete = [];
    this.clouds = [];
    this.mines = [];
    this.pmines = [];
    this.blasts = [];
    this.pendingBlasts = [];
    this.balls = [];
    this.iceFields = [];
    this.sings = [];
    this.beams = [];
    this.buildNav();
    this.roomExit = true;
    this.roomEntered = false;
    this.waveState = "intermission";
    this.waveT = 1e9; // волна начнётся, когда танк въедет в новую комнату
    this.showBanner(t("ПУТЬ ОТКРЫТ"), t("вперёд, в следующую комнату"));
  }

  // открытая дверь в следующую комнату, пока танк в неё не въехал
  exitDoor(): Vec | null {
    return this.roomExit && !this.roomEntered && this.nextRoom ? { x: this.map.w / 2, y: this.nextRoom.h } : null;
  }

  // танк целиком проехал дверь: она закрывается за ним и сразу начинается волна.
  // Прошлая комната остаётся под дверью, пока камера не уйдёт в новую, тогда карта сменяется
  private updateRoomExit() {
    if (!this.roomExit || !this.nextRoom) return;
    const p = this.player;
    const H = this.nextRoom.h;
    if (!this.roomEntered) {
      if (p.y > H - 26 - p.radius - 8) return;
      this.roomEntered = true;
      const door = this.nextRoom.obstacles.find((o) => o.door === "bottom");
      if (door) this.map.obstacles.push(door);
      this.buildNav();
      this.waveT = 0.3;
      this.sfx.explosion(false, 0.25);
      this.shake += 3;
      return;
    }
    const vh = this.view.h / this.zoom;
    const camIn = this.cam.y <= H - vh + 4 || vh >= H || p.y < H * 0.45;
    if (camIn) this.finalizeRoom();
  }

  // карта становится одной новой комнатой: всё, что осталось ниже её, убирается
  private finalizeRoom() {
    if (!this.roomExit || !this.nextRoom) return;
    const H = this.nextRoom.h;
    this.map = this.nextRoom;
    this.nextRoom = null;
    this.roomExit = false;
    this.pickups = this.pickups.filter((k) => k.y < H);
    this.texts = this.texts.filter((k) => k.y < H);
    this.decals = this.decals.filter((k) => k.y < H);
    this.mines = this.mines.filter((k) => k.y < H);
    this.tracks = [];
    this.roomEntered = false;
    this.buildNav();
    this.clampCamera();
  }

  // покрышки, мешки и лом под гусеницами сминаются
  private crushRoomDecor() {
    if (!("room" in this.map)) return;
    const decor = (this.map as RoomMap).room.decor;
    const p = this.player;
    for (const d of decor) {
      if (d.crushed || !CRUSHABLE.has(d.kind)) continue;
      let hit = p.alive && Math.abs(p.x - d.x) < p.radius + d.r && Math.abs(p.y - d.y) < p.radius + d.r;
      if (!hit) {
        for (const en of this.enemies) {
          if (!en.alive || en.kind === "heli") continue;
          if (Math.abs(en.x - d.x) < en.radius + d.r && Math.abs(en.y - d.y) < en.radius + d.r) {
            hit = true;
            break;
          }
        }
      }
      if (!hit) continue;
      d.crushed = true;
      this.puffSmoke(d.x, d.y, 1);
    }
  }

  // ---------- награды за рекламу ----------

  private revived = false; // воскрешение уже было в этом забеге
  private waveCash = 0; // деньги за последнюю зачищенную волну, пока не удвоены

  canRevive(): boolean {
    return this.screen === "gameover" && !this.player.alive && !this.revived;
  }

  // возврат в бой после поражения: половина брони, 3 с неуязвимости, вражеские снаряды убраны
  revive() {
    if (!this.canRevive()) return;
    const p = this.player;
    this.revived = true;
    p.alive = true;
    p.hp = Math.ceil(p.maxHp * 0.5);
    p.hitFlash = 0;
    this.invulnT = 3;
    this.bullets = this.bullets.filter((b) => !b.hostile);
    this.blasts = [];
    this.fx.shock(p.x, p.y, p.radius + 90, "#8ee6a1", 0.6);
    this.sparks(p.x, p.y, 24, "#8ee6a1");
    this.texts.push({ x: p.x, y: p.y - 40, text: t("СНОВА В БОЮ"), color: "#8ee6a1", life: 1.6, maxLife: 1.6, size: 14 });
    this.sfx.init();
    this.sfx.synergy();
    this.screen = "playing";
    this.emitHud();
  }

  // повторная выплата за зачищенную волну, один раз за магазин
  doubleWaveCash() {
    if (this.screen !== "shop" || this.waveCash <= 0) return;
    this.addMoney(this.waveCash, this.player.x, this.player.y - 64);
    this.waveCash = 0;
    this.sfx.click();
    this.emitHud();
  }

  // прогресс между забегами перечитывается после слияния с облаком
  reloadMeta() {
    this.meta = loadMeta();
    this.emitHud();
  }

  // звук на время рекламы
  holdAudio(on: boolean) {
    this.sfx.setHold("ad", on);
  }

  // звук выключен настройкой площадки (CrazyGames muteAudio): главнее mute игрока
  siteMute(on: boolean) {
    this.sfx.setHold("site", on);
  }

  // ---------- админ-меню (F2): в разработке и в сборке с NEXT_PUBLIC_ADMIN=1 ----------

  godMode = false;
  // забег с читами: рекорд, достижения и счётчик побед не записываются
  private tested = false;
  // меню открыто: бой стоит
  private held = false;

  dbgHold(on: boolean) {
    this.held = on;
    this.mouse.down = false;
    this.sfx.setHold("admin", on);
  }

  // любая комната любого этажа, сборка танка остаётся; из меню и после гибели начинается новый забег
  dbgGoto(floor: Floor, no: number) {
    if (this.screen === "menu" || this.screen === "gameover" || this.screen === "victory" || this.tut || !this.player.alive) this.start(undefined, false);
    this.tested = true;
    this.moloh = null;
    this.boss = null;
    this.ship = null;
    this.sub = null;
    this.colossus = null;
    this.armored = null;
    this.mole = null;
    // номер волны как в честном забеге: от него зависит сила врагов
    this.wave = floor === 3 ? BOSS_WAVE + ZONE_LAST : BOSS_WAVE;
    if (floor === 3) this.loadPort();
    else this.loadZone();
    if (floor === 1) {
      this.location = 1;
      this.buildGroundPattern();
    }
    this.banner = null;
    this.screen = "playing";
    this.dbgWave(no);
  }

  // корпус и его ступень: 1, 2 (Mk.II) или 3 (Mk.III); выбор в ангаре не меняется
  dbgHull(kind: HullKind, mk: number) {
    if (this.screen === "menu" || this.screen === "gameover") return;
    this.tested = true;
    this.hull = kind;
    this.mk2 = mk >= 2;
    this.mk3 = mk >= 3;
    const hs = this.hullSpec();
    this.hullMods.length = Math.min(this.hullMods.length, hs.slots);
    this.onHullModsChanged();
    const p = this.player;
    p.maxHp = hs.hp + 20 * this.upgrades.vitality;
    p.hp = p.maxHp;
    p.radius = hs.radius;
    p.speedFwd = hs.speed;
    p.hullRot = hs.hullRot;
    this.dashCharges = this.dashMaxCharges();
    this.emitHud();
  }

  // всё на максимум: что уже стоит, поднимается, пустые слоты заполняются по порядку
  dbgMax() {
    for (const id of Object.keys(this.upgrades) as StatId[]) if (id in UPGRADE_DEFS) this.dbgStat(id, UPGRADE_DEFS[id].maxLevel);
    for (const m of [...this.mods]) this.dbgMod(m.id, MOD_DEFS[m.id].maxLevel);
    for (const id of MOD_IDS) if (this.mods.length < this.modSlotsMax() && !this.mods.some((m) => m.id === id)) this.dbgMod(id, MOD_DEFS[id].maxLevel);
    for (const m of [...this.hullMods]) this.dbgHullMod(m.id, HULL_MOD_DEFS[m.id].maxLevel);
    for (const id of HULL_MOD_IDS) if (this.hullMods.length < this.hullSpec().slots && !this.hullMods.some((m) => m.id === id)) this.dbgHullMod(id, HULL_MOD_DEFS[id].maxLevel);
    this.dbgHeal();
  }

  dbgGod(on: boolean) {
    this.tested = true;
    this.godMode = on;
    this.emitHud();
  }

  dbgMoney(v: number) {
    this.tested = true;
    this.money += v;
    this.emitHud();
  }

  dbgHeal() {
    this.tested = true;
    this.player.hp = this.player.maxHp;
    this.emitHud();
  }

  // уровень 0 снимает усиление; если слоты заняты, заменяет последнее
  dbgMod(id: ModId, level: number) {
    this.tested = true;
    const i = this.mods.findIndex((m) => m.id === id);
    if (level <= 0) {
      if (i >= 0) this.mods.splice(i, 1);
    } else if (i >= 0) this.mods[i].level = level;
    else if (this.mods.length < this.modSlotsMax()) this.mods.push({ id, level });
    else if (this.mods.length) this.mods[this.mods.length - 1] = { id, level };
    if (this.mineMod && !this.modLevelOwned(this.mineMod)) this.mineMod = null;
    if (this.t2Mod && !this.modLevelOwned(this.t2Mod)) this.t2Mod = null;
    for (const c of this.droneCfg) if (c.mod && !this.modLevelOwned(c.mod)) c.mod = null;
    this.emitHud();
  }

  dbgHullMod(id: HullModId, level: number) {
    this.tested = true;
    const i = this.hullMods.findIndex((m) => m.id === id);
    const slots = this.hullSpec().slots;
    if (level <= 0) {
      if (i >= 0) this.hullMods.splice(i, 1);
    } else if (i >= 0) this.hullMods[i].level = level;
    else if (this.hullMods.length < slots) this.hullMods.push({ id, level });
    else if (this.hullMods.length) this.hullMods[this.hullMods.length - 1] = { id, level };
    this.onHullModsChanged();
    this.emitHud();
  }

  // null: ББ-пушка
  dbgWeapon(id: WeaponId | null) {
    this.tested = true;
    this.owned = id ? [WEAPON_AMMO[id]] : ["ap"];
    this.ammoIndex = 0;
    this.heat = 0;
    this.overheat = false;
    this.emitHud();
  }

  dbgStat(id: StatId, level: number) {
    this.tested = true;
    this.upgrades[id] = level;
    if (id === "vitality") {
      this.player.maxHp = this.hullSpec().hp + 20 * level;
      this.player.hp = Math.min(this.player.hp, this.player.maxHp);
    }
    this.emitHud();
  }

  dbgLegendary(id: LegendaryId, on: boolean) {
    this.tested = true;
    this.legendaries = on
      ? this.legendaries.includes(id)
        ? this.legendaries
        : [...this.legendaries, id]
      : this.legendaries.filter((l) => l !== id);
    this.emitHud();
  }

  // враги Порта: обычные волны текущей карты заменяются составом Порта
  dbgPort = false;
  dbgSetPort(on: boolean) {
    this.tested = true;
    this.dbgPort = on;
    this.emitHud();
  }

  // отладочный спавн одного врага в обычной точке появления
  dbgSpawn(kind: "autocannon" | "quad" | "twin" | "coastal") {
    if (this.screen === "menu" || this.screen === "gameover") return;
    this.spawnEnemy(kind);
    this.emitHud();
  }

  dbgKillAll() {
    this.tested = true;
    this.spawnQueue = [];
    for (const e of this.enemies) if (e.alive) this.damageEnemy(e, 1e9, true);
    this.emitHud();
  }

  // сразу в мастерскую, как после «Цитадели»
  dbgZone() {
    if (this.screen === "menu" || this.screen === "gameover" || this.location === 2) return;
    this.dbgWave(BOSS_WAVE + 1);
    this.wave = BOSS_WAVE;
    this.waveT = 1e9;
    this.screen = "workshop";
    this.emitHud();
  }

  // комната-образец «Разбитая деревня» на Арене: сразу бой с составом волны n
  dbgVillage(n = 4) {
    this.dbgSample(villageRoom, n);
  }

  // арена по имени: pit, moat, yard, pit-2, moat-2, yard-2, boss-heli, boss-super, boss-citadel (эти со своим боссом)
  dbgArena(id = "pit", n = arenaRoom(id, 1).room.boss ?? 4) {
    this.dbgSample((seed) => arenaRoom(id, seed), n);
  }

  // комната-образец с волной n
  private dbgSample(room: (seed: number) => RoomMap, n: number) {
    this.dbgGoto(1, n);
    this.map = room((Math.random() * 1e9) | 0);
    this.player.x = this.map.playerStart.x;
    this.player.y = this.map.playerStart.y;
    this.buildNav();
    this.snapCamera();
  }

  // следующей начнётся волна n (15-я: босс)
  dbgWave(n: number) {
    if (this.screen === "menu" || this.screen === "gameover") return;
    this.tested = true;
    this.enemies = [];
    this.spawnQueue = [];
    this.boss = null;
    this.moloh = null;
    this.host = null;
    this.hostT = HOST_TIME;
    this.blasts = [];
    this.chests = [];
    this.bullets = this.bullets.filter((b) => !b.hostile);
    this.offers = [];
    this.legendaryOffer = null;
    // на второй локации номер волны свой
    this.wave = Math.max(0, Math.floor(n) - 1) + (this.location === 3 ? this.locWave0 : this.location === 2 ? BOSS_WAVE : 0);
    // комнаты: сразу подходящая комната или арена босса, танк у её входа
    if (this.roomMode()) {
      this.ship = null;
      this.sub = null;
      this.colossus = null;
      this.armored = null;
      this.mole = null;
      this.roomExit = false;
      this.roomEntered = false;
      this.nextRoom = null;
      this.readyRoom = null;
      this.map = this.newRoom(this.location as Floor, clamp(Math.floor(n), 1, 15));
      this.player.x = this.map.playerStart.x;
      this.player.y = this.map.playerStart.y;
      this.player.speed = 0;
      this.initZone();
      this.clearLocationFx();
      this.buildNav();
      this.snapCamera();
    }
    this.waveState = "intermission";
    this.waveT = 0.8;
    if (this.screen === "shop" || this.screen === "legendary") this.screen = "playing";
    this.emitHud();
  }

  // ---------- physics helpers ----------

  // возвращает, во что упёрся танк: нужно для удара о стену и «Тарана»
  private collideTank(t: Tank): { wall: boolean; other: Tank | null } {
    let wall = false;
    let hitTank: Tank | null = null;
    const cx = clamp(t.x, 40, this.map.w - 40);
    const cy = clamp(t.y, 40, this.map.h - 40);
    if (cx !== t.x || cy !== t.y) wall = true;
    t.x = cx;
    t.y = cy;
    for (const o of this.map.obstacles) {
      if (o.destroyed) continue;
      // быстрый отсев по рамке: дальше радиуса танка от прямоугольника
      if (t.x < o.x - t.radius || t.x > o.x + o.w + t.radius || t.y < o.y - t.radius || t.y > o.y + o.h + t.radius) continue;
      const nx = clamp(t.x, o.x, o.x + o.w);
      const ny = clamp(t.y, o.y, o.y + o.h);
      const dx = t.x - nx;
      const dy = t.y - ny;
      const d2 = dx * dx + dy * dy;
      if (d2 > t.radius * t.radius) continue;
      wall = true;
      const d = Math.sqrt(d2) || 0.001;
      const push = t.radius - d;
      if (d2 === 0) {
        // центр внутри прямоугольника — выталкиваем по кратчайшей стороне
        const left = t.x - o.x;
        const right = o.x + o.w - t.x;
        const top = t.y - o.y;
        const bottom = o.y + o.h - t.y;
        const m = Math.min(left, right, top, bottom);
        if (m === left) t.x = o.x - t.radius;
        else if (m === right) t.x = o.x + o.w + t.radius;
        else if (m === top) t.y = o.y - t.radius;
        else t.y = o.y + o.h + t.radius;
      } else {
        t.x += (dx / d) * push;
        t.y += (dy / d) * push;
      }
    }
    // «Порт»: глубокая вода для наземных танков как стена
    const port = this.map.port;
    if (port && !isAir(t)) {
      for (const o of port.deep) {
        const nx = clamp(t.x, o.x, o.x + o.w);
        const ny = clamp(t.y, o.y, o.y + o.h);
        const dx = t.x - nx;
        const dy = t.y - ny;
        const d2 = dx * dx + dy * dy;
        if (d2 > t.radius * t.radius) continue;
        wall = true;
        if (d2 === 0) {
          const m = Math.min(t.x - o.x, o.x + o.w - t.x, t.y - o.y, o.y + o.h - t.y);
          if (m === t.x - o.x) t.x = o.x - t.radius;
          else if (m === o.x + o.w - t.x) t.x = o.x + o.w + t.radius;
          else if (m === t.y - o.y) t.y = o.y - t.radius;
          else t.y = o.y + o.h + t.radius;
        } else {
          const d = Math.sqrt(d2);
          t.x += (dx / d) * (t.radius - d);
          t.y += (dy / d) * (t.radius - d);
        }
      }
    }
    // танки не слипаются
    // без нового массива на каждый танк: i = -1 это игрок, дальше враги
    const n = this.enemies.length;
    for (let i = -1; i < n; i++) {
      const other = i < 0 ? this.player : this.enemies[i];
      if (other === t || !other.alive || isAir(other)) continue;
      const dx = t.x - other.x;
      const dy = t.y - other.y;
      const min = t.radius + other.radius;
      // дешёвый отсев по квадрату до корня
      if (dx * dx + dy * dy >= min * min) continue;
      const d = Math.hypot(dx, dy);
      if (d > 0 && d < min) {
        // большой босс не сдвигается: выталкивает целиком
        const heavy = other.kind === "boss" || other.kind === "moloh" || other.kind === "ship";
        const push = heavy ? min - d : (min - d) / 2;
        t.x += (dx / d) * push;
        t.y += (dy / d) * push;
        if (!heavy) {
          other.x -= (dx / d) * push;
          other.y -= (dy / d) * push;
        }
        hitTank = other;
      }
    }
    return { wall, other: hitTank };
  }

  private rayBlocked(x1: number, y1: number, x2: number, y2: number): boolean {
    const bx0 = Math.min(x1, x2);
    const bx1 = Math.max(x1, x2);
    const by0 = Math.min(y1, y2);
    const by1 = Math.max(y1, y2);
    for (const o of this.map.obstacles) {
      if (o.destroyed) continue;
      // рамка отрезка не пересекает препятствие: четыре проверки не нужны
      if (o.x > bx1 || o.x + o.w < bx0 || o.y > by1 || o.y + o.h < by0) continue;
      if (this.segRect(x1, y1, x2, y2, o)) return true;
    }
    return false;
  }

  private hasLineOfSight(x1: number, y1: number, x2: number, y2: number): boolean {
    return !this.rayBlocked(x1, y1, x2, y2);
  }

  private segRect(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    r: { x: number; y: number; w: number; h: number },
  ): boolean {
    if (
      x1 > r.x &&
      x1 < r.x + r.w &&
      y1 > r.y &&
      y1 < r.y + r.h
    )
      return true;
    if (
      x2 > r.x &&
      x2 < r.x + r.w &&
      y2 > r.y &&
      y2 < r.y + r.h
    )
      return true;
    return (
      this.segSeg(x1, y1, x2, y2, r.x, r.y, r.x + r.w, r.y) ||
      this.segSeg(x1, y1, x2, y2, r.x + r.w, r.y, r.x + r.w, r.y + r.h) ||
      this.segSeg(x1, y1, x2, y2, r.x, r.y + r.h, r.x + r.w, r.y + r.h) ||
      this.segSeg(x1, y1, x2, y2, r.x, r.y, r.x, r.y + r.h)
    );
  }

  private segSeg(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cx: number,
    cy: number,
    dx: number,
    dy: number,
  ): boolean {
    const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
    const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
    const d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
    return d1 * d2 < 0 && d3 * d4 < 0;
  }

  // ---------- camera / hud ----------

  // меню: танк крупным планом на месте старта, башня следит за мышью
  private updateMenuScene(dt: number) {
    const p = this.player;
    this.zoom = clamp(this.view.h / 215, 1.5, 4.4);
    this.cam.x = p.x - this.view.w / this.zoom / 2 + Math.sin(this.time * 0.3) * 10;
    this.cam.y = p.y - this.view.h / this.zoom / 2 + Math.cos(this.time * 0.23) * 5;
    const m = this.mouseWorld();
    const aim = this.mouseSeen && !this.touchMode ? Math.atan2(m.y - p.y, m.x - p.x) : -Math.PI / 2 + Math.sin(this.time * 0.6) * 0.7;
    p.turret += clamp(angDiff(p.turret, aim), -2.6 * dt, 2.6 * dt);
  }

  private updateCamera(dt: number) {
    const p = this.player;
    const b = this.boss;
    const mo = this.moloh;
    const sh = this.ship;
    const shipCut = !!sh && sh.stage === "intro";
    const su = this.sub;
    const subCut = !!su && su.stage === "intro";
    const co = this.colossus;
    const colCut = !!co && co.stage === "intro";
    // на весь бой с «Колоссом» камера отъезжает: шагоход занимает пол-экрана.
    // В начале забега из меню отъезд быстрее: танк был крупным планом
    const zoom = co ? COL_ZOOM * this.viewFit() : mo || shipCut || subCut ? MOLOH_ZOOM * this.viewFit() : this.baseZoom();
    this.zoom += (zoom - this.zoom) * Math.min(1, dt * (this.run.time < 2 ? 4 : 1.5));
    const vw = this.view.w / this.zoom;
    const vh = this.view.h / this.zoom;
    if (co && colCut && co.t < COL_INTRO - 0.6) {
      // катсцена «Колосса»: камера идёт за ним из моря на берег
      const k = Math.min(1, dt * 2.4);
      this.cam.x += (co.x - vw / 2 - this.cam.x) * k;
      this.cam.y += (co.y - vh / 2 - this.cam.y) * k;
      this.clampCamera();
      return;
    }
    if (su && subCut && su.t < SUB_INTRO - 0.8) {
      // катсцена «Подлодки»: сначала оба дока, потом док, где она всплывает
      const docks = this.map.port?.docks?.sites ?? [];
      const both = su.t < SUB_ARRIVE && docks.length > 0;
      const fx = both ? docks.reduce((a, o) => a + o.x + o.w / 2, 0) / docks.length : su.x;
      const fy = both ? docks.reduce((a, o) => a + o.y + o.h / 2, 0) / docks.length : su.y;
      const k = Math.min(1, dt * 2.4);
      this.cam.x += (fx - vw / 2 - this.cam.x) * k;
      this.cam.y += (fy - vh / 2 - this.cam.y) * k;
      this.clampCamera();
      return;
    }
    if (sh && shipCut && sh.t < SHIP_MOOR + 1.2) {
      const cr = this.map.port?.canal?.rect;
      // катсцена «Контейнеровоза»: сначала канал, потом корабль на заходе
      const fx = sh.t < SHIP_ENTRY0 + 0.6 && cr ? cr.x + cr.w / 2 : sh.x;
      const fy = sh.t < SHIP_ENTRY0 + 0.6 && cr ? cr.y + cr.h / 2 - 60 : sh.y;
      const k = Math.min(1, dt * 2.4);
      this.cam.x += (fx - vw / 2 - this.cam.x) * k;
      this.cam.y += (fy - vh / 2 - this.cam.y) * k;
      this.clampCamera();
      return;
    }
    if (mo && mo.stage === "intro" && mo.t < 6.2) {
      // катсцена «Молоха»: камера смотрит на правый край, откуда выезжают рельсы и стена
      const k = Math.min(1, dt * 2.4);
      this.cam.x += (this.map.w - vw - this.cam.x) * k;
      this.cam.y += (mo.cy - vh / 2 - this.cam.y) * k;
      this.clampCamera();
      return;
    }
    if (this.host && this.hostT < HOST_TIME) {
      const look = this.hostT < HOST_BACK;
      const at = look ? this.host : p;
      const k = Math.min(1, dt * (look ? 2.6 : 3.2));
      this.cam.x += (at.x - vw / 2 - this.cam.x) * k;
      this.cam.y += (at.y - vh / 2 - this.cam.y) * k;
      this.clampCamera();
      return;
    }
    if (b && b.intro < BOSS_INTRO) {
      // катсцена: камера смотрит на пролом, в конце возвращается к игроку
      const look = b.intro < 5.9;
      const fx = look ? this.map.w / 2 : p.x;
      const fy = look ? Math.max(0, b.tank.y) : p.y;
      const k = Math.min(1, dt * (look ? 2.4 : 2.8));
      this.cam.x += (fx - vw / 2 - this.cam.x) * k;
      this.cam.y += (fy - vh * (look ? 0.4 : 0.5) - this.cam.y) * k;
      const up = this.cam.y;
      this.clampCamera();
      // ворота выше края карты: камера приподнимается к ним, и плашки их не закрывают
      if (up < 0 && this.pit()) this.cam.y = Math.max(-GATE_LIFT, up);
      return;
    }
    const tx = p.x - vw / 2;
    const ty = p.y - vh / 2;
    const k = Math.min(1, dt * 7);
    this.cam.x += (tx - this.cam.x) * k;
    this.cam.y += (ty - this.cam.y) * k;
    this.clampCamera();
  }

  // в маленьком окне (игра в рамке на странице портала) камера отъезжает: иначе по игроку стреляют из-за края экрана
  private viewFit(): number {
    return clamp(this.view.h / 720, 0.775, 1);
  }

  // в комнатах камера чуть ближе: комната занимает почти всю ширину экрана, по бокам узкая полоса территории
  private baseZoom(): number {
    const base = BASE_ZOOM * this.viewFit();
    return this.roomMode() ? clamp(this.view.w / (ROOM_W + 2 * ROOM_SIDE_VIEW), base, BASE_ZOOM * 1.15) : base;
  }

  private clampCamera() {
    const rangeX = this.map.w - this.view.w / this.zoom;
    const rangeY = this.map.h - this.view.h / this.zoom;
    this.cam.x = rangeX <= 0 ? rangeX / 2 : clamp(this.cam.x, 0, rangeX);
    // в комнате камера заходит за нижнюю стену на высоту панели орудий: танк у двери не прячется под ней
    const under = this.roomMode() ? (100 * this.uiScale) / this.zoom : 0;
    this.cam.y = rangeY + under <= 0 ? rangeY / 2 : clamp(this.cam.y, 0, rangeY + under);
  }

  // где танк игрока на экране (в пикселях CSS) и его радиус с запасом: по этому HUD прячет плашки над ним
  playerScreen(): { x: number; y: number; r: number } {
    const p = this.player;
    return { x: (p.x - this.cam.x) * this.zoom, y: (p.y - this.cam.y) * this.zoom, r: p.radius * this.zoom + 18 };
  }

  private snapCamera() {
    this.cam.x = this.player.x - this.view.w / this.zoom / 2;
    this.cam.y = this.player.y - this.view.h / this.zoom / 2;
    this.clampCamera();
  }

  // громкость по расстоянию; заодно сообщает звуку, где источник (стерео и глушение вдали)
  volAt(x: number, y: number): number {
    this.sfx.from(x - this.player.x, y - this.player.y);
    const d = dist(x, y, this.player.x, this.player.y);
    return clamp(1.2 - d / 1000, 0.12, 1);
  }

  private showBanner(title: string, sub: string) {
    this.bannerId++;
    this.banner = { id: this.bannerId, title, sub };
    this.bannerT = 2.6;
  }

  getHud(): HudState {
    return {
      screen: this.screen,
      tut: this.tut ? { step: this.tut.step, ok: this.tut.okT > 0 } : null,
      trained: !!this.training,
      hp: Math.max(0, Math.round(this.player.hp)),
      maxHp: this.player.maxHp,
      ammo: this.ammoIndex,
      reload: this.player.reload > 0 ? 1 - this.player.reload / this.player.reloadTime : 1,
      score: this.score,
      money: this.money,
      kills: this.kills,
      level: this.level,
      xp: this.xp,
      xpNext: this.level >= LEVEL_MAX ? 0 : this.xpNext(),
      rerollCost: this.rerollCost(),
      wave: Math.max(1, this.shownWave()),
      location: this.location,
      hullName: t(this.hullSpec().name),
      exitOpen: this.exitOpen,
      enemiesLeft: this.enemiesLeft(),
      owned: [...this.owned],
      upgrades: { ...this.upgrades },
      shop: this.offers.length ? this.offers.map((o) => ({ ...o })) : null,
      mods: this.mods.map((m) => ({ ...m })),
      modSlots: this.modSlotsMax(),
      legendaries: this.legendaries,
      legendaryOffer: this.legendaryOffer,
      offerBoss: this.offerBoss,
      catalyst: this.catalystT,
      dash: {
        cd: this.dashCd,
        cdMax: this.dashCdMax(),
        charges: this.dashCharges,
        maxCharges: this.dashMaxCharges(),
      },
      hull: this.hull,
      hullMods: this.hullMods.map((m) => ({ ...m })),
      hullSlots: this.hullSpec().slots,
      shield: {
        owned: this.hullLevel("shield") > 0,
        charges: this.shield.charges,
        max: this.shieldMax(),
        broken: this.shield.broken,
        cd: this.shield.cd,
      },
      stealth: {
        owned: this.hullLevel("stealth") > 0,
        on: this.stealthOn,
        charge: Math.min(1, this.stealthT / (this.hullLevel("stealth") >= 2 ? 4 : 5)),
      },
      drones: this.droneCfg.map((c) => ({ ...c })),
      mineMod: this.mineMod,
      t2Mod: this.t2Mod,
      mk2: this.mk2,
      mk3: this.mk3,
      banner: this.banner,
      combos: this.activeCombos(),
      synergy: this.synergyNew,
      muted: this.muted,
      run: this.run,
      record: this.record,
      meta: { ...this.meta, done: [...this.meta.done] },
      achToast: this.achToast,
      emp: { owned: this.hullLevel("emp") > 0, cd: this.empCd, cdMax: this.empCdMax() },
      heat: (() => {
        const h = HEAT[this.owned[this.ammoIndex]];
        return { on: !!h, frac: h ? this.heat / h.max : 0, over: this.overheat };
      })(),
      capacitor: { owned: this.hullLevel("capacitor") > 0, charge: this.capacitorFrac() },
      emergency: { owned: this.hullLevel("emergency") > 0, left: this.emergencyLeft },
      god: this.godMode,
      reviveReady: this.canRevive(),
      waveCashX2: this.screen === "shop" ? this.waveCash : 0,
      boss: this.boss
        ? {
            name: t(this.boss.name),
            sub: t(this.boss.sub),
            hp: Math.max(0, Math.round(this.boss.tank.hp)),
            maxHp: this.boss.tank.maxHp,
            phase: this.boss.phase,
            title: this.boss.intro >= 4.4 && this.boss.intro < BOSS_INTRO + 1.6,
            bar: this.boss.intro >= BOSS_INTRO - 0.5 && this.boss.tank.alive,
          }
        : this.miniHud(),
      aps: {
        owned: this.hullLevel("aps") > 0,
        cd: this.apsCd,
        cdMax: this.kazCdMax(),
      },
    };
  }

  private emitHud() {
    if (this.screen === "playing" || this.screen === "shop" || this.screen === "legendary") {
      if (this.legendaries.length >= 3) this.unlock("leg3");
      if (this.activeCombos().length >= 3) this.unlock("syn3");
    }
    this.onHud(this.getHud());
  }

  // плитка пола повторяется по всей карте; всё, что задевает край, дорисовывается с другой стороны,
  // поэтому стыков плиток не видно
  private buildGroundPattern() {
    const size = 512;
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const g = c.getContext("2d");
    if (!g) return;
    const rnd = () => Math.random();
    const wrap = (x: number, y: number, r: number, draw: (x: number, y: number) => void) => {
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          const cx = x + ox;
          const cy = y + oy;
          if (cx + r < 0 || cy + r < 0 || cx - r > size || cy - r > size) continue;
          draw(cx, cy);
        }
      }
    };
    const blob = (fill: string, rx: number, ry: number) => {
      const x = rnd() * size;
      const y = rnd() * size;
      const a = rnd() * Math.PI;
      g.fillStyle = fill;
      wrap(x, y, Math.max(rx, ry), (cx, cy) => {
        g.beginPath();
        g.ellipse(cx, cy, rx, ry, a, 0, TAU);
        g.fill();
      });
    };
    const grit = (n: number, dark: number, light: number) => {
      for (let i = 0; i < n; i++) {
        g.fillStyle = rnd() < 0.5 ? `rgba(0,0,0,${dark})` : `rgba(255,255,255,${light})`;
        g.fillRect(rnd() * size, rnd() * size, 1.6, 1.6);
      }
    };
    if (this.location >= 2) {
      // Промзона: бетонные плиты со швами, ржавчина и масляные пятна; Порт: серый асфальт причалов
      g.fillStyle = this.location === 3 ? "#2a2d31" : "#2c2e2b";
      g.fillRect(0, 0, size, size);
      for (let i = 0; i < 70; i++) {
        blob(rnd() < 0.4 && this.location === 2 ? "rgba(120, 70, 30, 0.07)" : "rgba(0, 0, 0, 0.1)", 12 + rnd() * 40, 8 + rnd() * 28);
      }
      g.strokeStyle = "rgba(0, 0, 0, 0.32)";
      g.lineWidth = 2;
      g.beginPath();
      for (const v of [0, size / 2, size]) {
        g.moveTo(v, 0);
        g.lineTo(v, size);
        g.moveTo(0, v);
        g.lineTo(size, v);
      }
      g.stroke();
      grit(700, 0.14, 0.04);
      this.groundPattern = this.ctx.createPattern(c, "repeat");
      return;
    }
    g.fillStyle = "#272d1f";
    g.fillRect(0, 0, size, size);
    // крупные пятна травы и земли разного размера, чтобы повтор не читался
    for (let i = 0; i < 16; i++) blob(rnd() < 0.5 ? "rgba(255,255,255,0.018)" : "rgba(0,0,0,0.06)", 60 + rnd() * 90, 40 + rnd() * 70);
    for (let i = 0; i < 110; i++) blob(rnd() < 0.5 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.07)", 12 + rnd() * 40, 9 + rnd() * 30);
    grit(900, 0.12, 0.04);
    this.groundPattern = this.ctx.createPattern(c, "repeat");
  }
}

// расстояние от точки до отрезка
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy || 1;
  const k = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - ax - dx * k, py - ay - dy * k);
}
