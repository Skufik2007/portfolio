/** Доступ к данным подсистем, хранящимся в profile.ext (с созданием значений по умолчанию). */
import { Balance } from '../../config/GameData';
import { createHealth, type HealthConfig, type HealthState } from '../health/BodyParts';
import { normalizeSkills, type Skills } from '../progression/Skills';
import type { Profile } from './Profile';

export function profileHealth(p: Profile): HealthState {
  let h = p.ext.health as HealthState | undefined;
  if (!h || !h.parts) {
    h = createHealth(Balance.health as unknown as HealthConfig);
    p.ext.health = h;
  }
  return h;
}

export function profileSkills(p: Profile): Skills {
  const s = normalizeSkills(p.ext.skills as Skills | undefined);
  p.ext.skills = s;
  return s;
}

/** Время последнего обновления восстановления здоровья между рейдами. */
export function lastHealthTick(p: Profile): number {
  return (p.ext.healthTick as number | undefined) ?? Date.now();
}
