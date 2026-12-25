/**
 * Охранник босса: обычный боевой ИИ (AiBrain) + поведение свиты.
 *  - На патруле держит строй за боссом (позиции из конфига).
 *  - В бою: роль «фланг» (обходит) или «прикрытие». Прикрывающий занимает слот за щитом
 *    (не дольше maxSec, потом кулдаун), стоит сзади-сбоку и периодически выглядывает, чтобы стрелять.
 *    Досрочно выходит из слота при ранении, резком развороте или отступлении босса.
 *  - Не стреляет, если линия выстрела проходит через босса или его щит.
 *  - Привязан к территории с допуском leashOverflowTiles и не отходит от босса дальше maxDistanceFromBoss.
 *  - Сообщает группе, где противник; выполняет приказ босса «проверить точку».
 *  - Если босс убит — звереет и преследует в пределах поводка.
 */
import { items } from '../../../config/GameData';
import { angleDiff, dist, segmentCircle } from '../../../core/math';
import type { Character } from '../../raid/Character';
import type { RaidWorld } from '../../raid/RaidWorld';
import type { PxRect } from '../../world/TiledLoader';
import { AiBrain } from '../AiBrain';
import type { AiProfile } from '../AiConfig';
import type { BossSquad, SquadMember } from './BossSquad';

export class GuardBrain extends AiBrain implements SquadMember {
  private slotSide = 1;
  private peekTimer = 0;
  private peeking = false;
  private bossPrevFacing: number | null = null;
  /** Скорость поворота босса, °/с (сглаженная). */
  private bossTurnRate = 0;
  private reportedAt = -99;
  private avenged = false;

  constructor(
    w: RaidWorld,
    ch: Character,
    prof: AiProfile,
    zone: PxRect,
    groupId: string,
    private readonly squad: BossSquad,
    private readonly index: number,
  ) {
    super(w, ch, prof, zone, groupId);
    this.navAllow = squad.territory.filter(squad.cfg.guards.leashOverflowTiles);
    squad.members.set(ch.id, this);
  }

  private get cfg() {
    return this.squad.cfg;
  }

  protected override voiceLines(kind: string): string[] | undefined {
    return this.cfg.guardVoice[kind] ?? super.voiceLines(kind);
  }

  protected override nextGrenadeCooldown(): number {
    return this.cfg.guards.grenadeCooldownSec;
  }

  receiveIntel(target: Character, x: number, y: number): void {
    if (!this.ch.alive || !target.alive || !this.isHostile(target)) return;
    if (this.state === 'combat' && this.w.time - this.targetSeenAt < 1) return;
    this.target = target;
    this.lastKnown = { x, y };
    this.lastKnownTime = this.w.time;
    if (this.state !== 'combat' && this.state !== 'heal') this.setState('combat');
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
    const boss = this.squad.boss;
    if (boss && boss.alive && dt > 0) {
      if (this.bossPrevFacing !== null) {
        const rate = (Math.abs(angleDiff(this.bossPrevFacing, boss.facing)) * 180) / Math.PI / dt;
        this.bossTurnRate += (rate - this.bossTurnRate) * Math.min(1, dt * 6);
      }
      this.bossPrevFacing = boss.facing;
    }
    if (this.state !== 'combat' && this.squad.slot.has(this.ch.id)) this.squad.slot.leave(this.ch.id, this.w.time);
    super.update(dt);
    const now = this.w.time;
    this.ch.tags.slotDebug = {
      inSlot: this.squad.slot.has(this.ch.id),
      left: this.squad.slot.timeLeft(this.ch.id, now),
      cooldown: this.squad.slot.cooldownLeft(this.ch.id, now),
      role: this.squad.role(this.ch.id),
    };
  }

  // ===================== Патруль: строй =====================
  protected override doPatrol(dt: number): void {
    const boss = this.squad.boss;
    if (!boss || !boss.alive) {
      super.doPatrol(dt);
      return;
    }
    const ch = this.ch;
    const f = this.cfg.guards.formation[this.index % this.cfg.guards.formation.length];
    const spot = this.squad.offsetFromBoss(f.back, f.side);
    if (!spot) return;
    const d = dist(ch.x, ch.y, spot.x, spot.y);
    if (d > this.ts * 1.2) {
      if (!this.path.length || !this.pathGoal || dist(this.pathGoal.x, this.pathGoal.y, spot.x, spot.y) > this.ts * 1.5) this.goTo(spot, true);
      this.follow(d > this.ts * 6);
      if (ch.intent.moveX || ch.intent.moveY) ch.intent.lookAngle = Math.atan2(ch.intent.moveY, ch.intent.moveX);
      return;
    }
    this.path = [];
    this.lookAround -= dt;
    if (this.lookAround <= 0) {
      this.lookAround = this.w.rng.range(1.5, 3.5);
      // каждый охранник «смотрит» свою сторону
      ch.intent.lookAngle = boss.facing + (f.side < 0 ? -1 : 1) * this.w.rng.range(0.3, 1.4);
    } else ch.intent.lookAngle = ch.facing;
  }

  // ===================== Бой =====================
  protected override doCombat(dt: number): void {
    const ch = this.ch;
    const w = this.w;
    const sq = this.squad;
    const boss = sq.boss;
    if (!boss || !boss.alive) {
      // Босс убит: не разбегаемся — преследуем в пределах поводка
      if (!this.avenged) {
        this.avenged = true;
        this.voice('avenge', 1);
      }
      if (sq.slot.has(ch.id)) sq.slot.leave(ch.id, w.time);
      if (!this.flankGoal && this.lastKnown && w.time - this.targetSeenAt > 2) {
        this.flankGoal = this.lastKnown;
        this.goTo(this.lastKnown, true);
      }
      super.doCombat(dt);
      return;
    }
    const tgt = this.target;
    const visible = w.time - this.targetSeenAt < 0.35;
    // Далеко от босса — вернуться к нему
    if (dist(ch.x, ch.y, boss.x, boss.y) > this.cfg.guards.maxDistanceFromBoss * this.ts) {
      if (sq.slot.has(ch.id)) sq.slot.leave(ch.id, w.time);
      this.flankGoal = null;
      const back = sq.offsetFromBoss(2, this.index % 2 ? 1.5 : -1.5) ?? boss;
      this.goTo(back);
      this.follow(true);
      if (visible && tgt) ch.intent.lookAngle = Math.atan2(tgt.y - ch.y, tgt.x - ch.x);
      else if (ch.intent.moveX || ch.intent.moveY) ch.intent.lookAngle = Math.atan2(ch.intent.moveY, ch.intent.moveX);
      return;
    }
    // Приказ босса: проверить точку
    const ord = sq.order;
    if (ord && ord.guardId === ch.id && !visible) {
      if (sq.slot.has(ch.id)) sq.slot.leave(ch.id, w.time);
      if (dist(ch.x, ch.y, ord.x, ord.y) < this.ts * 1.5) {
        sq.order = null;
        this.setState('search');
        this.searchPoints = [];
        this.lastKnown = { x: ord.x, y: ord.y };
        return;
      }
      this.goTo(ord);
      this.follow(false);
      ch.intent.aim = true;
      if (ch.intent.moveX || ch.intent.moveY) ch.intent.lookAngle = Math.atan2(ch.intent.moveY, ch.intent.moveX);
      return;
    }
    // Слот укрытия за щитом
    if (sq.slot.has(ch.id)) {
      if (this.slotTick(dt)) return;
    } else if (sq.role(ch.id) === 'cover' && tgt && this.lastKnown && this.bossFacesTarget() && sq.slot.tryEnter(ch.id, w.time)) {
      this.enterSlot();
      if (this.slotTick(dt)) return;
    }
    // За щитом сейчас не встать — держать строй вплотную к боссу, а не искать укрытия по карте
    if (sq.role(ch.id) === 'cover') {
      this.holdFormation(dt, visible);
      return;
    }
    // Фланг: обойти, пока цель не видна
    if (sq.role(ch.id) === 'flank' && !this.flankGoal && this.lastKnown && !visible && w.time - this.targetSeenAt > 1.5 && w.rng.chance(dt * 0.8)) {
      const lk = this.lastKnown;
      const ang = Math.atan2(lk.y - ch.y, lk.x - ch.x) + (w.rng.chance(0.5) ? 1 : -1) * Math.PI * 0.45;
      const goal = this.randomPointNear({ x: lk.x - Math.cos(ang) * 8 * this.ts, y: lk.y - Math.sin(ang) * 8 * this.ts }, 3);
      if (goal) {
        this.flankGoal = goal;
        this.releaseCover();
        this.goTo(goal, true);
        if (!this.path.length) this.flankGoal = null;
        else this.voice('flank', 0.6);
      }
    }
    super.doCombat(dt);
  }

  /** Строй за боссом в бою: подтянуться к своему месту, стрелять по видимой цели, перезаряжаться. */
  private holdFormation(dt: number, visible: boolean): void {
    const ch = this.ch;
    const w = this.w;
    const f = this.cfg.guards.formation[this.index % this.cfg.guards.formation.length];
    const spot = this.squad.offsetFromBoss(f.back, f.side) ?? this.squad.boss;
    if (!spot) return;
    const d = dist(ch.x, ch.y, spot.x, spot.y);
    const moving = d > this.ts * 0.8;
    if (moving) {
      if (!this.path.length || !this.pathGoal || dist(this.pathGoal.x, this.pathGoal.y, spot.x, spot.y) > this.ts * 1.2) this.goTo(spot, true);
      this.follow(d > this.ts * 4);
    } else this.path = [];
    const tgt = this.target;
    const wpn = ch.activeWeapon;
    if (wpn && !ch.action) {
      const def = items().get(wpn.id);
      const rounds = (wpn.mag?.ammo?.length ?? 0) + (wpn.ammo?.length ?? 0);
      if (def.weapon && !wpn.chamber && rounds === 0 && w.combat.reload(ch, false)) this.voice('reload', 0.5);
    }
    if (visible && tgt && !ch.action) this.shoot(dt, tgt, visible, moving, dist(ch.x, ch.y, tgt.x, tgt.y) / this.ts);
    else if (this.lastKnown) {
      ch.intent.lookAngle = Math.atan2(this.lastKnown.y - ch.eyeY, this.lastKnown.x - ch.eyeX);
      ch.intent.aim = !moving;
    } else if (moving && (ch.intent.moveX || ch.intent.moveY)) ch.intent.lookAngle = Math.atan2(ch.intent.moveY, ch.intent.moveX);
  }

  /** Босс смотрит щитом примерно на цель (иначе прятаться за ним бессмысленно). */
  private bossFacesTarget(): boolean {
    const boss = this.squad.boss;
    const lk = this.lastKnown;
    if (!boss || !lk) return false;
    return Math.abs(angleDiff(boss.facing, Math.atan2(lk.y - boss.y, lk.x - boss.x))) < Math.PI / 3;
  }

  private enterSlot(): void {
    const boss = this.squad.boss;
    if (!boss) return;
    this.peeking = false;
    this.peekTimer = this.w.rng.range(...this.cfg.coverSlot.peekEverySec);
    // сторона — та, с которой охранник сейчас ближе
    const rel = angleDiff(boss.facing, Math.atan2(this.ch.y - boss.y, this.ch.x - boss.x));
    this.slotSide = rel >= 0 ? 1 : -1;
    // напарник уже за щитом — встать с другой стороны
    const mate = this.squad.slot.ids.find((id) => id !== this.ch.id);
    const mateSide = mate ? (this.w.characterById(mate)?.tags.slotSide as number | undefined) : undefined;
    if (mateSide) this.slotSide = -mateSide;
    this.ch.tags.slotSide = this.slotSide;
    this.flankGoal = null;
    this.releaseCover();
    this.voice('cover', 0.5);
  }

  /** Кадр в слоте. false — слот покинут (дальше обычный бой). */
  private slotTick(dt: number): boolean {
    const ch = this.ch;
    const w = this.w;
    const sq = this.squad;
    const boss = sq.boss;
    const c = this.cfg.coverSlot;
    if (!boss || !sq.slot.has(ch.id)) return false;
    // досрочный выход: ранен, босс резко разворачивается или отступает
    const retreat = boss.moving && this.lastKnown ? Math.cos(Math.atan2(boss.vy, boss.vx) - Math.atan2(this.lastKnown.y - boss.y, this.lastKnown.x - boss.x)) < -0.5 && boss.speed > c.leaveIfBossRetreatSpeed * this.ts * 0.5 : false;
    if (this.bossTurnRate > c.leaveIfBossTurnDegPerSec || retreat) {
      sq.slot.leave(ch.id, w.time);
      return false;
    }
    const spot = sq.offsetFromBoss(c.offset.back, c.offset.side * this.slotSide);
    if (!spot) return false;
    const lk = this.lastKnown;
    if (lk) ch.intent.lookAngle = Math.atan2(lk.y - ch.eyeY, lk.x - ch.eyeX);
    if (dist(ch.x, ch.y, spot.x, spot.y) > this.ts * 0.45) {
      this.goTo(spot, dist(ch.x, ch.y, spot.x, spot.y) > this.ts * 2);
      this.follow(dist(ch.x, ch.y, spot.x, spot.y) > this.ts * 4);
      this.peeking = false;
      return true;
    }
    this.path = [];
    // перезарядка — за щитом (время слота идёт)
    const wpn = ch.activeWeapon;
    if (wpn && !ch.action) {
      const def = items().get(wpn.id);
      const rounds = (wpn.mag?.ammo?.length ?? 0) + (wpn.ammo?.length ?? 0);
      if (def.weapon && !wpn.chamber && rounds === 0) {
        this.peeking = false;
        if (w.combat.reload(ch, false)) this.voice('reload', 0.5);
      }
    }
    // выглядывание: спрятался ↔ выглянул в сторону от щита
    this.peekTimer -= dt;
    if (this.peekTimer <= 0) {
      this.peeking = !this.peeking;
      this.peekTimer = this.peeking ? w.rng.range(...c.peekHoldSec) : w.rng.range(...c.peekEverySec);
    }
    ch.intent.lean = this.peeking ? this.slotSide : 0;
    ch.stance = 'stand';
    const tgt = this.target;
    const visible = w.time - this.targetSeenAt < 0.35;
    if (this.peeking && tgt && visible && !ch.action) this.shoot(dt, tgt, visible, false, dist(ch.x, ch.y, tgt.x, tgt.y) / this.ts);
    return true;
  }

  /** Не стрелять через своих и через босса со щитом. */
  protected override friendInLine(tgt: Character): boolean {
    const ch = this.ch;
    const boss = this.squad.boss;
    let blocked = super.friendInLine(tgt);
    if (!blocked && boss && boss.alive) {
      const r = (boss.shield?.radiusPx ?? boss.radius) + 3;
      blocked = segmentCircle(ch.eyeX, ch.eyeY, tgt.x, tgt.y, boss.x, boss.y, r) >= 0;
    }
    ch.tags.ffLine = { x0: ch.eyeX, y0: ch.eyeY, x1: tgt.x, y1: tgt.y, blocked, t: this.w.time };
    return blocked;
  }
}
