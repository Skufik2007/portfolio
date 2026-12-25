/**
 * Формула пробития брони (упрощённая модель, см. DESIGN_NOTES.md):
 *
 *   A = class × 10 × (floor + (1 − floor) × durability%)        — эффективный класс брони
 *   Δ = penetration − A
 *   P(пробитие) = Δ ≥ 0 ? min(maxChance, atEqual + slope × Δ)
 *               : Δ > noChanceBelowDelta ? atEqual × exp(Δ / underDecay) : 0
 *
 * При пробитии урон проходит с потерей (lossPerClass × class × durability%), броня изнашивается
 * на penetration × armorDamage% × destructibility(материала) × onPenMult.
 * При непробитии проходит тупой урон (bluntThroughput брони), износ × onBlockMult (сильнее).
 */

export interface PenetrationConfig {
  atEqualChance: number;
  overSlopePerPoint: number;
  maxChance: number;
  underDecay: number;
  /** При Δ ниже этого значения шанс пробития строго 0. */
  noChanceBelowDelta: number;
  durabilityFloor: number;
  penetratedDamageLossPerClass: number;
  onPenArmorWearMult: number;
  onBlockArmorWearMult: number;
}

export function effectiveArmorValue(armorClass: number, durFrac: number, cfg: PenetrationConfig): number {
  const f = Math.max(0, Math.min(1, durFrac));
  return armorClass * 10 * (cfg.durabilityFloor + (1 - cfg.durabilityFloor) * f);
}

export function penetrationChance(penetration: number, armorClass: number, durFrac: number, cfg: PenetrationConfig): number {
  if (armorClass <= 0 || durFrac <= 0) return 1;
  const a = effectiveArmorValue(armorClass, durFrac, cfg);
  const delta = penetration - a;
  if (delta >= 0) return Math.min(cfg.maxChance, cfg.atEqualChance + cfg.overSlopePerPoint * delta);
  if (delta <= cfg.noChanceBelowDelta) return 0;
  return cfg.atEqualChance * Math.exp(delta / cfg.underDecay);
}

export interface ArmorHitInput {
  damage: number;
  penetration: number;
  /** % пробития, уходящий в износ брони. */
  armorDamagePct: number;
  armorClass: number;
  durability: number;
  maxDurability: number;
  /** Разрушаемость материала брони (0..1). */
  destructibility: number;
  bluntThroughput: number;
}

export interface ArmorHitResult {
  penetrated: boolean;
  bodyDamage: number;
  armorWear: number;
  newDurability: number;
  chance: number;
}

/** roll — случайное число [0,1) (передаётся извне для детерминизма и тестов). */
export function resolveArmorHit(input: ArmorHitInput, cfg: PenetrationConfig, roll: number): ArmorHitResult {
  const durFrac = input.maxDurability > 0 ? input.durability / input.maxDurability : 0;
  if (input.durability <= 0) {
    return { penetrated: true, bodyDamage: input.damage, armorWear: 0, newDurability: 0, chance: 1 };
  }
  const chance = penetrationChance(input.penetration, input.armorClass, durFrac, cfg);
  const penetrated = roll < chance;
  const baseWear = input.penetration * (input.armorDamagePct / 100) * input.destructibility;
  let bodyDamage: number;
  let wear: number;
  if (penetrated) {
    bodyDamage = input.damage * Math.max(0, 1 - cfg.penetratedDamageLossPerClass * input.armorClass * durFrac);
    wear = baseWear * cfg.onPenArmorWearMult;
  } else {
    bodyDamage = input.damage * input.bluntThroughput;
    wear = baseWear * cfg.onBlockArmorWearMult;
  }
  // Минимальный износ, чтобы броня изнашивалась и от слабых попаданий
  wear = Math.max(wear, 0.5);
  return { penetrated, bodyDamage, armorWear: wear, newDurability: Math.max(0, input.durability - wear), chance };
}
