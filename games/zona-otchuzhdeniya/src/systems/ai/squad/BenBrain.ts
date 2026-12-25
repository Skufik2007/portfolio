/**
 * Бен (Бенджамин) — командир штурмового отряда и охотник-одиночка.
 *
 *  Патруль: идёт в середине колонны. Тревога: стоит, слушает, смотрит на шум.
 *  Бой (свита жива): первым в бой не лезет — уходит на командную позицию позади отряда вне линии
 *   огня противника (15–25 м), оттуда командует голосом и корректирует приказы: противник зашёл во
 *   фланг — «Umgruppieren!». Стреляет, только если противник сам вышел на него.
 *  Охота (свита погибла): «Jetzt bin ich dran.» — разрывает контакт, тихим шагом заходит с другой
 *   стороны (обходным маршрутом, вне обзора противника), ждёт момента уязвимости (перезарядка,
 *   лечение, обыск, инвентарь — это слышно), светошумовая — и сразу заход; неудачная атака (тяжёлый
 *   урон) — отход с огнём, лечение и новый заход с другой стороны; иногда — ложный уход (громко в одну
 *   сторону, тихо назад). Увидел противника — сразу атакует, от боя не бегает. Раненого дожимает.
 *  Всё честно: видит только через конус и прямую видимость, знает позицию только по восприятию.
 */
import { Balance, items } from '../../../config/GameData';
import { angleDiff, degToRad, dist } from '../../../core/math';
import { hasEffect, totalHp } from '../../health/BodyParts';
import { useConsumable } from '../../health/UseItem';
import { allItems } from '../../inventory/Equipment';
import type { ItemInstance } from '../../inventory/Item';
import { nvgActive } from '../../perception/NightVision';
import type { SoundEvent } from '../../perception/SoundSystem';
import type { Character } from '../../raid/Character';
import type { RaidWorld } from '../../raid/RaidWorld';
import { lineOfSight } from '../../world/Raycast';
import type { PxRect } from '../../world/TiledLoader';
import type { AiProfile } from '../AiConfig';
import { SquadBrainBase } from './SquadBrainBase';
import { findSpot, type Pt } from './SquadGeometry';
import type { TacticalSquad } from './TacticalSquad';

export type HuntState = 'disengage' | 'stalk' | 'wait' | 'strike' | 'retreat' | 'heal' | 'fakeLeave' | 'roam';

export class BenBrain extends SquadBrainBase {
  hunt: HuntState = 'stalk';
  private huntStarted = false;
  private huntTimer = 0;
  private huntGoal: Pt | null = null;
  private huntRoute: Pt[] | null = null;
  private routeIdx = 0;
  private commandSpotPt: Pt | null = null;
  private commandTimer = 0;
  private lastRegroupAt = -99;
  private strikeHp = 0;
  private flashAt = -1;
  private flashPlanned = false;
  /** Направление «от противника к Бену» при последнем контакте: следующий заход — с другой стороны. */
  private contactDir: number | null = null;
  /** Насколько противник ранен (по своим попаданиям и крикам боли). */
  playerHurt = 0;
  private hurtVoiceAt = -99;
  private tauntAt = -99;
  private waitUntil = 0;
  private sneak = false;
  private loud = false;
  private stimUsedAt = -99;

  constructor(w: RaidWorld, ch: Character, prof: AiProfile, zone: PxRect, groupId: string, squad: TacticalSquad) {
    super(w, ch, prof, zone, groupId, squad);
    squad.setCommander(ch, this);
    ch.tags.squadRole = 'commander';
    // свои попадания: противник слабеет — Бен наглеет
    w.hitListeners.push((target, out, info) => {
      if (info.attacker === ch && target !== ch && this.isHostile(target)) this.playerHurt += out.damage.dealt / 120;
    });
  }

  private get hm() {
    return this.squad.cfg.ben.hunterMode;
  }

  protected onHurt(): void {
    const now = this.w.time;
    if (now - this.hurtVoiceAt > 8 && this.hpFrac() > 0.35) {
      this.hurtVoiceAt = now;
      this.squad.say(this.ch, 'benHurt', { chance: 0.6 });
    }
  }

  protected override onHeardHostile(ev: SoundEvent, pos: Pt, src: Character): void {
    if (ev.type === 'pain') this.playerHurt += 0.12;
    // охотник следит за противником по звуку: шаги, перезарядка, лечение, обыск, выстрелы
    if (this.squad.phase === 'hunt') {
      this.lastKnown = pos;
      this.lastKnownTime = this.w.time;
      if (!this.target || !this.target.alive) this.target = src;
    }
  }

  // ===================================================================== кадр
  override update(dt: number): void {
    const ch = this.ch;
    if (!ch.alive) return;
    this.commonTick(dt);
    this.playerHurt = Math.max(0, this.playerHurt - dt * 0.01);
    const sq = this.squad;
    const c = sq.cfg.ben;
    ch.stepLoudness = this.sneak ? c.sneakStepLoudness : this.loud ? 1.2 : c.walkStepLoudness;
    ch.speedMult = this.sneak ? c.sneakSpeedMult : 1;
    ch.tags.aiState = this.state;
    ch.tags.huntState = sq.phase === 'hunt' ? this.hunt : undefined;
    this.sneak = false;
    this.loud = false;
    if (this.evadeGrenades()) return;
    // гранатомётчик просит освободить конус реактивной струи
    const aside = ch.tags.stepAside as { x: number; y: number; until: number } | undefined;
    if (aside && this.w.time < aside.until && dist(ch.x, ch.y, aside.x, aside.y) > this.ts * 0.6) {
      this.moveTo(aside, true);
      return;
    }
    // патроны кончились (в руках нож) — за укрытие, снарядить магазины
    if (ch.activeSlot === 'melee' && sq.phase !== 'patrol') {
      const visible = this.targetVisible();
      this.upkeepWeapon(visible);
      if (ch.activeSlot === 'melee') {
        this.unarmedTick(dt, visible);
        return;
      }
    }
    if (sq.phase === 'hunt') {
      this.hunter(dt);
      return;
    }
    if (this.state === 'heal') {
      this.doHeal();
      return;
    }
    switch (sq.phase) {
      case 'patrol':
        if (this.state !== 'patrol') this.setState('patrol');
        ch.stance = 'stand';
        this.formation(dt);
        return;
      case 'alert':
        this.onAlert(dt);
        return;
      case 'combat':
        this.command(dt);
        return;
      case 'search':
        this.commandSearch(dt);
        return;
    }
  }

  private hasMeds(): boolean {
    return allItems(this.ch.equipment).some((it) => !!items().get(it.id).med);
  }

  private findItem(pred: (id: string) => boolean): ItemInstance | null {
    return allItems(this.ch.equipment).find((it) => pred(it.id)) ?? null;
  }

  // ===================================================================== тревога / поиск
  private onAlert(dt: number): void {
    const ch = this.ch;
    if (this.state !== 'suspicious') this.setState('suspicious');
    this.path = [];
    const p = this.squad.alertPoint;
    if (p) {
      ch.intent.lookAngle = Math.atan2(p.y - ch.y, p.x - ch.x);
      ch.intent.aim = true;
    } else this.lookAroundTick(dt);
  }

  /** Отряд прочёсывает — Бен держится позади и смотрит туда, где противник был. */
  private commandSearch(dt: number): void {
    const ch = this.ch;
    if (this.state !== 'search') this.setState('search');
    const visible = this.targetVisible();
    this.upkeepWeapon(visible);
    if (this.shootIfVisible(dt, visible, false)) return;
    const P = this.squad.targetPoint();
    const spot = this.commandSpotPt;
    if (spot && dist(ch.x, ch.y, spot.x, spot.y) > this.ts) {
      this.sneak = true;
      this.moveTo(spot, false);
      if (ch.intent.moveX || ch.intent.moveY) ch.intent.lookAngle = Math.atan2(ch.intent.moveY, ch.intent.moveX);
      return;
    }
    if (P) this.holdAt(P, false, dt, visible);
    else this.lookAroundTick(dt);
  }

  // ===================================================================== командир
  private command(dt: number): void {
    const ch = this.ch;
    const sq = this.squad;
    const w = this.w;
    if (this.state !== 'combat') this.setState('combat');
    const visible = this.targetVisible();
    this.upkeepWeapon(visible);
    const P = sq.targetPoint() ?? this.lastKnown;
    if (!P) {
      this.lookAroundTick(dt);
      return;
    }
    const tgt = this.target;
    const dT = tgt ? dist(ch.x, ch.y, tgt.x, tgt.y) / this.ts : 99;
    // противник сам вышел на Бена — огонь
    if (visible && tgt && dT <= sq.cfg.ben.shootAtPlayerWithinMeters && !ch.action) {
      // ближе командной дистанции, а отряд жив — отходить на командную позицию, отстреливаясь на ходу
      if (dT < sq.cfg.ben.commandPositionRange[0] && sq.alive().length) {
        if (!this.commandSpotPt || this.commandTimer <= 0) {
          this.commandTimer = sq.cfg.ben.commandRepositionSec;
          this.commandSpotPt = sq.commandSpot(ch) ?? this.commandSpotPt;
        }
        this.commandTimer -= dt;
        const spot = this.commandSpotPt;
        if (spot && dist(ch.x, ch.y, spot.x, spot.y) > this.ts * 0.8 && dist(spot.x, spot.y, P.x, P.y) > dist(ch.x, ch.y, P.x, P.y) && this.moveTo(spot, false)) {
          this.shoot(dt, tgt, true, true, dT);
          this.maybeRegroup(P);
          return;
        }
      }
      this.path = [];
      this.shoot(dt, tgt, true, false, dT);
      this.maybeRegroup(P);
      return;
    }
    if (this.hpFrac() < 0.55 && ((!visible && w.time - this.targetSeenAt > 3) || this.urgentHeal()) && this.hasMeds()) {
      this.setState('heal');
      return;
    }
    this.maybeRegroup(P);
    this.commandTimer -= dt;
    const g = w.grid;
    const compromised = !!this.commandSpotPt && lineOfSight(g, P.x, P.y, this.commandSpotPt.x, this.commandSpotPt.y, (x, y) => g.blocksVisionHard(x, y));
    if (!this.commandSpotPt || this.commandTimer <= 0 || compromised || w.time - ch.lastHurtTime < 1) {
      this.commandTimer = sq.cfg.ben.commandRepositionSec;
      this.commandSpotPt = sq.commandSpot(ch) ?? this.commandSpotPt;
    }
    const spot = this.commandSpotPt;
    if (spot && dist(ch.x, ch.y, spot.x, spot.y) > this.ts * 0.8) {
      this.moveTo(spot, w.time - ch.lastHurtTime < 2);
      if (dist(ch.x, ch.y, spot.x, spot.y) < this.ts * 3) {
        ch.intent.lookAngle = Math.atan2(P.y - ch.eyeY, P.x - ch.eyeX);
        ch.intent.aim = true;
      } else if (ch.intent.moveX || ch.intent.moveY) ch.intent.lookAngle = Math.atan2(ch.intent.moveY, ch.intent.moveX);
      return;
    }
    this.path = [];
    ch.intent.lookAngle = Math.atan2(P.y - ch.eyeY, P.x - ch.eyeX);
    ch.intent.aim = true;
  }

  /** Противник ближе к Бену, чем к отряду (зашёл во фланг) — перегруппировка. */
  private maybeRegroup(P: Pt): void {
    const sq = this.squad;
    const ch = this.ch;
    if (!sq.alive().length || this.w.time - this.lastRegroupAt < 12) return;
    const c = sq.centroid();
    if (dist(P.x, P.y, ch.x, ch.y) < dist(P.x, P.y, c.x, c.y) * 0.85) {
      if (sq.startRegroup()) this.lastRegroupAt = this.w.time;
      this.commandTimer = 0;
    }
  }

  // ===================================================================== охотник
  private hunter(dt: number): void {
    const w = this.w;
    const sq = this.squad;
    if (!this.huntStarted) {
      this.huntStarted = true;
      // был в бою — сначала исчезнуть; иначе — сразу заходить
      this.enter(w.time - this.targetSeenAt < 6 ? 'disengage' : 'stalk');
    }
    if (this.state !== 'combat' && this.hunt !== 'heal') this.setState('combat');
    const visible = this.targetVisible();
    if (this.hunt !== 'heal') this.upkeepWeapon(visible);
    this.huntTimer -= dt;
    const tgt = this.target?.alive ? this.target : sq.target?.alive ? sq.target : null;
    if (!tgt && this.hunt !== 'roam' && this.hunt !== 'heal') {
      this.enter('roam');
      return;
    }
    // увидел противника — атакует, а не уходит (кроме отхода с огнём и лечения)
    if (visible && (this.hunt === 'disengage' || this.hunt === 'stalk' || this.hunt === 'wait' || this.hunt === 'fakeLeave' || this.hunt === 'roam')) {
      this.enter('strike');
      return this.doStrike(dt, visible);
    }
    switch (this.hunt) {
      case 'disengage':
        return this.doDisengage(visible);
      case 'stalk':
        return this.doStalk();
      case 'wait':
        return this.doWait(visible);
      case 'strike':
        return this.doStrike(dt, visible);
      case 'retreat':
        return this.doRetreat(dt, visible);
      case 'heal':
        return this.doHuntHeal(visible);
      case 'fakeLeave':
        return this.doFakeLeave();
      case 'roam':
        return this.doRoam(dt, visible);
    }
  }

  private enemy(): Pt | null {
    return this.lastKnown ?? this.squad.targetPoint();
  }

  private aggressive(): boolean {
    return this.playerHurt >= this.hm.aggressiveWhenPlayerHurt;
  }

  enter(s: HuntState): void {
    const ch = this.ch;
    const w = this.w;
    const sq = this.squad;
    const hm = this.hm;
    const P = this.enemy();
    this.hunt = s;
    this.path = [];
    this.pathGoal = null;
    this.huntRoute = null;
    this.routeIdx = 0;
    this.huntGoal = null;
    ch.stance = 'stand';
    switch (s) {
      case 'disengage':
        this.huntTimer = w.rng.range(...hm.disengageSec);
        if (P) {
          this.contactDir = Math.atan2(ch.y - P.y, ch.x - P.x);
          this.huntGoal = sq.hiddenSpot(ch, P, 10, 24, 14);
        }
        break;
      case 'stalk':
        this.huntTimer = 40;
        this.planApproach();
        if (w.rng.chance(hm.tauntChance) && w.time - this.tauntAt > 25) {
          this.tauntAt = w.time;
          sq.say(ch, 'benHunt', { force: true, quiet: true });
        }
        break;
      case 'wait':
        this.waitUntil = w.time + w.rng.range(...hm.waitForOpeningSec) * (this.aggressive() ? 0.4 : 1);
        break;
      case 'strike':
        this.strikeHp = totalHp(ch.health).hp;
        this.huntTimer = hm.strikeSec;
        this.flashAt = -1;
        this.flashPlanned = !!this.findItem((id) => items().get(id).grenade?.kind === 'flash') && w.rng.chance(hm.flashbangBeforeStrikeChance);
        break;
      case 'retreat':
        this.huntTimer = w.rng.range(...hm.disengageSec);
        if (P) {
          this.contactDir = Math.atan2(ch.y - P.y, ch.x - P.x);
          this.huntGoal = sq.hiddenSpot(ch, P, 12, 26, 16);
        }
        break;
      case 'heal':
        this.huntGoal = P ? sq.hiddenSpot(ch, P, 14, 30, 14) : null;
        this.huntTimer = 40;
        break;
      case 'fakeLeave': {
        const d = hm.fakeRetreatLoudMeters;
        if (P) {
          const a = Math.atan2(ch.y - P.y, ch.x - P.x) + w.rng.range(-0.5, 0.5);
          const g = w.grid;
          const spot = g.findWalkableIn(g.toTile(ch.x + Math.cos(a) * d * this.ts) - 2, g.toTile(ch.y + Math.sin(a) * d * this.ts) - 2, 5, 5, () => w.rng.next(), 20);
          if (spot && sq.allow()(spot.tx, spot.ty)) this.huntGoal = { x: g.tileCenter(spot.tx), y: g.tileCenter(spot.ty) };
        }
        this.huntTimer = 12;
        break;
      }
      case 'roam':
        this.huntTimer = w.rng.range(8, 16);
        break;
    }
  }

  /** Точка захода: с другой стороны, чем прошлый контакт, по возможности со спины, вне видимости противника. */
  private planApproach(): void {
    const ch = this.ch;
    const sq = this.squad;
    const w = this.w;
    const P = this.enemy();
    if (!P) return;
    const [dmin, dmax] = this.hm.stalkDistanceMeters;
    const facing = sq.memory.lastSeenFacing;
    let best: Pt | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      if (this.contactDir !== null && Math.abs(angleDiff(a, this.contactDir)) < degToRad(80)) continue;
      const r = w.rng.range(dmin, dmax);
      const around = { x: P.x + Math.cos(a) * r * this.ts, y: P.y + Math.sin(a) * r * this.ts };
      const spot = findSpot(w.grid, around, P, dmin * 0.7, dmax * 1.3, { searchRadius: 4, needLos: false, allow: sq.allow(), avoid: (x, y) => sq.memory.isDangerous(x, y, w.time) });
      if (!spot) continue;
      const score = (dist(ch.x, ch.y, spot.x, spot.y) / this.ts) * 0.3 + (facing !== null ? Math.abs(angleDiff(a, facing + Math.PI)) * 4 : 0) + w.rng.range(0, 3);
      if (score < bestScore) {
        bestScore = score;
        best = spot;
      }
    }
    this.huntGoal = best ?? sq.hiddenSpot(ch, P, dmin, dmax, 12);
    // не кратчайшим путём — чтобы появиться там, где не ждут
    this.huntRoute = this.huntGoal ? sq.altRouteFor(ch, this.huntGoal) : null;
  }

  /** Может ли противник сейчас заметить Бена (смотрит в его сторону и достаёт взглядом). */
  private targetCanSeeMe(): boolean {
    const t = this.target;
    const ch = this.ch;
    const w = this.w;
    if (!t || !t.alive) return false;
    const d = dist(t.x, t.y, ch.x, ch.y);
    const v = Balance.perception.vision;
    const light = t.flashlightOn && w.hasFlashlight(t);
    const range = (w.night ? (nvgActive(w, t) ? v.nvg.range : light ? v.flashlight.range : v.nightRange) : v.dayRange) * this.ts;
    if (d > range) return false;
    const fov = ((nvgActive(w, t) ? v.nvg.fovDeg : light && w.night ? v.flashlight.fovDeg : v.fovDeg) * Math.PI) / 360;
    if (Math.abs(angleDiff(t.facing, Math.atan2(ch.y - t.y, ch.x - t.x))) > fov) return false;
    return lineOfSight(w.grid, t.eyeX, t.eyeY, ch.x, ch.y, (x, y) => w.grid.blocksVision(x, y));
  }

  private moveHunt(sprint: boolean): 'arrived' | 'moving' | 'stuck' {
    const ch = this.ch;
    const goal = this.huntGoal;
    if (!goal) return 'stuck';
    if (this.huntRoute && this.routeIdx < this.huntRoute.length) {
      const p = this.huntRoute[this.routeIdx];
      if (dist(ch.x, ch.y, p.x, p.y) < this.ts * 0.9) {
        this.routeIdx++;
        this.path = [];
        return 'moving';
      }
      if (!this.moveTo(p, sprint)) this.huntRoute = null;
    } else {
      if (dist(ch.x, ch.y, goal.x, goal.y) < this.ts * 0.9) return 'arrived';
      if (!this.moveTo(goal, sprint)) return 'stuck';
    }
    if (ch.intent.moveX || ch.intent.moveY) ch.intent.lookAngle = Math.atan2(ch.intent.moveY, ch.intent.moveX);
    return 'moving';
  }

  private doDisengage(visible: boolean): void {
    this.sneak = !visible;
    const res = this.moveHunt(visible);
    if (res === 'arrived' || res === 'stuck' || this.huntTimer <= 0) this.enter(this.hpFrac() < this.hm.healHpFraction && this.hasMeds() ? 'heal' : 'stalk');
  }

  private doStalk(): void {
    this.sneak = true;
    // где противник — неизвестно: не стоять на месте, а искать
    if (!this.huntGoal) {
      this.enter('roam');
      return;
    }
    // противник может заметить — не ждать выстрела в спину, а разворачиваться и атаковать первым
    if (this.targetCanSeeMe()) {
      this.enter('strike');
      return;
    }
    const res = this.moveHunt(false);
    if (res === 'arrived') this.enter('wait');
    else if (res === 'stuck' || this.huntTimer <= 0) this.enter('stalk');
  }

  private doWait(visible: boolean): void {
    const ch = this.ch;
    const w = this.w;
    const sq = this.squad;
    const hm = this.hm;
    const P = this.enemy();
    this.sneak = true;
    this.path = [];
    ch.stance = 'crouch';
    if (P) {
      ch.intent.lookAngle = Math.atan2(P.y - ch.eyeY, P.x - ch.eyeX);
      ch.intent.aim = true;
    }
    // момент уязвимости — перезарядка, лечение, обыск, инвентарь
    if (hm.attackOnPlayerVulnerable && sq.memory.vulnerableNow(w.time, hm.vulnerabilityMemorySec)) {
      this.enter('strike');
      return;
    }
    if (visible) {
      this.enter('strike');
      return;
    }
    if (P && this.huntGoal && dist(P.x, P.y, this.huntGoal.x, this.huntGoal.y) > hm.stalkDistanceMeters[1] * 1.6 * this.ts) {
      this.enter('stalk');
      return;
    }
    if (w.time >= this.waitUntil) {
      if (!this.aggressive() && w.rng.chance(hm.fakeRetreatChance)) this.enter('fakeLeave');
      else if (sq.memory.confidence(w.time) > 0.3 || this.aggressive()) this.enter('strike');
      else this.enter('stalk');
    }
  }

  private doStrike(dt: number, visible: boolean): void {
    const ch = this.ch;
    const w = this.w;
    const P = this.enemy();
    const tgt = this.target;
    if (!P || !tgt) {
      this.enter('roam');
      return;
    }
    const d = dist(ch.x, ch.y, P.x, P.y) / this.ts;
    // светошумовая — и сразу заход (от вспышки отворачиваемся)
    if (this.flashPlanned && this.flashAt < 0 && !ch.action && d >= 4 && d <= 16) {
      const flash = this.findItem((id) => items().get(id).grenade?.kind === 'flash');
      const a = Math.atan2(P.y - ch.y, P.x - ch.x);
      ch.intent.lookAngle = a;
      if (flash && Math.abs(angleDiff(ch.facing, a)) < degToRad(12)) {
        if (w.combat.throwGrenade(ch, flash, P.x, P.y)) this.flashAt = w.time;
      }
      if (!flash) this.flashPlanned = false;
      return;
    }
    if (this.flashAt > 0 && w.time - this.flashAt < 0.7 + (items().all().find((x) => x.grenade?.kind === 'flash')?.grenade?.fuse ?? 2.2)) {
      this.path = [];
      ch.intent.lookAngle = Math.atan2(P.y - ch.y, P.x - ch.x) + Math.PI / 2;
      return;
    }
    // заход: к противнику, пока не увидим; видим — огонь
    if (visible && !ch.action) {
      const dT = dist(ch.x, ch.y, tgt.x, tgt.y) / this.ts;
      const moving = dT > 16;
      if (moving) this.moveTo({ x: tgt.x, y: tgt.y }, false);
      else this.path = [];
      this.shoot(dt, tgt, true, moving, dT);
    } else {
      this.moveTo(P, false);
      ch.intent.lookAngle = Math.atan2(P.y - ch.eyeY, P.x - ch.eyeX);
      ch.intent.aim = true;
    }
    // неудачная атака: получил урон, не нашёл цель вовремя, противник развернулся и я ослаб
    // пока цель в поле зрения, заход не прекращается
    if (visible) this.huntTimer = Math.max(this.huntTimer, 2);
    const lost = this.strikeHp - totalHp(ch.health).hp;
    const failed = (lost >= this.hm.failedAttackDamage && this.hpFrac() < 0.5 && !this.aggressive()) || (this.huntTimer <= 0 && !visible);
    if (failed && this.hm.retreatAfterFailedAttack) this.enter('retreat');
    else if (this.huntTimer <= -6) this.enter('stalk');
  }

  private doRetreat(dt: number, visible: boolean): void {
    const ch = this.ch;
    const w = this.w;
    const tgt = this.target;
    // тяжело ранен — стимулятор на ходу (кровь останавливает, HP восстанавливает)
    if (this.hpFrac() < 0.5 && w.time - this.stimUsedAt > 60 && !ch.action && !hasEffect(ch.health, 'hpRegen')) {
      const stim = this.findItem((id) => items().get(id).med?.kind === 'stim');
      if (stim && useConsumable(w, ch, stim)) {
        this.stimUsedAt = w.time;
        return;
      }
    }
    this.sneak = !visible && this.huntTimer < 4;
    const res = this.moveHunt(!visible && this.huntTimer > 4);
    // отходит, отстреливаясь
    if (visible && tgt && !ch.action) this.shoot(dt, tgt, true, true, dist(ch.x, ch.y, tgt.x, tgt.y) / this.ts);
    if (res === 'arrived' || res === 'stuck' || this.huntTimer <= 0) this.enter(this.hpFrac() < this.hm.healHpFraction && this.hasMeds() ? 'heal' : 'stalk');
  }

  private doHuntHeal(visible: boolean): void {
    const ch = this.ch;
    this.sneak = true;
    // застали за лечением — бросает и отбивается
    if (visible && !ch.action && this.target) {
      ch.stance = 'stand';
      if (this.state === 'heal') this.setState('combat');
      this.enter('strike');
      return;
    }
    if (this.huntGoal && dist(ch.x, ch.y, this.huntGoal.x, this.huntGoal.y) > this.ts * 0.8 && !ch.action) {
      if (this.moveHunt(false) !== 'stuck') return;
      this.huntGoal = null;
    }
    if (ch.action) return;
    if (!this.needsHeal() || !this.hasMeds() || this.huntTimer <= 0) {
      ch.stance = 'stand';
      this.enter('stalk');
      return;
    }
    if (this.state !== 'heal') this.setState('heal');
    this.doHeal();
    // doHeal мог вернуть состояние боя — охота продолжается
    if (this.state !== 'heal' && !this.needsHeal()) this.enter('stalk');
  }

  private doFakeLeave(): void {
    // громко в одну сторону…
    this.loud = true;
    const res = this.moveHunt(false);
    // …и тихо назад
    if (res !== 'moving' || this.huntTimer <= 0) this.enter('stalk');
  }

  private doRoam(dt: number, visible: boolean): void {
    const ch = this.ch;
    const w = this.w;
    const sq = this.squad;
    this.sneak = true;
    if (this.shootIfVisible(dt, visible, false)) return;
    const tgt = this.target?.alive ? this.target : sq.target?.alive ? sq.target : null;
    if (tgt && this.enemy() && sq.memory.confidence(w.time) > 0.3) {
      this.enter('stalk');
      return;
    }
    if (!this.huntGoal || this.huntTimer <= 0 || dist(ch.x, ch.y, this.huntGoal.x, this.huntGoal.y) < this.ts) {
      this.huntTimer = w.rng.range(8, 16);
      const pts = sq.routes.flat();
      this.huntGoal = pts.length ? w.rng.pick(pts) : this.randomPointInZone();
      this.path = [];
    }
    if (this.huntGoal) this.moveTo(this.huntGoal, false);
    if (ch.intent.moveX || ch.intent.moveY) ch.intent.lookAngle = Math.atan2(ch.intent.moveY, ch.intent.moveX);
  }
}
