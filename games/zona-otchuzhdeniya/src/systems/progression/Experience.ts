/** Опыт и уровень персонажа. */
import progressionJson from '../../data/progression/progression.json';

export const PROGRESSION = progressionJson;

/** Суммарный опыт, необходимый для достижения уровня level. */
export function xpForLevel(level: number): number {
  if (level <= 1) return 0;
  return Math.round(PROGRESSION.levelBase * Math.pow(level - 1, PROGRESSION.levelExp));
}

export function levelForXp(xp: number): number {
  let l = 1;
  while (l < PROGRESSION.maxLevel && xp >= xpForLevel(l + 1)) l++;
  return l;
}

/** Начислить опыт; возвращает новые уровни (если были). */
export function addXp(p: { xp: number; level: number }, amount: number): number[] {
  const gained: number[] = [];
  p.xp += Math.max(0, Math.round(amount));
  const nl = levelForXp(p.xp);
  while (p.level < nl) {
    p.level++;
    gained.push(p.level);
  }
  return gained;
}

export function killXp(faction: string, headshot: boolean): number {
  const base = (PROGRESSION.xp.kill as Record<string, number>)[faction] ?? 50;
  return Math.round(base * (headshot ? PROGRESSION.xp.headshotMult : 1));
}
