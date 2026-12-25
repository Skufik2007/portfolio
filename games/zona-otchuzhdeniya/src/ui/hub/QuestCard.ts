/**
 * Карточка задания — общая для вкладки «Задания» и торговца: предыстория, поручение, цели с прогрессом
 * и подсказками, награда, итог главы сюжета; кнопки «Принять», «Сдать», «Завершить».
 */
import { items } from '../../config/GameData';
import { G } from '../../core/GameState';
import { MAPS } from '../../core/AssetManifest';
import { h } from '../dom';
import { notify } from '../Notifications';
import { traderDef } from '../../systems/economy/Traders';
import { QUESTS, acceptQuest, completeQuest, countForHandover, handover, objectiveDone, objectiveTarget, objectiveText, questStatus, type QuestDef, type QuestStatus } from '../../systems/progression/Quests';
import { addXp } from '../../systems/progression/Experience';
import { ZONE_NAMES, addTraderRep, questsOf } from '../../systems/profile/HubSystems';
import { unlockMap } from '../../systems/profile/Locations';
import { modeOf } from '../../systems/profile/GameMode';

export const STATUS_TEXT: Record<QuestStatus, string> = { locked: 'Недоступно', available: 'Доступно', active: 'Выполняется', ready: 'Можно сдать', completed: 'Выполнено' };

export interface QuestCardOpts {
  /** Перерисовать страницу после действия. */
  rerender: () => void;
  /** Показать имя торговца ссылкой (вкладка «Задания»). */
  onTrader?: (traderId: string) => void;
}

export function rewardsText(q: QuestDef): string {
  const db = items();
  const r = q.rewards;
  const mode = modeOf(G.profile?.difficulty);
  return [
    r.xp ? `${Math.round(r.xp * mode.xpMult).toLocaleString('ru-RU')} опыта` : '',
    ...Object.entries(r.money ?? {}).map(([c, v]) => `${Math.round(v * mode.moneyMult).toLocaleString('ru-RU')} ${c === 'K' ? 'К' : c}`),
    ...(r.items ?? []).map((i) => `${db.get(i.id).name} ×${i.count}`),
    ...Object.entries(r.rep ?? {}).map(([tr, v]) => `+${v} реп. (${traderDef(tr).name})`),
    r.unlockLocation ? `открывает локацию «${MAPS[r.unlockLocation]?.name ?? r.unlockLocation}»` : '',
  ]
    .filter(Boolean)
    .join(', ') + (mode.xpMult !== 1 || mode.moneyMult !== 1 ? ` (с бонусом режима «${mode.name}»)` : '');
}

export function requirementsText(q: QuestDef): string {
  const p = G.profile!;
  const st = questsOf(p);
  const parts: string[] = [];
  if (p.level < q.minLevel) parts.push(`уровень ${q.minLevel} (сейчас ${p.level})`);
  const need = q.requires.filter((r) => st[r]?.status !== 'completed').map((r) => {
    const d = QUESTS.find((x) => x.id === r);
    return d ? `«${d.title}» (${traderDef(d.trader).name})` : r;
  });
  if (need.length) parts.push(`задания: ${need.join(', ')}`);
  return parts.length ? `Требуется: ${parts.join('; ')}` : '';
}

export function questCard(q: QuestDef, opts: QuestCardOpts): HTMLElement {
  const p = G.profile!;
  const db = items();
  const st = questsOf(p);
  const status = questStatus(q, st, p.level);
  const trader = traderDef(q.trader);
  const card = h('div', { class: `card col gap quest-card ${q.main ? 'main' : ''}`, dataset: { quest: q.id }, style: status === 'locked' || status === 'completed' ? 'opacity:0.7' : '' });

  card.appendChild(
    h(
      'div',
      { class: 'row gap' },
      q.main ? h('span', { class: 'tag quest-main-tag' }, `Сюжет · глава ${q.chapter ?? ''}`) : null,
      h('b', { class: 'grow' }, q.title),
      q.objectives.some((o) => o.night) ? h('span', { class: 'tag', title: 'Цели засчитываются только в ночном рейде' }, '🌙 ночью') : null,
      opts.onTrader ? h('a', { class: 'small link', href: '#', onclick: (e: Event) => (e.preventDefault(), opts.onTrader?.(q.trader)) }, trader.name) : null,
      h('span', { class: `tag ${status === 'ready' ? 'good' : ''}` }, STATUS_TEXT[status]),
    ),
  );

  // недоступное — только требования: предыстория будущих глав раскрывает сюжет
  if (status === 'locked') {
    card.appendChild(h('div', { class: 'small dim' }, requirementsText(q)));
    return card;
  }
  if (q.story) card.appendChild(h('div', { class: 'quest-story' }, q.story));
  card.appendChild(h('div', { class: 'small' }, h('b', null, `${trader.name}: `), `«${q.desc}»`));

  if (status !== 'completed') {
    card.appendChild(h('div', { class: 'small dim' }, 'Что нужно сделать:'));
    for (const o of q.objectives) {
      const prog = st[q.id]?.progress[o.id] ?? 0;
      const done = objectiveDone(st[q.id], o);
      const line = h('div', { class: 'row gap small' }, h('span', { class: `grow ${done ? 'good' : ''}` }, `${done ? '✓' : '•'} ${objectiveText(db, o, ZONE_NAMES)}`), h('span', { class: 'mono' }, `${prog}/${objectiveTarget(o)}`));
      if (status === 'active' && o.type === 'handover' && !done) {
        const have = countForHandover(db, o, p.stash);
        line.appendChild(
          h(
            'button',
            {
              class: 'btn small',
              disabled: have <= 0,
              title: have <= 0 ? 'В тайнике нет подходящих предметов' : '',
              onclick: () => {
                const n = handover(db, q, o, st, p.stash);
                notify(n > 0 ? `Сдано: ${n}` : 'Нет подходящих предметов (нужны FIR в тайнике)', n > 0 ? 'good' : 'bad');
                G.saveProfile();
                opts.rerender();
              },
            },
            `Сдать (в тайнике ${have})`,
          ),
        );
      }
      card.appendChild(line);
      if (o.hint && !done) card.appendChild(h('div', { class: 'small dim', style: 'margin-left:14px' }, `Где искать: ${o.hint}`));
    }
    card.appendChild(h('div', { class: 'small', style: 'color:var(--accent)' }, `Награда: ${rewardsText(q)}`));
  } else if (q.outro) {
    card.appendChild(h('div', { class: 'quest-outro' }, q.outro));
  }

  if (status === 'available')
    card.appendChild(
      h(
        'button',
        {
          class: 'btn small primary q-accept',
          style: 'align-self:flex-start',
          onclick: () => {
            if (!acceptQuest(db, q, st, p.stash)) notify('Нет места в тайнике для предметов задания', 'bad');
            else notify(`Принято задание: ${q.title}`, 'quest');
            G.saveProfile();
            opts.rerender();
          },
        },
        'Принять',
      ),
    );
  if (status === 'ready')
    card.appendChild(
      h(
        'button',
        {
          class: 'btn small primary',
          style: 'align-self:flex-start',
          onclick: () => {
            const mode = modeOf(p.difficulty);
            const ok = completeQuest(db, q, st, p.stash, {
              moneyMult: mode.moneyMult,
              addXp: (x) => {
                for (const l of addXp(p, Math.round(x * mode.xpMult))) G.bus.emit('level_up', { level: l });
              },
              addRep: (tr, v) => addTraderRep(p, tr, v),
              unlockLocation: (id) => {
                if (unlockMap(p, id)) notify(`Открыта локация: ${MAPS[id]?.name ?? id}`, 'good', 8000);
              },
            });
            if (ok) {
              notify(`Задание выполнено: ${q.title}`, 'quest');
              if (q.outro) notify(q.outro, 'quest', 12000);
              G.bus.emit('quest_completed', { questId: q.id });
            }
            G.saveProfile();
            opts.rerender();
          },
        },
        'Завершить',
      ),
    );
  return card;
}

/** Главы основной линии по порядку. */
export function mainQuests(): QuestDef[] {
  return QUESTS.filter((q) => q.main).sort((a, b) => (a.chapter ?? 0) - (b.chapter ?? 0));
}
