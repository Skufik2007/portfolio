/**
 * Атмосфера кадра: постобработка камеры (WebGL) — цветокоррекция под день/ночь/меню,
 * мягкое свечение ярких мест (вспышки, взрывы, фонарь) и виньетка по краям.
 * Настройки — src/data/visual/world.json → post.
 */
import type Phaser from 'phaser';
import worldCfg from '../../data/visual/world.json';
import { G } from '../../core/GameState';

export type AtmosphereMode = 'day' | 'night' | 'menu';

export function applyAtmosphere(cam: Phaser.Cameras.Scene2D.Camera, mode: AtmosphereMode): void {
  const fx = cam.postFX;
  if (!fx || !G.settings.postFx) return; // Canvas-рендерер или выключено в настройках
  const p = worldCfg.post;
  const c = p[mode];
  const cm = fx.addColorMatrix();
  cm.saturate(c.saturation);
  cm.contrast(c.contrast, true);
  cm.brightness(c.brightness, true);
  const [r, g, b] = c.tint;
  cm.multiply([r, 0, 0, 0, 0, 0, g, 0, 0, 0, 0, 0, b, 0, 0, 0, 0, 0, 1, 0], true);
  if (p.bloom.enabled && mode !== 'menu') fx.addBloom(0xffffff, 1, 1, p.bloom.blur, p.bloom.strength, p.bloom.steps);
  fx.addVignette(0.5, 0.5, p.vignette.radius, p.vignette.strength);
}
