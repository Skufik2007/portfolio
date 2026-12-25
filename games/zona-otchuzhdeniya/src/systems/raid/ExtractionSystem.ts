/**
 * Точки эвакуации. Каждый рейд игрок получает случайный поднабор (зависит от группы спавна).
 * Типы: всегда открытая; случайная (закрытость узнаёшь только на месте); платная; условная
 * (без рюкзака / подать питание рубильником / сигнальная ракета в зоне); по времени (транспорт уходит).
 * Выход — стоять в зоне exitTime секунд, выход из зоны сбрасывает таймер.
 */
import { G } from '../../core/GameState';
import type { Rng } from '../../core/Rng';
import { t } from '../../i18n';
import type { ExtractDef } from '../world/TiledLoader';
import type { RaidWorld } from './RaidWorld';

export interface ExtractState {
  def: ExtractDef;
  /** Для случайных — открыта ли в этом рейде. */
  open: boolean;
  paid: boolean;
  flareUsed: boolean;
  /** Игрок уже побывал в зоне и знает статус. */
  known: boolean;
}

export type ExtractStatus = 'ok' | 'closed' | 'needPay' | 'needPower' | 'hasBackpack' | 'needFlare' | 'left';

function inside(def: ExtractDef, x: number, y: number): boolean {
  return x >= def.rect.x && y >= def.rect.y && x <= def.rect.x + def.rect.w && y <= def.rect.y + def.rect.h;
}

export class ExtractionSystem {
  readonly available: ExtractState[] = [];
  /** Текущая зона, в которой стоит игрок. */
  current: ExtractState | null = null;
  timer = 0;
  completed: ExtractState | null = null;
  private offFlare: () => void;

  constructor(
    private readonly w: RaidWorld,
    rng: Rng,
    private readonly casual: boolean,
  ) {
    const group = w.spawnGroup;
    const cands = w.map.extracts.filter((x) => x.groups.includes(group) || x.groups.length === 0);
    for (const def of cands) {
      const always = def.kind === 'always';
      const include = always || rng.chance(0.75);
      if (!include) continue;
      this.available.push({ def, open: def.kind !== 'random' || rng.chance(def.chance), paid: false, flareUsed: false, known: false });
    }
    // Гарантируем минимум 3 точки
    for (const def of cands) {
      if (this.available.length >= 3) break;
      if (!this.available.some((a) => a.def === def)) this.available.push({ def, open: def.kind !== 'random' || rng.chance(def.chance), paid: false, flareUsed: false, known: false });
    }
    this.offFlare = G.bus.on('flare_used', ({ x, y }) => {
      for (const ex of this.available) if (ex.def.condition === 'flare' && inside(ex.def, x, y)) ex.flareUsed = true;
    });
  }

  dispose(): void {
    this.offFlare();
  }

  status(ex: ExtractState): ExtractStatus {
    const d = ex.def;
    switch (d.kind) {
      case 'random':
        return ex.open ? 'ok' : 'closed';
      case 'paid':
        return ex.paid ? 'ok' : 'needPay';
      case 'timed':
        return this.w.time < d.leaveMinute * 60 ? 'ok' : 'left';
      case 'condition':
        if (d.condition === 'no_backpack') return this.w.player.equipment.slots.backpack ? 'hasBackpack' : 'ok';
        if (d.condition === 'power') return this.w.switchesOn.has(d.switchId) ? 'ok' : 'needPower';
        if (d.condition === 'flare') return ex.flareUsed ? 'ok' : 'needFlare';
        return 'ok';
      default:
        return 'ok';
    }
  }

  statusText(st: ExtractStatus, ex: ExtractState): string {
    switch (st) {
      case 'closed':
        return t('raid.extractClosed');
      case 'needPay':
        return t('raid.extractPaid', { cost: `${ex.def.cost.toLocaleString('ru-RU')} К` });
      case 'needPower':
        return t('raid.extractNeedPower');
      case 'hasBackpack':
        return t('raid.extractNoBackpack');
      case 'needFlare':
        return t('raid.extractNeedFlare');
      case 'left':
        return t('raid.extractLeft');
      default:
        return '';
    }
  }

  /** Игрок в зоне платной эвакуации (для взаимодействия «оплатить»). */
  payableHere(): ExtractState | null {
    const p = this.w.player;
    const ex = this.available.find((e) => inside(e.def, p.x, p.y));
    return ex && ex.def.kind === 'paid' && !ex.paid ? ex : null;
  }

  update(dt: number): void {
    const p = this.w.player;
    if (!p.alive || this.completed) return;
    const ex = this.available.find((e) => inside(e.def, p.x, p.y)) ?? null;
    if (ex !== this.current) {
      this.current = ex;
      this.timer = 0;
      if (ex) {
        ex.known = true;
        G.bus.emit('zone_entered', { zoneId: `extract:${ex.def.name}` });
      }
    }
    if (!ex) return;
    const st = this.status(ex);
    if (st !== 'ok') {
      this.timer = 0;
      return;
    }
    this.timer += dt;
    if (this.timer >= ex.def.exitTime) this.completed = ex;
  }

  /** Строки для экрана «время и эвакуации» (O). */
  lines(): string[] {
    return this.available.map((ex) => {
      const d = ex.def;
      let s = d.name;
      if (d.kind === 'timed') s += ` — ${t('raid.extractTimed', { m: d.leaveMinute })}`;
      if (d.kind === 'paid') s += ` — ${d.cost.toLocaleString('ru-RU')} К`;
      if (d.kind === 'condition') s += d.condition === 'no_backpack' ? ' — без рюкзака' : d.condition === 'power' ? ' — нужно питание' : ' — сигнальная ракета';
      if (this.casual || ex.known) {
        const st = this.status(ex);
        if (st === 'closed') s += ' (закрыта)';
      }
      return s;
    });
  }

  /** Время до выхода в текущей зоне (для HUD). */
  countdown(): { name: string; left: number; blocked: string } | null {
    const ex = this.current;
    if (!ex) return null;
    const st = this.status(ex);
    return { name: ex.def.name, left: Math.max(0, ex.def.exitTime - this.timer), blocked: st === 'ok' ? '' : this.statusText(st, ex) };
  }
}
