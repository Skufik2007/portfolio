/**
 * Тактический отряд (переиспользуемый компонент; сейчас — Бен и его штурмовая группа).
 *
 * «Штаб» группы: фазы (патруль → тревога → бой → поиск; охота — когда свиты не осталось),
 * походный порядок по маршрутам из карты, обмен сведениями (с задержкой и погрешностью),
 * общая память боя (SquadMemory), выбор и ведение тактических приёмов (Tactics), приказы
 * бойцам. Мозги бойцов (SquadSoldierBrain) и командира (BenBrain) читают приказы и докладывают
 * сюда; сам штаб не видит и не слышит — только то, что сообщили бойцы (никаких «читов»).
 */
import { items } from '../../../config/GameData';
import { dist } from '../../../core/math';
import type { Rng } from '../../../core/Rng';
import { allItems } from '../../inventory/Equipment';
import type { Character } from '../../raid/Character';
import type { AttackInfo, RaidWorld } from '../../raid/RaidWorld';
import type { SoundEvent } from '../../perception/SoundSystem';
import type { BenConfig, SquadRole } from '../boss/BossConfig';
import type { Territory } from '../boss/Territory';
import type { Pathfinder } from '../Pathfinding';
import { AI_CFG } from '../AiConfig';
import { SquadMemory, type Vulnerability } from './SquadMemory';
import { chooseTactic, type TacticContext } from './TacticSelector';
import { VoiceController, voiceFile, type VoiceFile } from './VoiceLines';
import { altRoute, blastSafe, classifyArea, findSpot, type AreaInfo, type FriendLike, type Pt } from './SquadGeometry';
import { backblastIntensity } from '../../combat/Rockets';
import type { LauncherStats } from '../../inventory/Item';
import { createTactic, type Tactic, type TacticStatus } from './Tactics';

export type SquadPhase = 'patrol' | 'alert' | 'combat' | 'search' | 'hunt';

export type OrderKind = 'engage' | 'move' | 'hold' | 'suppress' | 'grenade' | 'rocket' | 'breach' | 'retreat' | 'search';

export type GrenadeKind = 'frag' | 'flash' | 'smoke';

export interface Order {
  kind: OrderKind;
  /** Куда идти / где стоять. */
  to?: Pt;
  /** Готовый маршрут (обход). */
  route?: Pt[];
  /** Куда целиться / по какой точке работать. */
  at?: Pt;
  /** Тихий шаг. */
  quiet?: boolean;
  /** Нарочно шумно (ложный штурм, ложный отход). */
  loud?: boolean;
  sprint?: boolean;
  crouch?: boolean;
  /** Не разговаривать. */
  silent?: boolean;
  grenade?: GrenadeKind;
  /** breach: пауза перед заходом (с). */
  delay?: number;
  /** search: точки прочёсывания. */
  points?: Pt[];
  issuedAt: number;
  until: number;
  status: 'running' | 'done' | 'failed';
  /** Какой приём выдал приказ (для отладки). */
  tactic: string;
}

export interface SquadMemberBrain {
  receiveIntel(target: Character, x: number, y: number): void;
}

interface PendingIntel {
  at: number;
  to: string;
  target: Character;
  x: number;
  y: number;
}

let squadSeq = 0;

export class TacticalSquad {
  readonly id: string;
  readonly memory: SquadMemory;
  readonly voice: VoiceController;
  commander: Character | null = null;
  readonly members: Character[] = [];
  readonly roles = new Map<string, SquadRole>();
  readonly brains = new Map<string, SquadMemberBrain>();
  phase: SquadPhase = 'patrol';
  /** Противник, с которым сейчас бой. */
  target: Character | null = null;
  benActivated = false;
  deadCount = 0;
  grenadeReadyAt = 0;
  rocketReadyAt = 0;
  /** Текущий приём. */
  active: { tactic: Tactic; startedAt: number; until: number } | null = null;
  nextDecisionAt = 0;
  /** Не разговаривать до (тихая пауза). */
  silentUntil = 0;
  /** Отладка: маршрут обхода, выходы и т.п. */
  readonly debug: { altRoute?: Pt[]; exits?: Pt[]; note?: string; command?: Pt | null } = {};
  private readonly orders = new Map<string, Order>();
  private pending: PendingIntel[] = [];
  // --- патруль
  private routeIdx = 0;
  private waypointIdx = 0;
  private readonly trail: Pt[] = [];
  pauseUntil = 0;
  private nextListenAt: number;
  // --- тревога и поиск
  /** Куда пошли проверять шум (отладка). */
  alertPoint: Pt | null = null;
  private alertUntil = 0;
  private searchUntil = 0;
  private searchRing = 0;
  /** Когда противник последний раз попал по кому-то из отряда. */
  lastHitByTargetAt = -99;
  private areaCache: { at: Pt; t: number; info: AreaInfo } | null = null;
  private coverRequests: Array<{ id: string; t: number }> = [];
  private contactVoiceAt = -99;
  private benOrderAt = -99;

  constructor(
    readonly w: RaidWorld,
    readonly cfg: BenConfig,
    readonly territory: Territory,
    readonly routes: Pt[][],
    readonly rng: Rng,
    readonly pathfinder: Pathfinder,
  ) {
    this.id = `${cfg.id}_${++squadSeq}`;
    this.memory = new SquadMemory(cfg.memory, w.grid.tileSize, cfg.tactics.campRadiusMeters);
    const file: VoiceFile = voiceFile(cfg.voice.file) ?? { language: cfg.voice.language, situations: {} };
    this.voice = new VoiceController(file, cfg.voice, cfg.voice.showTranslation);
    this.routeIdx = routes.length ? rng.int(0, routes.length - 1) : 0;
    this.nextListenAt = w.time + rng.range(...cfg.formation.listenEverySec);
    w.deathListeners.push((victim, info) => this.onDeath(victim, info));
  }

  get now(): number {
    return this.w.time;
  }

  get ts(): number {
    return this.w.grid.tileSize;
  }

  /** Сложность 0.5–1.5 (меткость, реакция, частота приёмов и гранат). */
  get difficulty(): number {
    return Math.max(0.5, Math.min(1.5, this.cfg.difficulty));
  }

  // ===================================================================== состав
  addMember(ch: Character, role: SquadRole, brain: SquadMemberBrain): void {
    this.members.push(ch);
    this.roles.set(ch.id, role);
    this.brains.set(ch.id, brain);
  }

  setCommander(ch: Character, brain: SquadMemberBrain): void {
    this.commander = ch;
    this.brains.set(ch.id, brain);
  }

  alive(): Character[] {
    return this.members.filter((m) => m.alive);
  }

  byRole(role: SquadRole): Character | null {
    return this.members.find((m) => m.alive && this.roles.get(m.id) === role) ?? null;
  }

  roleOf(id: string): SquadRole | 'commander' | null {
    if (this.commander?.id === id) return 'commander';
    return this.roles.get(id) ?? null;
  }

  isMember(ch: Character): boolean {
    return ch === this.commander || this.roles.has(ch.id);
  }

  /** Все свои (бойцы и командир) — для проверок безопасности. */
  friends(): FriendLike[] {
    const out: FriendLike[] = this.alive();
    if (this.commander?.alive) out.push(this.commander);
    return out;
  }

  centroid(): Pt {
    const a = this.alive();
    const pts = a.length ? a : this.commander?.alive ? [this.commander] : [];
    if (!pts.length) return { x: 0, y: 0 };
    return { x: pts.reduce((s, c) => s + c.x, 0) / pts.length, y: pts.reduce((s, c) => s + c.y, 0) / pts.length };
  }

  /** Точка противника (последняя известная). */
  targetPoint(): Pt | null {
    const lk = this.memory.lastKnown;
    return lk ? { x: lk.x, y: lk.y } : null;
  }

  // ===================================================================== приказы
  give(ch: Character, o: Omit<Order, 'issuedAt' | 'until' | 'status' | 'tactic'> & { until?: number; tactic?: string }): Order {
    const order: Order = { ...o, issuedAt: this.now, until: o.until ?? this.now + 20, status: 'running', tactic: o.tactic ?? this.active?.tactic.id ?? '' };
    this.orders.set(ch.id, order);
    return order;
  }

  clearOrder(id: string): void {
    this.orders.delete(id);
  }

  /** Действующий приказ бойцу (null — действовать по фазе). */
  orderFor(id: string): Order | null {
    const o = this.orders.get(id);
    if (!o) return null;
    if (o.status === 'running' && this.now > o.until) o.status = 'done';
    return o;
  }

  /** Боец доложил: приказ выполнен или сорван. */
  orderDone(id: string, ok: boolean): void {
    const o = this.orders.get(id);
    if (o && o.status === 'running') o.status = ok ? 'done' : 'failed';
  }

  /** Раздать «бой по обстановке» всем без приказа. */
  engageAll(): void {
    for (const m of this.alive()) this.give(m, { kind: 'engage', until: this.now + 60, tactic: 'engage' });
  }

  // ===================================================================== реплики
  /** Реплика ситуации от бойца (или командира). Тихая пауза глушит всё, кроме force. */
  say(ch: Character | null, situation: string, opts: { force?: boolean; chance?: number; quiet?: boolean } = {}): boolean {
    if (!ch || !ch.alive) return false;
    if (this.now < this.silentUntil && !opts.force) return false;
    return this.voice.say(this.w, ch, situation, { ...opts, speaker: ch === this.commander ? 'ben' : 'squad' });
  }

  /** Кто отдаёт команды: Бен, если жив, иначе первый живой боец. */
  leader(): Character | null {
    return this.commander?.alive ? this.commander : (this.alive()[0] ?? null);
  }

  // ===================================================================== сведения
  /** Боец увидел противника. */
  report(fromId: string, target: Character, x: number, y: number): void {
    const now = this.now;
    const first = this.phase === 'patrol' || this.phase === 'alert' || this.phase === 'search';
    this.target = target;
    this.memory.reportSeen(x, y, now, target.facing);
    // остальные узнают с задержкой и погрешностью
    const [a, b] = this.cfg.intel.delaySec;
    const err = this.cfg.intel.errorMeters * this.ts;
    for (const id of this.brains.keys()) {
      if (id === fromId || this.pending.some((p) => p.to === id && p.at > now)) continue;
      const ang = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(0, err);
      this.pending.push({ at: now + this.rng.range(a, b), to: id, target, x: x + Math.cos(ang) * r, y: y + Math.sin(ang) * r });
    }
    if (this.phase === 'hunt') return;
    if (first) this.onContact(fromId);
  }

  private onContact(fromId: string): void {
    this.phase = 'combat';
    this.endTactic('failed');
    this.orders.clear();
    const who = this.w.characterById(fromId);
    const now = this.now;
    if (now - this.contactVoiceAt > 12) {
      this.contactVoiceAt = now;
      this.say(who, 'contact', { force: true });
    }
    if (this.commander?.alive && this.commander.id !== fromId && now - this.benOrderAt > 50) {
      this.benOrderAt = now;
      this.say(this.commander, 'benOrder', { force: true });
    }
    this.engageAll();
    this.nextDecisionAt = this.now + this.rng.range(...this.cfg.tactics.decisionPauseSec) / this.difficulty;
  }

  /** Боец услышал звук враждебного источника (pos — оценка по слуху). */
  onHeard(from: Character, ev: SoundEvent, pos: Pt, src: Character): void {
    const now = this.now;
    const vuln = vulnerabilityOf(ev);
    if (vuln) {
      this.memory.noteVulnerability(vuln, pos.x, pos.y, now);
      this.memory.reportIndirect(pos.x, pos.y, now, 0.6);
    } else {
      const conf = ev.type === 'gunshot' || ev.type === 'rocket_launch' ? 0.6 : ev.type.startsWith('step') ? 0.45 : 0.35;
      this.memory.reportIndirect(pos.x, pos.y, now, conf);
    }
    if (!this.target) this.target = src;
    if (this.phase === 'patrol') this.startAlert(from, pos);
    else if (this.phase === 'search' || this.phase === 'alert') {
      // стрельба/явная уязвимость рядом — это уже бой
      if (ev.type === 'gunshot' || ev.type === 'explosion' || ev.type === 'rocket_launch' || vuln) {
        this.target = src;
        this.onContact(from.id);
      }
    } else if (this.phase === 'combat' && vuln && this.active?.tactic.id !== 'punishVulnerability') {
      // удар в момент уязвимости — немедленно
      this.nextDecisionAt = Math.min(this.nextDecisionAt, now);
      if (this.active && this.active.tactic.id !== 'rocketThroughCover') this.endTactic('done');
    }
  }

  /** Свой ранен: противник примерно там (по направлению выстрела). */
  onMemberHurt(ch: Character, info: AttackInfo, seesAttacker: boolean): void {
    const a = info.attacker;
    if (!a || this.isMember(a)) return;
    const now = this.now;
    this.target = a;
    this.lastHitByTargetAt = now;
    if (!seesAttacker) {
      const d = info.distance * this.rng.range(0.7, 1.2);
      this.memory.reportIndirect(ch.x + Math.cos(info.fromAngle) * d, ch.y + Math.sin(info.fromAngle) * d, now, 0.55);
    }
    if (this.phase !== 'combat' && this.phase !== 'hunt') this.onContact(ch.id);
  }

  /** Просьба прикрыть (перезарядка, лечение). */
  requestCover(id: string): void {
    this.coverRequests.push({ id, t: this.now });
  }

  private onDeath(victim: Character, info: AttackInfo): void {
    if (!this.isMember(victim)) return;
    const now = this.now;
    if (victim === this.commander) {
      this.say(this.alive()[0] ?? null, 'manDown', { force: true });
      return;
    }
    this.deadCount++;
    this.clearOrder(victim.id);
    // труп — приманка: к нему не подходим, пока позиция не зачищена
    this.memory.addDanger(victim.x, victim.y, 'corpse', now);
    // откуда пришла смерть: по направлению выстрела (без точного знания)
    const d = info.distance * this.rng.range(0.8, 1.2);
    const fx = victim.x + Math.cos(info.fromAngle) * d;
    const fy = victim.y + Math.sin(info.fromAngle) * d;
    if (info.attacker && !this.isMember(info.attacker)) {
      this.memory.addDanger(fx, fy, 'fire', now);
      this.memory.reportIndirect(fx, fy, now, 0.5);
      this.target = info.attacker;
    }
    const c = this.centroid();
    this.memory.noteLoss(Math.atan2(fy - c.y, fx - c.x), now);
    const near = this.alive().sort((a, b) => dist(a.x, a.y, victim.x, victim.y) - dist(b.x, b.y, victim.x, victim.y))[0] ?? null;
    this.say(near, 'manDown', { force: true });
    // приём сорван — меняем направление атаки
    if (this.active) this.endTactic('failed');
    this.nextDecisionAt = now + 1.2;
    if (this.phase !== 'combat' && this.phase !== 'hunt' && !this.alive().length) this.phase = 'combat';
  }

  // ===================================================================== кадр
  update(dt: number, alive: (id: string) => boolean): void {
    const now = this.now;
    this.memory.prune(now);
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      if (p.at > now) continue;
      this.pending.splice(i, 1);
      if (alive(p.to)) this.brains.get(p.to)?.receiveIntel(p.target, p.x, p.y);
    }
    // свита погибла — Бен «начинает делать дела»
    if (!this.benActivated && this.commander?.alive && this.deadCount > 0 && this.alive().length <= this.cfg.ben.activationThreshold) this.activateBen();
    if (this.target && !this.target.alive) this.target = null;
    switch (this.phase) {
      case 'patrol':
        this.updatePatrol();
        break;
      case 'alert':
        this.updateAlert();
        break;
      case 'combat':
        this.updateCombat(dt);
        break;
      case 'search':
        this.updateSearch();
        break;
      case 'hunt':
        break;
    }
    this.debug.note = this.active ? this.active.tactic.id : this.phase;
    for (const m of this.alive()) m.tags.tactic = this.orders.get(m.id)?.tactic || this.phase;
  }

  /**
   * Только для сцены ролика (dev): отряд «видит» цель и немедленно готовит залп из РПГ по её позиции
   * (в обычной игре приём выбирается сам по обстановке). true — приём запущен.
   */
  devRocketAt(target: Character): boolean {
    this.target = target;
    this.memory.reportSeen(target.x, target.y, this.now, target.facing);
    if (this.phase !== 'combat') {
      this.phase = 'combat';
      this.orders.clear();
    }
    if (this.active?.tactic.id === 'rocketThroughCover') return true;
    if (this.active) this.endTactic('failed');
    return this.startTactic(createTactic('rocketThroughCover'));
  }

  /** Только для сцены ролика (dev): отряд в бою с целью без приёма (бойцы наступают по обстановке). */
  devEngageNow(target: Character): void {
    this.target = target;
    this.memory.reportSeen(target.x, target.y, this.now, target.facing);
    this.phase = 'combat';
    this.orders.clear();
    this.engageAll();
  }

  activateBen(): void {
    this.benActivated = true;
    this.phase = 'hunt';
    this.endTactic('done');
    this.orders.clear();
    this.say(this.commander, 'benActivate', { force: true });
  }

  // ===================================================================== патруль
  /** Кто идёт первым: первый живой по походному порядку. */
  pointMan(): Character | null {
    for (const r of this.cfg.marchOrder) {
      const ch = r === 'commander' ? (this.commander?.alive ? this.commander : null) : this.byRole(r);
      if (ch) return ch;
    }
    return null;
  }

  /** Порядковый номер в колонне (0 — впереди). */
  marchIndex(id: string): number {
    let k = 0;
    for (const r of this.cfg.marchOrder) {
      const ch = r === 'commander' ? (this.commander?.alive ? this.commander : null) : this.byRole(r);
      if (!ch) continue;
      if (ch.id === id) return k;
      k++;
    }
    return -1;
  }

  currentWaypoint(): Pt | null {
    const route = this.routes[this.routeIdx];
    return route?.length ? route[this.waypointIdx % route.length] : null;
  }

  advanceWaypoint(): void {
    const route = this.routes[this.routeIdx];
    if (!route?.length) return;
    this.waypointIdx++;
    if (this.waypointIdx >= route.length) {
      this.waypointIdx = 0;
      if (this.routes.length > 1) this.routeIdx = (this.routeIdx + 1) % this.routes.length;
    }
  }

  /** Колонна стоит (проверка угла/двери, «слушаем», ждём отставших). */
  marchPaused(): boolean {
    return this.now < this.pauseUntil || this.laggards();
  }

  /** Остановить колонну (передний проверяет угол/дверь). */
  pauseMarch(sec: number): void {
    this.pauseUntil = Math.max(this.pauseUntil, this.now + sec);
  }

  private laggards(): boolean {
    const maxLag = this.cfg.formation.maxLagMeters * this.ts;
    for (const m of [...this.alive(), ...(this.commander?.alive ? [this.commander] : [])]) {
      const spot = this.formationSpot(m.id);
      if (spot && dist(m.x, m.y, spot.x, spot.y) > maxLag) return true;
    }
    return false;
  }

  /** Где держаться в колонне: на spacing×k позади переднего по его следу. null — стоять. */
  formationSpot(id: string): Pt | null {
    const k = this.marchIndex(id);
    if (k <= 0) return null;
    const want = k * this.cfg.formation.spacingMeters * this.ts;
    const pm = this.pointMan();
    if (!pm) return null;
    let acc = 0;
    let prev: Pt = { x: pm.x, y: pm.y };
    for (let i = this.trail.length - 1; i >= 0; i--) {
      const p = this.trail[i];
      const seg = dist(prev.x, prev.y, p.x, p.y);
      if (acc + seg >= want) {
        const t = (want - acc) / Math.max(1e-6, seg);
        return { x: prev.x + (p.x - prev.x) * t, y: prev.y + (p.y - prev.y) * t };
      }
      acc += seg;
      prev = p;
    }
    return this.trail.length ? this.trail[0] : null;
  }

  private updatePatrol(): void {
    const pm = this.pointMan();
    if (!pm) return;
    const last = this.trail[this.trail.length - 1];
    if (!last || dist(last.x, last.y, pm.x, pm.y) > this.ts * 0.5) {
      this.trail.push({ x: pm.x, y: pm.y });
      if (this.trail.length > 240) this.trail.shift();
    }
    // отряд временами замирает и слушает
    if (this.now >= this.nextListenAt) {
      this.nextListenAt = this.now + this.rng.range(...this.cfg.formation.listenEverySec);
      this.pauseMarch(this.rng.range(...this.cfg.formation.listenSec));
      if (this.rng.chance(0.3)) this.say(pm, 'idle', { quiet: true });
    }
  }

  // ===================================================================== тревога (услышали)
  private startAlert(from: Character, pos: Pt): void {
    this.phase = 'alert';
    this.alertPoint = pos;
    this.alertUntil = this.now + 25;
    this.orders.clear();
    this.say(from, 'suspicious', { chance: 0.8 });
    // проверяет ОДИН, второй прикрывает, остальные держат позиции — толпой на шум не идём
    const cands = this.alive().filter((m) => this.roles.get(m.id) === 'breacher' || this.roles.get(m.id) === 'assault');
    const pool = cands.length ? cands : this.alive();
    const checker = pool.sort((a, b) => dist(a.x, a.y, pos.x, pos.y) - dist(b.x, b.y, pos.x, pos.y))[0];
    if (!checker) return;
    this.give(checker, { kind: 'move', to: pos, at: pos, quiet: true, until: this.now + 22, tactic: 'check' });
    this.say(checker, 'check', { chance: 0.7 });
    const buddy = this.alive()
      .filter((m) => m !== checker)
      .sort((a, b) => dist(a.x, a.y, checker.x, checker.y) - dist(b.x, b.y, checker.x, checker.y))[0];
    if (buddy) {
      const spot = findSpot(this.w.grid, buddy, pos, 5, 14, { searchRadius: 6, needLos: true, allow: this.territory.filter(this.cfg.leashOverflowTiles), avoid: (x, y) => this.memory.isDangerous(x, y, this.now) });
      this.give(buddy, { kind: 'hold', to: spot ?? undefined, at: pos, crouch: true, until: this.now + 22, tactic: 'check' });
    }
    for (const m of this.alive()) if (m !== checker && m !== buddy) this.give(m, { kind: 'hold', at: pos, until: this.now + 22, tactic: 'check' });
  }

  private updateAlert(): void {
    const now = this.now;
    const checker = this.alive().find((m) => this.orders.get(m.id)?.tactic === 'check' && this.orders.get(m.id)?.kind === 'move');
    const co = checker ? this.orders.get(checker.id) : null;
    if (co && co.status !== 'running' && now < this.alertUntil - 3) {
      // дошёл и осмотрелся — чисто
      this.alertUntil = Math.min(this.alertUntil, now + 3);
    }
    if (now >= this.alertUntil || !checker) {
      if (checker) this.say(checker, 'sweep', { chance: 0.7 });
      this.phase = 'patrol';
      this.orders.clear();
      this.alertPoint = null;
    }
  }

  // ===================================================================== бой
  private updateCombat(dt: number): void {
    const now = this.now;
    if (!this.alive().length) return;
    const P = this.targetPoint();
    if (!P || this.memory.contactLost(now)) {
      this.startSearch();
      return;
    }
    // стрельба «с поводка»: противник за границей зоны — уходим с линии огня и ждём в засаде
    const outside = !this.territory.contains(P.x, P.y) && this.territory.tilesOutside(this.w.grid.toTile(P.x), this.w.grid.toTile(P.y)) > this.cfg.leashOverflowTiles;
    if (outside && now - this.lastHitByTargetAt < 10 && (!this.active || this.active.tactic.id !== 'leashAmbush')) {
      this.endTactic('done');
      this.startTactic(createTactic('leashAmbush'));
      return;
    }
    // прикрыть просящего (перезарядка, лечение)
    this.handleCoverRequests();
    if (this.active) {
      let st: TacticStatus = 'running';
      try {
        st = this.active.tactic.update(this, dt);
      } catch (e) {
        console.warn('Тактика упала', this.active.tactic.id, e);
        st = 'failed';
      }
      if (st !== 'running' || now > this.active.until) this.endTactic(st === 'running' ? 'done' : st);
      return;
    }
    if (now < this.nextDecisionAt) return;
    const ctx = this.tacticContext();
    const id = chooseTactic(ctx, this.cfg.tactics, this.memory.tacticHistory, this.rng);
    if (!id) {
      this.memory.recordTactic('engage');
      this.engageAll();
      this.nextDecisionAt = now + this.rng.range(...this.cfg.tactics.decisionPauseSec) * 2 / this.difficulty;
      return;
    }
    const t = createTactic(id);
    if (!this.startTactic(t)) {
      this.memory.recordTactic('engage');
      this.engageAll();
      this.nextDecisionAt = now + 1.5 / this.difficulty;
    }
  }

  startTactic(t: Tactic): boolean {
    const now = this.now;
    this.orders.clear();
    this.debug.altRoute = undefined;
    this.debug.exits = undefined;
    let ok = false;
    try {
      ok = t.start(this);
    } catch (e) {
      console.warn('Тактика не запустилась', t.id, e);
      ok = false;
    }
    if (!ok) {
      this.orders.clear();
      return false;
    }
    this.memory.recordTactic(t.id);
    const [a, b] = this.cfg.tactics.tacticDurationSec;
    this.active = { tactic: t, startedAt: now, until: now + Math.max(t.minDuration ?? 0, this.rng.range(a, b) * (t.durationMult ?? 1)) };
    // бойцы без приказа — бой по обстановке
    for (const m of this.alive()) if (!this.orders.has(m.id)) this.give(m, { kind: 'engage', until: this.active.until });
    return true;
  }

  endTactic(_status: TacticStatus): void {
    if (!this.active) return;
    this.active = null;
    this.silentUntil = 0;
    this.orders.clear();
    if (this.phase === 'combat') this.engageAll();
    this.nextDecisionAt = this.now + this.rng.range(...this.cfg.tactics.decisionPauseSec) / this.difficulty;
  }

  private handleCoverRequests(): void {
    const now = this.now;
    // тихая пауза: никто не шумит, прикрывающего огня нет — перезаряжаются молча
    if (now < this.silentUntil) {
      this.coverRequests.length = 0;
      return;
    }
    this.coverRequests = this.coverRequests.filter((r) => now - r.t < 1.5);
    const P = this.targetPoint();
    if (!P) return;
    for (const r of this.coverRequests.splice(0)) {
      const asker = this.w.characterById(r.id);
      if (!asker?.alive) continue;
      // прикрывает ближайший, у кого нет важного приказа
      const free = this.alive()
        .filter((m) => m !== asker)
        .filter((m) => {
          const o = this.orders.get(m.id);
          return !o || o.kind === 'engage' || o.kind === 'hold';
        })
        .sort((a, b) => dist(a.x, a.y, asker.x, asker.y) - dist(b.x, b.y, asker.x, asker.y))[0];
      if (!free) continue;
      this.give(free, { kind: 'suppress', at: P, until: now + 4, tactic: this.orders.get(free.id)?.tactic ?? 'cover' });
      this.say(free, 'cover', { chance: 0.5 });
    }
  }

  /** Ситуация для выбора приёма. */
  tacticContext(): TacticContext {
    const now = this.now;
    const alive = this.alive();
    const P = this.targetPoint();
    const c = this.centroid();
    const area = P ? this.area(P) : null;
    let frags = 0;
    let flashes = 0;
    let smokes = 0;
    for (const m of alive) {
      frags += this.countGrenades(m, 'frag');
      flashes += this.countGrenades(m, 'flash');
      smokes += this.countGrenades(m, 'smoke');
    }
    return {
      alive: alive.length,
      roles: new Set(alive.map((m) => this.roles.get(m.id) as SquadRole)),
      frags,
      flashes,
      smokes,
      rockets: this.rocketsLeft(),
      grenadeReady: now >= this.grenadeReadyAt,
      rocketReady: now >= this.rocketReadyAt,
      confidence: this.memory.confidence(now),
      campSec: this.memory.campSeconds(now),
      area: area?.area ?? 'unknown',
      exits: area?.exits.length ?? 0,
      vulnerable: this.memory.vulnerableNow(now, this.cfg.tactics.punishWindowSec),
      distMeters: P ? dist(c.x, c.y, P.x, P.y) / this.ts : 999,
      outsideZone: !!P && !this.territory.contains(P.x, P.y) && this.territory.tilesOutside(this.w.grid.toTile(P.x), this.w.grid.toTile(P.y)) > this.cfg.leashOverflowTiles,
      seen: now - this.memory.lastSeenAt < 1.5,
    };
  }

  /** Что вокруг противника (кэш: пересчёт, если точка сместилась или прошло 3 с). */
  area(P: Pt): AreaInfo {
    const c = this.areaCache;
    if (c && dist(c.at.x, c.at.y, P.x, P.y) < this.ts * 2 && this.now - c.t < 3) return c.info;
    const info = classifyArea(this.w.grid, P.x, P.y);
    this.areaCache = { at: { ...P }, t: this.now, info };
    return info;
  }

  // ===================================================================== поиск
  private startSearch(): void {
    if (this.phase === 'search') return;
    this.phase = 'search';
    this.endTactic('done');
    this.orders.clear();
    this.searchUntil = this.now + this.cfg.memory.searchTimeSec;
    this.searchRing = 0;
    this.say(this.leader(), 'lost', { chance: 0.6 });
    this.assignSearch();
  }

  /** Методичное прочёсывание: пара ищет от последней точки, остальные держат выходы. */
  private assignSearch(): void {
    const P = this.targetPoint() ?? this.centroid();
    const alive = this.alive();
    if (!alive.length) return;
    const g = this.w.grid;
    const ring = 3 + this.searchRing * 4;
    const pts: Pt[] = [P];
    const allow = this.territory.filter(this.cfg.leashOverflowTiles);
    for (let i = 0; i < 5; i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const tx = g.toTile(P.x + Math.cos(a) * ring * this.ts);
      const ty = g.toTile(P.y + Math.sin(a) * ring * this.ts);
      const spot = g.findWalkableIn(tx - 2, ty - 2, 5, 5, () => this.rng.next(), 20);
      if (spot && allow(spot.tx, spot.ty) && !this.memory.isDangerous(g.tileCenter(spot.tx), g.tileCenter(spot.ty), this.now)) pts.push({ x: g.tileCenter(spot.tx), y: g.tileCenter(spot.ty) });
    }
    pts.sort((a, b) => dist(a.x, a.y, P.x, P.y) - dist(b.x, b.y, P.x, P.y));
    // пара прочёсывает (второй — чуть позади), остальные держат выходы/подходы
    const order = [...alive].sort((a, b) => searchPriority(this.roles.get(a.id)) - searchPriority(this.roles.get(b.id)));
    const pair = order.slice(0, Math.min(2, order.length));
    // второй в паре идёт чуть в стороне — не толкаются и смотрят разные углы
    const offset = (p: Pt): Pt => {
      const a = this.rng.range(0, Math.PI * 2);
      const tx = g.toTile(p.x + Math.cos(a) * this.ts * 1.5);
      const ty = g.toTile(p.y + Math.sin(a) * this.ts * 1.5);
      return g.isSolid(tx, ty) ? p : { x: g.tileCenter(tx), y: g.tileCenter(ty) };
    };
    pair.forEach((m, i) => this.give(m, { kind: 'search', points: i === 0 ? pts : pts.map(offset), until: this.now + 40, tactic: 'search' }));
    const area = this.area(P);
    const holds = area.area === 'room' ? area.exits.map((e) => e.hold) : [];
    order.slice(pair.length).forEach((m, i) => {
      const at = holds[i] ?? findSpot(g, m, P, 5, 14, { searchRadius: 8, needLos: true, allow, avoid: (x, y) => this.memory.isDangerous(x, y, this.now) });
      this.give(m, { kind: 'hold', to: at ?? undefined, at: P, crouch: true, until: this.now + 40, tactic: 'search' });
    });
    if (pair[0]) this.say(pair[0], 'sweep', { chance: 0.5 });
  }

  private updateSearch(): void {
    const now = this.now;
    if (now >= this.searchUntil) {
      this.say(this.leader(), 'sweep', { chance: 0.6 });
      this.phase = 'patrol';
      this.orders.clear();
      this.target = null;
      return;
    }
    const pair = this.alive().filter((m) => this.orders.get(m.id)?.kind === 'search');
    if (!pair.length || pair.every((m) => this.orders.get(m.id)?.status !== 'running')) {
      this.searchRing++;
      this.assignSearch();
    }
  }

  // ===================================================================== помощь приёмам
  countGrenades(ch: Character, kind: GrenadeKind): number {
    let n = 0;
    for (const it of allItems(ch.equipment)) if (items().get(it.id).grenade?.kind === kind) n += it.count;
    return n;
  }

  /** Боец с гранатой нужного типа, ближайший к точке (в пределах броска и безопасно для своих). */
  grenadier(kind: GrenadeKind, at: Pt, exclude: Character[] = []): Character | null {
    const maxThrow = 18 * this.ts;
    return (
      this.alive()
        .filter((m) => !exclude.includes(m) && this.countGrenades(m, kind) > 0 && dist(m.x, m.y, at.x, at.y) < maxThrow + 6 * this.ts)
        .sort((a, b) => dist(a.x, a.y, at.x, at.y) - dist(b.x, b.y, at.x, at.y))[0] ?? null
    );
  }

  /** Сколько зарядов у живого гранатомётчика (с пусковым). */
  rocketsLeft(): number {
    const g = this.byRole('grenadier');
    if (!g) return 0;
    const launcher = g.equipment.slots.secondary ?? g.equipment.slots.primary;
    if (!launcher || !items().get(launcher.id).weapon?.launcher) return 0;
    let n = launcher.chamber ? 1 : 0;
    for (const it of allItems(g.equipment)) if (items().get(it.id).ammo?.rocket) n += it.count;
    return n;
  }

  markGrenadeUsed(): void {
    this.grenadeReadyAt = this.now + this.cfg.tactics.grenadeCooldownSec / this.difficulty;
  }

  markRocketUsed(): void {
    this.rocketReadyAt = this.now + this.cfg.tactics.rocketCooldownSec / this.difficulty;
  }

  /**
   * Гранатомётчик готовится к выстрелу, а кто-то из своих стоит позади в конусе реактивной струи:
   * тот отходит в сторону (боец — коротким приказом, командир — сам, по метке stepAside).
   */
  clearBackblast(shooter: Character, bb: LauncherStats['backblast']): void {
    const g = this.w.grid;
    const ts = this.ts;
    for (const f of [...this.alive(), ...(this.commander?.alive ? [this.commander] : [])]) {
      if (f === shooter || backblastIntensity(shooter.x, shooter.y, shooter.facing, f.x, f.y, bb, ts) <= 0) continue;
      // вбок от оси струи
      const axis = shooter.facing + Math.PI;
      const cross = Math.cos(axis) * (f.y - shooter.y) - Math.sin(axis) * (f.x - shooter.x);
      const side = axis + (cross >= 0 ? Math.PI / 2 : -Math.PI / 2);
      const want = { x: f.x + Math.cos(side) * ts * 2.8, y: f.y + Math.sin(side) * ts * 2.8 };
      const s = g.findWalkableIn(g.toTile(want.x) - 1, g.toTile(want.y) - 1, 3, 3, () => this.rng.next(), 12);
      const to = s ? { x: g.tileCenter(s.tx), y: g.tileCenter(s.ty) } : want;
      if (f === this.commander) f.tags.stepAside = { x: to.x, y: to.y, until: this.now + 3 };
      else {
        const prev = this.orders.get(f.id);
        this.give(f, { kind: 'move', to, at: prev?.at, sprint: true, until: this.now + 3, tactic: prev?.tactic ?? 'backblast' });
      }
    }
  }

  /** Безопасна ли точка разрыва для своих. */
  blastSafeAt(at: Pt, radiusMeters: number): boolean {
    return blastSafe(at, (radiusMeters + 1) * this.ts, this.friends());
  }

  /** Фильтр клеток зоны для бойцов (поводок с допуском). */
  allow(): (tx: number, ty: number) => boolean {
    return this.territory.filter(this.cfg.leashOverflowTiles);
  }

  /**
   * Командная позиция Бена: в commandPositionRange от противника, без прямой видимости с его
   * позиции, позади отряда (по ту сторону от центра группы), внутри зоны. null — не нашлось.
   */
  commandSpot(from: Character): Pt | null {
    const P = this.targetPoint();
    if (!P) return null;
    const c = this.centroid();
    const [minD, maxD] = this.cfg.ben.commandPositionRange;
    const hasSquad = this.alive().length > 0;
    const behind = (x: number, y: number): boolean => {
      if (!hasSquad) return true;
      const ax = x - P.x;
      const ay = y - P.y;
      const bx = c.x - P.x;
      const by = c.y - P.y;
      const la = Math.hypot(ax, ay);
      const lb = Math.hypot(bx, by);
      if (lb < 1 || la < 1) return true;
      return (ax * bx + ay * by) / (la * lb) > 0.35 && la > lb;
    };
    const allow = this.territory.filter(0);
    const danger = (x: number, y: number) => this.memory.isDangerous(x, y, this.now);
    let spot = findSpot(this.w.grid, from, P, minD, maxD, { searchRadius: 16, needLos: false, allow, avoid: (x, y) => danger(x, y) || !behind(x, y) });
    if (!spot) spot = findSpot(this.w.grid, from, P, minD * 0.6, maxD * 1.2, { searchRadius: 12, needLos: false, allow, avoid: danger });
    // укрыться негде (открытая площадка) — хотя бы держаться за отрядом на той же дистанции
    if (!spot) spot = findSpot(this.w.grid, from, P, minD, maxD, { searchRadius: 16, needLos: null, allow, avoid: (x, y) => danger(x, y) || !behind(x, y) });
    this.debug.command = spot;
    return spot;
  }

  /** Перегруппировка по команде Бена (противник зашёл во фланг). */
  startRegroup(): boolean {
    if (this.phase !== 'combat' || !this.alive().length) return false;
    if (this.active?.tactic.id === 'regroup') return false;
    this.endTactic('done');
    return this.startTactic(createTactic('regroup'));
  }

  /**
   * Позиция для работы по точке (видимость, дистанция) рядом с бойцом. losBlocks — что перекрывает
   * линию (для броска гранаты — всё твёрдое, в том числе стекло и сетка).
   */
  firingSpot(ch: Character, at: Pt, minD: number, maxD: number, taken: Pt[] = [], searchRadius = 9, losBlocks?: (tx: number, ty: number) => boolean): Pt | null {
    return findSpot(this.w.grid, ch, at, minD, maxD, { searchRadius, needLos: true, losBlocks, allow: this.allow(), avoid: (x, y) => this.memory.isDangerous(x, y, this.now), taken });
  }

  /** Укрытая точка (без прямой видимости на угрозу) рядом с бойцом. */
  /** Укрыться негде — отойти подальше от противника (на minD–maxD клеток), лучше к стене. */
  awaySpot(ch: Character | Pt, threat: Pt, minD: number, maxD: number, searchRadius = 12): Pt | null {
    return findSpot(this.w.grid, ch, threat, minD, maxD, { searchRadius, needLos: null, allow: this.allow(), avoid: (x, y) => this.memory.isDangerous(x, y, this.now) });
  }

  hiddenSpot(ch: Character | Pt, threat: Pt, minD: number, maxD: number, searchRadius = 8, taken: Pt[] = []): Pt | null {
    return findSpot(this.w.grid, ch, threat, minD, maxD, { searchRadius, needLos: false, allow: this.allow(), avoid: (x, y) => this.memory.isDangerous(x, y, this.now), taken });
  }

  /** Обходной (не кратчайший) маршрут бойца к точке. Направления недавних потерь избегаются. */
  altRouteFor(ch: Character, to: Pt): Pt[] | null {
    const pf = AI_CFG.pathfinding;
    const extra = this.memory.pathCost(this.now) ?? undefined;
    const r = altRoute(this.pathfinder, this.w.grid, ch, to, { doorCost: pf.doorCost, bushCost: pf.bushCost, maxNodes: pf.maxNodesPerSearch, allow: this.allow(), extraCost: extra });
    if (!r) return null;
    // не заходить с той стороны, где только что потеряли своих
    const losses = this.memory.lossAngles(this.now);
    if (losses.length && r.path.length > 2) {
      const pre = r.path[Math.max(0, r.path.length - 3)];
      const approach = Math.atan2(pre.y - to.y, pre.x - to.x);
      if (losses.some((a) => Math.abs(Math.atan2(Math.sin(approach - a - Math.PI), Math.cos(approach - a - Math.PI))) < 0.6)) return null;
    }
    this.debug.altRoute = r.path;
    return r.path;
  }
}

function searchPriority(role: SquadRole | undefined): number {
  return role === 'breacher' ? 0 : role === 'assault' ? 1 : role === 'support' ? 2 : 3;
}

/** Звук выдаёт уязвимость противника (перезаряжается, лечится, обыскивает, копается в инвентаре). */
export function vulnerabilityOf(ev: SoundEvent): Vulnerability | null {
  if (ev.type === 'reload') return 'reload';
  if (ev.type === 'meds') return 'heal';
  if (ev.type === 'search') return ev.tag === 'inventory' ? 'inventory' : 'search';
  return null;
}
