/**
 * «Штаб» группы босса: общая территория (поводок), слот укрытия за щитом, обмен информацией
 * о противнике (с задержкой и погрешностью), приказы босса и роли охраны (фланг/прикрытие).
 * Мозги босса и охраны читают и пишут сюда; сам штаб решений о движении не принимает.
 */
import type { Rng } from '../../../core/Rng';
import type { Character } from '../../raid/Character';
import type { BossConfig } from './BossConfig';
import { CoverSlot } from './CoverSlot';
import type { Territory } from './Territory';

export interface Pt {
  x: number;
  y: number;
}

export interface SquadMember {
  /** Сообщение от своих: противник примерно там. */
  receiveIntel(target: Character, x: number, y: number): void;
}

export type GuardRole = 'flank' | 'cover';

interface PendingIntel {
  at: number;
  to: string;
  target: Character;
  x: number;
  y: number;
}

export class BossSquad {
  readonly slot: CoverSlot;
  boss: Character | null = null;
  readonly guards: Character[] = [];
  readonly members = new Map<string, SquadMember>();
  readonly roles = new Map<string, GuardRole>();
  /** Приказ боссу охраннику: проверить точку. */
  order: { guardId: string; x: number; y: number; until: number } | null = null;
  /** Когда погиб босс (охрана звереет). */
  bossDeadAt: number | null = null;
  private pending: PendingIntel[] = [];
  private roleTimer = 0;

  constructor(
    readonly id: string,
    readonly cfg: BossConfig,
    readonly territory: Territory,
    readonly patrol: Pt[],
    readonly stronghold: (Pt & { facingDeg: number | null }) | null,
    private readonly rng: Rng,
    private readonly tileSize: number,
  ) {
    this.slot = new CoverSlot(cfg.coverSlot);
  }

  aliveGuards(): Character[] {
    return this.guards.filter((g) => g.alive);
  }

  /** Боец увидел противника — остальные узнают с задержкой и погрешностью. */
  report(fromId: string, target: Character, x: number, y: number, now: number): void {
    const [a, b] = this.cfg.intel.delaySec;
    const err = this.cfg.intel.errorMeters * this.tileSize;
    for (const id of this.members.keys()) {
      if (id === fromId || this.pending.some((p) => p.to === id && p.at > now)) continue;
      const ang = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(0, err);
      this.pending.push({ at: now + this.rng.range(a, b), to: id, target, x: x + Math.cos(ang) * r, y: y + Math.sin(ang) * r });
    }
  }

  update(dt: number, now: number, alive: (id: string) => boolean): void {
    // слот: выгнать пересидевших и погибших
    this.slot.update(now, alive);
    // доставка сведений
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      if (p.at > now) continue;
      this.pending.splice(i, 1);
      if (alive(p.to)) this.members.get(p.to)?.receiveIntel(p.target, p.x, p.y);
    }
    // гибель босса
    if (this.boss && !this.boss.alive && this.bossDeadAt === null) this.bossDeadAt = now;
    // роли охраны: один обходит, другой прикрывает; периодически меняются
    this.roleTimer -= dt;
    const guards = this.aliveGuards();
    if (this.roleTimer <= 0 || guards.some((g) => !this.roles.has(g.id))) {
      this.roleTimer = this.rng.range(10, 16);
      // охрана Директора не расходится: оба прикрывают (за щитом или в строю вплотную)
      for (const g of guards) this.roles.set(g.id, 'cover');
    }
    if (this.order && (this.order.until < now || !alive(this.order.guardId))) this.order = null;
  }

  role(id: string): GuardRole {
    return this.roles.get(id) ?? 'cover';
  }

  /** Позиция относительно босса: back — назад по взгляду, side — вправо (в клетках). */
  offsetFromBoss(back: number, side: number): Pt | null {
    const b = this.boss;
    if (!b) return null;
    const ts = this.tileSize;
    const f = b.facing;
    return {
      x: b.x - Math.cos(f) * back * ts + Math.cos(f + Math.PI / 2) * side * ts,
      y: b.y - Math.sin(f) * back * ts + Math.sin(f + Math.PI / 2) * side * ts,
    };
  }
}
