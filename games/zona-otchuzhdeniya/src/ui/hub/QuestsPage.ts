/**
 * Вкладка «Задания»: основная сюжетная линия (главы и текущая глава), принятые задания со всеми
 * подробностями (предыстория, цели, прогресс, где искать, награда; сдача и завершение прямо здесь),
 * доступные к принятию и выполненные — свёрнутыми списками.
 */
import { G } from '../../core/GameState';
import { t } from '../../i18n';
import { h } from '../dom';
import { QUESTS, questStatus, type QuestDef } from '../../systems/progression/Quests';
import { traderDef } from '../../systems/economy/Traders';
import { questsOf } from '../../systems/profile/HubSystems';
import { STATUS_TEXT, mainQuests, questCard } from './QuestCard';
import { TradersPage } from './TradersPage';
import type { HubContext, HubPage } from './HubPage';

export class QuestsPage implements HubPage {
  id = 'quests';
  title = t('hub.quests');
  private root: HTMLElement | null = null;
  private ctx: HubContext | null = null;

  render(root: HTMLElement, ctx: HubContext): void {
    const p = G.profile;
    if (!p) return;
    this.root = root;
    this.ctx = ctx;
    const st = questsOf(p);
    const status = (q: QuestDef) => questStatus(q, st, p.level);
    const opts = {
      rerender: () => this.rerender(),
      onTrader: (id: string) => {
        TradersPage.pending = { trader: id, tab: 'quests' };
        ctx.goto('traders');
      },
    };
    const box = h('div', { class: 'col gap', style: 'max-width:900px' });

    // --- Основная линия ---
    const chapters = mainQuests();
    const doneCh = chapters.filter((q) => status(q) === 'completed').length;
    const current = chapters.find((q) => status(q) !== 'completed');
    box.appendChild(h('h3', null, `Основная линия «Мёртвая полоса» — ${doneCh}/${chapters.length}`));
    box.appendChild(
      h(
        'div',
        { class: 'quest-chapters' },
        ...chapters.map((q) => {
          const s = status(q);
          const mark = s === 'completed' ? '✓' : q === current ? '▶' : '·';
          return h('div', { class: `quest-chapter ${s} ${q === current ? 'current' : ''}`, title: `${STATUS_TEXT[s]} · ${traderDef(q.trader).name}` }, h('span', { class: 'mono' }, `${mark} ${q.chapter}`), ` ${q.title}`);
        }),
      ),
    );
    if (current) {
      // текущая глава в списке принятых, если уже взята
      if (status(current) === 'available' || status(current) === 'locked') box.appendChild(questCard(current, opts));
    } else box.appendChild(h('div', { class: 'small good' }, 'Основная линия пройдена. Полоса никуда не делась — работы хватит.'));

    // --- Принятые ---
    const accepted = QUESTS.filter((q) => ['ready', 'active'].includes(status(q))).sort((a, b) => Number(!!b.main) - Number(!!a.main) || Number(status(b) === 'ready') - Number(status(a) === 'ready'));
    box.appendChild(h('h3', null, `Принятые задания (${accepted.length})`));
    if (!accepted.length) box.appendChild(h('div', { class: 'small dim' }, 'Нет принятых заданий. Возьмите их у торговцев — список доступных ниже.'));
    for (const q of accepted) box.appendChild(questCard(q, opts));
    box.appendChild(h('div', { class: 'small dim' }, 'Предметы сдаются из тайника. В рейде список целей — клавиша J.'));

    // --- Доступные и выполненные — свёрнуто ---
    const group = (title: string, list: QuestDef[], open = false) => {
      if (!list.length) return;
      const det = h('details', { class: 'quest-group', open }, h('summary', null, `${title} (${list.length})`));
      for (const q of list) det.appendChild(questCard(q, opts));
      box.appendChild(det);
    };
    group(
      'Можно взять у торговцев',
      QUESTS.filter((q) => status(q) === 'available' && q !== current),
      accepted.length === 0,
    );
    group(
      'Выполненные',
      QUESTS.filter((q) => status(q) === 'completed'),
    );
    root.appendChild(box);
  }

  private rerender(): void {
    if (!this.root || !this.ctx) return;
    this.root.innerHTML = '';
    // шапка (деньги, опыт) обновляется вместе со вкладкой
    this.ctx.refresh();
  }
}
