/**
 * «Мозг» ИИ: конечный автомат поверх общей модели восприятия.
 *   Idle/Patrol → Suspicious (услышал) → Combat (увидел/получил урон) → Search (потерял цель)
 *   → Heal / Flee → Loot.
 * ИИ не «читерит»: видит только через canSeePoint (конус + LOS), слышит через hearSound —
 * те же функции, что и у игрока. Реакция не мгновенная, первые выстрелы — пристрелочные.
 */
import { Balance, items } from '../../config/GameData';
import { angleDiff, clamp, degToRad, dist, normAngle } from '../../core/math';
import { lineOfSight } from '../world/Raycast';
import { canSeePoint, makeVisionParams, type VisionParams } from '../perception/VisionSystem';
import { hearSound, type SoundEvent } from '../perception/SoundSystem';
import { anyBleeding, hasEffect, totalHp } from '../health/BodyParts';
import { useConsumable } from '../health/UseItem';
import { allItems, autoPlace, characterGrids, findMagazines, findAmmoStacks } from '../inventory/Equipment';
import { removeFromGrid } from '../inventory/Grid';
import type { Character } from '../raid/Character';
import type { RaidWorld } from '../raid/RaidWorld';
import type { PxRect } from '../world/TiledLoader';
import { AI_CFG, type AiProfile } from './AiConfig';
import { CoverFinder, type CoverPoint } from './CoverFinder';
import { Pathfinder } from './Pathfinding';
import { LEAN_EXPOSED } from '../combat/Projectiles';
import { nvgActive, nvgCfg, nvgFlared } from '../perception/NightVision';

export type AiState = 'idle' | 'patrol' | 'suspicious' | 'combat' | 'search' | 'heal' | 'flee' | 'loot' | 'hold' | 'leave' | 'siege';

interface Services {
  path: Pathfinder;
  cover: CoverFinder;
  takenCover: Set<string>;
}

const services = new WeakMap<RaidWorld, Services>();

function getServices(w: RaidWorld): Services {
  let s = services.get(w);
  if (!s) {
    s = { path: new Pathfinder(w.grid), cover: new CoverFinder(w.grid), takenCover: new Set() };
    services.set(w, s);
  }
  return s;
}

interface Pt {
  x: number;
  y: number;
}

let stagger = 0;

export class AiBrain {
  state: AiState = 'patrol';
  protected stateTime = 0;
  protected path: Pt[] = [];
  protected pathIdx = 0;
  protected pathGoal: Pt | null = null;
  protected repathTimer = 0;
  target: Character | null = null;
  protected targetSeenAt = -99;
  protected lastKnown: Pt | null = null;
  protected lastKnownTime = -99;
  protected noticing: Character | null = null;
  protected reactTimer = 0;
  protected reactNeed = 0;
  protected suspect: Pt | null = null;
  protected percTimer: number;
  protected burstLeft = 0;
  protected burstPause = 0;
  /**
   * Выстрелы ствола (WeaponRuntime.shots), уже учтённые в очереди: в автоматическом режиме ствол
   * стреляет сам, пока зажат спуск, — очередь считается по его выстрелам, а не по нажатиям.
   */
  private burstShotMark = 0;
  protected aimOffset = 0;
  protected shotsAtTarget = 0;
  /**
   * Первые выстрелы по игроку — гарантированно мимо (режим игры, missShots): у игрока есть секунда
   * понять, откуда стреляют. Счёт — по цели, сколько бы раз ИИ её ни терял и ни находил.
   */
  private readonly forcedMisses = new Map<string, { quota: number; done: number }>();
  private forcedBurst = false;
  private forcedSide = 1;
  protected cover: CoverPoint | null = null;
  protected coverTimer = 0;
  protected flankGoal: Pt | null = null;
  protected grenadeCd = 5;
  protected voiceCd = 0;
  protected idleTimer = 0;
  protected lookAround = 0;
  protected stuckTimer = 0;
  protected lastPos: Pt;
  protected lootTarget: { x: number; y: number; bodyId?: string } | null = null;
  protected lootTimer = 0;
  protected searchPoints: Pt[] = [];
  protected home: Pt;
  protected vision: VisionParams;
  /** Текущая дальность обзора (тайлы) — меняется ночью от ПНВ и его засветки. */
  private visionRangeNow = -1;
  protected readonly ts: number;
  protected readonly svc: Services;
  protected prevState: AiState = 'patrol';
  protected suppressTimer = 0;
  /** Поводок: фильтр клеток для поиска пути (null — вся карта). */
  protected navAllow: ((tx: number, ty: number) => boolean) | null = null;
  /** Стоимость закрытой двери в пути (босс со щитом предпочитает проёмы). */
  protected doorCost = AI_CFG.pathfinding.doorCost;
  /** Доп. стоимость клеток пути (опасные места отряда, обходной маршрут). null — нет. */
  protected pathExtraCost: ((tx: number, ty: number) => number) | null = null;

  constructor(
    protected readonly w: RaidWorld,
    protected readonly ch: Character,
    protected readonly prof: AiProfile,
    protected readonly zone: PxRect,
    protected readonly groupId: string,
  ) {
    this.ts = w.grid.tileSize;
    this.svc = getServices(w);
    this.vision = this.makeVision(this.visionRangeTiles());
    ch.tags.fovDeg = prof.fovDeg;
    this.percTimer = (stagger++ % 10) * 0.013;
    this.lastPos = { x: ch.x, y: ch.y };
    this.home = { x: ch.x, y: ch.y };
    if (prof.holdPosition) this.state = 'hold';
    w.soundListeners.push((ev) => this.hear(ev));
    w.hitListeners.push((target, _out, info) => {
      if (target !== ch || !ch.alive) return;
      if (info.attacker && info.attacker !== ch && this.isHostile(info.attacker)) {
        this.target = info.attacker;
        this.lastKnown = { x: info.attacker.x, y: info.attacker.y };
        this.lastKnownTime = w.time;
        // Попадание не даёт точной позиции, если стрелка не видно — только направление
        if (!this.canSee(info.attacker)) {
          const d = info.distance * w.rng.range(0.7, 1.2);
          this.lastKnown = { x: ch.x + Math.cos(info.fromAngle) * d, y: ch.y + Math.sin(info.fromAngle) * d };
        }
      }
      this.voice('hurt', 0.6);
      if (this.state !== 'combat' && this.state !== 'flee') this.setState('combat');
      this.checkFlee();
    });
  }

  // ===================== Восприятие =====================
  /**
   * Дальность обзора сейчас (тайлы): ночью без ПНВ — штраф nightDetectMult, с включённым ПНВ —
   * nvgNightDetectMult; засвеченный ПНВ — почти ничего не видно.
   */
  protected visionRangeTiles(): number {
    const ai = Balance.perception.ai;
    if (!this.w.night) return this.prof.visionRange;
    if (nvgActive(this.w, this.ch)) return nvgFlared(this.ch) ? nvgCfg().flare.aiVisionRangeMeters : this.prof.visionRange * ai.nvgNightDetectMult;
    return this.prof.visionRange * ai.nightDetectMult;
  }

  private makeVision(rangeTiles: number): VisionParams {
    const pv = Balance.perception.vision;
    this.visionRangeNow = rangeTiles;
    this.ch.tags.visionRange = rangeTiles;
    return makeVisionParams({ fovDeg: this.prof.fovDeg, coneStepDeg: pv.coneStepDeg, outerStepDeg: pv.outerStepDeg }, rangeTiles, pv.peripheryRadius, this.ts, null);
  }

  /** Пересобрать параметры обзора, если дальность изменилась (ПНВ включили/засветили). */
  protected refreshVision(): void {
    const r = this.visionRangeTiles();
    if (r !== this.visionRangeNow) this.vision = this.makeVision(r);
  }

  /** Меткость сейчас (засвеченный ПНВ — сильно хуже; подклассы добавляют сложность). */
  protected accuracy(): number {
    return this.prof.accuracy * (nvgFlared(this.ch) ? nvgCfg().flare.aiAccuracyMult : 1);
  }

  /** Множитель времени реакции (подклассы: сложность). */
  protected reactionMult(): number {
    return 1;
  }

  protected isHostile(other: Character): boolean {
    if (other === this.ch || !other.alive) return false;
    if (other.tags.group && other.tags.group === this.groupId) return false;
    if ((other.faction === 'boss' || other.faction === 'guard') && (this.ch.faction === 'boss' || this.ch.faction === 'guard')) return false;
    return this.prof.hostileTo.includes(other.faction);
  }

  protected visibilityMult(target: Character): number {
    const ai = Balance.perception.ai;
    let m = (ai.stanceVisibility as Record<string, number>)[target.stance] ?? 1;
    if (target.moving) m *= ai.movingVisibilityBonus;
    return m;
  }

  canSee(target: Character): boolean {
    const w = this.w;
    const ch = this.ch;
    const d = dist(ch.x, ch.y, target.x, target.y);
    const ai = Balance.perception.ai;
    // Фонарь цели виден издалека (ночью особенно)
    const flash = target.flashlightOn && w.hasFlashlight(target);
    const rangeMult = this.visibilityMult(target) * (flash ? ai.flashlightVisibleRangeMult : 1);
    if (d > this.vision.range * Math.max(1, rangeMult) + this.ts) return false;
    // Цель в кусте видна только вблизи
    if (w.grid.isBush(w.grid.toTile(target.x), w.grid.toTile(target.y)) && d > ai.bushHideRange * this.ts) return false;
    const see = (x: number, y: number) => canSeePoint(w.grid, ch.eyeX, ch.eyeY, ch.facing, this.vision, x, y, w.smokes, rangeMult) && !w.shieldBlocksLine(ch.eyeX, ch.eyeY, x, y, ch, target);
    if (see(target.x, target.y)) return true;
    // Выглянувшего из-за угла видно по высунувшейся голове
    return Math.abs(target.lean) > LEAN_EXPOSED && see(target.eyeX, target.eyeY);
  }

  protected perceive(): void {
    const w = this.w;
    const ch = this.ch;
    this.refreshVision();
    let best: Character | null = null;
    let bestD = Infinity;
    const maxD = this.vision.range * Balance.perception.ai.flashlightVisibleRangeMult + this.ts;
    for (const other of w.spatial.queryRadius(ch.x, ch.y, maxD)) {
      if (!this.isHostile(other)) continue;
      if (!this.canSee(other)) continue;
      const d = dist(ch.x, ch.y, other.x, other.y);
      if (d < bestD) {
        bestD = d;
        best = other;
      }
    }
    const tick = AI_CFG.perception.tickInterval;
    if (!best) {
      this.reactTimer = Math.max(0, this.reactTimer - tick);
      this.noticing = null;
      return;
    }
    if (this.target === best && this.state === 'combat') {
      this.targetSeenAt = w.time;
      this.lastKnown = { x: best.x, y: best.y };
      this.lastKnownTime = w.time;
      return;
    }
    // Время реакции растёт с дистанцией
    if (this.noticing !== best) {
      this.noticing = best;
      this.reactTimer = 0;
      const [a, b] = this.prof.reaction;
      this.reactNeed = (w.rng.range(a, b) + (bestD / this.ts) * AI_CFG.perception.reactionDistanceMult * 10) * this.reactionMult();
      if (this.state === 'combat' || this.state === 'search') this.reactNeed *= 0.5;
    }
    this.reactTimer += tick;
    this.ch.intent.lookAngle = Math.atan2(best.y - ch.y, best.x - ch.x);
    if (this.reactTimer >= this.reactNeed) {
      const newTarget = this.target !== best;
      this.target = best;
      this.targetSeenAt = w.time;
      this.lastKnown = { x: best.x, y: best.y };
      this.lastKnownTime = w.time;
      if (newTarget) this.shotsAtTarget = 0;
      if (this.state !== 'combat') {
        this.voice('alert', 0.7);
        this.setState('combat');
      }
    }
  }

  protected hear(ev: SoundEvent): void {
    const w = this.w;
    const ch = this.ch;
    if (!ch.alive || ev.sourceId === ch.id) return;
    const d = dist(ev.x, ev.y, ch.x, ch.y);
    if (d > ev.radius * 1.5 * this.prof.hearingMult) return;
    const src = w.characterById(ev.sourceId);
    const friendly = src && !this.isHostile(src) && src !== ch;
    if (friendly && ev.type !== 'gunshot' && ev.type !== 'gunshot_supp' && ev.type !== 'explosion') return;
    const hs = hearSound(w.grid, { x: ch.x, y: ch.y, hasHeadphones: w.hasItemEquipped(ch, 'headphones'), hearingMult: this.prof.hearingMult * ch.hearingMult }, ev, w.hearingCfgPublic(), w.rng);
    if (!hs) return;
    const guess = hs.distance * w.rng.range(0.8, 1.2);
    const pos = { x: ch.x + Math.cos(hs.dir) * guess, y: ch.y + Math.sin(hs.dir) * guess };
    if (this.state === 'combat') {
      // Выстрелы цели уточняют её позицию, если её не видно
      if (src && src === this.target && w.time - this.targetSeenAt > 0.5 && (ev.type === 'gunshot' || ev.type.startsWith('step'))) {
        this.lastKnown = pos;
        this.lastKnownTime = w.time;
      }
      return;
    }
    const loud = ev.type === 'gunshot' || ev.type === 'explosion' || ev.type === 'gunshot_supp' || ev.type === 'pain' || ev.type === 'rocket_launch';
    if (this.state === 'flee' || this.state === 'heal') return;
    this.suspect = pos;
    if (loud && src && this.isHostile(src) && hs.intensity > 0.5 && w.rng.chance(this.prof.courage)) {
      // Близкий выстрел врага — сразу к бою (без точной цели)
      this.lastKnown = pos;
      this.lastKnownTime = w.time;
      this.target = src;
      this.setState('combat');
      return;
    }
    if (this.state !== 'suspicious') {
      this.voice('suspicious', 0.5);
      this.setState('suspicious');
    }
  }

  /** Только для сцены ролика (dev): сразу в бой с целью, как будто уже заметил и открыл огонь. */
  devEngage(target: Character): void {
    this.target = target;
    this.lastKnown = { x: target.x, y: target.y };
    this.lastKnownTime = this.w.time;
    this.targetSeenAt = this.w.time;
    this.shotsAtTarget = 0;
    this.setState('combat');
  }

  // ===================== Утилиты =====================
  protected setState(s: AiState): void {
    if (this.state === s) return;
    if (s === 'heal' || s === 'flee') this.prevState = this.state;
    this.state = s;
    this.stateTime = 0;
    this.path = [];
    this.pathGoal = null;
    this.flankGoal = null;
    this.ch.tags.aiState = s;
    if (s !== 'combat') this.releaseCover();
  }

  /** Реплики по типу (босс и свита берут свои из конфига). */
  protected voiceLines(kind: string): string[] | undefined {
    return this.prof.voice[kind];
  }

  /** Пауза до следующей гранаты. */
  protected nextGrenadeCooldown(): number {
    return this.w.rng.range(8, 15);
  }

  protected voice(kind: string, chance: number): void {
    if (this.voiceCd > 0) return;
    const lines = this.voiceLines(kind);
    if (!lines?.length || !this.w.rng.chance(chance)) return;
    this.w.say(this.ch, this.w.rng.pick(lines));
    this.voiceCd = 6;
  }

  protected goTo(goal: Pt, force = false): void {
    if (!force && this.pathGoal && dist(goal.x, goal.y, this.pathGoal.x, this.pathGoal.y) < this.ts && this.repathTimer > 0) return;
    const g = this.w.grid;
    const pf = AI_CFG.pathfinding;
    const allow = this.navAllow ?? undefined;
    const p = this.svc.path.find(g.toTile(this.ch.x), g.toTile(this.ch.y), g.toTile(goal.x), g.toTile(goal.y), { doorCost: this.doorCost, bushCost: pf.bushCost, maxNodes: pf.maxNodesPerSearch, allow, extraCost: this.pathExtraCost ?? undefined });
    this.pathGoal = goal;
    this.repathTimer = pf.repathInterval * this.w.rng.range(0.8, 1.3);
    if (!p) {
      this.path = [];
      return;
    }
    const sm = this.svc.path.smooth(p, allow);
    this.path = sm.map((n) => ({ x: g.tileCenter(n.tx), y: g.tileCenter(n.ty) }));
    this.pathIdx = this.path.length > 1 ? 1 : 0;
    this.ch.tags.debug = { path: this.path.slice(this.pathIdx), target: this.lastKnown ?? undefined };
  }

  /** Движение по пути; возвращает true, если цель достигнута. */
  protected follow(sprint: boolean): boolean {
    const ch = this.ch;
    const it = ch.intent;
    if (!this.path.length || this.pathIdx >= this.path.length) {
      it.moveX = 0;
      it.moveY = 0;
      return true;
    }
    const wp = this.path[this.pathIdx];
    const dx = wp.x - ch.x;
    const dy = wp.y - ch.y;
    const d = Math.hypot(dx, dy);
    if (d < 6) {
      this.pathIdx++;
      return this.pathIdx >= this.path.length;
    }
    // Двери на пути: открыть
    const g = this.w.grid;
    const nx = g.toTile(ch.x + (dx / d) * this.ts * 0.8);
    const ny = g.toTile(ch.y + (dy / d) * this.ts * 0.8);
    const door = g.doorAtTile(nx, ny);
    if (door && !door.open && !door.locked && !ch.action) this.w.toggleDoor(ch, door);
    it.moveX = dx / d;
    it.moveY = dy / d;
    it.sprint = sprint;
    return false;
  }

  protected releaseCover(): void {
    if (this.cover) this.svc.takenCover.delete(`${this.cover.tx},${this.cover.ty}`);
    this.cover = null;
  }

  protected randomPointInZone(): Pt | null {
    const g = this.w.grid;
    const r = this.zone;
    const spot = g.findWalkableIn(Math.floor(r.x / this.ts), Math.floor(r.y / this.ts), Math.max(1, Math.floor(r.w / this.ts)), Math.max(1, Math.floor(r.h / this.ts)), () => this.w.rng.next());
    return spot ? { x: g.tileCenter(spot.tx), y: g.tileCenter(spot.ty) } : null;
  }

  protected randomPointNear(p: Pt, r: number): Pt | null {
    const g = this.w.grid;
    const tx = g.toTile(p.x);
    const ty = g.toTile(p.y);
    const spot = g.findWalkableIn(tx - r, ty - r, r * 2 + 1, r * 2 + 1, () => this.w.rng.next(), 30);
    return spot ? { x: g.tileCenter(spot.tx), y: g.tileCenter(spot.ty) } : null;
  }

  protected hpFrac(): number {
    const t = totalHp(this.ch.health);
    return t.hp / t.max;
  }

  protected checkFlee(): void {
    if (this.prof.fleeHp <= 0 || this.state === 'flee') return;
    if (this.hpFrac() < this.prof.fleeHp && !this.w.rng.chance(this.prof.courage)) {
      this.voice('flee', 0.8);
      this.setState('flee');
    }
  }

  // ===================== Кадр =====================
  update(dt: number): void {
    const ch = this.ch;
    const w = this.w;
    if (!ch.alive) return;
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
    ch.tags.aiState = this.state;

    // Застревание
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

    // Лечение, если безопасно
    if (this.state !== 'heal' && this.state !== 'flee' && !ch.action && this.needsHeal() && w.time - this.targetSeenAt > 2.5 && w.rng.chance(this.prof.heal * dt * 2)) this.setState('heal');

    // ИИ-наёмник: время уходить к выходу
    const leaveAt = ch.tags.leaveAt as number | undefined;
    if (leaveAt !== undefined && w.time >= leaveAt && (this.state === 'patrol' || this.state === 'idle' || this.state === 'search' || this.state === 'loot')) this.setState('leave');

    switch (this.state) {
      case 'leave':
        this.doLeave();
        break;
      case 'idle':
      case 'patrol':
        this.doPatrol(dt);
        break;
      case 'hold':
        this.doHold(dt);
        break;
      case 'suspicious':
        this.doSuspicious(dt);
        break;
      case 'combat':
        this.doCombat(dt);
        break;
      case 'search':
        this.doSearch(dt);
        break;
      case 'flee':
        this.doFlee();
        break;
      case 'heal':
        this.doHeal();
        break;
      case 'loot':
        this.doLoot(dt);
        break;
    }
  }

  protected needsHeal(): boolean {
    const h = this.ch.health;
    const b = anyBleeding(h);
    return b.heavy || b.light || this.hpFrac() < AI_CFG.combat.healThreshold;
  }

  protected doPatrol(dt: number): void {
    const ch = this.ch;
    const w = this.w;
    if (!this.prof.patrol) {
      this.doHold(dt);
      return;
    }
    // Лидер группы — босс/старший; охрана держится рядом с лидером
    const leaderId = ch.tags.leader as string | undefined;
    const leader = leaderId ? w.characterById(leaderId) : null;
    if (this.idleTimer > 0) {
      this.idleTimer -= dt;
      this.lookAround -= dt;
      if (this.lookAround <= 0) {
        this.lookAround = w.rng.range(1.2, 3);
        ch.intent.lookAngle = ch.facing + w.rng.range(-1.6, 1.6);
      } else ch.intent.lookAngle = ch.facing;
      if (w.rng.chance(dt * 0.02)) this.voice('idle', 0.5);
      // Иногда — полутать тело рядом
      if (this.prof.loot > 0 && w.rng.chance(dt * 0.1 * this.prof.loot)) this.tryStartLoot();
      return;
    }
    if (!this.path.length || this.pathIdx >= this.path.length) {
      const goal = leader && leader.alive ? this.randomPointNear(leader, 4) : this.randomPointInZone();
      if (goal) this.goTo(goal, true);
      if (!this.path.length) {
        this.idleTimer = w.rng.range(2, 5);
        return;
      }
    }
    if (this.follow(false)) {
      this.path = [];
      this.idleTimer = w.rng.range(3, 9);
    } else ch.intent.lookAngle = Math.atan2(ch.intent.moveY, ch.intent.moveX);
  }

  protected doHold(dt: number): void {
    const ch = this.ch;
    const w = this.w;
    if (dist(ch.x, ch.y, this.home.x, this.home.y) > this.ts * 3) {
      if (!this.path.length) this.goTo(this.home, true);
      this.follow(false);
      return;
    }
    this.path = [];
    this.lookAround -= dt;
    if (this.lookAround <= 0) {
      this.lookAround = w.rng.range(2, 4);
      ch.intent.lookAngle = w.rng.range(-Math.PI, Math.PI);
    } else ch.intent.lookAngle = ch.facing;
  }

  protected doSuspicious(_dt: number): void {
    const ch = this.ch;
    const s = this.suspect;
    if (!s) {
      this.setState(this.prof.holdPosition ? 'hold' : 'patrol');
      return;
    }
    if (this.stateTime > AI_CFG.perception.suspiciousTime) {
      this.suspect = null;
      this.setState(this.prof.holdPosition ? 'hold' : 'patrol');
      return;
    }
    // Охрана босса проверяет, сам босс — только смотрит
    if (this.prof.holdPosition) {
      ch.intent.lookAngle = Math.atan2(s.y - ch.y, s.x - ch.x);
      return;
    }
    if (dist(ch.x, ch.y, s.x, s.y) < this.ts * 1.5) {
      this.path = [];
      ch.intent.lookAngle = ch.facing + Math.sin(this.stateTime * 1.3) * 0.02 + (Math.floor(this.stateTime / 2) % 2 ? 0.03 : -0.03);
      return;
    }
    this.goTo(s);
    ch.stance = 'stand';
    this.follow(false);
    ch.intent.lookAngle = Math.atan2(s.y - ch.y, s.x - ch.x);
  }

  // ===================== Бой =====================
  protected doCombat(dt: number): void {
    const ch = this.ch;
    const w = this.w;
    const tgt = this.target;
    if (!tgt || !tgt.alive) {
      this.target = null;
      this.voice('idle', 0.3);
      this.setState(this.prof.loot > 0 && w.rng.chance(this.prof.loot) ? 'loot' : 'search');
      return;
    }
    const visible = w.time - this.targetSeenAt < 0.35;
    const lk = this.lastKnown ?? { x: tgt.x, y: tgt.y };
    const dT = dist(ch.x, ch.y, lk.x, lk.y) / this.ts;
    const combat = w.combat;
    const wpn = ch.activeWeapon;
    const def = wpn ? items().get(wpn.id) : null;
    const cls = def?.weapon?.class ?? (def?.melee ? 'melee' : 'assault');
    const pref = AI_CFG.combat.preferredRangeMeters[cls] ?? 18;

    // Потеряли цель надолго — поиск
    if (!visible && w.time - this.lastKnownTime > AI_CFG.perception.lostSightToSearch) {
      this.setState('search');
      this.searchPoints = [];
      return;
    }
    this.checkFlee();
    if (this.state !== 'combat') return;

    // Оружие: нет патронов — снарядить магазины россыпью (если не под огнём) или переключиться
    if (wpn && def?.weapon && !wpn.chamber && !this.hasAmmoFor(ch)) {
      if (visible || !this.tryRefillMags()) this.switchToBackup();
    }

    // Перезарядка
    if (wpn && def?.weapon && !ch.action) {
      const rounds = (wpn.mag?.ammo?.length ?? 0) + (wpn.ammo?.length ?? 0);
      const cap = def.weapon.internalMag ?? (wpn.mag ? (items().get(wpn.mag.id).magazine?.capacity ?? 30) : 30);
      if ((!wpn.chamber && rounds === 0) || (!visible && rounds < cap * 0.35)) {
        if (combat.reload(ch, !visible)) this.voice('reload', 0.5);
      }
      if (combat.runtime(ch).malfunction) combat.fixMalfunction(ch);
    }

    // --- Позиционирование ---
    this.coverTimer -= dt;
    const useCover = this.prof.useCover > 0;
    if (useCover && this.coverTimer <= 0) {
      const [a, b] = AI_CFG.combat.coverRepositionTime;
      this.coverTimer = w.rng.range(a, b);
      if (w.rng.chance(this.prof.useCover)) {
        this.releaseCover();
        const cp = this.svc.cover.find(ch.x, ch.y, lk.x, lk.y, AI_CFG.combat.coverSearchRadius, this.svc.takenCover);
        if (cp) {
          this.cover = cp;
          this.svc.takenCover.add(`${cp.tx},${cp.ty}`);
          this.goTo(cp, true);
        }
      }
    }
    // Фланг
    if (!visible && !this.flankGoal && this.prof.flank > 0 && w.time - this.targetSeenAt > 3 && w.rng.chance(this.prof.flank * dt * 0.3)) {
      const ang = Math.atan2(lk.y - ch.y, lk.x - ch.x) + (w.rng.chance(0.5) ? 1 : -1) * Math.PI * 0.45;
      const goal = this.randomPointNear({ x: lk.x - Math.cos(ang) * 10 * this.ts, y: lk.y - Math.sin(ang) * 10 * this.ts }, 3);
      if (goal) {
        this.flankGoal = goal;
        this.releaseCover();
        this.goTo(goal, true);
        this.voice('flank', 0.6);
      }
    }
    let moving = false;
    if (this.flankGoal) {
      if (this.follow(!visible) || visible) this.flankGoal = null;
      moving = true;
    } else if (this.cover) {
      const at = dist(ch.x, ch.y, this.cover.x, this.cover.y) < 8;
      if (!at) {
        this.follow(visible && dT < 25);
        moving = true;
      } else {
        this.path = [];
        ch.stance = this.cover.low ? 'crouch' : ch.stance;
        // Выглядывание: ищем сторону, с которой есть линия огня
        if (visible || w.time - this.targetSeenAt < 1.5) ch.intent.lean = this.peekSide(lk);
      }
    } else if (!this.prof.holdPosition) {
      if (dT > pref * 1.4 || (!visible && dT > 3)) {
        this.goTo(lk);
        this.follow(dT > pref * 2.5 && !visible);
        moving = true;
      } else if (dT < pref * 0.45 && cls !== 'shotgun' && cls !== 'melee') {
        const away = { x: ch.x + (ch.x - lk.x) * 0.5, y: ch.y + (ch.y - lk.y) * 0.5 };
        this.goTo(away);
        this.follow(false);
        moving = true;
      } else if (visible && w.rng.chance(dt * 0.4)) {
        // короткий шаг вбок
        const side = Math.atan2(lk.y - ch.y, lk.x - ch.x) + (w.rng.chance(0.5) ? 1 : -1) * Math.PI / 2;
        const goal = this.randomPointNear({ x: ch.x + Math.cos(side) * 2 * this.ts, y: ch.y + Math.sin(side) * 2 * this.ts }, 1);
        if (goal) this.goTo(goal, true);
      } else if (this.path.length) {
        this.follow(false);
        moving = true;
      }
    }

    // --- Гранаты ---
    if (!visible && this.grenadeCd <= 0 && dT > 6 && dT < 18 && w.time - this.lastKnownTime < 6 && w.rng.chance(this.prof.grenadeChance)) {
      const gr = allItems(ch.equipment).find((x) => items().get(x.id).grenade && items().get(x.id).grenade?.kind !== 'flare');
      this.grenadeCd = this.nextGrenadeCooldown();
      if (gr && combat.throwGrenade(ch, gr, lk.x, lk.y)) this.voice('grenade', 0.9);
    }

    // --- Стрельба ---
    ch.intent.lookAngle = Math.atan2(lk.y - ch.eyeY, lk.x - ch.eyeX);
    if (cls === 'melee') {
      if (visible) {
        this.goTo({ x: tgt.x, y: tgt.y });
        this.follow(true);
        if (dT < 1.6) ch.intent.firePressed = true;
      }
      return;
    }
    const canShootNow = visible || (this.suppressTimer > 0 && w.time - this.targetSeenAt < 3);
    if (!visible && this.suppressTimer <= 0 && w.time - this.targetSeenAt < 2 && w.rng.chance(this.prof.suppress * dt)) this.suppressTimer = w.rng.range(0.6, 1.4);
    this.suppressTimer -= dt;
    if (canShootNow && !ch.action) this.shoot(dt, tgt, visible, moving, dT);
  }

  protected hasAmmoFor(ch: Character): boolean {
    const wpn = ch.activeWeapon;
    if (!wpn) return false;
    const def = items().get(wpn.id);
    if (!def.weapon) return true;
    if ((wpn.mag?.ammo?.length ?? 0) + (wpn.ammo?.length ?? 0) > 0) return true;
    if (def.weapon.internalMag) return findAmmoStacks(items(), ch.equipment, def.weapon.caliber).length > 0;
    return findMagazines(items(), ch.equipment, def, wpn.mag ?? undefined).some((m) => (m.mag.ammo?.length ?? 0) > 0);
  }

  /** Снарядить пустые совместимые магазины из россыпи. true — если начали. */
  protected tryRefillMags(): boolean {
    const ch = this.ch;
    const wpn = ch.equipment.slots.primary ?? ch.activeWeapon;
    if (!wpn || ch.action) return false;
    const wd = items().get(wpn.id).weapon;
    if (!wd || wd.internalMag) return false;
    const stacks = findAmmoStacks(items(), ch.equipment, wd.caliber);
    if (!stacks.length) return false;
    const mags = [...(wpn.mag ? [wpn.mag] : []), ...findMagazines(items(), ch.equipment, items().get(wpn.id)).map((m) => m.mag)];
    const target = mags.find((m) => (m.ammo?.length ?? 0) < (items().get(m.id).magazine?.capacity ?? 0));
    if (!target) return false;
    const cap = items().get(target.id).magazine?.capacity ?? 0;
    const need = cap - (target.ammo?.length ?? 0);
    const per = items().get(target.id).magazine?.loadTime ?? 0.5;
    this.w.startAction(ch, {
      kind: 'load_mags',
      label: '',
      duration: Math.min(need, stacks.reduce((s, x) => s + x.item.count, 0)) * per,
      slow: true,
      cancelOnSprint: true,
      blocksFire: true,
      onComplete: () => {
        target.ammo = target.ammo ?? [];
        for (const st of stacks) {
          while (st.item.count > 0 && target.ammo.length < cap) {
            target.ammo.push(st.item.id);
            st.item.count--;
          }
          if (st.item.count <= 0) removeFromGrid(st.ref.grid, st.item);
        }
        ch.markInventoryChanged();
        if (target === wpn.mag && !wpn.chamber) this.w.combat.feedChamber(wpn);
      },
    });
    return true;
  }

  protected switchToBackup(): void {
    const ch = this.ch;
    for (const slot of ['primary', 'secondary', 'holster', 'melee'] as const) {
      if (slot === ch.activeSlot || !ch.equipment.slots[slot]) continue;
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

  protected peekSide(lk: Pt): number {
    const ch = this.ch;
    const g = this.w.grid;
    const blocks = (x: number, y: number) => g.blocksVisionHard(x, y);
    if (lineOfSight(g, ch.x, ch.y, lk.x, lk.y, blocks)) return 0;
    for (const side of [-1, 1]) {
      const a = ch.facing + (side > 0 ? Math.PI / 2 : -Math.PI / 2);
      const ex = ch.x + Math.cos(a) * this.ts * 0.8;
      const ey = ch.y + Math.sin(a) * this.ts * 0.8;
      if (!g.isSolid(g.toTile(ex), g.toTile(ey)) && lineOfSight(g, ex, ey, lk.x, lk.y, blocks)) return side;
    }
    return 0;
  }

  protected shoot(dt: number, tgt: Character, visible: boolean, moving: boolean, dT: number): void {
    const ch = this.ch;
    const w = this.w;
    const combat = w.combat;
    const wpn = ch.activeWeapon;
    if (!wpn) return;
    const def = items().get(wpn.id);
    if (!def.weapon) return;
    if (dT > AI_CFG.combat.maxEngageMeters) return;
    // Своих не задеть
    if (this.friendInLine(tgt)) return;
    const c = AI_CFG.combat;
    if (this.burstPause > 0) {
      this.burstPause -= dt;
      ch.intent.aim = true;
      return;
    }
    if (this.burstLeft <= 0) {
      const mode = wpn.fireMode ?? 'single';
      const [a, b] = c.burst[mode] ?? [1, 2];
      this.burstLeft = w.rng.int(a, b);
      // Ошибка прицеливания на эту очередь
      const warm = 1 + Math.max(0, this.prof.warmupShots - this.shotsAtTarget) * 0.6;
      const wounded = this.hpFrac() < 0.5 ? c.woundedMult : 1;
      const tMove = tgt.moving ? c.movingTargetMult : 1;
      const sMove = moving ? c.selfMovingMult : 1;
      const err = (c.aimJitterDeg / Math.max(0.15, this.accuracy())) * (1 + dT * c.distanceSpreadPerMeter) * warm * wounded * tMove * sMove;
      this.aimOffset = w.rng.gauss(0, err);
      const missLeft = this.forcedMissesLeft(tgt);
      this.forcedBurst = missLeft > 0;
      if (this.forcedBurst) {
        this.burstLeft = Math.min(this.burstLeft, missLeft);
        this.forcedSide = w.rng.chance(0.5) ? 1 : -1;
      }
    }
    // Упреждение движущейся цели
    const lk = visible ? { x: tgt.x, y: tgt.y } : (this.lastKnown ?? { x: tgt.x, y: tgt.y });
    const bulletSpeed = (items().get(wpn.chamber ?? wpn.mag?.ammo?.[0] ?? 'a_545_ps')?.ammo?.speed ?? 700) * Balance.combat.bullets.speedScale * this.ts;
    const tof = dist(ch.eyeX, ch.eyeY, lk.x, lk.y) / Math.max(100, bulletSpeed);
    const lead = visible ? Math.min(1, this.accuracy()) : 0;
    const px = lk.x + tgt.vx * tof * lead;
    const py = lk.y + tgt.vy * tof * lead;
    const ang = Math.atan2(py - ch.eyeY, px - ch.eyeX) + degToRad(this.forcedBurst && tgt.isPlayer ? this.forcedSide * this.missAngleDeg(tgt, dist(ch.eyeX, ch.eyeY, tgt.x, tgt.y)) : this.aimOffset);
    ch.intent.lookAngle = ang;
    ch.intent.aim = !moving;
    // Стреляем, когда ствол довернулся; выстрел «мимо» — только точно в точку промаха, иначе при довороте пуля уйдёт в цель
    if (Math.abs(angleDiff(ch.facing, ang)) > degToRad(this.forcedBurst && tgt.isPlayer ? 1.5 : 8)) return;
    const rt = combat.runtime(ch);
    if (rt.cooldown > 0 || rt.cycleTimer > 0) {
      const auto = (wpn.fireMode ?? 'single') === 'auto';
      if (auto && rt.shots > this.burstShotMark) {
        const extra = rt.shots - this.burstShotMark;
        this.burstShotMark = rt.shots;
        this.burstLeft -= extra;
        this.shotsAtTarget += extra;
        this.countForcedMiss(tgt, extra);
        if (this.burstLeft <= 0) {
          this.startBurstPause();
          return;
        }
      }
      ch.intent.fire = auto;
      return;
    }
    // Нет патрона в патроннике — дёрнуть затвор/перезарядиться
    if (!wpn.chamber) {
      combat.reload(ch, false);
      return;
    }
    ch.intent.fire = true;
    ch.intent.firePressed = true;
    this.burstShotMark = rt.shots + 1;
    this.burstLeft--;
    this.shotsAtTarget++;
    this.countForcedMiss(tgt, 1);
    if (this.burstLeft <= 0) this.startBurstPause();
  }

  /** Сколько ещё выстрелов по этой цели должны уйти мимо. */
  private forcedMissesLeft(tgt: Character): number {
    if (!tgt.isPlayer) return 0;
    let m = this.forcedMisses.get(tgt.id);
    if (!m) {
      const [a, b] = this.w.mode.missShots;
      m = { quota: this.w.rng.int(a, b), done: 0 };
      this.forcedMisses.set(tgt.id, m);
    }
    return Math.max(0, m.quota - m.done);
  }

  private countForcedMiss(tgt: Character, n: number): void {
    if (!this.forcedBurst) return;
    const m = this.forcedMisses.get(tgt.id);
    if (m) m.done += n;
  }

  /**
   * Угол, гарантирующий промах: мимо круга цели с запасом (выглянувшая голова, плечо) плюс
   * наибольший разброс оружия и дроби — пуля пролетает рядом, а не в цель.
   */
  private missAngleDeg(tgt: Character, distPx: number): number {
    const ch = this.ch;
    const margin = tgt.radius * 1.8 + this.ts * 0.5;
    let deg = (Math.atan2(margin, Math.max(1, distPx)) * 180) / Math.PI + this.w.combat.currentSpread(ch);
    const wpn = ch.activeWeapon;
    const ammoId = wpn?.chamber ?? wpn?.mag?.ammo?.[0];
    const ammo = ammoId && items().has(ammoId) ? items().get(ammoId).ammo : undefined;
    if (ammo?.pellets && ammo.pellets > 1) deg += (ammo.spreadDeg ?? 5) * (items().get(wpn!.id).weapon?.pelletSpreadMult ?? 1) * 0.5;
    return deg + 1;
  }

  /** Пауза после очереди: меткие стрелки делают её короче. */
  private startBurstPause(): void {
    const [a, b] = AI_CFG.combat.burstPause;
    this.burstPause = this.w.rng.range(a, b) * (1.2 - Math.min(1.2, this.accuracy()) * 0.5);
  }

  protected friendInLine(tgt: Character): boolean {
    const ch = this.ch;
    const r = AI_CFG.combat.friendlyFireRadius * this.ts;
    for (const o of this.w.spatial.queryRect(Math.min(ch.x, tgt.x) - r, Math.min(ch.y, tgt.y) - r, Math.max(ch.x, tgt.x) + r, Math.max(ch.y, tgt.y) + r)) {
      if (o === ch || o === tgt || !o.alive || this.isHostile(o)) continue;
      const t = ((o.x - ch.x) * (tgt.x - ch.x) + (o.y - ch.y) * (tgt.y - ch.y)) / Math.max(1, (tgt.x - ch.x) ** 2 + (tgt.y - ch.y) ** 2);
      if (t < 0 || t > 1) continue;
      const px = ch.x + (tgt.x - ch.x) * t;
      const py = ch.y + (tgt.y - ch.y) * t;
      if (dist(px, py, o.x, o.y) < r + o.radius) return true;
    }
    return false;
  }

  // ===================== Поиск / бегство / лечение / лут =====================
  protected doSearch(dt: number): void {
    const ch = this.ch;
    const w = this.w;
    if (this.stateTime > AI_CFG.perception.searchTime) {
      this.target = null;
      this.setState(this.prof.holdPosition ? 'hold' : 'patrol');
      return;
    }
    if (!this.searchPoints.length) {
      const lk = this.lastKnown ?? { x: ch.x, y: ch.y };
      this.searchPoints.push(lk);
      for (let i = 0; i < 3; i++) {
        const p = this.randomPointNear(lk, 6);
        if (p) this.searchPoints.push(p);
      }
    }
    const goal = this.searchPoints[0];
    if (!this.path.length) this.goTo(goal, true);
    if (this.follow(false) || !this.path.length) {
      this.searchPoints.shift();
      this.path = [];
      this.idleTimer = w.rng.range(1, 3);
    }
    if (this.idleTimer > 0) {
      this.idleTimer -= dt;
      ch.intent.moveX = 0;
      ch.intent.moveY = 0;
      ch.intent.lookAngle = ch.facing + Math.sin(this.stateTime * 2) * 0.05;
    } else if (ch.intent.moveX || ch.intent.moveY) ch.intent.lookAngle = Math.atan2(ch.intent.moveY, ch.intent.moveX);
    ch.intent.aim = true;
  }

  protected doFlee(): void {
    const ch = this.ch;
    const w = this.w;
    if (this.stateTime > 14 || (!this.path.length && this.stateTime > 1)) {
      this.setState(this.needsHeal() ? 'heal' : 'search');
      return;
    }
    if (!this.path.length) {
      const lk = this.lastKnown ?? { x: ch.x + 1, y: ch.y };
      const a = Math.atan2(ch.y - lk.y, ch.x - lk.x) + w.rng.range(-0.5, 0.5);
      const goal = this.randomPointNear({ x: ch.x + Math.cos(a) * 18 * this.ts, y: ch.y + Math.sin(a) * 18 * this.ts }, 4);
      if (goal) this.goTo(goal, true);
    }
    this.follow(true);
    if (ch.intent.moveX || ch.intent.moveY) ch.intent.lookAngle = Math.atan2(ch.intent.moveY, ch.intent.moveX);
  }

  protected doHeal(): void {
    const ch = this.ch;
    const w = this.w;
    ch.stance = 'crouch';
    if (ch.action) return;
    if (!this.needsHeal() || this.stateTime > 25) {
      ch.stance = 'stand';
      this.setState(this.target?.alive ? 'combat' : this.prevState === 'combat' ? 'search' : 'patrol');
      return;
    }
    const b = anyBleeding(ch.health);
    const inv = allItems(ch.equipment);
    const pick = (pred: (k: string) => boolean) => inv.find((it) => {
      const m = items().get(it.id).med;
      return !!m && pred(m.kind);
    });
    const blacked = Object.values(ch.health.parts).some((p) => p.hp <= 0);
    const med =
      (b.heavy && (pick((k) => k === 'tourniquet') ?? inv.find((it) => items().get(it.id).med?.cures?.includes('heavyBleed')))) ||
      (b.light && (pick((k) => k === 'bandage') ?? inv.find((it) => items().get(it.id).med?.cures?.includes('lightBleed')))) ||
      // «чёрная» часть тела — хирургический набор, если есть
      (blacked ? pick((k) => k === 'surgery') : undefined) ||
      pick((k) => k === 'medkit') ||
      (hasEffect(ch.health, 'pain') ? pick((k) => k === 'painkiller') : undefined);
    if (!med || !useConsumable(w, ch, med)) {
      ch.stance = 'stand';
      this.setState(this.target?.alive ? 'combat' : 'patrol');
    }
  }

  /** Идти к ближайшей точке эвакуации и покинуть рейд. */
  protected doLeave(): void {
    const ch = this.ch;
    const w = this.w;
    // выходы только для группы игрока (подъём из тамбура бункера за гермодверью) ИИ не использует
    const exits = w.map.extracts.filter((x) => !(x.groups.length === 1 && x.groups[0] === String(w.map.props.playerSpawnGroup ?? '')));
    if (!exits.length) return;
    let best = exits[0];
    let bestD = Infinity;
    for (const ex of exits) {
      const d = dist(ch.x, ch.y, ex.rect.x + ex.rect.w / 2, ex.rect.y + ex.rect.h / 2);
      if (d < bestD) {
        bestD = d;
        best = ex;
      }
    }
    const r = best.rect;
    if (ch.x >= r.x && ch.y >= r.y && ch.x <= r.x + r.w && ch.y <= r.y + r.h) {
      w.removeCharacter(ch);
      return;
    }
    if (!this.path.length) this.goTo({ x: r.x + r.w / 2, y: r.y + r.h / 2 }, true);
    this.follow(false);
    if (ch.intent.moveX || ch.intent.moveY) ch.intent.lookAngle = Math.atan2(ch.intent.moveY, ch.intent.moveX);
  }

  protected tryStartLoot(): void {
    const ch = this.ch;
    const w = this.w;
    const body = w.bodies.find((b) => b.character !== ch && !b.character.tags.aiLooted && dist(b.x, b.y, ch.x, ch.y) < 14 * this.ts);
    if (!body) return;
    this.lootTarget = { x: body.x, y: body.y, bodyId: body.id };
    this.setState('loot');
  }

  protected doLoot(dt: number): void {
    const ch = this.ch;
    const w = this.w;
    if (!this.lootTarget) {
      this.tryStartLoot();
      if (!this.lootTarget) {
        this.setState('patrol');
        return;
      }
    }
    const lt = this.lootTarget as { x: number; y: number; bodyId?: string };
    if (dist(ch.x, ch.y, lt.x, lt.y) > this.ts * 1.2) {
      if (!this.path.length) this.goTo(lt, true);
      if (!this.path.length) {
        this.lootTarget = null;
        this.setState('patrol');
        return;
      }
      this.follow(false);
      return;
    }
    this.path = [];
    ch.stance = 'crouch';
    this.lootTimer += dt;
    if (Math.floor(this.lootTimer) !== Math.floor(this.lootTimer - dt)) w.sounds.emit('search', ch.x, ch.y, ch.id, w.time);
    if (this.lootTimer > 5) {
      this.lootTimer = 0;
      const body = w.bodies.find((b) => b.id === lt.bodyId);
      if (body) {
        body.character.tags.aiLooted = true;
        // Забираем один случайный предмет из сеток тела
        const refs = characterGrids(body.character.equipment);
        const all = refs.flatMap((r) => r.grid.items.map((p) => ({ p, r })));
        if (all.length) {
          const { p, r } = w.rng.pick(all);
          if (autoPlace(items(), characterGrids(ch.equipment), p.item)) {
            removeFromGrid(r.grid, p.item);
            ch.markInventoryChanged();
          }
        }
      }
      ch.stance = 'stand';
      this.lootTarget = null;
      this.setState('patrol');
    }
  }
}

export function createBrain(w: RaidWorld, ch: Character, profile: AiProfile, zone: PxRect, groupId: string): { update(dt: number): void } {
  return new AiBrain(w, ch, profile, zone, groupId);
}

/** Для тестов/отладки. */
export function aiDebugState(ch: Character): string {
  return String(ch.tags.aiState ?? '');
}

export function clampAngle(a: number): number {
  return normAngle(clamp(a, -Math.PI * 4, Math.PI * 4));
}
