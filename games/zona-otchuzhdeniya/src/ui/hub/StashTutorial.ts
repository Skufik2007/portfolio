/**
 * Короткое обучение по схрону (тайнику) — при первом входе в убежище после обучения в тире.
 * Панель с шагами поверх страницы «Персонаж»: что такое тайник и снаряжение, перенести предмет,
 * действия по ПКМ, подсветка покупок и метка «найдено в рейде», страховка; затем — как брать задания:
 * принять первую главу сюжета у Фельдшера (до первого рейда, иначе выход не засчитается) и где
 * смотреть принятые задания. Нужные кнопки подсвечиваются. Закрыли обучение раньше — первая глава
 * принимается автоматически.
 */
import { items } from '../../config/GameData';
import { notify } from '../Notifications';
import { acceptQuest, questById } from '../../systems/progression/Quests';
import { questsOf } from '../../systems/profile/HubSystems';
import { TradersPage } from './TradersPage';
import type { Profile } from '../../systems/profile/Profile';
import { G } from '../../core/GameState';
import { allItems } from '../../systems/inventory/Equipment';
import { forEachNested } from '../../systems/inventory/Item';
import { h, uiRoot } from '../dom';

interface Step {
  text: string;
  /** Условие выполнения (иначе — кнопка «Дальше»). */
  done?: () => boolean;
  enter?: () => void;
  /** Что подсветить сейчас (CSS-селектор) — пересчитывается по ходу шага. */
  glow?: () => string | null;
  /** Кнопка-помощник «отвести туда». */
  action?: { label: string; run: () => void };
}

/** Первая глава сюжета — её показываем в обучении. */
const FIRST_QUEST = 'q_main_1';

function firstQuestTaken(p: Profile): boolean {
  return !!questsOf(p)[FIRST_QUEST];
}

let active: StashTutorial | null = null;

export class StashTutorial {
  private el: HTMLElement;
  private idx = 0;
  private timer: number;
  private stashUids = new Set<string>();
  private readonly steps: Step[];
  /** Профиль, для которого идёт обучение (G.profile мог смениться к моменту закрытия). */
  private readonly profile: Profile;

  constructor(private readonly goto: (tab: string) => void) {
    const p = G.profile!;
    this.profile = p;
    const openDoctorQuests = () => {
      TradersPage.pending = { trader: 'doctor', tab: 'quests' };
      this.goto('traders');
    };
    this.steps = [
      { text: 'Это ваш схрон (тайник) — справа. Всё, что вы вынесете из рейдов, хранится здесь и не пропадает. Слева — снаряжение: с ним вы пойдёте в рейд.' },
      {
        text: 'Перетащите любой предмет из тайника в рюкзак, карманы или разгрузку. Ctrl+клик — быстро переложить.',
        enter: () => {
          this.stashUids = new Set();
          for (const pl of p.stash.items) forEachNested(pl.item, (x) => this.stashUids.add(x.uid));
        },
        done: () => allItems(p.equipment).some((x) => this.stashUids.has(x.uid)),
      },
      { text: 'Наведите курсор на предмет — характеристики. ПКМ — действия: продать лучшему торговцу, починить, застраховать, зарядить магазин патронами из тайника.' },
      { text: 'Купленное у торговцев подсвечивается в тайнике, пока не переложите. Зелёная точка на предмете — «найдено в рейде»: только такое принимают в задания и на барахолку.' },
      {
        text: 'Застрахуйте снаряжение: кнопка «Застраховать всё надетое…» под снаряжением. Застрахованное может вернуться, если вы погибнете.',
        done: () => allItems(p.equipment).some((x) => !!x.insured),
      },
      {
        text: 'Задания выдают торговцы. Откройте «Торговцы» → Фельдшер → «Задания» и примите первое сюжетное задание «Второе дыхание». Задание засчитывается, только если принято до рейда.',
        done: () => firstQuestTaken(p),
        action: { label: 'Показать', run: openDoctorQuests },
        glow: () => {
          if (!document.querySelector('.trader-card')) return '[data-tab="traders"]';
          if (!document.querySelector('.trader-card.sel[data-trader="doctor"]')) return '[data-trader="doctor"]';
          if (!document.querySelector(`[data-quest="${FIRST_QUEST}"]`)) return '[data-ttab="quests"]';
          return `[data-quest="${FIRST_QUEST}"] .q-accept`;
        },
      },
      {
        text: 'Принятые задания, их предыстория и что нужно сделать — во вкладке «Задания». В рейде список целей открывается клавишей J.',
        action: { label: 'Открыть «Задания»', run: () => this.goto('quests') },
        glow: () => (document.querySelector(`.quest-card[data-quest="${FIRST_QUEST}"]`) && document.querySelector('[data-tab="quests"].active') ? null : '[data-tab="quests"]'),
      },
      {
        text: 'Готово. В рейд — вкладка «В рейд». Выйдите живым через точку эвакуации (над действующими поднимается зелёный дым) — и сдайте задание Фельдшеру.',
        glow: () => '[data-tab="raid"]',
      },
    ];
    this.el = h('div', { class: 'stash-tutorial' });
    uiRoot().appendChild(this.el);
    this.goto('character');
    this.steps[0].enter?.();
    this.render();
    this.timer = window.setInterval(() => {
      const st = this.steps[this.idx];
      if (st?.done?.()) this.next();
      this.applyGlow();
    }, 400);
  }

  private next(): void {
    this.idx++;
    if (this.idx >= this.steps.length) {
      this.finish();
      return;
    }
    this.steps[this.idx].enter?.();
    this.render();
  }

  private render(): void {
    const st = this.steps[this.idx];
    const last = this.idx === this.steps.length - 1;
    this.el.textContent = '';
    this.el.append(
      h('div', { class: 'tp-title' }, `Схрон · ${this.idx + 1}/${this.steps.length}`),
      h('div', { class: 'tp-task' }, st.text),
      h(
        'div',
        { class: 'row gap' },
        st.done ? h('span', { class: 'small dim grow' }, 'Выполните действие') : h('span', { class: 'grow' }),
        st.action ? h('button', { class: 'btn small', onclick: () => st.action?.run() }, st.action.label) : null,
        st.done ? h('button', { class: 'btn small', onclick: () => this.next() }, 'Пропустить шаг') : h('button', { class: 'btn small primary', onclick: () => this.next() }, last ? 'Понятно' : 'Дальше'),
        h('button', { class: 'btn small', onclick: () => this.finish() }, 'Закрыть'),
      ),
    );
  }

  /** Подсветка нужной кнопки текущего шага. */
  private applyGlow(): void {
    for (const e of document.querySelectorAll('.tut-glow')) e.classList.remove('tut-glow');
    const sel = this.steps[this.idx]?.glow?.();
    if (sel) document.querySelector(sel)?.classList.add('tut-glow');
  }

  finish(): void {
    window.clearInterval(this.timer);
    this.el.remove();
    for (const e of document.querySelectorAll('.tut-glow')) e.classList.remove('tut-glow');
    const p = this.profile;
    {
      p.flags.stashTutorial = true;
      // закрыли обучение, не взяв задание, — принимаем первую главу сами, чтобы первый рейд засчитался
      const q = questById(FIRST_QUEST);
      if (q && !firstQuestTaken(p) && acceptQuest(items(), q, questsOf(p), p.stash)) notify(`Принято задание: ${q.title} (Фельдшер) — выйдите живым из рейда`, 'quest', 7000);
      if (G.profile === p) G.saveProfile();
    }
    if (active === this) active = null;
  }

  /** Показать один раз: после обучения в тире, пока не пройдено. */
  static maybeStart(goto: (tab: string) => void): void {
    const p = G.profile;
    if (!p || active || !p.flags.tutorialDone || p.flags.stashTutorial) return;
    active = new StashTutorial(goto);
  }

  /** Уход из убежища (в рейд, в меню) посреди обучения: считаем его пройденным, первую главу — принятой. */
  static stop(): void {
    active?.finish();
  }
}
