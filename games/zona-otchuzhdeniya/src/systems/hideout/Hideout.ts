/**
 * Убежище: модули с уровнями (требования: предметы, деньги, модули, уровни торговцев),
 * строительство и крафт в реальном времени (идут и во время рейда — по меткам времени),
 * криптоферма на видеокартах, спортзал, восстановление здоровья между рейдами.
 */
import hideoutJson from '../../data/hideout/hideout.json';
import { autoPlace } from '../inventory/Equipment';
import { countInGrid } from '../inventory/Grid';
import { createItem, type GridState, type ItemRegistry } from '../inventory/Item';
import { countCurrency, spendCurrency } from '../economy/Currency';
import { takeItems } from '../economy/Traders';
import { BODY_PARTS, type HealthState } from '../health/BodyParts';

export interface ModuleLevelDef {
  level: number;
  buildMinutes: number;
  money: number;
  items: Array<{ id: string; count: number }>;
  modules: Record<string, number>;
  traders: Record<string, number>;
  bonuses: Record<string, number>;
}

export interface ModuleDef {
  id: string;
  name: string;
  desc: string;
  levels: ModuleLevelDef[];
}

export interface RecipeDef {
  id: string;
  module: string;
  level: number;
  minutes: number;
  inputs: Array<{ id: string; count: number }>;
  outputs: Array<{ id: string; count: number }>;
}

export const HIDEOUT = hideoutJson as unknown as {
  modules: ModuleDef[];
  recipes: RecipeDef[];
  miner: { baseMinutes: number; perGpuSpeed: number; output: string; maxStored: number };
  gym: { cooldownMinutes: number; points: number };
};

export interface ModuleState {
  level: number;
  buildingTo: number | null;
  buildDoneAt: number;
}

export interface CraftState {
  recipeId: string;
  module: string;
  finishAt: number;
}

export interface HideoutState {
  modules: Record<string, ModuleState>;
  crafts: CraftState[];
  miner: { gpus: number; stored: number; lastTick: number; progress: number };
  gymReadyAt: number;
}

export function createHideoutState(): HideoutState {
  const modules: Record<string, ModuleState> = {};
  for (const m of HIDEOUT.modules) modules[m.id] = { level: 0, buildingTo: null, buildDoneAt: 0 };
  return { modules, crafts: [], miner: { gpus: 0, stored: 0, lastTick: 0, progress: 0 }, gymReadyAt: 0 };
}

export function normalizeHideoutState(s: Partial<HideoutState> | undefined): HideoutState {
  const base = createHideoutState();
  if (!s) return base;
  for (const [k, v] of Object.entries(s.modules ?? {})) if (base.modules[k]) base.modules[k] = { ...base.modules[k], ...v };
  return { ...base, ...s, modules: base.modules, miner: { ...base.miner, ...(s.miner ?? {}) }, crafts: s.crafts ?? [] };
}

export function moduleDef(id: string): ModuleDef {
  const d = HIDEOUT.modules.find((m) => m.id === id);
  if (!d) throw new Error(`Нет модуля ${id}`);
  return d;
}

/** Суммарный бонус по построенным уровням. */
export function bonus(st: HideoutState, key: string): number {
  let v = 0;
  for (const m of HIDEOUT.modules) {
    const lvl = st.modules[m.id]?.level ?? 0;
    const def = m.levels.find((l) => l.level === lvl);
    // бонусы уровня не складываются с предыдущими — берём текущий уровень
    if (def?.bonuses[key]) v += def.bonuses[key];
  }
  return v;
}

export interface UpgradeCheck {
  ok: boolean;
  reasons: string[];
  next: ModuleLevelDef | null;
}

export function checkUpgrade(reg: ItemRegistry, st: HideoutState, id: string, stash: GridState, traderLevels: Record<string, number>): UpgradeCheck {
  const def = moduleDef(id);
  const ms = st.modules[id];
  const next = def.levels.find((l) => l.level === ms.level + 1) ?? null;
  const reasons: string[] = [];
  if (!next) return { ok: false, reasons: ['Максимальный уровень'], next: null };
  if (ms.buildingTo) reasons.push('Уже строится');
  if (countCurrency(stash, 'K') < next.money) reasons.push(`Нужно ${next.money.toLocaleString('ru-RU')} К`);
  for (const it of next.items) {
    const have = countInGrid(stash, it.id);
    if (have < it.count) reasons.push(`${reg.get(it.id).name}: ${have}/${it.count}`);
  }
  for (const [mid, lvl] of Object.entries(next.modules)) if ((st.modules[mid]?.level ?? 0) < lvl) reasons.push(`${moduleDef(mid).name} ур. ${lvl}`);
  for (const [tid, lvl] of Object.entries(next.traders)) if ((traderLevels[tid] ?? 1) < lvl) reasons.push(`Лояльность торговца ${tid}: ${lvl}`);
  return { ok: reasons.length === 0, reasons, next };
}

export function startUpgrade(reg: ItemRegistry, st: HideoutState, id: string, stash: GridState, traderLevels: Record<string, number>, nowMs: number): UpgradeCheck {
  const c = checkUpgrade(reg, st, id, stash, traderLevels);
  if (!c.ok || !c.next) return c;
  spendCurrency(stash, 'K', c.next.money);
  for (const it of c.next.items) takeItems(reg, stash, it.id, it.count);
  const ms = st.modules[id];
  ms.buildingTo = c.next.level;
  ms.buildDoneAt = nowMs + c.next.buildMinutes * 60000;
  return c;
}

export function craftSpeed(st: HideoutState): number {
  return 1 + bonus(st, 'craftSpeed');
}

export function recipesFor(st: HideoutState, moduleId: string): RecipeDef[] {
  const lvl = st.modules[moduleId]?.level ?? 0;
  return HIDEOUT.recipes.filter((r) => r.module === moduleId && r.level <= lvl);
}

export function canCraft(reg: ItemRegistry, st: HideoutState, r: RecipeDef, stash: GridState): string[] {
  const reasons: string[] = [];
  if ((st.modules[r.module]?.level ?? 0) < r.level) reasons.push('Нужен уровень модуля');
  if (st.crafts.some((c) => c.module === r.module)) reasons.push('Модуль занят');
  for (const it of r.inputs) {
    const have = countInGrid(stash, it.id);
    if (have < it.count) reasons.push(`${reg.get(it.id).name}: ${have}/${it.count}`);
  }
  return reasons;
}

export function startCraft(reg: ItemRegistry, st: HideoutState, r: RecipeDef, stash: GridState, nowMs: number): boolean {
  if (canCraft(reg, st, r, stash).length) return false;
  for (const it of r.inputs) takeItems(reg, stash, it.id, it.count);
  st.crafts.push({ recipeId: r.id, module: r.module, finishAt: nowMs + (r.minutes * 60000) / craftSpeed(st) });
  return true;
}

/** Забрать готовый крафт: предметы помечаются FIR. */
export function collectCraft(reg: ItemRegistry, st: HideoutState, c: CraftState, stash: GridState, nowMs: number): boolean {
  if (c.finishAt > nowMs) return false;
  const r = HIDEOUT.recipes.find((x) => x.id === c.recipeId);
  if (!r) return false;
  const trial: GridState = JSON.parse(JSON.stringify(stash));
  const made = r.outputs.flatMap((o) => {
    const d = reg.get(o.id);
    const out = [];
    let left = o.count;
    while (left > 0) {
      const n = Math.min(left, d.stack);
      out.push(createItem(reg, o.id, { count: n, fir: true, examined: true }));
      left -= n;
    }
    return out;
  });
  for (const it of made) if (!autoPlace(reg, [{ grid: trial, owner: null }], JSON.parse(JSON.stringify(it)))) return false;
  for (const it of made) autoPlace(reg, [{ grid: stash, owner: null }], it);
  st.crafts.splice(st.crafts.indexOf(c), 1);
  return true;
}

export interface TickResult {
  changed: boolean;
  events: string[];
}

/** Продвижение времени: стройка, криптоферма. */
export function tickHideout(st: HideoutState, nowMs: number): TickResult {
  const res: TickResult = { changed: false, events: [] };
  for (const m of HIDEOUT.modules) {
    const ms = st.modules[m.id];
    if (ms.buildingTo && nowMs >= ms.buildDoneAt) {
      ms.level = ms.buildingTo;
      ms.buildingTo = null;
      res.changed = true;
      res.events.push(`Построено: ${m.name} (ур. ${ms.level})`);
    }
  }
  // Криптоферма
  const mn = st.miner;
  if (!mn.lastTick) mn.lastTick = nowMs;
  const minerLevel = st.modules.miner?.level ?? 0;
  const gen = st.modules.generator?.level ?? 0;
  if (minerLevel > 0 && gen > 0 && mn.gpus > 0 && mn.stored < HIDEOUT.miner.maxStored) {
    const speed = 1 + (mn.gpus - 1) * HIDEOUT.miner.perGpuSpeed;
    mn.progress += ((nowMs - mn.lastTick) / (HIDEOUT.miner.baseMinutes * 60000)) * speed;
    while (mn.progress >= 1 && mn.stored < HIDEOUT.miner.maxStored) {
      mn.progress -= 1;
      mn.stored++;
      res.changed = true;
      res.events.push('Криптоферма: добыт криптокошелёк');
    }
  }
  mn.lastTick = nowMs;
  return res;
}

/** Высота тайника с учётом модуля «Тайник». */
export function stashRows(st: HideoutState, baseRows: number): number {
  return baseRows + bonus(st, 'stashRows');
}

/**
 * Восстановление здоровья между рейдами за прошедшее время (часы).
 * regenPercentPerHour — базовая скорость (% от максимума в час).
 */
export function regenHealth(h: HealthState, hours: number, cfg: { regenPercentPerHour: number; energyRegenPerHour: number; hydrationRegenPerHour: number }, st: HideoutState): boolean {
  if (hours <= 0) return false;
  const hpMult = 1 + bonus(st, 'healthRegen');
  const surv = 1 + bonus(st, 'survivalRegen');
  let changed = false;
  for (const p of BODY_PARTS) {
    const ps = h.parts[p];
    if (ps.hp < ps.max) {
      ps.hp = Math.min(ps.max, ps.hp + (ps.max * cfg.regenPercentPerHour * hpMult * hours) / 100);
      changed = true;
    }
    if (ps.fracture && bonus(st, 'fixFractures') > 0) {
      ps.fracture = false;
      changed = true;
    }
    ps.lightBleed = false;
    ps.heavyBleed = false;
  }
  if (h.energy < 100) {
    h.energy = Math.min(100, h.energy + cfg.energyRegenPerHour * surv * hours);
    changed = true;
  }
  if (h.hydration < 100) {
    h.hydration = Math.min(100, h.hydration + cfg.hydrationRegenPerHour * surv * hours);
    changed = true;
  }
  return changed;
}
