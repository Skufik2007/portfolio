/**
 * Свечение ПНВ (две точки на месте глаз и мягкий ореол) — у Бена красное и яркое, у свиты тусклое
 * зелёное. Рисуется над туманом войны и ночным затемнением: игрок видит его в темноте даже за
 * пределами своего обзора, но только при прямой видимости (сквозь стены и кусты — нет).
 * Спереди ярче, сбоку и со спины — тусклее (nvg.glow.backFactor). После смерти гаснет.
 */
import Phaser from 'phaser';
import { G } from '../../core/GameState';
import { angleDiff, dist } from '../../core/math';
import { nvgActive, nvgCfg } from '../../systems/perception/NightVision';
import { smokeBlocksLine } from '../../systems/perception/VisionSystem';
import type { RaidWorld } from '../../systems/raid/RaidWorld';
import { lineOfSight } from '../../systems/world/Raycast';
import { ensureEffectTextures } from './EffectSprites';

/** Радиус текстуры fx_glow, px. */
const GLOW_TEX_R = 64;

export class NvgGlowRenderer {
  private readonly pool: Phaser.GameObjects.Image[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly world: RaidWorld,
    private readonly depth: number,
  ) {
    ensureEffectTextures(scene);
  }

  private img(i: number): Phaser.GameObjects.Image {
    let im = this.pool[i];
    if (!im) {
      im = this.scene.add.image(0, 0, 'fx_glow').setBlendMode(Phaser.BlendModes.ADD).setDepth(this.depth);
      this.pool[i] = im;
    }
    return im.setVisible(true);
  }

  update(): void {
    const w = this.world;
    const p = w.player;
    const g = w.grid;
    const cfg = nvgCfg().glow;
    const maxR = cfg.maxRangeMeters * g.tileSize;
    let used = 0;
    for (const ch of w.characters) {
      // сцена ролика (dev): свечение окуляров Бена видно и днём
      const glowOn = nvgActive(w, ch) || (import.meta.env.DEV && !!G.trailer && ch.nvgOn);
      if (ch.isPlayer || !ch.alive || !ch.nvgGlow || !glowOn) continue;
      const d = dist(p.eyeX, p.eyeY, ch.x, ch.y);
      if (d > maxR) continue;
      // глаза — чуть впереди центра головы
      const fx = Math.cos(ch.facing);
      const fy = Math.sin(ch.facing);
      const hx = ch.eyeX + fx * 6;
      const hy = ch.eyeY + fy * 6;
      if (!lineOfSight(g, p.eyeX, p.eyeY, hx, hy, (x, y) => g.blocksVision(x, y))) continue;
      // сквозь дым свечения окуляров не видно
      if (smokeBlocksLine(p.eyeX, p.eyeY, hx, hy, w.smokes)) continue;
      const toPlayer = Math.atan2(p.eyeY - hy, p.eyeX - hx);
      const front = Math.max(0, Math.cos(angleDiff(ch.facing, toPlayer)));
      const k = cfg.backFactor + (1 - cfg.backFactor) * front;
      const a = Math.min(1, ch.nvgGlow.intensity * k * (1 - (0.4 * d) / maxR));
      if (a < 0.02) continue;
      const color = ch.nvgGlow.color;
      // ореол
      const halo = this.img(used++);
      halo.setPosition(hx, hy).setTint(color).setAlpha(Math.min(1, a * 0.7)).setScale((20 + 18 * ch.nvgGlow.intensity) / GLOW_TEX_R);
      // яркое ядро ореола — заметно издалека
      const core = this.img(used++);
      core.setPosition(hx, hy).setTint(color).setAlpha(Math.min(1, a * 0.9)).setScale((7 + 5 * ch.nvgGlow.intensity) / GLOW_TEX_R);
      // две точки — окуляры
      const px = -fy * 2.4;
      const py = fx * 2.4;
      for (const s of [-1, 1]) {
        const dot = this.img(used++);
        dot.setPosition(hx + px * s, hy + py * s).setTint(color).setAlpha(Math.min(1, a * 1.6)).setScale(4.2 / GLOW_TEX_R);
      }
    }
    for (let i = used; i < this.pool.length; i++) this.pool[i].setVisible(false);
  }

  destroy(): void {
    for (const im of this.pool) im.destroy();
    this.pool.length = 0;
  }
}
