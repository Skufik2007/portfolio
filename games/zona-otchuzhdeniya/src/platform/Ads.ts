/**
 * Места показа рекламы. Правила: только в спокойный момент (не во время рейда), только после
 * действия игрока (не по таймеру); полноэкранную рекламу мы запрашиваем не чаще раза в 3 минуты
 * и не чаще раза за рейд.
 */
import { G } from '../core/GameState';
import { AdPolicy } from './AdPolicy';
import { ysdk } from './YandexSdk';

const fullscreenPolicy = new AdPolicy();

/**
 * После экрана итогов рейда, когда игрок нажал «в убежище»: полноэкранная реклама.
 * false — реклама не показана (нет SDK, рано, уже была за этот рейд).
 */
export async function showAdAfterRaid(nowMs = Date.now()): Promise<boolean> {
  if (!ysdk.available || !fullscreenPolicy.tryAcquire(nowMs, G.lastRaidResult)) return false;
  return ysdk.showFullscreen();
}

/** Есть ли возможность предложить рекламу за вознаграждение. */
export function rewardedAvailable(): boolean {
  return ysdk.available;
}

/** Показать рекламу за вознаграждение; true — просмотрена, награду выдавать. */
export function watchRewardedAd(): Promise<boolean> {
  return ysdk.showRewarded();
}
