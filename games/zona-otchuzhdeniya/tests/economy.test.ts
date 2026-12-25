import { describe, expect, it } from 'vitest';
import { items } from '../src/config/GameData';
import { Rng } from '../src/core/Rng';
import { createItem } from '../src/systems/inventory/Item';
import { autoPlace } from '../src/systems/inventory/Equipment';
import { addCurrency, countCurrency, spendCurrency } from '../src/systems/economy/Currency';
import {
  TRADERS_CFG,
  buyOffer,
  createTradersState,
  listOffers,
  loyaltyLevel,
  restockIfNeeded,
  sellPrice,
  traderDef,
  repairCost,
  repairItem,
} from '../src/systems/economy/Traders';
import { collectReady, createInsuranceState, markInsured, processLoss, returnChance } from '../src/systems/economy/Insurance';
import { FLEA_CFG, buyFleaOffer, createFleaState, listItem, listingFee, marketPrice, tickFlea } from '../src/systems/economy/FleaMarket';
import { dailyOrders, dateKey, fulfillOrder, ordersState, openOrders, orderReward, countForOrder } from '../src/systems/economy/DailyOrders';
import type { GridState } from '../src/systems/inventory/Item';

const db = items();
const stashWith = (money: number): GridState => {
  const g: GridState = { w: 10, h: 40, items: [] };
  addCurrency(db, g, 'K', money);
  return g;
};

describe('Валюта', () => {
  it('деньги — стаки предметов; списание и начисление', () => {
    const g = stashWith(700000);
    expect(countCurrency(g, 'K')).toBe(700000);
    expect(g.items.length).toBe(2); // стак 500000 + 200000
    expect(spendCurrency(g, 'K', 650000)).toBe(true);
    expect(countCurrency(g, 'K')).toBe(50000);
    expect(spendCurrency(g, 'K', 60000)).toBe(false);
  });
});

describe('Торговцы', () => {
  it('лояльность растёт с уровнем, тратами и репутацией и открывает товары', () => {
    const def = traderDef('gunsmith');
    const st = createTradersState().gunsmith;
    expect(loyaltyLevel(def, st, 1)).toBe(1);
    const locked = listOffers(db, def, st, 1, new Set()).find((o) => o.offer.item === 'w_ak545');
    expect(locked?.locked).toBeTruthy();
    st.spent = 400000;
    st.rep = 0.25;
    expect(loyaltyLevel(def, st, 6)).toBe(2);
    const open = listOffers(db, def, st, 6, new Set()).find((o) => o.offer.item === 'w_ak545');
    expect(open?.locked).toBeNull();
  });
  it('покупка списывает деньги, кладёт товар и уменьшает запас; бартер требует предметы', () => {
    const def = traderDef('doctor');
    const st = createTradersState().doctor;
    restockIfNeeded(db, def, st, 1000, new Rng(1));
    const stash = stashWith(100000);
    const offer = def.assortment.find((o) => o.item === 'med_ai3')!;
    const before = st.stock[`${offer.item}@${offer.level}`];
    const r = buyOffer(db, def, st, 1, new Set(), stash, offer, 2);
    expect(r.ok).toBe(true);
    expect(countCurrency(stash, 'K')).toBeLessThan(100000);
    expect(stash.items.some((p) => p.item.id === 'med_ai3')).toBe(true);
    expect(st.stock[`${offer.item}@${offer.level}`]).toBe(before - 2);
    expect(st.spent).toBeGreaterThan(0);
  });
  it('Барыга платит за хлам больше, изношенная броня дешевле', () => {
    const fence = traderDef('fence');
    const qm = traderDef('quartermaster');
    const st = createTradersState();
    const soap = createItem(db, 'b_soap');
    expect(sellPrice(db, qm, st.quartermaster, 1, soap)).toBeNull();
    const fenceSoap = sellPrice(db, fence, st.fence, 1, soap)!;
    expect(fenceSoap).toBeGreaterThan(db.get('b_soap').price * 0.5);
    const vestNew = createItem(db, 'ar_strazh3');
    const vestWorn = createItem(db, 'ar_strazh3', { durFrac: 0.3 });
    expect(sellPrice(db, qm, st.quartermaster, 1, vestWorn)!).toBeLessThan(sellPrice(db, qm, st.quartermaster, 1, vestNew)!);
  });
  it('ремонт восстанавливает прочность и снижает максимум', () => {
    const vest = createItem(db, 'ar_korund4', { durFrac: 0.4 });
    expect(repairCost(db, vest)).toBeGreaterThan(0);
    repairItem(db, vest, { ceramic: { repairLoss: 0.1 } });
    expect(vest.dur).toBe(vest.maxDur);
    expect(vest.maxDur!).toBeLessThan(55);
  });
  it('все товары ссылаются на существующие предметы', () => {
    for (const t of TRADERS_CFG.traders) for (const o of t.assortment) expect(db.has(o.item)).toBe(true);
  });
});

describe('Страховка', () => {
  it('застрахованное может вернуться, содержимое незастрахованного рюкзака — нет', () => {
    const ak = createItem(db, 'w_ak545', { withDefaults: true });
    markInsured(ak, 'radioman');
    const bp = createItem(db, 'bp_assault');
    markInsured(bp, 'quartermaster');
    autoPlace(db, [{ grid: bp.grids![0], owner: bp }], createItem(db, 'v_goldbar'));
    const vest = createItem(db, 'ar_soft2'); // не застрахован
    const st = createInsuranceState();
    // Много попыток — чтобы проверить и шанс, и содержимое
    let akBack = 0;
    for (let i = 0; i < 50; i++) {
      const s2 = createInsuranceState();
      processLoss(db, s2, [JSON.parse(JSON.stringify(ak))], 10, new Rng(i), 0);
      if (s2.pending.length) akBack++;
    }
    expect(akBack).toBeGreaterThan(20);
    const claims = processLoss(db, st, [bp, vest], 5, new Rng(3), 0);
    const all = claims.flatMap((c) => c.items);
    expect(all.some((i) => i.id === 'ar_soft2')).toBe(false);
    const returnedBp = all.find((i) => i.id === 'bp_assault');
    if (returnedBp) expect(returnedBp.grids![0].items.length).toBe(0);
  });
  it('шанс возврата падает с ценностью и длительностью рейда', () => {
    const cheap = createItem(db, 'ar_soft2');
    const pricey = createItem(db, 'ar_bastion6');
    expect(returnChance(db, pricey, 10)).toBeLessThan(returnChance(db, cheap, 10));
    expect(returnChance(db, cheap, 40)).toBeLessThan(returnChance(db, cheap, 5));
  });
  it('возврат приходит в тайник после срока', () => {
    const st = createInsuranceState();
    const helm = createItem(db, 'hm_kiver3');
    markInsured(helm, 'radioman');
    for (let seed = 0; seed < 20 && !st.pending.length; seed++) processLoss(db, st, [helm], 1, new Rng(seed), 0);
    expect(st.pending.length).toBe(1);
    const stash: GridState = { w: 10, h: 10, items: [] };
    expect(collectReady(db, st, stash, 1)).toBe(0);
    expect(collectReady(db, st, stash, 10 * 3600 * 1000)).toBe(1);
    expect(stash.items[0].item.id).toBe('hm_kiver3');
  });
});

describe('Барахолка', () => {
  it('выставлять можно только FIR, с комиссией; дешёвый лот продаётся быстро', () => {
    const fl = createFleaState();
    tickFlea(db, fl, 1, new Rng(1));
    const stash = stashWith(100000);
    const nonFir = createItem(db, 'v_watch');
    expect(listItem(db, fl, stash, nonFir, 1000, 1, 10).ok).toBe(false);
    const fir = createItem(db, 'v_watch', { fir: true });
    const market = marketPrice(db, fl, 'v_watch');
    expect(listItem(db, fl, stash, fir, Math.round(market * 0.6), 1, 10).ok).toBe(true);
    expect(countCurrency(stash, 'K')).toBeLessThan(100000);
    // 2 часа симуляции
    tickFlea(db, fl, 1 + 2 * 3600 * 1000, new Rng(2));
    expect(fl.listings.length).toBe(0);
    expect(fl.income).toBeGreaterThan(0);
  });
});

describe('Профиль торговцев', () => {
  it('профильные товары — от 85% цены на 1 уровне и до 100% на 4, остальное как раньше', () => {
    const st = createTradersState();
    const gs = traderDef('gunsmith');
    const rifle = createItem(db, 'w_ak545');
    const base = db.get('w_ak545').price;
    expect(sellPrice(db, gs, st.gunsmith, 1, rifle)!).toBe(Math.round(base * 0.85));
    st.gunsmith.spent = 1e9;
    st.gunsmith.rep = 1;
    expect(loyaltyLevel(gs, st.gunsmith, 99)).toBe(4);
    expect(sellPrice(db, gs, st.gunsmith, 99, rifle)!).toBe(base);
    // патроны у Кузнеца — не профиль: прежняя ставка лояльности
    const ammo = createItem(db, 'a_545_ps', { count: 10 });
    expect(sellPrice(db, gs, st.gunsmith, 99, ammo)!).toBe(Math.round(db.get('a_545_ps').price * 10 * 0.6));
    // режим по-прежнему множит выплату
    expect(sellPrice(db, gs, st.gunsmith, 99, rifle, 1.3)!).toBe(Math.round(base * 1.3));
    // ценности — ничей профиль
    for (const t of TRADERS_CFG.traders) {
      const sp = t.buys.specialty;
      expect(sp?.tags.includes('valuables') ?? false).toBe(false);
    }
    const fence = traderDef('fence');
    const soap = createItem(db, 'b_soap');
    expect(sellPrice(db, fence, st.fence, 1, soap)!).toBeGreaterThanOrEqual(Math.round(db.get('b_soap').price * 0.85));
  });
  it('выданные предметы по-прежнему не продаются', () => {
    const st = createTradersState();
    const it = createItem(db, 'w_ak545');
    it.issued = true;
    expect(sellPrice(db, traderDef('gunsmith'), st.gunsmith, 1, it)).toBeNull();
  });
});

describe('Заказы дня', () => {
  it('детерминированы по дате, 2–3 на торговца, меняются на следующий день', () => {
    for (const t of TRADERS_CFG.traders) {
      const a = dailyOrders(db, t, '2026-03-01');
      expect(a.length).toBeGreaterThanOrEqual(2);
      expect(a.length).toBeLessThanOrEqual(3);
      expect(dailyOrders(db, t, '2026-03-01')).toEqual(a);
      for (const o of a) {
        expect(o.count).toBeGreaterThanOrEqual(1);
        expect(o.count).toBeLessThanOrEqual(3);
        expect(o.unit).toBeGreaterThanOrEqual(Math.floor(db.get(o.item).price * 1.2));
        expect(o.unit).toBeLessThanOrEqual(Math.ceil(db.get(o.item).price * 1.5));
        expect(db.get(o.item).rarity).toBeLessThanOrEqual(4);
      }
    }
    const d = traderDef('doctor');
    const days = new Set(['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04'].map((k) => JSON.stringify(dailyOrders(db, d, k))));
    expect(days.size).toBeGreaterThan(1);
    expect(dateKey(new Date(2026, 2, 5, 23, 59).getTime())).toBe('2026-03-05');
  });
  it('сдача платит 1,2–1,5× с бонусом режима, помечает заказ и сбрасывается на новую дату', () => {
    const def = traderDef('doctor');
    const ext: Record<string, unknown> = {};
    const key = '2026-03-01';
    const st = ordersState(ext, key);
    const o = dailyOrders(db, def, key)[0];
    const stash = stashWith(0);
    expect(fulfillOrder(db, st, def, o, stash).ok).toBe(false);
    expect(openOrders(db, def, st)).toBe(dailyOrders(db, def, key).length);
    const d = db.get(o.item);
    for (let left = o.count; left > 0; ) {
      const c = Math.min(left, d.stack);
      expect(autoPlace(db, [{ grid: stash, owner: null }], createItem(db, o.item, { count: c }))).toBe(true);
      left -= c;
    }
    expect(countForOrder(db, stash, o.item)).toBe(o.count);
    const r = fulfillOrder(db, st, def, o, stash, 1.3);
    expect(r.ok).toBe(true);
    expect(countCurrency(stash, 'K')).toBe(orderReward(o, 1.3));
    const ratio = countCurrency(stash, 'K') / (d.price * o.count * 1.3);
    expect(ratio).toBeGreaterThanOrEqual(1.19);
    expect(ratio).toBeLessThanOrEqual(1.51);
    expect(countForOrder(db, stash, o.item)).toBe(0);
    expect(fulfillOrder(db, st, def, o, stash).ok).toBe(false);
    expect(openOrders(db, def, st)).toBe(dailyOrders(db, def, key).length - 1);
    // новый день — выполнение обнуляется
    const next = ordersState(ext, '2026-03-02');
    expect(next.done).toEqual({});
  });
  it('выданные предметы в заказ не принимаются', () => {
    const def = traderDef('doctor');
    const st = ordersState({}, '2026-03-01');
    const o = dailyOrders(db, def, '2026-03-01')[0];
    const stash = stashWith(0);
    const it = createItem(db, o.item, { count: Math.min(o.count, db.get(o.item).stack) });
    it.issued = true;
    autoPlace(db, [{ grid: stash, owner: null }], it);
    expect(countForOrder(db, stash, o.item)).toBe(0);
    expect(fulfillOrder(db, st, def, o, stash).ok).toBe(false);
  });
});

describe('Барахолка: дороже и закрыта до уровня', () => {
  it('комиссия по новой базовой ставке; выставление насыщает рынок; ниже minLevel нельзя', () => {
    expect(FLEA_CFG.baseFee).toBe(0.08);
    expect(FLEA_CFG.minLevel).toBe(10);
    const fl = createFleaState();
    tickFlea(db, fl, 1, new Rng(1));
    const stash = stashWith(100000);
    const fir = createItem(db, 'v_watch', { fir: true });
    const market = marketPrice(db, fl, 'v_watch');
    expect(listingFee(db, fl, fir, market)).toBe(Math.round(market * 0.08));
    expect(listItem(db, fl, stash, fir, market, 1, FLEA_CFG.minLevel - 1).ok).toBe(false);
    expect(fl.listings.length).toBe(0);
    fl.mult.v_watch = 1;
    expect(listItem(db, fl, stash, fir, market, 1, FLEA_CFG.minLevel).ok).toBe(true);
    expect(fl.mult.v_watch).toBeCloseTo(1 - FLEA_CFG.saturationStep, 6);
    expect(marketPrice(db, fl, 'v_watch')).toBeLessThan(market);
    // пол — minMult
    fl.mult.v_watch = FLEA_CFG.minMult;
    listItem(db, fl, stash, createItem(db, 'v_watch', { fir: true }), market, 1, 10);
    expect(fl.mult.v_watch).toBe(FLEA_CFG.minMult);
    // покупка тоже закрыта
    const offer = { id: 'o1', defId: 'f_water', price: 10, count: 1, seller: 'x' };
    fl.offers = [offer];
    expect(buyFleaOffer(db, fl, stash, offer, 1, 9).ok).toBe(false);
    expect(buyFleaOffer(db, fl, stash, offer, 1, 10).ok).toBe(true);
  });
});

describe('Состояния подсистем убежища', () => {
  it('выручку барахолки нельзя забрать дважды (обновление убежища не подменяет состояние копией)', async () => {
    const { createBlankProfile } = await import('../src/systems/profile/Profile');
    const { fleaOf, hubTick, tradersOf, hideoutOf } = await import('../src/systems/profile/HubSystems');
    const { collectFlea } = await import('../src/systems/economy/FleaMarket');
    const { countCurrency: count } = await import('../src/systems/economy/Currency');
    const p = createBlankProfile('Тест', 'hardcore');
    const st = fleaOf(p);
    st.income = 50000;
    hubTick(p); // страница держит st, а обновление прошло
    expect(fleaOf(p)).toBe(st);
    expect(tradersOf(p)).toBe(tradersOf(p));
    expect(hideoutOf(p)).toBe(hideoutOf(p));
    const before = count(p.stash, 'K');
    collectFlea(items(), st, p.stash);
    collectFlea(items(), fleaOf(p), p.stash);
    expect(count(p.stash, 'K') - before).toBe(50000);
  });
});

describe('Трофейщик', () => {
  it('появляется только после убийства Бена; продаёт G36, MP5 и AA-12', async () => {
    const { createBlankProfile } = await import('../src/systems/profile/Profile');
    const { availableTraders } = await import('../src/systems/profile/HubSystems');
    const p = createBlankProfile('Тест', 'hardcore');
    expect(availableTraders(p).some((t) => t.id === 'trophy')).toBe(false);
    p.ext.bossKills = { boss_ben: 1 };
    const tr = availableTraders(p).find((t) => t.id === 'trophy');
    expect(tr).toBeTruthy();
    const sold = tr!.assortment.map((a) => a.item);
    for (const id of ['w_g36', 'w_mp5', 'w_aa12']) expect(sold).toContain(id);
  });
});
