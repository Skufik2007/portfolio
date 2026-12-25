/** Хаб (убежище): вкладки персонажа, торговцев, барахолки, заданий, убежища и выбора рейда. */
import Phaser from 'phaser';
import { G } from '../core/GameState';
import { items } from '../config/GameData';
import { t } from '../i18n';
import { h, UILayer, fmtMoney } from '../ui/dom';
import { countCurrency } from '../systems/economy/Currency';
import type { HubContext, HubPage } from '../ui/hub/HubPage';
import { RaidSelectPage } from '../ui/hub/RaidSelectPage';
import { openSettings } from '../ui/SettingsPanel';
import { notify } from '../ui/Notifications';
import { CharacterPage } from '../ui/hub/CharacterPage';
import { TradersPage } from '../ui/hub/TradersPage';
import { FleaPage } from '../ui/hub/FleaPage';
import { QuestsPage } from '../ui/hub/QuestsPage';
import { HideoutPage } from '../ui/hub/HideoutPage';
import { hubTick } from '../systems/profile/HubSystems';
import { checkStashAchievements } from '../systems/progression/Achievements';
import { allItems } from '../systems/inventory/Equipment';
import { forEachNested, type ItemInstance } from '../systems/inventory/Item';
import { showWelcome } from '../ui/Hints';
import { StashTutorial } from '../ui/hub/StashTutorial';
import { closeInventoryPopups } from '../ui/inventory/InventoryView';
import { CELL_SIZE_EVENT } from '../ui/inventory/ItemIcons';
import { showRaidLoading } from '../ui/LoadingTips';
import { MAPS } from '../core/AssetManifest';

/** Фабрики вкладок. Системы добавляют свои вкладки при импорте модулей. */
export const hubPageFactories: Array<() => HubPage> = [() => new CharacterPage(), () => new TradersPage(), () => new FleaPage(), () => new QuestsPage(), () => new HideoutPage()];

export class HubScene extends Phaser.Scene {
  private layer!: UILayer;
  private pages: HubPage[] = [];
  private current = 'raid';
  private body!: HTMLDivElement;
  private top!: HTMLDivElement;
  /** Прокрутка текущей страницы: сохраняется при перерисовке (покупка, обновление ассортимента). */
  private pageScroll = 0;
  private scrollPage = '';
  private ctx!: HubContext;

  constructor() {
    super('Hub');
  }

  create(data?: { tab?: string }): void {
    if (!G.profile) {
      this.scene.start('MainMenu');
      return;
    }
    this.pages = [...hubPageFactories.map((f) => f()), new RaidSelectPage()];
    this.current = data?.tab ?? (this.pages.find((p) => p.id === 'character') ? 'character' : 'raid');
    this.layer = new UILayer('hub-layer');
    this.ctx = {
      refresh: () => this.render(),
      goto: (tab) => {
        this.pages.find((x) => x.id === this.current)?.dispose?.();
        this.current = tab;
        this.render();
      },
      startRaid: () => {
        G.saveProfile();
        showRaidLoading(MAPS[G.raidRequest?.mapId ?? '']?.name ?? 'Рейд');
        // дать экрану загрузки отрисоваться до тяжёлой постройки мира
        setTimeout(() => this.scene.start('Raid'), 60);
      },
      toMainMenu: () => {
        G.saveProfile();
        this.scene.start('MainMenu');
      },
    };
    this.render();
    // Окно изменило размер — клетки инвентаря другого размера
    const onCellSize = () => this.render();
    window.addEventListener(CELL_SIZE_EVENT, onCellSize);
    this.events.once('shutdown', () => {
      StashTutorial.stop();
      window.removeEventListener(CELL_SIZE_EVENT, onCellSize);
      for (const p of this.pages) p.dispose?.();
      this.layer.destroy();
    });
    G.audio.playAmbient([{ name: 'music_hub', volume: 0.3 }], true);
    // Периодическое обновление (таймеры крафта, страховка, барахолка, здоровье)
    const tick = () => {
      const p = G.profile;
      if (!p) return;
      const r = hubTick(p);
      // достижения в убежище (деньги, трофеи)
      const all = [...allItems(p.equipment), ...p.stash.items.flatMap((pl) => { const out: ItemInstance[] = []; forEachNested(pl.item, (x) => out.push(x)); return out; })];
      for (const a of checkStashAchievements(p, items(), countCurrency(p.stash, 'K'), (id) => all.some((x) => x.id === id))) notify(`Достижение: ${a.icon} ${a.name}`, 'good', 5000);
      for (const e of r.events) notify(e, 'info');
      if (r.changed) {
        G.saveProfile();
        if (this.current !== 'character') this.render();
      }
    };
    tick();
    this.time.addEvent({ delay: 2000, loop: true, callback: tick });
    showWelcome();
    // после обучения в тире — короткое обучение по схрону
    StashTutorial.maybeStart((tab) => this.ctx.goto(tab));
  }

  private render(): void {
    const p = G.profile;
    if (!p) return;
    // Элементы страницы пересоздаются — висящие подсказки и меню больше не к чему привязывать
    closeInventoryPopups();
    const el = this.layer.el;
    el.innerHTML = '';
    const db = items();
    void db;
    this.top = h(
      'div',
      { class: 'hub-top' },
      ...this.pages.map((pg) =>
        h(
          'button',
          {
            class: `hub-tab ${pg.id === this.current ? 'active' : ''}`,
            dataset: { tab: pg.id },
            onclick: () => {
              this.pages.find((x) => x.id === this.current)?.dispose?.();
              this.current = pg.id;
              this.render();
            },
          },
          pg.title,
        ),
      ),
      h(
        'div',
        { class: 'hub-money' },
        h('span', null, `${p.nickname} · ${t('hub.level', { n: p.level })}`),
        h('span', { class: 'accent' }, fmtMoney(countCurrency(p.stash, 'K'))),
        h('span', null, fmtMoney(countCurrency(p.stash, 'USD'), '$')),
        h('span', null, fmtMoney(countCurrency(p.stash, 'EUR'), '€')),
      ),
      h(
        'button',
        {
          class: 'btn small',
          onclick: () => {
            G.saveProfile();
            notify(t('hub.saved'), 'good');
          },
        },
        t('hub.saveGame'),
      ),
      h('button', { class: 'btn small', onclick: () => openSettings() }, t('menu.settings')),
      h('button', { class: 'btn small ghost', onclick: () => this.ctx.toMainMenu() }, t('hub.mainMenu')),
    );
    this.body = h('div', { class: 'hub-body' });
    const page = this.pages.find((x) => x.id === this.current) ?? this.pages[this.pages.length - 1];
    const pageRoot = h('div', { class: 'hub-page' });
    pageRoot.addEventListener('scroll', () => {
      // после удаления страницы браузер ещё может прислать «прокрутку в 0» — её не учитываем
      if (pageRoot.isConnected) this.pageScroll = pageRoot.scrollTop;
    });
    this.body.appendChild(pageRoot);
    page.render(pageRoot, this.ctx);
    el.appendChild(h('div', { class: 'hub' }, this.top, this.body));
    // Та же вкладка — остаёмся на месте; новая вкладка — сверху
    if (this.scrollPage === page.id) pageRoot.scrollTop = this.pageScroll;
    else {
      this.scrollPage = page.id;
      this.pageScroll = 0;
    }
  }
}
