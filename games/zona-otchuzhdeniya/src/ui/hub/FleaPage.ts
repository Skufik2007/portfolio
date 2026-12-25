/** Вкладка «Барахолка»: оффлайн-рынок с дрейфом цен, предложениями ботов и лотами игрока (только FIR). */
import { items } from '../../config/GameData';
import { G } from '../../core/GameState';
import { now, formatDuration } from '../../core/Clock';
import { t } from '../../i18n';
import { h, fmtMoney } from '../dom';
import { notify } from '../Notifications';
import { iconUrl } from '../inventory/ItemIcons';
import { attachItemTooltip, attachSampleTooltip, itemInfoEl } from '../inventory/InventoryView';
import { removeFromGrid } from '../../systems/inventory/Grid';
import { FLEA_CFG, buyFleaOffer, cancelListing, collectFlea, fleaLockedReason, fleaOpen, listItem, listingFee, marketPrice, tradable } from '../../systems/economy/FleaMarket';
import { fleaOf } from '../../systems/profile/HubSystems';
import { autoPlace } from '../../systems/inventory/Equipment';
import type { HubContext, HubPage } from './HubPage';

export class FleaPage implements HubPage {
  id = 'flea';
  title = t('hub.flea');
  private search = '';
  private root: HTMLElement | null = null;
  private ctx: HubContext | null = null;

  render(root: HTMLElement, ctx: HubContext): void {
    const p = G.profile;
    if (!p) return;
    this.root = root;
    this.ctx = ctx;
    // в отладке барахолка открыта всегда; сами функции рынка проверяют уровень отдельно
    const level = G.debug.enabled ? 999 : p.level;
    const unlocked = fleaOpen(level);
    if (!unlocked) {
      root.appendChild(h('div', { class: 'card' }, h('h2', null, t('hub.flea')), h('p', null, `${fleaLockedReason()}. Сейчас: ${p.level}.`)));
      return;
    }
    const db = items();
    const st = fleaOf(p);
    const searchInput = h('input', { type: 'text', placeholder: t('hub.search'), value: this.search, style: 'width:260px' }) as HTMLInputElement;
    searchInput.addEventListener('change', () => {
      this.search = searchInput.value;
      this.rerender();
    });
    const q = this.search.toLowerCase();
    const offers = st.offers.filter((o) => !q || db.get(o.defId).name.toLowerCase().includes(q)).slice(0, 120);
    const offerRows = offers.map((o) => {
      const d = db.get(o.defId);
      const market = marketPrice(db, st, o.defId);
      const qty = h('input', { type: 'number', value: '1', min: '1', max: String(o.count), style: 'width:60px' }) as HTMLInputElement;
      const icon = h('img', { src: iconUrl(d), style: 'width:48px;height:32px;object-fit:contain' });
      const name = h('span', { class: 'grow' }, d.name, h('span', { class: 'dim small' }, ` · ${o.seller}`));
      attachSampleTooltip(icon, o.defId);
      attachSampleTooltip(name, o.defId);
      return h(
        'div',
        { class: 'list-row' },
        icon,
        name,
        h('span', { class: 'small dim', style: 'width:110px' }, `рынок ${fmtMoney(market)}`),
        h('span', { class: `mono small ${o.price <= market ? 'good' : ''}`, style: 'width:110px;text-align:right' }, fmtMoney(o.price)),
        h('span', { class: 'small dim', style: 'width:60px' }, `×${o.count}`),
        o.count > 1 ? qty : h('span', { style: 'width:60px' }),
        h(
          'button',
          {
            class: 'btn small',
            onclick: () => {
              const r = buyFleaOffer(db, st, p.stash, o, Math.max(1, Number(qty.value) || 1), level);
              notify(r.ok ? `Куплено: ${d.name}` : (r.reason ?? 'Ошибка'), r.ok ? 'good' : 'bad');
              G.saveProfile();
              this.rerender();
            },
          },
          'Купить',
        ),
      );
    });
    // Выставление своих лотов
    const firItems = p.stash.items.filter((pl) => pl.item.fir && tradable(db.get(pl.item.id)) && !(pl.item.grids ?? []).some((g) => g.items.length));
    const listRows = firItems.slice(0, 60).map((pl) => {
      const it = pl.item;
      const d = db.get(it.id);
      const market = marketPrice(db, st, it.id) * it.count;
      const price = h('input', { type: 'number', value: String(Math.round(market)), min: '1', style: 'width:100px' }) as HTMLInputElement;
      const fee = h('span', { class: 'small dim', style: 'width:110px' }, `комиссия ${fmtMoney(listingFee(db, st, it, market))}`);
      price.addEventListener('input', () => (fee.textContent = `комиссия ${fmtMoney(listingFee(db, st, it, Number(price.value) || 0))}`));
      const name = h('span', { class: 'grow' }, d.name, it.count > 1 ? ` ×${it.count}` : '');
      attachItemTooltip(name, () => itemInfoEl(it, { known: true, inRaid: false }));
      return h(
        'div',
        { class: 'list-row' },
        name,
        h('span', { class: 'small dim', style: 'width:120px' }, `рынок ${fmtMoney(market)}`),
        price,
        fee,
        h(
          'button',
          {
            class: 'btn small',
            onclick: () => {
              const pr = Math.max(1, Math.round(Number(price.value) || market));
              removeFromGrid(p.stash, it);
              const r = listItem(db, st, p.stash, it, pr, now(), level);
              if (!r.ok) {
                p.stash.items.push(pl);
                notify(r.reason ?? 'Ошибка', 'bad');
              } else notify(`Выставлено: ${d.name} за ${fmtMoney(pr)}`, 'good');
              G.saveProfile();
              this.rerender();
            },
          },
          'Выставить',
        ),
      );
    });
    const myRows = st.listings.map((l) =>
      h(
        'div',
        { class: 'list-row' },
        h('span', { class: 'grow' }, db.get(l.item.id).name),
        h('span', { class: 'mono small' }, fmtMoney(l.price)),
        h('span', { class: 'small dim' }, `снимется через ${formatDuration(l.listedAt + FLEA_CFG.listingHours * 3600000 - now())}`),
        h(
          'button',
          {
            class: 'btn small ghost',
            onclick: () => {
              const it = cancelListing(st, l.id);
              if (it && !autoPlace(db, [{ grid: p.stash, owner: null }], it)) st.returned.push(it);
              this.rerender();
            },
          },
          'Снять',
        ),
      ),
    );
    root.appendChild(
      h(
        'div',
        { class: 'row gap-lg', style: 'align-items:flex-start' },
        h('div', { class: 'card col', style: 'flex:2;min-width:600px' }, h('div', { class: 'row gap' }, h('h3', { class: 'grow' }, 'Предложения'), searchInput), h('div', { class: 'small dim' }, `Цены дрейфуют каждые ${FLEA_CFG.driftEveryMin} мин; предложения обновляются каждые ${FLEA_CFG.offersEveryMin} мин. Комиссия за лот — от ${Math.round(FLEA_CFG.baseFee * 100)}%; каждый выставленный лот снижает рыночную цену предмета.`), ...offerRows),
        h(
          'div',
          { class: 'col gap', style: 'flex:1;min-width:420px' },
          h(
            'div',
            { class: 'card col gap' },
            h('h3', null, 'Мои лоты'),
            st.income > 0 || st.returned.length
              ? h(
                  'button',
                  {
                    class: 'btn small primary',
                    style: 'align-self:flex-start',
                    onclick: () => {
                      const r = collectFlea(db, st, p.stash);
                      notify(`Получено: ${fmtMoney(r.money)}${r.items ? `, предметов: ${r.items}` : ''}`, 'good');
                      this.rerender();
                    },
                  },
                  `Забрать выручку ${fmtMoney(st.income)}${st.returned.length ? ` и ${st.returned.length} предм.` : ''}`,
                )
              : null,
            ...(myRows.length ? myRows : [h('div', { class: 'dim small' }, 'Нет активных лотов')]),
            ...st.log.slice(0, 6).map((l) => h('div', { class: 'small dim' }, l)),
          ),
          h('div', { class: 'card col' }, h('h3', null, 'Выставить (только «найдено в рейде»)'), ...(listRows.length ? listRows : [h('div', { class: 'dim small' }, 'Нет FIR-предметов в тайнике')])),
        ),
      ),
    );
  }

  private rerender(): void {
    if (!this.root || !this.ctx) return;
    this.ctx.refresh();
  }
}
