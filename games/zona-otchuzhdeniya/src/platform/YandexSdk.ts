/**
 * Тонкая обёртка над Yandex Games SDK v2. Без SDK (локальный запуск, обычный хостинг) все методы
 * безопасно ничего не делают: init() даёт false, реклама — false, данные — null, язык — «ru».
 *
 * Документация: https://yandex.ru/dev/games/doc/ru/sdk/sdk-about
 *  - YaGames.init() → ysdk; ysdk.environment.i18n.lang; ysdk.features.LoadingAPI.ready();
 *  - ysdk.features.GameplayAPI.start()/stop(); ysdk.on('game_api_pause'|'game_api_resume', cb);
 *  - ysdk.adv.showFullscreenAdv({ callbacks }), ysdk.adv.showRewardedVideo({ callbacks });
 *  - ysdk.getPlayer() → player.getData(keys?)/setData(obj, flush) (до 200 КБ на игрока).
 */

/** Нужные нам части объекта SDK. */
export interface YaPlayer {
  getData(keys?: string[]): Promise<Record<string, unknown>>;
  setData(data: Record<string, unknown>, flush?: boolean): Promise<void>;
}

interface AdCallbacks {
  onOpen?: () => void;
  onRewarded?: () => void;
  onClose?: (wasShown: boolean) => void;
  onError?: (error: unknown) => void;
}

export interface YaSdk {
  environment?: { i18n?: { lang?: string } };
  features?: {
    LoadingAPI?: { ready(): void };
    GameplayAPI?: { start(): void; stop(): void };
  };
  adv: {
    showFullscreenAdv(opts: { callbacks: AdCallbacks }): void;
    showRewardedVideo(opts: { callbacks: AdCallbacks }): void;
  };
  getPlayer(opts?: { signed?: boolean }): Promise<YaPlayer>;
  on(event: string, cb: () => void): void;
  off(event: string, cb: () => void): void;
}

export interface SdkHost {
  YaGames?: { init(opts?: { signed?: boolean }): Promise<YaSdk> };
}

/** Почему игру нужно остановить: показ нашей рекламы или событие платформы (чужая реклама, свёрнутое окно). */
export type PauseReason = 'ad' | 'platform';
type PauseListener = (reason: PauseReason) => void;

const DEFAULT_LANG = 'ru';
/** Если реклама не открылась и не сообщила об ошибке за это время — считаем, что её нет. */
const AD_OPEN_TIMEOUT_MS = 10_000;

const withTimeout = <T>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    p.then(
      (v) => (clearTimeout(timer), resolve(v)),
      () => (clearTimeout(timer), resolve(fallback)),
    );
  });

export class YandexSdk {
  private sdk: YaSdk | null = null;
  private initPromise: Promise<boolean> | null = null;
  private playerPromise: Promise<YaPlayer | null> | null = null;
  private readyDone = false;
  private gameplay = false;
  private adShowing = false;
  private readonly onPauseListeners: PauseListener[] = [];
  private readonly onResumeListeners: PauseListener[] = [];

  constructor(private readonly host: SdkHost = typeof window === 'undefined' ? {} : (window as unknown as SdkHost)) {}

  /** SDK подключён и инициализирован. */
  get available(): boolean {
    return this.sdk !== null;
  }

  /** Инициализация (один раз). Не подвисает: без SDK — сразу false, с SDK — не дольше timeoutMs. */
  init(timeoutMs = 5000): Promise<boolean> {
    this.initPromise ??= this.doInit(timeoutMs);
    return this.initPromise;
  }

  private async doInit(timeoutMs: number): Promise<boolean> {
    const ya = this.host.YaGames;
    if (!ya) return false;
    const sdk = await withTimeout<YaSdk | null>(ya.init(), timeoutMs, null);
    if (!sdk) return false;
    this.sdk = sdk;
    // Чужая полноэкранная реклама (в том числе на старте), покупки, сворачивание окна — всё приходит этими событиями
    sdk.on('game_api_pause', () => this.emit(this.onPauseListeners, 'platform'));
    sdk.on('game_api_resume', () => this.emit(this.onResumeListeners, 'platform'));
    return true;
  }

  /** Язык интерфейса платформы (ISO 639-1); без SDK — «ru». Игра пока только на русском — см. i18n.setLocale. */
  lang(): string {
    const l = this.sdk?.environment?.i18n?.lang;
    return typeof l === 'string' && l.length >= 2 ? l.slice(0, 2).toLowerCase() : DEFAULT_LANG;
  }

  /** Игра загрузилась и готова к взаимодействию: сообщить платформе (один раз). */
  gameReady(): void {
    if (this.readyDone) return;
    this.readyDone = true;
    this.safe(() => this.sdk?.features?.LoadingAPI?.ready());
  }

  /** Начало/возобновление игрового процесса (рейд идёт). Повторные вызовы игнорируются. */
  gameplayStart(): void {
    if (this.gameplay) return;
    this.gameplay = true;
    this.safe(() => this.sdk?.features?.GameplayAPI?.start());
  }

  /** Конец или остановка игрового процесса (итоги, меню паузы). */
  gameplayStop(): void {
    if (!this.gameplay) return;
    this.gameplay = false;
    this.safe(() => this.sdk?.features?.GameplayAPI?.stop());
  }

  /** Подписка на game_api_pause и на начало нашей рекламы. Возвращает отписку. */
  onPause(cb: PauseListener): () => void {
    return this.subscribe(this.onPauseListeners, cb);
  }

  /** Подписка на game_api_resume и на конец нашей рекламы. */
  onResume(cb: PauseListener): () => void {
    return this.subscribe(this.onResumeListeners, cb);
  }

  /** Полноэкранная реклама. true — показана и закрыта; false — не показана или SDK нет. На время показа игра на паузе. */
  showFullscreen(): Promise<boolean> {
    return this.showAd((callbacks) => this.sdk?.adv.showFullscreenAdv({ callbacks }), false);
  }

  /** Реклама с вознаграждением. true — просмотр засчитан (награду выдавать), иначе false. */
  showRewarded(): Promise<boolean> {
    return this.showAd((callbacks) => this.sdk?.adv.showRewardedVideo({ callbacks }), true);
  }

  private showAd(call: (cb: AdCallbacks) => void, rewarded: boolean): Promise<boolean> {
    if (!this.sdk || this.adShowing) return Promise.resolve(false);
    this.adShowing = true;
    return new Promise<boolean>((resolve) => {
      let opened = false;
      let granted = false;
      let done = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (result: boolean) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        this.adShowing = false;
        if (opened) this.emit(this.onResumeListeners, 'ad');
        resolve(result);
      };
      timer = setTimeout(() => finish(false), AD_OPEN_TIMEOUT_MS);
      const callbacks: AdCallbacks = {
        onOpen: () => {
          opened = true;
          clearTimeout(timer);
          this.emit(this.onPauseListeners, 'ad');
        },
        onRewarded: () => {
          granted = true;
        },
        // Для обычной рекламы результат — wasShown; для rewarded — засчитан ли просмотр
        onClose: (wasShown) => finish(rewarded ? granted : !!wasShown),
        onError: () => finish(false),
      };
      try {
        call(callbacks);
      } catch {
        finish(false);
      }
    });
  }

  /** Облачные данные игрока; null — SDK нет, игрок недоступен или запрос не удался. */
  async loadData(timeoutMs = 4000): Promise<Record<string, unknown> | null> {
    const player = await this.player();
    if (!player) return null;
    return withTimeout<Record<string, unknown> | null>(player.getData(), timeoutMs, null);
  }

  /** Записать облачные данные (ключи верхнего уровня заменяются). true — принято. */
  async saveData(data: Record<string, unknown>, flush = false): Promise<boolean> {
    const player = await this.player();
    if (!player) return false;
    try {
      await player.setData(data, flush);
      return true;
    } catch {
      return false;
    }
  }

  /** Объект игрока запрашиваем один раз: у getPlayer лимит 20 запросов за 5 минут. */
  private player(): Promise<YaPlayer | null> {
    if (!this.sdk) return Promise.resolve(null);
    this.playerPromise ??= withTimeout<YaPlayer | null>(this.sdk.getPlayer(), 4000, null);
    return this.playerPromise;
  }

  private subscribe(list: PauseListener[], cb: PauseListener): () => void {
    list.push(cb);
    return () => {
      const i = list.indexOf(cb);
      if (i >= 0) list.splice(i, 1);
    };
  }

  private emit(list: PauseListener[], reason: PauseReason): void {
    for (const cb of [...list]) this.safe(() => cb(reason));
  }

  private safe(fn: () => void): void {
    try {
      fn();
    } catch (e) {
      console.error('Yandex SDK', e);
    }
  }
}

/** Единственный экземпляр на игру. */
export const ysdk = new YandexSdk();
