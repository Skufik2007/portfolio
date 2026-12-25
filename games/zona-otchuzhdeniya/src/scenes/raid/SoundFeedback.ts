/**
 * Обратная связь по звуку для игрока: проигрывание услышанного через AudioEngine
 * (панорама по воспринятому направлению, громкость по интенсивности, приглушение за стеной)
 * и индикаторы-дуги на краю области обзора — только сила и направление, без типа источника.
 */
import Phaser from 'phaser';
import { G } from '../../core/GameState';
import type { HeardSound } from '../../systems/perception/SoundSystem';
import type { RaidWorld } from '../../systems/raid/RaidWorld';

interface Indicator {
  dir: number;
  intensity: number;
  age: number;
}

export class SoundFeedback {
  private readonly gfx: Phaser.GameObjects.Graphics;
  private readonly indicators: Indicator[] = [];
  private readonly debugGfx: Phaser.GameObjects.Graphics;

  constructor(
    scene: Phaser.Scene,
    private readonly world: RaidWorld,
    depth: number,
  ) {
    this.gfx = scene.add.graphics().setDepth(depth);
    this.debugGfx = scene.add.graphics().setDepth(depth + 1);
  }

  /** Имя звука в AudioEngine для события. */
  static sampleFor(h: HeardSound): string {
    const ev = h.event;
    switch (ev.type) {
      case 'gunshot':
        if (h.distance > 60 * 32) return 'shot_far';
        // AA-12 — свой звук (дробовик быстрее и резче, см. shapeFor)
        if (ev.tag === 'aa12') return 'shot_shotgun';
        return `shot_${ev.tag ?? 'rifle'}`;
      case 'gunshot_supp':
        return 'shot_supp';
      case 'step_walk':
      case 'step_sprint':
      case 'step_crouch':
        return `step_${(ev.tag ?? 'concrete').replace('heavy:', '')}`;
      case 'impact':
        return ev.tag === 'shield' || ev.tag === 'shield_pierce' ? 'impact_metal' : `impact_${ev.tag ?? 'concrete'}`;
      case 'door':
        return ev.tag === 'locked' ? 'door_locked' : 'door';
      case 'reload':
        return ev.tag ?? 'reload';
      default:
        return ev.type;
    }
  }

  /** Скорость/громкость особых звуков: тяжёлые шаги босса (ниже и громче), удар в щит. */
  static shapeFor(h: HeardSound): { rate: number; gain: number } {
    const ev = h.event;
    if (ev.type.startsWith('step') && ev.tag?.startsWith('heavy:')) return { rate: 0.72, gain: 1.5 };
    if (ev.type === 'impact' && ev.tag === 'shield') return { rate: 0.78, gain: 1.4 };
    if (ev.type === 'impact' && ev.tag === 'shield_pierce') return { rate: 0.55, gain: 1.6 };
    if (ev.type === 'gunshot' && ev.tag === 'aa12') return { rate: 1.22, gain: 1.15 };
    if (ev.type === 'explosion' && ev.tag === 'rocket') return { rate: 0.78, gain: 1.5 };
    return { rate: 1, gain: 1 };
  }

  private heavySteps = 0;

  process(heard: HeardSound[]): void {
    const w = this.world;
    const p = w.player;
    for (const hs of heard) {
      const own = hs.event.sourceId === p.id;
      const sample = SoundFeedback.sampleFor(hs);
      const shape = SoundFeedback.shapeFor(hs);
      // тяжёлые шаги босса — с лязгом щита через шаг (узнаётся на слух)
      if (!own && hs.event.type.startsWith('step') && hs.event.tag?.startsWith('heavy:') && ++this.heavySteps % 2 === 0) {
        G.audio.play('impact_metal', { volume: hs.event.volume * (0.1 + 0.5 * hs.intensity), rate: 1.35, pan: Math.cos(hs.dir) * 0.85, muffled: hs.muffled });
      }
      if (own) {
        // собственные звуки (кроме шагов вприсядку) слышим напрямую
        G.audio.play(sample, { volume: hs.event.volume * (hs.event.type.startsWith('step') ? 0.6 : 1) * shape.gain, rate: shape.rate });
        continue;
      }
      const vol = Math.min(1, hs.event.volume * (0.15 + 0.85 * hs.intensity) * shape.gain);
      G.audio.play(sample, { volume: vol, rate: shape.rate, pan: Math.cos(hs.dir) * 0.85, muffled: hs.muffled });
      // Индикатор — если источник не в поле зрения
      if (!w.playerVision.contains(hs.event.x, hs.event.y)) {
        this.indicators.push({ dir: hs.dir, intensity: hs.intensity, age: 0 });
        if (this.indicators.length > 24) this.indicators.shift();
      }
    }
  }

  update(dt: number): void {
    const w = this.world;
    const p = w.player;
    const cfg = w.perception.sound.indicator;
    const g = this.gfx;
    g.clear();
    for (let i = this.indicators.length - 1; i >= 0; i--) {
      const ind = this.indicators[i];
      ind.age += dt;
      if (ind.age > cfg.lifetime) {
        this.indicators.splice(i, 1);
        continue;
      }
      const fade = 1 - ind.age / cfg.lifetime;
      const alpha = Math.min(0.85, 0.2 + ind.intensity * 0.8) * fade;
      const span = 0.18 + (1 - ind.intensity) * 0.2;
      const r = cfg.radiusPx + ind.age * 18;
      g.lineStyle(2 + ind.intensity * 5, 0xe8e0c8, alpha);
      g.beginPath();
      g.arc(p.x, p.y, r, ind.dir - span, ind.dir + span, false);
      g.strokePath();
    }
    // Отладка: окружности звуковых событий
    this.debugGfx.clear();
    if (G.debug.showSounds) {
      w.sounds.pruneRecent(w.time, 1.5);
      for (const ev of w.sounds.recent) {
        const a = Math.max(0, 1 - (w.time - ev.time) / 1.5);
        this.debugGfx.lineStyle(1, ev.type.startsWith('gun') ? 0xff5040 : 0x60c0ff, a * 0.7);
        this.debugGfx.strokeCircle(ev.x, ev.y, ev.radius);
      }
    }
  }

  destroy(): void {
    this.gfx.destroy();
    this.debugGfx.destroy();
  }
}
