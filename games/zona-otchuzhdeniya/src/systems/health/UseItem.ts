/**
 * Использование расходников в рейде (медицина, еда): длительное действие, во время которого
 * нельзя стрелять и скорость снижена; можно прервать (бег/другое действие).
 */
import { Balance, items } from '../../config/GameData';
import { G } from '../../core/GameState';
import { t } from '../../i18n';
import { detach, findLocation } from '../inventory/Equipment';
import type { ItemInstance } from '../inventory/Item';
import type { Character } from '../raid/Character';
import type { RaidWorld } from '../raid/RaidWorld';
import type { HealthConfig } from './BodyParts';
import { applyMedical, medUseful } from './MedicalSystem';

export function useConsumable(w: RaidWorld, ch: Character, item: ItemInstance): boolean {
  const def = items().get(item.id);
  if (!def.med && !def.food) return false;
  if (!medUseful(def, ch.health)) {
    if (ch.isPlayer) w.notifyPlayer('Сейчас это не нужно');
    return false;
  }
  const baseTime = def.med?.useTime ?? def.food?.useTime ?? 2;
  let speed = 1;
  if (def.med?.kind === 'surgery') speed += w.skillBonus(ch, 'surgerySpeed');
  else if (def.med) speed += w.skillBonus(ch, 'healSpeed');
  const duration = baseTime / speed;
  w.sounds.emit('meds', ch.x, ch.y, ch.id, w.time);
  w.startAction(ch, {
    kind: 'use',
    label: def.food ? t('raid.eating') : t('raid.healing'),
    duration,
    slow: true,
    cancelOnSprint: true,
    blocksFire: true,
    onComplete: () => {
      const r = applyMedical(def, item, ch.health, Balance.health as unknown as HealthConfig);
      if (!r.applied) return;
      if (r.depleted) {
        const loc = findLocation(ch.equipment, item);
        if (loc) detach(ch.equipment, loc, item);
      }
      ch.markInventoryChanged();
      if (def.food) w.gainAction(ch, 'eat');
      else if (def.med?.kind === 'surgery') w.gainAction(ch, 'surgery');
      else w.gainAction(ch, 'heal');
      G.bus.emit('item_used', { characterId: ch.id, defId: def.id });
    },
  });
  return true;
}
