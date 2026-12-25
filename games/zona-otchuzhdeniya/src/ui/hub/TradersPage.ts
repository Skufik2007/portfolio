/** Вкладка «Торговцы»: покупка/продажа/бартер, лояльность, услуги (страховка, ремонт, обмен, лечение), задания. */
import { Balance, items } from '../../config/GameData';
import { G } from '../../core/GameState';
import { now, formatDuration } from '../../core/Clock';
import { t } from '../../i18n';
import { h, fmtMoney } from '../dom';
import { notify } from '../Notifications';
import { iconUrl } from '../inventory/ItemIcons';
import { attachItemTooltip, attachSampleTooltip, itemInfoEl } from '../inventory/InventoryView';
import { allItems } from '../../systems/inventory/Equipment';
import { removeFromGrid } from '../../systems/inventory/Grid';
import { forEachNested, type ItemInstance } from '../../systems/inventory/Item';
import { countCurrency, spendCurrency } from '../../systems/economy/Currency';
import {
  TRADERS_CFG,
  buyOffer,
  exchange,
  isInsurable,
  listOffers,
  loyaltyInfo,
  loyaltyLevel,
  repairCost,
  repairItem,
  sellItem,
  isSpecialty,
  sellPrice,
  type TraderDef,
} from '../../systems/economy/Traders';
import { countForOrder, dailyOrders, dateKey, fulfillOrder, isOrderDone, msToNextDay, openOrders, orderReward, ordersState } from '../../systems/economy/DailyOrders';
import { insurePrice, markInsured } from '../../systems/economy/Insurance';
import { QUESTS, completedSet, questStatus } from '../../systems/progression/Quests';
import { questCard } from './QuestCard';
import { modeOf } from '../../systems/profile/GameMode';
import { profileHealth } from '../../systems/profile/ProfileExt';
import { availableTraders, questsOf, tradersOf } from '../../systems/profile/HubSystems';
import { fullHeal } from '../../systems/health/BodyParts';
import { doctorCost } from './CharacterPage';
import type { HubContext, HubPage } from './HubPage';

type Tab = 'buy' | 'sell' | 'orders' | 'services' | 'quests';

/** ЧЧ:ММ до обновления заказов. */
function hhmm(ms: number): string {
  const m = Math.max(0, Math.ceil(ms / 60000));
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export class TradersPage implements HubPage {
  /** Открыть торговца и вкладку при следующей отрисовке (переход со вкладки «Задания»). */
  static pending: { trader: string; tab: Tab } | null = null;
  id = 'traders';
  title = t('hub.traders');
  private selected = 'doctor';
  private tab: Tab = 'buy';
  private root: HTMLElement | null = null;
  private ctx: HubContext | null = null;

  render(root: HTMLElement, ctx: HubContext): void {
    const p = G.profile;
    if (!p) return;
    this.root = root;
    this.ctx = ctx;
    if (TradersPage.pending) {
      this.selected = TradersPage.pending.trader;
      this.tab = TradersPage.pending.tab;
      TradersPage.pending = null;
    }
    const tr = tradersOf(p);
    const list = availableTraders(p);
    const cards = list.map((d) => {
      const st = tr[d.id];
      const ll = loyaltyLevel(d, st, p.level);
      const ready = QUESTS.filter((q) => q.trader === d.id && questStatus(q, questsOf(p), p.level) === 'ready').length;
      const orders = openOrders(items(), d, ordersState(p.ext, dateKey(now())));
      const avail = QUESTS.filter((q) => q.trader === d.id && questStatus(q, questsOf(p), p.level) === 'available').length;
      return h(
        'div',
        { class: `card trader-card ${d.id === this.selected ? 'sel' : ''}`, dataset: { trader: d.id }, onclick: () => ((this.selected = d.id), this.rerender()) },
        h('div', { class: 'trader-portrait' }, d.portrait),
        h('b', null, d.name),
        h('div', { class: 'small dim' }, `Лояльность ${ll} · реп. ${st.rep.toFixed(2)}`),
        orders ? h('div', { class: 'small', style: 'color:var(--accent)' }, `Заказы: ${orders}`) : null,
        ready ? h('div', { class: 'small good' }, `Можно сдать: ${ready}`) : avail ? h('div', { class: 'small', style: 'color:var(--quest)' }, `Новые задания: ${avail}`) : null,
      );
    });
    const def = list.find((d) => d.id === this.selected) ?? list[0];
    const tabs: Array<[Tab, string]> = [
      ['buy', 'Купить'],
      ['sell', 'Продать'],
      ['orders', 'Заказы дня'],
      ['services', 'Услуги'],
      ['quests', 'Задания'],
    ];
    const body = h('div', { class: 'col gap' });
    switch (this.tab) {
      case 'buy':
        body.appendChild(this.buyTab(def));
        break;
      case 'sell':
        body.appendChild(this.sellTab(def));
        break;
      case 'orders':
        body.appendChild(this.ordersTab(def));
        break;
      case 'services':
        body.appendChild(this.servicesTab(def));
        break;
      case 'quests':
        body.appendChild(this.questsTab(def));
        break;
    }
    const st = tr[def.id];
    const ll = loyaltyLevel(def, st, p.level);
    const nextReq = def.loyalty[ll];
    root.appendChild(
      h(
        'div',
        { class: 'col gap' },
        h('div', { class: 'row gap wrap' }, ...cards),
        h(
          'div',
          { class: 'card' },
          h('h2', null, `${def.portrait} ${def.fullName}`),
          h('div', { class: 'small dim' }, def.desc),
          def.buys.specialty ? h('div', { class: 'small', style: 'margin-top:4px' }, h('b', null, 'Профиль: '), `${def.buys.specialty.label} — платит ${Math.round(def.buys.specialty.sellMult[0] * 100)}–${Math.round(def.buys.specialty.sellMult[def.buys.specialty.sellMult.length - 1] * 100)}% цены (растёт с лояльностью)`) : null,
          h(
            'div',
            { class: 'small', style: 'margin-top:6px' },
            `Уровень лояльности: ${ll}. Потрачено: ${fmtMoney(st.spent)}. Репутация: ${st.rep.toFixed(2)}.`,
            nextReq ? ` Для уровня ${ll + 1}: ур. игрока ${nextReq.level}, потрачено ${fmtMoney(nextReq.spent)}, репутация ${nextReq.rep}.` : ' Максимальный уровень.',
            st.restockAt ? ` Обновление ассортимента через ${formatDuration(st.restockAt - now())}.` : '',
          ),
          h('div', { class: 'row gap', style: 'margin-top:8px' }, ...tabs.map(([id, label]) => h('button', { class: `btn small ${this.tab === id ? 'primary' : ''}`, dataset: { ttab: id }, onclick: () => ((this.tab = id), this.rerender()) }, label))),
        ),
        body,
      ),
    );
  }

  private rerender(): void {
    if (!this.root || !this.ctx) return;
    this.root.innerHTML = '';
    this.ctx.refresh();
  }

  private buyTab(def: TraderDef): HTMLElement {
    const p = G.profile!;
    const st = tradersOf(p)[def.id];
    const done = completedSet(questsOf(p));
    const offers = listOffers(items(), def, st, p.level, done);
    const money = countCurrency(p.stash, 'K');
    const rows = offers.map((o) => {
      const qty = h('input', { type: 'number', value: '1', min: '1', max: String(Math.max(1, o.left)), style: 'width:60px' }) as HTMLInputElement;
      const priceText = o.offer.barter ? o.offer.barter.map((b) => `${items().get(b.id).short} ×${b.count}`).join(' + ') : fmtMoney(o.price);
      // Наведение на картинку или название — карточка с характеристиками товара
      const icon = h('img', { src: iconUrl(o.def), style: 'width:48px;height:32px;object-fit:contain' });
      const name = h('span', { class: 'grow' }, o.def.name, h('span', { class: 'dim small' }, ` · ур. ${o.offer.level}`));
      attachSampleTooltip(icon, o.def.id);
      attachSampleTooltip(name, o.def.id);
      return h(
        'div',
        { class: 'list-row', style: o.locked ? 'opacity:0.45' : '' },
        icon,
        name,
        h('span', { class: 'mono small', style: 'min-width:160px;text-align:right' }, priceText),
        h('span', { class: 'dim small', style: 'width:70px;text-align:right' }, o.locked ? '' : `в нал.: ${o.left}`),
        o.locked ? h('span', { class: 'small dim', style: 'width:220px' }, o.locked) : h('span', { class: 'row gap', style: 'width:220px' }, o.def.stack > 1 || o.left > 1 ? qty : null, h('button', { class: 'btn small', disabled: o.left <= 0, onclick: () => this.buy(def, o.offer, Math.max(1, Number(qty.value) || 1)) }, 'Купить')),
      );
    });
    return h('div', { class: 'card col' }, h('div', { class: 'small dim' }, `Денег в тайнике: ${fmtMoney(money)}`), ...rows);
  }

  private buy(def: TraderDef, offer: import('../../systems/economy/Traders').OfferDef, n: number): void {
    const p = G.profile!;
    const r = buyOffer(items(), def, tradersOf(p)[def.id], p.level, completedSet(questsOf(p)), p.stash, offer, n);
    if (!r.ok) notify(r.reason ?? 'Не удалось', 'bad');
    else notify(`Куплено: ${items().get(offer.item).name} ×${n}`, 'good');
    G.saveProfile();
    this.rerender();
  }

  private sellTab(def: TraderDef): HTMLElement {
    const p = G.profile!;
    const st = tradersOf(p)[def.id];
    const db = items();
    const rows: HTMLElement[] = [];
    for (const pl of p.stash.items) {
      const it = pl.item;
      const price = sellPrice(db, def, st, p.level, it, modeOf(p.difficulty).moneyMult);
      if (price === null) continue;
      const known = it.examined !== false || p.examined.includes(it.id);
      const special = isSpecialty(def, db.get(it.id));
      const icon = h('img', { src: iconUrl(db.get(it.id)), style: 'width:48px;height:32px;object-fit:contain' });
      const name = h('span', { class: 'grow' }, known ? db.get(it.id).name : t('inv.unknown'), it.count > 1 ? ` ×${it.count}` : '', it.fir ? h('span', { class: 'good small' }, ' FIR') : null, special ? h('span', { class: 'small', style: 'color:var(--accent)', title: 'Профильный товар: торговец платит по повышенной ставке' }, ' профиль') : null);
      for (const el of [icon, name]) attachItemTooltip(el, () => itemInfoEl(it, { known, inRaid: false }));
      rows.push(
        h(
          'div',
          { class: 'list-row' },
          icon,
          name,
          h('span', { class: 'mono small' }, fmtMoney(price)),
          h(
            'button',
            {
              class: 'btn small',
              onclick: () => {
                removeFromGrid(p.stash, it);
                const r = sellItem(db, def, st, p.level, p.stash, it, modeOf(p.difficulty).moneyMult);
                if (!r.ok) {
                  p.stash.items.push(pl);
                  notify(r.reason ?? 'Не удалось', 'bad');
                } else notify(`Продано за ${fmtMoney(price)}`, 'good');
                G.saveProfile();
                this.rerender();
              },
            },
            t('inv.sell'),
          ),
        ),
      );
    }
    return h('div', { class: 'card col' }, h('div', { class: 'small dim' }, 'Торговец скупает только предметы из тайника (контейнеры — пустыми). За товары его профиля (метка «профиль») торговец платит больше. Ценности и редкое выгоднее продавать на барахолке (с 10 уровня, с комиссией).'), ...(rows.length ? rows : [h('div', { class: 'dim' }, 'Нечего продать этому торговцу')]));
  }

  private ordersTab(def: TraderDef): HTMLElement {
    const p = G.profile!;
    const db = items();
    const t0 = now();
    const key = dateKey(t0);
    const st = ordersState(p.ext, key);
    const mode = modeOf(p.difficulty);
    const list = dailyOrders(db, def, key);
    const rows = list.map((o) => {
      const d = db.get(o.item);
      const done = isOrderDone(st, def.id, o);
      const have = countForOrder(db, p.stash, o.item);
      const icon = h('img', { src: iconUrl(d), style: 'width:48px;height:32px;object-fit:contain' });
      const name = h('span', { class: 'grow' }, d.name, h('span', { class: 'dim small' }, ` · нужно ${o.count}, есть ${have}`));
      attachSampleTooltip(icon, d.id);
      attachSampleTooltip(name, d.id);
      return h(
        'div',
        { class: 'list-row', style: done ? 'opacity:0.45' : '' },
        icon,
        name,
        h('span', { class: 'mono small' }, fmtMoney(orderReward(o, mode.moneyMult))),
        done
          ? h('span', { class: 'small good', style: 'width:90px;text-align:right' }, 'выполнено')
          : h(
              'button',
              {
                class: 'btn small',
                disabled: have < o.count,
                onclick: () => {
                  const r = fulfillOrder(db, st, def, o, p.stash, mode.moneyMult);
                  if (!r.ok) notify(r.reason ?? 'Не удалось', 'bad');
                  else notify(`Заказ сдан: ${d.name} ×${o.count} — ${fmtMoney(r.reward ?? 0)}`, 'good');
                  G.saveProfile();
                  this.rerender();
                },
              },
              'Сдать',
            ),
      );
    });
    return h(
      'div',
      { class: 'card col' },
      h('div', { class: 'small dim' }, `Заказы дня обновятся через ${hhmm(msToNextDay(t0))}. Платят в 1,2–1,5 раза выше базовой цены; сдавать можно целые предметы из тайника (не выданные, FIR не нужен).`),
      ...(rows.length ? rows : [h('div', { class: 'dim' }, 'Сегодня заказов нет')]),
    );
  }

  private servicesTab(def: TraderDef): HTMLElement {
    const p = G.profile!;
    const db = items();
    const box = h('div', { class: 'col gap' });
    // Страховка
    if (def.insurance) {
      const cands: ItemInstance[] = [];
      for (const it of Object.values(p.equipment.slots)) if (it) forEachNested(it, (x) => isInsurable(db, x) && !x.insured && cands.push(x));
      for (const pl of p.stash.items) if (isInsurable(db, pl.item) && !pl.item.insured) cands.push(pl.item);
      const equipped = allItems(p.equipment).filter((x) => isInsurable(db, x) && !x.insured && Object.values(p.equipment.slots).includes(x));
      const totalEq = equipped.reduce((s, x) => s + insurePrice(db, x, def.id), 0);
      box.appendChild(
        h(
          'div',
          { class: 'card col' },
          h('h3', null, `Страховка (${Math.round(def.insurance.priceMult * 100)}% стоимости, возврат через ~${Math.round((def.insurance.returnGameHours * 60) / TRADERS_CFG.insurance.gameTimeMult)} мин реального времени)`),
          h('div', { class: 'small dim' }, 'Застрахованная вещь при гибели может вернуться, если её не «подобрали». Содержимое контейнеров возвращается, только если застраховано само.'),
          equipped.length
            ? h(
                'button',
                {
                  class: 'btn small primary',
                  style: 'align-self:flex-start;margin:6px 0',
                  onclick: () => {
                    if (!spendCurrency(p.stash, 'K', totalEq)) return notify('Недостаточно денег', 'bad');
                    for (const it of equipped) markInsured(it, def.id);
                    notify('Снаряжение застраховано', 'good');
                    this.rerender();
                  },
                },
                `${t('hub.insureAll')} — ${fmtMoney(totalEq)}`,
              )
            : null,
          ...cands.slice(0, 40).map((it) => {
            const price = insurePrice(db, it, def.id);
            return h(
              'div',
              { class: 'list-row' },
              h('span', { class: 'grow' }, db.get(it.id).name),
              h('span', { class: 'mono small' }, fmtMoney(price)),
              h(
                'button',
                {
                  class: 'btn small',
                  onclick: () => {
                    if (!spendCurrency(p.stash, 'K', price)) return notify('Недостаточно денег', 'bad');
                    markInsured(it, def.id);
                    this.rerender();
                  },
                },
                t('inv.insure'),
              ),
            );
          }),
        ),
      );
    }
    // Ремонт
    const repairKind = def.services.includes('repairWeapon') ? 'weapon' : def.services.includes('repairArmor') ? 'armor' : null;
    if (repairKind) {
      const all: ItemInstance[] = [...allItems(p.equipment)];
      for (const pl of p.stash.items) forEachNested(pl.item, (x) => all.push(x));
      const worn = all.filter((it) => {
        const d = db.get(it.id);
        const ok = repairKind === 'weapon' ? !!d.weapon : !!d.armor;
        return ok && (it.dur ?? 0) < (it.maxDur ?? 0) - 0.05;
      });
      box.appendChild(
        h(
          'div',
          { class: 'card col' },
          h('h3', null, repairKind === 'weapon' ? 'Ремонт оружия' : 'Ремонт брони'),
          h('div', { class: 'small dim' }, 'Ремонт восстанавливает прочность, но немного снижает её максимум (зависит от материала).'),
          ...(worn.length
            ? worn.map((it) => {
                const cost = repairCost(db, it);
                return h(
                  'div',
                  { class: 'list-row' },
                  h('span', { class: 'grow' }, `${db.get(it.id).name} — ${Math.round(it.dur ?? 0)}/${it.maxDur}`),
                  h('span', { class: 'mono small' }, fmtMoney(cost)),
                  h(
                    'button',
                    {
                      class: 'btn small',
                      onclick: () => {
                        if (!spendCurrency(p.stash, 'K', cost)) return notify('Недостаточно денег', 'bad');
                        repairItem(db, it, Balance.armorMaterials);
                        tradersOf(p)[def.id].spent += cost;
                        this.rerender();
                      },
                    },
                    'Починить',
                  ),
                );
              })
            : [h('div', { class: 'dim small' }, 'Нечего чинить')]),
        ),
      );
    }
    // Обмен валюты
    if (def.exchange) {
      const amount = h('input', { type: 'number', value: '100', min: '1', style: 'width:90px' }) as HTMLInputElement;
      const rows = Object.entries(def.exchange).map(([cur, rate]) =>
        h(
          'div',
          { class: 'list-row' },
          h('span', { class: 'grow' }, `${cur}: купить по ${rate.buy} К, продать по ${rate.sell} К. В тайнике: ${countCurrency(p.stash, cur)}`),
          h('button', { class: 'btn small', onclick: () => this.doExchange(def, cur, Number(amount.value), true) }, 'Купить'),
          h('button', { class: 'btn small', onclick: () => this.doExchange(def, cur, Number(amount.value), false) }, 'Продать'),
        ),
      );
      box.appendChild(h('div', { class: 'card col' }, h('h3', null, 'Обмен валюты'), h('div', { class: 'row gap small' }, 'Количество:', amount), ...rows));
    }
    // Лечение
    if (def.services.includes('heal')) {
      const hs = profileHealth(p);
      const cost = doctorCost(hs);
      box.appendChild(
        h(
          'div',
          { class: 'card col gap' },
          h('h3', null, t('hub.healAtDoctor')),
          cost > 0
            ? h(
                'button',
                {
                  class: 'btn small',
                  style: 'align-self:flex-start',
                  onclick: () => {
                    if (!spendCurrency(p.stash, 'K', cost)) return notify('Недостаточно денег', 'bad');
                    fullHeal(hs);
                    hs.energy = Math.max(hs.energy, 80);
                    hs.hydration = Math.max(hs.hydration, 80);
                    notify(t('hub.healed'), 'good');
                    this.rerender();
                  },
                },
                t('hub.healCost', { cost: fmtMoney(cost) }),
              )
            : h('div', { class: 'dim small' }, 'Вы здоровы'),
        ),
      );
    }
    if (!box.children.length) box.appendChild(h('div', { class: 'dim' }, 'У этого торговца нет услуг'));
    return box;
  }

  private doExchange(def: TraderDef, cur: string, amount: number, buy: boolean): void {
    const p = G.profile!;
    const r = exchange(items(), def, p.stash, cur, Math.floor(amount), buy);
    if (!r.ok) notify(r.reason ?? 'Не удалось', 'bad');
    this.rerender();
  }

  private questsTab(def: TraderDef): HTMLElement {
    const p = G.profile!;
    const st = questsOf(p);
    // сюжет — сверху; дальше: можно сдать, выполняются, доступны, недоступны, выполнены
    const order: Record<string, number> = { ready: 0, active: 1, available: 2, locked: 3, completed: 4 };
    const list = QUESTS.filter((q) => q.trader === def.id).sort((a, b) => Number(!!b.main) - Number(!!a.main) || order[questStatus(a, st, p.level)] - order[questStatus(b, st, p.level)]);
    const box = h('div', { class: 'col gap' });
    for (const q of list) box.appendChild(questCard(q, { rerender: () => this.rerender() }));
    void loyaltyInfo;
    return box;
  }
}
