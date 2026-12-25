/**
 * «Слот укрытия» за щитом — переиспользуемый компонент. За спиной носителя щита одновременно
 * стоит не больше maxOccupants бойцов. Слот занимают не дольше maxSec; после выхода — личный
 * кулдаун cooldownSec, прежде чем занять снова. Логика без движка (тестируется отдельно).
 */
export interface CoverSlotConfig {
  maxOccupants: number;
  maxSec: number;
  cooldownSec: number;
}

export class CoverSlot {
  private readonly occupants = new Map<string, number>();
  private readonly cooldownUntil = new Map<string, number>();

  constructor(private readonly cfg: CoverSlotConfig) {}

  /** Кто сейчас в слоте. */
  get ids(): string[] {
    return [...this.occupants.keys()];
  }

  has(id: string): boolean {
    return this.occupants.has(id);
  }

  /** Можно ли сейчас занять слот (есть место и прошёл личный кулдаун). */
  canEnter(id: string, now: number): boolean {
    if (this.occupants.has(id)) return true;
    if (this.occupants.size >= this.cfg.maxOccupants) return false;
    return now >= (this.cooldownUntil.get(id) ?? -Infinity);
  }

  tryEnter(id: string, now: number): boolean {
    if (this.occupants.has(id)) return true;
    if (!this.canEnter(id, now)) return false;
    this.occupants.set(id, now);
    return true;
  }

  /** Сколько ещё можно оставаться в слоте (с). */
  timeLeft(id: string, now: number): number {
    const since = this.occupants.get(id);
    return since === undefined ? 0 : Math.max(0, this.cfg.maxSec - (now - since));
  }

  /** Сколько ждать до повторного входа (с). */
  cooldownLeft(id: string, now: number): number {
    return Math.max(0, (this.cooldownUntil.get(id) ?? -Infinity) - now);
  }

  leave(id: string, now: number): void {
    if (!this.occupants.delete(id)) return;
    this.cooldownUntil.set(id, now + this.cfg.cooldownSec);
  }

  /** Выгнать из слота тех, кто пересидел maxSec (или погиб — alive(id) = false). */
  update(now: number, alive: (id: string) => boolean = () => true): string[] {
    const out: string[] = [];
    for (const [id, since] of this.occupants) {
      if (!alive(id)) {
        this.occupants.delete(id);
        continue;
      }
      if (now - since >= this.cfg.maxSec) {
        this.leave(id, now);
        out.push(id);
      }
    }
    return out;
  }
}
