/** Debug-меню (F1 в dev-сборке или с ?debug в адресе). */
import { G } from '../core/GameState';
import { items } from '../config/GameData';
import { t } from '../i18n';
import { h, uiRoot } from './dom';

export interface DebugAction {
  label: string;
  run: () => void;
}

/** Дополнительно (рейд): спавн любого босса рядом, патроны к оружию в руках. */
export interface DebugExtras {
  bosses?: Array<{ id: string; name: string }>;
  spawnBoss?: (id: string) => void;
  giveAmmo?: (count: number) => void;
}

/** Порядок категорий в списке «Выдать предмет» (остальные — после, по алфавиту). */
const CAT_ORDER = ['weapon', 'ammo', 'magazine', 'mod', 'armor', 'helmet', 'rig', 'backpack', 'medical', 'grenade', 'melee'];

function catLabel(c: string): string {
  const s = t(`debug.cats.${c}`);
  return s.startsWith('debug.cats.') ? c : s;
}

export class DebugMenu {
  private el: HTMLDivElement | null = null;
  private fpsLine: HTMLDivElement | null = null;

  constructor(
    private readonly actions: DebugAction[],
    private readonly giveItem?: (id: string, count: number) => void,
    private readonly extras: DebugExtras = {},
  ) {}

  get open(): boolean {
    return !!this.el;
  }

  /** allowed — можно ли открыть (по умолчанию — «Режим тестирования»; в тире — всегда). */
  toggle(allowed = G.debug.enabled): void {
    if (!allowed) return;
    if (this.el) this.close();
    else this.show();
  }

  setStats(text: string): void {
    if (this.fpsLine) this.fpsLine.textContent = text;
  }

  private show(): void {
    const d = G.debug;
    const flag = (key: 'god' | 'noclip' | 'showAi' | 'showSounds' | 'revealMap', label: string) => {
      const c = h('input', { type: 'checkbox' }) as HTMLInputElement;
      c.checked = d[key];
      c.addEventListener('change', () => (d[key] = c.checked));
      return h('label', null, c, label);
    };
    const speed = h('select') as HTMLSelectElement;
    for (const v of [0.25, 0.5, 1, 2, 5, 20]) {
      const o = h('option', { value: String(v) }, `×${v}`) as HTMLOptionElement;
      if (v === d.timeScale) o.selected = true;
      speed.appendChild(o);
    }
    speed.addEventListener('change', () => (d.timeScale = Number(speed.value)));

    let bossBox: HTMLElement | null = null;
    const ex = this.extras;
    if (ex.bosses?.length && ex.spawnBoss) {
      const bsel = h('select', { style: 'width:100%' }) as HTMLSelectElement;
      for (const b of ex.bosses) bsel.appendChild(h('option', { value: b.id }, b.name));
      bossBox = h('div', { class: 'sec col gap' }, h('b', null, t('debug.bosses')), bsel, h('button', { class: 'btn small', onclick: () => ex.spawnBoss?.(bsel.value) }, t('debug.spawnNear')));
    }

    let giveBox: HTMLElement | null = null;
    if (this.giveItem) {
      const all = items().all();
      const cats = [...new Set(all.map((d) => d.category as string))].sort((a, b) => {
        const ia = CAT_ORDER.indexOf(a);
        const ib = CAT_ORDER.indexOf(b);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || catLabel(a).localeCompare(catLabel(b));
      });
      const catSel = h('select', { style: 'width:100%' }) as HTMLSelectElement;
      catSel.appendChild(h('option', { value: '' }, t('debug.allCats')));
      for (const c of cats) catSel.appendChild(h('option', { value: c }, catLabel(c)));
      catSel.value = cats.includes('weapon') ? 'weapon' : '';
      const sel = h('select', { style: 'width:100%' }) as HTMLSelectElement;
      const fill = () => {
        sel.textContent = '';
        const c = catSel.value;
        const defs = all.filter((d) => !c || d.category === c).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
        for (const def of defs) sel.appendChild(h('option', { value: def.id }, c ? def.name : `[${catLabel(def.category)}] ${def.name}`));
      };
      catSel.addEventListener('change', fill);
      fill();
      const count = h('input', { type: 'number', value: '1', min: '1', style: 'width:70px' }) as HTMLInputElement;
      const n = () => Math.max(1, Number(count.value) || 1);
      giveBox = h(
        'div',
        { class: 'sec col gap' },
        h('b', null, t('debug.giveItem')),
        catSel,
        sel,
        h('div', { class: 'row gap' }, count, h('button', { class: 'btn small', onclick: () => this.giveItem?.(sel.value, n()) }, t('debug.give'))),
        ex.giveAmmo ? h('button', { class: 'btn small', onclick: () => ex.giveAmmo?.(Math.max(30, n())) }, t('debug.ammoForWeapon')) : null,
      );
    }
    this.fpsLine = h('div', { class: 'mono small dim' });
    this.el = h(
      'div',
      { class: 'panel debug-panel scroll' },
      h('b', null, t('debug.title')),
      this.fpsLine,
      flag('god', t('debug.god')),
      flag('noclip', t('debug.noclip')),
      flag('showAi', t('debug.showAi')),
      flag('showSounds', t('debug.showSounds')),
      flag('revealMap', t('debug.revealMap')),
      h('div', { class: 'row gap' }, t('debug.timeScale'), speed),
      bossBox,
      giveBox,
      h('div', { class: 'sec col gap' }, ...this.actions.map((a) => h('button', { class: 'btn small', onclick: a.run }, a.label))),
    );
    uiRoot().appendChild(this.el);
  }

  close(): void {
    this.el?.remove();
    this.el = null;
    this.fpsLine = null;
  }
}
