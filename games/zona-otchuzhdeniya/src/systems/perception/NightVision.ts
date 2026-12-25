/**
 * ПНВ как общая механика для всех (игрок, Бен, свита, любой ИИ с ПНВ).
 *
 *  - ПНВ бывает предметом (слот «лицо») или встроенным (Character.builtinNvg — часть модели Бена,
 *    не предмет: не снимается и не лутается).
 *  - Ночью включённый ПНВ расширяет обзор (игроку — perception.vision.nvg, ИИ — ai.nvgNightDetectMult
 *    вместо обычного ночного штрафа).
 *  - ПНВ засвечивается: луч фонаря в лицо носителю, светошумовая, вспышка взрыва рядом (при прямой
 *    видимости). Эффект nvgFlare на несколько секунд: ИИ почти ничего не видит (теряет цель) и хуже
 *    стреляет, у игрока — белая засветка экрана и короткий обзор.
 *  - Свечение ПНВ (Character.nvgGlow) — точки света на месте глаз; игрок видит их при прямой видимости
 *    даже в темноте за пределами своего обзора (рисует сцена, см. NvgGlowRenderer).
 */
import { Balance } from '../../config/GameData';
import { angleDiff, dist } from '../../core/math';
import { addEffect, hasEffect } from '../health/BodyParts';
import { lineOfSight } from '../world/Raycast';
import type { Character } from '../raid/Character';
import type { RaidWorld } from '../raid/RaidWorld';

export type NvgFlareConfig = typeof Balance.perception.vision.nvg.flare;

export function nvgCfg(): typeof Balance.perception.vision.nvg {
  return Balance.perception.vision.nvg;
}

/** Есть ли у персонажа ПНВ (предмет в слоте или встроенный). */
export function hasNvg(w: RaidWorld, ch: Character): boolean {
  return ch.builtinNvg || w.hasItemEquipped(ch, 'nvg');
}

/** ПНВ работает: ночь, включён, есть. */
export function nvgActive(w: RaidWorld, ch: Character): boolean {
  return w.night && ch.nvgOn && hasNvg(w, ch);
}

/** ПНВ сейчас засвечен. */
export function nvgFlared(ch: Character): boolean {
  return !!ch.health && hasEffect(ch.health, 'nvgFlare');
}

/**
 * Вспышка в точке (взрыв, светошумовая): засвечивает ПНВ всем носителям в радиусе, у кого есть
 * прямая видимость на вспышку. Ближе — дольше. Возвращает засвеченных (для реплик и тестов).
 */
export function flareNvgAround(w: RaidWorld, x: number, y: number, radiusPx: number, seconds: number): Character[] {
  const out: Character[] = [];
  const g = w.grid;
  for (const ch of w.characters) {
    if (!ch.alive || !ch.health || !nvgActive(w, ch)) continue;
    const d = dist(x, y, ch.eyeX, ch.eyeY);
    if (d > radiusPx) continue;
    if (!lineOfSight(g, x, y, ch.eyeX, ch.eyeY, (tx, ty) => g.blocksVisionHard(tx, ty))) continue;
    addEffect(ch.health, 'nvgFlare', seconds * (0.5 + 0.5 * (1 - d / radiusPx)), 1);
    out.push(ch);
  }
  return out;
}

/** Луч фонаря source попадает в лицо target (в конусе фонаря, target смотрит на свет, прямая видимость). */
export function flashlightInFace(w: RaidWorld, source: Character, target: Character): boolean {
  const fl = Balance.perception.vision.flashlight;
  const ts = w.grid.tileSize;
  const d = dist(source.eyeX, source.eyeY, target.eyeX, target.eyeY);
  if (d > fl.range * ts || d < 1) return false;
  const toTarget = Math.atan2(target.eyeY - source.eyeY, target.eyeX - source.eyeX);
  if (Math.abs(angleDiff(source.facing, toTarget)) > (fl.fovDeg * Math.PI) / 360) return false;
  const maxFace = (nvgCfg().flare.flashlightMaxAngleDeg * Math.PI) / 180;
  if (Math.abs(angleDiff(target.facing, toTarget + Math.PI)) > maxFace) return false;
  const g = w.grid;
  return lineOfSight(g, source.eyeX, source.eyeY, target.eyeX, target.eyeY, (tx, ty) => g.blocksVision(tx, ty));
}

const glareTimers = new WeakMap<RaidWorld, number>();
/** Проверка фонарей — 10 раз в секунду (дёшево и достаточно для эффекта в секунды). */
const GLARE_TICK = 0.1;

/** Фонари всех персонажей засвечивают ПНВ тем, кому светят в лицо. Вызывается каждый кадр мира. */
export function updateFlashlightGlare(w: RaidWorld, dt: number): void {
  const left = (glareTimers.get(w) ?? 0) - dt;
  if (left > 0) {
    glareTimers.set(w, left);
    return;
  }
  glareTimers.set(w, GLARE_TICK);
  if (!w.night) return;
  const range = Balance.perception.vision.flashlight.range * w.grid.tileSize;
  const sec = nvgCfg().flare.flashlightSec;
  for (const src of w.characters) {
    if (!src.alive || !src.flashlightOn || !w.hasFlashlight(src)) continue;
    for (const tgt of w.spatial.queryRadius(src.x, src.y, range)) {
      if (tgt === src || !tgt.alive || !tgt.health || !nvgActive(w, tgt)) continue;
      if (flashlightInFace(w, src, tgt)) addEffect(tgt.health, 'nvgFlare', sec, 1);
    }
  }
}
