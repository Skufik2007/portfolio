/**
 * Общая «память боя» отряда — только в рамках рейда: последняя известная позиция противника
 * с достоверностью (со временем падает), как долго он сидит на одном месте, опасные точки
 * (где погиб свой, откуда стрелял противник, трупы своих — «приманка»), направления потерь,
 * услышанные «уязвимости» противника (перезарядка, лечение, обыск, инвентарь) и история приёмов.
 * Логика без движка — проверяется юнит-тестами.
 */
import type { SquadMemoryConfig } from '../boss/BossConfig';

export interface KnownPos {
  x: number;
  y: number;
  /** Когда получены сведения. */
  t: number;
  /** Достоверность в момент получения (1 — видели сами). */
  confidence: number;
}

export type DangerReason = 'death' | 'fire' | 'corpse';

export interface DangerZone {
  x: number;
  y: number;
  r: number;
  until: number;
  reason: DangerReason;
}

export type Vulnerability = 'reload' | 'heal' | 'search' | 'inventory';

export class SquadMemory {
  lastKnown: KnownPos | null = null;
  /** Когда противника последний раз видели своими глазами. */
  lastSeenAt = -99;
  /** Куда смотрел противник, когда его видели (для обхода «со спины»). */
  lastSeenFacing: number | null = null;
  private campAnchor: { x: number; y: number } | null = null;
  private campSince = 0;
  readonly dangers: DangerZone[] = [];
  /** Приёмы по порядку (последний — в конце). Не только TacticId: «engage» — бой без приёма. */
  readonly tacticHistory: string[] = [];
  readonly losses: Array<{ angle: number; t: number }> = [];
  vulnerable: { x: number; y: number; t: number; kind: Vulnerability } | null = null;

  constructor(
    private readonly cfg: SquadMemoryConfig,
    private readonly tileSize: number,
    private readonly campRadiusMeters: number,
  ) {}

  /** Противника видели своими глазами. */
  reportSeen(x: number, y: number, now: number, facing: number | null = null): void {
    this.lastSeenAt = now;
    this.lastSeenFacing = facing;
    this.lastKnown = { x, y, t: now, confidence: 1 };
    this.updateCamp(x, y, now);
  }

  /**
   * Косвенные сведения (услышали, сообщили свои): принимаются, если они свежее и не хуже
   * по достоверности нынешних (с учётом падения достоверности со временем).
   */
  reportIndirect(x: number, y: number, now: number, confidence: number): void {
    if (this.lastKnown && this.confidence(now) > confidence + 0.05) return;
    this.lastKnown = { x, y, t: now, confidence };
    this.updateCamp(x, y, now);
  }

  private updateCamp(x: number, y: number, now: number): void {
    const r = this.campRadiusMeters * this.tileSize;
    if (!this.campAnchor || Math.hypot(x - this.campAnchor.x, y - this.campAnchor.y) > r) {
      this.campAnchor = { x, y };
      this.campSince = now;
    }
  }

  /** Сколько секунд противник держится у одной точки (0 — нет сведений или сведения устарели). */
  campSeconds(now: number): number {
    if (!this.campAnchor || !this.lastKnown || now - this.lastKnown.t > 15) return 0;
    return now - this.campSince;
  }

  /** Достоверность последней известной позиции сейчас. */
  confidence(now: number): number {
    if (!this.lastKnown) return 0;
    return Math.max(0, this.lastKnown.confidence - this.cfg.confidenceDecayPerSec * (now - this.lastKnown.t));
  }

  /** Сведений нет дольше lostContactSec — контакт потерян. */
  contactLost(now: number): boolean {
    return !this.lastKnown || now - this.lastKnown.t > this.cfg.lostContactSec;
  }

  // ------------------------------------------------------------ опасные точки
  addDanger(x: number, y: number, reason: DangerReason, now: number, ttlSec?: number): void {
    const r = this.cfg.dangerRadiusMeters * this.tileSize;
    const until = now + (ttlSec ?? (reason === 'corpse' ? this.cfg.corpseClearSec : this.cfg.dangerTtlSec));
    const near = this.dangers.find((d) => d.reason === reason && Math.hypot(d.x - x, d.y - y) < r);
    if (near) {
      near.until = Math.max(near.until, until);
      return;
    }
    this.dangers.push({ x, y, r, until, reason });
  }

  isDangerous(x: number, y: number, now: number): boolean {
    return this.dangers.some((d) => d.until > now && Math.hypot(d.x - x, d.y - y) < d.r);
  }

  /** Доп. стоимость клетки для поиска пути: опасные места обходим. */
  pathCost(now: number): ((tx: number, ty: number) => number) | null {
    const live = this.dangers.filter((d) => d.until > now);
    if (!live.length) return null;
    const ts = this.tileSize;
    const cost = this.cfg.dangerPathCost;
    return (tx, ty) => {
      const x = (tx + 0.5) * ts;
      const y = (ty + 0.5) * ts;
      for (const d of live) if (Math.hypot(d.x - x, d.y - y) < d.r) return cost;
      return 0;
    };
  }

  prune(now: number): void {
    for (let i = this.dangers.length - 1; i >= 0; i--) if (this.dangers[i].until <= now) this.dangers.splice(i, 1);
    for (let i = this.losses.length - 1; i >= 0; i--) if (now - this.losses[i].t > 120) this.losses.splice(i, 1);
  }

  // ------------------------------------------------------------ потери и приёмы
  /** Погиб свой: направление (от отряда к противнику), откуда пришла беда. */
  noteLoss(angle: number, now: number): void {
    this.losses.push({ angle, t: now });
  }

  /** Направления недавних потерь — туда больше не лезем. */
  lossAngles(now: number, windowSec = 90): number[] {
    return this.losses.filter((l) => now - l.t <= windowSec).map((l) => l.angle);
  }

  recordTactic(id: string): void {
    this.tacticHistory.push(id);
    if (this.tacticHistory.length > 12) this.tacticHistory.shift();
  }

  lastTactics(n: number): string[] {
    return n <= 0 ? [] : this.tacticHistory.slice(-n);
  }

  // ------------------------------------------------------------ уязвимость противника
  noteVulnerability(kind: Vulnerability, x: number, y: number, now: number): void {
    this.vulnerable = { x, y, t: now, kind };
  }

  vulnerableNow(now: number, windowSec: number): boolean {
    return !!this.vulnerable && now - this.vulnerable.t <= windowSec;
  }
}
