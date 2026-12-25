/**
 * Тактические приёмы отряда — каждый отдельный модуль: start раздаёт приказы бойцам, update
 * следит за ходом приёма. Выбор приёма — TacticSelector (веса из bosses.json, условия, история).
 * Новый приём = новый класс + строка в createTactic + вес в конфиге.
 *
 * Все приёмы честные: работают по памяти отряда (последняя известная позиция и её достоверность),
 * а не по реальной позиции противника; гранаты и ракеты — только если своих нет в зоне поражения.
 */
import { items } from '../../../config/GameData';
import { dist } from '../../../core/math';
import { traverseSegment } from '../../world/Raycast';
import type { WorldGrid } from '../../world/WorldGrid';
import type { BlastStats, LauncherStats } from '../../inventory/Item';
import { allItems } from '../../inventory/Equipment';
import { backblastReflects, blastWallFactor } from '../../combat/Rockets';
import type { Character } from '../../raid/Character';
import type { TacticId } from '../boss/BossConfig';
import { routeSide, type Pt } from './SquadGeometry';
import type { GrenadeKind, TacticalSquad } from './TacticalSquad';

export type TacticStatus = 'running' | 'done' | 'failed';

export interface Tactic {
  readonly id: TacticId | 'leashAmbush' | 'regroup';
  /** Не короче (с). */
  minDuration?: number;
  /** Множитель обычной длительности приёма. */
  durationMult?: number;
  /** Раздать приказы. false — приём не получился (нет позиций, гранат, маршрута). */
  start(sq: TacticalSquad): boolean;
  update(sq: TacticalSquad, dt: number): TacticStatus;
}

// --------------------------------------------------------------------- помощники
/** Запас к радиусу осколочной для своих (м): осколки летят дальше радиуса взрыва — до ~16 м. */
const FRAG_SAFETY_EXTRA = 3;

function grenadeRadius(kind: GrenadeKind): number {
  const def = items()
    .all()
    .find((d) => d.grenade?.kind === kind);
  return kind === 'frag' ? (def?.grenade?.radius ?? 7) + FRAG_SAFETY_EXTRA : kind === 'flash' ? 2 : 1;
}

function status(sq: TacticalSquad, ch: Character | null): 'running' | 'done' | 'failed' | 'dead' {
  if (!ch || !ch.alive) return 'dead';
  return sq.orderFor(ch.id)?.status ?? 'done';
}

/**
 * Обходной маршрут заканчивается не в точке противника, а за stopMeters до неё — иначе бойцы
 * выходят вплотную и перекрывают друг другу (и всем остальным) линию огня.
 */
export function trimRoute(route: Pt[], P: Pt, stopMeters: number, ts: number): Pt[] {
  const r = stopMeters * ts;
  const out: Pt[] = [];
  for (let i = 0; i < route.length; i++) {
    const p = route[i];
    if (Math.hypot(p.x - P.x, p.y - P.y) > r) {
      out.push(p);
      continue;
    }
    // точка на отрезке, где маршрут входит в круг stopMeters
    const prev = out[out.length - 1] ?? route[0];
    const dx = p.x - prev.x;
    const dy = p.y - prev.y;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      let lo = 0;
      let hi = 1;
      for (let k = 0; k < 12; k++) {
        const m = (lo + hi) / 2;
        if (Math.hypot(prev.x + dx * m - P.x, prev.y + dy * m - P.y) > r) lo = m;
        else hi = m;
      }
      out.push({ x: prev.x + dx * lo, y: prev.y + dy * lo });
    }
    break;
  }
  return out.length ? out : route.slice(0, 1);
}

/** Все, кроме указанных, держат позиции (или укрытие рядом) и целятся в точку. */
function holdOthers(sq: TacticalSquad, except: Array<Character | null>, at: Pt, opts: { silent?: boolean; hidden?: boolean; until?: number } = {}): void {
  const taken: Pt[] = [];
  for (const m of sq.alive()) {
    if (except.includes(m)) continue;
    const spot = opts.hidden ? sq.hiddenSpot(m, at, 5, 16, 6, taken) : null;
    if (spot) taken.push(spot);
    sq.give(m, { kind: 'hold', to: spot ?? undefined, at, crouch: true, silent: opts.silent, until: opts.until ?? sq.now + 25 });
  }
}

/** Точка отхода: в стороне от противника (от него — к центру отряда и дальше). */
function retreatPoint(sq: TacticalSquad, ch: Character, from: Pt, meters: number): Pt | null {
  const g = sq.w.grid;
  const a = Math.atan2(ch.y - from.y, ch.x - from.x) + sq.rng.range(-0.4, 0.4);
  const tx = g.toTile(ch.x + Math.cos(a) * meters * sq.ts);
  const ty = g.toTile(ch.y + Math.sin(a) * meters * sq.ts);
  const allow = sq.allow();
  for (let r = 1; r <= 4; r++) {
    const s = g.findWalkableIn(tx - r, ty - r, r * 2 + 1, r * 2 + 1, () => sq.rng.next(), 20);
    if (s && allow(s.tx, s.ty)) return { x: g.tileCenter(s.tx), y: g.tileCenter(s.ty) };
  }
  return null;
}

/**
 * Можно ли ракетой из from достать точку P: прямая видимость или первая преграда — тонкая
 * (ударная волна пройдёт) и совсем рядом с P.
 */
export function rocketPathOk(grid: WorldGrid, from: Pt, P: Pt, blast: BlastStats): boolean {
  let hit: Pt | null = null;
  traverseSegment(grid, from.x, from.y, P.x, P.y, (tx, ty) => {
    const m = grid.materialAt(tx, ty);
    if (!m || !m.solid || m.lowCover || m.passChance !== undefined) return false;
    hit = { x: grid.tileCenter(tx), y: grid.tileCenter(ty) };
    return true;
  });
  if (!hit) return true;
  const h = hit as Pt;
  if (dist(h.x, h.y, P.x, P.y) > blast.radiusMeters * 0.6 * grid.tileSize) return false;
  // точка взрыва — перед преградой; волна должна дойти до P
  const back = Math.atan2(from.y - h.y, from.x - h.x);
  const ex = h.x + Math.cos(back) * grid.tileSize * 0.6;
  const ey = h.y + Math.sin(back) * grid.tileSize * 0.6;
  return blastWallFactor(grid, ex, ey, P.x, P.y, blast) > 0.3;
}

/** Где взорвётся ракета, пущенная из from в P: на первой сплошной преграде или в самой точке. */
export function rocketImpactPoint(grid: WorldGrid, from: Pt, P: Pt): Pt {
  let hit: Pt | null = null;
  traverseSegment(grid, from.x, from.y, P.x, P.y, (tx, ty, tEnter) => {
    const m = grid.materialAt(tx, ty);
    if (!m || !m.solid || m.lowCover || m.passChance !== undefined) return false;
    hit = { x: from.x + (P.x - from.x) * tEnter, y: from.y + (P.y - from.y) * tEnter };
    return true;
  });
  return hit ?? P;
}

/** Параметры заряда у гранатомётчика (первый попавшийся заряд или заряженный). */
export function rocketBlastOf(ch: Character): BlastStats | null {
  const launcher = ch.equipment.slots.secondary ?? ch.equipment.slots.primary;
  if (launcher?.chamber && items().get(launcher.chamber).ammo?.rocket) return items().get(launcher.chamber).ammo?.rocket?.blast ?? null;
  for (const it of allItems(ch.equipment)) {
    const r = items().get(it.id).ammo?.rocket;
    if (r) return r.blast;
  }
  return null;
}

// --------------------------------------------------------------------- приёмы
/** Подавление + манёвр: один-два держат огнём, остальные перемещаются укрытиями. */
class SuppressManeuver implements Tactic {
  readonly id = 'suppressManeuver' as const;
  private mover: Character | null = null;

  start(sq: TacticalSquad): boolean {
    const P = sq.targetPoint();
    if (!P) return false;
    const alive = sq.alive();
    const sup = [sq.byRole('support'), sq.byRole('assault')].filter((c): c is Character => !!c);
    if (!sup.length) sup.push(alive[0]);
    const taken: Pt[] = [];
    for (const s of sup.slice(0, 2)) {
      const spot = sq.firingSpot(s, P, 6, 24, taken, 8);
      if (spot) taken.push(spot);
      sq.give(s, { kind: 'suppress', to: spot ?? undefined, at: P, until: sq.now + 22 });
    }
    this.mover = alive.find((m) => !sup.slice(0, 2).includes(m) && sq.roleOf(m.id) !== 'grenadier') ?? null;
    if (this.mover) {
      const spot = sq.hiddenSpot(this.mover, P, 4, 10, 14, taken) ?? sq.firingSpot(this.mover, P, 5, 10, taken, 14);
      if (spot) sq.give(this.mover, { kind: 'move', to: spot, at: P, until: sq.now + 18 });
      sq.say(this.mover, 'advance', { chance: 0.7 });
    }
    sq.say(sup[0], 'cover', { chance: 0.6 });
    const gren = sq.byRole('grenadier');
    if (gren && gren !== this.mover && !sup.includes(gren)) {
      const spot = sq.hiddenSpot(gren, P, 10, 20, 10, taken);
      sq.give(gren, { kind: 'hold', to: spot ?? undefined, at: P, crouch: true, until: sq.now + 22 });
    }
    return true;
  }

  update(sq: TacticalSquad): TacticStatus {
    if (this.mover && status(sq, this.mover) === 'done') {
      sq.give(this.mover, { kind: 'engage', until: sq.now + 20 });
      this.mover = null;
    }
    return 'running';
  }
}

/** Ложный штурм: шум и огонь с одного направления, реальная атака — тихий заход другим бойцом. */
class FakeAssault implements Tactic {
  readonly id = 'fakeAssault' as const;
  readonly durationMult = 1.5;
  private flanker: Character | null = null;
  private arrivedAt = -1;
  private nextShout = 0;
  private loud: Character[] = [];

  start(sq: TacticalSquad): boolean {
    const P = sq.targetPoint();
    if (!P) return false;
    this.flanker = sq.byRole('breacher') ?? sq.byRole('assault');
    if (!this.flanker) return false;
    const full = sq.altRouteFor(this.flanker, P);
    if (!full) return false;
    const route = trimRoute(full, P, 6, sq.ts);
    sq.give(this.flanker, { kind: 'move', route, to: route[route.length - 1], at: P, quiet: true, silent: true, until: sq.now + 35 });
    this.loud = sq.alive().filter((m) => m !== this.flanker);
    const taken: Pt[] = [];
    for (const m of this.loud) {
      const spot = sq.firingSpot(m, P, 8, 22, taken, 7);
      if (spot) taken.push(spot);
      sq.give(m, { kind: 'suppress', to: spot ?? undefined, at: P, loud: true, until: sq.now + 35 });
    }
    sq.say(sq.leader(), 'advance', { force: true });
    // граната с «шумной» стороны — если можно и своих нет рядом с точкой
    if (sq.now >= sq.grenadeReadyAt && sq.blastSafeAt(P, grenadeRadius('frag'))) {
      const thrower = sq.grenadier('frag', P, [this.flanker]);
      if (thrower) {
        sq.give(thrower, { kind: 'grenade', grenade: 'frag', at: P, until: sq.now + 8 });
        sq.markGrenadeUsed();
      }
    }
    return true;
  }

  update(sq: TacticalSquad): TacticStatus {
    const now = sq.now;
    const st = status(sq, this.flanker);
    if (st === 'dead') return 'failed';
    if (now >= this.nextShout) {
      this.nextShout = now + sq.rng.range(3, 5);
      const who = this.loud.filter((m) => m.alive);
      if (who.length) sq.say(sq.rng.pick(who), sq.rng.chance(0.5) ? 'advance' : 'cover');
    }
    if (this.arrivedAt < 0 && st !== 'running' && this.flanker) {
      this.arrivedAt = now;
      const P = sq.targetPoint();
      if (P) sq.give(this.flanker, { kind: 'breach', to: P, at: P, delay: 0, until: now + 10 });
    }
    if (this.arrivedAt >= 0 && now - this.arrivedAt > 7) return 'done';
    return 'running';
  }
}

/** Ложное отступление: громко «Rückzug!» и отход, а 1–2 бойца остаются в засаде у выходов. */
class FakeRetreat implements Tactic {
  readonly id = 'fakeRetreat' as const;
  minDuration = 14;
  private retreaters: Character[] = [];
  private ambushers: Character[] = [];
  private startedAt = 0;

  start(sq: TacticalSquad): boolean {
    const P = sq.targetPoint();
    if (!P) return false;
    const [a, b] = sq.cfg.tactics.fakeRetreatSec;
    this.minDuration = sq.rng.range(a, b);
    this.startedAt = sq.now;
    const alive = sq.alive();
    this.ambushers = [sq.byRole('breacher'), sq.byRole('assault')].filter((c): c is Character => !!c).slice(0, 2);
    if (!this.ambushers.length || alive.length - this.ambushers.length < 1) return false;
    this.retreaters = alive.filter((m) => !this.ambushers.includes(m));
    const area = sq.area(P);
    const taken: Pt[] = [];
    const exits = area.area === 'room' ? [...area.exits] : [];
    for (const m of this.ambushers) {
      exits.sort((e1, e2) => dist(e1.hold.x, e1.hold.y, m.x, m.y) - dist(e2.hold.x, e2.hold.y, m.x, m.y));
      const ex = exits.shift();
      const spot = ex ? ex.hold : sq.firingSpot(m, P, 6, 14, taken, 8);
      if (spot) taken.push(spot);
      sq.give(m, { kind: 'hold', to: spot ?? undefined, at: ex ? { x: ex.x, y: ex.y } : P, crouch: true, silent: true, until: sq.now + this.minDuration + 4 });
    }
    for (const m of this.retreaters) {
      const to = retreatPoint(sq, m, P, sq.rng.range(10, 14));
      if (to) sq.give(m, { kind: 'retreat', to, at: P, loud: true, sprint: true, until: sq.now + 10 });
      else sq.give(m, { kind: 'hold', at: P, silent: true, until: sq.now + this.minDuration });
    }
    sq.say(this.retreaters[0] ?? sq.leader(), 'fakeRetreat', { force: true });
    return true;
  }

  update(sq: TacticalSquad): TacticStatus {
    const P = sq.targetPoint();
    for (const m of this.retreaters) {
      if (m.alive && status(sq, m) === 'done' && sq.orderFor(m.id)?.kind === 'retreat' && P) sq.give(m, { kind: 'hold', at: P, crouch: true, silent: true, until: sq.now + 30 });
    }
    // засада сработала — противник вышел и его увидели
    if (sq.memory.lastSeenAt > this.startedAt + 2 && sq.now - sq.memory.lastSeenAt < 1) return 'done';
    if (!this.ambushers.some((m) => m.alive)) return 'failed';
    return sq.now - this.startedAt > this.minDuration ? 'done' : 'running';
  }
}

/** Засада после гранаты: бросок — и не заходят, ждут, пока противник высунется проверить. */
class GrenadeThenWait implements Tactic {
  readonly id = 'grenadeThenWait' as const;
  private thrower: Character | null = null;
  private waitUntil = -1;

  start(sq: TacticalSquad): boolean {
    const P = sq.targetPoint();
    if (!P) return false;
    const kind: GrenadeKind = sq.grenadier('frag', P) ? 'frag' : 'flash';
    this.thrower = sq.grenadier(kind, P);
    if (!this.thrower || !sq.blastSafeAt(P, grenadeRadius(kind))) return false;
    sq.give(this.thrower, { kind: 'grenade', grenade: kind, at: P, until: sq.now + 9 });
    sq.markGrenadeUsed();
    holdOthers(sq, [this.thrower], P, { silent: true });
    return true;
  }

  update(sq: TacticalSquad): TacticStatus {
    const st = status(sq, this.thrower);
    if (st === 'failed' || st === 'dead') return this.waitUntil < 0 ? 'failed' : 'running';
    if (st === 'done' && this.waitUntil < 0) {
      this.waitUntil = sq.now + sq.rng.range(...sq.cfg.tactics.grenadeWaitSec);
      const P = sq.targetPoint();
      if (P && this.thrower) sq.give(this.thrower, { kind: 'hold', at: P, crouch: true, silent: true, until: this.waitUntil + 1 });
    }
    return this.waitUntil > 0 && sq.now > this.waitUntil ? 'done' : 'running';
  }
}

/** Тихая пауза: отряд полностью замолкает, кто-то подкрадывается, остальные держат выходы. */
class SilentPause implements Tactic {
  readonly id = 'silentPause' as const;
  minDuration = 10;
  private startedAt = 0;

  start(sq: TacticalSquad): boolean {
    const P = sq.targetPoint();
    if (!P || sq.alive().length < 2) return false;
    this.minDuration = sq.rng.range(...sq.cfg.tactics.silentPauseSec);
    this.startedAt = sq.now;
    sq.say(sq.leader(), 'silence', { force: true, quiet: true });
    sq.silentUntil = sq.now + this.minDuration;
    const sneaker = sq.byRole('breacher') ?? sq.byRole('assault');
    if (sneaker) {
      const spot = sq.hiddenSpot(sneaker, P, 3, 7, 14);
      if (spot) sq.give(sneaker, { kind: 'move', to: spot, at: P, quiet: true, silent: true, until: sq.now + this.minDuration });
    }
    const area = sq.area(P);
    const exits = area.area === 'room' ? area.exits.map((e) => ({ hold: e.hold, at: { x: e.x, y: e.y } })) : [];
    const taken: Pt[] = [];
    for (const m of sq.alive()) {
      if (m === sneaker) continue;
      const ex = exits.shift();
      const spot = ex?.hold ?? sq.hiddenSpot(m, P, 6, 14, 6, taken);
      if (spot) taken.push(spot);
      sq.give(m, { kind: 'hold', to: spot ?? undefined, at: ex?.at ?? P, crouch: true, silent: true, until: sq.now + this.minDuration });
    }
    return true;
  }

  update(sq: TacticalSquad): TacticStatus {
    return sq.now - this.startedAt > this.minDuration ? 'done' : 'running';
  }
}

/** Обход другим маршрутом: 1–2 бойца идут не кратчайшим путём, остальные держат противника. */
class AltRouteFlank implements Tactic {
  readonly id = 'altRouteFlank' as const;
  readonly durationMult = 1.4;
  private flankers: Character[] = [];
  private arrivedAt = -1;

  start(sq: TacticalSquad): boolean {
    const P = sq.targetPoint();
    if (!P) return false;
    const alive = sq.alive();
    const cands = [sq.byRole('assault'), sq.byRole('breacher')].filter((c): c is Character => !!c);
    if (!cands.length) cands.push(alive[0]);
    const first = cands[0];
    const full = sq.altRouteFor(first, P);
    if (!full) return false;
    // погоня и обход — только парами (если людей хватает); второй останавливается чуть дальше первого
    this.flankers = alive.length >= 3 ? cands.slice(0, 2) : [first];
    this.flankers.forEach((f, i) => {
      const route = trimRoute(full, P, 6 + i * 2.5, sq.ts);
      sq.give(f, { kind: 'move', route, to: route[route.length - 1], at: P, quiet: true, until: sq.now + 35 });
    });
    const side = routeSide(sq.centroid(), P, full);
    sq.say(sq.leader(), side < 0 ? 'flankLeft' : 'flankRight', { force: true });
    const taken: Pt[] = [];
    for (const m of alive) {
      if (this.flankers.includes(m)) continue;
      const spot = sq.firingSpot(m, P, 7, 22, taken, 7);
      if (spot) taken.push(spot);
      sq.give(m, { kind: sq.roleOf(m.id) === 'support' ? 'suppress' : 'hold', to: spot ?? undefined, at: P, until: sq.now + 35 });
    }
    return true;
  }

  update(sq: TacticalSquad): TacticStatus {
    const live = this.flankers.filter((f) => f.alive);
    if (!live.length) return 'failed';
    if (this.arrivedAt < 0 && live.every((f) => status(sq, f) !== 'running')) {
      this.arrivedAt = sq.now;
      for (const f of live) sq.give(f, { kind: 'engage', until: sq.now + 15 });
    }
    return this.arrivedAt >= 0 && sq.now - this.arrivedAt > 8 ? 'done' : 'running';
  }
}

/** Двойная граната: светошумовая, пауза, осколочная туда, куда противник отошёл. */
class DoubleGrenade implements Tactic {
  readonly id = 'doubleGrenade' as const;
  private step = 0;
  private flasher: Character | null = null;
  private fragger: Character | null = null;
  private nextAt = 0;

  start(sq: TacticalSquad): boolean {
    const P = sq.targetPoint();
    if (!P) return false;
    this.flasher = sq.grenadier('flash', P);
    this.fragger = sq.grenadier('frag', P);
    if (!this.flasher || !this.fragger || !sq.blastSafeAt(P, grenadeRadius('frag'))) return false;
    sq.give(this.flasher, { kind: 'grenade', grenade: 'flash', at: P, until: sq.now + 8 });
    sq.markGrenadeUsed();
    holdOthers(sq, [this.flasher, this.fragger], P);
    if (this.fragger !== this.flasher) sq.give(this.fragger, { kind: 'hold', at: P, until: sq.now + 12 });
    return true;
  }

  update(sq: TacticalSquad): TacticStatus {
    const now = sq.now;
    if (this.step === 0) {
      const st = status(sq, this.flasher);
      if (st === 'failed' || st === 'dead') return 'failed';
      if (st === 'done') {
        this.step = 1;
        this.nextAt = now + sq.rng.range(...sq.cfg.tactics.doubleGrenadePauseSec);
      }
    } else if (this.step === 1 && now >= this.nextAt) {
      // точка могла сместиться: противник отошёл от светошумовой (слышно шаги)
      const P2 = sq.targetPoint();
      if (!P2 || !this.fragger?.alive || !sq.blastSafeAt(P2, grenadeRadius('frag'))) return 'done';
      sq.give(this.fragger, { kind: 'grenade', grenade: 'frag', at: P2, until: now + 8 });
      this.step = 2;
    } else if (this.step === 2) {
      const st = status(sq, this.fragger);
      if (st !== 'running') {
        this.step = 3;
        this.nextAt = now + 2.5;
      }
    } else if (this.step === 3 && now >= this.nextAt) return 'done';
    return 'running';
  }
}

/** Panzerfaust по укрытию или сквозь тонкую стену: противник засел, долго не выходит. */
class RocketThroughCover implements Tactic {
  readonly id = 'rocketThroughCover' as const;
  // зарядить (4,5 с), дойти до позиции и 1,5 с прицеливаться — приём не должен закончиться раньше
  readonly minDuration = 22;
  private g: Character | null = null;
  private doneAt = -1;

  start(sq: TacticalSquad): boolean {
    const P = sq.targetPoint();
    this.g = sq.byRole('grenadier');
    if (!P || !this.g || sq.rocketsLeft() <= 0) return false;
    const blast = rocketBlastOf(this.g);
    const launcher = this.g.equipment.slots.secondary ?? this.g.equipment.slots.primary;
    const bb = launcher ? items().get(launcher.id).weapon?.launcher?.backblast : undefined;
    if (!blast || !bb) return false;
    if (!sq.blastSafeAt(P, blast.radiusMeters + 1)) return false;
    const rocket = items()
      .all()
      .find((d) => d.ammo?.rocket)?.ammo?.rocket;
    const minD = Math.max((rocket?.armMeters ?? 3.5) + 1.5, blast.radiusMeters + 1.5);
    const spot = this.firingSpot(sq, this.g, P, minD, sq.cfg.tactics.rocketMaxRangeMeters, blast, bb);
    if (!spot) return false;
    sq.give(this.g, { kind: 'rocket', to: spot, at: P, until: sq.now + 22 });
    // остальные — прочь из зоны поражения и из-за спины гранатомётчика
    const taken: Pt[] = [spot];
    for (const m of sq.alive()) {
      if (m === this.g) continue;
      const hide = sq.hiddenSpot(m, P, blast.radiusMeters + 3, blast.radiusMeters + 14, 9, taken);
      if (hide) taken.push(hide);
      sq.give(m, { kind: 'hold', to: hide ?? undefined, at: P, crouch: true, until: sq.now + 22 });
    }
    return true;
  }

  private firingSpot(sq: TacticalSquad, g: Character, P: Pt, minD: number, maxD: number, blast: BlastStats, bb: LauncherStats['backblast']): Pt | null {
    const grid = sq.w.grid;
    const ts = sq.ts;
    const allow = sq.allow();
    const gx = grid.toTile(g.x);
    const gy = grid.toTile(g.y);
    const R = 12;
    let best: Pt | null = null;
    let bestScore = Infinity;
    for (let ty = gy - R; ty <= gy + R; ty++)
      for (let tx = gx - R; tx <= gx + R; tx++) {
        if (!grid.inBounds(tx, ty) || grid.isSolid(tx, ty) || grid.doorAt[grid.idx(tx, ty)] >= 0 || !allow(tx, ty)) continue;
        const x = grid.tileCenter(tx);
        const y = grid.tileCenter(ty);
        const d = dist(x, y, P.x, P.y) / ts;
        if (d < minD || d > maxD) continue;
        if (sq.memory.isDangerous(x, y, sq.now)) continue;
        if (backblastReflects(grid, x, y, Math.atan2(P.y - y, P.x - x), bb)) continue;
        if (!rocketPathOk(grid, { x, y }, P, blast)) continue;
        const score = dist(x, y, g.x, g.y) / ts + Math.abs(d - (minD + maxD) / 2) * 0.15;
        if (score < bestScore) {
          bestScore = score;
          best = { x, y };
        }
      }
    return best;
  }

  update(sq: TacticalSquad): TacticStatus {
    const st = status(sq, this.g);
    if (st === 'dead') return 'failed';
    if (st === 'failed') return 'failed';
    if (st === 'done' && this.doneAt < 0) {
      this.doneAt = sq.now;
      sq.markRocketUsed();
    }
    return this.doneAt >= 0 && sq.now - this.doneAt > 2.5 ? 'done' : 'running';
  }
}

/** Удар в момент уязвимости: услышали перезарядку, лечение, обыск — атакуют немедленно. */
class PunishVulnerability implements Tactic {
  readonly id = 'punishVulnerability' as const;
  readonly durationMult = 0.5;
  minDuration = 6;
  private rushers: Character[] = [];

  start(sq: TacticalSquad): boolean {
    const v = sq.memory.vulnerable;
    const P = v ? { x: v.x, y: v.y } : sq.targetPoint();
    if (!P) return false;
    this.rushers = [sq.byRole('breacher'), sq.byRole('assault')].filter((c): c is Character => !!c);
    if (!this.rushers.length) this.rushers = sq.alive().slice(0, 1);
    for (const r of this.rushers) sq.give(r, { kind: 'breach', to: P, at: P, delay: 0, sprint: true, until: sq.now + 9 });
    for (const m of sq.alive()) if (!this.rushers.includes(m)) sq.give(m, { kind: sq.roleOf(m.id) === 'grenadier' ? 'engage' : 'suppress', at: P, until: sq.now + 9 });
    sq.say(this.rushers[0] ?? sq.leader(), 'advance', { force: true });
    return true;
  }

  update(sq: TacticalSquad): TacticStatus {
    for (const r of this.rushers) if (r.alive && status(sq, r) === 'done' && sq.orderFor(r.id)?.kind === 'breach') sq.give(r, { kind: 'engage', until: sq.now + 10 });
    return 'running';
  }
}

/** Удержание выходов: противник в комнате с несколькими выходами — перекрыть их, внутрь не лезть. */
class HoldExits implements Tactic {
  readonly id = 'holdExits' as const;
  minDuration = 18;
  private startedAt = 0;
  private nadeAt = -1;
  private center: Pt | null = null;

  start(sq: TacticalSquad): boolean {
    const P = sq.targetPoint();
    if (!P) return false;
    const area = sq.area(P);
    if (area.area !== 'room' || area.exits.length < 2) return false;
    this.minDuration = sq.rng.range(...sq.cfg.tactics.holdExitsSec);
    this.startedAt = sq.now;
    this.center = area.center;
    const free = [...sq.alive()];
    const exits = [...area.exits];
    sq.debug.exits = exits.map((e) => ({ x: e.x, y: e.y }));
    while (exits.length && free.length) {
      // ближайшая пара «боец — выход»
      let bi = 0;
      let bj = 0;
      let bd = Infinity;
      for (let i = 0; i < free.length; i++)
        for (let j = 0; j < exits.length; j++) {
          const d = dist(free[i].x, free[i].y, exits[j].hold.x, exits[j].hold.y);
          if (d < bd) {
            bd = d;
            bi = i;
            bj = j;
          }
        }
      const m = free.splice(bi, 1)[0];
      const e = exits.splice(bj, 1)[0];
      sq.give(m, { kind: 'hold', to: e.hold, at: { x: e.x, y: e.y }, crouch: true, until: sq.now + this.minDuration + 2 });
    }
    for (const m of free) sq.give(m, { kind: 'hold', at: P, crouch: true, until: sq.now + this.minDuration + 2 });
    sq.say(sq.leader(), 'holdExits', { force: true });
    if (sq.now >= sq.grenadeReadyAt) this.nadeAt = sq.now + 4;
    return true;
  }

  update(sq: TacticalSquad): TacticStatus {
    if (this.nadeAt > 0 && sq.now >= this.nadeAt && this.center) {
      this.nadeAt = -1;
      if (sq.now >= sq.grenadeReadyAt && sq.blastSafeAt(this.center, grenadeRadius('frag'))) {
        const thrower = sq.grenadier('frag', this.center);
        if (thrower) {
          sq.give(thrower, { kind: 'grenade', grenade: 'frag', at: this.center, until: sq.now + 8 });
          sq.markGrenadeUsed();
        }
      }
    }
    for (const m of sq.alive()) {
      const o = sq.orderFor(m.id);
      if (o?.kind === 'grenade' && o.status !== 'running' && o.at) sq.give(m, { kind: 'hold', at: o.at, crouch: true, until: sq.now + 10 });
    }
    return sq.now - this.startedAt > this.minDuration ? 'done' : 'running';
  }
}

/** Противник стреляет из-за границы зоны: уходим с линии огня и ждём в засаде, а не стоим. */
class LeashAmbush implements Tactic {
  readonly id = 'leashAmbush' as const;
  minDuration = 12;
  private startedAt = 0;

  start(sq: TacticalSquad): boolean {
    const P = sq.targetPoint();
    if (!P) return false;
    this.startedAt = sq.now;
    const taken: Pt[] = [];
    for (const m of sq.alive()) {
      const spot = sq.hiddenSpot(m, P, 5, 22, 10, taken);
      if (spot) taken.push(spot);
      sq.give(m, { kind: 'hold', to: spot ?? undefined, at: P, crouch: true, silent: true, until: sq.now + this.minDuration });
    }
    return true;
  }

  update(sq: TacticalSquad): TacticStatus {
    const P = sq.targetPoint();
    if (P && sq.territory.contains(P.x, P.y)) return 'done';
    return sq.now - this.startedAt > this.minDuration ? 'done' : 'running';
  }
}

/** Перегруппировка по команде Бена: противник зашёл во фланг — отряд встаёт между ним и командиром. */
class Regroup implements Tactic {
  readonly id = 'regroup' as const;
  minDuration = 6;
  private startedAt = 0;

  start(sq: TacticalSquad): boolean {
    const P = sq.targetPoint();
    const ben = sq.commander;
    if (!P || !ben?.alive) return false;
    this.startedAt = sq.now;
    const taken: Pt[] = [];
    // между Беном и противником, ближе к Бену, с видимостью на противника
    const mid = { x: ben.x + (P.x - ben.x) * 0.3, y: ben.y + (P.y - ben.y) * 0.3 };
    for (const m of sq.alive()) {
      const spot = sq.firingSpot(m, P, 5, 20, taken, 10) ?? mid;
      taken.push(spot);
      sq.give(m, { kind: 'move', to: spot, at: P, sprint: true, until: sq.now + 10 });
    }
    sq.say(ben, 'regroup', { force: true });
    return true;
  }

  update(sq: TacticalSquad): TacticStatus {
    for (const m of sq.alive()) if (status(sq, m) === 'done' && sq.orderFor(m.id)?.kind === 'move') sq.give(m, { kind: 'engage', until: sq.now + 10 });
    return sq.now - this.startedAt > this.minDuration ? 'done' : 'running';
  }
}

export function createTactic(id: TacticId | 'leashAmbush' | 'regroup'): Tactic {
  switch (id) {
    case 'suppressManeuver':
      return new SuppressManeuver();
    case 'fakeAssault':
      return new FakeAssault();
    case 'fakeRetreat':
      return new FakeRetreat();
    case 'grenadeThenWait':
      return new GrenadeThenWait();
    case 'silentPause':
      return new SilentPause();
    case 'altRouteFlank':
      return new AltRouteFlank();
    case 'doubleGrenade':
      return new DoubleGrenade();
    case 'rocketThroughCover':
      return new RocketThroughCover();
    case 'punishVulnerability':
      return new PunishVulnerability();
    case 'holdExits':
      return new HoldExits();
    case 'leashAmbush':
      return new LeashAmbush();
    case 'regroup':
      return new Regroup();
  }
}
