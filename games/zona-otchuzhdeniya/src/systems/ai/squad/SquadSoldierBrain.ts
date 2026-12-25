/**
 * Боец тактического отряда: общее поведение члена отряда (SquadBrainBase) + приказы штаба:
 *  - патруль: колонна по следу переднего; передний на поворотах и у дверей держит угол;
 *  - тревога: шум проверяет один, второй прикрывает, остальные держат позиции;
 *  - бой и поиск: приказы приёмов — движение (в т.ч. тихим шагом по обходному маршруту),
 *    удержание с предприцеливанием, подавление, граната, выстрел из гранатомёта, штурм, отход,
 *    прочёсывание. Без приказа — бой по обстановке от укрытия к укрытию.
 * Раненый отходит за укрытие, просит прикрыть и перевязывается.
 */
import { Balance, items } from '../../../config/GameData';
import { angleDiff, degToRad, dist } from '../../../core/math';
import { allItems } from '../../inventory/Equipment';
import type { ItemInstance } from '../../inventory/Item';
import type { Character } from '../../raid/Character';
import type { RaidWorld } from '../../raid/RaidWorld';
import type { PxRect } from '../../world/TiledLoader';
import type { AiProfile } from '../AiConfig';
import type { SquadRole } from '../boss/BossConfig';
import { lineOfSight } from '../../world/Raycast';
import { SquadBrainBase } from './SquadBrainBase';
import { backblastReflects } from '../../combat/Rockets';
import { backblastSafe, type Pt } from './SquadGeometry';
import { rocketBlastOf, rocketImpactPoint } from './Tactics';
import type { GrenadeKind, Order, TacticalSquad } from './TacticalSquad';

type ExecResult = 'running' | 'done' | 'failed';

/** Ближе этого к видимой цели боец не подходит по приказу «идти» (м). */
const CLOSE_STOP_METERS = 6;
/** Штурм: ближе этого к видимой цели — стоп и огонь (м). */
const BREACH_STOP_METERS = 3.5;
/** Ближе этого к своей невзорвавшейся осколочной не подходить (м): осколки летят за радиус взрыва. */
const FRAG_KEEP_OUT_TILES = 10;

export class SquadSoldierBrain extends SquadBrainBase {
  private lastOrder: Order | null = null;
  private orderStep = 0;
  private orderTimer = 0;
  private routeIdx = 0;
  private searchIdx = 0;
  private searchPause = 0;
  private rocketYelled = false;
  /** Крикнул «Panzerfaust!» на этот заряд, стреляя из трубы без приказа. */
  private rpgCalled = false;
  /** Откуда бить из трубы, если с места нельзя; когда искали; с какого момента выстрел не получается. */
  private rpgSpot: Pt | null = null;
  private rpgSpotAt = -99;
  private rpgBlockedSince = -1;
  private rocketFired = false;
  private breachStarted = false;
  private healSpot: Pt | null = null;
  private healAsked = false;
  private moveFailTimer = 0;
  private dt = 1 / 60;
  private throwSpot: Pt | null = null;
  private lastClearCall = -99;

  constructor(
    w: RaidWorld,
    ch: Character,
    prof: AiProfile,
    zone: PxRect,
    groupId: string,
    squad: TacticalSquad,
    readonly role: SquadRole,
  ) {
    super(w, ch, prof, zone, groupId, squad);
    ch.tags.squadRole = role;
  }

  protected onHurt(): void {
    if (this.hpFrac() < 0.65) this.squad.say(this.ch, 'hurt', { chance: 0.5 });
  }

  // ===================================================================== кадр
  override update(dt: number): void {
    const ch = this.ch;
    const sq = this.squad;
    if (!ch.alive) return;
    this.dt = dt;
    this.commonTick(dt);
    const order = sq.phase === 'patrol' ? null : sq.orderFor(ch.id);
    this.applyGait(order);
    ch.tags.aiState = this.state;
    if (this.evadeGrenades()) return;
    // раненый: отойти и перевязаться под прикрытием
    if (this.state === 'heal') {
      this.squadHeal();
      return;
    }
    if (sq.phase !== 'patrol' && this.shouldHeal()) {
      this.setState('heal');
      this.squadHeal();
      return;
    }
    if (sq.phase === 'patrol') {
      if (this.state !== 'patrol') this.setState('patrol');
      ch.stance = 'stand';
      this.formation(dt);
      // трубу заряжают заранее, на марше, — чтобы не возиться с ней при встрече
      this.maintainLauncher(null, false);
      return;
    }
    const st = sq.phase === 'search' ? 'search' : sq.phase === 'alert' ? 'suspicious' : 'combat';
    if (this.state !== st) this.setState(st);
    const visible = this.targetVisible();
    this.upkeepWeapon(visible);
    // патроны кончились (в руках нож) — приказ не выполнить: за укрытие, снарядить магазины
    if (ch.activeSlot === 'melee') {
      if (order && order.status === 'running') sq.orderDone(ch.id, false);
      this.lastOrder = null;
      this.unarmedTick(dt, visible);
      return;
    }
    if (order !== this.lastOrder) {
      this.lastOrder = order;
      this.orderStep = 0;
      this.orderTimer = 0;
      this.routeIdx = 0;
      this.searchIdx = 0;
      this.searchPause = 0;
      this.rocketYelled = false;
      this.rocketFired = false;
      this.breachStarted = false;
      this.moveFailTimer = 0;
      this.throwSpot = null;
      this.lastClearCall = -99;
      this.path = [];
      this.pathGoal = null;
      ch.stance = 'stand';
    }
    this.orderTimer += dt;
    const res = this.exec(order, dt, visible);
    if (res !== 'running' && order && order.status === 'running') sq.orderDone(ch.id, res === 'done');
    this.maintainLauncher(order, visible);
  }

  /** Тихий шаг, нарочно громкий (ложный отход) или обычный для отряда. */
  private applyGait(o: Order | null): void {
    const c = this.squad.cfg;
    const ch = this.ch;
    if (o?.status === 'running' && o.quiet) {
      ch.stepLoudness = c.ben.sneakStepLoudness;
      ch.speedMult = c.ben.sneakSpeedMult;
    } else if (o?.status === 'running' && o.loud) {
      ch.stepLoudness = 1.3;
      ch.speedMult = 1;
    } else {
      ch.stepLoudness = c.squadStepLoudness;
      ch.speedMult = 1;
    }
  }

  // ===================================================================== приказы
  private exec(o: Order | null, dt: number, visible: boolean): ExecResult {
    // свой перекрывает линию огня — шаг в сторону (для боя по обстановке, удержания и подавления)
    if (!o || o.status !== 'running' || o.kind === 'engage' || o.kind === 'hold' || o.kind === 'suppress') {
      const tp = visible && this.target ? { x: this.target.x, y: this.target.y } : (o?.at ?? this.enemyPoint());
      if (tp && this.sidestepIfBlocked(tp)) return 'running';
    }
    if (!o) {
      this.engage(dt, visible, false);
      return 'running';
    }
    if (o.status !== 'running') {
      // приказ исполнен: держим позицию и точку (или бой по обстановке)
      if (o.at && o.kind !== 'engage' && o.kind !== 'search') this.holdAt(o.at, !!o.crouch, dt, visible);
      else this.engage(dt, visible, false);
      return 'running';
    }
    switch (o.kind) {
      case 'engage':
        this.engage(dt, visible, false);
        return 'running';
      case 'move':
        return this.execMove(o, visible);
      case 'hold':
        return this.execHold(o, dt, visible);
      case 'suppress':
        return this.execSuppress(o, dt, visible);
      case 'grenade':
        return this.execGrenade(o, visible);
      case 'rocket':
        return this.execRocket(o);
      case 'breach':
        return this.execBreach(o, visible);
      case 'retreat':
        return this.execRetreat(o, visible);
      case 'search':
        return this.execSearch(o, dt, visible);
    }
  }

  /** Бой по обстановке: укрытие рядом, из укрытия — огонь; цели не видно — держим и целимся туда, где была. */
  private engage(dt: number, visible: boolean, aggressive: boolean): void {
    const ch = this.ch;
    const w = this.w;
    const lk = this.enemyPoint();
    if (!lk) {
      this.lookAroundTick(dt);
      return;
    }
    const dT = dist(ch.x, ch.y, lk.x, lk.y) / this.ts;
    this.coverTimer -= dt;
    if (!this.cover || this.coverTimer <= 0) {
      this.coverTimer = w.rng.range(4, 8);
      this.releaseCover();
      const cp = this.svc.cover.find(ch.x, ch.y, lk.x, lk.y, 7, this.svc.takenCover);
      if (cp && this.navAllow?.(cp.tx, cp.ty) !== false && !this.squad.memory.isDangerous(cp.x, cp.y, w.time)) {
        this.cover = cp;
        this.svc.takenCover.add(`${cp.tx},${cp.ty}`);
        this.goTo(cp, true);
      }
    }
    let moving = false;
    if (this.cover && dist(ch.x, ch.y, this.cover.x, this.cover.y) > 8) {
      this.follow(visible && dT < 20 && !this.target?.moving);
      moving = true;
    } else {
      this.path = [];
      if (this.cover?.low) ch.stance = 'crouch';
      if (visible || w.time - this.targetSeenAt < 1.5) ch.intent.lean = this.peekSide(lk);
    }
    if (visible && this.target) {
      if (!ch.action) this.shoot(dt, this.target, true, moving, dT);
      return;
    }
    ch.intent.lookAngle = Math.atan2(lk.y - ch.eyeY, lk.x - ch.eyeX);
    ch.intent.aim = !moving;
    // видели только что — короткое подавление туда, где скрылся
    if (w.time - this.targetSeenAt < 2 && w.rng.chance(this.prof.suppress * dt)) this.suppressNext = Math.min(this.suppressNext, w.time);
    if (w.time - this.targetSeenAt < 3) this.fireAt(lk);
    // брейчер (или по команде) сближается перебежками от укрытия к укрытию, пока другие держат
    if ((aggressive || this.role === 'breacher') && !moving && w.time - this.targetSeenAt > 4 && dT > 6 && w.rng.chance(dt * 0.4)) {
      const k = 5 / Math.max(5, dT);
      const mid = { x: ch.x + (lk.x - ch.x) * k * 1.5, y: ch.y + (lk.y - ch.y) * k * 1.5 };
      const cp = this.svc.cover.find(mid.x, mid.y, lk.x, lk.y, 5, this.svc.takenCover);
      if (cp && dist(cp.x, cp.y, lk.x, lk.y) < dist(ch.x, ch.y, lk.x, lk.y) - this.ts * 2 && !this.squad.memory.isDangerous(cp.x, cp.y, w.time)) {
        this.releaseCover();
        this.cover = cp;
        this.svc.takenCover.add(`${cp.tx},${cp.ty}`);
        this.goTo(cp, true);
      }
    }
  }

  private execMove(o: Order, visible: boolean): ExecResult {
    const ch = this.ch;
    const dest = o.route ? o.route[Math.min(this.routeIdx, o.route.length - 1)] : o.to;
    if (!dest) return 'done';
    if (dist(ch.x, ch.y, dest.x, dest.y) < this.ts * 0.9) {
      if (!o.route) return 'done';
      this.routeIdx++;
      this.path = [];
      return this.routeIdx >= o.route.length ? 'done' : 'running';
    }
    // цель видна и уже рядом — дальше не идём (не вылезать на противника вплотную), бой с места
    const tDist = this.target ? dist(ch.x, ch.y, this.target.x, this.target.y) : Infinity;
    if (visible && tDist < this.ts * CLOSE_STOP_METERS) return 'done';
    // впереди вот-вот взорвётся своя осколочная — переждать, не лезть под осколки
    if (this.friendlyFragNear(dest, FRAG_KEEP_OUT_TILES) && this.friendlyFragNear(ch, 16)) {
      this.holdAt(o.at ?? dest, true, this.dt, visible);
      return 'running';
    }
    // по видимой цели стреляем и на ходу (тихий обход — только вблизи, чтобы не выдать себя)
    const shoot = visible && (!o.quiet || tDist < this.ts * 12);
    if (!this.moveTo(dest, !!o.sprint && !shoot)) {
      this.moveFailTimer += this.dt;
      if (this.moveFailTimer > 1.5) return 'failed';
    }
    if (shoot) this.shootIfVisible(this.dt, visible, true);
    else if (o.at && dist(ch.x, ch.y, o.at.x, o.at.y) < this.ts * 14) {
      ch.intent.lookAngle = Math.atan2(o.at.y - ch.eyeY, o.at.x - ch.eyeX);
      ch.intent.aim = true;
    } else if (ch.intent.moveX || ch.intent.moveY) ch.intent.lookAngle = Math.atan2(ch.intent.moveY, ch.intent.moveX);
    return 'running';
  }

  private execHold(o: Order, dt: number, visible: boolean): ExecResult {
    const ch = this.ch;
    if (o.to && this.orderStep === 0 && dist(ch.x, ch.y, o.to.x, o.to.y) > this.ts * 0.7) {
      if (!this.moveTo(o.to, false)) this.orderStep = 1;
      if (!this.shootIfVisible(dt, visible, true) && o.at) {
        ch.intent.lookAngle = Math.atan2(o.at.y - ch.eyeY, o.at.x - ch.eyeX);
        ch.intent.aim = true;
      }
      return 'running';
    }
    this.orderStep = 1;
    this.holdAt(o.at ?? this.enemyPoint() ?? { x: ch.x + Math.cos(ch.facing), y: ch.y + Math.sin(ch.facing) }, !!o.crouch, dt, visible);
    return 'running';
  }

  private execSuppress(o: Order, dt: number, visible: boolean): ExecResult {
    const ch = this.ch;
    if (o.to && this.orderStep === 0 && dist(ch.x, ch.y, o.to.x, o.to.y) > this.ts * 0.7) {
      if (!this.moveTo(o.to, false)) this.orderStep = 1;
      this.shootIfVisible(dt, visible, true);
      return 'running';
    }
    this.orderStep = 1;
    this.path = [];
    if (this.shootIfVisible(dt, visible, false)) return 'running';
    const at = o.at ?? this.enemyPoint();
    if (!at) return 'done';
    if (o.loud && this.w.rng.chance(dt * 0.12)) this.squad.say(ch, 'advance');
    this.fireAt(at);
    return 'running';
  }

  private findGrenade(kind: GrenadeKind): ItemInstance | null {
    return allItems(this.ch.equipment).find((it) => items().get(it.id).grenade?.kind === kind) ?? null;
  }

  /** Граната в точку: подойти на дистанцию броска, не ближе радиуса поражения, только если своих там нет. */
  private execGrenade(o: Order, visible: boolean): ExecResult {
    const ch = this.ch;
    const w = this.w;
    const kind = o.grenade ?? 'frag';
    const item = this.findGrenade(kind);
    const at = o.at;
    if (!item || !at) return 'failed';
    const ts = this.ts;
    const gc = Balance.combat.grenades;
    const radius = items().get(item.id).grenade?.radius ?? 5;
    const d = dist(ch.x, ch.y, at.x, at.y);
    if (ch.action?.kind === 'throw') return 'running';
    if (d > gc.maxThrowMeters * ts * 0.92) {
      if (!this.moveTo(at, false)) return 'failed';
      this.shootIfVisible(this.dt, visible, true);
      return 'running';
    }
    if (kind === 'frag' && d < (radius + 1) * ts) {
      const away = { x: ch.x + (ch.x - at.x) * 0.6, y: ch.y + (ch.y - at.y) * 0.6 };
      if (!this.moveTo(away, true)) return 'failed';
      return 'running';
    }
    // линия броска должна быть чистой — иначе граната отскочит от стены (стекла, сетки) обратно к своим;
    // место для броска ищется по той же линии, а не по видимости: сквозь стекло видно, а бросить нельзя
    const g = w.grid;
    const throwBlocks = (x: number, y: number) => g.isSolid(x, y) && !g.materialAt(x, y)?.lowCover;
    if (!lineOfSight(g, ch.x, ch.y, at.x, at.y, throwBlocks)) {
      if (this.orderStep === 0) {
        const spot = this.squad.firingSpot(ch, at, kind === 'frag' ? radius + 1 : 3, gc.maxThrowMeters * 0.9, [], 7, throwBlocks);
        if (!spot) return 'failed';
        this.throwSpot = spot;
        this.orderStep = 1;
      }
      // пришёл, а линии всё нет — не стоять зря
      if (!this.throwSpot || dist(ch.x, ch.y, this.throwSpot.x, this.throwSpot.y) < ts * 0.5 || !this.moveTo(this.throwSpot, false) || this.orderTimer > 9) return 'failed';
      return 'running';
    }
    this.path = [];
    if (kind !== 'smoke' && !this.squad.blastSafeAt(at, kind === 'frag' ? radius : 2)) {
      ch.intent.lookAngle = Math.atan2(at.y - ch.y, at.x - ch.x);
      return this.orderTimer > 6 ? 'failed' : 'running';
    }
    const a = Math.atan2(at.y - ch.y, at.x - ch.x);
    ch.intent.lookAngle = a;
    if (Math.abs(angleDiff(ch.facing, a)) > degToRad(12) || ch.action) return 'running';
    if (!w.combat.throwGrenade(ch, item, at.x, at.y)) return 'running';
    this.squad.say(ch, kind === 'frag' ? 'grenade' : kind === 'flash' ? 'flashbang' : 'smoke', { force: kind !== 'smoke' });
    return 'done';
  }

  /**
   * РПГ — фишка гранатомётчика: из заряженной трубы бьёт по видимому противнику без приказа,
   * не оглядываясь на своих (кроме общего правила — не стрелять сквозь своего на линии огня).
   * Бережёт только себя (rocketSelfSafe). Перед выстрелом — «Panzerfaust!».
   */
  protected override shoot(dt: number, tgt: Character, visible: boolean, moving: boolean, dT: number): void {
    const ch = this.ch;
    const w = this.w;
    const wpn = ch.activeWeapon;
    if (wpn?.chamber && items().get(wpn.id).weapon?.launcher) {
      const st = this.rpgCheck(ch, tgt);
      if (st !== 'ok') {
        if (this.rpgBlockedSince < 0) this.rpgBlockedSince = w.time;
        // отсюда бить нельзя (свой на линии, спиной к стене) — шаг туда, откуда можно
        if (this.stepToRpgSpot(tgt)) return;
        // уйти некуда, а мешает только стена позади — через пару секунд стреляет всё равно
        if (!(st === 'wall' && w.time - this.rpgBlockedSince > 2)) {
          ch.intent.lookAngle = Math.atan2(tgt.y - ch.eyeY, tgt.x - ch.eyeX);
          ch.intent.aim = true;
          return;
        }
      } else this.rpgBlockedSince = -1;
      if (!this.rpgCalled) {
        this.rpgCalled = true;
        this.squad.say(ch, 'panzerfaust', { force: true });
      }
    }
    super.shoot(dt, tgt, visible, moving, dT);
  }

  /**
   * Можно ли бить из трубы с точки from: close — взрыв придётся рядом с ним самим (цель или стена на
   * пути ближе радиуса взрыва), friend — свой на линии огня, wall — стена вплотную позади (струя отразится).
   */
  private rpgCheck(from: Pt, at: Pt, friendMargin = 0): 'ok' | 'close' | 'friend' | 'wall' {
    const launcher = this.launcher();
    const blast = rocketBlastOf(this.ch);
    const bb = launcher ? items().get(launcher.id).weapon?.launcher?.backblast : undefined;
    if (!blast || !bb) return 'close';
    const g = this.w.grid;
    const minD = (blast.radiusMeters + 1) * this.ts;
    if (dist(from.x, from.y, at.x, at.y) < minD) return 'close';
    const impact = rocketImpactPoint(g, from, at);
    if (dist(from.x, from.y, impact.x, impact.y) < minD) return 'close';
    if (this.friendOnLine(from, at, friendMargin)) return 'friend';
    if (backblastReflects(g, from.x, from.y, Math.atan2(at.y - from.y, at.x - from.x), bb)) return 'wall';
    return 'ok';
  }

  /** Ближайшее место (до 6 клеток), откуда цель видна и бить из трубы можно (свои — с запасом от линии). */
  private findRpgSpot(at: Pt): Pt | null {
    const ch = this.ch;
    const g = this.w.grid;
    const cx = g.toTile(ch.x);
    const cy = g.toTile(ch.y);
    let best: Pt | null = null;
    let bestD = Infinity;
    for (let ty = cy - 6; ty <= cy + 6; ty++)
      for (let tx = cx - 6; tx <= cx + 6; tx++) {
        if (g.isSolid(tx, ty) || (this.navAllow && !this.navAllow(tx, ty))) continue;
        const p = { x: g.tileCenter(tx), y: g.tileCenter(ty) };
        const d = dist(p.x, p.y, ch.x, ch.y);
        if (d >= bestD || d > this.ts * 6.5) continue;
        if (!lineOfSight(g, p.x, p.y, at.x, at.y, (x, y) => g.blocksVisionHard(x, y))) continue;
        if (this.rpgCheck(p, at, 0.4) !== 'ok') continue;
        best = p;
        bestD = d;
      }
    return best;
  }

  /** Перейти на место для выстрела из трубы (ищется раз в 1,5 с). true — идёт. */
  private stepToRpgSpot(at: Pt): boolean {
    const ch = this.ch;
    if (this.w.time - this.rpgSpotAt > 1.5) {
      this.rpgSpotAt = this.w.time;
      this.rpgSpot = this.findRpgSpot(at);
    }
    const s = this.rpgSpot;
    if (!s) return false;
    const d = dist(ch.x, ch.y, s.x, s.y);
    if (d < this.ts * 0.15) return false;
    if (d < this.ts * 0.9) {
      // последние шаги — прямо в точку: путь по клеткам останавливается раньше, а линия огня — на волоске
      this.path = [];
      ch.intent.moveX = (s.x - ch.x) / d;
      ch.intent.moveY = (s.y - ch.y) / d;
    } else if (!this.moveTo(s, false)) return false;
    ch.intent.lookAngle = Math.atan2(at.y - ch.eyeY, at.x - ch.eyeX);
    return true;
  }

  private launcher(): ItemInstance | null {
    const eq = this.ch.equipment;
    for (const s of ['secondary', 'primary'] as const) {
      const it = eq.slots[s];
      if (it && items().get(it.id).weapon?.launcher) return it;
    }
    return null;
  }

  private launcherSlot(): 'secondary' | 'primary' {
    const eq = this.ch.equipment;
    return eq.slots.secondary && items().get(eq.slots.secondary.id).weapon?.launcher ? 'secondary' : 'primary';
  }

  private sidearmSlot(): 'holster' | 'primary' | null {
    const eq = this.ch.equipment;
    if (eq.slots.primary && !items().get(eq.slots.primary.id).weapon?.launcher) return 'primary';
    return eq.slots.holster ? 'holster' : null;
  }

  /**
   * Выстрел из гранатомёта: зарядить (за укрытием), выйти на огневую позицию, проверить, что своих
   * нет ни в зоне поражения, ни позади (реактивная струя), крикнуть «Panzerfaust!» и 1,5 с целиться.
   */
  private execRocket(o: Order): ExecResult {
    const ch = this.ch;
    const w = this.w;
    const launcher = this.launcher();
    const at = o.at;
    if (!launcher || !at) return 'failed';
    if (this.rocketFired && !launcher.chamber) {
      const side = this.sidearmSlot();
      if (side && !ch.action) w.combat.switchWeapon(ch, side);
      return 'done';
    }
    const active = ch.activeWeapon === launcher;
    if (!active) {
      if (!ch.action) w.combat.switchWeapon(ch, this.launcherSlot());
      return 'running';
    }
    if (!launcher.chamber) {
      if (!ch.action && !w.combat.reload(ch, false)) return 'failed';
      return 'running';
    }
    if (o.to && this.orderStep === 0 && dist(ch.x, ch.y, o.to.x, o.to.y) > this.ts * 0.6) {
      // стрелять только с выбранной позиции (оттуда проверены путь ракеты и струя)
      if (!this.moveTo(o.to, false)) {
        this.moveFailTimer += this.dt;
        if (this.moveFailTimer > 2) return 'failed';
      } else this.moveFailTimer = 0;
      if (ch.intent.moveX || ch.intent.moveY) ch.intent.lookAngle = Math.atan2(ch.intent.moveY, ch.intent.moveX);
      return 'running';
    }
    this.orderStep = 1;
    this.path = [];
    const a = Math.atan2(at.y - ch.eyeY, at.x - ch.eyeX);
    ch.intent.lookAngle = a;
    const blast = rocketBlastOf(ch);
    const bb = items().get(launcher.id).weapon?.launcher?.backblast;
    const rocket = launcher.chamber ? items().get(launcher.chamber).ammo?.rocket : undefined;
    // куда реально придёт взрыв: первая преграда на пути или сама точка
    const impact = rocketImpactPoint(w.grid, { x: ch.eyeX, y: ch.eyeY }, at);
    const minImpact = Math.max(rocket?.armMeters ?? 3.5, (blast?.radiusMeters ?? 6) + 1) * this.ts;
    const safe =
      !!blast &&
      !!bb &&
      dist(ch.x, ch.y, impact.x, impact.y) >= minImpact &&
      this.squad.blastSafeAt(impact, blast.radiusMeters + 1) &&
      !this.friendInLineTo(at, 0.6) &&
      backblastSafe(w.grid, { id: ch.id, x: ch.x, y: ch.y, alive: true, facing: ch.facing }, bb, this.squad.friends());
    if (!safe) {
      // позади свои — пусть отойдут из-под струи
      if (bb && this.orderTimer - this.lastClearCall > 1.5) {
        this.lastClearCall = this.orderTimer;
        this.squad.clearBackblast(ch, bb);
      }
      return this.orderTimer > 16 ? 'failed' : 'running';
    }
    // предупреждение всегда: крик и видимая подготовка
    if (!this.rocketYelled) {
      this.rocketYelled = true;
      this.squad.say(ch, 'panzerfaust', { force: true });
    }
    ch.intent.aim = true;
    const rt = w.combat.runtime(ch);
    if (rt.aimProgress >= 1 && Math.abs(angleDiff(ch.facing, a)) < degToRad(2.5)) {
      ch.intent.fire = true;
      ch.intent.firePressed = true;
      this.rocketFired = true;
    }
    return 'running';
  }

  /** Гранатомётчик без приказа: заряжает пусковое за укрытием и держит пистолет. */
  /**
   * Пока есть заряды, в руках у гранатомётчика заряженная труба; выстрелил — сразу заряжает новую.
   * Пистолет — когда зарядов не осталось или противник вплотную (ближе радиуса взрыва).
   */
  private maintainLauncher(o: Order | null, visible: boolean): void {
    if (this.role !== 'grenadier' || this.ch.action) return;
    if (o?.kind === 'rocket' && o.status === 'running') return;
    const launcher = this.launcher();
    if (!launcher) return;
    const w = this.w;
    const ch = this.ch;
    if (!launcher.chamber) this.rpgCalled = false;
    const hasRocket = allItems(ch.equipment).some((it) => !!items().get(it.id).ammo?.rocket);
    const active = ch.activeWeapon === launcher;
    const closeR = ((rocketBlastOf(ch)?.radiusMeters ?? 6) + 1) * this.ts;
    const tgt = this.target;
    const tDist = visible && tgt ? dist(ch.x, ch.y, tgt.x, tgt.y) : Infinity;
    if (active) {
      if (tDist < closeR || (!launcher.chamber && !hasRocket)) {
        const side = this.sidearmSlot();
        if (side) w.combat.switchWeapon(ch, side);
        return;
      }
      if (!launcher.chamber) w.combat.reload(ch, false);
      return;
    }
    // в руках пистолет, а из трубы есть чем стрелять и противник не вплотную — снова труба
    if ((launcher.chamber || hasRocket) && tDist > closeR + 3 * this.ts) w.combat.switchWeapon(ch, this.launcherSlot());
  }

  private execBreach(o: Order, visible: boolean): ExecResult {
    const ch = this.ch;
    const to = o.to;
    if (!to) return 'done';
    if (this.orderTimer < (o.delay ?? 0)) {
      this.holdAt(to, false, this.dt, visible);
      return 'running';
    }
    if (!this.breachStarted) {
      this.breachStarted = true;
      this.squad.say(ch, 'advance', { chance: 0.5 });
    }
    if (dist(ch.x, ch.y, to.x, to.y) < this.ts * 1.3) return 'done';
    // штурм: увидел противника вплотную — встаём и стреляем, а не бежим на него
    if (visible && this.target && dist(ch.x, ch.y, this.target.x, this.target.y) < this.ts * BREACH_STOP_METERS) return 'done';
    // своя осколочная ещё не взорвалась там, куда штурмуем (или рядом), — ждём взрыва
    if (this.friendlyFragNear(to, FRAG_KEEP_OUT_TILES) || this.friendlyFragNear(ch, FRAG_KEEP_OUT_TILES)) {
      this.holdAt(to, true, this.dt, visible);
      return 'running';
    }
    const ok = this.moveTo(to, (o.sprint ?? true) && !visible);
    if (!ok && this.orderTimer > 1) return 'failed';
    if (!this.shootIfVisible(this.dt, visible, true)) {
      ch.intent.lookAngle = Math.atan2(to.y - ch.eyeY, to.x - ch.eyeX);
      ch.intent.aim = !o.sprint;
    }
    return 'running';
  }

  private execRetreat(o: Order, visible: boolean): ExecResult {
    const ch = this.ch;
    const to = o.to;
    if (!to) return 'done';
    if (dist(ch.x, ch.y, to.x, to.y) < this.ts) return 'done';
    const close = visible && !!this.target && dist(ch.x, ch.y, this.target.x, this.target.y) < this.ts * 8;
    if (!this.moveTo(to, !!o.sprint && !close) && this.orderTimer > 1) return 'failed';
    if (close) this.shootIfVisible(this.dt, visible, true);
    else if (ch.intent.moveX || ch.intent.moveY) ch.intent.lookAngle = Math.atan2(ch.intent.moveY, ch.intent.moveX);
    return 'running';
  }

  /** Прочёсывание: от точки к точке, на каждой — осмотреться с оружием наготове. */
  private execSearch(o: Order, dt: number, visible: boolean): ExecResult {
    const ch = this.ch;
    const pts = o.points ?? [];
    if (this.shootIfVisible(dt, visible, false)) return 'running';
    if (this.searchIdx >= pts.length) return 'done';
    if (this.searchPause > 0) {
      this.searchPause -= dt;
      ch.intent.lookAngle = ch.facing + Math.sin(this.stateTime * 1.7) * 0.05;
      ch.intent.aim = true;
      return 'running';
    }
    const p = pts[this.searchIdx];
    if (dist(ch.x, ch.y, p.x, p.y) < this.ts * 1.2) {
      this.searchIdx++;
      this.searchPause = this.w.rng.range(1.2, 2.5);
      this.path = [];
      return 'running';
    }
    if (!this.moveTo(p, false)) {
      this.searchIdx++;
      return 'running';
    }
    ch.intent.aim = true;
    if (ch.intent.moveX || ch.intent.moveY) ch.intent.lookAngle = Math.atan2(ch.intent.moveY, ch.intent.moveX);
    return 'running';
  }

  // ===================================================================== лечение
  private shouldHeal(): boolean {
    if (this.ch.action || !this.needsHeal()) return false;
    // противник на виду — сперва бой, кроме сильного кровотечения (squadHeal сперва уводит за укрытие)
    if (this.w.time - this.targetSeenAt < 2.5 && !this.urgentHeal()) return false;
    return allItems(this.ch.equipment).some((it) => !!items().get(it.id).med);
  }

  /** Отойти за укрытие от противника, попросить прикрыть, перевязаться. */
  private squadHeal(): void {
    const ch = this.ch;
    if (!this.healAsked) {
      this.healAsked = true;
      this.squad.say(ch, 'hurt', { chance: 0.8 });
      this.squad.requestCover(ch.id);
      const P = this.enemyPoint();
      this.healSpot = P ? this.squad.hiddenSpot(ch, P, 3, 14, 6) : null;
    }
    if (this.healSpot && dist(ch.x, ch.y, this.healSpot.x, this.healSpot.y) > this.ts * 0.7 && !ch.action) {
      if (this.moveTo(this.healSpot, true)) return;
      this.healSpot = null;
    }
    this.doHeal();
    if (this.state !== 'heal') {
      this.healAsked = false;
      this.healSpot = null;
    }
  }
}
