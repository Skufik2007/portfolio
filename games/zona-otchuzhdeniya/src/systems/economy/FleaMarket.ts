/**
 * Барахолка (оффлайн-симуляция). У каждого предмета базовая цена и случайный дрейф;
 * предложения «ботов» по разной цене; игрок выставляет только FIR-предметы с комиссией,
 * лот продаётся с вероятностью, зависящей от цены относительно рыночной.
 */
import fleaJson from '../../data/traders/flea.json';
import type { Rng } from '../../core/Rng';
import { autoPlace, placeFresh } from '../inventory/Equipment';
import { createItem, type GridState, type ItemDef, type ItemInstance, type ItemRegistry } from '../inventory/Item';
import { addCurrency, countCurrency, spendCurrency } from './Currency';
import { conditionFactor } from './Pricing';

export const FLEA_CFG = fleaJson as unknown as { driftEveryMin: number; driftSd: number; reversion: number; minMult: number; maxMult: number; offersEveryMin: number; offerDefs: number; offerMarkup: [number, number]; baseFee: number; overpriceFee: number; sellStepMin: number; sellBase: number; sellExp: number; listingHours: number; maxListings: number; minLevel: number; saturationStep: number; sellers: string[] };

export interface FleaOffer {
  id: string;
  defId: string;
  price: number;
  count: number;
  seller: string;
}

export interface FleaListing {
  id: string;
  item: ItemInstance;
  price: number;
  listedAt: number;
}

export interface FleaState {
  mult: Record<string, number>;
  lastDrift: number;
  offers: FleaOffer[];
  offersAt: number;
  listings: FleaListing[];
  lastSim: number;
  income: number;
  returned: ItemInstance[];
  log: string[];
}

export function createFleaState(): FleaState {
  return { mult: {}, lastDrift: 0, offers: [], offersAt: 0, listings: [], lastSim: 0, income: 0, returned: [], log: [] };
}

/** Открыта ли барахолка для игрока этого уровня. */
export function fleaOpen(playerLevel: number): boolean {
  return playerLevel >= FLEA_CFG.minLevel;
}

export function fleaLockedReason(): string {
  return `Барахолка откроется с ${FLEA_CFG.minLevel} уровня`;
}

export function tradable(d: ItemDef): boolean {
  return !['quest', 'money', 'secure'].includes(d.category) && d.price > 0;
}

export function marketPrice(reg: ItemRegistry, st: FleaState, id: string): number {
  return Math.round(reg.get(id).price * (st.mult[id] ?? 1));
}

/** Продвижение симуляции до момента now. Возвращает true, если что-то изменилось. */
export function tickFlea(reg: ItemRegistry & { all(): ItemDef[] }, st: FleaState, now: number, rng: Rng): boolean {
  let changed = false;
  const defs = reg.all().filter(tradable);
  // Дрейф цен
  if (!st.lastDrift) st.lastDrift = now;
  let steps = Math.min(50, Math.floor((now - st.lastDrift) / (FLEA_CFG.driftEveryMin * 60000)));
  while (steps-- > 0) {
    for (const d of defs) {
      // лог-шаг со слабым возвратом к 1: насыщение рынка после выставления лотов постепенно проходит
      const cur = st.mult[d.id] ?? 1;
      const m = cur * Math.exp(rng.gauss(0, FLEA_CFG.driftSd) - Math.log(cur) * FLEA_CFG.reversion);
      st.mult[d.id] = Math.max(FLEA_CFG.minMult, Math.min(FLEA_CFG.maxMult, m));
    }
    st.lastDrift += FLEA_CFG.driftEveryMin * 60000;
    changed = true;
  }
  // Предложения ботов
  if (now - st.offersAt > FLEA_CFG.offersEveryMin * 60000 || !st.offers.length) {
    st.offers = [];
    const pool = rng.shuffle([...defs]).slice(0, FLEA_CFG.offerDefs);
    for (const d of pool) {
      const n = rng.int(1, 3);
      for (let i = 0; i < n; i++) {
        const price = Math.round(marketPrice(reg, st, d.id) * rng.range(FLEA_CFG.offerMarkup[0], FLEA_CFG.offerMarkup[1]));
        st.offers.push({ id: `fo${now}${d.id}${i}`, defId: d.id, price, count: d.stack > 1 ? rng.int(10, Math.min(d.stack, 120)) : 1, seller: rng.pick(FLEA_CFG.sellers) });
      }
    }
    st.offers.sort((a, b) => a.price - b.price);
    st.offersAt = now;
    changed = true;
  }
  // Продажа лотов игрока
  if (!st.lastSim) st.lastSim = now;
  let simSteps = Math.min(200, Math.floor((now - st.lastSim) / (FLEA_CFG.sellStepMin * 60000)));
  while (simSteps-- > 0) {
    st.lastSim += FLEA_CFG.sellStepMin * 60000;
    for (const l of [...st.listings]) {
      const market = marketPrice(reg, st, l.item.id) * l.item.count * conditionFactor(reg, l.item);
      const ratio = market / Math.max(1, l.price);
      const p = Math.max(0.005, Math.min(0.9, FLEA_CFG.sellBase * Math.pow(ratio, FLEA_CFG.sellExp)));
      if (rng.chance(p)) {
        st.income += l.price;
        st.listings.splice(st.listings.indexOf(l), 1);
        st.log.unshift(`Продано: ${reg.get(l.item.id).name} за ${l.price.toLocaleString('ru-RU')} К`);
        changed = true;
      } else if (st.lastSim - l.listedAt > FLEA_CFG.listingHours * 3600000) {
        st.returned.push(l.item);
        st.listings.splice(st.listings.indexOf(l), 1);
        st.log.unshift(`Снято по сроку: ${reg.get(l.item.id).name}`);
        changed = true;
      }
    }
  }
  st.log = st.log.slice(0, 20);
  return changed;
}

export function listingFee(reg: ItemRegistry, st: FleaState, item: ItemInstance, price: number): number {
  const market = marketPrice(reg, st, item.id) * item.count;
  const over = Math.max(0, price / Math.max(1, market) - 1);
  return Math.round(price * (FLEA_CFG.baseFee + FLEA_CFG.overpriceFee * over));
}

export interface FleaResult {
  ok: boolean;
  reason?: string;
}

/** Выставить предмет (уже извлечён из тайника вызывающим кодом). */
/** Каждый выставленный лот насыщает рынок: рыночный множитель предмета падает на saturationStep (не ниже minMult). */
export function listItem(reg: ItemRegistry, st: FleaState, stash: GridState, item: ItemInstance, price: number, now: number, playerLevel: number): FleaResult {
  if (!fleaOpen(playerLevel)) return { ok: false, reason: fleaLockedReason() };
  if (!item.fir) return { ok: false, reason: 'Выставлять можно только предметы «найдено в рейде»' };
  if (!tradable(reg.get(item.id))) return { ok: false, reason: 'Этот предмет нельзя продать' };
  if ((item.grids ?? []).some((g) => g.items.length)) return { ok: false, reason: 'Сначала освободите контейнер' };
  if (st.listings.length >= FLEA_CFG.maxListings) return { ok: false, reason: 'Слишком много лотов' };
  const fee = listingFee(reg, st, item, price);
  if (countCurrency(stash, 'K') < fee) return { ok: false, reason: `Нужна комиссия ${fee} К` };
  spendCurrency(stash, 'K', fee);
  st.listings.push({ id: `fl${now}${item.uid}`, item, price, listedAt: now });
  st.mult[item.id] = Math.max(FLEA_CFG.minMult, (st.mult[item.id] ?? 1) - FLEA_CFG.saturationStep);
  return { ok: true };
}

export function buyFleaOffer(reg: ItemRegistry, st: FleaState, stash: GridState, offer: FleaOffer, count: number, playerLevel: number): FleaResult {
  if (!fleaOpen(playerLevel)) return { ok: false, reason: fleaLockedReason() };
  const n = Math.min(count, offer.count);
  const def = reg.get(offer.defId);
  const cost = offer.price * n;
  if (countCurrency(stash, 'K') < cost) return { ok: false, reason: 'Недостаточно денег' };
  const created: ItemInstance[] = [];
  let left = n;
  while (left > 0) {
    const c = Math.min(left, def.stack);
    created.push(createItem(reg, offer.defId, { count: c, fir: true, examined: true, withDefaults: !!def.weapon }));
    left -= c;
  }
  const trial: GridState = JSON.parse(JSON.stringify(stash));
  for (const it of created) if (!autoPlace(reg, [{ grid: trial, owner: null }], JSON.parse(JSON.stringify(it)))) return { ok: false, reason: 'Нет места в тайнике' };
  spendCurrency(stash, 'K', cost);
  for (const it of created) placeFresh(reg, stash, it);
  offer.count -= n;
  if (offer.count <= 0) st.offers.splice(st.offers.indexOf(offer), 1);
  return { ok: true };
}

/** Забрать выручку и снятые лоты. */
export function collectFlea(reg: ItemRegistry, st: FleaState, stash: GridState): { money: number; items: number } {
  let money = 0;
  if (st.income > 0) {
    const rest = addCurrency(reg, stash, 'K', st.income);
    money = st.income - rest;
    st.income = rest;
  }
  let n = 0;
  st.returned = st.returned.filter((it) => {
    if (autoPlace(reg, [{ grid: stash, owner: null }], it)) {
      n++;
      return false;
    }
    return true;
  });
  return { money, items: n };
}

export function cancelListing(st: FleaState, id: string): ItemInstance | null {
  const i = st.listings.findIndex((l) => l.id === id);
  if (i < 0) return null;
  const [l] = st.listings.splice(i, 1);
  return l.item;
}
