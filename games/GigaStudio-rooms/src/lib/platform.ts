// Слой игровых площадок: игра вызывает только эти функции, а конкретный SDK
// выбирается при сборке переменной NEXT_PUBLIC_PLATFORM (yandex по умолчанию,
// crazygames для сборки `npm run build:crazygames`). Вне площадки адаптеры
// работают как заглушки, и игра идёт без рекламы и облака.
import { crazyGamesPlatform } from "./crazygames-sdk";
import { yandexPlatform } from "./yandex-sdk";

export type PlatformId = "yandex" | "crazygames";

export const PLATFORM: PlatformId = process.env.NEXT_PUBLIC_PLATFORM === "crazygames" ? "crazygames" : "yandex";

// язык, пока площадка не ответила: CrazyGames требует английский по умолчанию
export const DEFAULT_LANG: "ru" | "en" = PLATFORM === "crazygames" ? "en" : "ru";

// облачное хранилище площадки: объект с ключами сохранений
export interface CloudStore {
  getData(keys: string[]): Promise<Record<string, unknown>>;
  setData(data: Record<string, unknown>, flush: boolean): Promise<void>;
}

// mute(true) на время показа рекламы: звук игры выключен
export type Mute = (on: boolean) => void;

export interface Platform {
  // короткое имя для сообщений в консоли
  name: string;
  // игра загрузилась и готова к взаимодействию
  gameReady(): Promise<void>;
  // идёт бой (true) или игрок в меню, магазине, на паузе (false)
  gameplay(active: boolean): Promise<void>;
  // язык площадки (ISO 639-1 или locale); в заглушке язык браузера
  lang(): Promise<string>;
  // пауза от площадки (оверлеи); возвращает функцию отписки
  onPause(onPause: () => void, onResume: () => void): () => void;
  // звук выключен настройкой самой площадки; возвращает функцию отписки
  onMute(cb: (muted: boolean) => void): () => void;
  // полноэкранная реклама в логической паузе; true, если реклама была показана
  showFullscreenAd(mute: Mute): Promise<boolean>;
  // реклама за награду; true, если просмотр засчитан
  showRewardedAd(mute: Mute): Promise<boolean>;
  // показывает ли площадка рекламу за награду: пока нет, её кнопки в игре спрятаны; возвращает функцию отписки
  onRewardedAds(cb: (available: boolean) => void): () => void;
  // облачные сохранения; null, если их нет
  getCloudStore(): Promise<CloudStore | null>;
  // праздничный эффект площадки за редкое достижение
  happyTime(): void;
}

const impl: Platform = PLATFORM === "crazygames" ? crazyGamesPlatform : yandexPlatform;

export const platformName = impl.name;
export const sdkGameReady = () => impl.gameReady();
export const sdkGameplay = (active: boolean) => impl.gameplay(active);
export const getSdkLang = () => impl.lang();
export const onSdkPause = (onPause: () => void, onResume: () => void) => impl.onPause(onPause, onResume);
export const onSdkMute = (cb: (muted: boolean) => void) => impl.onMute(cb);
export const showFullscreenAd = (mute: Mute) => impl.showFullscreenAd(mute);
export const showRewardedAd = (mute: Mute) => impl.showRewardedAd(mute);
export const onRewardedAds = (cb: (available: boolean) => void) => impl.onRewardedAds(cb);
export const getCloudStore = () => impl.getCloudStore();
export const sdkHappyTime = () => impl.happyTime();
