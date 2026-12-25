/**
 * Режимы игры: «Обычный» (основной) и «Хардкор» (второстепенный, с бонусами опыта и денег;
 * будущие рейтинги засчитываются только в нём). Числа — в data/balance/modes.json.
 */
import modesJson from '../../data/balance/modes.json';
import type { Difficulty } from './Profile';

export interface ModeDef {
  name: string;
  aiDamageMult: number;
  aiCountMult: number;
  raidMinutes: number | null;
  missShots: [number, number];
  headSurvive: boolean;
  contusionSec: number;
  aiLeanHeadWeight: number;
  xpMult: number;
  moneyMult: number;
  ranked: boolean;
}

const MODES = (modesJson as unknown as { modes: Record<Difficulty, ModeDef> }).modes;

export function modeOf(difficulty: Difficulty | undefined): ModeDef {
  return MODES[difficulty ?? 'casual'] ?? MODES.casual;
}

/** Засчитывается ли профиль в рейтинги (на будущее): только хардкор. */
export function isRanked(p: { difficulty: Difficulty }): boolean {
  return modeOf(p.difficulty).ranked;
}
