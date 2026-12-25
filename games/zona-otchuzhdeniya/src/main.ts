import Phaser from 'phaser';
import './ui/styles.css';
import { BootScene } from './scenes/BootScene';
import { MainMenuScene } from './scenes/MainMenuScene';
import { HubScene } from './scenes/HubScene';
import { IntroScene } from './scenes/IntroScene';
import { RaidScene } from './scenes/RaidScene';
import { RaidResultScene } from './scenes/RaidResultScene';
import { G } from './core/GameState';
import { mountNotifications } from './ui/Notifications';
import { registerHubHooks } from './systems/profile/HubSystems';
import { ysdk } from './platform/YandexSdk';
import { installPlatformRuntime } from './platform/PlatformRuntime';
import { setLocale } from './i18n';
import { CELL_SIZE_EVENT, fitCellSize } from './ui/inventory/ItemIcons';

registerHubHooks();
// системное контекстное меню браузера не показываем нигде в игре (требование Яндекс Игр 1.6.1.8)
document.addEventListener('contextmenu', (e) => e.preventDefault());

function startGame(): Phaser.Game {
  return new Phaser.Game({
    type: Phaser.WEBGL,
    parent: 'game-root',
    backgroundColor: '#0b0d0b',
    scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
    render: { antialias: true, pixelArt: false, roundPixels: false },
    fps: { target: 60, smoothStep: true },
    input: { mouse: { preventDefaultWheel: false } },
    // Звук — свой движок на Web Audio; встроенный звук Phaser не нужен (лишний AudioContext)
    audio: { noAudio: true },
    disableContextMenu: true,
    scene: [BootScene, MainMenuScene, IntroScene, HubScene, RaidScene, RaidResultScene],
  });
}

let game: Phaser.Game | null = null;
/** WebGL не может создать буфер нулевого размера — ждём, пока у окна появится размер (скрытая вкладка/iframe). */
function bootWhenVisible(): void {
  if (window.innerWidth > 0 && window.innerHeight > 0) {
    game = startGame();
    installPlatformRuntime(game);
    (window as unknown as { zona: unknown }).zona = { game, G };
    return;
  }
  requestAnimationFrame(bootWhenVisible);
}
// SDK Яндекс Игр (если есть) инициализируется до старта игры: язык нужен до первого текста интерфейса.
// Без SDK init быстро вернёт false — игра работает как обычно.
void ysdk.init().then(() => {
  // игра только на русском: setLocale игнорирует неизвестные языки, остаётся ru; хук для будущих переводов
  setLocale(ysdk.lang());
  bootWhenVisible();
});

mountNotifications();

// Клетки инвентаря — под размер окна (ноутбук 15.6" и т.п.); при изменении — перерисовать интерфейс
fitCellSize();
let cellTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(cellTimer);
  cellTimer = window.setTimeout(() => {
    if (fitCellSize()) window.dispatchEvent(new Event(CELL_SIZE_EVENT));
  }, 150);
});

// Звук можно включить только после жеста пользователя. Настройки применяем один раз:
// раньше они применялись на каждое нажатие и сбивали приглушение при контузии.
let audioReady = false;
const unlockAudio = () => {
  G.audio.init();
  if (!audioReady && G.audio.ctx) {
    audioReady = true;
    G.applySettings();
  }
};
window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('keydown', unlockAudio);
