/**
 * Звуковые события как информация. Любое действие (шаг, выстрел, дверь, обыск) создаёт событие
 * с радиусом слышимости. Слушатели (игрок и ИИ) используют одну и ту же функцию hearSound:
 * затухание по расстоянию и через стены, погрешность направления (наушники её уменьшают,
 * глушитель на дальней дистанции — увеличивает).
 */
import { degToRad } from '../../core/math';
import type { Rng } from '../../core/Rng';
import { traverseSegment } from '../world/Raycast';
import type { WorldGrid } from '../world/WorldGrid';

export type SoundType =
  | 'step_walk'
  | 'step_sprint'
  | 'step_crouch'
  | 'gunshot'
  | 'gunshot_supp'
  | 'reload'
  | 'mag_drop'
  | 'door'
  | 'door_unlock'
  | 'search'
  | 'meds'
  | 'breath'
  | 'voice'
  | 'pain'
  | 'explosion'
  | 'flashbang'
  | 'bush'
  | 'impact'
  | 'pickup'
  | 'grenade_bounce'
  | 'switch'
  | 'melee'
  | 'dryfire'
  | 'flare'
  | 'rocket_launch'
  | 'pzf_arm';

export interface SoundTypeDef {
  radius: number;
  volume: number;
}

export interface SoundEvent {
  id: number;
  type: SoundType;
  x: number;
  y: number;
  /** Радиус слышимости в px (уже с учётом множителей: поверхность, вес, навык). */
  radius: number;
  /** Громкость для аудио-воспроизведения (0..1). */
  volume: number;
  sourceId: string;
  time: number;
  suppressed: boolean;
  /** Необязательный тег (например, материал поверхности для шагов). */
  tag?: string;
}

export interface HearingConfig {
  baseMult: number;
  headphonesMult: number;
  dirErrorDeg: number;
  headphonesDirErrorDeg: number;
  suppressedFarDirErrorDeg: number;
  muffledExtraErrorDeg: number;
  wallsMaxCounted: number;
  contusionMult: number;
}

export interface Listener {
  x: number;
  y: number;
  hasHeadphones: boolean;
  /** Итоговый множитель слуха (контузия, навыки). */
  hearingMult: number;
}

export interface HeardSound {
  event: SoundEvent;
  /** 0..1 — насколько громко слышно. */
  intensity: number;
  /** Воспринимаемое направление (рад) с погрешностью. */
  dir: number;
  distance: number;
  /** Звук прошёл через стены. */
  muffled: boolean;
  /** Общий коэффициент затухания стенами (0..1). */
  attenuation: number;
}

/** Коэффициент затухания звука стенами между двумя точками. */
export function wallAttenuation(grid: WorldGrid, x0: number, y0: number, x1: number, y1: number, maxWalls: number): number {
  let att = 1;
  let walls = 0;
  traverseSegment(grid, x0, y0, x1, y1, (tx, ty) => {
    const damp = grid.soundDampAt(tx, ty);
    if (damp < 1) {
      att *= damp;
      walls++;
      if (walls >= maxWalls) return true;
    }
    return false;
  });
  return att;
}

export function hearSound(grid: WorldGrid, listener: Listener, ev: SoundEvent, cfg: HearingConfig, rng: Rng): HeardSound | null {
  const dx = ev.x - listener.x;
  const dy = ev.y - listener.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  const mult = cfg.baseMult * listener.hearingMult * (listener.hasHeadphones ? cfg.headphonesMult : 1);
  const maxR = ev.radius * mult;
  if (d > maxR) return null;
  const att = d > 1 ? wallAttenuation(grid, ev.x, ev.y, listener.x, listener.y, cfg.wallsMaxCounted) : 1;
  const effR = maxR * att;
  if (d > effR) return null;
  const intensity = Math.max(0, 1 - d / Math.max(1, effR));
  let errDeg = listener.hasHeadphones ? cfg.headphonesDirErrorDeg : cfg.dirErrorDeg;
  if (att < 0.95) errDeg += cfg.muffledExtraErrorDeg;
  if (ev.suppressed && d > effR * 0.5) errDeg = Math.max(errDeg, cfg.suppressedFarDirErrorDeg);
  // Чем тише звук, тем хуже понятно направление.
  errDeg *= 1 + (1 - intensity) * 0.6;
  const trueDir = Math.atan2(dy, dx);
  const dir = trueDir + degToRad(rng.gauss(0, errDeg * 0.5));
  return { event: ev, intensity, dir, distance: d, muffled: att < 0.95, attenuation: att };
}

/**
 * Хранилище событий рейда. Системы публикуют события через emit, а слушатели в каждом кадре
 * забирают новые события (drain) и решают, слышат ли их.
 */
export class SoundSystem {
  private nextId = 1;
  private pending: SoundEvent[] = [];
  /** Недавние события — для debug-отрисовки. */
  readonly recent: SoundEvent[] = [];

  constructor(
    private readonly types: Record<string, SoundTypeDef>,
    private readonly tileSize: number,
  ) {}

  emit(type: SoundType, x: number, y: number, sourceId: string, time: number, opts: { radiusMult?: number; suppressed?: boolean; tag?: string } = {}): SoundEvent {
    const def = this.types[type] ?? { radius: 10, volume: 0.3 };
    const ev: SoundEvent = {
      id: this.nextId++,
      type,
      x,
      y,
      radius: def.radius * this.tileSize * (opts.radiusMult ?? 1),
      volume: def.volume,
      sourceId,
      time,
      suppressed: !!opts.suppressed,
      tag: opts.tag,
    };
    this.pending.push(ev);
    this.recent.push(ev);
    if (this.recent.length > 200) this.recent.splice(0, this.recent.length - 200);
    return ev;
  }

  /** Забирает события, накопленные с прошлого кадра. */
  drain(): SoundEvent[] {
    const out = this.pending;
    this.pending = [];
    return out;
  }

  pruneRecent(now: number, maxAge: number): void {
    let i = 0;
    while (i < this.recent.length && now - this.recent[i].time > maxAge) i++;
    if (i) this.recent.splice(0, i);
  }
}
