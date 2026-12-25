/**
 * Персонаж рейда (игрок и ИИ одинаково): позиция, стойка, выносливость, экипировка.
 * Управляется через Intent — игрок заполняет его с клавиатуры/мыши, ИИ — из «мозга».
 */
import type { Equipment } from '../inventory/Equipment';
import type { ItemInstance } from '../inventory/Item';
import type { HealthState } from '../health/BodyParts';
import type { ShieldState } from '../combat/Shield';

export type Faction = 'player' | 'wild' | 'raider' | 'boss' | 'guard' | 'dummy' | 'pmc';
export type Stance = 'stand' | 'crouch' | 'prone';
export type WeaponSlot = 'primary' | 'secondary' | 'holster' | 'melee';

export interface Intent {
  /** Желаемое направление движения в мировых координатах (нормализованное или 0). */
  moveX: number;
  moveY: number;
  lookAngle: number;
  sprint: boolean;
  aim: boolean;
  /** Спуск зажат. */
  fire: boolean;
  /** Спуск нажат в этом кадре. */
  firePressed: boolean;
  /** -1 — влево, 1 — вправо, 0 — нет. */
  lean: number;
}

export function emptyIntent(): Intent {
  return { moveX: 0, moveY: 0, lookAngle: 0, sprint: false, aim: false, fire: false, firePressed: false, lean: 0 };
}

/** Действие с длительностью (перезарядка, лечение, обыск, отпирание...). */
export interface TimedAction {
  kind: string;
  label: string;
  duration: number;
  elapsed: number;
  /** Замедляет движение. */
  slow: boolean;
  /** Прерывается бегом. */
  cancelOnSprint: boolean;
  /** Запрещает стрельбу во время действия. */
  blocksFire: boolean;
  onComplete: () => void;
  onCancel?: () => void;
  /** Вызывается каждый кадр (например, постепенный обыск). */
  onTick?: (dt: number, frac: number) => void;
}

let charCounter = 0;

export class Character {
  readonly id: string;
  name: string;
  faction: Faction;
  readonly isPlayer: boolean;
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  facing = 0;
  radius: number;
  stance: Stance = 'stand';
  /** Текущее выглядывание (-1..1), плавно стремится к intent.lean. */
  lean = 0;
  intent: Intent = emptyIntent();
  equipment: Equipment;
  activeSlot: WeaponSlot = 'primary';
  alive = true;
  deathTime = 0;
  sprinting = false;
  aiming = false;
  moving = false;
  speed = 0;
  /** Накопленная дистанция для шагов. */
  stepAccum = 0;
  legs = 100;
  arms = 100;
  legsMax = 100;
  armsMax = 100;
  legsExhausted = false;
  armsExhausted = false;
  breathTimer = 0;
  /** Кэш веса экипировки (кг), обновляется при изменении инвентаря. */
  weight = 0;
  weightDirty = true;
  flashlightOn = false;
  nvgOn = false;
  inBush = false;
  lastTileX = -1;
  lastTileY = -1;
  /** Множитель слуха (контузия и т.п.). */
  hearingMult = 1;
  /** Точка обзора/выстрела с учётом выглядывания. */
  eyeX = 0;
  eyeY = 0;
  /** Время последнего полученного урона (для ИИ/эффектов). */
  lastHurtTime = -999;
  /** Текущее длительное действие. */
  action: TimedAction | null = null;
  /** Здоровье по частям тела (одинаковая модель для игрока и ИИ). */
  health!: HealthState;
  /** Последний, кто нанёс урон (для статистики убийств). */
  lastAttackerId: string | null = null;
  /** Произвольные данные подсистем (ИИ, статистика). */
  tags: Record<string, unknown> = {};
  /** Множитель скорости ходьбы (босс со щитом медленнее). */
  speedMult = 1;
  /** Своя скорость поворота, °/с (null — как у всех). */
  turnRateDeg: number | null = null;
  /** Может ли бегать. */
  canSprint = true;
  /** Множитель радиуса слышимости шагов (тяжёлые шаги босса). */
  stepLoudness = 1;
  /** Особый звук шагов (SoundFeedback): 'heavy' — тяжёлые шаги и лязг щита. */
  stepProfile: '' | 'heavy' = '';
  /** Щит перед персонажем (только у босса; не предмет инвентаря). */
  shield: ShieldState | null = null;
  /** Встроенный ПНВ — часть модели (у Бена): работает как ПНВ, но не предмет и не лутается. */
  builtinNvg = false;
  /** Свечение ПНВ (точки на месте глаз), видимое игроку при прямой видимости. null — не светится. */
  nvgGlow: { color: number; intensity: number } | null = null;

  constructor(opts: { name: string; faction: Faction; isPlayer?: boolean; equipment: Equipment; radius: number; id?: string }) {
    this.id = opts.id ?? `${opts.faction}_${++charCounter}`;
    this.name = opts.name;
    this.faction = opts.faction;
    this.isPlayer = !!opts.isPlayer;
    this.equipment = opts.equipment;
    this.radius = opts.radius;
  }

  get activeWeapon(): ItemInstance | null {
    return this.equipment.slots[this.activeSlot] ?? null;
  }

  markInventoryChanged(): void {
    this.weightDirty = true;
  }
}
