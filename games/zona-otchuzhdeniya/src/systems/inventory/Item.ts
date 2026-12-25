/**
 * Определения предметов (из JSON) и экземпляры предметов (с уникальным uid и состоянием).
 * Экземпляры — простые сериализуемые объекты: их можно класть в сейв как есть.
 */
import { makeUid } from '../../core/math';

export type ItemCategory =
  | 'weapon'
  | 'magazine'
  | 'ammo'
  | 'mod'
  | 'armor'
  | 'helmet'
  | 'rig'
  | 'backpack'
  | 'secure'
  | 'case'
  | 'headphones'
  | 'nvg'
  | 'face'
  | 'armband'
  | 'medical'
  | 'food'
  | 'barter'
  | 'key'
  | 'money'
  | 'quest'
  | 'grenade'
  | 'melee'
  | 'special'
  | 'map';

export type EquipSlot = 'helmet' | 'headphones' | 'face' | 'armor' | 'rig' | 'backpack' | 'primary' | 'secondary' | 'holster' | 'melee' | 'secure' | 'armband';

export const EQUIP_SLOTS: EquipSlot[] = ['helmet', 'headphones', 'face', 'armor', 'rig', 'backpack', 'primary', 'secondary', 'holster', 'melee', 'secure', 'armband'];

export type FireMode = 'single' | 'burst' | 'auto';
export type WeaponClass = 'pistol' | 'smg' | 'assault' | 'shotgun' | 'sniper' | 'carbine' | 'launcher';

export interface GridDef {
  w: number;
  h: number;
}

export interface ContainerFilter {
  /** Разрешённые категории или id предметов (если задано — всё остальное запрещено). */
  allow?: string[];
  /** Запрещённые категории или id. */
  deny?: string[];
}

export interface AmmoStats {
  caliber: string;
  damage: number;
  penetration: number;
  /** % от пробития, уходящий в износ брони. */
  armorDamage: number;
  fragmentationChance: number;
  /** м/с (реальная скорость, в игре масштабируется). */
  speed: number;
  tracer: boolean;
  ricochetChance: number;
  lightBleedChance: number;
  heavyBleedChance: number;
  /** Кол-во поражающих элементов (картечь). */
  pellets?: number;
  /** Доп. разброс картечи (MOA-эквивалент в градусах). */
  spreadDeg?: number;
  /** Модификатор шанса осечки (1 = норма). */
  misfireMult?: number;
  /** Модификатор отдачи. */
  recoilMult?: number;
  /** Суб-звуковой (тише с глушителем). */
  subsonic?: boolean;
  /** Заряд гранатомёта: летит ракетой и взрывается (см. combat/Rockets). */
  rocket?: RocketStats;
}

/** Взрыв (ракета гранатомёта). Урон по радиусу убывает; тонкие стены пропускают ударную волну с ослаблением. */
export interface BlastStats {
  radiusMeters: number;
  coreDamage: number;
  /** Показатель убывания урона: damage = core × (1 − d/r)^falloffPower. */
  falloffPower: number;
  penetration: number;
  armorDamagePct: number;
  contusionSec: number;
  fragments: number;
  fragmentDamage: number;
  fragmentPenetration: number;
  /** Материалы с penResist не выше этого пропускают ударную волну (бетон, кирпич — держат). */
  wallPassMaxPenResist: number;
  /** Доп. множитель к (1 − damageLoss) материала при прохождении стены. */
  wallDamageKeep: number;
  maxWallsPassed: number;
  /** Вспышка засвечивает ПНВ в этом радиусе (при прямой видимости). */
  nvgFlareRadiusMeters: number;
}

export interface RocketStats {
  /** Скорость полёта, игровых м/с. */
  speedMetersPerSec: number;
  /** Дистанция взведения: ближе ракета не взрывается, а бьёт как болванка. */
  armMeters: number;
  /** Самоликвидация (взрыв) на этой дальности. */
  maxRangeMeters: number;
  blast: BlastStats;
}

/** Гранатомёт: подготовка к выстрелу и реактивная струя. */
export interface LauncherStats {
  aimTime: number;
  backblast: { lengthMeters: number; arcDeg: number; damage: number; contusionSec: number; wallReflectMeters: number; wallReflectDamage: number };
}

export interface WeaponStats {
  class: WeaponClass;
  caliber: string;
  fireModes: FireMode[];
  rpm: number;
  burstCount?: number;
  ergonomics: number;
  verticalRecoil: number;
  horizontalRecoil: number;
  /** Кучность в MOA. */
  accuracyMoa: number;
  /** Совместимые магазины (id). Если internalMag — магазин встроенный. */
  magazines: string[];
  internalMag?: number;
  /** Заряжание обоймой: столько патронов за одно действие (вместо поштучного). */
  clipSize?: number;
  /** Помпа/затвор: после каждого выстрела нужна перезарядка патронника (сек). */
  cycleTime?: number;
  /** Слоты модулей: slot -> список совместимых id. */
  slots: Record<string, string[]>;
  /** Модули по умолчанию: slot -> id. */
  defaultMods?: Record<string, string>;
  durability: number;
  /** Базовое время перезарядки (сек). */
  reloadTime: number;
  /** Скорость полёта пули множитель (длина ствола). */
  velocityMult: number;
  /** Длина ствола для отрисовки (px). */
  length: number;
  /** Свой звук выстрела (иначе — по классу оружия). */
  soundTag?: string;
  /** Множитель разлёта дроби (короткий ствол без чока — шире; 1 — как у патрона). */
  pelletSpreadMult?: number;
  /** Прицельный выстрел: задержка дыхания и бонус по неподвижной цели (шанс попасть в голову). */
  marksman?: { steadySec: number; headMultMax: number; stillTargetMult: number };
  /** Гранатомёт. */
  launcher?: LauncherStats;
}

export interface ModStats {
  slot: string;
  ergonomics?: number;
  /** Относительное изменение отдачи в % (-15 = на 15% меньше). */
  recoilPct?: number;
  accuracyMoa?: number;
  velocityMult?: number;
  suppressor?: boolean;
  flashlight?: boolean;
  laser?: boolean;
  /** Инфракрасный лазер (виден только в ПНВ). */
  irLaser?: boolean;
  /** Прицел: дополнительный вынос камеры при прицеливании и сужение разброса. */
  scope?: { lookAhead: number; aimSpreadMult: number };
  lengthAdd?: number;
}

export interface MagazineStats {
  caliber: string;
  capacity: number;
  ergonomics: number;
  /** Время зарядки одного патрона (сек). */
  loadTime: number;
  /** Модификатор шанса заклинивания. */
  malfunctionMult: number;
}

export type ArmorMaterial = 'aramid' | 'steel' | 'ceramic' | 'uhmwpe' | 'titanium' | 'combined';

export interface ArmorStats {
  class: number;
  durability: number;
  material: ArmorMaterial;
  zones: string[];
  movementPenalty: number;
  ergonomicsPenalty: number;
  /** Доля урона, проходящая при непробитии (тупая травма). */
  bluntThroughput: number;
  /** Шанс рикошета (шлемы). */
  ricochetChance?: number;
  /** Снижение слуха (глухие шлемы). */
  hearingPenalty?: number;
}

export type MedKind = 'medkit' | 'bandage' | 'tourniquet' | 'splint' | 'surgery' | 'painkiller' | 'stim';

export interface MedStats {
  kind: MedKind;
  /** Запас очков аптечки (HP) или кол-во применений. */
  resource: number;
  useTime: number;
  /** Сколько HP восстанавливает аптечка за одно применение (тратит столько же очков). */
  hpRate?: number;
  /** Стоимость снятия лёгкого/тяжёлого кровотечения и перелома в очках. */
  lightBleedCost?: number;
  heavyBleedCost?: number;
  fractureCost?: number;
  /** Может ли снимать эти эффекты. */
  cures?: string[];
  /** Длительность эффекта (обезболивающие, стимуляторы). */
  duration?: number;
  /** Эффекты стимулятора: список {effect, value, duration, delay}. */
  effects?: Array<{ effect: string; value: number; duration: number; delay?: number }>;
  /** Снижение максимума HP после хирургии (доля). */
  maxHpPenalty?: number;
}

export interface FoodStats {
  energy: number;
  hydration: number;
  useTime: number;
  /** Количество порций. */
  portions: number;
}

export interface KeyStats {
  uses: number;
}

export type GrenadeKind = 'frag' | 'flash' | 'smoke' | 'flare';

export interface GrenadeStats {
  kind: GrenadeKind;
  fuse: number;
  radius: number;
  fragments?: number;
  fragmentDamage?: number;
  fragmentPenetration?: number;
  smokeDuration?: number;
  flashDuration?: number;
}

export interface MeleeStats {
  damage: number;
  penetration: number;
  range: number;
  arcDeg: number;
  cooldown: number;
  bleedChance: number;
}

export interface ItemDef {
  id: string;
  name: string;
  short: string;
  category: ItemCategory;
  w: number;
  h: number;
  weight: number;
  price: number;
  stack: number;
  /** Редкость 1..5 (влияет на лут-таблицы и цвет рамки). */
  rarity: number;
  /** Требует осмотра, чтобы узнать название и цену. */
  unknown?: boolean;
  desc?: string;
  color?: string;
  icon?: string;
  tags?: string[];
  equipSlot?: EquipSlot;
  grids?: GridDef[];
  filter?: ContainerFilter;
  weapon?: WeaponStats;
  magazine?: MagazineStats;
  ammo?: AmmoStats;
  mod?: ModStats;
  armor?: ArmorStats;
  med?: MedStats;
  food?: FoodStats;
  key?: KeyStats;
  grenade?: GrenadeStats;
  melee?: MeleeStats;
  headphones?: { hearingMult: number };
  nvg?: { range: number };
  /** Для квестовых предметов: id квеста. */
  quest?: string;
  /** Для денег: код валюты. */
  currency?: string;
}

export interface GridState {
  w: number;
  h: number;
  items: Placement[];
}

export interface Placement {
  item: ItemInstance;
  x: number;
  y: number;
  /** Повёрнут на 90°. */
  r: boolean;
}

export interface ItemInstance {
  uid: string;
  id: string;
  count: number;
  /** Найдено в рейде. */
  fir?: boolean;
  /** Осмотрен (для «неизвестных» предметов). */
  examined?: boolean;
  dur?: number;
  maxDur?: number;
  /** Ресурс: очки аптечки, порции еды, использования ключа. */
  res?: number;
  grids?: GridState[];
  /** Патроны в магазине: от дна к верху (верхний — последний элемент). */
  ammo?: string[];
  chamber?: string | null;
  mag?: ItemInstance | null;
  mods?: Record<string, ItemInstance | null>;
  fireMode?: FireMode;
  /** id страховщика. */
  insured?: string;
  /** Только что куплен (подсветка в тайнике, пока игрок не переложит предмет). */
  fresh?: boolean;
  /** Казённое (бесплатный комплект со склада): торговцы не покупают. */
  issued?: boolean;
  tacticalOn?: boolean;
}

/** Реестр определений предметов. */
export interface ItemRegistry {
  get(id: string): ItemDef;
  has(id: string): boolean;
}

export interface CreateItemOptions {
  count?: number;
  fir?: boolean;
  examined?: boolean;
  /** Доля прочности (0..1) для оружия/брони. */
  durFrac?: number;
  /** Магазин: заполнить этим патроном. */
  fillAmmo?: string;
  fillCount?: number;
  /** Оружие: установить модули по умолчанию и магазин. */
  withDefaults?: boolean;
  /** Оружие: дослать патрон. */
  chambered?: boolean;
}

export function createItem(reg: ItemRegistry, id: string, opts: CreateItemOptions = {}): ItemInstance {
  const def = reg.get(id);
  const it: ItemInstance = { uid: makeUid(), id, count: Math.max(1, Math.min(def.stack, opts.count ?? 1)) };
  if (opts.fir) it.fir = true;
  if (def.unknown && !opts.examined) it.examined = false;
  if (def.grids) it.grids = def.grids.map((g) => ({ w: g.w, h: g.h, items: [] }));
  if (def.armor) {
    it.maxDur = def.armor.durability;
    it.dur = Math.max(1, Math.round(def.armor.durability * (opts.durFrac ?? 1) * 10) / 10);
  }
  if (def.weapon) {
    it.maxDur = def.weapon.durability;
    it.dur = Math.max(1, Math.round(def.weapon.durability * (opts.durFrac ?? 1)));
    it.fireMode = def.weapon.fireModes[0];
    it.chamber = null;
    it.mods = {};
    for (const slot of Object.keys(def.weapon.slots)) it.mods[slot] = null;
    if (def.weapon.internalMag) {
      it.ammo = [];
    }
    const launcher = def.weapon.class === 'launcher';
    if (opts.withDefaults) {
      for (const [slot, modId] of Object.entries(def.weapon.defaultMods ?? {})) {
        if (reg.has(modId)) it.mods[slot] = createItem(reg, modId, { fir: opts.fir });
      }
      if (!def.weapon.internalMag && def.weapon.magazines.length) {
        it.mag = createItem(reg, def.weapon.magazines[0], { fir: opts.fir, fillAmmo: opts.fillAmmo, fillCount: opts.fillCount });
      }
      if (def.weapon.internalMag && opts.fillAmmo && !launcher) {
        const n = Math.min(def.weapon.internalMag, opts.fillCount ?? def.weapon.internalMag);
        it.ammo = new Array(n).fill(opts.fillAmmo);
      }
    }
    // гранатомёт: заряд один — сразу в стволе (без запаса во «встроенном магазине»)
    if (launcher) {
      if (opts.fillAmmo && (opts.chambered || opts.withDefaults)) it.chamber = opts.fillAmmo;
    } else if (opts.chambered && opts.fillAmmo) it.chamber = opts.fillAmmo;
  }
  if (def.magazine) {
    it.ammo = [];
    if (opts.fillAmmo) {
      const n = Math.min(def.magazine.capacity, opts.fillCount ?? def.magazine.capacity);
      it.ammo = new Array(n).fill(opts.fillAmmo);
    }
  }
  if (def.med) it.res = def.med.resource;
  if (def.food) it.res = def.food.portions;
  if (def.key) it.res = def.key.uses;
  if (def.melee) {
    it.maxDur = 100;
    it.dur = 100;
  }
  return it;
}

/** Размер предмета с учётом поворота. */
export function itemSize(def: ItemDef, rotated: boolean): [number, number] {
  return rotated ? [def.h, def.w] : [def.w, def.h];
}

/** Обход всех вложенных предметов (включая сам предмет). */
export function forEachNested(item: ItemInstance, cb: (it: ItemInstance, parent: ItemInstance | null) => void, parent: ItemInstance | null = null): void {
  cb(item, parent);
  if (item.grids) for (const g of item.grids) for (const p of g.items) forEachNested(p.item, cb, item);
  if (item.mag) forEachNested(item.mag, cb, item);
  if (item.mods) for (const m of Object.values(item.mods)) if (m) forEachNested(m, cb, item);
}

/** Глубокая копия экземпляра с новыми uid (для «возврата» страховки, дублей в дебаге). */
export function cloneItem(item: ItemInstance, newUids = true): ItemInstance {
  const copy: ItemInstance = JSON.parse(JSON.stringify(item));
  if (newUids) forEachNested(copy, (it) => (it.uid = makeUid()));
  return copy;
}

/** Суммарный вес предмета с содержимым (кг). */
export function itemWeight(reg: ItemRegistry, item: ItemInstance): number {
  const def = reg.get(item.id);
  let w = def.weight * item.count;
  if (item.grids) for (const g of item.grids) for (const p of g.items) w += itemWeight(reg, p.item);
  if (item.mag) w += itemWeight(reg, item.mag);
  if (item.mods) for (const m of Object.values(item.mods)) if (m) w += itemWeight(reg, m);
  if (item.ammo) for (const a of item.ammo) w += reg.has(a) ? reg.get(a).weight : 0.01;
  if (item.chamber && reg.has(item.chamber)) w += reg.get(item.chamber).weight;
  return w;
}

/** Предмет «неопознан» (нужно осмотреть). */
export function isUnknown(item: ItemInstance): boolean {
  return item.examined === false;
}

/** Совпадение фильтра с определением: по категории, id или тегу. */
function matches(def: ItemDef, keys: string[]): boolean {
  return keys.includes(def.category) || keys.includes(def.id) || (def.tags ?? []).some((t) => keys.includes(t));
}

/** Можно ли поместить предмет в контейнер с определением containerDef. */
export function containerAccepts(reg: ItemRegistry, containerDef: ItemDef, item: ItemInstance): boolean {
  const def = reg.get(item.id);
  const f = containerDef.filter;
  if (f?.allow && !matches(def, f.allow)) return false;
  if (f?.deny && matches(def, f.deny)) return false;
  // Нельзя класть контейнер с сетками в самого себя/в свои потомки — проверяется на уровне Grid.
  return true;
}
