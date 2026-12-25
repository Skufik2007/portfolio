/**
 * Оверлеи рейда (DOM): инвентарь (Tab, без паузы), обыск контейнеров/тел, бумажная карта (M),
 * задания (J). Инвентарь блокирует движение/стрельбу персонажа, но мир продолжает жить.
 */
import type Phaser from 'phaser';
import tilesJson from '../../data/tiles.json';
import { items } from '../../config/GameData';
import { G } from '../../core/GameState';
import { dist } from '../../core/math';
import { t } from '../../i18n';
import { h, uiRoot } from '../../ui/dom';
import { InventoryView, closeInventoryPopups, refreshTooltip, type InvHost } from '../../ui/inventory/InventoryView';
import { CELL, CELL_SIZE_EVENT } from '../../ui/inventory/ItemIcons';
import { renderBodyMap } from '../../ui/raid/HealthPanel';
import type { Hud } from '../../ui/raid/Hud';
import { characterGrids, allItems } from '../../systems/inventory/Equipment';
import { removeFromSource, type ItemSource } from '../../systems/inventory/InventoryOps';
import type { GridState, ItemInstance } from '../../systems/inventory/Item';
import { useConsumable } from '../../systems/health/UseItem';
import { hint } from '../../ui/Hints';
import { questHooks, questLineProvider, type RaidSession, type SearchTarget } from '../../systems/raid/RaidSession';

export class RaidOverlays {
  private inv: HTMLDivElement | null = null;
  private mapEl: HTMLDivElement | null = null;
  private questEl: HTMLDivElement | null = null;
  private view: InventoryView;
  private openContainers: ItemInstance[] = [];
  private weaponOpen: ItemInstance | null = null;
  private dirty = false;
  private refreshTimer = 0;
  private lastSignature = '';
  /** Шорох при работе с инвентарём (слышно рядом — противник понимает, что игрок занят). */
  private rustleTimer = 0;
  private mouseOver = false;
  /** Окно изменило размер — клетки инвентаря другого размера, перерисовать. */
  private readonly onCellSize = () => (this.dirty = true);

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly session: RaidSession,
    private readonly hud: Hud,
  ) {
    this.view = new InventoryView(this.makeHost());
    window.addEventListener(CELL_SIZE_EVENT, this.onCellSize);
    session.onOpenSearch = () => {
      hint('firstSearch');
      this.openInventory();
    };
  }

  private get w() {
    return this.session.world;
  }

  private playerGrids(): Set<GridState> {
    const set = new Set<GridState>();
    const eq = this.w.player.equipment;
    const visit = (it: ItemInstance | null) => {
      if (!it) return;
      for (const g of it.grids ?? []) {
        set.add(g);
        for (const p of g.items) visit(p.item);
      }
    };
    Object.values(eq.slots).forEach((it) => visit(it));
    for (const g of eq.pockets) {
      set.add(g);
      for (const p of g.items) visit(p.item);
    }
    return set;
  }

  private makeHost(): InvHost {
    const s = this.session;
    return {
      inRaid: true,
      playerEq: this.w.player.equipment,
      isKnown: (it) => s.isKnown(it),
      changed: () => {
        this.w.player.markInventoryChanged();
        this.dirty = true;
      },
      otherTargets: () => this.searchGrids().map((g) => ({ grid: g.grid, owner: g.owner })),
      playerTargets: () => characterGrids(this.w.player.equipment, { includeSecure: true }).map((r) => ({ grid: r.grid, owner: r.owner })),
      isPlayerSource: (src) => {
        if (src.kind === 'slot') return src.eq === this.w.player.equipment;
        if (src.kind === 'grid') return this.playerGrids().has(src.grid);
        if (src.kind === 'weaponSlot') return allItems(this.w.player.equipment).includes(src.weapon);
        return false;
      },
      dropToGround: (item, src) => {
        removeFromSource(src, item);
        this.w.dropItem(this.w.player, item);
        this.w.sounds.emit('pickup', this.w.player.x, this.w.player.y, this.w.player.id, this.w.time);
      },
      examine: (it) => s.examine(it),
      use: (it) => {
        useConsumable(this.w, this.w.player, it);
        this.dirty = true;
      },
      loadAmmo: (mag, ammo, src) => s.startLoadAmmo(mag, ammo, src),
      unload: (mag) => s.startUnload(mag),
      openContainer: (it) => {
        if (!this.openContainers.includes(it)) this.openContainers.push(it);
        this.dirty = true;
      },
      openWeapon: (it) => {
        this.weaponOpen = it;
        this.dirty = true;
      },
      isHidden: (it) => {
        const st = s.search;
        if (!st) return false;
        return s.searchItems(st).includes(it) && s.isHidden(st, it);
      },
      isSearchingNow: (it) => {
        const st = s.search;
        return !!st && s.searchingNow(st) === it;
      },
      onTaken: (it, from) => {
        const own = from.kind === 'slot' ? from.eq === this.w.player.equipment : from.kind === 'grid' ? this.playerGrids().has(from.grid) : from.kind === 'weaponSlot';
        if (!own) {
          s.markTaken(it);
          G.bus.emit('item_picked', { characterId: 'player', defId: it.id, uid: it.uid, fir: true });
        }
      },
      priceOf: (it) => (s.isKnown(it) ? items().get(it.id).price * it.count : null),
      extraActions: (it, src) => {
        const def = items().get(it.id);
        if (def.category !== 'quest') return [];
        const zones = s.currentQuestZones().filter((z) => questHooks.placeable(it.id, z.id));
        if (!zones.length) return [];
        return [{ label: `Установить (${zones[0].name})`, run: () => s.placeQuestItem(it, src as ItemSource) }];
      },
    };
  }

  /** Сетки текущей цели обыска. */
  private searchGrids(): Array<{ grid: GridState; owner: ItemInstance | null }> {
    const st = this.session.search;
    if (!st) return [];
    if (st.kind === 'container') return [{ grid: st.c.grid, owner: null }];
    return characterGrids(st.b.character.equipment).map((r) => ({ grid: r.grid, owner: r.owner }));
  }

  // ===================== Управление =====================
  handleInput(): void {
    const input = G.input;
    if (input.pressed('inventory')) {
      if (this.inv) this.closeInventory();
      else this.openInventory();
    }
    if (input.pressed('map')) this.toggleMap();
    if (input.pressed('quests')) this.toggleQuests();
  }

  anyOpen(): boolean {
    return !!(this.inv || this.mapEl || this.questEl);
  }

  closeAll(): void {
    this.closeInventory();
    this.mapEl?.remove();
    this.mapEl = null;
    this.questEl?.remove();
    this.questEl = null;
  }

  /** Открыт инвентарь — персонаж не двигается и не стреляет (мир не на паузе). */
  blocksGameplay(): boolean {
    return !!this.inv;
  }

  mouseCaptured(): boolean {
    return this.mouseOver || !!this.inv || !!this.mapEl;
  }

  openInventory(): void {
    if (!this.inv) {
      this.rustleTimer = 0;
      this.inv = h('div', { class: 'inv-overlay scroll' });
      this.inv.addEventListener('mouseenter', () => (this.mouseOver = true));
      this.inv.addEventListener('mouseleave', () => (this.mouseOver = false));
      uiRoot().appendChild(this.inv);
      this.w.player.intent.fire = false;
    }
    this.dirty = true;
    this.render();
  }

  /** Открыто ли окно инвентаря (своего или обыска). */
  get inventoryOpen(): boolean {
    return !!this.inv;
  }

  closeInventory(): void {
    closeInventoryPopups();
    this.inv?.remove();
    this.inv = null;
    this.mouseOver = false;
    this.openContainers = [];
    this.weaponOpen = null;
    this.session.closeSearch();
    // патроны заряжаются и выщелкиваются только при открытом окне инвентаря (своего или обыска)
    this.session.magLoader.cancel();
  }

  update(dt: number): void {
    if (!this.inv) return;
    this.rustleTimer -= dt;
    if (this.rustleTimer <= 0 && this.w.player.alive) {
      this.rustleTimer = 2;
      const p = this.w.player;
      this.w.sounds.emit('search', p.x, p.y, p.id, this.w.time, { radiusMult: 0.6, tag: 'inventory' });
    }
    this.refreshTimer -= dt;
    // Перерисовываем только при изменениях: постоянная перерисовка пересоздаёт элементы
    // под курсором, и тултипы с характеристиками не успевали появиться.
    if (this.dirty || this.refreshTimer <= 0) {
      this.refreshTimer = 0.2;
      const sig = this.stateSignature();
      if (this.dirty || sig !== this.lastSignature) {
        this.lastSignature = sig;
        this.render();
      }
    }
    if (!this.w.player.alive) this.closeInventory();
  }

  /** Сводка состояния, от которого зависит содержимое инвентаря в рейде. */
  private stateSignature(): string {
    const s = this.session;
    const w = this.w;
    const p = w.player;
    const st = s.search;
    let search = '';
    if (st?.kind === 'container') search = `c:${st.c.id}:${st.c.revealed.size}:${st.c.searched}`;
    else if (st) search = `b:${st.b.id}:${(st.b.character.tags.revealed as Set<string> | undefined)?.size ?? 0}:${st.b.searched}`;
    const near = w.groundItems
      .filter((g) => dist(g.x, g.y, p.x, p.y) < w.grid.tileSize * 1.6)
      .map((g) => g.id)
      .join(',');
    // Во время зарядки/разрядки меняются количества патронов — обновляем 5 раз в секунду
    const loading = s.magLoader.busy ? Math.floor(w.time * 5) : '';
    return `${search}|${near}|${p.action?.kind ?? ''}|${s.knownCount}|${loading}`;
  }

  private render(): void {
    if (!this.inv) return;
    this.dirty = false;
    const w = this.w;
    const p = w.player;
    const v = this.view;
    const scroll = this.inv.scrollTop;
    this.inv.innerHTML = '';
    const lim = w.weightLimits(p);
    // Экипировка не сжимается: иначе длинная подсказка справа выдавливает карманы и контейнеры под слоты
    const left = h(
      'div',
      { class: 'col gap', style: 'flex-shrink:0' },
      // здоровье — под слотами экипировки (там пусто), так инвентарь ниже и помещается на ноутбуке
      v.equipmentPanel(p.equipment, { title: t('inv.title'), showQuick: true, weight: p.weight, weightLimit: lim.light, underSlots: renderBodyMap(p.health, { weight: p.weight, weightLimit: lim.light }) }),
      this.session.magLoader.busy ? h('div', { class: 'accent small' }, t('raid.loadingAmmo')) : null,
    );
    const right = h('div', { class: 'col gap', style: 'flex:1 1 320px;min-width:320px' });
    const st = this.session.search;
    if (st) right.appendChild(this.searchPanel(st));
    // Земля рядом
    const near = w.groundItems.filter((g) => dist(g.x, g.y, p.x, p.y) < w.grid.tileSize * 1.6);
    const groundBox = h('div', { class: 'col gap' }, h('div', { class: 'inv-section-title' }, t('inv.ground')), v.groundEl('Бросьте сюда, чтобы выбросить'));
    if (near.length) {
      const list = h('div', { class: 'row gap wrap', style: 'max-width:480px' });
      for (const g of near) {
        const def = items().get(g.item.id);
        const holder = h('div', { style: `position:relative;width:${def.w * CELL}px;height:${def.h * CELL}px` });
        const src: ItemSource = {
          kind: 'external',
          remove: () => {
            const i = w.groundItems.indexOf(g);
            if (i >= 0) w.groundItems.splice(i, 1);
          },
        };
        holder.appendChild(v.itemEl(g.item, src, 0, 0, false));
        list.appendChild(holder);
      }
      groundBox.appendChild(list);
    }
    right.appendChild(groundBox);
    for (const c of this.openContainers) {
      right.appendChild(
        h(
          'div',
          { class: 'panel col gap' },
          h('div', { class: 'row gap' }, h('b', { class: 'grow' }, items().get(c.id).name), h('button', { class: 'btn small', onclick: () => ((this.openContainers = this.openContainers.filter((x) => x !== c)), (this.dirty = true)) }, '✕')),
          h('div', { class: 'row gap wrap' }, ...(c.grids ?? []).map((g) => v.gridEl(g, c))),
        ),
      );
    }
    if (this.weaponOpen) {
      right.appendChild(
        h('div', { class: 'panel col gap' }, h('div', { class: 'row gap' }, h('span', { class: 'grow' }), h('button', { class: 'btn small', onclick: () => ((this.weaponOpen = null), (this.dirty = true)) }, '✕')), v.weaponPanel(this.weaponOpen)),
      );
    }
    right.appendChild(h('div', { class: 'small dim' }, 'Наведите курсор на предмет — характеристики. ПКМ — действия (в т.ч. «Осмотреть»), двойной клик — осмотреть/открыть/использовать, Ctrl+клик — быстро переложить, R при перетаскивании — повернуть, Shift+перетаскивание — разделить стак. Tab — закрыть.'));
    this.inv.appendChild(left);
    this.inv.appendChild(right);
    this.inv.scrollTop = scroll;
    refreshTooltip();
  }

  private searchPanel(st: SearchTarget): HTMLElement {
    const v = this.view;
    const s = this.session;
    if (st.kind === 'container') {
      const hidden = st.c.grid.items.filter((pl) => s.isHidden(st, pl.item)).length;
      return h(
        'div',
        { class: 'panel col gap' },
        h('div', { class: 'row gap' }, h('b', { class: 'grow' }, st.c.name), hidden ? h('span', { class: 'accent small' }, `${t('raid.searching')} (${hidden})`) : null),
        v.gridEl(st.c.grid, null),
      );
    }
    const b = st.b;
    const rev = (b.character.tags.revealed as Set<string> | undefined) ?? new Set<string>();
    const hidden = s.searchItems(st).filter((it) => !b.searched && !rev.has(it.uid)).length;
    return h(
      'div',
      { class: 'panel col gap' },
      h('div', { class: 'row gap' }, h('b', { class: 'grow' }, `${b.character.name} (${t(`factions.${b.character.faction}`)})`), hidden ? h('span', { class: 'accent small' }, `${t('raid.searching')} (${hidden})`) : null),
      v.equipmentPanel(b.character.equipment),
    );
  }

  // ===================== Карта =====================
  private toggleMap(): void {
    if (this.mapEl) {
      this.mapEl.remove();
      this.mapEl = null;
      return;
    }
    const w = this.w;
    const hasMap = allItems(w.player.equipment).some((it) => it.id === `map_${w.map.id}`);
    if (!hasMap && !G.casual) {
      this.hud.message(t('raid.noMap'), 2);
      return;
    }
    const g = w.grid;
    const scale = 3;
    const canvas = document.createElement('canvas');
    canvas.width = g.width * scale;
    canvas.height = g.height * scale;
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    const surfColors: Record<string, string> = {};
    for (const tile of tilesJson.tiles) if ('surface' in tile && tile.surface) surfColors[tile.surface as string] = surfColors[tile.surface as string] ?? tile.paint.base;
    for (let y = 0; y < g.height; y++)
      for (let x = 0; x < g.width; x++) {
        const i = g.idx(x, y);
        const wmat = g.wall[i] ? g.materials[g.wall[i] - 1] : null;
        ctx.fillStyle = wmat ? (wmat.id === 'tree' ? '#2a3a22' : wmat.opaque ? '#3a3024' : '#6a6050') : (surfColors[g.surfaces[g.surface[i]].id] ?? '#555');
        ctx.fillRect(x * scale, y * scale, scale, scale);
      }
    ctx.font = '12px Segoe UI';
    ctx.fillStyle = '#1a140c';
    const labels: Array<[string, number, number]> = [
      ['ЛЕС', 40, 40],
      ['ДЕРЕВНЯ', 150, 20],
      ['АЗС', 80, 104],
      ['Ж/Д УЗЕЛ', 30, 150],
      ['ЗАВОД «ХИММАШ»', 140, 142],
    ];
    if (w.map.id === 'zone_north') for (const [txt, x, y] of labels) ctx.fillText(txt, x * scale, y * scale);
    if (w.map.id === 'bunker')
      for (const [txt, x, y] of [
        ['КАЗАРМА', 24, 8],
        ['АРСЕНАЛ', 82, 8],
        ['ГЕНЕРАТОРЫ', 30, 35],
        ['КОМАНДНЫЙ ЦЕНТР', 66, 35],
        ['СКЛАД', 32, 70],
        ['ЛАБОРАТОРИЯ', 68, 70],
        ['ДОК', 30, 103],
      ] as Array<[string, number, number]>)
        ctx.fillText(txt, x * scale, y * scale);
    ctx.fillStyle = '#6a1a10';
    for (const ex of w.map.extracts) {
      ctx.fillRect((ex.rect.x / g.tileSize) * scale, (ex.rect.y / g.tileSize) * scale, (ex.rect.w / g.tileSize) * scale, (ex.rect.h / g.tileSize) * scale);
      ctx.fillText(ex.name, (ex.rect.x / g.tileSize) * scale + 4, (ex.rect.y / g.tileSize) * scale - 3);
    }
    if (G.casual) {
      ctx.fillStyle = '#0060ff';
      ctx.beginPath();
      ctx.arc((w.player.x / g.tileSize) * scale, (w.player.y / g.tileSize) * scale, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    this.mapEl = h('div', { class: 'paper-map', onclick: () => this.toggleMap() }, canvas);
    uiRoot().appendChild(this.mapEl);
  }

  private toggleQuests(): void {
    if (this.questEl) {
      this.questEl.remove();
      this.questEl = null;
      return;
    }
    const lines = questLineProvider.lines();
    this.questEl = h(
      'div',
      { class: 'panel', style: 'position:absolute;right:16px;top:60px;width:380px;max-height:70vh;overflow:auto' },
      h('h3', null, t('hub.quests')),
      lines.length ? null : h('div', { class: 'dim small' }, 'Нет активных заданий'),
      ...lines.map((q) => h('div', { style: 'margin-bottom:8px' }, h('b', { class: 'small' }, q.title), ...q.objectives.map((o) => h('div', { class: 'small dim' }, `• ${o}`)))),
    );
    uiRoot().appendChild(this.questEl);
  }

  destroy(): void {
    window.removeEventListener(CELL_SIZE_EVENT, this.onCellSize);
    this.closeAll();
    void this.scene;
  }
}
