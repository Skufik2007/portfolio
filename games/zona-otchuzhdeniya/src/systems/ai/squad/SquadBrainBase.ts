/**
 * Общее для всех членов тактического отряда (бойцы и командир): обычное восприятие AiBrain
 * с докладом в штаб, слух (всё услышанное от противника — в штаб), сложность (меткость и
 * реакция), колонна на марше, удержание точки с предприцеливанием, подавляющий огонь,
 * перезарядка с оповещением, тихий шаг. Приказы и особое поведение — в подклассах.
 */
import { items } from '../../../config/GameData';
import { angleDiff, degToRad, dist } from '../../../core/math';
import { anyBleeding } from '../../health/BodyParts';
import { hearSound, type SoundEvent } from '../../perception/SoundSystem';
import { nvgFlared } from '../../perception/NightVision';
import type { Character } from '../../raid/Character';
import type { RaidWorld } from '../../raid/RaidWorld';
import type { PxRect } from '../../world/TiledLoader';
import { lineOfSight } from '../../world/Raycast';
import { AiBrain } from '../AiBrain';
import { AI_CFG, type AiProfile } from '../AiConfig';
import type { Pt } from './SquadGeometry';
import type { SquadMemberBrain, TacticalSquad } from './TacticalSquad';

export abstract class SquadBrainBase extends AiBrain implements SquadMemberBrain {
  private reportedAt = -99;
  private suppressBurst = 0;
  protected suppressNext = 0;
  private suppressJitter = 0;
  /** Выстрелы ствола, учтённые в очереди подавления (автоматический огонь стреляет сам, пока зажат спуск). */
  private suppressShotMark = 0;
  private lastBlindVoice = -99;
  protected checkDir: number | null = null;
  private grenadeYellAt = -99;
  /** Куда смотрит, осматриваясь стоя (держится до следующего осмотра), и когда осматривался в последний раз. */
  private lookTarget = 0;
  private lookTickAt = -99;
  /** Без патронов: куда отойти снаряжать магазины и когда это место выбрано; крикнул ли «нет патронов». */
  private ammoSpot: Pt | null = null;
  private ammoSpotAt = -99;
  private noAmmoSaid = false;
  /** Когда последний раз выстрел не состоялся: на линии огня свой. */
  private lineBlockedAt = -99;
  private blockedSince = -1;
  private clearLineSpot: Pt | null = null;
  private clearLineUntil = 0;

  constructor(
    w: RaidWorld,
    ch: Character,
    prof: AiProfile,
    zone: PxRect,
    groupId: string,
    protected readonly squad: TacticalSquad,
  ) {
    super(w, ch, prof, zone, groupId);
    this.navAllow = squad.allow();
    this.state = 'patrol';
    w.hitListeners.push((target, _out, info) => {
      if (target !== ch || !ch.alive) return;
      squad.onMemberHurt(ch, info, !!info.attacker && this.canSee(info.attacker));
      this.onHurt();
    });
  }

  /** Реакция на ранение (реплика). */
  protected abstract onHurt(): void;

  // ===================================================================== сложность
  protected override accuracy(): number {
    return super.accuracy() * this.squad.difficulty;
  }

  protected override reactionMult(): number {
    return 1 / this.squad.difficulty;
  }

  // ===================================================================== сведения
  receiveIntel(target: Character, x: number, y: number): void {
    if (!this.ch.alive || !target.alive || !this.isHostile(target)) return;
    if (this.w.time - this.targetSeenAt < 1) return;
    this.target = target;
    this.lastKnown = { x, y };
    this.lastKnownTime = this.w.time;
  }

  protected override perceive(): void {
    const before = this.targetSeenAt;
    super.perceive();
    if (this.target && this.targetSeenAt > before && this.w.time - this.reportedAt > 0.8) {
      this.reportedAt = this.w.time;
      this.squad.report(this.ch.id, this.target, this.target.x, this.target.y);
    }
  }

  /** Слышим только враждебные источники; всё услышанное — в штаб (там решают, кому проверять). */
  protected override hear(ev: SoundEvent): void {
    const w = this.w;
    const ch = this.ch;
    if (!ch.alive || ev.sourceId === ch.id) return;
    if (dist(ev.x, ev.y, ch.x, ch.y) > ev.radius * 1.5 * this.prof.hearingMult) return;
    const src = w.characterById(ev.sourceId);
    if (!src || !this.isHostile(src)) return;
    const hs = hearSound(w.grid, { x: ch.x, y: ch.y, hasHeadphones: w.hasItemEquipped(ch, 'headphones'), hearingMult: this.prof.hearingMult * ch.hearingMult }, ev, w.hearingCfgPublic(), w.rng);
    if (!hs) return;
    const guess = hs.distance * w.rng.range(0.8, 1.2);
    const pos = { x: ch.x + Math.cos(hs.dir) * guess, y: ch.y + Math.sin(hs.dir) * guess };
    if (this.target === src && w.time - this.targetSeenAt > 0.5) {
      this.lastKnown = pos;
      this.lastKnownTime = w.time;
    }
    this.onHeardHostile(ev, pos, src);
    this.squad.onHeard(ch, ev, pos, src);
  }

  /** Подклассы: своя реакция на услышанное (командир-охотник). */
  protected onHeardHostile(_ev: SoundEvent, _pos: Pt, _src: Character): void {}

  // ===================================================================== общий кадр
  /** Таймеры, восприятие, сброс намерений, застревание, стоимость опасных клеток, реплика «ослеплён». */
  protected commonTick(dt: number): void {
    const ch = this.ch;
    const w = this.w;
    this.stateTime += dt;
    this.voiceCd -= dt;
    this.grenadeCd -= dt;
    this.repathTimer -= dt;
    this.percTimer -= dt;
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
    const moved = dist(ch.x, ch.y, this.lastPos.x, this.lastPos.y);
    this.lastPos = { x: ch.x, y: ch.y };
    if (this.path.length && moved < 0.2) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 1.2) {
        this.stuckTimer = 0;
        if (this.pathGoal) this.goTo(this.pathGoal, true);
        if (!this.path.length) this.pathGoal = null;
      }
    } else this.stuckTimer = 0;
    this.pathExtraCost = this.squad.memory.pathCost(w.time);
    if (nvgFlared(ch) && w.time - this.lastBlindVoice > 6) {
      this.lastBlindVoice = w.time;
      this.squad.say(ch, 'blinded', { chance: 0.6 });
    }
  }

  /**
   * Граната рядом (своя или чужая, которую видно, или своя — о ней знают): убежать из радиуса
   * поражения, крикнув «Granate!». true — этот кадр занят уходом.
   */
  protected evadeGrenades(): boolean {
    const ch = this.ch;
    const w = this.w;
    const g = w.grid;
    const ts = this.ts;
    for (const gr of w.combat.grenades) {
      const def = gr.def.grenade;
      if (!def || def.kind === 'smoke' || def.kind === 'flare') continue;
      const thrower = w.characterById(gr.throwerId);
      const ours = !!thrower && this.squad.isMember(thrower);
      // от своей осколочной — дальше (осколки летят за радиус взрыва); бросивший и так далеко
      const r = (def.kind === 'frag' ? def.radius + (ours && thrower !== ch ? 4 : 1.5) : 3) * ts;
      const d = dist(ch.x, ch.y, gr.x, gr.y);
      if (d > r) continue;
      if (!ours && !lineOfSight(g, ch.eyeX, ch.eyeY, gr.x, gr.y, (x, y) => g.blocksVisionHard(x, y))) continue;
      if (!ours && w.time - this.grenadeYellAt > 3) {
        this.grenadeYellAt = w.time;
        this.squad.say(ch, 'grenade', { force: true });
      }
      const a = Math.atan2(ch.y - gr.y, ch.x - gr.x);
      const want = { x: gr.x + Math.cos(a) * (r + ts * 2), y: gr.y + Math.sin(a) * (r + ts * 2) };
      const spot = g.findWalkableIn(g.toTile(want.x) - 2, g.toTile(want.y) - 2, 5, 5, () => w.rng.next(), 25);
      const to = spot ? { x: g.tileCenter(spot.tx), y: g.tileCenter(spot.ty) } : want;
      ch.stance = 'stand';
      if (!this.moveTo(to, true)) {
        const len = Math.max(1, d);
        ch.intent.moveX = (ch.x - gr.x) / len;
        ch.intent.moveY = (ch.y - gr.y) / len;
        ch.intent.sprint = true;
      }
      if (ch.intent.moveX || ch.intent.moveY) ch.intent.lookAngle = Math.atan2(ch.intent.moveY, ch.intent.moveX);
      return true;
    }
    return false;
  }

  /**
   * Своя осколочная летит/лежит или вот-вот будет брошена (приказ) ближе tiles клеток к точке —
   * туда пока не соваться, переждать взрыв.
   */
  protected friendlyFragNear(p: Pt, tiles: number): boolean {
    const r = tiles * this.ts;
    for (const gr of this.w.combat.grenades) {
      if (gr.def.grenade?.kind !== 'frag') continue;
      const thrower = this.w.characterById(gr.throwerId);
      if (!thrower || !this.squad.isMember(thrower)) continue;
      // летящая — с упреждением на ~0,8 с полёта
      if (dist(p.x, p.y, gr.x, gr.y) < r || dist(p.x, p.y, gr.x + gr.vx * 0.8, gr.y + gr.vy * 0.8) < r) return true;
    }
    for (const m of this.squad.alive()) {
      const o = this.squad.orderFor(m.id);
      if (o?.kind === 'grenade' && o.status === 'running' && (o.grenade ?? 'frag') === 'frag' && o.at && dist(p.x, p.y, o.at.x, o.at.y) < r) return true;
    }
    return false;
  }

  protected targetVisible(): boolean {
    return !!this.target && this.target.alive && this.w.time - this.targetSeenAt < 0.35;
  }

  /** Точка, где противник (свои сведения, иначе — штаба). */
  protected enemyPoint(): Pt | null {
    return this.lastKnown ?? this.squad.targetPoint();
  }

  // ===================================================================== колонна на марше
  protected formation(dt: number): void {
    const sq = this.squad;
    const ch = this.ch;
    if (sq.pointMan() === ch) {
      // маршрута нет (стоим на месте) — передний тоже осматривается
      if (sq.currentWaypoint()) this.leadMarch();
      else {
        this.path = [];
        this.lookAroundTick(dt);
      }
      return;
    }
    const spot = sq.formationSpot(ch.id);
    if (!spot) {
      this.path = [];
      this.lookAroundTick(dt);
      return;
    }
    const d = dist(ch.x, ch.y, spot.x, spot.y);
    if (d > this.ts * 0.9) {
      if (!this.path.length || !this.pathGoal || dist(this.pathGoal.x, this.pathGoal.y, spot.x, spot.y) > this.ts * 1.2) this.goTo(spot, true);
      this.follow(d > this.ts * 7);
      if (ch.intent.moveX || ch.intent.moveY) ch.intent.lookAngle = Math.atan2(ch.intent.moveY, ch.intent.moveX);
      return;
    }
    this.path = [];
    this.lookAroundTick(dt);
  }

  /**
   * Стоя на месте — каждый смотрит свой сектор круга (передний — вперёд, остальные — по кругу,
   * в том числе назад), чтобы стоящий отряд видел во все стороны. Сектора смещаются от раза к разу.
   */
  protected lookAroundTick(dt: number): void {
    const ch = this.ch;
    const w = this.w;
    // вернулись к осмотру после другого дела — сначала держим текущий взгляд, вскоре — свой сектор
    if (w.time - this.lookTickAt > 0.25) {
      this.lookTarget = ch.facing;
      this.lookAround = Math.min(this.lookAround, w.rng.range(0.4, 1));
    }
    this.lookTickAt = w.time;
    this.lookAround -= dt;
    if (this.lookAround <= 0) {
      this.lookAround = w.rng.range(1.5, 3.2);
      const pm = this.squad.pointMan();
      const base = pm && pm !== ch ? pm.facing : ch.facing;
      const k = Math.max(0, this.squad.marchIndex(ch.id));
      const total = Math.max(1, this.squad.alive().length + (this.squad.commander?.alive ? 1 : 0));
      this.lookTarget = base + (k / total) * Math.PI * 2 + w.rng.range(-0.7, 0.7);
    }
    // угол держится, пока не довернёмся (поворот не мгновенный), и до следующего осмотра
    ch.intent.lookAngle = this.lookTarget;
  }

  /** Передний ведёт колонну по маршруту; на поворотах и у дверей — держит угол, колонна ждёт. */
  protected leadMarch(): void {
    const sq = this.squad;
    const ch = this.ch;
    const g = this.w.grid;
    const wp = sq.currentWaypoint();
    if (!wp) return;
    if (sq.marchPaused()) {
      if (this.checkDir !== null) {
        ch.intent.lookAngle = this.checkDir;
        ch.intent.aim = true;
      } else ch.intent.lookAngle = ch.facing + Math.sin(this.w.time * 0.9) * 0.02;
      return;
    }
    this.checkDir = null;
    if (dist(ch.x, ch.y, wp.x, wp.y) < this.ts * 1.5) {
      sq.advanceWaypoint();
      this.path = [];
      return;
    }
    if (!this.path.length || this.pathIdx >= this.path.length) this.goTo(wp, true);
    // закрытая дверь впереди: откроем (follow) и заглянем, прежде чем идти
    const dx = ch.intent.moveX || Math.cos(ch.facing);
    const dy = ch.intent.moveY || Math.sin(ch.facing);
    const ahead = g.doorAtTile(g.toTile(ch.x + dx * this.ts * 0.9), g.toTile(ch.y + dy * this.ts * 0.9));
    const wasClosed = !!ahead && !ahead.open;
    const before = this.pathIdx;
    this.follow(false);
    if (wasClosed && ahead?.open) {
      this.checkDir = Math.atan2(ch.intent.moveY || dy, ch.intent.moveX || dx);
      sq.pauseMarch(this.w.rng.range(...sq.cfg.formation.cornerCheckSec));
    } else if (this.pathIdx !== before && this.pathIdx >= 2 && this.pathIdx < this.path.length) {
      const a = this.path[this.pathIdx - 2];
      const b = this.path[this.pathIdx - 1];
      const c = this.path[this.pathIdx];
      const turn = Math.abs(angleDiff(Math.atan2(b.y - a.y, b.x - a.x), Math.atan2(c.y - b.y, c.x - b.x)));
      if (turn > degToRad(50)) {
        this.checkDir = Math.atan2(c.y - b.y, c.x - b.x);
        sq.pauseMarch(this.w.rng.range(...sq.cfg.formation.cornerCheckSec));
      }
    }
    if (ch.intent.moveX || ch.intent.moveY) ch.intent.lookAngle = Math.atan2(ch.intent.moveY, ch.intent.moveX);
  }

  // ===================================================================== общие действия
  /** Стоять и держать точку (pre-aim); появился противник — огонь. */
  protected holdAt(at: Pt, crouch: boolean, dt: number, visible: boolean): void {
    const ch = this.ch;
    this.path = [];
    if (crouch) ch.stance = 'crouch';
    if (visible && this.target && !ch.action) {
      this.shoot(dt, this.target, true, false, dist(ch.x, ch.y, this.target.x, this.target.y) / this.ts);
      return;
    }
    ch.intent.lookAngle = Math.atan2(at.y - ch.eyeY, at.x - ch.eyeX);
    ch.intent.aim = true;
  }

  /** Огонь по видимой цели (в движении — с разбросом). true — цель видна и мы по ней работаем. */
  protected shootIfVisible(dt: number, visible: boolean, moving: boolean): boolean {
    if (!visible || !this.target || this.ch.action) return false;
    this.shoot(dt, this.target, true, moving, dist(this.ch.x, this.ch.y, this.target.x, this.target.y) / this.ts);
    return true;
  }

  /** Идти к точке (с перестроением пути). false — пути нет. */
  protected moveTo(p: Pt, sprint: boolean): boolean {
    if (!this.path.length || !this.pathGoal || dist(this.pathGoal.x, this.pathGoal.y, p.x, p.y) > this.ts * 0.8 || this.repathTimer <= 0) this.goTo(p, true);
    if (!this.path.length) return false;
    this.follow(sprint);
    return true;
  }

  /** Подавляющий огонь по точке (укрытие противника): короткие очереди с паузами, не через своих. */
  protected fireAt(p: Pt): void {
    const ch = this.ch;
    const w = this.w;
    const wpn = ch.activeWeapon;
    if (!wpn || ch.action) return;
    const def = items().get(wpn.id);
    if (!def.weapon || def.weapon.launcher) return;
    if (this.friendInLineTo(p)) return;
    if (this.suppressBurst <= 0) {
      if (w.time < this.suppressNext) {
        ch.intent.lookAngle = Math.atan2(p.y - ch.eyeY, p.x - ch.eyeX);
        ch.intent.aim = true;
        return;
      }
      this.suppressBurst = w.rng.int(2, 5);
      this.suppressJitter = w.rng.gauss(0, 2.2);
    }
    const ang = Math.atan2(p.y - ch.eyeY, p.x - ch.eyeX) + degToRad(this.suppressJitter);
    ch.intent.lookAngle = ang;
    ch.intent.aim = true;
    if (Math.abs(angleDiff(ch.facing, ang)) > degToRad(8)) return;
    if (!wpn.chamber) {
      w.combat.reload(ch, false);
      return;
    }
    const rt = w.combat.runtime(ch);
    if (rt.cooldown > 0 || rt.cycleTimer > 0) {
      const auto = (wpn.fireMode ?? 'single') === 'auto';
      // очередь считаем по выстрелам ствола, а не по нажатиям
      if (auto && rt.shots > this.suppressShotMark) {
        this.suppressBurst -= rt.shots - this.suppressShotMark;
        this.suppressShotMark = rt.shots;
        if (this.suppressBurst <= 0) {
          this.suppressNext = w.time + w.rng.range(0.9, 1.8) / this.squad.difficulty;
          return;
        }
      }
      ch.intent.fire = auto;
      return;
    }
    ch.intent.fire = true;
    ch.intent.firePressed = true;
    this.suppressShotMark = rt.shots + 1;
    this.suppressBurst--;
    if (this.suppressBurst <= 0) this.suppressNext = w.time + w.rng.range(0.9, 1.8) / this.squad.difficulty;
  }

  /** Свой на линии огня до точки (extraTiles — запас: для ракеты шире). */
  protected friendInLineTo(p: Pt, extraTiles = 0): boolean {
    const blocked = this.friendOnLine(this.ch, p, extraTiles);
    if (blocked && extraTiles === 0) this.lineBlockedAt = this.w.time;
    return blocked;
  }

  /** Свой (не противник) на отрезке from→p с запасом extraTiles. */
  protected friendOnLine(from: Pt, p: Pt, extraTiles = 0): boolean {
    const ch = this.ch;
    const r = (AI_CFG.combat.friendlyFireRadius + extraTiles) * this.ts;
    for (const o of this.w.spatial.queryRect(Math.min(from.x, p.x) - r, Math.min(from.y, p.y) - r, Math.max(from.x, p.x) + r, Math.max(from.y, p.y) + r)) {
      if (o === ch || !o.alive || this.isHostile(o)) continue;
      const t = ((o.x - from.x) * (p.x - from.x) + (o.y - from.y) * (p.y - from.y)) / Math.max(1, (p.x - from.x) ** 2 + (p.y - from.y) ** 2);
      if (t < 0 || t > 1) continue;
      if (dist(from.x + (p.x - from.x) * t, from.y + (p.y - from.y) * t, o.x, o.y) < r + o.radius) return true;
    }
    return false;
  }

  protected override friendInLine(tgt: Character): boolean {
    const blocked = super.friendInLine(tgt);
    if (blocked) this.lineBlockedAt = this.w.time;
    return blocked;
  }

  /**
   * Свой перекрывает линию огня дольше секунды — шаг в сторону (2,5–4 клетки поперёк линии),
   * откуда цель видна и линия чиста. true — этот кадр занят перемещением.
   */
  protected sidestepIfBlocked(target: Pt): boolean {
    const ch = this.ch;
    const w = this.w;
    const g = w.grid;
    if (this.clearLineSpot && w.time < this.clearLineUntil) {
      if (dist(ch.x, ch.y, this.clearLineSpot.x, this.clearLineSpot.y) > this.ts * 0.6 && this.moveTo(this.clearLineSpot, false)) {
        ch.intent.lookAngle = Math.atan2(target.y - ch.eyeY, target.x - ch.eyeX);
        ch.intent.aim = true;
        return true;
      }
      this.clearLineSpot = null;
      return false;
    }
    if (w.time - this.lineBlockedAt > 0.3) {
      this.blockedSince = -1;
      return false;
    }
    if (this.blockedSince < 0) this.blockedSince = w.time;
    if (w.time - this.blockedSince < 1.2) return false;
    const a = Math.atan2(target.y - ch.y, target.x - ch.x);
    const allow = this.navAllow;
    for (const d of [2.5, 4])
      for (const side of w.rng.chance(0.5) ? [1, -1] : [-1, 1]) {
        const sx = ch.x + Math.cos(a + (side * Math.PI) / 2) * d * this.ts;
        const sy = ch.y + Math.sin(a + (side * Math.PI) / 2) * d * this.ts;
        const tx = g.toTile(sx);
        const ty = g.toTile(sy);
        if (g.isSolid(tx, ty) || (allow && !allow(tx, ty))) continue;
        const spot = { x: g.tileCenter(tx), y: g.tileCenter(ty) };
        if (!lineOfSight(g, spot.x, spot.y, target.x, target.y, (x, y) => g.blocksVisionHard(x, y))) continue;
        if (this.friendOnLine(spot, target)) continue;
        this.clearLineSpot = spot;
        this.clearLineUntil = w.time + 3;
        this.blockedSince = -1;
        return true;
      }
    return false;
  }

  /** Перезарядка (за укрытием — с оповещением и просьбой прикрыть), задержки, запасное оружие. */
  protected upkeepWeapon(visible: boolean): void {
    const ch = this.ch;
    const combat = this.w.combat;
    const wpn = ch.activeWeapon;
    if (!wpn || ch.action) return;
    // в руках нож (патроны кончились) — при первой возможности вернуться к стволу
    if (ch.activeSlot === 'melee') {
      this.rearm(visible);
      return;
    }
    this.noAmmoSaid = false;
    const def = items().get(wpn.id);
    if (!def.weapon || def.weapon.launcher) return;
    if (!wpn.chamber && !this.hasAmmoFor(ch)) {
      if (visible || !this.tryRefillMags()) this.switchToBackup();
      return;
    }
    const rounds = (wpn.mag?.ammo?.length ?? 0) + (wpn.ammo?.length ?? 0);
    const cap = def.weapon.internalMag ?? (wpn.mag ? (items().get(wpn.mag.id).magazine?.capacity ?? 30) : 30);
    if ((!wpn.chamber && rounds === 0) || (!visible && rounds < cap * 0.35)) {
      if (combat.reload(ch, !visible)) {
        this.squad.say(ch, 'reload', { chance: visible ? 0.8 : 0.45 });
        this.squad.requestCover(ch.id);
      }
    }
    if (combat.runtime(ch).malfunction) combat.fixMalfunction(ch);
  }

  /** Лечиться, даже если противник на виду: сильное кровотечение, долгое лёгкое или почти без сил. */
  protected urgentHeal(): boolean {
    const b = anyBleeding(this.ch.health);
    const hp = this.hpFrac();
    return b.heavy || (b.light && hp < 0.6) || hp < 0.35;
  }

  /**
   * Нож в руках: взять ствол, к которому есть патроны; нет — снарядить магазины из россыпи
   * (только не на виду у противника). true — занялись.
   */
  protected rearm(visible: boolean): boolean {
    const ch = this.ch;
    for (const slot of ['primary', 'holster'] as const) {
      const it = ch.equipment.slots[slot];
      if (!it || items().get(it.id).weapon?.launcher) continue;
      const prev = ch.activeSlot;
      ch.activeSlot = slot;
      const ok = this.hasAmmoFor(ch);
      ch.activeSlot = prev;
      if (ok) {
        this.w.combat.switchWeapon(ch, slot);
        return true;
      }
    }
    // снаряжать магазины — не на виду у противника (или далеко от него, если укрыться негде)
    const P = this.enemyPoint();
    const far = !!P && dist(ch.x, ch.y, P.x, P.y) > this.ts * 15;
    return (!visible || far) && this.tryRefillMags();
  }

  /**
   * Патроны кончились (в руках нож): не стоять на виду — крикнуть «нет патронов», отойти за укрытие
   * от противника и там снарядить магазины (upkeepWeapon → rearm). Противник вплотную — нож.
   */
  protected unarmedTick(dt: number, visible: boolean): void {
    const ch = this.ch;
    const w = this.w;
    const tgt = this.target;
    if (visible && tgt) {
      const d = dist(ch.x, ch.y, tgt.x, tgt.y);
      if (d < this.ts * 3) {
        if (ch.action) w.cancelAction(ch);
        ch.intent.lookAngle = Math.atan2(tgt.y - ch.eyeY, tgt.x - ch.eyeX);
        if (d < this.ts * 1.6) ch.intent.firePressed = true;
        else this.moveTo(tgt, true);
        return;
      }
    }
    if (!this.noAmmoSaid) {
      this.noAmmoSaid = true;
      this.squad.say(ch, 'noAmmo', { force: true });
      this.squad.requestCover(ch.id);
    }
    const P = this.enemyPoint();
    // снаряжает магазины — на месте, пригнувшись
    if (ch.action) {
      this.path = [];
      ch.stance = 'crouch';
      if (P) ch.intent.lookAngle = Math.atan2(P.y - ch.eyeY, P.x - ch.eyeX);
      return;
    }
    if (P && w.time - this.ammoSpotAt > 5) {
      this.ammoSpotAt = w.time;
      // за укрытие; укрыться негде (открытая площадка) — подальше от противника
      this.ammoSpot = this.squad.hiddenSpot(ch, P, 4, 16, 8) ?? this.squad.awaySpot(ch, P, 16, 24);
    }
    const spot = this.ammoSpot;
    if (spot && dist(ch.x, ch.y, spot.x, spot.y) > this.ts * 0.7 && this.moveTo(spot, true)) return;
    this.path = [];
    ch.stance = 'crouch';
    if (P) ch.intent.lookAngle = Math.atan2(P.y - ch.eyeY, P.x - ch.eyeX);
    else this.lookAroundTick(dt);
  }

  /** Запасное оружие — но не гранатомёт (он только по приказу). */
  protected override switchToBackup(): void {
    const ch = this.ch;
    for (const slot of ['primary', 'secondary', 'holster', 'melee'] as const) {
      const it = ch.equipment.slots[slot];
      if (slot === ch.activeSlot || !it || items().get(it.id).weapon?.launcher) continue;
      const prev = ch.activeSlot;
      ch.activeSlot = slot;
      const ok = slot === 'melee' || this.hasAmmoFor(ch);
      ch.activeSlot = prev;
      if (ok) {
        this.w.combat.switchWeapon(ch, slot);
        return;
      }
    }
  }
}
