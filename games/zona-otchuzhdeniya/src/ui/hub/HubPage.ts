/** Интерфейс вкладки хаба. Каждая вкладка рисует себя в переданный контейнер. */
export interface HubContext {
  /** Перерисовать шапку (деньги, уровень) и текущую вкладку. */
  refresh(): void;
  /** Переключить вкладку. */
  goto(tab: string): void;
  /** Запустить рейд (переход в сцену рейда). */
  startRaid(): void;
  toMainMenu(): void;
}

export interface HubPage {
  id: string;
  title: string;
  render(root: HTMLElement, ctx: HubContext): void;
  /** Вызывается при уходе со вкладки/из хаба. */
  dispose?(): void;
}
