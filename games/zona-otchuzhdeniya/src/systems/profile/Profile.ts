/**
 * Профиль игрока — всё, что сохраняется между сессиями: тайник, экипировка, уровень,
 * состояние торговцев/квестов/убежища (добавляются соответствующими системами).
 * normalizeProfile() дозаполняет отсутствующие поля значениями по умолчанию —
 * так старые сейвы переживают добавление новых систем.
 */
import type { Equipment } from '../inventory/Equipment';
import { createEquipment } from '../inventory/Equipment';
import type { GridState } from '../inventory/Item';
import { grandfatherUnlocks } from './Locations';

export type Difficulty = 'hardcore' | 'casual';

export interface ProfileStats {
  raids: number;
  survived: number;
  died: number;
  mia: number;
  kills: number;
  killsByFaction: Record<string, number>;
  headshots: number;
  damageDealt: number;
  lootValue: number;
  timeInRaid: number;
}

export interface Profile {
  nickname: string;
  difficulty: Difficulty;
  createdAt: number;
  level: number;
  xp: number;
  stash: GridState;
  equipment: Equipment;
  stats: ProfileStats;
  /** id определений, которые игрок уже осматривал (дальше они известны). */
  examined: string[];
  /** Разные флаги (обучение, первые запуски). */
  flags: Record<string, boolean>;
  /** Данные подсистем (торговцы, квесты, убежище, страховка, барахолка, здоровье, навыки). */
  ext: Record<string, unknown>;
}

export const STASH_WIDTH = 10;
export const STASH_BASE_HEIGHT = 40;

export function emptyStats(): ProfileStats {
  return { raids: 0, survived: 0, died: 0, mia: 0, kills: 0, killsByFaction: {}, headshots: 0, damageDealt: 0, lootValue: 0, timeInRaid: 0 };
}

export function createBlankProfile(nickname: string, difficulty: Difficulty): Profile {
  return {
    nickname,
    difficulty,
    createdAt: Date.now(),
    level: 1,
    xp: 0,
    stash: { w: STASH_WIDTH, h: STASH_BASE_HEIGHT, items: [] },
    equipment: createEquipment(),
    stats: emptyStats(),
    examined: [],
    flags: {},
    ext: {},
  };
}

/** Дозаполнение отсутствующих полей (защита от неполных/старых сейвов). */
export function normalizeProfile(p: Partial<Profile>): Profile {
  const base = createBlankProfile(p.nickname ?? 'Наёмник', p.difficulty ?? 'hardcore');
  const eq = p.equipment ?? base.equipment;
  const blankEq = createEquipment();
  for (const k of Object.keys(blankEq.slots) as Array<keyof Equipment['slots']>) if (!(k in eq.slots)) eq.slots[k] = null;
  if (!eq.pockets || eq.pockets.length !== 4) eq.pockets = blankEq.pockets;
  eq.quick = { ...blankEq.quick, ...(eq.quick ?? {}) };
  return {
    ...base,
    ...p,
    equipment: eq,
    stats: { ...emptyStats(), ...(p.stats ?? {}) },
    examined: p.examined ?? [],
    flags: p.flags ?? {},
    ext: p.ext ?? {},
  } as Profile;
}

/** Схема сейва и миграции. */
export const PROFILE_SCHEMA = 3;
export const PROFILE_MIGRATIONS: Record<number, (d: any) => any> = {
  // v1 -> v2: деньги хранились числом в profile.money; теперь это предметы в тайнике (конвертируются в normalize/стартовом наборе).
  1: (d) => {
    const { money, ...rest } = d ?? {};
    return { ...rest, ext: { ...(rest.ext ?? {}), legacyMoney: money ?? 0 } };
  },
  // v2 -> v3: закрытые локации (бункер). Новое поле ext.unlockedMaps; кто уже бывал в бункере
  // (брал/выполнял его задания), доступ сохраняет.
  2: (d) => {
    const ext = { ...(d?.ext ?? {}) };
    ext.unlockedMaps = grandfatherUnlocks(ext);
    return { ...d, ext };
  },
};
