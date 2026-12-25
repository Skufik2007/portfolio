/**
 * Реплики по ситуациям из файла данных (data/ai/voicelines/*.json) — переиспользуемый компонент:
 * любой отряд может говорить на своём языке. Вариантов у ситуации несколько — подряд одна и та же
 * фраза не повторяется. Интервалы: не чаще minIntervalPerSpeakerSec на бойца и minIntervalGroupSec
 * на группу (force — важное предупреждение, например «Panzerfaust!», интервалы не ждёт).
 * Перевод в скобках — только с настройкой «Перевод реплик» (или showTranslation в конфиге группы).
 * Слышно реплику через обычную звуковую систему (событие voice): игрок видит её, только если услышал.
 */
import { G } from '../../../core/GameState';
import type { Rng } from '../../../core/Rng';
import type { Character } from '../../raid/Character';
import type { RaidWorld } from '../../raid/RaidWorld';

export interface VoiceLine {
  de: string;
  ru: string;
  /** Кто может сказать: ben — только командир, squad — только бойцы, any — все. */
  speaker?: 'ben' | 'squad' | 'any';
  /** Тихо (слышно только рядом). */
  quiet?: boolean;
}

export interface VoiceFile {
  language: string;
  situations: Record<string, VoiceLine[]>;
}

const FILES = import.meta.glob('../../../data/ai/voicelines/*.json', { eager: true, import: 'default' }) as Record<string, VoiceFile>;

/** Файл реплик по имени (без .json). */
export function voiceFile(name: string): VoiceFile | null {
  for (const [path, file] of Object.entries(FILES)) if (path.endsWith(`/${name}.json`)) return file;
  return null;
}

export interface VoiceTiming {
  minIntervalPerSpeakerSec: number;
  minIntervalGroupSec: number;
}

/** Радиус голоса для тихих реплик (доля от обычного). */
const QUIET_RADIUS = 0.35;

export class VoiceController {
  private readonly lastBySpeaker = new Map<string, number>();
  private lastGroup = -99;
  private readonly lastLine = new Map<string, string>();
  /** Последние сказанные реплики (для отладки и тестов). */
  readonly log: Array<{ id: string; situation: string; text: string; time: number }> = [];

  constructor(
    private readonly file: VoiceFile,
    private readonly timing: VoiceTiming,
    private readonly translationDefault = false,
  ) {}

  get showTranslation(): boolean {
    return this.translationDefault || !!G.settings?.showTranslation;
  }

  has(situation: string): boolean {
    return !!this.file.situations[situation]?.length;
  }

  /** Может ли боец сейчас говорить (интервалы). */
  canSpeak(id: string, now: number): boolean {
    return now - (this.lastBySpeaker.get(id) ?? -99) >= this.timing.minIntervalPerSpeakerSec && now - this.lastGroup >= this.timing.minIntervalGroupSec;
  }

  /** Выбрать вариант (не тот же, что прошлый раз в этой ситуации). */
  pick(situation: string, rng: Rng, speaker: 'ben' | 'squad'): VoiceLine | null {
    const all = (this.file.situations[situation] ?? []).filter((l) => !l.speaker || l.speaker === 'any' || l.speaker === speaker);
    if (!all.length) return null;
    const last = this.lastLine.get(situation);
    const pool = all.length > 1 ? all.filter((l) => l.de !== last) : all;
    return rng.pick(pool);
  }

  format(line: VoiceLine): string {
    return this.showTranslation && line.ru ? `${line.de} (${line.ru})` : line.de;
  }

  /**
   * Сказать реплику ситуации. true — сказал. chance — вероятность (по умолчанию 1),
   * force — не ждать интервалов, quiet — тише обычного.
   */
  say(w: RaidWorld, ch: Character, situation: string, opts: { force?: boolean; chance?: number; speaker?: 'ben' | 'squad'; quiet?: boolean; radiusMult?: number } = {}): boolean {
    if (!ch.alive) return false;
    const now = w.time;
    if (!opts.force && !this.canSpeak(ch.id, now)) return false;
    if (opts.chance !== undefined && !w.rng.chance(opts.chance)) return false;
    const line = this.pick(situation, w.rng, opts.speaker ?? 'squad');
    if (!line) return false;
    const quiet = opts.quiet ?? line.quiet;
    const text = this.format(line);
    w.say(ch, text, Math.min(4, 1.6 + text.length * 0.05), { radiusMult: opts.radiusMult ?? (quiet ? QUIET_RADIUS : 1), subtitle: true });
    this.lastBySpeaker.set(ch.id, now);
    this.lastGroup = now;
    this.lastLine.set(situation, line.de);
    this.log.push({ id: ch.id, situation, text, time: now });
    if (this.log.length > 40) this.log.shift();
    return true;
  }
}
