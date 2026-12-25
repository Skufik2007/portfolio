/**
 * Хуки квестовой системы для рейда (регистрируются модулем квестов в убежище) и условный лут:
 * сюжетные предметы появляются у боссов и на картах только тогда, когда они нужны по заданию.
 * Отдельный модуль — чтобы спавнеры ИИ могли спрашивать квесты без циклических импортов.
 */
import type { Rng } from '../../core/Rng';

export type QuestState = 'none' | 'active' | 'completed';

export const questHooks = {
  /** Нужен ли квестовый предмет в этом рейде (активное задание, предмет ещё не сдан). */
  needsItem: (_id: string): boolean => true,
  /** Можно ли установить предмет в квестовой зоне (маркер, маяк). */
  placeable: (_itemId: string, _zoneId: string): boolean => false,
  /** Состояние задания у игрока. */
  questState: (_questId: string): QuestState => 'active',
  /** Есть ли у игрока такой предмет (тайник и снаряжение). */
  playerHas: (_itemId: string): boolean => false,
};

/** Гарантированный лут босса с условиями. */
export interface GatedLoot {
  item: string;
  chance: number;
  fir?: boolean;
  /** Только пока предмет нужен по заданию и его ещё нет у игрока (сюжетные документы — один раз). */
  questOnly?: boolean;
  /** Выпадает, только когда задание взято: пока оно активно — с шансом chance. */
  whileQuest?: string;
  /** После выполнения whileQuest: шанс и «только если у игрока такого нет». Без поля — больше не выпадает. */
  afterQuest?: { chance: number; ifPlayerLacks?: boolean };
}

export function rollGatedLoot(g: GatedLoot, rng: Rng): boolean {
  if (g.questOnly && (!questHooks.needsItem(g.item) || questHooks.playerHas(g.item))) return false;
  if (g.whileQuest) {
    const st = questHooks.questState(g.whileQuest);
    if (st === 'none') return false;
    if (st === 'completed') {
      const a = g.afterQuest;
      if (!a || (a.ifPlayerLacks && questHooks.playerHas(g.item))) return false;
      return rng.chance(a.chance);
    }
  }
  return rng.chance(g.chance);
}
