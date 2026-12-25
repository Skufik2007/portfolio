/**
 * Сеточный инвентарь (DOM): сетки, слоты экипировки, слоты оружия, drag&drop с поворотом (R),
 * подсветка допустимых мест (зелёный/красный), тултипы со статами, контекстное меню (ПКМ),
 * Ctrl+клик — быстрое перемещение, Shift+перетаскивание — разделение стака.
 * Используется в хабе (тайник) и в рейде (Tab, обыск контейнеров и тел).
 */
import { items, ammoCaliberName, type ItemDatabase } from '../../config/GameData';
import { t } from '../../i18n';
import { findSpace } from '../../systems/inventory/Grid';
import { autoPlace, gridAccepts, slotForDef, QUICK_KEYS, type Equipment } from '../../systems/inventory/Equipment';
import { dropOnItemAction, moveItem, splitIntoGrid, weaponSlotAccepts, type ItemSource, type ItemTarget } from '../../systems/inventory/InventoryOps';
import { EQUIP_SLOTS, createItem, itemSize, itemWeight, type EquipSlot, type GridState, type ItemInstance } from '../../systems/inventory/Item';
import { h, numberDialog, uiRoot, fmtMoney } from '../dom';
import { CELL, itemIconUrl } from './ItemIcons';

export interface InvAction {
  label: string;
  run: () => void;
  disabled?: boolean;
}

export interface InvHost {
  inRaid: boolean;
  /** Экипировка игрока (для слотов «Экипировать» и быстрых слотов). */
  playerEq: Equipment | null;
  isKnown(item: ItemInstance): boolean;
  changed(): void;
  /** Цели для Ctrl+клика со стороны игрока (открытый контейнер/тайник). */
  otherTargets(): Array<{ grid: GridState; owner: ItemInstance | null }>;
  /** Цели для Ctrl+клика со стороны контейнера (сетки игрока). */
  playerTargets(): Array<{ grid: GridState; owner: ItemInstance | null }>;
  /** Принадлежит ли источник игроку (для Ctrl+клика). */
  isPlayerSource(src: ItemSource): boolean;
  dropToGround?(item: ItemInstance, src: ItemSource): void;
  discard?(item: ItemInstance, src: ItemSource): void;
  examine?(item: ItemInstance): void;
  use?(item: ItemInstance, src: ItemSource): void;
  loadAmmo?(mag: ItemInstance, ammo: ItemInstance, src: ItemSource): void;
  unload?(mag: ItemInstance, src: ItemSource): void;
  openContainer?(item: ItemInstance): void;
  openWeapon?(item: ItemInstance): void;
  isHidden?(item: ItemInstance): boolean;
  /** Этот скрытый предмет обыскивается прямо сейчас. */
  isSearchingNow?(item: ItemInstance): boolean;
  extraActions?(item: ItemInstance, src: ItemSource): InvAction[];
  /** Предмет взят из внешнего источника (тело/контейнер) — например, пометить FIR. */
  onTaken?(item: ItemInstance, from: ItemSource, to: ItemTarget): void;
  /** Показ цены в тултипе. */
  priceOf?(item: ItemInstance): number | null;
  /** Подсветка по фильтру/поиску. */
  matches?(item: ItemInstance): boolean;
}

type Zone =
  | { kind: 'grid'; grid: GridState; owner: ItemInstance | null; cell: number }
  | { kind: 'slot'; eq: Equipment; slot: EquipSlot }
  | { kind: 'weaponSlot'; weapon: ItemInstance; slot: string }
  | { kind: 'ground' };

interface ItemRef {
  item: ItemInstance;
  src: ItemSource;
  view: InventoryView;
}

const zones = new WeakMap<HTMLElement, Zone>();
const itemRefs = new WeakMap<HTMLElement, ItemRef>();

// ================== Тултип ==================
let tooltipEl: HTMLDivElement | null = null;
let tooltipTimer = 0;
/** Предмет, для которого показан тултип (uid). */
let tooltipUid: string | null = null;
const TOOLTIP_DELAY_MS = 350;
/** Последняя позиция мыши — чтобы восстановить тултип после перерисовки инвентаря. */
const lastMouse = { x: -1, y: -1 };
window.addEventListener('pointermove', (e) => {
  lastMouse.x = e.clientX;
  lastMouse.y = e.clientY;
});

function hideTooltip(): void {
  window.clearTimeout(tooltipTimer);
  tooltipEl?.remove();
  tooltipEl = null;
  tooltipUid = null;
}

/** Разместить всплывающую карточку у курсора, не вылезая за окно. */
export function placeFloating(el: HTMLElement, x: number, y: number): void {
  const r = el.getBoundingClientRect();
  el.style.left = `${Math.max(4, Math.min(window.innerWidth - r.width - 4, x + 14))}px`;
  el.style.top = `${Math.max(4, Math.min(window.innerHeight - r.height - 4, y + 14))}px`;
}

function showTooltip(ref: ItemRef, x: number, y: number): void {
  hideTooltip();
  const el = buildTooltip(ref);
  uiRoot().appendChild(el);
  placeFloating(el, x, y);
  tooltipEl = el;
  tooltipUid = ref.item.uid;
}

function scheduleTooltip(ref: ItemRef, x: number, y: number): void {
  window.clearTimeout(tooltipTimer);
  tooltipTimer = window.setTimeout(() => {
    if (!drag) showTooltip(ref, x, y);
  }, TOOLTIP_DELAY_MS);
}

/**
 * Карточка с характеристиками при наведении на произвольный элемент (строки торговцев,
 * барахолки, рецептов), а не только на ячейку инвентаря.
 */
export function attachItemTooltip(el: HTMLElement, build: () => HTMLDivElement): void {
  el.addEventListener('mouseenter', () => {
    window.clearTimeout(tooltipTimer);
    tooltipTimer = window.setTimeout(() => {
      if (drag || !el.isConnected) return;
      hideTooltip();
      const tip = build();
      uiRoot().appendChild(tip);
      placeFloating(tip, lastMouse.x, lastMouse.y);
      tooltipEl = tip;
    }, TOOLTIP_DELAY_MS);
  });
  el.addEventListener('mousemove', () => {
    if (tooltipEl && tooltipUid === null) placeFloating(tooltipEl, lastMouse.x, lastMouse.y);
  });
  el.addEventListener('mouseleave', hideTooltip);
}

/** Подсказка для товара, которого ещё нет в инвентаре: показывается «образец» предмета. */
export function attachSampleTooltip(el: HTMLElement, defId: string): void {
  attachItemTooltip(el, () => itemInfoEl(createItem(items(), defId, { withDefaults: true, examined: true }), { known: true, inRaid: false }));
}

function itemRefAt(x: number, y: number): ItemRef | null {
  const el = document.elementFromPoint(x, y)?.closest('.item');
  return el ? (itemRefs.get(el as HTMLElement) ?? null) : null;
}

/**
 * Инвентарь перерисован (элементы пересозданы) — тултип привязывается к новому элементу под
 * курсором: тот же предмет — обновляем содержимое (например, после осмотра), другой — показываем заново.
 */
export function refreshTooltip(): void {
  if (drag || lastMouse.x < 0) return;
  const ref = itemRefAt(lastMouse.x, lastMouse.y);
  if (!ref) {
    hideTooltip();
    return;
  }
  if (tooltipEl && tooltipUid === ref.item.uid) {
    const el = buildTooltip(ref);
    el.style.left = tooltipEl.style.left;
    el.style.top = tooltipEl.style.top;
    tooltipEl.replaceWith(el);
    tooltipEl = el;
    return;
  }
  hideTooltip();
  scheduleTooltip(ref, lastMouse.x, lastMouse.y);
}

function row(k: string, v: string): HTMLElement {
  return h('div', { class: 't-row' }, h('span', { class: 'dim' }, k), h('span', null, v));
}

function buildTooltip(ref: ItemRef): HTMLDivElement {
  const host = ref.view.host;
  const known = host.isKnown(ref.item);
  return itemInfoEl(ref.item, {
    known,
    inRaid: host.inRaid,
    price: known ? (host.priceOf?.(ref.item) ?? null) : null,
    unknownHint: host.examine ? 'ПКМ → «Осмотреть» или двойной клик.' : undefined,
  });
}

export interface ItemInfoOpts {
  known: boolean;
  inRaid: boolean;
  price?: number | null;
  /** Подсказка для неизвестного предмета (как его осмотреть). */
  unknownHint?: string;
  /** Дополнительные строки внизу (например, подсказки клавиш). */
  footer?: string[];
}

/** Карточка с характеристиками предмета: тултип инвентаря и подсказка над предметом на земле. */
export function itemInfoEl(it: ItemInstance, opts: ItemInfoOpts): HTMLDivElement {
  const db = items();
  const def = db.get(it.id);
  const { known, inRaid } = opts;
  const lines: Array<HTMLElement | null> = [];
  const footer = (opts.footer ?? []).map((f) => h('div', { class: 'small accent', style: 'margin-top:4px' }, f));
  lines.push(h('div', { class: 't-name' }, known ? def.name : t('inv.unknown')));
  if (!known) {
    lines.push(h('div', { class: 'dim' }, 'Осмотрите предмет, чтобы узнать, что это.'));
    if (opts.unknownHint) lines.push(h('div', { class: 'small accent' }, opts.unknownHint));
    return h('div', { class: 'tooltip' }, ...lines, ...footer);
  }
  lines.push(row('Вес', `${itemWeight(db, it).toFixed(2)} кг`));
  if (opts.price) lines.push(row('Цена', fmtMoney(opts.price)));
  if (it.fir) lines.push(h('div', { class: 'good small' }, t('inv.fir')));
  if (it.insured) lines.push(h('div', { class: 'small', style: 'color:#9ac0e0' }, 'Застраховано'));
  if (it.issued) lines.push(h('div', { class: 'small dim' }, 'Казённое: со склада, торговцы не покупают'));
  if (def.ammo) {
    const a = def.ammo;
    lines.push(row('Калибр', ammoCaliberName(a.caliber)));
    lines.push(row('Урон', a.pellets ? `${a.damage}×${a.pellets}` : String(a.damage)));
    lines.push(row('Пробитие', String(a.penetration)));
    lines.push(row('Урон броне', `${a.armorDamage}%`));
    lines.push(row('Скорость', `${a.speed} м/с`));
    if (a.tracer) lines.push(h('div', { class: 'accent small' }, 'Трассирующий'));
  }
  if (def.weapon) {
    const w = def.weapon;
    lines.push(row('Калибр', ammoCaliberName(w.caliber)));
    lines.push(row('Темп', `${w.rpm} выстр/мин`));
    lines.push(row('Режимы', w.fireModes.map((m) => ({ single: 'одиночный', burst: 'очередь', auto: 'авто' })[m]).join(', ')));
    lines.push(row('Эргономика', String(w.ergonomics)));
    lines.push(row('Отдача', `${w.verticalRecoil} / ${w.horizontalRecoil}`));
    lines.push(row('Кучность', `${w.accuracyMoa} MOA`));
    lines.push(row('Износ', `${Math.round(it.dur ?? 100)}/${it.maxDur ?? 100}`));
    if (w.internalMag) lines.push(row('Встроенный магазин', inRaid ? '?' : `${it.ammo?.length ?? 0}/${w.internalMag}`));
    else if (it.mag) lines.push(row('Магазин', db.get(it.mag.id).short));
    const mods = Object.values(it.mods ?? {}).filter(Boolean) as ItemInstance[];
    if (mods.length) lines.push(h('div', { class: 'small dim' }, `Модули: ${mods.map((m) => db.get(m.id).short).join(', ')}`));
  }
  if (def.magazine) {
    lines.push(row('Калибр', ammoCaliberName(def.magazine.caliber)));
    const n = it.ammo?.length ?? 0;
    lines.push(row('Патронов', inRaid ? `?/${def.magazine.capacity}` : `${n}/${def.magazine.capacity}`));
    lines.push(row('Эргономика', String(def.magazine.ergonomics)));
  }
  if (def.mod) {
    const m = def.mod;
    if (m.ergonomics) lines.push(row('Эргономика', `${m.ergonomics > 0 ? '+' : ''}${m.ergonomics}`));
    if (m.recoilPct) lines.push(row('Отдача', `${m.recoilPct > 0 ? '+' : ''}${m.recoilPct}%`));
    if (m.suppressor) lines.push(h('div', { class: 'small accent' }, 'Глушитель'));
    if (m.flashlight) lines.push(h('div', { class: 'small' }, 'Фонарь (T)'));
    if (m.laser) lines.push(h('div', { class: 'small' }, 'ЛЦУ: меньше разброс от бедра'));
    if (m.scope) lines.push(row('Вынос прицела', `+${Math.round(m.scope.lookAhead * 100)}%`));
  }
  if (def.armor) {
    const a = def.armor;
    lines.push(row('Класс защиты', String(a.class)));
    lines.push(row('Прочность', `${(it.dur ?? a.durability).toFixed(1)}/${it.maxDur ?? a.durability}`));
    lines.push(row('Материал', ({ aramid: 'арамид', steel: 'сталь', ceramic: 'керамика', uhmwpe: 'полиэтилен', titanium: 'титан', combined: 'комбинированный' } as Record<string, string>)[a.material] ?? a.material));
    lines.push(row('Зоны', a.zones.map((z) => ({ thorax: 'грудь', stomach: 'живот', arms: 'руки', head: 'голова', ears: 'уши', face: 'лицо' })[z] ?? z).join(', ')));
    lines.push(row('Штраф скорости/эрг.', `−${a.movementPenalty}% / −${a.ergonomicsPenalty}`));
  }
  if (def.med) {
    const m = def.med;
    if (m.kind === 'medkit') lines.push(row('Ресурс', `${Math.round(it.res ?? m.resource)}/${m.resource}`));
    else if (m.resource > 1) lines.push(row('Применений', `${it.res ?? m.resource}/${m.resource}`));
    lines.push(row('Время применения', `${m.useTime} с`));
    if (m.cures?.length) lines.push(h('div', { class: 'small dim' }, `Лечит: ${m.cures.map((c) => ({ lightBleed: 'лёгкое кровотечение', heavyBleed: 'тяжёлое кровотечение', fracture: 'перелом', pain: 'боль', blacked: 'разрушенную часть тела' })[c] ?? c).join(', ')}`));
  }
  if (def.food) lines.push(row('Энергия / вода', `${def.food.energy >= 0 ? '+' : ''}${def.food.energy} / ${def.food.hydration >= 0 ? '+' : ''}${def.food.hydration}`));
  if (def.key) lines.push(row('Использований', `${it.res ?? def.key.uses}`));
  if (def.grids) lines.push(row('Вместимость', def.grids.map((g) => `${g.w}×${g.h}`).join(', ')));
  if (def.headphones) lines.push(row('Слух', `×${def.headphones.hearingMult}`));
  if (def.grenade) lines.push(row('Запал', `${def.grenade.fuse} с`));
  if (def.melee) lines.push(row('Урон', String(def.melee.damage)));
  if (def.desc) lines.push(h('div', { class: 'small dim', style: 'margin-top:4px' }, def.desc));
  return h('div', { class: 'tooltip' }, ...lines, ...footer);
}

// ================== Контекстное меню ==================
let menuEl: HTMLDivElement | null = null;
function closeMenu(): void {
  menuEl?.remove();
  menuEl = null;
}

function openMenu(actions: InvAction[], x: number, y: number): void {
  closeMenu();
  if (!actions.length) return;
  menuEl = h(
    'div',
    { class: 'ctx-menu', style: `left:${Math.min(window.innerWidth - 190, x)}px;top:${Math.min(window.innerHeight - actions.length * 30 - 10, y)}px` },
    ...actions.map((a) =>
      h(
        'div',
        {
          class: a.disabled ? 'disabled' : '',
          onclick: (e: MouseEvent) => {
            e.stopPropagation();
            if (a.disabled) return;
            closeMenu();
            a.run();
          },
        },
        a.label,
      ),
    ),
  );
  uiRoot().appendChild(menuEl);
}

window.addEventListener('pointerdown', (e) => {
  if (menuEl && !menuEl.contains(e.target as Node)) closeMenu();
});

// ================== Перетаскивание ==================
interface DragState {
  ref: ItemRef;
  el: HTMLElement;
  ghost: HTMLDivElement | null;
  startX: number;
  startY: number;
  /** Смещение хвата в клетках от левого верхнего угла. */
  grabX: number;
  grabY: number;
  r: boolean;
  split: boolean;
  hl: HTMLDivElement | null;
  hlItem: HTMLElement | null;
  lastX: number;
  lastY: number;
}

let drag: DragState | null = null;

function ghostSize(ref: ItemRef, r: boolean): [number, number] {
  const def = items().get(ref.item.id);
  const [w, hh] = itemSize(def, r);
  return [w * CELL, hh * CELL];
}

function updateGhost(): void {
  if (!drag) return;
  if (!drag.ghost) {
    const [gw, gh] = ghostSize(drag.ref, drag.r);
    drag.ghost = h('div', { class: 'drag-ghost', style: `width:${gw}px;height:${gh}px` }, h('img', { src: itemIconUrl(drag.ref.item, drag.r) }));
    uiRoot().appendChild(drag.ghost);
    drag.el.style.opacity = '0.35';
  }
  const [gw, gh] = ghostSize(drag.ref, drag.r);
  drag.ghost.style.width = `${gw}px`;
  drag.ghost.style.height = `${gh}px`;
  (drag.ghost.firstChild as HTMLImageElement).src = itemIconUrl(drag.ref.item, drag.r);
  drag.ghost.style.left = `${drag.lastX - drag.grabX * CELL - CELL / 2}px`;
  drag.ghost.style.top = `${drag.lastY - drag.grabY * CELL - CELL / 2}px`;
}

function clearHighlight(): void {
  if (!drag) return;
  drag.hl?.remove();
  drag.hl = null;
  if (drag.hlItem) drag.hlItem.style.outline = '';
  drag.hlItem = null;
  document.querySelectorAll('.slot.drop-ok, .slot.drop-bad').forEach((e) => e.classList.remove('drop-ok', 'drop-bad'));
}

interface HitResult {
  target: ItemTarget | null;
  ok: boolean;
  zoneEl: HTMLElement | null;
  itemEl: HTMLElement | null;
  ground?: boolean;
  gridCell?: { x: number; y: number; cell: number };
}

function hitTest(x: number, y: number): HitResult {
  if (!drag) return { target: null, ok: false, zoneEl: null, itemEl: null };
  const db = items();
  const els = document.elementsFromPoint(x, y) as HTMLElement[];
  for (const el of els) {
    if (el === drag.ghost || drag.ghost?.contains(el)) continue;
    const ir = itemRefs.get(el);
    if (ir && ir.item !== drag.ref.item) {
      const act = dropOnItemAction(db, ir.item, drag.ref.item);
      if (act) return { target: { kind: 'item', item: ir.item }, ok: true, zoneEl: null, itemEl: el };
      continue; // падаем на сетку под предметом
    }
    const z = zones.get(el);
    if (!z) continue;
    if (z.kind === 'ground') return { target: null, ok: true, zoneEl: el, itemEl: null, ground: true };
    if (z.kind === 'slot') {
      const cur = z.eq.slots[z.slot];
      const accepts = slotForDef(db.get(drag.ref.item.id)).includes(z.slot);
      return { target: { kind: 'slot', eq: z.eq, slot: z.slot }, ok: accepts && (!cur || cur === drag.ref.item), zoneEl: el, itemEl: null };
    }
    if (z.kind === 'weaponSlot') {
      const cur = z.slot === 'magazine' ? z.weapon.mag : z.weapon.mods?.[z.slot];
      return { target: { kind: 'weaponSlot', weapon: z.weapon, slot: z.slot }, ok: weaponSlotAccepts(db, z.weapon, z.slot, drag.ref.item) && !cur, zoneEl: el, itemEl: null };
    }
    const rect = el.getBoundingClientRect();
    const gx = Math.round((x - rect.left) / z.cell - drag.grabX - 0.5);
    const gy = Math.round((y - rect.top) / z.cell - drag.grabY - 0.5);
    const def = db.get(drag.ref.item.id);
    const [w, hh] = itemSize(def, drag.r);
    const inside = gx >= 0 && gy >= 0 && gx + w <= z.grid.w && gy + hh <= z.grid.h;
    let ok = inside && gridAccepts(db, { grid: z.grid, owner: z.owner }, drag.ref.item);
    if (ok) {
      for (const p of z.grid.items) {
        if (p.item === drag.ref.item) continue;
        const [pw, ph] = itemSize(db.get(p.item.id), p.r);
        if (gx < p.x + pw && gx + w > p.x && gy < p.y + ph && gy + hh > p.y) {
          ok = false;
          break;
        }
      }
    }
    return { target: { kind: 'grid', grid: z.grid, owner: z.owner, x: gx, y: gy, r: drag.r }, ok, zoneEl: el, itemEl: null, gridCell: { x: gx, y: gy, cell: z.cell } };
  }
  return { target: null, ok: false, zoneEl: null, itemEl: null };
}

function showHighlight(res: HitResult): void {
  clearHighlight();
  if (!drag) return;
  if (res.itemEl) {
    res.itemEl.style.outline = '2px solid var(--good)';
    drag.hlItem = res.itemEl;
    return;
  }
  if (!res.zoneEl) return;
  const z = zones.get(res.zoneEl);
  if (z?.kind === 'slot' || z?.kind === 'weaponSlot' || z?.kind === 'ground') {
    res.zoneEl.classList.add(res.ok ? 'drop-ok' : 'drop-bad');
    return;
  }
  if (res.gridCell) {
    const def = items().get(drag.ref.item.id);
    const [w, hh] = itemSize(def, drag.r);
    const c = res.gridCell.cell;
    drag.hl = h('div', { class: `grid-hl ${res.ok ? 'ok' : 'bad'}`, style: `left:${res.gridCell.x * c}px;top:${res.gridCell.y * c}px;width:${w * c}px;height:${hh * c}px` });
    res.zoneEl.appendChild(drag.hl);
  }
}

window.addEventListener('pointermove', (e) => {
  if (!drag) return;
  drag.lastX = e.clientX;
  drag.lastY = e.clientY;
  if (!drag.ghost && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 5) return;
  hideTooltip();
  updateGhost();
  showHighlight(hitTest(e.clientX, e.clientY));
});

window.addEventListener(
  'keydown',
  (e) => {
    if (!drag?.ghost) return;
    if (e.code === 'KeyR') {
      e.preventDefault();
      e.stopPropagation();
      const def = items().get(drag.ref.item.id);
      if (def.w !== def.h) {
        drag.r = !drag.r;
        [drag.grabX, drag.grabY] = [drag.grabY, drag.grabX];
        updateGhost();
        showHighlight(hitTest(drag.lastX, drag.lastY));
      }
    } else if (e.code === 'Escape') {
      endDrag();
    }
  },
  true,
);

function endDrag(): void {
  if (!drag) return;
  clearHighlight();
  drag.ghost?.remove();
  drag.el.style.opacity = '';
  drag = null;
}

window.addEventListener('pointerup', (e) => {
  if (!drag) return;
  const d = drag;
  if (!d.ghost) {
    endDrag();
    return;
  }
  const res = hitTest(e.clientX, e.clientY);
  endDrag();
  void d.ref.view.performDrop(d.ref, res, d.split);
});

// ================== Представление ==================
/** Примерная наполненность магазина: пуст / мало / половина / полный. */
function magFillLabel(n: number, cap: number): string {
  if (n <= 0) return 'пуст';
  const f = n / Math.max(1, cap);
  return f < 0.35 ? 'мало' : f < 0.8 ? 'полов.' : 'полный';
}

export class InventoryView {
  constructor(readonly host: InvHost) {}

  private get db(): ItemDatabase {
    return items();
  }

  /** Элемент предмета (иконка, короткое имя, количество, пометки). */
  itemEl(item: ItemInstance, src: ItemSource, x: number, y: number, r: boolean, cell = CELL): HTMLElement {
    const def = this.db.get(item.id);
    const [w, hh] = itemSize(def, r);
    const pos = `left:${x * cell}px;top:${y * cell}px;width:${w * cell}px;height:${hh * cell}px`;
    // Ещё не найден при обыске — серая заглушка размером с предмет, без иконки, имени и редкости
    if (this.host.isHidden?.(item)) return h('div', { class: `item searching ${this.host.isSearchingNow?.(item) ? 'now' : ''}`, style: pos });
    const known = this.host.isKnown(item);
    const cls = ['item', `rarity-${def.rarity}`];
    if (!known) cls.push('unknown');
    if (item.fresh) cls.push('fresh');
    const children: Array<HTMLElement | null> = [];
    if (known) children.push(h('img', { src: itemIconUrl(item, r) }));
    if (known) children.push(h('span', { class: 'i-name' }, def.short));
    if (item.count > 1) children.push(h('span', { class: 'i-count' }, def.category === 'money' ? item.count.toLocaleString('ru-RU') : String(item.count)));
    else if (def.magazine && !this.host.inRaid) children.push(h('span', { class: 'i-count' }, `${item.ammo?.length ?? 0}/${def.magazine.capacity}`));
    // в рейде точное число не видно — примерная оценка, как при проверке магазина
    else if (def.magazine) children.push(h('span', { class: 'i-count i-fill' }, magFillLabel(item.ammo?.length ?? 0, def.magazine.capacity)));
    else if (def.med?.kind === 'medkit') children.push(h('span', { class: 'i-count' }, String(Math.round(item.res ?? def.med.resource))));
    // хирургия, обезбол и прочая многоразовая медицина — оставшиеся применения
    else if (def.med && def.med.resource > 1) children.push(h('span', { class: 'i-count' }, `${item.res ?? def.med.resource}/${def.med.resource}`));
    else if (def.key) children.push(h('span', { class: 'i-count' }, String(item.res ?? def.key.uses)));
    if (def.armor && known) children.push(h('span', { class: 'i-dur' }, `${Math.round(item.dur ?? 0)}/${item.maxDur ?? def.armor.durability}`));
    if (item.fir) children.push(h('span', { class: 'i-fir' }));
    if (item.insured) children.push(h('span', { class: 'i-ins' }, '☂'));
    const el = h('div', { class: cls.join(' '), style: pos }, ...children);
    if (this.host.matches && !this.host.matches(item)) el.style.opacity = '0.25';
    const ref: ItemRef = { item, src, view: this };
    itemRefs.set(el, ref);
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      if (e.ctrlKey) {
        this.quickMove(ref);
        return;
      }
      const rect = el.getBoundingClientRect();
      drag = {
        ref,
        el,
        ghost: null,
        startX: e.clientX,
        startY: e.clientY,
        grabX: Math.min(w - 1, Math.floor((e.clientX - rect.left) / cell)),
        grabY: Math.min(hh - 1, Math.floor((e.clientY - rect.top) / cell)),
        r,
        split: e.shiftKey && item.count > 1,
        hl: null,
        hlItem: null,
        lastX: e.clientX,
        lastY: e.clientY,
      };
    });
    el.addEventListener('dblclick', () => this.defaultAction(ref));
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      hideTooltip();
      openMenu(this.actionsFor(ref), e.clientX, e.clientY);
    });
    el.addEventListener('mouseenter', (e) => scheduleTooltip(ref, e.clientX, e.clientY));
    el.addEventListener('mouseleave', hideTooltip);
    return el;
  }

  /** Сетка с предметами (зона сброса). */
  gridEl(grid: GridState, owner: ItemInstance | null, cell = CELL): HTMLElement {
    const el = h('div', { class: 'grid', style: `width:${grid.w * cell + 2}px;height:${grid.h * cell + 2}px;background-size:${cell}px ${cell}px` });
    zones.set(el, { kind: 'grid', grid, owner, cell });
    const src: ItemSource = { kind: 'grid', grid, owner };
    for (const p of grid.items) el.appendChild(this.itemEl(p.item, src, p.x, p.y, p.r, cell));
    return el;
  }

  /** Слот экипировки. */
  slotEl(eq: Equipment, slot: EquipSlot, wide = false): HTMLElement {
    const it = eq.slots[slot];
    const el = h('div', { class: `slot ${wide ? 'wide' : ''}` }, h('span', { class: 'slot-label' }, t(`inv.slots.${slot}`)));
    zones.set(el, { kind: 'slot', eq, slot });
    if (it) {
      const def = this.db.get(it.id);
      const W = wide ? 5 : 2;
      const H = 2;
      // Вписываем предмет в слот
      // оружие всегда лежит горизонтально (длинное — уменьшается), остальное можно повернуть
      const fitR = !def.weapon && def.w > W && def.h <= W;
      const [iw, ih] = itemSize(def, fitR);
      const scale = Math.min(1, (W * CELL - 4) / (iw * CELL), (H * CELL - 4) / (ih * CELL));
      const itemNode = this.itemEl(it, { kind: 'slot', eq, slot }, 0, 0, fitR, CELL * scale);
      itemNode.style.left = `${(W * CELL - iw * CELL * scale) / 2}px`;
      itemNode.style.top = `${(H * CELL - ih * CELL * scale) / 2}px`;
      el.appendChild(itemNode);
    }
    return el;
  }

  /** Слот модуля/магазина оружия. */
  weaponSlotEl(weapon: ItemInstance, slot: string): HTMLElement {
    const cur = slot === 'magazine' ? weapon.mag : weapon.mods?.[slot];
    const label = ({ muzzle: 'Дульное', handguard: 'Цевьё', grip: 'Рукоятка', stock: 'Приклад', scope: 'Прицел', tactical: 'Тактика', magazine: 'Магазин' } as Record<string, string>)[slot] ?? slot;
    const el = h('div', { class: 'slot', style: `width:${CELL * 2}px;height:${CELL * 2}px` }, h('span', { class: 'slot-label' }, label));
    zones.set(el, { kind: 'weaponSlot', weapon, slot });
    if (cur) {
      const def = this.db.get(cur.id);
      const scale = Math.min(1, (2 * CELL - 4) / (def.w * CELL), (2 * CELL - 4) / (def.h * CELL));
      const node = this.itemEl(cur, { kind: 'weaponSlot', weapon, slot }, 0, 0, false, CELL * scale);
      node.style.left = `${(2 * CELL - def.w * CELL * scale) / 2}px`;
      node.style.top = `${(2 * CELL - def.h * CELL * scale) / 2}px`;
      el.appendChild(node);
    }
    return el;
  }

  groundEl(label: string): HTMLElement {
    const el = h('div', { class: 'slot', style: `width:${CELL * 4}px;height:${CELL * 1.5}px;align-items:center;justify-content:center;font-size:12px;color:var(--dim)` }, label);
    zones.set(el, { kind: 'ground' });
    return el;
  }

  /** Панель экипировки: слоты + сетки разгрузки/карманов/рюкзака/контейнера + быстрые слоты. */
  equipmentPanel(eq: Equipment, opts: { title?: string; showQuick?: boolean; weight?: number; weightLimit?: number; underSlots?: HTMLElement } = {}): HTMLElement {
    const col1 = h(
      'div',
      { class: 'inv-col' },
      h('div', { class: 'row gap' }, this.slotEl(eq, 'helmet'), this.slotEl(eq, 'headphones'), this.slotEl(eq, 'face'), this.slotEl(eq, 'armband')),
      h('div', { class: 'row gap' }, this.slotEl(eq, 'armor'), this.slotEl(eq, 'rig'), this.slotEl(eq, 'backpack'), this.slotEl(eq, 'secure')),
      this.slotEl(eq, 'primary', true),
      this.slotEl(eq, 'secondary', true),
      h('div', { class: 'row gap' }, this.slotEl(eq, 'holster'), this.slotEl(eq, 'melee')),
      opts.underSlots ?? null,
    );
    const sections: HTMLElement[] = [];
    const rig = eq.slots.rig;
    if (rig?.grids) sections.push(h('div', null, h('div', { class: 'inv-section-title' }, t('inv.slots.rig')), h('div', { class: 'rig-grids' }, ...rig.grids.map((g) => this.gridEl(g, rig)))));
    sections.push(h('div', null, h('div', { class: 'inv-section-title' }, t('inv.slots.pockets')), h('div', { class: 'row gap' }, ...eq.pockets.map((g) => this.gridEl(g, null)))));
    const bp = eq.slots.backpack;
    if (bp?.grids) sections.push(h('div', null, h('div', { class: 'inv-section-title' }, t('inv.slots.backpack')), h('div', { class: 'row gap wrap' }, ...bp.grids.map((g) => this.gridEl(g, bp)))));
    const sc = eq.slots.secure;
    if (sc?.grids) sections.push(h('div', null, h('div', { class: 'inv-section-title' }, t('inv.slots.secure')), h('div', { class: 'row gap' }, ...sc.grids.map((g) => this.gridEl(g, sc)))));
    if (opts.showQuick) {
      sections.push(
        h(
          'div',
          null,
          h('div', { class: 'inv-section-title' }, t('inv.slots.quick')),
          h(
            'div',
            // две строки по три — длинная строка раздувала колонку с сетками
            { class: 'quick-slots small' },
            ...QUICK_KEYS.map((k) => {
              const uid = eq.quick[k];
              const it = uid ? findInEq(eq, uid) : null;
              return h('div', { class: 'status-icon' }, `${k}: ${it ? this.db.get(it.id).short : '—'}`);
            }),
          ),
        ),
      );
    }
    const col2 = h('div', { class: 'inv-col' }, ...sections);
    const head = opts.title
      ? h('div', { class: 'row gap' }, h('h3', null, opts.title), opts.weight !== undefined ? h('span', { class: 'dim small' }, t('inv.totalWeight', { w: opts.weight.toFixed(1) }) + (opts.weightLimit ? ` / ${Math.round(opts.weightLimit)}` : '')) : null)
      : null;
    return h('div', { class: 'col gap' }, head, h('div', { class: 'row gap-lg', style: 'align-items:flex-start;flex-wrap:wrap' }, col1, col2));
  }

  /** Панель модификации оружия. */
  weaponPanel(weapon: ItemInstance): HTMLElement {
    const def = this.db.get(weapon.id);
    const w = def.weapon;
    if (!w) return h('div');
    const slots = [...(w.internalMag ? [] : ['magazine']), ...Object.keys(w.slots)];
    const preview = h('img', { class: 'weapon-preview', src: itemIconUrl(weapon, false, 2), style: `width:${def.w * CELL * 1.6}px;max-width:100%;height:auto` });
    return h('div', { class: 'col gap' }, h('b', null, def.name), preview, h('div', { class: 'weapon-mods' }, ...slots.map((s) => this.weaponSlotEl(weapon, s))));
  }

  // ================== Действия ==================
  async performDrop(ref: ItemRef, res: HitResult, split: boolean): Promise<void> {
    const db = this.db;
    // купленный предмет перенесли — подсветка больше не нужна
    delete ref.item.fresh;
    if (res.ground) {
      this.host.dropToGround?.(ref.item, ref.src);
      this.host.changed();
      return;
    }
    if (!res.target || !res.ok) return;
    if (split && res.target.kind === 'grid' && ref.item.count > 1) {
      const n = await numberDialog(t('inv.splitHow'), 1, ref.item.count - 1, Math.floor(ref.item.count / 2));
      if (!n) return;
      const part = { ...ref.item, uid: `${ref.item.uid}_s${Date.now()}`, count: n };
      const tg = res.target;
      if (!gridAccepts(db, { grid: tg.grid, owner: tg.owner }, part)) return;
      ref.item.count -= n;
      tg.grid.items.push({ item: part, x: tg.x, y: tg.y, r: tg.r });
      this.host.onTaken?.(part, ref.src, tg);
      this.host.changed();
      return;
    }
    const r = moveItem(db, ref.item, ref.src, res.target);
    if (!r.ok) return;
    if (r.loadAmmo) this.host.loadAmmo?.(r.loadAmmo.mag, r.loadAmmo.ammo, ref.src);
    else this.host.onTaken?.(ref.item, ref.src, res.target);
    this.host.changed();
  }

  quickMove(ref: ItemRef): void {
    const db = this.db;
    delete ref.item.fresh;
    const targets = this.host.isPlayerSource(ref.src) ? this.host.otherTargets() : this.host.playerTargets();
    for (const tg of targets) {
      if (!gridAccepts(db, tg, ref.item)) continue;
      const spot = findSpace(db, tg.grid, ref.item);
      if (!spot) continue;
      const dst: ItemTarget = { kind: 'grid', grid: tg.grid, owner: tg.owner, x: spot.x, y: spot.y, r: spot.r };
      const r = moveItem(db, ref.item, ref.src, dst);
      if (r.ok) {
        this.host.onTaken?.(ref.item, ref.src, dst);
        this.host.changed();
        return;
      }
    }
  }

  private defaultAction(ref: ItemRef): void {
    const def = this.db.get(ref.item.id);
    if (!this.host.isKnown(ref.item)) {
      this.host.examine?.(ref.item);
      return;
    }
    if (ref.item.grids?.length && this.host.openContainer) this.host.openContainer(ref.item);
    else if (def.weapon && this.host.openWeapon) this.host.openWeapon(ref.item);
    else if ((def.med || def.food) && this.host.use) this.host.use(ref.item, ref.src);
  }

  actionsFor(ref: ItemRef): InvAction[] {
    const db = this.db;
    const it = ref.item;
    const def = db.get(it.id);
    const host = this.host;
    const out: InvAction[] = [];
    if (!host.isKnown(it)) {
      if (host.examine) out.push({ label: t('inv.examine'), run: () => host.examine?.(it) });
      if (host.dropToGround) out.push({ label: t('inv.drop'), run: () => (host.dropToGround?.(it, ref.src), host.changed()) });
      return out;
    }
    if ((def.med || def.food) && host.use) out.push({ label: t('inv.use'), run: () => host.use?.(it, ref.src) });
    if (it.grids?.length && host.openContainer) out.push({ label: t('inv.open'), run: () => host.openContainer?.(it) });
    if (def.weapon && host.openWeapon) out.push({ label: t('inv.modding'), run: () => host.openWeapon?.(it) });
    if ((def.magazine && it.ammo?.length) || (def.weapon?.internalMag && it.ammo?.length)) out.push({ label: t('inv.unload'), run: () => host.unload?.(it, ref.src), disabled: !host.unload });
    if (def.weapon && it.mag && host.playerEq) {
      out.push({
        label: 'Извлечь магазин',
        run: () => {
          const mag = it.mag as ItemInstance;
          if (autoPlace(db, host.playerTargets(), mag)) {
            it.mag = null;
            host.changed();
          }
        },
      });
    }
    const eq = host.playerEq;
    if (eq && ref.src.kind !== 'slot') {
      for (const s of EQUIP_SLOTS) {
        if (!slotForDef(def).includes(s) || eq.slots[s]) continue;
        out.push({
          label: `${t('inv.equip')} (${t(`inv.slots.${s}`)})`,
          run: () => {
            const r = moveItem(db, it, ref.src, { kind: 'slot', eq, slot: s });
            if (r.ok) {
              host.onTaken?.(it, ref.src, { kind: 'slot', eq, slot: s });
              host.changed();
            }
          },
        });
        break;
      }
    }
    if (eq && ref.src.kind === 'slot' && ref.src.eq === eq) {
      out.push({
        label: t('inv.unequip'),
        run: () => {
          const targets = host.playerTargets();
          for (const tg of targets) {
            if (!gridAccepts(db, tg, it)) continue;
            const spot = findSpace(db, tg.grid, it);
            if (!spot) continue;
            moveItem(db, it, ref.src, { kind: 'grid', grid: tg.grid, owner: tg.owner, x: spot.x, y: spot.y, r: spot.r });
            host.changed();
            return;
          }
        },
      });
    }
    if (it.count > 1 && ref.src.kind === 'grid') {
      const src = ref.src;
      out.push({
        label: t('inv.split'),
        run: async () => {
          const n = await numberDialog(t('inv.splitHow'), 1, it.count - 1, Math.floor(it.count / 2));
          if (n && splitIntoGrid(db, src.grid, it, n)) host.changed();
        },
      });
    }
    if (eq && (def.med || def.grenade || def.food)) {
      const boundKey = QUICK_KEYS.find((k) => eq.quick[k] === it.uid);
      if (boundKey) out.push({ label: t('inv.unbindQuick'), run: () => ((eq.quick[boundKey] = null), host.changed()) });
      else
        for (const k of QUICK_KEYS) {
          if (eq.quick[k] && findInEq(eq, eq.quick[k] as string)) continue;
          out.push({ label: t('inv.bindQuick', { key: k }), run: () => ((eq.quick[k] = it.uid), host.changed()) });
          break;
        }
    }
    for (const a of host.extraActions?.(it, ref.src) ?? []) out.push(a);
    if (host.dropToGround) out.push({ label: t('inv.drop'), run: () => (host.dropToGround?.(it, ref.src), host.changed()) });
    else if (host.discard && def.category !== 'secure') out.push({ label: t('inv.discard'), run: () => host.discard?.(it, ref.src) });
    return out;
  }
}

function findInEq(eq: Equipment, uid: string): ItemInstance | null {
  let found: ItemInstance | null = null;
  const visit = (it: ItemInstance | null) => {
    if (!it || found) return;
    if (it.uid === uid) found = it;
    it.grids?.forEach((g) => g.items.forEach((p) => visit(p.item)));
  };
  Object.values(eq.slots).forEach((it) => visit(it));
  eq.pockets.forEach((g) => g.items.forEach((p) => visit(p.item)));
  return found;
}

export function closeInventoryPopups(): void {
  hideTooltip();
  closeMenu();
  endDrag();
}
