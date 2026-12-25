/**
 * Попадание пули/осколка/ножа в персонажа: поиск защищающей брони по зоне, расчёт пробития,
 * износ брони, урон по части тела, кровотечения, контузия от попадания в шлем.
 */
import type { Rng } from '../../core/Rng';
import type { Equipment } from '../inventory/Equipment';
import type { ItemInstance, ItemRegistry } from '../inventory/Item';
import { addEffect, applyDamage, type BodyPartId, type DamageResult, type HealthConfig, type HealthState } from '../health/BodyParts';
import type { HeadSubzone } from './HitZoneResolver';
import { resolveArmorHit, type PenetrationConfig } from './Penetration';

/** Броня, закрывающая часть тела (шлем — по подзоне головы). */
export function protectingArmor(reg: ItemRegistry, eq: Equipment, part: BodyPartId, sub: HeadSubzone | null): ItemInstance | null {
  if (part === 'head') {
    const helmet = eq.slots.helmet;
    if (helmet) {
      const a = reg.get(helmet.id).armor;
      if (a && a.zones.includes(sub ?? 'head')) return helmet;
    }
    return null;
  }
  const zone = part === 'leftArm' || part === 'rightArm' ? 'arms' : part;
  for (const slot of ['rig', 'armor'] as const) {
    const it = eq.slots[slot];
    if (!it) continue;
    const a = reg.get(it.id).armor;
    if (a && a.zones.includes(zone)) return it;
  }
  return null;
}

export interface HitProjectileStats {
  damage: number;
  penetration: number;
  armorDamagePct: number;
  lightBleedChance: number;
  heavyBleedChance: number;
  fragmentationChance: number;
}

export interface HitOutcome {
  part: BodyPartId;
  sub: HeadSubzone | null;
  armor: ItemInstance | null;
  armorClass: number;
  penetrated: boolean;
  bodyDamage: number;
  armorWear: number;
  contusion: boolean;
  fragmented: boolean;
  damage: DamageResult;
}

export interface HitConfig {
  penetration: PenetrationConfig & { helmetBluntContusionChance: number };
  health: HealthConfig;
  armorMaterials: Record<string, { destructibility: number }>;
  fragmentationMult: number;
}

export function applyHit(
  reg: ItemRegistry,
  eq: Equipment,
  health: HealthState,
  part: BodyPartId,
  sub: HeadSubzone | null,
  proj: HitProjectileStats,
  cfg: HitConfig,
  rng: Rng,
  cause = 'bullet',
): HitOutcome {
  const armor = protectingArmor(reg, eq, part, sub);
  let penetrated = true;
  let bodyDamage = proj.damage;
  let wear = 0;
  let armorClass = 0;
  let contusion = false;
  if (armor && (armor.dur ?? 0) > 0) {
    const a = reg.get(armor.id).armor!;
    armorClass = a.class;
    const res = resolveArmorHit(
      {
        damage: proj.damage,
        penetration: proj.penetration,
        armorDamagePct: proj.armorDamagePct,
        armorClass: a.class,
        durability: armor.dur ?? 0,
        maxDurability: armor.maxDur ?? a.durability,
        destructibility: cfg.armorMaterials[a.material]?.destructibility ?? 0.5,
        bluntThroughput: a.bluntThroughput,
      },
      cfg.penetration,
      rng.next(),
    );
    armor.dur = Math.round(res.newDurability * 10) / 10;
    penetrated = res.penetrated;
    bodyDamage = res.bodyDamage;
    wear = res.armorWear;
    if (part === 'head' && !penetrated && rng.chance(cfg.penetration.helmetBluntContusionChance)) {
      contusion = true;
      addEffect(health, 'contusion', cfg.health.contusion.helmetHitSeconds, 1);
    }
  }
  let fragmented = false;
  if (penetrated && proj.fragmentationChance > 0 && rng.chance(proj.fragmentationChance)) {
    fragmented = true;
    bodyDamage *= cfg.fragmentationMult;
  }
  const damage = applyDamage(health, part, bodyDamage, cfg.health, rng, {
    lightBleedChance: penetrated ? proj.lightBleedChance : 0,
    heavyBleedChance: penetrated ? proj.heavyBleedChance : 0,
    fracture: true,
    cause,
  });
  return { part, sub, armor, armorClass, penetrated, bodyDamage, armorWear: wear, contusion, fragmented, damage };
}
