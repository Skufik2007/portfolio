/** Вкладка «В рейд»: выбор локации, времени суток, (в отладке) короткого таймера. */
import { G } from '../../core/GameState';
import { MAPS } from '../../core/AssetManifest';
import { t } from '../../i18n';
import { h } from '../dom';
import type { HubContext, HubPage } from './HubPage';
import { bonus } from '../../systems/hideout/Hideout';
import { isMapUnlocked, lockQuestOf } from '../../systems/profile/Locations';
import { QUESTS, questById, questStatus } from '../../systems/progression/Quests';
import { hideoutOf, questsOf } from '../../systems/profile/HubSystems';
import { TradersPage } from './TradersPage';
import { modeOf } from '../../systems/profile/GameMode';
import { TRADERS_CFG } from '../../systems/economy/Traders';

/** Проверки готовности к рейду (регистрируют другие системы: здоровье и т.п.). */
export const raidReadinessChecks: Array<() => string | null> = [];

export class RaidSelectPage implements HubPage {
  id = 'raid';
  title = t('hub.raid');
  private mapId = 'zone_north';
  private night = false;
  private shortRaid = false;

  render(root: HTMLElement, ctx: HubContext): void {
    const p = G.profile;
    if (!p) return;
    const rangeOk = bonus(hideoutOf(p), 'rangeAccess') > 0 || G.debug.enabled;
    if (this.mapId === 'range' && !rangeOk) this.mapId = 'zone_north';
    if (!isMapUnlocked(p, this.mapId)) this.mapId = 'zone_north';
    /** Закрытая локация: видна в списке, но выбрать нельзя — с подсказкой, какое задание её открывает. */
    const lockedCard = (id: string) => {
      const q = questById(lockQuestOf(id) ?? '');
      const trader = q ? TRADERS_CFG.traders.find((x) => x.id === q.trader)?.name : '';
      return h(
        'div',
        { class: 'card', style: 'width:320px;opacity:0.55' },
        h('h3', null, `🔒 ${MAPS[id].name}`),
        h('div', { class: 'small dim' }, q ? `Требуется: задание «${q.title}»${trader ? ` (${trader})` : ''}` : 'Закрыто'),
      );
    };
    const mapCard = (id: string, desc: string) =>
      isMapUnlocked(p, id)
        ? h(
        'div',
        {
          class: `card ${this.mapId === id ? 'sel' : ''}`,
          style: 'cursor:pointer;width:320px',
          onclick: () => {
            this.mapId = id;
            ctx.refresh();
          },
        },
        h('h3', null, MAPS[id].name),
        h('div', { class: 'small dim' }, desc),
      )
        : lockedCard(id);
    const timeBtn = (night: boolean, label: string) =>
      h(
        'button',
        {
          class: `btn ${this.night === night ? 'primary' : ''}`,
          onclick: () => {
            this.night = night;
            ctx.refresh();
          },
        },
        label,
      );
    const problems = raidReadinessChecks.map((c) => c()).filter((x): x is string => !!x);
    const practice = this.mapId === 'range';
    const alwaysNight = this.mapId === 'bunker';
    root.appendChild(
      h(
        'div',
        { class: 'col gap-lg', style: 'max-width:760px' },
        h('h2', null, t('hub.selectMap')),
        this.mainQuestReminder(p, ctx),
        h(
          'div',
          { class: 'row gap wrap' },
          mapCard('zone_north', 'Лес, деревня, АЗС, ж/д узел и завод. 200×200 м, 9 точек эвакуации, мародёры, рейдеры, наёмники. На заводе хозяйничает Директор со щитом и охраной.'),
          mapCard('bunker', 'Подземный комплекс 120×120 м. Всегда ночь, тесные коридоры, арсенал и лаборатория. Вход — через гермодверь (нужен ключ), без него — только назад на поверхность. Рейдеры и Бен со штурмовым отрядом — в темноте видно красные глаза его ПНВ.'),
          rangeOk ? mapCard('range', t('hub.rangeDesc')) : h('div', { class: 'card', style: 'width:320px;opacity:0.5' }, h('h3', null, MAPS.range.name), h('div', { class: 'small dim' }, 'Постройте модуль «Тир» в убежище')),
        ),
        practice || alwaysNight ? null : h('h2', null, t('hub.time')),
        practice || alwaysNight ? null : h('div', { class: 'row gap' }, timeBtn(false, `☀ ${t('hub.day')}`), timeBtn(true, `☾ ${t('hub.night')}`)),
        alwaysNight ? h('div', { class: 'small accent' }, 'Под землёй всегда ночь: возьмите фонарь или ПНВ.') : null,
        G.debug.enabled
          ? h(
              'label',
              { class: 'row gap small' },
              (() => {
                const c = h('input', { type: 'checkbox' }) as HTMLInputElement;
                c.checked = this.shortRaid;
                c.addEventListener('change', () => (this.shortRaid = c.checked));
                return c;
              })(),
              t('hub.debugShortRaid'),
            )
          : null,
        problems.length ? h('div', { class: 'bad' }, ...problems.map((x) => h('div', null, t('hub.notReady', { reason: x })))) : null,
        h(
          'div',
          null,
          h(
            'button',
            {
              class: 'btn primary',
              style: 'font-size:18px;padding:12px 28px',
              disabled: problems.length > 0 && !practice,
              onclick: () => {
                G.raidRequest = {
                  mapId: this.mapId,
                  night: practice ? false : this.night,
                  practice,
                  durationOverride: this.shortRaid ? 180 : modeOf(p.difficulty).raidMinutes ? modeOf(p.difficulty).raidMinutes! * 60 : undefined,
                  seed: `${Date.now()}`,
                };
                ctx.startRaid();
              },
            },
            t('hub.startRaid'),
          ),
        ),
        h('div', { class: 'small dim' }, t('raid.hintMove')),
        h('div', { class: 'small dim' }, t('raid.hintInv')),
      ),
    );
  }

  /** Непринятая глава сюжета — напоминание со ссылкой на торговца (новичок мог не заметить задание). */
  private mainQuestReminder(p: NonNullable<typeof G.profile>, ctx: HubContext): HTMLElement | null {
    const st = questsOf(p);
    const q = QUESTS.filter((x) => x.main).sort((a, b) => (a.chapter ?? 0) - (b.chapter ?? 0)).find((x) => questStatus(x, st, p.level) === 'available');
    if (!q) return null;
    const trader = TRADERS_CFG.traders.find((x) => x.id === q.trader)?.name ?? q.trader;
    return h(
      'div',
      { class: 'card row gap', style: 'border-left:3px solid var(--quest)' },
      h('span', { class: 'grow small' }, `Сюжетное задание «${q.title}» ещё не принято — возьмите его у торговца «${trader}» до рейда, иначе прогресс не засчитается.`),
      h('button', { class: 'btn small primary', onclick: () => ((TradersPage.pending = { trader: q.trader, tab: 'quests' }), ctx.goto('traders')) }, 'К торговцу'),
    );
  }
}
