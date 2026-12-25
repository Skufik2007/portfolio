/** Вкладка «Персонаж»: экипировка, тайник, модификация оружия, здоровье, навыки, статистика. */
import { Balance, items } from '../../config/GameData';
import { G } from '../../core/GameState';
import { now, skipTime, formatDuration } from '../../core/Clock';
import { t } from '../../i18n';
import { h, fmtMoney } from '../dom';
import { InventoryView, closeInventoryPopups, type InvAction } from '../inventory/InventoryView';
import { renderBodyMap } from '../raid/HealthPanel';
import { notify } from '../Notifications';
import { removeFromSource } from '../../systems/inventory/InventoryOps';
import { equipmentWeight } from '../../systems/inventory/Equipment';
import { BODY_PARTS, fullHeal, isBlack } from '../../systems/health/BodyParts';
import { profileHealth, profileSkills } from '../../systems/profile/ProfileExt';
import { SKILLS_CFG, pointsForLevel, skillName } from '../../systems/progression/Skills';
import { xpForLevel } from '../../systems/progression/Experience';
import { addCurrency, countCurrency, spendCurrency } from '../../systems/economy/Currency';
import { TRADERS_CFG, sellPrice, sellItem, isInsurable, repairCost, repairItem } from '../../systems/economy/Traders';
import { forEachNested } from '../../systems/inventory/Item';
import { insurePrice, markInsured } from '../../systems/economy/Insurance';
import { availableTraders, insuranceOf, questsOf, tradersOf } from '../../systems/profile/HubSystems';
import { questById } from '../../systems/progression/Quests';
import { ACHIEVEMENTS, achievementsOf } from '../../systems/progression/Achievements';
import { unlockMap } from '../../systems/profile/Locations';
import { StashHost } from './StashHost';
import { renderPresetsPanel } from './PresetsPanel';
import type { HubContext, HubPage } from './HubPage';
import type { ItemInstance } from '../../systems/inventory/Item';
import type { ItemSource } from '../../systems/inventory/InventoryOps';
import { modeOf } from '../../systems/profile/GameMode';

const CATEGORIES: Array<[string, string]> = [
  ['', 'Все'],
  ['weapon', 'Оружие'],
  ['mod', 'Модули'],
  ['magazine', 'Магазины'],
  ['ammo', 'Патроны'],
  ['armor', 'Броня'],
  ['helmet', 'Шлемы'],
  ['rig', 'Разгрузки'],
  ['backpack', 'Рюкзаки'],
  ['medical', 'Медицина'],
  ['food', 'Еда'],
  ['barter', 'Бартер'],
  ['key', 'Ключи'],
  ['money', 'Деньги'],
  ['quest', 'Квестовое'],
];

export function doctorCost(p: ReturnType<typeof profileHealth>): number {
  const c = Balance.health.betweenRaids;
  let cost = 0;
  for (const id of BODY_PARTS) {
    const ps = p.parts[id];
    cost += Math.max(0, ps.baseMax - ps.hp) * c.doctorCostPerHp;
    if (isBlack(ps)) cost += c.doctorBlackCost;
    if (ps.fracture) cost += c.doctorCostPerStatus;
  }
  return Math.round(cost);
}

/** Контекстные действия хаба: продажа лучшему торговцу, страховка. */
export function hubExtraActions(host: StashHost, refresh: () => void) {
  return (it: ItemInstance, src: ItemSource): InvAction[] => {
    const p = host.profile;
    const db = items();
    const out: InvAction[] = [];
    // Мгновенная зарядка магазина (или встроенного магазина оружия) патронами из тайника
    const def = db.get(it.id);
    const cap = def.magazine?.capacity ?? def.weapon?.internalMag ?? 0;
    const caliber = def.magazine?.caliber ?? (def.weapon?.internalMag ? def.weapon.caliber : undefined);
    if (caliber && (it.ammo?.length ?? 0) < cap) {
      for (const [ammoId, count] of host.ammoInStash(caliber)) {
        out.push({
          label: `Зарядить из тайника: ${db.get(ammoId).name} (×${count})`,
          run: () => {
            const n = host.loadFromStash(it, ammoId);
            notify(n ? `Заряжено патронов: ${n}` : 'Магазин уже полон', n ? 'good' : undefined);
            refresh();
          },
        });
      }
    }
    const tr = tradersOf(p);
    let best: { trader: string; name: string; price: number } | null = null;
    if (host.isKnown(it)) {
      for (const def of availableTraders(p)) {
        const price = sellPrice(db, def, tr[def.id], p.level, it, modeOf(p.difficulty).moneyMult);
        if (price !== null && (!best || price > best.price)) best = { trader: def.id, name: def.name, price };
      }
    }
    if (best) {
      const b = best;
      out.push({
        label: `Продать: ${b.name} — ${fmtMoney(b.price)}`,
        run: () => {
          const def = TRADERS_CFG.traders.find((x) => x.id === b.trader);
          if (!def) return;
          removeFromSource(src, it);
          const r = sellItem(db, def, tr[b.trader], p.level, p.stash, it, modeOf(p.difficulty).moneyMult);
          if (!r.ok) {
            notify(r.reason ?? 'Не удалось', 'bad');
            return;
          }
          notify(`Продано: ${db.get(it.id).name} за ${fmtMoney(b.price)}`, 'good');
          refresh();
        },
      });
    }
    // Починка прямо из меню предмета (деньги — торговцу, который чинит такое)
    const d0 = db.get(it.id);
    const max = it.maxDur ?? d0.armor?.durability ?? d0.weapon?.durability;
    if ((d0.weapon || d0.armor) && max !== undefined && (it.dur ?? max) < max - 0.05) {
      const service = d0.weapon ? 'repairWeapon' : 'repairArmor';
      const repairer = TRADERS_CFG.traders.find((x) => x.services.includes(service));
      if (repairer) {
        const cost = repairCost(db, it);
        out.push({
          label: `Починить (${Math.round(it.dur ?? 0)}/${Math.round(max)}) — ${fmtMoney(cost)}`,
          run: () => {
            if (!spendCurrency(p.stash, 'K', cost)) {
              notify('Недостаточно денег', 'bad');
              return;
            }
            repairItem(db, it, Balance.armorMaterials);
            tr[repairer.id].spent += cost;
            notify(`Починено: ${d0.name}`, 'good');
            refresh();
          },
        });
      }
    }
    if (isInsurable(db, it) && !it.insured) {
      for (const insurer of ['quartermaster', 'radioman']) {
        const def = TRADERS_CFG.traders.find((x) => x.id === insurer);
        if (!def?.insurance) continue;
        const price = insurePrice(db, it, insurer);
        out.push({
          label: `Застраховать: ${def.name} — ${fmtMoney(price)}`,
          run: () => {
            if (countCurrency(p.stash, 'K') < price || !spendCurrency(p.stash, 'K', price)) {
              notify('Недостаточно денег', 'bad');
              return;
            }
            markInsured(it, insurer);
            notify(`Застраховано у ${def.name}`, 'good');
            refresh();
          },
        });
      }
    }
    return out;
  };
}

/** Диалог «Застраховать всё надетое»: всё отмечено, лишнее можно снять галочкой. */
export function openInsureAllDialog(refresh: () => void): void {
  const p = G.profile;
  if (!p) return;
  const db = items();
  const cands: ItemInstance[] = [];
  for (const it of Object.values(p.equipment.slots)) if (it) forEachNested(it, (x) => isInsurable(db, x) && !x.insured && cands.push(x));
  const insurers = TRADERS_CFG.traders.filter((x) => x.insurance);
  if (!cands.length || !insurers.length) {
    notify(cands.length ? 'Некому страховать' : 'На вас нечего страховать — всё уже застраховано', undefined);
    return;
  }
  const checked = new Set(cands);
  const sel = h('select') as HTMLSelectElement;
  for (const ins of insurers) sel.appendChild(h('option', { value: ins.id }, `${ins.name} (${Math.round((ins.insurance?.priceMult ?? 0) * 100)}%)`));
  const total = h('b', { class: 'mono' });
  const ok = h('button', { class: 'btn primary' }) as HTMLButtonElement;
  const sum = () => [...checked].reduce((s, x) => s + insurePrice(db, x, sel.value), 0);
  const upd = () => {
    total.textContent = fmtMoney(sum());
    ok.textContent = `Застраховать (${checked.size})`;
    ok.disabled = !checked.size;
  };
  const rows = cands.map((it) => {
    const c = h('input', { type: 'checkbox' }) as HTMLInputElement;
    c.checked = true;
    c.addEventListener('change', () => {
      if (c.checked) checked.add(it);
      else checked.delete(it);
      upd();
    });
    const price = h('span', { class: 'mono small dim' });
    const setPrice = () => (price.textContent = fmtMoney(insurePrice(db, it, sel.value)));
    setPrice();
    sel.addEventListener('change', setPrice);
    return h('label', { class: 'list-row', style: 'cursor:pointer' }, c, h('span', { class: 'grow' }, db.get(it.id).name), price);
  });
  sel.addEventListener('change', upd);
  const overlay = h('div', { class: 'modal-overlay' });
  const close = () => overlay.remove();
  ok.addEventListener('click', () => {
    const cost = sum();
    if (countCurrency(p.stash, 'K') < cost || !spendCurrency(p.stash, 'K', cost)) {
      notify('Недостаточно денег', 'bad');
      return;
    }
    for (const it of checked) markInsured(it, sel.value);
    notify(`Застраховано предметов: ${checked.size}`, 'good');
    G.saveProfile();
    close();
    refresh();
  });
  upd();
  overlay.appendChild(
    h(
      'div',
      { class: 'modal col gap', style: 'max-width:520px' },
      h('h2', null, 'Застраховать всё надетое'),
      h('div', { class: 'small dim' }, 'Снимите галочку с того, что страховать не нужно.'),
      h('div', { class: 'row gap' }, 'Страховщик:', sel),
      h('div', { class: 'col scroll', style: 'max-height:50vh' }, ...rows),
      h('div', { class: 'row gap' }, h('span', { class: 'grow' }, 'Итого:'), total),
      h('div', { class: 'row gap' }, ok, h('button', { class: 'btn', onclick: close }, 'Отмена')),
    ),
  );
  document.body.appendChild(overlay);
}

function renderAchievements(p: import('../../systems/profile/Profile').Profile): HTMLElement {
  const got = achievementsOf(p);
  const n = ACHIEVEMENTS.filter((a) => got[a.id]).length;
  return h(
    'div',
    { class: 'card col gap' },
    h('h2', null, `Достижения — ${n}/${ACHIEVEMENTS.length}`),
    h(
      'div',
      { class: 'ach-grid' },
      ...ACHIEVEMENTS.map((a) =>
        h(
          'div',
          { class: `ach ${got[a.id] ? 'got' : ''}` },
          h('div', { class: 'ach-icon' }, a.icon),
          h('div', { class: 'col' }, h('b', null, a.name), h('div', { class: 'small dim' }, a.desc), got[a.id] ? h('div', { class: 'small good' }, new Date(got[a.id]).toLocaleDateString('ru-RU')) : null),
        ),
      ),
    ),
  );
}

export class CharacterPage implements HubPage {
  id = 'character';
  title = t('hub.character');
  private host: StashHost | null = null;
  private search = '';
  private category = '';
  private scrollTop = 0;
  /** Раздел вкладки: снаряжение и тайник или готовые комплекты. */
  private section: 'inventory' | 'presets' | 'achievements' = 'inventory';
  private root: HTMLElement | null = null;
  private ctx: HubContext | null = null;

  render(root: HTMLElement, ctx: HubContext): void {
    const p = G.profile;
    if (!p) return;
    this.root = root;
    this.ctx = ctx;
    if (!this.host || this.host.profile !== p) {
      this.host?.dispose();
      this.host = new StashHost(p, () => this.rerender());
    }
    const host = this.host;
    const sectionBtn = (id: 'inventory' | 'presets' | 'achievements', label: string) =>
      h('button', { class: `btn small ${this.section === id ? 'primary' : ''}`, onclick: () => ((this.section = id), this.rerender()) }, label);
    root.appendChild(h('div', { class: 'row gap sub-tabs' }, sectionBtn('inventory', 'Снаряжение и тайник'), sectionBtn('presets', 'Готовые комплекты'), sectionBtn('achievements', 'Достижения')));
    if (this.section === 'achievements') {
      root.appendChild(renderAchievements(p));
      return;
    }
    if (this.section === 'presets') {
      // после покупки перерисовываем весь хаб — обновятся деньги в шапке
      root.appendChild(renderPresetsPanel(() => this.ctx?.refresh()));
      return;
    }
    host.extra = hubExtraActions(host, () => this.rerender());
    host.matches =
      this.search || this.category
        ? (it) => {
            const d = items().get(it.id);
            if (this.category && d.category !== this.category) return false;
            if (this.search && !(host.isKnown(it) && d.name.toLowerCase().includes(this.search.toLowerCase()))) return false;
            return true;
          }
        : null;
    const view = new InventoryView(host.host());
    const weight = equipmentWeight(items(), p.equipment);

    // --- Тайник ---
    const searchInput = h('input', { type: 'text', placeholder: t('hub.search'), value: this.search, style: 'flex:1;min-width:0;width:auto' }) as HTMLInputElement;
    searchInput.addEventListener('input', () => {
      this.search = searchInput.value;
      this.rerender(true);
    });
    const catSel = h('select') as HTMLSelectElement;
    for (const [v, label] of CATEGORIES) {
      const o = h('option', { value: v }, label) as HTMLOptionElement;
      if (v === this.category) o.selected = true;
      catSel.appendChild(o);
    }
    catSel.addEventListener('change', () => {
      this.category = catSel.value;
      this.rerender();
    });
    const stashScroll = h('div', { class: 'scroll', style: 'max-height:calc(100vh - 185px);overflow-y:auto;padding-right:6px' }, view.gridEl(p.stash, null));
    stashScroll.addEventListener('scroll', () => (this.scrollTop = stashScroll.scrollTop));
    // Колонка шириной с сетку тайника (min-content): панель над ней в две строки и не раздувает колонку
    const stashCol = h(
      'div',
      { class: 'col gap', style: 'width:min-content' },
      h(
        'div',
        { class: 'row gap' },
        h('b', { class: 'grow', style: 'white-space:nowrap' }, `${t('hub.stash')} ${p.stash.w}×${p.stash.h}`),
        h(
          'button',
          {
            class: 'btn small',
            onclick: () => {
              if (!host.sortStash()) notify('Не удалось отсортировать: мало места', 'bad');
              this.rerender();
            },
          },
          t('hub.sort'),
        ),
      ),
      h('div', { class: 'row gap' }, searchInput, catSel),
      stashScroll,
    );

    // --- Правая колонка ---
    // Фиксированная ширина — чтобы вместе со снаряжением и тайником помещалась в строку на ноутбуке
    const right = h('div', { class: 'col gap', style: 'flex:0 0 300px;width:300px' });
    for (const c of host.openContainers) {
      right.appendChild(
        h(
          'div',
          { class: 'panel col gap' },
          h('div', { class: 'row gap' }, h('b', { class: 'grow' }, items().get(c.id).name), h('button', { class: 'btn small', onclick: () => ((host.openContainers = host.openContainers.filter((x) => x !== c)), this.rerender()) }, '✕')),
          h('div', { class: 'row gap wrap' }, ...(c.grids ?? []).map((g) => view.gridEl(g, c))),
        ),
      );
    }
    if (host.weaponOpen) {
      right.appendChild(
        h(
          'div',
          { class: 'panel col gap' },
          h('div', { class: 'row gap' }, h('span', { class: 'grow small dim' }, 'Перетащите модули в слоты'), h('button', { class: 'btn small', onclick: () => ((host.weaponOpen = null), this.rerender()) }, '✕')),
          view.weaponPanel(host.weaponOpen),
        ),
      );
    }
    right.appendChild(this.healthPanel());
    right.appendChild(this.skillsPanel());
    right.appendChild(this.statsPanel());
    const pend = insuranceOf(p).pending;
    if (pend.length)
      right.appendChild(
        h(
          'div',
          { class: 'card small' },
          h('b', null, t('hub.insurance')),
          ...pend.map((c) => h('div', null, `${TRADERS_CFG.traders.find((x) => x.id === c.insurer)?.name}: ${c.items.length} предм., через ${formatDuration(c.readyAt - now())}`)),
        ),
      );
    if (G.debug.enabled) right.appendChild(this.debugPanel());

    root.appendChild(
      h(
        'div',
        { class: 'row gap-lg', style: 'align-items:flex-start;flex-wrap:wrap' },
        h(
          'div',
          { class: 'col gap' },
          view.equipmentPanel(p.equipment, { title: t('hub.equipment'), showQuick: true, weight }),
          h('button', { class: 'btn small', style: 'align-self:flex-start', onclick: () => openInsureAllDialog(() => this.rerender(true)) }, 'Застраховать всё надетое…'),
        ),
        stashCol,
        right,
      ),
    );
    stashScroll.scrollTop = this.scrollTop;
    if (this.search) {
      searchInput.focus();
      searchInput.setSelectionRange(this.search.length, this.search.length);
    }
  }

  private rerender(keepFocus = false): void {
    if (!this.root || !this.ctx) return;
    void keepFocus;
    this.root.innerHTML = '';
    this.render(this.root, this.ctx);
  }

  private healthPanel(): HTMLElement {
    const p = G.profile!;
    const hs = profileHealth(p);
    const cost = doctorCost(hs);
    return h(
      'div',
      { class: 'col gap' },
      h('b', null, t('hub.health')),
      renderBodyMap(hs),
      cost > 0
        ? h(
            'button',
            {
              class: 'btn small',
              onclick: () => {
                if (!spendCurrency(p.stash, 'K', cost)) {
                  notify('Недостаточно денег', 'bad');
                  return;
                }
                fullHeal(hs);
                hs.energy = Math.max(hs.energy, 80);
                hs.hydration = Math.max(hs.hydration, 80);
                notify(t('hub.healed'), 'good');
                this.rerender();
              },
            },
            t('hub.healCost', { cost: fmtMoney(cost) }),
          )
        : null,
    );
  }

  private skillsPanel(): HTMLElement {
    const skills = profileSkills(G.profile!);
    const rows = Object.keys(SKILLS_CFG.skills).map((id) => {
      const st = skills[id];
      const need = pointsForLevel(st.level);
      return h(
        'div',
        { class: 'row gap small' },
        h('span', { style: 'width:170px' }, skillName(id)),
        h('span', { class: 'mono', style: 'width:30px' }, String(st.level)),
        h('div', { class: 'progress grow' }, h('div', { style: `width:${Math.min(100, (st.progress / need) * 100)}%` })),
      );
    });
    return h('details', { class: 'card' }, h('summary', null, t('hub.skills')), ...rows);
  }

  private statsPanel(): HTMLElement {
    const p = G.profile!;
    const s = p.stats;
    const next = xpForLevel(p.level + 1);
    return h(
      'details',
      { class: 'card' },
      h('summary', null, `${t('hub.stats')} · ${t('hub.xp', { cur: p.xp.toLocaleString('ru-RU'), next: next.toLocaleString('ru-RU') })}`),
      h(
        'div',
        { class: 'kv' },
        h('span', { class: 'dim' }, 'Рейдов'),
        h('span', null, String(s.raids)),
        h('span', { class: 'dim' }, 'Выжил / погиб / пропал'),
        h('span', null, `${s.survived} / ${s.died} / ${s.mia}`),
        h('span', { class: 'dim' }, 'Убийств (в голову)'),
        h('span', null, `${s.kills} (${s.headshots})`),
        h('span', { class: 'dim' }, 'Нанесено урона'),
        h('span', null, String(Math.round(s.damageDealt))),
        h('span', { class: 'dim' }, 'Вынесено добычи'),
        h('span', null, fmtMoney(s.lootValue)),
        h('span', { class: 'dim' }, 'Время в рейдах'),
        h('span', null, formatDuration(s.timeInRaid * 1000)),
      ),
    );
  }

  private debugPanel(): HTMLElement {
    const p = G.profile!;
    return h(
      'div',
      { class: 'card col gap small' },
      h('b', null, 'Отладка'),
      h('div', { class: 'row gap wrap' },
        h('button', { class: 'btn small', onclick: () => (skipTime(3600000), notify('+1 час'), this.rerender()) }, '+1 час'),
        h('button', { class: 'btn small', onclick: () => (addCurrency(items(), p.stash, 'K', 1000000), this.rerender()) }, t('debug.money')),
        h('button', { class: 'btn small', onclick: () => ((p.xp = xpForLevel(p.level + 1)), (p.level += 1), this.rerender()) }, t('debug.level')),
        h('button', { class: 'btn small', onclick: () => { for (const tr of Object.values(tradersOf(p))) { tr.rep += 0.2; tr.spent += 1000000; } this.rerender(); } }, '+лояльность'),
        // Директор: выдать «Хозяина завода» сразу (предыдущие задания цепочки — выполненными)
        h('button', { class: 'btn small', onclick: () => {
          const st = questsOf(p);
          for (const id of questById('q_qm_4')?.requires ?? []) st[id] = { status: 'completed', progress: st[id]?.progress ?? {} };
          if (!st.q_qm_4) st.q_qm_4 = { status: 'active', progress: {} };
          notify('Задание «Хозяин завода» выдано', 'quest');
          G.saveProfile();
          this.rerender();
        } }, 'Квест Директора'),
        h('button', { class: 'btn small', onclick: () => (unlockMap(p, 'bunker'), notify('Бункер открыт'), G.saveProfile(), this.rerender()) }, 'Открыть бункер'),
      ),
    );
  }

  dispose(): void {
    closeInventoryPopups();
    this.host?.dispose();
    this.host = null;
  }
}
