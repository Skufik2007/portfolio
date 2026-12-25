/**
 * Босс «Директор» — «подвижная стена». Медленный, не бегает, поворачивается с ограниченной
 * скоростью (Character.turnRateDeg), держит щит к последней известной позиции противника.
 *
 *  Патруль (точки из карты, случайный порядок, остановки) → Бой:
 *   - держит дистанцию preferredRange; ближе minRange — отходит лицом к противнику, внутри зоны,
 *     не упираясь в стены (и не зажимая охранника в слоте);
 *   - зашли во фланг/тыл — разворачивается и смещается спиной к стене или к охраннику;
 *   - стреляет из пистолета короткими сериями, пока видит цель (серия попаданий в щит прерывает стрельбу);
 *   - стреляют из-за границы зоны — не идёт следом, уходит с линии огня в укрытие внутри зоны;
 *   - потерял цель — сам не ищет: держит направление и посылает охранника проверить;
 *  Лечение за щитом, если сильно ранен и противника не видно.
 *  Ослеплён светошумовой — пятится и не стреляет прицельно.
 *  Вся охрана погибла — «осада»: отходит в укреплённую точку и держит её щитом ко входу.
 *  Команды свите — голосом («Обходи!», «Прикрой!», «Он слева!»): это информация и для игрока.
 */
import { items } from '../../../config/GameData';
import { angleDiff, degToRad, dist } from '../../../core/math';
import { hasEffect } from '../../health/BodyParts';
import { allItems } from '../../inventory/Equipment';
import type { Character } from '../../raid/Character';
import type { RaidWorld } from '../../raid/RaidWorld';
import { lineOfSight } from '../../world/Raycast';
import type { PxRect } from '../../world/TiledLoader';
import { AiBrain } from '../AiBrain';
import { AI_CFG, type AiProfile } from '../AiConfig';
import type { BossSquad, Pt, SquadMember } from './BossSquad';

export class DirectorBrain extends AiBrain implements SquadMember {
  private patrolQueue: Pt[] = [];
  private pause = 0;
  private orderIssued = false;
  private commandTimer = 3;
  private sideCallTimer = 0;
  private reportedAt = -99;
  private moveGoalTimer = 0;
  private lastShieldHits = 0;

  constructor(
    w: RaidWorld,
    ch: Character,
    prof: AiProfile,
    zone: PxRect,
    groupId: string,
    private readonly squad: BossSquad,
  ) {
    super(w, ch, prof, zone, groupId);
    this.navAllow = squad.territory.filter(0);
    this.doorCost = squad.cfg.doorCost;
    this.state = 'patrol';
    squad.members.set(ch.id, this);
    // Попадание в щит — тоже контакт: цель примерно в направлении выстрела
    w.shieldListeners.push((bearer, attacker, pierced) => {
      if (bearer !== ch || !ch.alive || !attacker || !this.isHostile(attacker)) return;
      // бронебойные — подсказка и игроку, и свите
      if (pierced) {
        this.voiceCd = 0;
        this.voice('pierced', 0.8);
      }
      if (this.canSee(attacker)) {
        this.target = attacker;
        this.lastKnown = { x: attacker.x, y: attacker.y };
        this.lastKnownTime = w.time;
      } else if (!this.target) {
        this.target = attacker;
        const a = Math.atan2(attacker.y - ch.y, attacker.x - ch.x);
        const d = dist(ch.x, ch.y, attacker.x, attacker.y) * w.rng.range(0.7, 1.2);
        this.lastKnown = { x: ch.x + Math.cos(a) * d, y: ch.y + Math.sin(a) * d };
        this.lastKnownTime = w.time;
      }
      if (this.state !== 'combat' && this.state !== 'siege' && this.state !== 'heal') this.setState('combat');
    });
  }

  private get cfg() {
    return this.squad.cfg;
  }

  protected override voiceLines(kind: string): string[] | undefined {
    return this.cfg.voice[kind];
  }

  receiveIntel(target: Character, x: number, y: number): void {
    if (!this.ch.alive || !target.alive || !this.isHostile(target)) return;
    if (this.state === 'combat' && this.w.time - this.targetSeenAt < 1) return;
    this.target = target;
    this.lastKnown = { x, y };
    this.lastKnownTime = this.w.time;
    if (this.state !== 'combat' && this.state !== 'heal' && this.state !== 'siege') this.setState('combat');
  }

  protected override perceive(): void {
    const before = this.targetSeenAt;
    super.perceive();
    if (this.target && this.targetSeenAt > before && this.w.time - this.reportedAt > 1) {
      this.reportedAt = this.w.time;
      this.squad.report(this.ch.id, this.target, this.target.x, this.target.y, this.w.time);
    }
  }

  override update(dt: number): void {
    const ch = this.ch;
    if (!ch.alive) return;
    this.stateTime += dt;
    this.voiceCd -= dt;
    this.repathTimer -= dt;
    this.percTimer -= dt;
    this.commandTimer -= dt;
    this.sideCallTimer -= dt;
    this.moveGoalTimer -= dt;
    if (this.percTimer <= 0) {
      this.percTimer = AI_CFG.perception.tickInterval;
      this.perceive();
    }
    const it = ch.intent;
    it.fire = false;
    it.firePressed = false;
    it.aim = false;
    it.sprint = false;
    it.lean = 0;
    it.moveX = 0;
    it.moveY = 0;
    ch.tags.aiState = this.state;
    // застревание — перестроить путь
    const moved = dist(ch.x, ch.y, this.lastPos.x, this.lastPos.y);
    this.lastPos = { x: ch.x, y: ch.y };
    if (this.path.length && moved < 0.15) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 1.5) {
        this.stuckTimer = 0;
        if (this.pathGoal) this.goTo(this.pathGoal, true);
        if (!this.path.length) this.pathGoal = null;
      }
    } else this.stuckTimer = 0;
    // реплика на попадания в щит
    const sh = ch.shield;
    if (sh && sh.hits > this.lastShieldHits) {
      this.lastShieldHits = sh.hits;
      this.voice('hurt', 0.2);
    }

    // Вне территории — вернуться в приоритетном порядке (путь без поводка до ближайшей точки зоны)
    const terr = this.squad.territory;
    if (!terr.contains(ch.x, ch.y)) {
      const inside = terr.nearestInside(ch.x, ch.y, this.ts * 1.5);
      const keep = this.navAllow;
      this.navAllow = null;
      if (!this.path.length || this.repathTimer <= 0) this.goTo(inside, true);
      this.navAllow = keep;
      this.follow(false);
      if (this.lastKnown) it.lookAngle = Math.atan2(this.lastKnown.y - ch.y, this.lastKnown.x - ch.x);
      return;
    }
    // Ослеплён светошумовой: пятится, прицельно не стреляет
    if (hasEffect(ch.health, 'blind')) {
      if (this.lastKnown) this.stepBack(this.lastKnown, 2);
      this.follow(false);
      return;
    }
    // Осада: вся охрана погибла
    if (this.squad.guards.length && !this.squad.aliveGuards().length && this.state !== 'siege' && this.state !== 'heal') {
      this.voice('siege', 1);
      this.setState('siege');
    }
    switch (this.state) {
      case 'combat':
        this.bossCombat(dt);
        break;
      case 'search':
        this.bossHoldAndCheck(this.lastKnown, AI_CFG.perception.searchTime);
        break;
      case 'suspicious':
        this.bossHoldAndCheck(this.suspect, AI_CFG.perception.suspiciousTime);
        break;
      case 'heal':
        this.bossHeal();
        break;
      case 'siege':
        this.bossSiege(dt);
        break;
      default:
        this.bossPatrol(dt);
    }
  }

  // ===================== Патруль =====================
  private bossPatrol(dt: number): void {
    const ch = this.ch;
    const w = this.w;
    if (this.state !== 'patrol') this.setState('patrol');
    if (this.pause > 0) {
      this.pause -= dt;
      this.lookAround -= dt;
      if (this.lookAround <= 0) {
        this.lookAround = w.rng.range(2, 4);
        ch.intent.lookAngle = ch.facing + w.rng.range(-1.2, 1.2);
      } else ch.intent.lookAngle = ch.facing;
      if (w.rng.chance(dt * 0.03)) this.voice('idle', 0.5);
      return;
    }
    if (!this.path.length || this.pathIdx >= this.path.length) {
      if (!this.patrolQueue.length) this.patrolQueue = w.rng.shuffle([...this.squad.patrol]);
      const goal = this.patrolQueue.shift();
      if (goal) this.goTo(goal, true);
      if (!this.path.length) {
        this.pause = 2;
        return;
      }
    }
    if (this.follow(false)) {
      this.path = [];
      this.pause = w.rng.range(...this.cfg.patrolPauseSec);
    } else if (ch.intent.moveX || ch.intent.moveY) ch.intent.lookAngle = Math.atan2(ch.intent.moveY, ch.intent.moveX);
  }

  // ===================== Бой =====================
  private bossCombat(dt: number): void {
    const ch = this.ch;
    const w = this.w;
    const tgt = this.target;
    if (!tgt || !tgt.alive) {
      this.target = null;
      this.setState('search');
      return;
    }
    const visible = w.time - this.targetSeenAt < 0.35;
    const lk = this.lastKnown ?? { x: tgt.x, y: tgt.y };
    // Лечение за щитом: сильно ранен, противника не видно
    if (this.hpFrac() < this.cfg.healHpFraction && !visible && w.time - this.targetSeenAt > this.cfg.healNoContactSec && this.hasMeds()) {
      this.setState('heal');
      return;
    }
    if (!visible && w.time - this.lastKnownTime > AI_CFG.perception.lostSightToSearch) {
      this.setState('search');
      return;
    }
    this.upkeepWeapon(visible);
    const dirT = Math.atan2(lk.y - ch.y, lk.x - ch.x);
    ch.intent.lookAngle = Math.atan2(lk.y - ch.eyeY, lk.x - ch.eyeX);
    const off = angleDiff(ch.facing, dirT);
    const dT = dist(ch.x, ch.y, lk.x, lk.y) / this.ts;
    // Подсказка свите (и игроку): где противник
    if (Math.abs(off) > degToRad(60) && this.sideCallTimer <= 0) {
      this.sideCallTimer = 6;
      this.voice(Math.abs(off) > degToRad(135) ? 'back' : off < 0 ? 'left' : 'right', 0.9);
    }
    const terr = this.squad.territory;
    const outside = !terr.contains(lk.x, lk.y);
    const sh = ch.shield;
    const underFire = !!sh && w.time - sh.lastHitTime < 2;
    let moving = false;
    if (this.moveGoalTimer > 0 && this.path.length) {
      // продолжаем начатое смещение
      moving = !this.follow(false);
    } else if (dT < this.cfg.minRange) {
      moving = this.stepBack(lk, 4);
    } else if (Math.abs(off) > degToRad(70)) {
      // зашли во фланг/тыл: разворот (ограничен скоростью поворота) + смещение спиной к стене/своим
      moving = this.backToWall(lk);
    } else if (outside && underFire) {
      // абуз из-за границы: не идём следом, уходим с линии огня внутри зоны
      moving = this.leaveLineOfFire(lk);
    } else if (!outside && visible && dT > this.cfg.preferredRange[1]) {
      const k = (dT - (this.cfg.preferredRange[0] + this.cfg.preferredRange[1]) / 2) / dT;
      const goal = { x: ch.x + (lk.x - ch.x) * k, y: ch.y + (lk.y - ch.y) * k };
      this.goTo(goal);
      moving = !this.follow(false);
    } else this.path = [];
    // Команды свите
    if (this.commandTimer <= 0 && this.squad.aliveGuards().length) {
      this.commandTimer = w.rng.range(7, 12);
      this.voice(w.rng.chance(0.5) ? 'flank' : 'cover', 0.8);
    }
    // Стрельба: серия попаданий в щит прерывает её
    const blocked = !!sh && w.time < sh.fireBlockedUntil;
    if (visible && !blocked && !ch.action) this.shoot(dt, tgt, visible, moving, dT);
  }

  private hasMeds(): boolean {
    return allItems(this.ch.equipment).some((it) => !!items().get(it.id).med);
  }

  private upkeepWeapon(visible: boolean): void {
    const ch = this.ch;
    const combat = this.w.combat;
    const wpn = ch.activeWeapon;
    if (!wpn || ch.action) return;
    const def = items().get(wpn.id);
    if (!def.weapon) return;
    if (!wpn.chamber && !this.hasAmmoFor(ch)) {
      if (!visible) this.tryRefillMags();
      return;
    }
    const rounds = (wpn.mag?.ammo?.length ?? 0) + (wpn.ammo?.length ?? 0);
    const cap = def.weapon.internalMag ?? (wpn.mag ? (items().get(wpn.mag.id).magazine?.capacity ?? 17) : 17);
    if ((!wpn.chamber && rounds === 0) || (!visible && rounds < cap * 0.35)) combat.reload(ch, !visible);
    if (combat.runtime(ch).malfunction) combat.fixMalfunction(ch);
  }

  /** Свободна ли клетка для отступления (внутри зоны, проходима, с запасом позади для охранника). */
  private freeSpot(x: number, y: number): boolean {
    const g = this.w.grid;
    const tx = g.toTile(x);
    const ty = g.toTile(y);
    return this.squad.territory.containsTile(tx, ty) && !g.isSolid(tx, ty) && !g.doorAtTile(tx, ty);
  }

  /** Отступить на dTiles клеток от точки, лицом к ней; не в стену и не зажимая охранника за щитом. */
  private stepBack(from: Pt, dTiles: number): boolean {
    const ch = this.ch;
    const away = Math.atan2(ch.y - from.y, ch.x - from.x);
    const inSlot = this.squad.slot.ids.length > 0;
    for (const da of [0, 0.5, -0.5, 1, -1]) {
      const a = away + da;
      const gx = ch.x + Math.cos(a) * dTiles * this.ts;
      const gy = ch.y + Math.sin(a) * dTiles * this.ts;
      // запас позади: сам и (если в слоте охранник) ещё клетка для него
      const extra = inSlot ? 1.5 : 0.8;
      if (!this.freeSpot(gx, gy) || !this.freeSpot(gx + Math.cos(a) * extra * this.ts, gy + Math.sin(a) * extra * this.ts)) continue;
      if (!lineOfSight(this.w.grid, ch.x, ch.y, gx, gy, (x, y) => this.w.grid.isSolid(x, y))) continue;
      this.goTo({ x: gx, y: gy }, true);
      if (!this.path.length) continue;
      this.moveGoalTimer = 1.5;
      return !this.follow(false);
    }
    this.path = [];
    return false;
  }

  /** Флангуют: сместиться так, чтобы за спиной оказалась стена/укрытие или свой охранник. */
  private backToWall(threat: Pt): boolean {
    const ch = this.ch;
    const g = this.w.grid;
    const probe = this.cfg.backToWallProbeMeters * this.ts;
    const away = Math.atan2(ch.y - threat.y, ch.x - threat.x);
    let best: Pt | null = null;
    let bestScore = -Infinity;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const gx = ch.x + Math.cos(a) * 2 * this.ts;
      const gy = ch.y + Math.sin(a) * 2 * this.ts;
      if (!this.freeSpot(gx, gy)) continue;
      // за спиной (со стороны от угрозы) — стена?
      const bx = gx + Math.cos(away) * probe;
      const by = gy + Math.sin(away) * probe;
      const wall = !lineOfSight(g, gx, gy, bx, by, (x, y) => g.isSolid(x, y));
      const guard = this.squad.aliveGuards().some((q) => dist(q.x, q.y, bx, by) < probe);
      const score = (wall ? 2 : 0) + (guard ? 1.5 : 0) - dist(gx, gy, ch.x, ch.y) / this.ts * 0.2;
      if (score > bestScore) {
        bestScore = score;
        best = { x: gx, y: gy };
      }
    }
    if (!best || bestScore <= 0) {
      this.path = [];
      return false;
    }
    this.goTo(best, true);
    this.moveGoalTimer = 1.2;
    return !this.follow(false);
  }

  /** Стреляют из-за границы зоны: укрытие от линии огня внутри зоны (или просто держим щит). */
  private leaveLineOfFire(threat: Pt): boolean {
    const ch = this.ch;
    const cp = this.svc.cover.find(ch.x, ch.y, threat.x, threat.y, AI_CFG.combat.coverSearchRadius, this.svc.takenCover);
    if (!cp || !this.squad.territory.contains(cp.x, cp.y)) {
      this.path = [];
      return false;
    }
    this.goTo(cp, true);
    if (!this.path.length) return false;
    this.moveGoalTimer = 3;
    return !this.follow(false);
  }

  // ===================== Потеря контакта: держать позицию, послать охранника =====================
  private bossHoldAndCheck(point: Pt | null, timeout: number): void {
    const ch = this.ch;
    const w = this.w;
    this.path = [];
    if (point) ch.intent.lookAngle = Math.atan2(point.y - ch.y, point.x - ch.x);
    if (point && !this.orderIssued && this.stateTime > this.cfg.checkOrderAfterSec) {
      this.orderIssued = true;
      const free = this.squad.aliveGuards().filter((g) => !this.squad.slot.has(g.id));
      const pick = free.sort((a, b) => dist(a.x, a.y, point.x, point.y) - dist(b.x, b.y, point.x, point.y))[0];
      if (pick && dist(this.ch.x, this.ch.y, point.x, point.y) < this.cfg.guards.maxDistanceFromBoss * this.ts) {
        this.squad.order = { guardId: pick.id, x: point.x, y: point.y, until: w.time + 20 };
        this.voice('check', 0.9);
      }
    }
    if (this.stateTime > timeout) {
      this.orderIssued = false;
      this.target = null;
      this.suspect = null;
      this.setState('patrol');
    }
  }

  private bossHeal(): void {
    const lk = this.lastKnown;
    if (lk) this.ch.intent.lookAngle = Math.atan2(lk.y - this.ch.y, lk.x - this.ch.x);
    this.doHeal();
    if (this.state !== 'heal') this.ch.stance = 'stand';
  }

  // ===================== Осада =====================
  private bossSiege(dt: number): void {
    const ch = this.ch;
    const w = this.w;
    const sp = this.squad.stronghold;
    const tgt = this.target && this.target.alive ? this.target : null;
    const visible = !!tgt && w.time - this.targetSeenAt < 0.35;
    const lk = this.lastKnown;
    this.upkeepWeapon(visible);
    if (this.hpFrac() < this.cfg.healHpFraction && !visible && w.time - this.targetSeenAt > this.cfg.healNoContactSec && this.hasMeds()) {
      this.setState('heal');
      return;
    }
    if (sp && dist(ch.x, ch.y, sp.x, sp.y) > this.ts * 0.8) {
      if (!this.path.length || this.repathTimer <= 0) this.goTo(sp, true);
      this.follow(false);
      ch.intent.lookAngle = lk ? Math.atan2(lk.y - ch.y, lk.x - ch.x) : ch.intent.moveX || ch.intent.moveY ? Math.atan2(ch.intent.moveY, ch.intent.moveX) : ch.facing;
    } else {
      this.path = [];
      ch.intent.lookAngle = visible && lk ? Math.atan2(lk.y - ch.eyeY, lk.x - ch.eyeX) : sp?.facingDeg != null ? degToRad(sp.facingDeg) : lk ? Math.atan2(lk.y - ch.y, lk.x - ch.x) : ch.facing;
    }
    const sh = ch.shield;
    if (tgt && visible && !(sh && w.time < sh.fireBlockedUntil) && !ch.action) this.shoot(dt, tgt, true, !!this.path.length, dist(ch.x, ch.y, tgt.x, tgt.y) / this.ts);
  }
}
