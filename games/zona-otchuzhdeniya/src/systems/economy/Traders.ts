/**
 * Торговцы: уровни лояльности (уровень игрока + потрачено + репутация), ассортимент с
 * ограниченным запасом и перезаводом по таймеру, бартер, скупка с разными ценами
 * (Барыга платит за хлам больше), обмен валют, ремонт оружия и брони.
 */
import tradersJson from '../../data/traders/traders.json';
import type { Rng } from '../../core/Rng';
import { autoPlace, placeFresh } from '../inventory/Equipment';
import { countInGrid, removeFromGrid } from '../inventory/Grid';
import { createItem, forEachNested, type GridState, type ItemDef, type ItemInstance, type ItemRegistry } from '../inventory/Item';
import { addCurrency, countCurrency, spendCurrency } from './Currency';
import { conditionFactor, hasContents, itemValue } from './Pricing';

export interface LoyaltyLevel {
  level: number;
  spent: number;
  rep: number;
  buyMult: number;
  sellMult: number;
}

/** Профиль торговца: за эти предметы он платит выше (sellMult по уровням лояльности вместо обычного). */
export interface Specialty {
  /** Для показа игроку. */
  label: string;
  categories: string[];
  tags: string[];
  sellMult: number[];
}

export interface OfferDef {
  item: string;
  level: number;
  stock: number;
  markup?: number;
  barter?: Array<{ id: string; count: number }>;
  unlock?: string;
}

export interface TraderDef {
  id: string;
  name: string;
  fullName: string;
  portrait: string;
  desc: string;
  loyalty: LoyaltyLevel[];
  buys: { categories: string[]; tags: string[]; mult: number; specialty?: Specialty };
  services: string[];
  insurance?: { priceMult: number; returnGameHours: number };
  exchange?: Record<string, { buy: number; sell: number }>;
  randomStock?: { count: number; maxRarity: number; markup: number; restockMinutes: number };
  assortment: OfferDef[];
  /** Торговец появляется только после убийства этого босса (id из bosses.json). */
  requiresBossKill?: string;
}

export const TRADERS_CFG = tradersJson as unknown as {
  restockMinutes: number;
  traders: TraderDef[];
  insurance: { baseReturnChance: number; valueMalusPer100k: number; raidMinuteMalus: number; minChance: number; gameTimeMult: number };
  repair: { weaponCostMult: number; armorCostMult: number; weaponMaxLoss: number };
};

export interface TraderState {
  rep: number;
  spent: number;
  /** Остаток запаса по ключу предложения. */
  stock: Record<string, number>;
  restockAt: number;
  /** Случайный ассортимент (Барыга). */
  randomOffers: OfferDef[];
}

export type TradersState = Record<string, TraderState>;

export function traderDef(id: string): TraderDef {
  const d = TRADERS_CFG.traders.find((t) => t.id === id);
  if (!d) throw new Error(`Нет торговца ${id}`);
  return d;
}

export function offerKey(o: OfferDef): string {
  return `${o.item}@${o.level}${o.barter ? '#b' : ''}`;
}

export function createTradersState(): TradersState {
  const s: TradersState = {};
  for (const t of TRADERS_CFG.traders) s[t.id] = { rep: 0, spent: 0, stock: {}, restockAt: 0, randomOffers: [] };
  return s;
}

export function normalizeTradersState(s: Partial<TradersState> | undefined): TradersState {
  const base = createTradersState();
  for (const [k, v] of Object.entries(s ?? {})) if (v && base[k]) base[k] = { ...base[k], ...v };
  return base;
}

/** Текущий уровень лояльности (1..4). */
export function loyaltyLevel(def: TraderDef, st: TraderState, playerLevel: number): number {
  let l = 1;
  for (let i = 1; i < def.loyalty.length; i++) {
    const req = def.loyalty[i];
    if (playerLevel >= req.level && st.spent >= req.spent && st.rep >= req.rep) l = i + 1;
    else break;
  }
  return l;
}

export function loyaltyInfo(def: TraderDef, st: TraderState, playerLevel: number): LoyaltyLevel {
  return def.loyalty[loyaltyLevel(def, st, playerLevel) - 1];
}

/** Перезавод запаса по таймеру. */
export function restockIfNeeded(reg: ItemRegistry & { all(): ItemDef[] }, def: TraderDef, st: TraderState, now: number, rng: Rng): void {
  if (now < st.restockAt) return;
  st.stock = {};
  for (const o of def.assortment) st.stock[offerKey(o)] = o.stock;
  if (def.randomStock) {
    const rs = def.randomStock;
    const pool = reg.all().filter((d) => !['quest', 'money', 'secure'].includes(d.category) && d.rarity <= rs.maxRarity && d.price > 0);
    st.randomOffers = [];
    for (let i = 0; i < rs.count; i++) {
      const d = rng.pick(pool);
      const o: OfferDef = { item: d.id, level: 1, stock: d.stack > 1 ? Math.min(d.stack, rng.int(10, 60)) : 1, markup: rs.markup };
      st.randomOffers.push(o);
      st.stock[offerKey(o)] = o.stock;
    }
  }
  const minutes = def.randomStock?.restockMinutes ?? TRADERS_CFG.restockMinutes;
  st.restockAt = now + minutes * 60_000;
}

export interface OfferView {
  offer: OfferDef;
  def: ItemDef;
  price: number;
  left: number;
  locked: string | null;
}

/** Список предложений с ценами и причинами блокировки. */
export function listOffers(reg: ItemRegistry, def: TraderDef, st: TraderState, playerLevel: number, completedQuests: Set<string>): OfferView[] {
  const ll = loyaltyLevel(def, st, playerLevel);
  const mult = def.loyalty[ll - 1].buyMult;
  const offers = [...def.assortment, ...st.randomOffers];
  return offers.map((o) => {
    const d = reg.get(o.item);
    let locked: string | null = null;
    if (o.level > ll) locked = `Нужен уровень лояльности ${o.level}`;
    else if (o.unlock && !completedQuests.has(o.unlock)) locked = 'Откроется после задания';
    const price = o.barter ? 0 : Math.round(d.price * (o.markup ?? 1.2) * mult);
    return { offer: o, def: d, price, left: st.stock[offerKey(o)] ?? 0, locked };
  });
}

/** Предмет входит в профиль торговца (платит по ставке профиля). */
export function isSpecialty(def: TraderDef, d: ItemDef): boolean {
  const sp = def.buys.specialty;
  if (!sp) return false;
  return sp.categories.includes(d.category) || (d.tags ?? []).some((tg) => sp.tags.includes(tg));
}

/** Проверка, скупает ли торговец предмет, и цена продажи. null — не покупает. */
/** modeMult — бонус режима игры к деньгам (хардкор). */
export function sellPrice(reg: ItemRegistry, def: TraderDef, st: TraderState, playerLevel: number, it: ItemInstance, modeMult = 1): number | null {
  const d = reg.get(it.id);
  if (['quest', 'money'].includes(d.category)) return null;
  let issued = false;
  forEachNested(it, (x) => (issued ||= !!x.issued));
  if (issued) return null;
  const b = def.buys;
  const anyCat = b.categories.includes('*');
  const tagOk = (d.tags ?? []).some((tg) => b.tags.includes(tg));
  if (!anyCat && !b.categories.includes(d.category) && !tagOk) return null;
  if (hasContents(it)) return null;
  const ll = loyaltyInfo(def, st, playerLevel);
  // профильные предметы — по ставке профиля (растёт с лояльностью), остальное — по обычной
  const lvl = loyaltyLevel(def, st, playerLevel);
  const sp = def.buys.specialty;
  const base = sp && isSpecialty(def, d) ? (sp.sellMult[Math.min(lvl, sp.sellMult.length) - 1] ?? ll.sellMult) : ll.sellMult;
  const mult = base * b.mult;
  return Math.max(1, Math.round(itemValue(reg, it) * mult * modeMult));
}

export interface TradeResult {
  ok: boolean;
  reason?: string;
}

/** Покупка count штук предложения. Деньги и бартер берутся из тайника. */
export function buyOffer(reg: ItemRegistry & { all(): ItemDef[] }, def: TraderDef, st: TraderState, playerLevel: number, completed: Set<string>, stash: GridState, offer: OfferDef, count: number): TradeResult {
  const view = listOffers(reg, def, st, playerLevel, completed).find((v) => v.offer === offer);
  if (!view) return { ok: false, reason: 'Нет предложения' };
  if (view.locked) return { ok: false, reason: view.locked };
  const itemDef = reg.get(offer.item);
  const unit = itemDef.stack > 1 && !offer.barter ? 1 : 1;
  const n = Math.min(count, view.left);
  if (n <= 0) return { ok: false, reason: 'Нет в наличии' };
  // Проверка оплаты
  if (offer.barter) {
    for (const b of offer.barter) if (countInGrid(stash, b.id) < b.count * n) return { ok: false, reason: `Нужно: ${reg.get(b.id).name} ×${b.count * n}` };
  } else if (countCurrency(stash, 'K') < view.price * n * unit) return { ok: false, reason: 'Недостаточно денег' };
  // Проверка места: создаём предметы и пробуем разместить во временной копии
  const created: ItemInstance[] = [];
  let left = n;
  while (left > 0) {
    const c = Math.min(left, itemDef.stack);
    created.push(createItem(reg, offer.item, { count: c, withDefaults: !!itemDef.weapon, examined: true }));
    left -= c;
  }
  const trial: GridState = JSON.parse(JSON.stringify(stash));
  for (const it of created) if (!autoPlace(reg, [{ grid: trial, owner: null }], JSON.parse(JSON.stringify(it)))) return { ok: false, reason: 'Нет места в тайнике' };
  // Оплата
  if (offer.barter) {
    for (const b of offer.barter) takeItems(reg, stash, b.id, b.count * n);
    st.spent += Math.round(reg.get(offer.item).price * n * 0.8);
  } else {
    spendCurrency(stash, 'K', view.price * n);
    st.spent += view.price * n;
  }
  for (const it of created) placeFresh(reg, stash, it);
  st.stock[offerKey(offer)] = view.left - n;
  return { ok: true };
}

/** Забрать count единиц предмета из сетки (включая вложенные контейнеры), приоритет — FIR последним. */
export function takeItems(reg: ItemRegistry, grid: GridState, id: string, count: number, firOnly = false): boolean {
  const found: Array<{ it: ItemInstance; g: GridState }> = [];
  const visit = (g: GridState) => {
    for (const p of g.items) {
      if (p.item.id === id && (!firOnly || p.item.fir)) found.push({ it: p.item, g });
      for (const sub of p.item.grids ?? []) visit(sub);
    }
  };
  visit(grid);
  const total = found.reduce((s, f) => s + f.it.count, 0);
  if (total < count) return false;
  let left = count;
  for (const f of found) {
    if (left <= 0) break;
    const take = Math.min(left, f.it.count);
    f.it.count -= take;
    left -= take;
    if (f.it.count <= 0) removeFromGrid(f.g, f.it);
  }
  void reg;
  return true;
}

/** Продажа предмета (он уже извлечён из инвентаря вызывающим кодом). */
export function sellItem(reg: ItemRegistry, def: TraderDef, st: TraderState, playerLevel: number, stash: GridState, it: ItemInstance, modeMult = 1): TradeResult {
  const price = sellPrice(reg, def, st, playerLevel, it, modeMult);
  if (price === null) return { ok: false, reason: 'Торговец это не покупает' };
  const rest = addCurrency(reg, stash, 'K', price);
  if (rest > 0) return { ok: false, reason: 'Нет места для денег' };
  return { ok: true };
}

/** Обмен валюты у торговца (покупка USD/EUR за купоны или продажа). */
export function exchange(reg: ItemRegistry, def: TraderDef, stash: GridState, currency: string, amount: number, buy: boolean): TradeResult {
  const rate = def.exchange?.[currency];
  if (!rate || amount <= 0) return { ok: false, reason: 'Нет обмена' };
  if (buy) {
    const cost = rate.buy * amount;
    if (countCurrency(stash, 'K') < cost) return { ok: false, reason: 'Недостаточно купонов' };
    spendCurrency(stash, 'K', cost);
    addCurrency(reg, stash, currency, amount);
  } else {
    if (countCurrency(stash, currency) < amount) return { ok: false, reason: 'Недостаточно валюты' };
    spendCurrency(stash, currency, amount);
    addCurrency(reg, stash, 'K', rate.sell * amount);
  }
  return { ok: true };
}

/** Стоимость ремонта (до максимума). */
export function repairCost(reg: ItemRegistry, it: ItemInstance): number {
  const def = reg.get(it.id);
  const max = it.maxDur ?? def.armor?.durability ?? def.weapon?.durability ?? 100;
  const missing = Math.max(0, max - (it.dur ?? max));
  const mult = def.armor ? TRADERS_CFG.repair.armorCostMult : TRADERS_CFG.repair.weaponCostMult;
  return Math.round((missing / Math.max(1, max)) * def.price * mult);
}

/** Ремонт: восстанавливает прочность, снижая максимум (материал брони, износ ствола). */
export function repairItem(reg: ItemRegistry, it: ItemInstance, armorMaterials: Record<string, { repairLoss: number }>): void {
  const def = reg.get(it.id);
  const max = it.maxDur ?? def.armor?.durability ?? def.weapon?.durability ?? 100;
  const loss = def.armor ? (armorMaterials[def.armor.material]?.repairLoss ?? 0.05) : TRADERS_CFG.repair.weaponMaxLoss;
  const missingFrac = (max - (it.dur ?? max)) / Math.max(1, max);
  const newMax = Math.max(1, Math.round(max * (1 - loss * missingFrac) * 10) / 10);
  it.maxDur = newMax;
  it.dur = newMax;
}

/** Добавить репутацию торговцу. */
export function addRep(st: TradersState, trader: string, value: number): void {
  if (st[trader]) st[trader].rep = Math.round((st[trader].rep + value) * 1000) / 1000;
}

export function isInsurable(reg: ItemRegistry, it: ItemInstance): boolean {
  const d = reg.get(it.id);
  return !['quest', 'money', 'secure', 'key', 'food', 'medical', 'barter', 'ammo'].includes(d.category) && d.price > 0;
}

export function allNested(it: ItemInstance): ItemInstance[] {
  const out: ItemInstance[] = [];
  forEachNested(it, (x) => out.push(x));
  return out;
}

export { conditionFactor };
