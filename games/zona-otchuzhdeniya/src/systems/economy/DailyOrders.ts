/**
 * Заказы дня: у каждого торговца 2–3 заказа на реальные сутки (по локальной дате).
 * Набор детерминирован по (дата, торговец) через Rng, выполнение хранится в профиле по дате
 * и сбрасывается с наступлением новых суток. Сдать можно предметы из тайника (FIR не нужен),
 * но не выданные («issued») и только целые: без износа и содержимого.
 */
import { Rng } from '../../core/Rng';
import { removeFromGrid } from '../inventory/Grid';
import { forEachNested, type GridState, type ItemDef, type ItemInstance, type ItemRegistry } from '../inventory/Item';
import { addCurrency } from './Currency';
import { conditionFactor, hasContents } from './Pricing';
import type { TradeResult, TraderDef } from './Traders';

/** Заказы платят не меньше и не больше этих долей базовой цены за штуку. */
export const ORDER_PRICE_MULT: [number, number] = [1.2, 1.5];
export const ORDER_COUNT: [number, number] = [2, 3];
export const ORDER_MAX_RARITY = 4;

export interface DailyOrder {
  /** Номер заказа у торговца за день. */
  idx: number;
  item: string;
  count: number;
  /** Цена за штуку (до бонуса режима). */
  unit: number;
}

/** Выполнение: дата и номера сданных заказов по торговцам (лежит в profile.ext.dailyOrders). */
export interface OrdersState {
  date: string;
  done: Record<string, number[]>;
}

/** Локальная дата ГГГГ-ММ-ДД. */
export function dateKey(t: number): string {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Миллисекунд до ближайшей локальной полуночи. */
export function msToNextDay(t: number): number {
  const d = new Date(t);
  const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
  return next - t;
}

/** Состояние выполнения на дату key: с новой датой — пустое. */
export function ordersState(ext: Record<string, unknown>, key: string): OrdersState {
  const cur = ext.dailyOrders as OrdersState | undefined;
  if (!cur || cur.date !== key || typeof cur.done !== 'object') {
    const fresh: OrdersState = { date: key, done: {} };
    ext.dailyOrders = fresh;
    return fresh;
  }
  return cur;
}

/** Торговец вообще берёт такой предмет (те же правила, что в sellPrice, без цены). */
function traderBuys(def: TraderDef, d: ItemDef): boolean {
  const b = def.buys;
  if (b.categories.includes('*')) return true;
  return b.categories.includes(d.category) || (d.tags ?? []).some((tg) => b.tags.includes(tg));
}

/** Подходит ли предмет в пул заказов торговца. Патроны пропускаем (штучный заказ бессмыслен), оружие — из-за износа и модулей. */
function orderable(def: TraderDef, d: ItemDef): boolean {
  if (['quest', 'money', 'secure', 'ammo'].includes(d.category) || d.price <= 0) return false;
  if (d.rarity > ORDER_MAX_RARITY || d.weapon) return false;
  return traderBuys(def, d);
}

/** Заказы торговца на дату key (детерминированно). */
export function dailyOrders(reg: ItemRegistry & { all(): ItemDef[] }, def: TraderDef, key: string): DailyOrder[] {
  const rng = new Rng(`orders:${key}:${def.id}`);
  const pool = reg.all().filter((d) => orderable(def, d));
  if (!pool.length) return [];
  const want = Math.min(rng.int(ORDER_COUNT[0], ORDER_COUNT[1]), pool.length);
  const out: DailyOrder[] = [];
  const taken = new Set<string>();
  while (out.length < want) {
    // обычное встречается чаще редкого: вес падает с редкостью
    const free = pool.filter((d) => !taken.has(d.id));
    const d = rng.weighted(free, (x) => (x.rarity <= 2 ? 4 : x.rarity === 3 ? 2 : 1));
    taken.add(d.id);
    const count = d.stack > 1 ? rng.int(1, Math.min(3, d.stack)) : rng.int(1, 3);
    out.push({ idx: out.length, item: d.id, count, unit: Math.round(d.price * rng.range(ORDER_PRICE_MULT[0], ORDER_PRICE_MULT[1])) });
  }
  return out;
}

export function isOrderDone(st: OrdersState, traderId: string, order: DailyOrder): boolean {
  return (st.done[traderId] ?? []).includes(order.idx);
}

/** Сколько заказов торговца ещё не сдано. */
export function openOrders(reg: ItemRegistry & { all(): ItemDef[] }, def: TraderDef, st: OrdersState): number {
  return dailyOrders(reg, def, st.date).filter((o) => !isOrderDone(st, def.id, o)).length;
}

/** Можно ли сдать экземпляр в заказ: не выданный, целый, без содержимого. */
function handable(reg: ItemRegistry, it: ItemInstance): boolean {
  let issued = false;
  forEachNested(it, (x) => (issued ||= !!x.issued));
  if (issued || hasContents(it) || it.mag || (it.ammo?.length ?? 0) > 0 || it.chamber) return false;
  if (Object.values(it.mods ?? {}).some(Boolean)) return false;
  return conditionFactor(reg, it) >= 0.99;
}

function collect(reg: ItemRegistry, grid: GridState, id: string): Array<{ it: ItemInstance; g: GridState }> {
  const found: Array<{ it: ItemInstance; g: GridState }> = [];
  const visit = (g: GridState) => {
    for (const p of g.items) {
      if (p.item.id === id && handable(reg, p.item)) found.push({ it: p.item, g });
      for (const sub of p.item.grids ?? []) visit(sub);
    }
  };
  visit(grid);
  return found;
}

/** Сколько подходящих штук лежит в тайнике. */
export function countForOrder(reg: ItemRegistry, stash: GridState, id: string): number {
  return collect(reg, stash, id).reduce((s, f) => s + f.it.count, 0);
}

/** Награда за заказ с учётом бонуса режима. */
export function orderReward(o: DailyOrder, modeMult = 1): number {
  return Math.round(o.unit * o.count * modeMult);
}

function take(reg: ItemRegistry, grid: GridState, o: DailyOrder, reward: number): number {
  let left = o.count;
  for (const f of collect(reg, grid, o.item)) {
    if (left <= 0) break;
    const n = Math.min(left, f.it.count);
    f.it.count -= n;
    left -= n;
    if (f.it.count <= 0) removeFromGrid(f.g, f.it);
  }
  return addCurrency(reg, grid, 'K', reward);
}

/** Сдать заказ из тайника. Проверяет наличие и место под деньги на копии, потом применяет. */
export function fulfillOrder(reg: ItemRegistry, st: OrdersState, def: TraderDef, o: DailyOrder, stash: GridState, modeMult = 1): TradeResult & { reward?: number } {
  if (isOrderDone(st, def.id, o)) return { ok: false, reason: 'Заказ уже выполнен' };
  if (countForOrder(reg, stash, o.item) < o.count) return { ok: false, reason: 'Не хватает целых предметов (без износа и содержимого, не выданных)' };
  const reward = orderReward(o, modeMult);
  const trial: GridState = JSON.parse(JSON.stringify(stash));
  if (take(reg, trial, o, reward) > 0) return { ok: false, reason: 'Нет места для денег' };
  take(reg, stash, o, reward);
  (st.done[def.id] ??= []).push(o.idx);
  return { ok: true, reward };
}
