/**
 * Выбор тактического приёма отряда: веса из конфига × условия ситуации (сколько бойцов живо,
 * есть ли гранаты и заряды, где противник — комната, коридор, открытое место, сколько сидит
 * на месте, насколько точно известна позиция, услышана ли его «уязвимость»). Последние
 * noRepeatLastTactics приёмов не повторяются. Логика без движка — проверяется юнит-тестами.
 */
import type { Rng } from '../../../core/Rng';
import type { SquadRole, TacticId, TacticsConfig } from '../boss/BossConfig';

export const TACTIC_IDS: TacticId[] = [
  'suppressManeuver',
  'fakeAssault',
  'fakeRetreat',
  'grenadeThenWait',
  'silentPause',
  'altRouteFlank',
  'doubleGrenade',
  'rocketThroughCover',
  'punishVulnerability',
  'holdExits',
];

export type PlayerArea = 'room' | 'corridor' | 'open' | 'unknown';

export interface TacticContext {
  /** Живые бойцы (без командира). */
  alive: number;
  roles: ReadonlySet<SquadRole>;
  frags: number;
  flashes: number;
  smokes: number;
  /** Заряды у живого гранатомётчика (с пусковым устройством). */
  rockets: number;
  grenadeReady: boolean;
  rocketReady: boolean;
  /** Достоверность позиции противника 0..1. */
  confidence: number;
  /** Сколько секунд противник сидит на одном месте. */
  campSec: number;
  area: PlayerArea;
  exits: number;
  vulnerable: boolean;
  /** До противника от центра отряда, м. */
  distMeters: number;
  /** Противник за границей зоны отряда (стреляет «с поводка»). */
  outsideZone: boolean;
  /** Противника прямо сейчас видит кто-то из отряда (тихая пауза тогда бессмысленна). */
  seen?: boolean;
}

/** Доступен ли приём в ситуации (независимо от истории). */
export function tacticAvailable(id: TacticId, c: TacticContext, cfg: TacticsConfig): boolean {
  if (c.alive <= 0 || c.outsideZone) return false;
  switch (id) {
    case 'suppressManeuver':
      return c.confidence >= 0.15;
    case 'fakeAssault':
      return c.alive >= 3 && c.confidence >= 0.3;
    case 'fakeRetreat':
      return c.alive >= 3 && c.confidence >= 0.4;
    case 'grenadeThenWait':
      return c.grenadeReady && c.frags + c.flashes > 0 && c.confidence >= 0.4 && c.distMeters <= 26;
    case 'silentPause':
      return c.alive >= 2 && !c.seen;
    case 'altRouteFlank':
      return c.alive >= 2 && c.confidence >= 0.3;
    case 'doubleGrenade':
      return c.grenadeReady && c.flashes > 0 && c.frags > 0 && c.confidence >= 0.5 && c.distMeters <= 24;
    case 'rocketThroughCover':
      return c.rocketReady && c.rockets > 0 && c.roles.has('grenadier') && c.campSec >= cfg.rocketMinCampTimeSec && c.confidence >= 0.5 && c.distMeters <= cfg.rocketMaxRangeMeters + 12;
    case 'punishVulnerability':
      return c.vulnerable && c.confidence >= 0.3;
    case 'holdExits':
      return c.area === 'room' && c.exits >= 2 && c.alive >= 2;
  }
}

/** Вес приёма в ситуации (0 — недоступен). */
export function tacticWeight(id: TacticId, c: TacticContext, cfg: TacticsConfig): number {
  if (!tacticAvailable(id, c, cfg)) return 0;
  let w = cfg.weights[id] ?? 0;
  // ситуативные поправки: засел в комнате — выходы и гранаты; долго сидит — гранатомёт; услышали уязвимость — бить сразу
  if (c.area === 'room' && (id === 'holdExits' || id === 'grenadeThenWait' || id === 'doubleGrenade')) w *= 1.4;
  if (c.area === 'open' && (id === 'altRouteFlank' || id === 'suppressManeuver')) w *= 1.3;
  if (id === 'rocketThroughCover' && c.campSec >= cfg.rocketMinCampTimeSec * 2) w *= 1.5;
  if (id === 'punishVulnerability') w *= 2;
  if (c.alive <= 2 && (id === 'fakeAssault' || id === 'fakeRetreat')) w *= 0.5;
  return w;
}

/**
 * Выбрать приём. history — прошлые приёмы (последний — в конце); последние noRepeatLastTactics
 * исключаются. null — подходящего приёма нет (отряд просто ведёт бой).
 */
export function chooseTactic(c: TacticContext, cfg: TacticsConfig, history: readonly string[], rng: Rng): TacticId | null {
  const banned = new Set(cfg.noRepeatLastTactics > 0 ? history.slice(-cfg.noRepeatLastTactics) : []);
  const cands = TACTIC_IDS.map((id) => ({ id, w: banned.has(id) ? 0 : tacticWeight(id, c, cfg) })).filter((x) => x.w > 0);
  if (!cands.length) return null;
  return rng.weighted(cands, (x) => x.w).id;
}
