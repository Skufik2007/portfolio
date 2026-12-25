/** Вкладка «Убежище»: модули и их улучшение, крафт в реальном времени, криптоферма, спортзал. */
import { items } from '../../config/GameData';
import { G } from '../../core/GameState';
import { now, formatDuration } from '../../core/Clock';
import { t } from '../../i18n';
import { h, fmtMoney } from '../dom';
import { notify } from '../Notifications';
import { iconUrl } from '../inventory/ItemIcons';
import { attachSampleTooltip } from '../inventory/InventoryView';
import { autoPlace } from '../../systems/inventory/Equipment';
import { createItem } from '../../systems/inventory/Item';
import { takeItems } from '../../systems/economy/Traders';
import { countInGrid } from '../../systems/inventory/Grid';
import { HIDEOUT, bonus, canCraft, checkUpgrade, collectCraft, craftSpeed, recipesFor, startCraft, startUpgrade } from '../../systems/hideout/Hideout';
import { gymTrain, hideoutOf, traderLevels } from '../../systems/profile/HubSystems';
import type { HubContext, HubPage } from './HubPage';

export class HideoutPage implements HubPage {
  id = 'hideout';
  title = t('hub.hideout');
  private selected = 'generator';
  private root: HTMLElement | null = null;
  private ctx: HubContext | null = null;
  private timer: number | null = null;

  render(root: HTMLElement, ctx: HubContext): void {
    const p = G.profile;
    if (!p) return;
    this.root = root;
    this.ctx = ctx;
    const db = items();
    const st = hideoutOf(p);
    const tl = traderLevels(p);
    const cards = HIDEOUT.modules.map((m) => {
      const ms = st.modules[m.id];
      const max = m.levels.length;
      const status = ms.buildingTo ? `строится → ${ms.buildingTo}` : ms.level >= max ? 'макс.' : `ур. ${ms.level}/${max}`;
      const craft = st.crafts.find((c) => c.module === m.id);
      return h(
        'div',
        { class: `card ${m.id === this.selected ? 'sel' : ''}`, style: 'width:180px;cursor:pointer', onclick: () => ((this.selected = m.id), this.rerender()) },
        h('b', null, m.name),
        h('div', { class: 'small dim' }, status),
        craft ? h('div', { class: 'small', style: 'color:var(--accent)' }, craft.finishAt <= now() ? 'Готово!' : `Крафт: ${formatDuration(craft.finishAt - now())}`) : null,
      );
    });
    const m = HIDEOUT.modules.find((x) => x.id === this.selected) ?? HIDEOUT.modules[0];
    const ms = st.modules[m.id];
    const check = checkUpgrade(db, st, m.id, p.stash, tl);
    const detail = h('div', { class: 'card col gap' }, h('h2', null, `${m.name} — уровень ${ms.level}`), h('div', { class: 'small dim' }, m.desc));
    if (ms.buildingTo) detail.appendChild(h('div', { class: 'accent' }, `Строительство уровня ${ms.buildingTo}: ${formatDuration(ms.buildDoneAt - now())}`));
    else if (check.next) {
      const n = check.next;
      detail.appendChild(h('h3', null, `Улучшение до уровня ${n.level} (${n.buildMinutes} мин)`));
      detail.appendChild(h('div', { class: 'small' }, `Деньги: ${fmtMoney(n.money)}`));
      for (const it of n.items) {
        const have = countInGrid(p.stash, it.id);
        detail.appendChild(h('div', { class: `small ${have >= it.count ? 'good' : 'bad'}` }, `${db.get(it.id).name}: ${have}/${it.count}`));
      }
      for (const [mid, lvl] of Object.entries(n.modules)) detail.appendChild(h('div', { class: `small ${(st.modules[mid]?.level ?? 0) >= lvl ? 'good' : 'bad'}` }, `Модуль «${HIDEOUT.modules.find((x) => x.id === mid)?.name}» ур. ${lvl}`));
      for (const [tid, lvl] of Object.entries(n.traders)) detail.appendChild(h('div', { class: `small ${(tl[tid] ?? 1) >= lvl ? 'good' : 'bad'}` }, `Лояльность торговца ${tid}: ${lvl}`));
      const bon = Object.entries(n.bonuses).map(([k, v]) => ({ healthRegen: `восстановление здоровья +${v * 100}%`, survivalRegen: `энергия/вода +${v * 100}%`, craftSpeed: `скорость крафта +${v * 100}%`, stashRows: `тайник +${v} рядов`, gpuSlots: `слотов под видеокарты: ${v}`, rangeAccess: 'доступ в тир', gymTraining: 'тренировки', fixFractures: 'лечение переломов' })[k] ?? k);
      if (bon.length) detail.appendChild(h('div', { class: 'small', style: 'color:var(--accent)' }, `Даёт: ${bon.join(', ')}`));
      detail.appendChild(
        h(
          'button',
          {
            class: 'btn primary',
            style: 'align-self:flex-start',
            disabled: !check.ok,
            onclick: () => {
              const r = startUpgrade(db, st, m.id, p.stash, tl, now());
              if (!r.ok) notify(r.reasons.join('; '), 'bad');
              else notify(`Строительство начато: ${m.name}`, 'good');
              G.saveProfile();
              this.rerender();
            },
          },
          'Улучшить',
        ),
      );
    } else detail.appendChild(h('div', { class: 'good' }, 'Модуль улучшен до максимума'));

    // Крафт
    const recipes = recipesFor(st, m.id);
    const craft = st.crafts.find((c) => c.module === m.id);
    if (craft) {
      const r = HIDEOUT.recipes.find((x) => x.id === craft.recipeId);
      const left = craft.finishAt - now();
      detail.appendChild(
        h(
          'div',
          { class: 'card col gap' },
          h('b', null, `Производство: ${r?.outputs.map((o) => `${db.get(o.id).name} ×${o.count}`).join(', ')}`),
          left > 0
            ? h('div', { class: 'accent' }, `Осталось: ${formatDuration(left)} (идёт и во время рейда)`)
            : h(
                'button',
                {
                  class: 'btn primary',
                  style: 'align-self:flex-start',
                  onclick: () => {
                    if (!collectCraft(db, st, craft, p.stash, now())) notify('Нет места в тайнике', 'bad');
                    else notify('Готово: предметы в тайнике', 'good');
                    G.saveProfile();
                    this.rerender();
                  },
                },
                'Забрать',
              ),
        ),
      );
    }
    if (recipes.length) {
      detail.appendChild(h('h3', null, `Рецепты (скорость ×${craftSpeed(st).toFixed(2)})`));
      for (const r of recipes) {
        const reasons = canCraft(db, st, r, p.stash);
        detail.appendChild(
          h(
            'div',
            { class: 'list-row' },
            ...r.outputs.map((o) => {
              const img = h('img', { src: iconUrl(db.get(o.id)), style: 'width:40px;height:28px;object-fit:contain' });
              attachSampleTooltip(img, o.id);
              return img;
            }),
            h(
              'span',
              { class: 'grow small' },
              `${r.outputs.map((o) => `${db.get(o.id).name} ×${o.count}`).join(', ')} ← ${r.inputs.map((i) => `${db.get(i.id).short} ×${i.count} (${countInGrid(p.stash, i.id)})`).join(' + ')}`,
            ),
            h('span', { class: 'small dim' }, `${Math.round(r.minutes / craftSpeed(st))} мин`),
            h(
              'button',
              {
                class: 'btn small',
                disabled: reasons.length > 0,
                title: reasons.join('; '),
                onclick: () => {
                  if (startCraft(db, st, r, p.stash, now())) notify('Производство запущено', 'good');
                  G.saveProfile();
                  this.rerender();
                },
              },
              'Начать',
            ),
          ),
        );
      }
    }
    // Криптоферма
    if (m.id === 'miner' && ms.level > 0) {
      const slots = bonus(st, 'gpuSlots');
      const gpus = countInGrid(p.stash, 'b_gpu');
      detail.appendChild(
        h(
          'div',
          { class: 'card col gap' },
          h('b', null, `Видеокарт установлено: ${st.miner.gpus}/${slots}. Накоплено: ${st.miner.stored}/${HIDEOUT.miner.maxStored}. Прогресс: ${Math.round(st.miner.progress * 100)}%`),
          (st.modules.generator?.level ?? 0) > 0 ? null : h('div', { class: 'bad small' }, 'Нужен генератор'),
          h(
            'div',
            { class: 'row gap' },
            h(
              'button',
              {
                class: 'btn small',
                disabled: gpus <= 0 || st.miner.gpus >= slots,
                onclick: () => {
                  if (takeItems(db, p.stash, 'b_gpu', 1)) st.miner.gpus++;
                  this.rerender();
                },
              },
              `Установить видеокарту (в тайнике: ${gpus})`,
            ),
            h(
              'button',
              {
                class: 'btn small',
                disabled: st.miner.gpus <= 0,
                onclick: () => {
                  if (autoPlace(db, [{ grid: p.stash, owner: null }], createItem(db, 'b_gpu', { fir: true }))) st.miner.gpus--;
                  this.rerender();
                },
              },
              'Снять видеокарту',
            ),
            h(
              'button',
              {
                class: 'btn small primary',
                disabled: st.miner.stored <= 0,
                onclick: () => {
                  while (st.miner.stored > 0 && autoPlace(db, [{ grid: p.stash, owner: null }], createItem(db, HIDEOUT.miner.output, { fir: true, examined: true }))) st.miner.stored--;
                  this.rerender();
                },
              },
              'Забрать',
            ),
          ),
        ),
      );
    }
    if (m.id === 'gym' && ms.level > 0) {
      const ready = now() >= st.gymReadyAt;
      detail.appendChild(
        h(
          'button',
          {
            class: 'btn',
            style: 'align-self:flex-start',
            disabled: !ready,
            onclick: () => {
              if (gymTrain(p)) notify('Тренировка завершена: +Сила, +Выносливость', 'good');
              this.rerender();
            },
          },
          ready ? 'Тренироваться' : `Отдых: ${formatDuration(st.gymReadyAt - now())}`,
        ),
      );
    }
    root.appendChild(h('div', { class: 'col gap' }, h('div', { class: 'row gap wrap' }, ...cards), detail));
    // Обновление таймеров
    if (this.timer === null) this.timer = window.setInterval(() => this.rerender(), 1000);
  }

  private rerender(): void {
    if (!this.root || !this.ctx) return;
    this.ctx.refresh();
  }

  dispose(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
  }
}
