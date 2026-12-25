/**
 * Правила показа полноэкранной рекламы между рейдами (чистая логика, без SDK).
 * Реклама — только после действия игрока (кнопка на экране итогов), не по таймеру и не чаще
 * одного раза за рейд; свой минимальный интервал между нашими запросами — поверх лимита платформы.
 */
export const FULLSCREEN_MIN_INTERVAL_MS = 3 * 60 * 1000;

export class AdPolicy {
  private lastRequestAt = Number.NEGATIVE_INFINITY;
  private lastKey: unknown = undefined;

  constructor(private readonly minIntervalMs = FULLSCREEN_MIN_INTERVAL_MS) {}

  /**
   * Можно ли сейчас запросить рекламу. Если да — запрос засчитывается (даже если платформа
   * потом откажет). key — идентификатор рейда: на один рейд один показ.
   */
  tryAcquire(nowMs: number, key?: unknown): boolean {
    if (key !== undefined && key === this.lastKey) return false;
    if (nowMs - this.lastRequestAt < this.minIntervalMs) return false;
    this.lastRequestAt = nowMs;
    if (key !== undefined) this.lastKey = key;
    return true;
  }

  /** Сколько мс осталось до следующей возможной рекламы (0 — можно). */
  waitMs(nowMs: number): number {
    return Math.max(0, this.minIntervalMs - (nowMs - this.lastRequestAt));
  }
}
