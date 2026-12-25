/** Быстрые слоты 5–0: автопривязка медицины, гранат и еды из разгрузки/карманов. */
import { items } from '../../config/GameData';
import { allItems, findByUid, QUICK_KEYS, type Equipment } from './Equipment';

export function autoBindQuickSlots(eq: Equipment): void {
  const db = items();
  // Снимаем привязки к предметам, которых больше нет
  for (const k of QUICK_KEYS) if (eq.quick[k] && !findByUid(eq, eq.quick[k] as string)) eq.quick[k] = null;
  const bound = new Set(Object.values(eq.quick).filter(Boolean));
  const free = QUICK_KEYS.filter((k) => !eq.quick[k]);
  const cands = allItems(eq).filter((it) => {
    const d = db.get(it.id);
    return (d.med || d.grenade || d.food) && !bound.has(it.uid);
  });
  // Порядок: жгут, бинт, аптечки, прочая медицина, гранаты, еда
  const order = (id: string) => {
    const d = db.get(id);
    if (d.med?.kind === 'tourniquet') return 0;
    if (d.med?.kind === 'bandage') return 1;
    if (d.med?.kind === 'medkit') return 2;
    if (d.med) return 3;
    if (d.grenade) return 4;
    return 5;
  };
  cands.sort((a, b) => order(a.id) - order(b.id));
  for (const k of free) {
    const it = cands.shift();
    if (!it) break;
    eq.quick[k] = it.uid;
  }
}
