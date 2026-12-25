/**
 * Связка платформы с игрой: пауза цикла Phaser и заглушение звука по событиям платформы,
 * во время рекламы и при скрытой вкладке. Возобновление возвращает всё как было
 * (громкости остаются в настройках, игровая логика не менялась).
 */
import type Phaser from 'phaser';
import { G } from '../core/GameState';
import { PauseGate } from './PauseGate';
import { ysdk } from './YandexSdk';

export function installPlatformRuntime(game: Phaser.Game): PauseGate {
  const gate = new PauseGate((paused) => {
    G.audio.setMuted(paused);
    if (paused) game.pause();
    else game.resume();
  });

  ysdk.onPause((reason) => gate.add(reason));
  ysdk.onResume((reason) => gate.remove(reason));

  const onVisibility = () => {
    if (document.hidden) {
      gate.add('hidden');
      // вкладку могут закрыть — облачные сохранения отправляем сразу
      void G.store.cloud?.flush();
    } else gate.remove('hidden');
  };
  document.addEventListener('visibilitychange', onVisibility);
  if (document.hidden) onVisibility();
  return gate;
}
