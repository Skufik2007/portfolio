/**
 * Общая пауза по нескольким причинам: платформа (game_api_pause), реклама, скрытая вкладка.
 * Игра стоит, пока активна хотя бы одна причина; возобновляется, когда сняты все.
 * Состояние до паузы не хранится: игровая логика сама не меняется, останавливается только цикл и звук.
 */
export type PauseReason = 'platform' | 'ad' | 'hidden';

export class PauseGate {
  private readonly reasons = new Set<PauseReason>();

  constructor(private readonly onChange: (paused: boolean) => void) {}

  get paused(): boolean {
    return this.reasons.size > 0;
  }

  add(reason: PauseReason): void {
    const was = this.paused;
    this.reasons.add(reason);
    if (!was) this.onChange(true);
  }

  remove(reason: PauseReason): void {
    if (!this.reasons.delete(reason)) return;
    if (!this.paused) this.onChange(false);
  }
}
