/**
 * Задания торговцев: цепочки, цели (убийства с условиями, сдача FIR-предметов, установка
 * маркеров, посещение зон, выход с карты), награды, разблокировки товаров.
 * Система подписывается на события EventBus во время рейда.
 */
import questsJson from '../../data/quests/quests.json';
import type { EventBus } from '../../core/EventBus';
import type { GameEvents } from '../../core/events';
import { autoPlace } from '../inventory/Equipment';
import { createItem, type GridState, type ItemInstance, type ItemRegistry } from '../inventory/Item';
import { removeFromGrid } from '../inventory/Grid';
import { addCurrency } from '../economy/Currency';

export type ObjectiveType = 'kill' | 'handover' | 'place' | 'visit' | 'extract';

export interface ObjectiveDef {
  id: string;
  type: ObjectiveType;
  count?: number;
  faction?: string;
  map?: string;
  weaponClass?: string;
  headshot?: boolean;
  night?: boolean;
  item?: string;
  category?: string;
  tag?: string;
  fir?: boolean;
  zone?: string;
  /** Имя цели для текста задания (босс): «Убить: Директор». */
  name?: string;
  /** Подсказка, где искать предмет. */
  hint?: string;
}

export interface QuestDef {
  id: string;
  trader: string;
  title: string;
  desc: string;
  /** Предыстория: что происходит и почему торговец об этом просит. */
  story?: string;
  /** Глава основной сюжетной линии. */
  main?: boolean;
  chapter?: number;
  /** Что выяснилось после выполнения главы. */
  outro?: string;
  minLevel: number;
  requires: string[];
  startItems?: Array<{ id: string; count: number }>;
  objectives: ObjectiveDef[];
  rewards: {
    xp?: number;
    money?: Record<string, number>;
    rep?: Record<string, number>;
    items?: Array<{ id: string; count: number }>;
    /** Открыть закрытую локацию (id карты). */
    unlockLocation?: string;
  };
}

const MAP_WHERE: Record<string, string> = { zone_north: 'на Промзоне', bunker: 'в бункере «Объект-12»' };
const MAP_FROM: Record<string, string> = { zone_north: 'с Промзоны', bunker: 'из бункера «Объект-12»' };

export const QUESTS: QuestDef[] = (questsJson as unknown as { quests: QuestDef[] }).quests;

export interface QuestProgress {
  status: 'active' | 'completed';
  progress: Record<string, number>;
}

export type QuestsState = Record<string, QuestProgress>;

export type QuestStatus = 'locked' | 'available' | 'active' | 'ready' | 'completed';

export function questById(id: string): QuestDef | undefined {
  return QUESTS.find((q) => q.id === id);
}

export function objectiveTarget(o: ObjectiveDef): number {
  return o.type === 'place' || o.type === 'visit' ? 1 : (o.count ?? 1);
}

export function objectiveDone(q: QuestProgress | undefined, o: ObjectiveDef): boolean {
  return (q?.progress[o.id] ?? 0) >= objectiveTarget(o);
}

export function questStatus(def: QuestDef, st: QuestsState, level: number): QuestStatus {
  const q = st[def.id];
  if (q?.status === 'completed') return 'completed';
  if (q?.status === 'active') return def.objectives.every((o) => objectiveDone(q, o)) ? 'ready' : 'active';
  if (level < def.minLevel) return 'locked';
  if (def.requires.some((r) => st[r]?.status !== 'completed')) return 'locked';
  return 'available';
}

export function completedSet(st: QuestsState): Set<string> {
  return new Set(Object.entries(st).filter(([, v]) => v.status === 'completed').map(([k]) => k));
}

/** Принять задание: выдать стартовые предметы в тайник. */
export function acceptQuest(reg: ItemRegistry, def: QuestDef, st: QuestsState, stash: GridState): boolean {
  if (st[def.id]) return false;
  for (const si of def.startItems ?? []) {
    const it = createItem(reg, si.id, { count: si.count, fir: true, examined: true });
    if (!autoPlace(reg, [{ grid: stash, owner: null }], it)) return false;
  }
  st[def.id] = { status: 'active', progress: {} };
  return true;
}

function matchesHandover(reg: ItemRegistry, o: ObjectiveDef, it: ItemInstance): boolean {
  const d = reg.get(it.id);
  if (o.fir && !it.fir) return false;
  if (o.item) return it.id === o.item;
  if (o.category) return d.category === o.category;
  if (o.tag) return (d.tags ?? []).includes(o.tag);
  return false;
}

/** Сколько подходящих предметов есть в тайнике. */
export function countForHandover(reg: ItemRegistry, o: ObjectiveDef, stash: GridState): number {
  let n = 0;
  const visit = (g: GridState) => {
    for (const p of g.items) {
      if (matchesHandover(reg, o, p.item)) n += p.item.count;
      for (const sub of p.item.grids ?? []) visit(sub);
    }
  };
  visit(stash);
  return n;
}

/** Сдать предметы по цели «сдать». Возвращает число сданных. */
export function handover(reg: ItemRegistry, def: QuestDef, o: ObjectiveDef, st: QuestsState, stash: GridState): number {
  const q = st[def.id];
  if (!q || q.status !== 'active' || o.type !== 'handover') return 0;
  let need = objectiveTarget(o) - (q.progress[o.id] ?? 0);
  let given = 0;
  const visit = (g: GridState) => {
    for (const p of [...g.items]) {
      if (need <= 0) return;
      if (matchesHandover(reg, o, p.item)) {
        const take = Math.min(need, p.item.count);
        p.item.count -= take;
        need -= take;
        given += take;
        if (p.item.count <= 0) removeFromGrid(g, p.item);
      } else for (const sub of p.item.grids ?? []) visit(sub);
    }
  };
  visit(stash);
  q.progress[o.id] = (q.progress[o.id] ?? 0) + given;
  return given;
}

export interface RewardSink {
  addXp(amount: number): void;
  addRep(trader: string, value: number): void;
  /** Открыть локацию (награда unlockLocation). */
  unlockLocation?(mapId: string): void;
  /** Бонус режима игры к денежной награде (хардкор). */
  moneyMult?: number;
}

/** Завершить задание и выдать награды. */
export function completeQuest(reg: ItemRegistry, def: QuestDef, st: QuestsState, stash: GridState, sink: RewardSink): boolean {
  const q = st[def.id];
  if (!q || q.status !== 'active' || !def.objectives.every((o) => objectiveDone(q, o))) return false;
  q.status = 'completed';
  const r = def.rewards;
  if (r.xp) sink.addXp(r.xp);
  for (const [cur, amount] of Object.entries(r.money ?? {})) addCurrency(reg, stash, cur, Math.round(amount * (sink.moneyMult ?? 1)));
  for (const [tr, v] of Object.entries(r.rep ?? {})) sink.addRep(tr, v);
  if (r.unlockLocation) sink.unlockLocation?.(r.unlockLocation);
  for (const ri of r.items ?? []) {
    const def2 = reg.get(ri.id);
    let left = ri.count;
    while (left > 0) {
      const c = Math.min(left, def2.stack);
      autoPlace(reg, [{ grid: stash, owner: null }], createItem(reg, ri.id, { count: c, fir: true, examined: true, withDefaults: !!def2.weapon }));
      left -= c;
    }
  }
  return true;
}

export function objectiveText(reg: ItemRegistry, o: ObjectiveDef, zoneNames: Record<string, string> = {}): string {
  const cnt = objectiveTarget(o);
  switch (o.type) {
    case 'kill': {
      const who = o.name ?? { any: 'противников', wild: 'мародёров', raider: 'рейдеров', boss: 'босса', guard: 'охранников' }[o.faction ?? 'any'] ?? o.faction;
      const cond: string[] = [];
      if (o.map) cond.push(MAP_WHERE[o.map] ?? o.map);
      if (o.weaponClass) cond.push(`из оружия класса «${{ pistol: 'пистолет', sniper: 'снайперская винтовка', shotgun: 'дробовик', assault: 'автомат', smg: 'ПП' }[o.weaponClass] ?? o.weaponClass}»`);
      if (o.headshot) cond.push('в голову');
      if (o.night) cond.push('ночью');
      if (o.name) return `Убить: ${o.name}${cond.length ? ` (${cond.join(', ')})` : ''}`;
      return `Убить ${cnt} ${who}${cond.length ? ` (${cond.join(', ')})` : ''}`;
    }
    case 'handover': {
      const what = o.item ? reg.get(o.item).name : o.tag ? `предметов с меткой «${{ household: 'бытовое', electronics: 'электроника', valuables: 'ценности' }[o.tag] ?? o.tag}»` : `предметов категории ${o.category}`;
      return `Сдать: ${what} ×${cnt}${o.fir ? ' (найдено в рейде)' : ''}`;
    }
    case 'place':
      return `Установить ${reg.get(o.item ?? '').name} — ${zoneNames[o.zone ?? ''] ?? o.zone}`;
    case 'visit':
      return `Посетить${o.night ? ' ночью' : ''}: ${zoneNames[o.zone ?? ''] ?? o.zone}`;
    case 'extract':
      return `Выжить и выйти ${MAP_FROM[o.map ?? ''] ?? 'из рейда'}${o.night ? ' в ночном рейде' : ''}${cnt > 1 ? ` (${cnt} раз)` : ''}`;
  }
}

/** Отслеживание целей в рейде по событиям. */
export class QuestTracker {
  private offs: Array<() => void> = [];
  readonly notes: string[] = [];

  constructor(
    private readonly st: QuestsState,
    bus: EventBus<GameEvents>,
    private readonly weaponClassOf: (weaponId: string) => string | undefined,
    private readonly onProgress: (title: string, text: string) => void,
    /** Ночной рейд (цели с night засчитываются только в нём). */
    private readonly night = false,
  ) {
    this.offs.push(bus.on('enemy_killed', (e) => this.onKill(e)));
    this.offs.push(bus.on('zone_entered', (e) => this.onZone(e.zoneId)));
    this.offs.push(bus.on('item_placed_in_zone', (e) => this.onPlaced(e.zoneId, e.defId)));
  }

  private bump(def: QuestDef, o: ObjectiveDef, by = 1): void {
    const q = this.st[def.id];
    if (!q || q.status !== 'active' || objectiveDone(q, o)) return;
    q.progress[o.id] = Math.min(objectiveTarget(o), (q.progress[o.id] ?? 0) + by);
    const text = `${def.title}: ${q.progress[o.id]}/${objectiveTarget(o)}`;
    this.notes.push(text);
    this.onProgress(def.title, text);
  }

  private active(): QuestDef[] {
    return QUESTS.filter((d) => this.st[d.id]?.status === 'active');
  }

  private onKill(e: GameEvents['enemy_killed']): void {
    for (const d of this.active())
      for (const o of d.objectives) {
        if (o.type !== 'kill') continue;
        if (o.faction && o.faction !== 'any' && o.faction !== e.victimFaction) continue;
        if (e.victimFaction === 'dummy') continue;
        if (o.map && o.map !== e.mapId) continue;
        if (o.weaponClass && this.weaponClassOf(e.weaponId) !== o.weaponClass) continue;
        if (o.headshot && !e.headshot) continue;
        if (o.night && !e.night) continue;
        this.bump(d, o);
      }
  }

  private onZone(zoneId: string): void {
    for (const d of this.active()) for (const o of d.objectives) if (o.type === 'visit' && o.zone === zoneId && (!o.night || this.night)) this.bump(d, o);
  }

  private onPlaced(zoneId: string, defId: string): void {
    for (const d of this.active()) for (const o of d.objectives) if (o.type === 'place' && o.zone === zoneId && o.item === defId) this.bump(d, o);
  }

  /** Вызывается при успешном выходе из рейда. */
  onExtracted(mapId: string): void {
    for (const d of this.active()) for (const o of d.objectives) if (o.type === 'extract' && (!o.map || o.map === mapId) && (!o.night || this.night)) this.bump(d, o);
  }

  /** Нужен ли квестовый предмет (для спавна на карте). */
  static needsItem(st: QuestsState, itemId: string): boolean {
    return QUESTS.some((d) => st[d.id]?.status === 'active' && d.objectives.some((o) => o.type === 'handover' && o.item === itemId && !objectiveDone(st[d.id], o)));
  }

  static placeable(st: QuestsState, itemId: string, zoneId: string): boolean {
    return QUESTS.some((d) => st[d.id]?.status === 'active' && d.objectives.some((o) => o.type === 'place' && o.item === itemId && o.zone === zoneId && !objectiveDone(st[d.id], o)));
  }

  dispose(): void {
    for (const off of this.offs) off();
  }
}
