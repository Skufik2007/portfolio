/**
 * Здоровье по частям тела (одинаково для игрока и ИИ), кровотечения, переломы, боль,
 * эффекты стимуляторов, энергия/вода.
 *
 * Урон по «чёрной» части (0 HP) перераспределяется поровну на остальные нечёрные части
 * с множителем blackMult — так можно умереть от урона в ноги. Смерть — при 0 у головы или груди.
 */
import type { Rng } from '../../core/Rng';

export const BODY_PARTS = ['head', 'thorax', 'stomach', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const;
export type BodyPartId = (typeof BODY_PARTS)[number];

export const ARMS: BodyPartId[] = ['leftArm', 'rightArm'];
export const LEGS: BodyPartId[] = ['leftLeg', 'rightLeg'];
export const LIMBS: BodyPartId[] = [...ARMS, ...LEGS];

export interface PartState {
  hp: number;
  max: number;
  /** Максимум без штрафа хирургии. */
  baseMax: number;
  fracture: boolean;
  lightBleed: boolean;
  heavyBleed: boolean;
}

export type EffectId =
  | 'pain'
  | 'painkiller'
  | 'contusion'
  | 'tremor'
  | 'staminaRegen'
  | 'legsMax'
  | 'hpRegen'
  | 'stopBleed'
  | 'carryWeight'
  | 'recoil'
  | 'painRelief'
  | 'blind'
  | 'nvgFlare'
  | 'hydration'
  | 'energy';

export interface HealthEffect {
  id: EffectId;
  remaining: number;
  value: number;
  /** Задержка до начала действия (побочные эффекты стимуляторов). */
  delay: number;
  applied?: boolean;
}

export interface HealthState {
  parts: Record<BodyPartId, PartState>;
  energy: number;
  hydration: number;
  effects: HealthEffect[];
  dead: boolean;
  deathPart: BodyPartId | null;
  deathCause: string | null;
}

export interface HealthConfig {
  parts: Record<string, { hp: number; lethal: boolean; blackMult: number }>;
  bleeding: { lightDps: number; heavyDps: number; bleedOnBlackMult: number };
  fracture: { limbHitChancePer10Dmg: number; maxChance: number; legSpeedMult: number; armReloadMult: number };
  pain: { onHitSeconds: number; fractureSeconds: number; blackSeconds: number; aimSwayMult: number; vignette: number };
  contusion: { helmetHitSeconds: number; hearingMult: number };
  survival: {
    energyMax: number;
    hydrationMax: number;
    energyDrainPerMin: number;
    hydrationDrainPerMin: number;
    sprintDrainMult: number;
    stomachBlackMult: number;
    zeroDamagePerSec: number;
    startEnergy: number;
    startHydration: number;
  };
}

export function createHealth(cfg: HealthConfig): HealthState {
  const parts = {} as Record<BodyPartId, PartState>;
  for (const id of BODY_PARTS) {
    const hp = cfg.parts[id].hp;
    parts[id] = { hp, max: hp, baseMax: hp, fracture: false, lightBleed: false, heavyBleed: false };
  }
  return {
    parts,
    energy: cfg.survival.startEnergy,
    hydration: cfg.survival.startHydration,
    effects: [],
    dead: false,
    deathPart: null,
    deathCause: null,
  };
}

export function isBlack(ps: PartState): boolean {
  return ps.hp <= 0;
}

export interface DamageOptions {
  lightBleedChance?: number;
  heavyBleedChance?: number;
  /** Разрешить шанс перелома (для пуль/падений). */
  fracture?: boolean;
  /** Не добавлять боль. */
  noPain?: boolean;
  cause?: string;
}

export interface DamageResult {
  dealt: number;
  killed: boolean;
  fracture: boolean;
  blacked: BodyPartId[];
  lightBleed: boolean;
  heavyBleed: boolean;
}

function die(state: HealthState, part: BodyPartId, cause: string): void {
  state.dead = true;
  state.deathPart = part;
  state.deathCause = cause;
}

/** Урон конкретной части тела с перераспределением через «чёрные» части. */
export function applyDamage(state: HealthState, part: BodyPartId, dmg: number, cfg: HealthConfig, rng: Rng, opts: DamageOptions = {}): DamageResult {
  const res: DamageResult = { dealt: 0, killed: false, fracture: false, blacked: [], lightBleed: false, heavyBleed: false };
  if (state.dead || dmg <= 0) return res;
  const cause = opts.cause ?? 'damage';
  const ps = state.parts[part];
  const pcfg = cfg.parts[part];
  if (isBlack(ps)) {
    distribute(state, part, dmg * pcfg.blackMult, cfg, res, cause);
  } else {
    ps.hp -= dmg;
    res.dealt += dmg;
    if (ps.hp <= 0) {
      if (pcfg.lethal) {
        ps.hp = 0;
        die(state, part, cause);
        res.killed = true;
      } else {
        const overflow = -ps.hp;
        ps.hp = 0;
        res.blacked.push(part);
        if (overflow > 0) distribute(state, part, overflow * pcfg.blackMult, cfg, res, cause);
      }
    }
  }
  if (state.dead) {
    res.killed = true;
    return res;
  }
  // Кровотечения
  if (opts.heavyBleedChance && rng.chance(opts.heavyBleedChance)) {
    ps.heavyBleed = true;
    res.heavyBleed = true;
  } else if (opts.lightBleedChance && rng.chance(opts.lightBleedChance)) {
    ps.lightBleed = true;
    res.lightBleed = true;
  }
  // Переломы конечностей
  if (opts.fracture && LIMBS.includes(part) && !ps.fracture) {
    const chance = Math.min(cfg.fracture.maxChance, (dmg / 10) * cfg.fracture.limbHitChancePer10Dmg);
    if (rng.chance(chance)) {
      ps.fracture = true;
      res.fracture = true;
    }
  }
  if (!opts.noPain) addEffect(state, 'pain', cfg.pain.onHitSeconds, 1);
  return res;
}

/** Перераспределение урона на нечёрные части (кроме исходной). */
function distribute(state: HealthState, from: BodyPartId, amount: number, cfg: HealthConfig, res: DamageResult, cause: string): void {
  const targets = BODY_PARTS.filter((p) => p !== from && !isBlack(state.parts[p]));
  if (!targets.length || amount <= 0) return;
  const each = amount / targets.length;
  for (const t of targets) {
    const ps = state.parts[t];
    ps.hp -= each;
    res.dealt += each;
    if (ps.hp <= 0) {
      ps.hp = 0;
      if (cfg.parts[t].lethal) {
        die(state, t, cause);
        res.killed = true;
        return;
      }
      res.blacked.push(t);
    }
  }
}

export function hasEffect(state: HealthState, id: EffectId): boolean {
  return state.effects.some((e) => e.id === id && e.delay <= 0 && e.remaining > 0);
}

export function effectValue(state: HealthState, id: EffectId): number {
  let v = 0;
  for (const e of state.effects) if (e.id === id && e.delay <= 0 && e.remaining > 0) v += e.value;
  return v;
}

/** Добавить/продлить эффект. */
export function addEffect(state: HealthState, id: EffectId, seconds: number, value: number, delay = 0): void {
  if (delay <= 0) {
    const ex = state.effects.find((e) => e.id === id && e.delay <= 0);
    if (ex && (id === 'pain' || id === 'contusion' || id === 'blind' || id === 'painkiller' || id === 'nvgFlare')) {
      ex.remaining = Math.max(ex.remaining, seconds);
      ex.value = Math.max(ex.value, value);
      return;
    }
  }
  state.effects.push({ id, remaining: seconds, value, delay });
}

export interface TickContext {
  sprinting: boolean;
  /** Отключить расход энергии/воды (тир). */
  noSurvival?: boolean;
}

export interface TickResult {
  bleedDamage: number;
  died: boolean;
}

/** Покадровое обновление: кровотечения, эффекты, энергия/вода. */
export function tickHealth(state: HealthState, dt: number, cfg: HealthConfig, rng: Rng, ctx: TickContext): TickResult {
  const out: TickResult = { bleedDamage: 0, died: false };
  if (state.dead) return out;
  // --- Эффекты ---
  for (let i = state.effects.length - 1; i >= 0; i--) {
    const e = state.effects[i];
    if (e.delay > 0) {
      e.delay -= dt;
      continue;
    }
    if (!e.applied) {
      e.applied = true;
      if (e.id === 'hydration') state.hydration = clampStat(state.hydration + e.value, cfg.survival.hydrationMax);
      if (e.id === 'energy') state.energy = clampStat(state.energy + e.value, cfg.survival.energyMax);
    }
    e.remaining -= dt;
    if (e.id === 'hpRegen') healAll(state, e.value * dt);
    if (e.remaining <= 0) state.effects.splice(i, 1);
  }
  // --- Кровотечения ---
  const stopBleed = hasEffect(state, 'stopBleed');
  if (!stopBleed) {
    for (const id of BODY_PARTS) {
      const ps = state.parts[id];
      const dps = (ps.lightBleed ? cfg.bleeding.lightDps : 0) + (ps.heavyBleed ? cfg.bleeding.heavyDps : 0);
      if (dps <= 0) continue;
      const mult = isBlack(ps) ? cfg.bleeding.bleedOnBlackMult : 1;
      const r = applyDamage(state, id, dps * mult * dt, cfg, rng, { noPain: true, cause: 'bleeding' });
      out.bleedDamage += r.dealt;
      if (state.dead) {
        out.died = true;
        return out;
      }
    }
  }
  // --- Энергия и вода ---
  if (!ctx.noSurvival) {
    const s = cfg.survival;
    let mult = ctx.sprinting ? s.sprintDrainMult : 1;
    if (isBlack(state.parts.stomach)) mult *= s.stomachBlackMult;
    state.energy = Math.max(0, state.energy - (s.energyDrainPerMin / 60) * mult * dt);
    state.hydration = Math.max(0, state.hydration - (s.hydrationDrainPerMin / 60) * mult * dt);
    if (state.energy <= 0 || state.hydration <= 0) {
      const k = (state.energy <= 0 ? 1 : 0) + (state.hydration <= 0 ? 1 : 0);
      const targets = BODY_PARTS.filter((p) => !isBlack(state.parts[p]));
      for (const t of targets) {
        applyDamage(state, t, (s.zeroDamagePerSec * k * dt) / targets.length, cfg, rng, { noPain: true, cause: state.hydration <= 0 ? 'dehydration' : 'exhaustion' });
        if (state.dead) {
          out.died = true;
          return out;
        }
      }
    }
  }
  // --- Боль от переломов и «чёрных» частей держится постоянно ---
  if (BODY_PARTS.some((p) => state.parts[p].fracture || isBlack(state.parts[p]))) addEffect(state, 'pain', 2, 1);
  return out;
}

function clampStat(v: number, max: number): number {
  return Math.max(0, Math.min(max, v));
}

/** Лечение HP: сначала наиболее повреждённые нечёрные части. Возвращает израсходованное. */
export function healAll(state: HealthState, amount: number): number {
  let left = amount;
  for (let guard = 0; guard < 10 && left > 0.001; guard++) {
    const damaged = BODY_PARTS.map((p) => state.parts[p]).filter((ps) => !isBlack(ps) && ps.hp < ps.max);
    if (!damaged.length) break;
    damaged.sort((a, b) => a.hp / a.max - b.hp / b.max);
    const ps = damaged[0];
    const need = ps.max - ps.hp;
    const give = Math.min(need, left);
    ps.hp += give;
    left -= give;
  }
  return amount - left;
}

export function totalHp(state: HealthState): { hp: number; max: number } {
  let hp = 0;
  let max = 0;
  for (const p of BODY_PARTS) {
    hp += Math.max(0, state.parts[p].hp);
    max += state.parts[p].max;
  }
  return { hp, max };
}

/** Действует ли обезболивающее (таблетки, морфин или стимулятор с painRelief). */
export function painSuppressed(state: HealthState): boolean {
  return hasEffect(state, 'painkiller') || hasEffect(state, 'painRelief');
}

/** Есть ли активная боль (с учётом обезболивающих). */
export function inPain(state: HealthState): boolean {
  return hasEffect(state, 'pain') && !painSuppressed(state);
}

export function anyBleeding(state: HealthState): { light: boolean; heavy: boolean } {
  let light = false;
  let heavy = false;
  for (const p of BODY_PARTS) {
    if (state.parts[p].lightBleed) light = true;
    if (state.parts[p].heavyBleed) heavy = true;
  }
  return { light, heavy };
}

/** Полное восстановление (врач, отладка). */
export function fullHeal(state: HealthState, restoreMax = true): void {
  for (const p of BODY_PARTS) {
    const ps = state.parts[p];
    if (restoreMax) ps.max = ps.baseMax;
    ps.hp = ps.max;
    ps.fracture = false;
    ps.lightBleed = false;
    ps.heavyBleed = false;
  }
  state.effects = state.effects.filter((e) => e.id !== 'pain' && e.id !== 'contusion' && e.id !== 'tremor' && e.id !== 'blind');
  state.dead = false;
  state.deathPart = null;
  state.deathCause = null;
}
