export type AmmoKind =
  | "ap"
  | "he"
  | "mg"
  | "rocket"
  | "shotgun"
  | "rail"
  | "mlrs"
  | "flame"
  | "laser";
export type GameScreen =
  | "menu"
  | "playing"
  | "paused"
  | "shop"
  | "legendary"
  | "workshop"
  | "victory"
  | "gameover";
// шаги обучения первого запуска (tutorial.ts)
export type TutStep = "fire" | "drive" | "dash";
export type TankKind = "player" | "light" | "medium" | "heavy" | "flamer" | "medic" | "guard" | "heli" | "super" | "car" | "mole" | "boss" | "moloh" | "welder" | "crane" | "mixer" | "autocannon" | "quad" | "twin" | "coastal" | "ship";

// Промзона: состав из 6 вагонов по 150 px, цикл дуг трансформаторов
export const WAGON = 150;
export const TRAIN_LEN = WAGON * 6;
export const ARC_CYCLE = 6;

// бронепоезд «Гром»: 3 бронеплатформы и локомотив ездят по путям туда и обратно
export interface ArmoredTrain {
  x: number; // левый край состава
  dir: number;
  stopT: number; // стоит посреди карты
  stopCd: number;
  cars: Tank[];
  done: boolean; // разбит: остов стоит до следующей волны
}

// буровой танк «Крот»: на поверхности, зарывается, ползёт под землёй, выныривает
export interface MoleFight {
  tank: Tank;
  state: "surface" | "dig" | "under" | "rise";
  t: number;
  target: Vec;
  rises: number;
  chargeT: number;
  chargeCd: number;
  contactCd: number;
}

// финальный босс Промзоны «Молох»: стена поперёк карты на трёх рельсах
export type MolohAttack = "none" | "gun" | "sweep" | "drop" | "mortar" | "carts" | "hooks" | "pipes" | "rockets";

// крюк на тросе: летит в игрока, зацепив, тянет к каткам
export interface MolohHook {
  oy: number; // точка выпуска от центра стены
  x: number; // наконечник
  y: number;
  a: number;
  state: "aim" | "fly" | "hold" | "back";
  t: number;
  len: number;
}

export interface MolohWeak {
  part: "core" | "rad" | "hatch";
  dx: number; // от фронта стены
  dy: number; // от центра стены
  tank: Tank; // цель попаданий, урон уходит в общий запас брони
  acc: number; // сколько урона набили: раскалывается на 8% брони босса
  cracked: boolean;
  open: number; // 0..1, створки раскрыты
}

export interface MolohBeam {
  x: number;
  y: number;
  a: number;
  len: number;
  w: number;
  t: number;
  dur: number;
  dmg: number;
  hit: boolean;
  kill?: boolean; // луч пробоя стены: убивает сразу
}

export interface MolohFight {
  stage: "intro" | "chase" | "shot" | "breach" | "arena";
  t: number; // время в стадии
  hp: number;
  maxHp: number;
  armor: number;
  dmg: number; // база урона атак
  x: number; // фронт: левый край катков
  cy: number; // центр стены: центральный рельс
  rails: number[];
  railK: number; // 0..1, боковые рельсы выехали
  speed: number;
  phase: 1 | 2 | 3;
  rushCd: number;
  rushWarn: number; // катки краснеют перед рывком
  rushT: number;
  atk: MolohAttack;
  last: MolohAttack;
  atkT: number;
  atkN: number;
  cd: number;
  gunA: number; // угол ствола суперпушки
  charge: number; // 0..1 свечение заряда
  lines: { x: number; y: number; a: number; lock: boolean; len?: number; c?: string }[]; // линии прицела перед выстрелом
  hooks: MolohHook[];
  beams: MolohBeam[];
  sweep: { from: number; to: number } | null;
  openCore: number; // сколько ещё открыты слабые места
  openRad: number;
  openHatch: number;
  weak: MolohWeak[];
  segs: Tank[];
  pulseCd: number; // 3-я фаза: импульс реактора
  pulseCharge: number;
  pulseR: number; // < 0 — волны нет
  pulseHit: boolean;
  recoil: number; // откат после выстрела: сколько ещё проехать назад
  contactCd: number;
  hole: boolean; // в левой стене пролом от суперпушки
  deathT: number;
  smokeT: number;
}

export interface Train {
  x: number; // левый край состава
  dir: number; // 1 — едет вправо, −1 — влево
  state: "wait" | "warn" | "run";
  t: number;
}

// щит «Заслона»: сектор перед башней (радиус и половина угла)
export const GUARD_R = 66;
export const GUARD_ARC = 1.05;

export type StatId =
  | "armor"
  | "speed"
  | "reload"
  | "damage"
  | "range"
  | "bulletspeed"
  | "vitality"
  | "aps"
  | "droneDmg"
  | "droneRate"
  | "droneRange";

export type WeaponId =
  | "w_mg"
  | "w_he"
  | "w_shotgun"
  | "w_rocket"
  | "w_rail"
  | "w_mlrs"
  | "w_flame"
  | "w_laser";

export type UpgradeId = StatId | WeaponId;

// усиления башни: кладутся в слоты башни и меняют то, что делает выстрел
export type ModId =
  | "electro"
  | "acid"
  | "cryo"
  | "knock"
  | "blast"
  | "fire"
  | "ricochet"
  | "pierce"
  | "cluster"
  | "kinetic";

// уровни усилений и модулей хранятся 1..4, а эффекты считаются по прежней шкале 1..3:
// 1-й и максимальный как раньше, промежуточные шаги мельче (1, 1.67, 2.33, 3)
export function effLevel(rank: number): number {
  return rank > 0 ? 1 + ((rank - 1) * 2) / 3 : 0;
}

export const MOD_IDS: ModId[] = [
  "electro",
  "acid",
  "cryo",
  "knock",
  "blast",
  "fire",
  "ricochet",
  "pierce",
  "cluster",
  "kinetic",
];
export const MOD_SLOTS = 2;

export const MOD_DEFS: Record<
  ModId,
  { name: string; short: string; desc: string; baseCost: number; maxLevel: number; color: string }
> = {
  electro: {
    name: "Электро-патроны",
    short: "ЭЛ",
    desc: "Попадания выпускают молнии в соседних врагов",
    baseCost: 180,
    maxLevel: 4,
    color: "#8fd3ff",
  },
  acid: {
    name: "Кислотные выстрелы",
    short: "КС",
    desc: "Разрыв оставляет лужу кислоты: −10% скорости и урон со временем",
    baseCost: 170,
    maxLevel: 4,
    color: "#9be15d",
  },
  cryo: {
    name: "Крио-выстрелы",
    short: "КР",
    desc: "Замедляют и копят изморозь: 5 стаков дают ледяной взрыв с шипами",
    baseCost: 170,
    maxLevel: 4,
    color: "#bfe9ff",
  },
  knock: {
    name: "Отталкивающие снаряды",
    short: "ОТ",
    desc: "Отбрасывают врагов, лёгких сильнее; с 3-го уровня удар о стену",
    baseCost: 150,
    maxLevel: 4,
    color: "#e0c3ff",
  },
  blast: {
    name: "Разрывные снаряды",
    short: "РЗ",
    desc: "Снаряды взрываются при попадании, взрывные бьют шире и сильнее",
    baseCost: 180,
    maxLevel: 4,
    color: "#ffb36b",
  },
  fire: {
    name: "Зажигательные",
    short: "ЗЖ",
    desc: "Поджигают: урон со временем до 3 стаков, горящий враг при смерти поджигает соседей",
    baseCost: 170,
    maxLevel: 4,
    color: "#ff7a3a",
  },
  ricochet: {
    name: "Рикошет",
    short: "РК",
    desc: "Снаряд отскакивает от стен и в следующего врага, −30% урона за отскок",
    baseCost: 170,
    maxLevel: 4,
    color: "#7fe0d0",
  },
  pierce: {
    name: "Пробивные",
    short: "ПБ",
    desc: "Снаряд проходит сквозь врагов, броня режет урон вдвое слабее",
    baseCost: 180,
    maxLevel: 4,
    color: "#e8e8f0",
  },
  cluster: {
    name: "Кассетные",
    short: "КТ",
    desc: "При попадании снаряд распадается на осколки, осколки несут другие усиления",
    baseCost: 190,
    maxLevel: 4,
    color: "#ffd84a",
  },
  kinetic: {
    name: "Кинетические",
    short: "КН",
    desc: "Снаряды быстрее, урон растёт с дальностью полёта: до +40%",
    baseCost: 160,
    maxLevel: 4,
    color: "#ff6f9a",
  },
};

export interface ModSlot {
  id: ModId;
  level: number;
}

// ---- корпус ----

export type HullKind = "light" | "medium" | "heavy";

export interface HullSpec {
  name: string;
  desc: string;
  slots: number; // слоты модулей корпуса
  hp: number;
  speed: number;
  hullRot: number;
  radius: number;
  dashCd: number;
  ramDmg: number;
  shieldBonus: number;
}

export const HULLS: Record<HullKind, HullSpec> = {
  light: {
    name: "Лёгкий",
    desc: "Быстрый, частый рывок, мало брони",
    slots: 2,
    hp: 80,
    speed: 205,
    hullRot: 3.0,
    radius: 18,
    dashCd: 2.5,
    ramDmg: 40,
    shieldBonus: 0,
  },
  medium: {
    name: "Средний",
    desc: "Сбалансированный корпус",
    slots: 3,
    hp: 100,
    speed: 175,
    hullRot: 2.5,
    radius: 20,
    dashCd: 3.5,
    ramDmg: 60,
    shieldBonus: 0,
  },
  heavy: {
    name: "Тяжёлый",
    desc: "Медленный, много слотов, сильный таран, щит +1 заряд",
    slots: 4,
    hp: 140,
    speed: 140,
    hullRot: 2.0,
    radius: 23,
    dashCd: 4.5,
    ramDmg: 90,
    shieldBonus: 1,
  },
};

// корпуса Mk.II: собираются в мастерской из обломков босса первой локации
export const MK2: Record<HullKind, HullSpec> = {
  light: {
    name: "Ховер-II",
    desc: "Два заряда рывка",
    slots: 3,
    hp: 115,
    speed: 225,
    hullRot: 3.2,
    radius: 22,
    dashCd: 2.1,
    ramDmg: 50,
    shieldBonus: 0,
  },
  medium: {
    name: "Ветеран-II",
    desc: "Экраны: входящий урон −12%",
    slots: 4,
    hp: 145,
    speed: 185,
    hullRot: 2.7,
    radius: 25,
    dashCd: 3.0,
    ramDmg: 75,
    shieldBonus: 0,
  },
  heavy: {
    name: "Крепость-II",
    desc: "Урон от взрывов −30%, таран +30%, щит +1 заряд",
    slots: 5,
    hp: 200,
    speed: 150,
    hullRot: 2.2,
    radius: 29,
    dashCd: 3.8,
    ramDmg: 117,
    shieldBonus: 1,
  },
};

// корпуса Mk.III: собираются в мастерской после «Молоха»; у всех третья, кормовая башня-автомат
export const MK3: Record<HullKind, HullSpec> = {
  light: {
    name: "Ховер-III",
    desc: "Кормовая башня. Глиссер: не вязнет в бетоне, два заряда рывка",
    slots: 4,
    hp: 150,
    speed: 235,
    hullRot: 3.2,
    radius: 25,
    dashCd: 1.9,
    ramDmg: 65,
    shieldBonus: 0,
  },
  medium: {
    name: "Ветеран-III",
    desc: "Кормовая башня. Урон −15%, раз в 5 с сбивает снаряд, летящий сзади",
    slots: 5,
    hp: 190,
    speed: 190,
    hullRot: 2.7,
    radius: 29,
    dashCd: 2.7,
    ramDmg: 95,
    shieldBonus: 0,
  },
  heavy: {
    name: "Крепость-III",
    desc: "Кормовая башня. Якорь: не отбрасывает, взрывы −40%, щит +1 заряд",
    slots: 6,
    hp: 260,
    speed: 155,
    hullRot: 2.2,
    radius: 33,
    dashCd: 3.5,
    ramDmg: 150,
    shieldBonus: 1,
  },
};

export type HullModId =
  | "shield"
  | "tesla"
  | "mines"
  | "ram"
  | "stealth"
  | "repair"
  | "aps"
  | "hangar"
  | "reactive"
  | "engine"
  | "deflector"
  | "emergency"
  | "emp"
  | "capacitor"
  | "oil";

export const HULL_MOD_IDS: HullModId[] = [
  "shield",
  "tesla",
  "mines",
  "ram",
  "stealth",
  "repair",
  "aps",
  "hangar",
  "reactive",
  "engine",
  "deflector",
  "emergency",
  "emp",
  "capacitor",
  "oil",
];

export const HULL_MOD_DEFS: Record<
  HullModId,
  { name: string; short: string; desc: string; baseCost: number; maxLevel: number; color: string }
> = {
  shield: {
    name: "Щит",
    short: "ЩТ",
    desc: "Блокирует 3 попадания, восстанавливается вне боя; сломан — 10 с перезарядки",
    baseCost: 240,
    maxLevel: 4,
    color: "#7cc4ff",
  },
  tesla: {
    name: "Тесла",
    short: "ТС",
    desc: "Раз в 0,8 с бьёт молнией ближайших врагов вокруг танка",
    baseCost: 230,
    maxLevel: 4,
    color: "#a9c8ff",
  },
  mines: {
    name: "Постановщик мин",
    short: "МН",
    desc: "Раз в 5 с ставит мину позади; в мину можно положить усиление башни",
    baseCost: 200,
    maxLevel: 4,
    color: "#ffcf6b",
  },
  ram: {
    name: "Таран",
    short: "ТР",
    desc: "Рывок во врага: урон, отбрасывание и оглушение",
    baseCost: 200,
    maxLevel: 4,
    color: "#ff9a7a",
  },
  stealth: {
    name: "Невидимость",
    short: "НВ",
    desc: "5 с без урона — враги теряют вас; первый выстрел из засады x2",
    baseCost: 260,
    maxLevel: 4,
    color: "#c9b8ff",
  },
  repair: {
    name: "Ускоренный ремонт",
    short: "РМ",
    desc: "Ремонт раньше и быстрее, ремкомплекты лечат на 50% больше",
    baseCost: 180,
    maxLevel: 4,
    color: "#8ee6a1",
  },
  aps: {
    name: "КАЗ",
    short: "КЗ",
    desc: "Сбивает вражеский снаряд на подлёте; перезарядка 12 с, с прокачкой до 5 с",
    baseCost: 300,
    maxLevel: 4,
    color: "#9fd8ff",
  },
  hangar: {
    name: "Ангар дронов",
    short: "АН",
    desc: "Дроны с ослабленной пушкой и слотом усиления; дронов 1/2/2/3 по уровням",
    baseCost: 280,
    maxLevel: 4,
    color: "#ffe08a",
  },
  reactive: {
    name: "Реактивная броня",
    short: "РБ",
    desc: "При попадании в танк разлетаются осколки с эффектом первого слота башни",
    baseCost: 200,
    maxLevel: 4,
    color: "#ffb08a",
  },
  engine: {
    name: "Форсированный двигатель",
    short: "ДВ",
    desc: "До +30% скорости; на 4-м уровне второй заряд рывка",
    baseCost: 150,
    maxLevel: 4,
    color: "#d8e08a",
  },
  deflector: {
    name: "Дефлектор",
    short: "ДФ",
    desc: "Часть вражеских снарядов (35/42/48/55%) рядом с танком замедляется и уходит чуть в сторону; на 4-м уровне иногда отражается",
    baseCost: 240,
    maxLevel: 4,
    color: "#9fe8ff",
  },
  emergency: {
    name: "Аварийная система",
    short: "АС",
    desc: "Ниже 25% брони: +35 брони и 1,5 с неуязвимости, раз за волну",
    baseCost: 220,
    maxLevel: 4,
    color: "#ffd166",
  },
  emp: {
    name: "ЭМИ",
    short: "ЭМ",
    desc: "Клавиша E: волна оглушает врагов вокруг и сжигает их снаряды; перезарядка 15 с",
    baseCost: 260,
    maxLevel: 4,
    color: "#7fb8ff",
  },
  capacitor: {
    name: "Конденсатор",
    short: "КД",
    desc: "Полученный урон копится и усиливает следующий выстрел, до +100%",
    baseCost: 220,
    maxLevel: 4,
    color: "#f0a0ff",
  },
  oil: {
    name: "Масляный распылитель",
    short: "МС",
    desc: "Танк оставляет масляный след: враги на нём медленнее и хуже поворачивают",
    baseCost: 180,
    maxLevel: 4,
    color: "#b0a080",
  },
};

export interface HullSlot {
  id: HullModId;
  level: number;
}

// оружие дрона: ослабленные пушки танка, кроме фугаса и «Града»
export type DroneWeapon = "ap" | "mg" | "shotgun" | "rocket" | "rail";
export const DRONE_WEAPONS: DroneWeapon[] = ["ap", "mg", "shotgun", "rocket", "rail"];

export interface DroneCfg {
  weapon: DroneWeapon;
  mod: ModId | null;
}

export type OfferId = UpgradeId | ModId | HullModId;


// ---- синергии ----
// Срабатывают, когда в танке стоят обе части. Числа и правила в docs/design.md

export type ComboId =
  | "superconduct"
  | "electrolyte"
  | "splash"
  | "brittle"
  | "bowling"
  | "steam"
  | "thermoshock"
  | "napalm"
  | "chainReaction"
  | "billiard"
  | "apHe"
  | "shrapnel"
  | "supersonic"
  | "ramShell"
  | "frostShield"
  | "impulse"
  | "fieldRepair"
  | "highVoltage"
  | "conductor"
  | "shockRam"
  | "blastRam"
  | "quietRepair"
  | "recycling"
  | "counterZap"
  | "apsWave"
  | "repulsor"
  | "empArc"
  | "empTesla"
  | "lastStand"
  | "capShield"
  | "capArc"
  | "oilFire"
  | "oilIce"
  | "oilSlide";

export interface ComboDef {
  id: ComboId;
  parts: [ModId | HullModId, ModId | HullModId];
  name: string;
  desc: string; // коротко, для подсказки внизу экрана
  color: string;
}

export const COMBOS: ComboDef[] = [
  { id: "superconduct", parts: ["electro", "cryo"], name: "Сверхпроводимость", desc: "Молния по изморози: x1.5 урона и стак", color: "#bff4ff" },
  { id: "electrolyte", parts: ["electro", "acid"], name: "Электролит", desc: "Молния растекается по кислотной луже", color: "#c6ff5a" },
  { id: "splash", parts: ["acid", "blast"], name: "Брызги", desc: "Взрыв в луже расширяет её", color: "#d8f04a" },
  { id: "brittle", parts: ["cryo", "knock"], name: "Хрупкость", desc: "Промёрзший враг раскалывается о стену", color: "#d9d0ff" },
  { id: "bowling", parts: ["knock", "blast"], name: "Кегли", desc: "Отброшенный враг взрывается о другого", color: "#ff9ad5" },
  { id: "steam", parts: ["acid", "cryo"], name: "Пар", desc: "Лёд в луже даёт пар: враги мажут", color: "#e8f3ea" },
  { id: "thermoshock", parts: ["fire", "cryo"], name: "Термошок", desc: "Лёд по горящему: x2 урона, броня −50% на 3 с", color: "#ffb0d0" },
  { id: "napalm", parts: ["fire", "acid"], name: "Напалм", desc: "Лужи горят: горение не спадает в луже", color: "#ffa040" },
  { id: "chainReaction", parts: ["ricochet", "electro"], name: "Цепная реакция", desc: "Каждый отскок бьёт молнией", color: "#9ff0ff" },
  { id: "billiard", parts: ["ricochet", "knock"], name: "Бильярд", desc: "После отскока от стены толчок вдвое сильнее", color: "#c0b0ff" },
  { id: "apHe", parts: ["pierce", "blast"], name: "Бронебойно-фугасный", desc: "Взрыв на каждом пробитом враге", color: "#ffc890" },
  { id: "shrapnel", parts: ["cluster", "ricochet"], name: "Шрапнель", desc: "Осколки рикошетят от стен", color: "#d8f0a0" },
  { id: "supersonic", parts: ["kinetic", "pierce"], name: "Сверхзвук", desc: "Пробивание не снижает урон", color: "#ffd0e0" },
  { id: "ramShell", parts: ["kinetic", "knock"], name: "Таранный снаряд", desc: "Толчок растёт с дальностью полёта", color: "#ff9ac8" },
  { id: "frostShield", parts: ["shield", "cryo"], name: "Ледяной щит", desc: "Удар по щиту морозит стрелка", color: "#a8e4ff" },
  { id: "impulse", parts: ["shield", "knock"], name: "Импульс", desc: "Сломанный щит отбрасывает врагов", color: "#b9a2ff" },
  { id: "fieldRepair", parts: ["shield", "repair"], name: "Полевой ремонт", desc: "При полном щите ремонт идёт в бою", color: "#8ee6c8" },
  { id: "highVoltage", parts: ["tesla", "electro"], name: "Высокое напряжение", desc: "Тесла запускает связки молний", color: "#9fdcff" },
  { id: "conductor", parts: ["tesla", "acid"], name: "Проводник", desc: "Тесла достаёт врагов в лужах", color: "#b6f25f" },
  { id: "shockRam", parts: ["ram", "tesla"], name: "Шоковый таран", desc: "После рывка разряд по всем вокруг", color: "#8fd3ff" },
  { id: "blastRam", parts: ["ram", "blast"], name: "Взрывной таран", desc: "Таран взрывается", color: "#ffb36b" },
  { id: "quietRepair", parts: ["stealth", "repair"], name: "Тихий ремонт", desc: "В невидимости ремонт вдвое быстрее", color: "#c9b8ff" },
  { id: "recycling", parts: ["acid", "repair"], name: "Переработка", desc: "+5 HP за врага, убитого кислотой", color: "#8ee6a1" },
  { id: "counterZap", parts: ["aps", "tesla"], name: "Ответный разряд", desc: "Перехват бьёт молнией стрелка", color: "#7fd0ff" },
  { id: "apsWave", parts: ["aps", "knock"], name: "Волна КАЗ", desc: "Перехват отталкивает врагов", color: "#c7a8ff" },
  { id: "repulsor", parts: ["deflector", "knock"], name: "Отражатель", desc: "Отражённый снаряд отбрасывает врага", color: "#b8c8ff" },
  { id: "empArc", parts: ["emp", "electro"], name: "Грозовой импульс", desc: "Оглушённые ЭМИ получают молнию", color: "#8fd3ff" },
  { id: "empTesla", parts: ["emp", "tesla"], name: "Перегрузка", desc: "Тесла бьёт всех оглушённых", color: "#a9c8ff" },
  { id: "lastStand", parts: ["emergency", "shield"], name: "Последний рубеж", desc: "Аварийная система восстанавливает щит", color: "#ffe08a" },
  { id: "capShield", parts: ["capacitor", "shield"], name: "Накопитель", desc: "Удар в щит заряжает конденсатор вдвое", color: "#d8b0ff" },
  { id: "capArc", parts: ["capacitor", "electro"], name: "Разрядник", desc: "Выстрел с полным зарядом выпускает 4 молнии", color: "#c8a8ff" },
  { id: "oilFire", parts: ["oil", "fire"], name: "Горящий след", desc: "Масляный след горит", color: "#ff9a4a" },
  { id: "oilIce", parts: ["oil", "cryo"], name: "Гололёд", desc: "На масле изморозь копится вдвое быстрее", color: "#cfe8ff" },
  { id: "oilSlide", parts: ["oil", "knock"], name: "Скольжение", desc: "По маслу отброшенный враг улетает дальше", color: "#d0c0a0" },
];

export const COMBO_DEFS = Object.fromEntries(COMBOS.map((c) => [c.id, c])) as Record<ComboId, ComboDef>;

// какие синергии даст покупка id при уже стоящих частях
export function combosWith(id: OfferId, owned: readonly string[]): ComboDef[] {
  return COMBOS.filter((c) => {
    const i = c.parts.indexOf(id as ModId | HullModId);
    return i >= 0 && !owned.includes(id) && owned.includes(c.parts[1 - i]);
  });
}
// ---- легендарные усиления (ящик с босса, выбор 1 из 3) ----

export type LegendaryId =
  | "storm"
  | "zero"
  | "acidlife"
  | "gravity"
  | "catalyst"
  | "prism"
  // эпические: слабее легендарных, разбавляют выбор из сундука
  | "twin"
  | "looter"
  | "adrenaline"
  | "trophy"
  | "swarm";
export const LEGENDARY_IDS: LegendaryId[] = ["storm", "zero", "acidlife", "gravity", "catalyst", "prism"];
export const EPIC_IDS: LegendaryId[] = ["twin", "looter", "adrenaline", "trophy", "swarm"];

export const LEGENDARY_DEFS: Record<LegendaryId, { name: string; desc: string; color: string; epic?: boolean }> = {
  storm: {
    name: "Сердце бури",
    desc: "Молнии прыгают на 2 цели дальше. 3 молнии в одного врага выпускают шаровую молнию, она катится от цели к цели. Со «Сверхпроводимостью» шар морозит, с «Электролитом» разряд проходит по всем лужам на экране",
    color: "#8fd3ff",
  },
  zero: {
    name: "Абсолютный ноль",
    desc: "Ледяной взрыв оставляет ледяное поле: враги в нём замерзают целиком на 1.5 с. Замёрзший враг при смерти разлетается ледяными осколками. С «Хрупкостью» лёгкие танки разбиваются о стену сразу",
    color: "#cfefff",
  },
  acidlife: {
    name: "Живая кислота",
    desc: "Лужи ползут к ближайшему врагу. Враг, погибший в кислоте, взрывается гейзером и оставляет новую лужу. С «Брызгами» гейзер даёт ещё 3 лужи, с «Паром» пар разъедает броню",
    color: "#9be15d",
  },
  gravity: {
    name: "Гравитационное ядро",
    desc: "Стрельба заряжает ядро (6 выстрелов ББ-пушки, у скорострельных орудий дольше), затем выстрел создаёт сингулярность: секунду стягивает врагов в точку, затем взрыв их расшвыривает. С «Кеглями» стянутые враги взрываются цепочкой. Работает только у орудий со снарядами: рельсотрон, лазер и огнемёт ядро не заряжают",
    color: "#b48cff",
  },
  catalyst: {
    name: "Катализатор",
    desc: "+6% урона за каждую собранную синергию. Срабатывание синергии на 3 с поднимает все усиления башни на уровень выше максимума",
    color: "#ffe08a",
  },
  prism: {
    name: "Призма",
    desc: "Третий слот башни. Если заняты все три слота, любая синергия вызывает «резонанс»: вспышку со всеми тремя усилениями сразу",
    color: "#f0f0ff",
  },
  twin: {
    name: "Двойной заряд",
    desc: "Каждый 5-й выстрел вылетает дважды. У рельсотрона, лазера, огнемёта и ракет 5-й выстрел бьёт с двойным уроном",
    color: "#c58cff",
    epic: true,
  },
  looter: {
    name: "Мародёр",
    desc: "Уничтоженный враг с шансом 15% роняет ремкомплект",
    color: "#c58cff",
    epic: true,
  },
  adrenaline: {
    name: "Адреналин",
    desc: "Ниже 40% брони перезарядка быстрее на 30%, скорость +15%",
    color: "#c58cff",
    epic: true,
  },
  trophy: {
    name: "Трофейная броня",
    desc: "Каждые 10 убийств за волну дают щит на 25 урона до конца волны (копится)",
    color: "#c58cff",
    epic: true,
  },
  swarm: {
    name: "Рикошетный рой",
    desc: "Снаряд, убивший врага прямым попаданием, отскакивает в ближайшего врага с 50% урона, один раз",
    color: "#c58cff",
    epic: true,
  },
};

export interface ShopOffer {
  id: OfferId;
  name: string;
  desc: string;
  cost: number;
  weapon: boolean;
  mod: boolean; // усиление башни
  hullMod: boolean; // модуль корпуса
  level: number;
  maxLevel: number;
}

export const UPGRADE_DEFS: Record<
  UpgradeId,
  { name: string; desc: string; baseCost: number; maxLevel: number; weapon: boolean }
> = {
  armor: {
    name: "Композитная броня",
    desc: "−12% получаемого урона",
    baseCost: 120,
    maxLevel: 5,
    weapon: false,
  },
  speed: {
    name: "Форсированный двигатель",
    desc: "+10% скорости корпуса",
    baseCost: 100,
    maxLevel: 5,
    weapon: false,
  },
  reload: {
    name: "Автодосылатель",
    desc: "−12% времени перезарядки орудия",
    baseCost: 130,
    maxLevel: 5,
    weapon: false,
  },
  damage: {
    name: "Калиброванные снаряды",
    desc: "+20% урона всех орудий",
    baseCost: 150,
    maxLevel: 5,
    weapon: false,
  },
  range: {
    name: "Удлинённый ствол",
    desc: "+15% дальности полёта снаряда",
    baseCost: 90,
    maxLevel: 5,
    weapon: false,
  },
  bulletspeed: {
    name: "Улучшенный метательный заряд",
    desc: "+10% скорости пули",
    baseCost: 90,
    maxLevel: 5,
    weapon: false,
  },
  vitality: {
    name: "Живучесть",
    desc: "+20 к максимальному запасу прочности корпуса",
    baseCost: 150,
    maxLevel: 5,
    weapon: false,
  },
  aps: {
    name: "Комплекс активной защиты",
    desc: "Сбивает снаряд врага на подлёте; прокачка сокращает перезарядку с 12 с до 5 с",
    baseCost: 380,
    maxLevel: 5,
    weapon: false,
  },
  droneDmg: {
    name: "Боеприпасы дрона",
    desc: "+25% урона дронов-спутников",
    baseCost: 140,
    maxLevel: 5,
    weapon: false,
  },
  droneRate: {
    name: "Темп стрельбы дрона",
    desc: "+20% скорострельности дронов",
    baseCost: 140,
    maxLevel: 5,
    weapon: false,
  },
  droneRange: {
    name: "Радиус дрона",
    desc: "+20% дальности стрельбы дронов",
    baseCost: 120,
    maxLevel: 5,
    weapon: false,
  },
  w_mg: {
    name: "Пулемёт",
    desc: "Скорострельный, короткая дистанция",
    baseCost: 250,
    maxLevel: 1,
    weapon: true,
  },
  w_he: {
    name: "Фугасная пушка",
    desc: "Снаряд с уроном по площади",
    baseCost: 400,
    maxLevel: 1,
    weapon: true,
  },
  w_shotgun: {
    name: "Дробовик",
    desc: "Залп из 6 снарядов веером",
    baseCost: 450,
    maxLevel: 1,
    weapon: true,
  },
  w_rocket: {
    name: "Ракетница",
    desc: "3 самонаводящиеся ракеты, долгая перезарядка",
    baseCost: 650,
    maxLevel: 1,
    weapon: true,
  },
  w_rail: {
    name: "Рельсотрон",
    desc: "Луч-выстрел прошивает все цели на линии, огромный урон",
    baseCost: 1000,
    maxLevel: 1,
    weapon: true,
  },
  w_mlrs: {
    name: "Ракетный залп",
    desc: "Пакет направляющих: 8 ракет прямым залпом, урон по площади",
    baseCost: 850,
    maxLevel: 1,
    weapon: true,
  },
  w_flame: {
    name: "Огнемёт",
    desc: "Струя огня по всем в конусе вблизи; перегрев после 4 с стрельбы",
    baseCost: 500,
    maxLevel: 1,
    weapon: true,
  },
  w_laser: {
    name: "Фокусный лазер",
    desc: "Непрерывный луч: на одной цели урон растёт до x3 за 2.5 с",
    baseCost: 750,
    maxLevel: 1,
    weapon: true,
  },
};

export interface Vec {
  x: number;
  y: number;
}

export interface AmmoSpec {
  kind: AmmoKind;
  name: string;
  short: string;
  desc: string;
  damage: number;
  speed: number;
  cooldown: number;
  splash: number;
  spread: number;
  life: number;
  color: string;
  pellets?: number;
  homing?: boolean;
}

export const AMMO: AmmoSpec[] = [
  {
    kind: "ap",
    name: "Бронебойный",
    short: "ББ",
    desc: "Точно и часто",
    damage: 30,
    speed: 640,
    cooldown: 0.55,
    splash: 0,
    spread: 0.008,
    life: 1.7, // базовая дальность чуть урезана, чтобы прокачка дальности имела смысл
    color: "#ffd166",
  },
  {
    kind: "he",
    name: "Осколочно-фугасный",
    short: "ОФ",
    desc: "Урон по площади",
    damage: 50,
    speed: 400,
    cooldown: 1.2,
    splash: 92,
    spread: 0.012,
    life: 2.4,
    color: "#ff8c42",
  },
  {
    kind: "mg",
    name: "Пулемёт",
    short: "ПМ",
    desc: "Очереди на короткой дистанции",
    damage: 8,
    speed: 760,
    cooldown: 0.095,
    splash: 0,
    spread: 0.05,
    life: 0.9, // дальность увеличена по запросу баланса
    color: "#fff3b0",
  },
  {
    kind: "shotgun",
    name: "Дробовик",
    short: "ДР",
    desc: "Залп из 6 снарядов",
    damage: 24, // базовый урон поднят
    speed: 580,
    cooldown: 1.1,
    splash: 0,
    spread: 0.26,
    life: 0.62, // дальность чуть увеличена
    color: "#ffe2a8",
    pellets: 6,
  },
  {
    kind: "rocket",
    name: "Ракетница",
    short: "РК",
    desc: "3 самонаводящихся ракеты",
    damage: 42,
    speed: 340,
    cooldown: 3.0, // перезарядка самонаводящихся ракет — 3 с
    splash: 64,
    spread: 0.05,
    life: 3.2,
    color: "#ff9e6b",
    pellets: 3,
    homing: true,
  },
  {
    kind: "rail",
    name: "Рельсотрон",
    short: "РЛ",
    desc: "Луч прошивает все цели на линии",
    damage: 150, // прошивает линию; по одной цели урон в секунду как у ББ-пушки
    speed: 0,
    cooldown: 2.6,
    splash: 0,
    spread: 0,
    life: 0,
    color: "#9fe8ff",
  },
  {
    kind: "mlrs",
    name: "Ракетный залп",
    short: "ЗЛ",
    desc: "8 ракет прямым залпом, урон по площади",
    damage: 34,
    speed: 430,
    cooldown: 6.1, // ~2.1 с длится сам залп, дальше ~4 с перезарядки
    splash: 58,
    spread: 0.05,
    life: 1.05,
    color: "#ffab6b",
    pellets: 8,
  },
  // непрерывные орудия: damage — урон за тик, cooldown — длина тика
  {
    kind: "flame",
    name: "Огнемёт",
    short: "ОГ",
    desc: "Струя огня по всем в конусе",
    damage: 7,
    speed: 0,
    cooldown: 0.1,
    splash: 0,
    spread: 0.3, // полуширина конуса, рад
    life: 0,
    color: "#ff8a2a",
  },
  {
    kind: "laser",
    name: "Фокусный лазер",
    short: "ЛЗ",
    desc: "Луч разгоняет урон на одной цели до x3",
    damage: 6,
    speed: 0,
    cooldown: 0.1,
    splash: 0,
    spread: 0,
    life: 0,
    color: "#ff5a6a",
  },
];

// сколько секунд непрерывной стрельбы до перегрева и сколько остывать
export const HEAT: Partial<Record<AmmoKind, { max: number; cool: number }>> = {
  flame: { max: 4, cool: 1.5 },
  laser: { max: 5, cool: 1.5 },
};

export function getAmmo(kind: AmmoKind): AmmoSpec {
  return AMMO.find((a) => a.kind === kind) ?? AMMO[0];
}

// состояния, которые накладывают усиления башни
export interface Status {
  frost: number; // стаки изморози
  frostT: number; // сколько ещё держатся стаки без новых попаданий
  thawT: number; // «оттаивание»: после ледяного взрыва стаки не набираются
  chill: number; // доля замедления от холода
  chillT: number;
  acidT: number; // кислота ещё действует (в луже и 2 с после)
  acidDps: number;
  acidAcc: number;
  acidArmor: boolean; // 3-й уровень кислоты снижает броню
  steamT: number; // в облаке пара: разброс стрельбы выше
  stunT: number;
  kvx: number; // скорость отбрасывания
  kvy: number;
  knockBoom: boolean; // «Таран» уже сработал за это отбрасывание
  volley: number; // залп дробовика, из которого были последние попадания
  volleyHits: number;
  volleyFrost: number;
  hitN: number; // счётчик попаданий пулемёта
  shockT: number; // треск разряда на корпусе после молнии
  charge: number; // заряды «Сердца бури»
  frozenT: number; // полностью заморожен («Абсолютный ноль»)
  burnT: number; // горение (зажигательные)
  burnStacks: number;
  burnDps: number; // урон в секунду за стак
  burnAcc: number;
  armorBreakT: number; // «Термошок»: броня вдвое слабее
  oilT: number; // стоит на масле
}

export interface Tank {
  kind: TankKind;
  x: number;
  y: number;
  hull: number;
  turret: number;
  hp: number;
  maxHp: number;
  radius: number;
  reload: number;
  reloadTime: number;
  armor: number;
  burst: number;
  burstT: number;
  burstInterval: number;
  burstKind: "mg" | "rocket" | "mlrs" | "shell";
  mgReload: number;
  alive: boolean;
  hitFlash: number;
  recoil: number;
  treadPhase: number;
  speed: number;
  trackT: number;
  smokeT: number;
  lastDamageT: number;
  ai: "player" | "patrol" | "chase" | "attack";
  wander: Vec;
  thinkT: number;
  ride?: number; // сколько секунд ещё едет наверх на площадке подъёмника: виден и уязвим, но не воюет
  rideAt?: Vec;
  rideT?: number; // сколько длится весь подъём, без него LIFT_RISE
  size?: number; // во сколько раз рисунок крупнее обычного: вертолёт-босс
  spin?: number; // угол винта, пока он раскручивается
  // страховка от застревания: где танк был секунду назад и сколько ещё сдаёт назад
  stuckT?: number;
  stuckX?: number;
  stuckY?: number;
  unstickT?: number;
  unstickDir?: number; // куда сдавать: против того, куда танк упирался
  strafe: number;
  speedFwd: number;
  hullRot: number;
  turretRot: number;
  dmg: number;
  bulletSpeed: number;
  splash: number;
  keepDist: number;
  attackRange: number;
  score: number;
  label: string;
  // вторая башня и мортира — только у босса-супертяжа
  turret2: number;
  reload2: number;
  mortarPhase: "idle" | "track" | "lock";
  mortarT: number;
  mortarAim: Vec | null;
  // новые враги: бак «Факела», цель «Тягача», щит «Заслона»
  tankBlown?: boolean;
  buried?: boolean; // «Крот» под землёй: неуязвим и не виден
  role?: "loco" | "mortar" | "mg" | "rocket"; // часть бронепоезда
  mpart?: "seg" | "core" | "rad" | "hatch" | "cart" | "rocket"; // часть стены «Молоха», её минная вагонетка или ракета
  spart?: "hull" | "bridge" | "silo" | "scope" | "core" | "rad" | "leg"; // часть «Контейнеровоза» (корпус, рубка), «Подлодки» (корпус, шахты, перископ) или «Колосса» (корпус, ядро, радиаторы, нога)
  sx?: number; // смещение части вдоль корабля
  heal?: Tank | null;
  // враги Промзоны: фаза атаки и её таймеры
  zs?: "idle" | "aim" | "go" | "pull" | "in" | "out";
  zt?: number;
  zcd?: number;
  zacc?: number; // урон, полученный крану во время притяжения
  zn?: number; // счётчик выстрелов «Бетономешалки»: каждый третий — тройной
  zgrab?: number; // сколько бочек держит магнит
  zlock?: number; // зафиксированный угол стрелы
  zhit?: boolean; // «Резак» уже ударил в этом рывке
  zthrow?: number; // перезарядка броска танкетки краном
  mini?: boolean; // танкетка, брошенная краном: мелкая, без награды
  zowner?: Tank; // кран, который бросил танкетку
  shieldHp?: number;
  shieldMax?: number;
  shieldCd?: number; // перезарядка пробитого щита
  shieldHitT?: number; // вспышка от попадания
  shieldIdle?: number; // сколько щит не получал урона
  st: Status;
}

// откуда снаряд: орудие игрока, ледяной шип, суббоеприпас (без эффектов)
// или осколок кассетного снаряда (эффекты как у дробины)
export type ShotSrc = AmmoKind | "spike" | "sub" | "frag";

// статистика забега для экрана итогов; ключи урона — орудие или источник (drone, burn, acid, barrel, sub, frag, spike, other)
export interface RunStats {
  time: number; // секунды в бою
  dmg: Record<string, number>;
  kills: Record<string, number>;
  best: number; // самый сильный удар
  bestTag: string;
  taken: number; // полученный урон
  bosses: string[];
}

// рекорд забега (по счёту), хранится в браузере
export interface RunRecord {
  score: number;
  wave: number;
  location: number;
}

export interface Bullet {
  x: number;
  y: number;
  trail?: number; // путь до следующей порции следа стихий, px
  px: number;
  py: number;
  vx: number;
  vy: number;
  dmg: number;
  splash: number;
  life: number;
  hostile: boolean;
  air: boolean;
  color: string;
  big: boolean;
  homing?: boolean;
  target?: Tank | null;
  src?: ShotSrc;
  volley?: number;
  tr?: boolean; // трассер: у пулемёта светится каждая третья пуля
  mark?: boolean; // разрывная пуля пулемёта
  salvoLast?: boolean; // последняя ракета залпа «Града»
  fuse?: boolean; // взрывается в конце полёта
  sing?: boolean; // снаряд «Гравитационного ядра»
  bounced?: boolean; // уже отскочил по «Рикошетному рою»
  mods?: ModSlot[]; // свой набор усилений (дрон, осколки брони) вместо слотов башни
  owner?: Tank; // кто выпустил вражеский снаряд
  drone?: boolean; // выстрел дрона: урон идёт в статистику дронов
  ambush?: boolean; // выстрел из невидимости
  travel?: number; // пройденный путь: от него растёт урон кинетических
  bounces?: number; // сколько раз уже срикошетил
  pierced?: number; // сколько врагов уже пробил
  skip?: Tank[]; // кого снаряд уже задел и пролетает насквозь
  billiard?: boolean; // отскочил от стены при «Бильярде»
  deflected?: boolean; // дефлектор уже увёл этот снаряд
  reflected?: boolean; // отражён дефлектором: теперь летит во врагов
  size?: number; // крупный снаряд босса: радиус для попадания и вида
  // навесной снаряд мортиры босса: летит по дуге в зафиксированную точку
  arc?: {
    sx: number;
    sy: number;
    tx: number;
    ty: number;
    t: number;
    dur: number;
    h: number;
    warn?: boolean; // красный круг на месте падения
    size?: number; // калибр снаряда в полёте
    cluster?: number; // кассета: сколько суббоеприпасов разлетится при падении
    pipe?: boolean; // труба «Молоха»: упав, остаётся лежать укрытием
    barrel?: boolean; // бочка, брошенная краном: в полёте выглядит бочкой
    tank?: boolean; // танкетка, брошенная краном: после падения едет в бой
    concrete?: boolean; // ком бетона «Бетономешалки»: оставляет мокрую лужу
    rot?: number; // кувыркание в полёте
  };
}

export interface Beam {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  maxLife: number;
  color: string;
  width: number;
  rail?: ModId[]; // луч рельсотрона: вид по усилениям выстрела
}

export interface Puddle {
  x: number;
  y: number;
  r: number;
  t: number;
  dur: number;
  dps: number;
  armor: boolean;
  splashed: boolean;
  // кислотная полоса рельсотрона
  line?: { x1: number; y1: number; x2: number; y2: number };
}

export interface Cloud {
  x: number;
  y: number;
  r: number;
  t: number;
  dur: number;
}

export type ObstacleKind = "steel" | "crate" | "barrel" | "gas" | "pylon";

export interface Obstacle {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: ObstacleKind;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  shade: number;
  crushed?: boolean; // раздавлен боссом: стальной блок вернётся к следующей волне
  pipe?: boolean; // упавшая горящая труба «Молоха»
  pipeT?: number; // сколько секунд труба ещё простоит, потом прогорает
  cast?: number; // застывший бетон: сколько секунд ещё простоит
  ware?: boolean; // склад «Порта»: рисуется зданием
  door?: "top" | "bottom"; // дверь комнаты: закрытая стоит стальной заслонкой
  // облик в комнате-месте. Деревня (village.ts): дом и кирпичная стена рушатся, остальное не ломается
  // Арены (covers.ts): контейнер, бетонный блок и мешки рушатся, остальное не ломается
  look?: "house" | "wall" | "block" | "plane" | "rampart" | "stand" | "champion" | "bowl" | "hedgehog" | "stack" | "box" | "concrete" | "bags"
    | "tower" | "hulk" | "fuel" | "pillar" | "plinth" | "titan"; // арены боссов
}

// лужа бетона «Бетономешалки»: мокрая замедляет игрока, застыв, становится временной стенкой
export interface ConcretePool {
  x: number;
  y: number;
  r: number;
  t: number;
  wet: number; // через сколько секунд застынет
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  grow: number;
  color: string;
  kind: "spark" | "fire" | "smoke" | "debris" | "flash";
  rot: number;
  vr: number;
}

export interface Track {
  x: number;
  y: number;
  angle: number;
  life: number;
}

export interface Pickup {
  x: number;
  y: number;
  t: number;
}

// трофейный ящик; ride: сколько секунд ещё едет наверх на площадке подъёмника;
// found: стоял на поле, а не выпал из босса
export interface Chest extends Pickup {
  ride?: number;
  found?: boolean;
}

export interface Mine {
  x: number;
  y: number;
  r: number;
  t: number;
}

export interface FloatText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  size: number;
}

export interface Decal {
  x: number;
  y: number;
  r: number;
  a: number;
}

export interface WorldMap {
  w: number;
  h: number;
  obstacles: Obstacle[];
  spawns: Vec[];
  playerStart: Vec;
  loc: number; // 1 — первая арена, 2 — «Промзона», 3 — «Порт»
  rail: { y: number; h: number } | null; // железная дорога поперёк карты
  pylons: { a: Obstacle; b: Obstacle }[]; // пары опор трансформатора
  pools: { x: number; y: number; r: number }[]; // ядовитые отстойники
  port?: PortLayout; // вода, причалы и маяк «Порта»
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// «Порт»: глубокая вода не пускает наземные танки (снаряды летят поверх), мелководье тормозит
export interface PortLayout {
  deep: Rect[];
  shallow: Rect[];
  water: Rect[]; // вся вода целиком: заливка и волны
  quays: Rect[]; // набережные (суша, для вида)
  piers: Rect[]; // пирсы и мостки: суша над водой
  bridges: (Rect & { horiz?: boolean })[]; // мосты; horiz: едут слева направо
  lights: { x: number; y: number; flip?: boolean }[]; // маяки; flip: стоит слева, луч ходит зеркально
  yard?: PortYard; // оформление большой карты: дорога, рельсы крана, волнорез; в комнатах нет
  sea: { y: number; x?: number }; // край моря, из которого выходит «Колосс»: верхнее и, если есть, правое
  moat?: boolean; // это ров Арены: рисует его сама арена
  canalSite?: Rect; // здесь откроется канал «Контейнеровоза»
  dockSites?: PortDock[]; // здесь откроются доки «Подлодки»
  canal?: PortCanal; // канал «Контейнеровоза»: открывается на 7-й волне и остаётся до конца локации
  docks?: PortDocks; // сухие доки «Подлодки»: открываются на 14-й волне и остаются
}

export interface PortYard {
  roadY: number;
  seaX: number; // левая граница правого моря
  rails: number[]; // рельсы контейнерного крана
  railSegs: [number, number][];
  lamps: Vec[];
}

// док: по какой оси расходятся плиты и с какой задержкой
export type PortDock = Rect & { axis: "x" | "y"; delay: number };

// два сухих дока: плиты расходятся, под ними вода, связанная шлюзами с морем
export interface PortDocks {
  sites: PortDock[];
  open: number[]; // 0..1 по докам
  alarm: number;
  ride: { o: Obstacle; dock: number; side: -1 | 1 }[];
  done: boolean; // вода уже в port.water и port.deep
}

// мини-босс Порта «Подлодка»: под водой идёт к воде у игрока, всплывает, бьёт орудием, ракетами и торпедами
export interface SubFight {
  stage: "intro" | "fight" | "sink";
  t: number;
  hp: number;
  maxHp: number;
  armor: number;
  dmg: number;
  x: number;
  y: number;
  a: number;
  phase: 1 | 2;
  mode: "under" | "rings" | "rise" | "up" | "dive";
  mt: number; // время в режиме
  from: Vec; // откуда подходит перископ
  up: number; // 0..1 всплыла
  ap: number; // 0..1 подход перископа к точке всплытия (под водой)
  open: number; // 0..1 крышки шахт
  aim: number;
  rec: number;
  fired: number; // выстрелов орудия за всплытие
  launched: boolean;
  torp: boolean;
  rockets: { sx: number; sy: number; tx: number; ty: number; delay: number; t: number; dur: number }[];
  torps: { x: number; y: number; tx: number; ty: number; a: number }[];
  parts: Tank[];
}

// финальный босс Порта «Колосс»: шагоход-паук на шести гидравлических ногах
export interface ColLeg {
  hp: number;
  maxHp: number;
  dead: boolean;
  fx: number; // стопа в мире
  fy: number;
  z: number; // высота стопы над землёй (единицы эскиза)
  sx: number; // откуда шагает или замахивается
  sy: number;
  tx: number; // куда шагает
  ty: number;
  step: number; // 0..1 шаг идёт, -1 стоит
  stab: number; // >= 0 удар идёт: время с начала замаха; -1 нет
  stabT: number; // длительность замаха
  mx: number; // метка удара на земле
  my: number;
  stuck: number; // > 0 стопа застряла в земле после удара
}

export interface ColDrone {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  t: number; // < 0 ещё в люке
  dur: number;
}

export interface ColossusFight {
  stage: "intro" | "fight" | "death";
  t: number; // время в стадии
  hp: number;
  maxHp: number;
  armor: number;
  dmg: number;
  x: number;
  y: number;
  a: number; // куда смотрит нос
  vx: number;
  vy: number;
  z: number; // высота корпуса над землёй (единицы эскиза)
  phase: 1 | 2 | 3;
  side: number; // в какую сторону обходит игрока: 1 или -1
  sideT: number;
  legs: ColLeg[];
  parts: Tank[];
  // башня со спаренной пушкой
  tur: number; // поворот башни относительно корпуса
  recoil: [number, number];
  gunCd: number;
  gunShots: number; // сколько выстрелов осталось в очереди
  gunGap: number;
  stabCd: number;
  rings: { x: number; y: number; r: number; max: number; hit: boolean }[];
  dust: { x: number; y: number; t: number }[];
  smoke: { x: number; y: number; r: number; a: number; vx: number; vy: number; hot: boolean }[];
  smokeT: number;
  // 2-я фаза: контейнеры-пусковые, мины-дроны, перегрев труб
  pods: number; // 0..1 створки контейнеров раскрыты
  podsT: number; // > 0 идёт залп
  salvoFired: boolean;
  salvoCd: number;
  rockets: { sx: number; sy: number; tx: number; ty: number; delay: number; t: number; dur: number }[];
  drones: ColDrone[];
  droneCd: number;
  heat: number; // 0..1 радиаторы открыты
  heatT: number; // > 0 перегрев идёт
  // 3-я фаза: главный луч башни, потом открытое ядро
  beam: "idle" | "charge" | "lock" | "fire" | "core";
  beamT: number;
  beamAim: number; // мировой угол луча
  beamLen: number;
  beamHitCd: number;
  glow: number; // 0..1 заряд луча
  core: number; // 0..1 ядро открыто
  contactCd: number;
  deathT: number;
}

// канал-тупик под северным бассейном с воротами шлюза поперёк
export interface PortCanal {
  rect: Rect; // весь канал
  lock: Rect; // ворота шлюза у входа: закрытые служат проездом
  open: number; // 0..1, насколько разошлись плиты двора
  gate: "open" | "closing" | "closed" | "broken";
  gateK: number; // 0..1, насколько сошлись створки
  alarm: number; // сколько ещё мигают маячки
  ride: { o: Obstacle; side: -1 | 1 }[]; // контейнеры, которые уезжают вместе с плитами
}

// мини-босс Порта «Контейнеровоз»: стоит в канале, две башни в контейнерах-ловушках, кран, рубка
export interface ShipFight {
  stage: "intro" | "fight" | "ram" | "sink";
  t: number; // время в стадии
  hp: number;
  maxHp: number;
  armor: number;
  dmg: number;
  x: number; // центр корабля
  y: number;
  a: number; // курс: куда смотрит нос
  path: number; // пройденный путь по маршруту захода
  phase: 1 | 2;
  traps: number; // 0..1, откинуты стенки контейнеров-ловушек
  aims: number[]; // углы башен в мире
  rec: number[]; // откат стволов
  shotT: number; // фаза цикла выстрелов
  crane: { t: number; tx: number; ty: number; on: boolean } | null; // цикл крана и точка сброса (в мире)
  drops: Obstacle[]; // сброшенные контейнеры
  lobs: { sx: number; sy: number; tx: number; ty: number; delay: number; t: number; dur: number }[]; // навесные снаряды башен по игроку за укрытием
  parts: Tank[];
  smokeT: number;
}

export interface Drone {
  x: number;
  y: number;
  angle: number;
  rotor: number;
  bob: number;
  cd: number;
  slot: number; // номер в ангаре: по нему берётся настройка DroneCfg
}

// мина игрока (постановщик мин)
export interface PlayerMine {
  x: number;
  y: number;
  t: number;
  mod: ModSlot | null;
}

export interface HudState {
  screen: GameScreen;
  tut: { step: TutStep; ok: boolean } | null; // идёт обучение: текущий шаг и выполнен ли он
  trained: boolean; // этот забег начался с обучения
  location: number;
  hullName: string;
  exitOpen: boolean;
  hp: number;
  maxHp: number;
  ammo: number;
  reload: number;
  score: number;
  money: number;
  kills: number;
  level: number;
  xp: number;
  xpNext: number; // 0 — максимальный уровень
  rerollCost: number;
  wave: number;
  enemiesLeft: number;
  owned: AmmoKind[];
  upgrades: Record<StatId, number>;
  shop: ShopOffer[] | null;
  mods: ModSlot[];
  modSlots: number;
  dash: { cd: number; cdMax: number; charges: number; maxCharges: number };
  hull: HullKind;
  hullMods: HullSlot[];
  hullSlots: number;
  shield: { owned: boolean; charges: number; max: number; broken: boolean; cd: number };
  stealth: { owned: boolean; on: boolean; charge: number };
  drones: DroneCfg[];
  mineMod: ModId | null;
  t2Mod: ModId | null;
  mk2: boolean;
  mk3: boolean;
  banner: { id: number; title: string; sub: string } | null;
  combos: ComboId[]; // собранные синергии
  legendaries: LegendaryId[];
  legendaryOffer: LegendaryId[] | null; // выбор из трофейного ящика
  offerBoss: boolean; // ящик выпал из босса, иначе стоял на поле
  catalyst: number; // сколько ещё длится «Катализ», с
  synergy: { seq: number; ids: ComboId[] } | null; // только что собранные
  muted: boolean;
  run: RunStats;
  record: { prev: RunRecord | null; isNew: boolean } | null; // на экране итогов
  meta: import("./meta").MetaState;
  achToast: { id: import("./meta").AchId; seq: number } | null; // только что открытое достижение
  aps: { owned: boolean; cd: number; cdMax: number };
  heat: { on: boolean; frac: number; over: boolean }; // перегрев огнемёта и лазера
  emp: { owned: boolean; cd: number; cdMax: number };
  capacitor: { owned: boolean; charge: number }; // charge: доля от потолка, 0..1
  emergency: { owned: boolean; left: number };
  god: boolean; // отладка: бессмертие
  reviveReady: boolean; // экран поражения: можно вернуться в бой за рекламу, раз за забег
  waveCashX2: number; // магазин: сколько денег даст удвоение награды за волну, 0 если уже взято
  // большой босс: имя внизу экрана на выезде, потом полоса брони
  boss: { name: string; sub: string; hp: number; maxHp: number; phase: number; title: boolean; bar: boolean; tag?: string } | null;
}

export type BossAttack = "none" | "gatling" | "carpet" | "wall" | "chase" | "cluster";

// большой босс локации: катсцена появления и атаки
export interface BossFight {
  tank: Tank;
  name: string;
  sub: string;
  intro: number; // с начала катсцены, с
  cracks: Vec[][]; // трещины на стене арены
  phase: 1 | 2;
  atk: BossAttack;
  last: BossAttack;
  atkT: number;
  atkN: number;
  pts: Vec[]; // точки залпа «ковра»
  cd: number; // пауза до следующей атаки
  spin: number; // блок стволов
  spinV: number;
  heat: number; // 0..1, стволы раскаляются при раскрутке
  mgA: number[]; // угловые пулемёты
  mgCd: number[];
  mgBurst: number[];
  mgT: number[];
  wall: { dir: number; gap: number; row: number; t: number; x: number; y: number } | null;
  contactCd: number;
  deathT: number; // > 0: горит и взрывается после гибели
  deathX: number;
  deathY: number;
}

// наземный разрыв с предупреждением: огненный вал босса
export interface GroundBlast {
  x: number;
  y: number;
  r: number;
  t: number;
  delay: number;
  dmg: number;
  loud: boolean;
}

// масляное пятно распылителя
export interface OilSpot {
  x: number;
  y: number;
  r: number;
  t: number;
  dur: number;
  fire?: number; // подожжено огнемётом: сколько ещё горит
}
