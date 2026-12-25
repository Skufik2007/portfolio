/**
 * Библиотека записанных звуков (CC0, см. CREDITS.md): какие файлы у какого звука, поправка
 * громкости и постоянный фильтр. Список собирается tools/sounds/build-sounds.mjs.
 * Звуки, которых здесь нет, синтезируются AudioEngine.
 */
import soundsJson from '../../data/audio/sounds.json';

export interface SoundEntry {
  files: string[];
  gain: number;
  /** Постоянный фильтр нижних частот, Гц (например, дальний выстрел). */
  lowpass?: number;
}

export const SOUND_LIBRARY = (soundsJson as unknown as { sounds: Record<string, SoundEntry> }).sounds;

const URLS = import.meta.glob('../../assets/sounds/*.{ogg,wav,mp3}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export function soundUrl(file: string): string | undefined {
  return URLS[`../../assets/sounds/${file}`];
}
