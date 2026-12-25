/**
 * Страхование у одного из двух страховщиков (дешевле/медленнее и дороже/быстрее).
 * При гибели каждый застрахованный предмет возвращается с шансом, который падает с ценностью
 * и длительностью рейда («его могли подобрать»). Содержимое контейнеров возвращается,
 * только если застрахованы сами вложенные предметы.
 */
import type { Rng } from '../../core/Rng';
import { autoPlace } from '../inventory/Equipment';
import { forEachNested, type GridState, type ItemInstance, type ItemRegistry } from '../inventory/Item';
import { itemValue } from './Pricing';
import { TRADERS_CFG, traderDef } from './Traders';

export interface InsuranceClaim {
  id: string;
  insurer: string;
  readyAt: number;
  items: ItemInstance[];
}

export interface InsuranceState {
  pending: InsuranceClaim[];
}

export function createInsuranceState(): InsuranceState {
  return { pending: [] };
}

export function insurePrice(reg: ItemRegistry, it: ItemInstance, insurer: string): number {
  const cfg = traderDef(insurer).insurance;
  if (!cfg) return Infinity;
  return Math.max(100, Math.round(itemValue(reg, it, false) * cfg.priceMult + sumMods(reg, it) * cfg.priceMult));
}

function sumMods(reg: ItemRegistry, it: ItemInstance): number {
  let v = 0;
  for (const m of Object.values(it.mods ?? {})) if (m) v += itemValue(reg, m);
  return v;
}

/** Помечает предмет (и его модули/магазин) застрахованным. */
export function markInsured(it: ItemInstance, insurer: string): void {
  it.insured = insurer;
  for (const m of Object.values(it.mods ?? {})) if (m) m.insured = insurer;
  if (it.mag) it.mag.insured = insurer;
}

export function returnChance(reg: ItemRegistry, it: ItemInstance, raidMinutes: number): number {
  const c = TRADERS_CFG.insurance;
  const value = itemValue(reg, it, false);
  const p = c.baseReturnChance - (value / 100000) * c.valueMalusPer100k - raidMinutes * c.raidMinuteMalus;
  return Math.max(c.minChance, Math.min(c.baseReturnChance, p));
}

/**
 * Обработка потерянных при гибели предметов. Возвращает созданные претензии.
 * lost — корневые предметы (оружие, броня, рюкзак...). Содержимое сеток разбирается отдельно.
 */
export function processLoss(reg: ItemRegistry, state: InsuranceState, lost: ItemInstance[], raidMinutes: number, rng: Rng, nowMs: number): InsuranceClaim[] {
  const byInsurer = new Map<string, ItemInstance[]>();
  const consider = (root: ItemInstance) => {
    forEachNested(root, (it, parent) => {
      if (!it.insured) return;
      // модули/магазин возвращаются вместе с оружием
      if (parent && (parent.mag === it || Object.values(parent.mods ?? {}).includes(it)) && parent.insured) return;
      if (!rng.chance(returnChance(reg, it, raidMinutes))) return;
      const copy: ItemInstance = JSON.parse(JSON.stringify(it));
      // из сеток убираем всё незастрахованное (оно не возвращается), застрахованное обработается отдельно
      for (const g of copy.grids ?? []) g.items = [];
      if (copy.mag && !copy.mag.insured) copy.mag = null;
      for (const [slot, m] of Object.entries(copy.mods ?? {})) if (m && !m.insured && copy.mods) copy.mods[slot] = null;
      copy.fir = false;
      const arr = byInsurer.get(it.insured) ?? [];
      arr.push(copy);
      byInsurer.set(it.insured, arr);
    });
  };
  for (const it of lost) consider(it);
  const claims: InsuranceClaim[] = [];
  for (const [insurer, items] of byInsurer) {
    const cfg = traderDef(insurer).insurance;
    const hours = cfg?.returnGameHours ?? 6;
    const readyAt = nowMs + (hours * 3600 * 1000) / TRADERS_CFG.insurance.gameTimeMult;
    const claim: InsuranceClaim = { id: `ins${nowMs}${insurer}`, insurer, readyAt, items };
    state.pending.push(claim);
    claims.push(claim);
  }
  return claims;
}

/** Забрать готовые возвраты в тайник. Возвращает число возвращённых предметов. */
export function collectReady(reg: ItemRegistry, state: InsuranceState, stash: GridState, nowMs: number): number {
  let n = 0;
  for (const c of state.pending) {
    if (c.readyAt > nowMs) continue;
    c.items = c.items.filter((it) => {
      if (autoPlace(reg, [{ grid: stash, owner: null }], it)) {
        n++;
        return false;
      }
      return true;
    });
  }
  state.pending = state.pending.filter((c) => c.items.length > 0);
  return n;
}
