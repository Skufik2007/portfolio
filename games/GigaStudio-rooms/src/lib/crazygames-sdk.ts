// Обёртка CrazyGames HTML5 SDK v3. Скрипт подключается в <head> (src/app/layout.tsx)
// только в сборке под CrazyGames. На localhost SDK работает в режиме "local"
// (реклама показывается текстовой плашкой), на чужом домене через ~7 с переходит
// в "disabled", и тогда все вызовы уходят в заглушку.
// Документация: https://docs.crazygames.com/sdk/intro/
import type { CloudStore, Mute, Platform } from "./platform";

type CrazyEnv = "crazygames" | "local" | "disabled" | "uninitialized";

interface CrazyAdError {
  code: string; // adsDisabled, unfilled, adblock, adCooldown, other
  message: string;
}

interface CrazyAdCallbacks {
  adStarted?: () => void;
  adFinished?: () => void;
  adError?: (error: CrazyAdError) => void;
}

interface CrazySettings {
  muteAudio: boolean;
  disableChat: boolean;
}

interface CrazySdk {
  init(): Promise<void>;
  environment: CrazyEnv;
  ad: {
    requestAd(type: "midgame" | "rewarded", callbacks?: CrazyAdCallbacks): void;
    hasAdblock(): Promise<boolean>;
  };
  game: {
    loadingStart(): void;
    loadingStop(): void;
    gameplayStart(): void;
    gameplayStop(): void;
    happytime(): void;
    settings: CrazySettings;
    addSettingsChangeListener(listener: (settings: CrazySettings) => void): void;
    removeSettingsChangeListener(listener: (settings: CrazySettings) => void): void;
  };
  data: {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
  };
  user: {
    systemInfo?: { locale?: string };
  };
}

declare global {
  interface Window {
    CrazyGames?: { SDK: CrazySdk };
  }
}

const SDK_SRC = "https://sdk.crazygames.com/crazygames-sdk-v3.js";
const LOAD_TIMEOUT_MS = 10000;

let sdkPromise: Promise<CrazySdk | null> | null = null;
let loadingStopped = false;

// скрипт стоит в <head> (async) и может ещё грузиться: ждём его; если тега нет, подключаем сами
function loadScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.CrazyGames) {
      resolve(true);
      return;
    }
    let s = document.getElementById("crazygames-sdk") as HTMLScriptElement | null;
    const isNew = !s;
    if (!s) {
      s = document.createElement("script");
      s.id = "crazygames-sdk";
      s.src = SDK_SRC;
      s.async = true;
    }
    const timer = window.setTimeout(() => resolve(false), LOAD_TIMEOUT_MS);
    s.onload = () => {
      window.clearTimeout(timer);
      resolve(!!window.CrazyGames);
    };
    s.onerror = () => {
      window.clearTimeout(timer);
      resolve(false);
    };
    if (isNew) document.head.appendChild(s);
  });
}

// подключает и инициализирует SDK один раз; null означает заглушку
function initCrazySdk(): Promise<CrazySdk | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (!sdkPromise) {
    sdkPromise = (async () => {
      try {
        if (!(await loadScript()) || !window.CrazyGames) throw new Error("скрипт SDK не загрузился");
        const sdk = window.CrazyGames.SDK;
        await sdk.init();
        // на чужом домене все методы SDK бросают исключения
        if (sdk.environment !== "crazygames" && sdk.environment !== "local") {
          throw new Error(`окружение ${sdk.environment}`);
        }
        sdk.game.loadingStart();
        return sdk;
      } catch (err) {
        console.info("[CrazyGames SDK] работает заглушка:", err instanceof Error ? err.message : err);
        return null;
      }
    })();
  }
  return sdkPromise;
}

function stopLoading(sdk: CrazySdk) {
  if (loadingStopped) return;
  loadingStopped = true;
  sdk.game.loadingStop();
}

async function gameReady(): Promise<void> {
  const sdk = await initCrazySdk();
  if (sdk) stopLoading(sdk);
}

// SDK принимает разметку геймплея не чаще раза в секунду. Быстрые переключения
// (пауза и сразу обратно) сливаются: уходит последнее состояние
const GAMEPLAY_GAP_MS = 1100;
let gameplayOn = false; // что в игре
let gameplaySent = false; // что знает площадка
let gameplaySentAt = -GAMEPLAY_GAP_MS;
let gameplayTimer: number | null = null;

async function gameplay(active: boolean): Promise<void> {
  gameplayOn = active;
  const sdk = await initCrazySdk();
  if (!sdk || gameplayTimer !== null) return;
  const send = () => {
    gameplayTimer = null;
    if (gameplayOn === gameplaySent) return;
    gameplaySent = gameplayOn;
    gameplaySentAt = performance.now();
    try {
      // новичок попадает в бой раньше, чем отвечает SDK: сначала конец загрузки, потом начало боя
      if (gameplayOn) {
        stopLoading(sdk);
        sdk.game.gameplayStart();
      } else sdk.game.gameplayStop();
    } catch (err) {
      console.warn("[CrazyGames SDK] разметка геймплея:", err);
    }
  };
  const wait = gameplaySentAt + GAMEPLAY_GAP_MS - performance.now();
  if (wait > 0) gameplayTimer = window.setTimeout(send, wait);
  else send();
}

async function lang(): Promise<string> {
  const sdk = await initCrazySdk();
  return sdk?.user.systemInfo?.locale ?? navigator.language;
}

// у CrazyGames нет отдельных событий паузы: на время рекламы паузу ставит сама игра
function onPause(): () => void {
  return () => {};
}

// настройка muteAudio площадки главнее переключателя звука в игре
function onMute(cb: (muted: boolean) => void): () => void {
  let cancelled = false;
  let off = () => {};
  void initCrazySdk().then((sdk) => {
    if (!sdk || cancelled) return;
    const listener = (s: CrazySettings) => cb(!!s.muteAudio);
    try {
      cb(!!sdk.game.settings.muteAudio);
      sdk.game.addSettingsChangeListener(listener);
      off = () => sdk.game.removeSettingsChangeListener(listener);
    } catch (err) {
      console.warn("[CrazyGames SDK] настройки площадки недоступны:", err);
    }
  });
  return () => {
    cancelled = true;
    off();
  };
}

// Basic Launch идёт без рекламы, и кнопки рекламы без эффекта там запрещены. Поэтому в обычной
// сборке рекламы нет совсем, а в сборке для Full Launch её включает NEXT_PUBLIC_ADS=1
const ADS_ON = process.env.NEXT_PUBLIC_ADS === "1";

// кнопки рекламы за награду видны, только пока площадка её показывает
let rewardedOn = false;
const rewardedSubs = new Set<(available: boolean) => void>();
function setRewardedOn(on: boolean) {
  if (on === rewardedOn) return;
  rewardedOn = on;
  for (const cb of rewardedSubs) cb(on);
}

function onRewardedAds(cb: (available: boolean) => void): () => void {
  rewardedSubs.add(cb);
  cb(rewardedOn);
  if (ADS_ON) {
    void initCrazySdk().then(async (sdk) => {
      if (!sdk) return;
      try {
        setRewardedOn(!(await sdk.ad.hasAdblock()));
      } catch (err) {
        console.warn("[CrazyGames SDK] проверка блокировщика рекламы:", err);
      }
    });
  }
  return () => {
    rewardedSubs.delete(cb);
  };
}

// свой интервал полноэкранной рекламы; у площадки свой кулдаун около 3 минут
const MIDGAME_GAP_MS = 3 * 60 * 1000;
let lastMidgameAt = typeof performance !== "undefined" ? performance.now() : 0;
let adBusy = false;

type AdResult = "finished" | "error";

// один показ: звук выключается только когда реклама реально началась,
// ответ отдаётся один раз (adFinished или adError)
function requestAd(sdk: CrazySdk, type: "midgame" | "rewarded", mute: Mute): Promise<AdResult> {
  adBusy = true;
  void gameplay(false);
  return new Promise((resolve) => {
    let finished = false;
    const done = (res: AdResult) => {
      if (finished) return;
      finished = true;
      adBusy = false;
      mute(false);
      resolve(res);
    };
    try {
      sdk.ad.requestAd(type, {
        adStarted: () => mute(true),
        adFinished: () => done("finished"),
        adError: (e) => {
          console.info(`[CrazyGames SDK] реклама ${type} не показана: ${e.code}`);
          // реклама выключена площадкой или блокировщиком: кнопки больше не предлагаем
          if (e.code.startsWith("adsDisabled") || e.code === "adblock") setRewardedOn(false);
          done("error");
        },
      });
    } catch {
      done("error");
    }
  });
}

async function showFullscreenAd(mute: Mute): Promise<boolean> {
  if (!ADS_ON || adBusy || performance.now() - lastMidgameAt < MIDGAME_GAP_MS) return false;
  const sdk = await initCrazySdk();
  if (!sdk) return false;
  const res = await requestAd(sdk, "midgame", mute);
  if (res === "finished") lastMidgameAt = performance.now();
  return res === "finished";
}

async function showRewardedAd(mute: Mute): Promise<boolean> {
  if (!ADS_ON || adBusy) return false;
  const sdk = await initCrazySdk();
  if (!sdk) return false;
  // adError передаётся всегда: без него SDK вызвал бы adFinished и наградил без рекламы
  return (await requestAd(sdk, "rewarded", mute)) === "finished";
}

// Data module: строки по ключам, у гостя данные в localStorage, после входа в аккаунте.
// Требует включённого "Progress Save" при отправке игры, иначе бросает dataModuleDisabled
async function getCloudStore(): Promise<CloudStore | null> {
  const sdk = await initCrazySdk();
  if (!sdk) return null;
  const PREFIX = "cloud-";
  return {
    async getData(keys) {
      const out: Record<string, unknown> = {};
      for (const k of keys) {
        const raw = sdk.data.getItem(PREFIX + k);
        if (raw === null) continue;
        try {
          out[k] = JSON.parse(raw);
        } catch {
          // повреждённое значение пропускаем, его перезапишет следующее сохранение
        }
      }
      return out;
    },
    // SDK сам копит изменения и отправляет их с задержкой, flush ему не нужен
    async setData(data) {
      for (const [k, v] of Object.entries(data)) sdk.data.setItem(PREFIX + k, JSON.stringify(v));
    },
  };
}

function happyTime(): void {
  void initCrazySdk().then((sdk) => {
    try {
      sdk?.game.happytime();
    } catch {
      // эффект необязательный
    }
  });
}

export const crazyGamesPlatform: Platform = {
  name: "CrazyGames SDK",
  gameReady,
  gameplay,
  lang,
  onPause,
  onMute,
  showFullscreenAd,
  showRewardedAd,
  onRewardedAds,
  getCloudStore,
  happyTime,
};
