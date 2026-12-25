/** Настройки игры (хранятся отдельно от профиля, переживают «новую игру»). */
import { DEFAULT_BINDINGS, type Action } from './Input';
import type { StorageLike } from './SaveSystem';

export interface Settings {
  masterVolume: number;
  sfxVolume: number;
  musicVolume: number;
  /** Чувствительность выноса камеры к курсору. */
  sensitivity: number;
  brightness: number;
  gamma: number;
  showFps: boolean;
  bindings: Record<Action, string>;
  language: string;
  /** Подсказки для новичка. */
  hints: boolean;
  /** Постобработка кадра (цветокоррекция, виньетка) — можно выключить на слабых компьютерах. */
  postFx: boolean;
  /** Режим тестирования: меню отладки F1, бессмертие, отладочные кнопки в убежище. */
  devMode: boolean;
  /** Перевод реплик на чужом языке (немецкий отряд Бена) в скобках. */
  showTranslation: boolean;
}

export function defaultSettings(): Settings {
  return {
    masterVolume: 0.8,
    sfxVolume: 0.9,
    musicVolume: 0.5,
    sensitivity: 1,
    brightness: 1,
    gamma: 1,
    showFps: false,
    bindings: { ...DEFAULT_BINDINGS },
    language: 'ru',
    hints: true,
    postFx: true,
    devMode: false,
    showTranslation: false,
  };
}

const KEY = 'zona_settings_v1';

export function loadSettings(storage: StorageLike): Settings {
  const d = defaultSettings();
  try {
    const raw = storage.getItem(KEY);
    if (!raw) return d;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    const bindings = { ...d.bindings, ...(parsed.bindings ?? {}) };
    // G теперь — гранаты: старое «осмотр на G» переезжает на X
    if (!parsed.bindings?.grenade && bindings.examine === 'KeyG') bindings.examine = d.bindings.examine;
    return { ...d, ...parsed, bindings };
  } catch {
    return d;
  }
}

export function saveSettings(storage: StorageLike, s: Settings): void {
  storage.setItem(KEY, JSON.stringify(s));
}
