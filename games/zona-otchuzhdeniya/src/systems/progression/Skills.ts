/**
 * Навыки: уровни 0..51, прогресс от использования с «усталостью» (фарм одного действия
 * быстро перестаёт давать очки), бонусы — линейно по уровню + элитный бонус на 51.
 */
import skillsJson from '../../data/progression/skills.json';

export interface SkillState {
  level: number;
  progress: number;
  /** Сколько очков набрано в текущем «окне» (для усталости). */
  fatigue: number;
}

export type Skills = Record<string, SkillState>;

export type SkillsConfig = typeof skillsJson;
export const SKILLS_CFG: SkillsConfig = skillsJson;

export function createSkills(cfg: SkillsConfig = SKILLS_CFG): Skills {
  const s: Skills = {};
  for (const id of Object.keys(cfg.skills)) s[id] = { level: 0, progress: 0, fatigue: 0 };
  return s;
}

export function normalizeSkills(s: Partial<Skills> | undefined, cfg: SkillsConfig = SKILLS_CFG): Skills {
  const base = createSkills(cfg);
  for (const [k, v] of Object.entries(s ?? {})) if (v && base[k]) base[k] = { ...base[k], ...v };
  return base;
}

/** Очков нужно для следующего уровня. */
export function pointsForLevel(level: number, cfg: SkillsConfig = SKILLS_CFG): number {
  return cfg.pointsBase * (1 + cfg.pointsGrowth * level);
}

/** Суммарный бонус эффекта от всех навыков. */
export function skillBonus(skills: Skills | null | undefined, effect: string, cfg: SkillsConfig = SKILLS_CFG): number {
  if (!skills) return 0;
  let v = 0;
  for (const [id, def] of Object.entries(cfg.skills)) {
    const st = skills[id];
    if (!st) continue;
    const per = (def.perLevel as Record<string, number>)[effect];
    if (per) v += per * st.level;
    if (st.level >= cfg.maxLevel) {
      const el = (def.elite as Record<string, number>)[effect];
      if (el) v += el;
    }
  }
  return v;
}

export interface GainResult {
  leveled: boolean;
  level: number;
}

/** Начисление очков навыку с учётом усталости. */
export function gainSkill(skills: Skills, id: string, points: number, cfg: SkillsConfig = SKILLS_CFG): GainResult {
  const st = skills[id];
  if (!st || st.level >= cfg.maxLevel || points <= 0) return { leveled: false, level: st?.level ?? 0 };
  const f = cfg.fatigue;
  const over = Math.max(0, st.fatigue - f.freshPoints);
  const mult = Math.max(f.minMult, Math.pow(f.fatigueMult, over));
  st.fatigue += points;
  st.progress += points * mult;
  let leveled = false;
  while (st.level < cfg.maxLevel && st.progress >= pointsForLevel(st.level, cfg)) {
    st.progress -= pointsForLevel(st.level, cfg);
    st.level++;
    leveled = true;
  }
  if (st.level >= cfg.maxLevel) st.progress = 0;
  return { leveled, level: st.level };
}

/** Восстановление от усталости со временем. */
export function recoverFatigue(skills: Skills, dt: number, cfg: SkillsConfig = SKILLS_CFG): void {
  for (const st of Object.values(skills)) if (st.fatigue > 0) st.fatigue = Math.max(0, st.fatigue - cfg.fatigue.recoverPerSec * dt * 10);
}

export function skillName(id: string, cfg: SkillsConfig = SKILLS_CFG): string {
  return (cfg.skills as Record<string, { name: string }>)[id]?.name ?? id;
}
