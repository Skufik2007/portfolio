/**
 * Применение медицины, еды и питья. Лечение идёт по приоритету:
 * тяжёлое кровотечение → лёгкие кровотечения → перелом → HP.
 */
import type { ItemDef, ItemInstance } from '../inventory/Item';
import {
  BODY_PARTS,
  LEGS,
  addEffect,
  healAll,
  isBlack,
  type BodyPartId,
  type HealthConfig,
  type HealthState,
} from './BodyParts';

/** Приоритет частей при лечении: голова, грудь, живот, ноги, руки. */
const PRIORITY: BodyPartId[] = ['head', 'thorax', 'stomach', 'leftLeg', 'rightLeg', 'leftArm', 'rightArm'];

export interface MedUseResult {
  /** Что-то было сделано (иначе предмет не тратится). */
  applied: boolean;
  /** Предмет израсходован полностью. */
  depleted: boolean;
  notes: string[];
}

/** Есть ли что лечить этим предметом (для подсказок и быстрых слотов). */
export function medUseful(def: ItemDef, h: HealthState): boolean {
  const m = def.med;
  if (def.food) return true;
  if (!m) return false;
  const parts = BODY_PARTS.map((p) => h.parts[p]);
  switch (m.kind) {
    case 'medkit':
      return (
        parts.some((p) => !isBlack(p) && p.hp < p.max) ||
        (!!m.cures?.includes('lightBleed') && parts.some((p) => p.lightBleed)) ||
        (!!m.cures?.includes('heavyBleed') && parts.some((p) => p.heavyBleed)) ||
        (!!m.cures?.includes('fracture') && parts.some((p) => p.fracture))
      );
    case 'bandage':
      return parts.some((p) => p.lightBleed);
    case 'tourniquet':
      return parts.some((p) => p.heavyBleed);
    case 'splint':
      return parts.some((p) => p.fracture);
    case 'surgery':
      return parts.some((p) => isBlack(p));
    default:
      return true;
  }
}

export function applyMedical(def: ItemDef, item: ItemInstance, h: HealthState, cfg: HealthConfig): MedUseResult {
  const out: MedUseResult = { applied: false, depleted: false, notes: [] };
  if (def.food) {
    const f = def.food;
    h.energy = Math.max(0, Math.min(cfg.survival.energyMax, h.energy + f.energy));
    h.hydration = Math.max(0, Math.min(cfg.survival.hydrationMax, h.hydration + f.hydration));
    item.res = (item.res ?? f.portions) - 1;
    out.applied = true;
    out.depleted = (item.res ?? 0) <= 0;
    return out;
  }
  const m = def.med;
  if (!m) return out;
  let res = item.res ?? m.resource;
  const find = (pred: (id: BodyPartId) => boolean) => PRIORITY.find(pred) ?? null;
  switch (m.kind) {
    case 'medkit': {
      const heavy = find((p) => h.parts[p].heavyBleed);
      if (heavy && m.cures?.includes('heavyBleed') && res >= (m.heavyBleedCost ?? 0)) {
        h.parts[heavy].heavyBleed = false;
        res -= m.heavyBleedCost ?? 0;
        out.applied = true;
        out.notes.push('heavyBleed');
      }
      for (const p of PRIORITY) {
        if (!h.parts[p].lightBleed || !m.cures?.includes('lightBleed') || res < (m.lightBleedCost ?? 0)) continue;
        h.parts[p].lightBleed = false;
        res -= m.lightBleedCost ?? 0;
        out.applied = true;
        out.notes.push('lightBleed');
      }
      const frac = find((p) => h.parts[p].fracture);
      if (frac && m.cures?.includes('fracture') && res >= (m.fractureCost ?? 0)) {
        h.parts[frac].fracture = false;
        res -= m.fractureCost ?? 0;
        out.applied = true;
        out.notes.push('fracture');
      }
      const healed = healAll(h, Math.min(res, m.hpRate ?? 0));
      if (healed > 0) {
        res -= healed;
        out.applied = true;
        out.notes.push(`hp:${Math.round(healed)}`);
      }
      break;
    }
    case 'bandage': {
      const p = find((id) => h.parts[id].lightBleed);
      if (p) {
        h.parts[p].lightBleed = false;
        res -= 1;
        out.applied = true;
      }
      break;
    }
    case 'tourniquet': {
      const p = find((id) => h.parts[id].heavyBleed);
      if (p) {
        h.parts[p].heavyBleed = false;
        res -= 1;
        out.applied = true;
      }
      break;
    }
    case 'splint': {
      const p = LEGS.find((id) => h.parts[id].fracture) ?? find((id) => h.parts[id].fracture);
      if (p) {
        h.parts[p].fracture = false;
        res -= 1;
        out.applied = true;
      }
      break;
    }
    case 'surgery': {
      const order: BodyPartId[] = ['leftLeg', 'rightLeg', 'stomach', 'rightArm', 'leftArm'];
      const p = order.find((id) => isBlack(h.parts[id]));
      if (p) {
        const ps = h.parts[p];
        ps.max = Math.max(1, Math.round(ps.max * (1 - (m.maxHpPenalty ?? 0.3))));
        ps.hp = 1;
        ps.fracture = false;
        res -= 1;
        out.applied = true;
        out.notes.push(p);
      }
      break;
    }
    case 'painkiller': {
      addEffect(h, 'painkiller', m.duration ?? 60, 1);
      for (const e of m.effects ?? []) addEffect(h, e.effect as never, e.duration, e.value, e.delay ?? 0);
      res -= 1;
      out.applied = true;
      break;
    }
    case 'stim': {
      for (const e of m.effects ?? []) addEffect(h, e.effect as never, e.duration, e.value, e.delay ?? 0);
      res -= 1;
      out.applied = true;
      break;
    }
  }
  item.res = Math.max(0, res);
  out.depleted = item.res <= 0 || (m.kind === 'medkit' && item.res < 1);
  return out;
}
