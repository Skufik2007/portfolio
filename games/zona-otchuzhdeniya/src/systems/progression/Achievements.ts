/**
 * Достижения. Открываются один раз и хранятся в профиле (ext.achievements: id → время открытия).
 * Проверяются по итогам рейда (не в тире), в убежище (деньги, трофеи) и по событиям (обучение).
 */
import type { ItemRegistry } from '../inventory/Item';
import type { Profile } from '../profile/Profile';
import type { KillRecord } from '../raid/RaidWorld';

export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  icon: string;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'tutorial', name: 'Курс молодого бойца', desc: 'Пройти обучение в тире', icon: '🎯' },
  { id: 'first_extract', name: 'Живым', desc: 'Впервые выбраться из рейда', icon: '🚪' },
  { id: 'first_kill', name: 'Первая кровь', desc: 'Убить первого противника', icon: '🩸' },
  { id: 'headhunter', name: 'Охотник за головами', desc: '10 убийств в голову', icon: '💀' },
  { id: 'ben', name: 'Бен пал', desc: 'Убить Бена', icon: '✠' },
  { id: 'director', name: 'Директор уволен', desc: 'Убить Директора', icon: '🛡' },
  { id: 'both_bosses', name: 'Хозяин Зоны', desc: 'Убить и Бена, и Директора', icon: '👑' },
  { id: 'marksman', name: 'Глаз-алмаз', desc: 'Убить выстрелом в голову из «Филина» дальше 40 м', icon: '🦉' },
  { id: 'mule', name: 'Вьючный', desc: 'Выбраться из рейда с весом 70 кг и больше', icon: '🎒' },
  { id: 'night', name: 'Ночная смена', desc: 'Выбраться из ночного рейда', icon: '🌙' },
  { id: 'veteran', name: 'Ветеран', desc: '10 успешных выходов', icon: '🎖' },
  { id: 'streak', name: 'Везучий', desc: '5 выходов подряд без гибели', icon: '🍀' },
  { id: 'millionaire', name: 'Миллионер', desc: '1 000 000 К в тайнике', icon: '💰' },
  { id: 'trophy', name: 'Трофей', desc: 'Добыть гранатомёт Panzerfaust 3', icon: '🚀' },
];

export function achievementsOf(p: Profile): Record<string, number> {
  const a = (p.ext.achievements as Record<string, number> | undefined) ?? {};
  p.ext.achievements = a;
  return a;
}

/** Открыть достижение. Возвращает его, если открыто сейчас (а не раньше). */
export function unlock(p: Profile, id: string, at = Date.now()): AchievementDef | null {
  const a = achievementsOf(p);
  if (a[id]) return null;
  const def = ACHIEVEMENTS.find((x) => x.id === id);
  if (!def) return null;
  a[id] = at;
  return def;
}

export interface RaidAchievementCtx {
  survived: boolean;
  night: boolean;
  /** Вес снаряжения на выходе, кг. */
  weightKg: number;
  kills: readonly KillRecord[];
}

/** Достижения по итогам рейда (статистика профиля уже обновлена). */
export function checkRaidAchievements(p: Profile, c: RaidAchievementCtx): AchievementDef[] {
  const out: AchievementDef[] = [];
  const add = (id: string, ok: boolean) => {
    if (!ok) return;
    const d = unlock(p, id);
    if (d) out.push(d);
  };
  const st = p.stats;
  const streak = c.survived ? ((p.ext.extractStreak as number | undefined) ?? 0) + 1 : 0;
  p.ext.extractStreak = streak;
  const bossKills = (p.ext.bossKills as Record<string, number> | undefined) ?? {};
  add('first_extract', c.survived);
  add('first_kill', st.kills > 0);
  add('headhunter', st.headshots >= 10);
  add('ben', (bossKills.boss_ben ?? 0) > 0);
  add('director', (bossKills.boss_director ?? 0) > 0);
  add('both_bosses', (bossKills.boss_ben ?? 0) > 0 && (bossKills.boss_director ?? 0) > 0);
  add('marksman', c.kills.some((k) => k.headshot && k.distance >= 40 && k.weapon.includes('Филин')));
  add('mule', c.survived && c.weightKg >= 70);
  add('night', c.survived && c.night);
  add('veteran', st.survived >= 10);
  add('streak', streak >= 5);
  return out;
}

/** Достижения в убежище: деньги и трофеи. */
export function checkStashAchievements(p: Profile, reg: ItemRegistry, money: number, hasItem: (id: string) => boolean): AchievementDef[] {
  void reg;
  const out: AchievementDef[] = [];
  for (const [id, ok] of [
    ['millionaire', money >= 1_000_000],
    ['trophy', hasItem('w_pzf3')],
  ] as const) {
    if (!ok) continue;
    const d = unlock(p, id);
    if (d) out.push(d);
  }
  return out;
}
