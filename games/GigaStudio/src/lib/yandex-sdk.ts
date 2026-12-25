// Обёртка SDK Яндекс Игр. На платформе скрипт /sdk.js отдаёт сама площадка
// (локально его проксирует @yandex-games/sdk-dev-proxy). В обычном браузере
// скрипта нет, и все вызовы уходят в заглушку: игра работает как раньше.
// Документация: https://yandex.ru/dev/games/doc/ru/sdk/sdk-about
import type { Mute, Platform } from "./platform";

interface YandexSdk {
  features: {
    LoadingAPI?: { ready(): void };
    GameplayAPI?: { start(): void; stop(): void };
  };
  adv: {
    showFullscreenAdv(opts: { callbacks?: AdCallbacks }): void;
    showRewardedVideo(opts: { callbacks?: AdCallbacks & { onRewarded?: () => void } }): void;
  };
  // возвращает функцию отписки
  on(event: string, listener: () => void): () => void;
  getPlayer(): Promise<YandexPlayer>;
  environment: { i18n: { lang: string } };
}

// данные игрока: https://yandex.ru/dev/games/doc/ru/sdk/sdk-player
export interface YandexPlayer {
  getData(keys?: string[]): Promise<Record<string, unknown>>;
  setData(data: Record<string, unknown>, flush?: boolean): Promise<void>;
}

interface AdCallbacks {
  onOpen?: () => void;
  onClose?: (wasShown: boolean) => void;
  onError?: (error: unknown) => void;
}

declare global {
  interface Window {
    YaGames?: { init(): Promise<YandexSdk> };
  }
}

const SDK_SRC = "/sdk.js";
// сколько ждать скрипт, прежде чем решить, что SDK нет
const LOAD_TIMEOUT_MS = 5000;

let sdkPromise: Promise<YandexSdk | null> | null = null;
let gameplayOn = false;

function loadScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.YaGames) {
      resolve(true);
      return;
    }
    const s = document.createElement("script");
    s.src = SDK_SRC;
    s.async = true;
    const timer = window.setTimeout(() => resolve(false), LOAD_TIMEOUT_MS);
    s.onload = () => {
      window.clearTimeout(timer);
      resolve(!!window.YaGames);
    };
    s.onerror = () => {
      window.clearTimeout(timer);
      resolve(false);
    };
    document.head.appendChild(s);
  });
}

// подключает и инициализирует SDK один раз; null означает заглушку
export function initYandexSdk(): Promise<YandexSdk | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (!sdkPromise) {
    sdkPromise = (async () => {
      try {
        if (!(await loadScript()) || !window.YaGames) throw new Error("скрипт /sdk.js не найден");
        return await window.YaGames.init();
      } catch (err) {
        console.info("[Яндекс SDK] работает заглушка:", err instanceof Error ? err.message : err);
        return null;
      }
    })();
  }
  return sdkPromise;
}

// объект игрока для облачных сохранений; null в заглушке или при ошибке
export async function getYandexPlayer(): Promise<YandexPlayer | null> {
  const ysdk = await initYandexSdk();
  if (!ysdk) return null;
  try {
    return await ysdk.getPlayer();
  } catch (err) {
    console.warn("[Яндекс SDK] игрок недоступен:", err);
    return null;
  }
}

// язык интерфейса платформы (ISO 639-1, требование 2.14); в заглушке язык браузера
export async function getSdkLang(): Promise<string> {
  const ysdk = await initYandexSdk();
  return ysdk?.environment?.i18n?.lang ?? navigator.language;
}

// игра загрузилась и готова к взаимодействию (требование 1.19.2)
export async function sdkGameReady(): Promise<void> {
  const ysdk = await initYandexSdk();
  ysdk?.features.LoadingAPI?.ready();
}

// разметка геймплея (1.19.3): повторные вызовы с тем же значением отбрасываются
export async function sdkGameplay(active: boolean): Promise<void> {
  if (active === gameplayOn) return;
  gameplayOn = active;
  const ysdk = await initYandexSdk();
  if (!ysdk) return;
  if (active) ysdk.features.GameplayAPI?.start();
  else ysdk.features.GameplayAPI?.stop();
}

// пауза от платформы (реклама, оверлеи): выключить звук и остановить бой
export function onSdkPause(onPause: () => void, onResume: () => void): () => void {
  let off: (() => void)[] = [];
  let cancelled = false;
  void initYandexSdk().then((ysdk) => {
    if (!ysdk || cancelled) return;
    off = [ysdk.on("game_api_pause", onPause), ysdk.on("game_api_resume", onResume)];
  });
  return () => {
    cancelled = true;
    for (const fn of off) fn();
    off = [];
  };
}

// ---------- реклама (https://yandex.ru/dev/games/doc/ru/sdk/sdk-adv) ----------

// свой минимальный интервал полноэкранной рекламы поверх ограничения платформы;
// отсчёт с загрузки страницы, чтобы не показывать её сразу после старта
const FULLSCREEN_GAP_MS = 3 * 60 * 1000;
let lastFullscreenAt = typeof performance !== "undefined" ? performance.now() : 0;
let adBusy = false;

// mute(true) на время показа: звук игры выключен (требование 4.7)
// полноэкранная реклама в логической паузе; true, если реклама была показана
export async function showFullscreenAd(mute: Mute): Promise<boolean> {
  if (adBusy || performance.now() - lastFullscreenAt < FULLSCREEN_GAP_MS) return false;
  const ysdk = await initYandexSdk();
  if (!ysdk) return false;
  adBusy = true;
  void sdkGameplay(false);
  return new Promise((resolve) => {
    let finished = false;
    // onClose приходит и после onError: ответ отдаём один раз
    const done = (shown: boolean) => {
      if (finished) return;
      finished = true;
      adBusy = false;
      mute(false);
      if (shown) lastFullscreenAt = performance.now();
      resolve(shown);
    };
    try {
      ysdk.adv.showFullscreenAdv({
        callbacks: {
          onOpen: () => mute(true),
          onClose: (wasShown) => done(wasShown),
          onError: () => done(false),
        },
      });
    } catch {
      done(false);
    }
  });
}

// реклама за награду; true, если просмотр засчитан. В заглушке награда выдаётся сразу,
// чтобы кнопки работали и проверялись вне платформы
export async function showRewardedAd(mute: Mute): Promise<boolean> {
  if (adBusy) return false;
  const ysdk = await initYandexSdk();
  if (!ysdk) {
    console.info("[Яндекс SDK] заглушка: награда без рекламы");
    return true;
  }
  adBusy = true;
  void sdkGameplay(false);
  return new Promise((resolve) => {
    let rewarded = false;
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      adBusy = false;
      mute(false);
      resolve(rewarded);
    };
    try {
      ysdk.adv.showRewardedVideo({
        callbacks: {
          onOpen: () => mute(true),
          onRewarded: () => {
            rewarded = true;
          },
          onClose: () => done(),
          onError: () => done(),
        },
      });
    } catch {
      done();
    }
  });
}

export const yandexPlatform: Platform = {
  name: "Яндекс SDK",
  gameReady: sdkGameReady,
  gameplay: sdkGameplay,
  lang: getSdkLang,
  onPause: onSdkPause,
  // звук площадка не выключает: игра молчит через game_api_pause
  onMute: () => () => {},
  showFullscreenAd,
  showRewardedAd,
  // объект игрока подходит под CloudStore: getData(keys) и setData(data, flush)
  getCloudStore: getYandexPlayer,
  happyTime: () => {},
};
