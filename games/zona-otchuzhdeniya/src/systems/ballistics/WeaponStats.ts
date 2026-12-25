/** Итоговые характеристики оружия с учётом модулей, магазина и износа. */
import type { FireMode, ItemDef, ItemInstance, ItemRegistry, WeaponStats } from '../inventory/Item';

export interface EffectiveWeapon {
  def: ItemDef;
  w: WeaponStats;
  ergonomics: number;
  verticalRecoil: number;
  horizontalRecoil: number;
  accuracyMoa: number;
  velocityMult: number;
  suppressed: boolean;
  flashlight: boolean;
  laser: boolean;
  /** ИК-лазер: виден только в ПНВ. */
  irLaser: boolean;
  scope: { lookAhead: number; aimSpreadMult: number } | null;
  hasStock: boolean;
  fireModes: FireMode[];
  /** Интервал между выстрелами (сек). */
  interval: number;
  length: number;
}

export function computeWeaponStats(reg: ItemRegistry, weapon: ItemInstance, noStockMult: number): EffectiveWeapon {
  const def = reg.get(weapon.id);
  const w = def.weapon;
  if (!w) throw new Error(`${weapon.id} — не оружие`);
  let ergo = w.ergonomics;
  let recoilPct = 0;
  let moa = w.accuracyMoa;
  let vel = w.velocityMult;
  let suppressed = false;
  let flashlight = false;
  let laser = false;
  let irLaser = false;
  let scope: EffectiveWeapon['scope'] = null;
  let length = w.length;
  for (const m of Object.values(weapon.mods ?? {})) {
    if (!m) continue;
    const md = reg.get(m.id).mod;
    if (!md) continue;
    ergo += md.ergonomics ?? 0;
    recoilPct += md.recoilPct ?? 0;
    moa += md.accuracyMoa ?? 0;
    vel *= md.velocityMult ?? 1;
    if (md.suppressor) suppressed = true;
    if (md.flashlight) flashlight = true;
    if (md.laser) laser = true;
    if (md.irLaser) irLaser = true;
    if (md.scope && (!scope || md.scope.lookAhead > scope.lookAhead)) scope = md.scope;
    length += md.lengthAdd ?? 0;
  }
  if (weapon.mag) ergo += reg.get(weapon.mag.id).magazine?.ergonomics ?? 0;
  const hasStock = !('stock' in w.slots) || !!weapon.mods?.stock;
  let recoilMult = 1 + recoilPct / 100;
  if (!hasStock) recoilMult *= noStockMult;
  return {
    def,
    w,
    ergonomics: Math.max(1, Math.min(100, ergo)),
    verticalRecoil: w.verticalRecoil * recoilMult,
    horizontalRecoil: w.horizontalRecoil * recoilMult,
    accuracyMoa: Math.max(0.5, moa),
    velocityMult: vel,
    suppressed,
    flashlight,
    laser,
    irLaser,
    scope,
    hasStock,
    fireModes: w.fireModes,
    interval: 60 / w.rpm,
    length,
  };
}

/** Число патронов, доступных оружию (патронник + магазин/встроенный магазин). */
export function roundsAvailable(weapon: ItemInstance): number {
  return (weapon.chamber ? 1 : 0) + (weapon.mag?.ammo?.length ?? 0) + (weapon.ammo?.length ?? 0);
}

/** Приблизительная оценка наполненности магазина (для Alt+R). */
export function magFillWord(count: number, capacity: number): 'full' | 'almostFull' | 'half' | 'low' | 'empty' {
  if (count <= 0) return 'empty';
  const f = count / capacity;
  if (f >= 0.97) return 'full';
  if (f >= 0.7) return 'almostFull';
  if (f >= 0.35) return 'half';
  return 'low';
}
