/**
 * Определение части тела при попадании пули в круг персонажа (top-down адаптация):
 * берём угол прихода пули относительно направления взгляда цели → «спереди/сбоку/сзади»,
 * затем выбираем часть тела по взвешенной таблице. Голова — отдельный малый шанс,
 * растущий, если стрелок прицеливается и цель близко. Для головы выбирается подзона
 * (голова/уши/лицо) — от этого зависит, защищает ли шлем.
 *
 * При выглядывании из-за угла из укрытия торчат голова и плечо: попадание в эту часть
 * (круг вокруг точки глаз) — голова, грудь или рука со стороны наклона (resolveLeanHitZone).
 */
import { angleDiff, radToDeg } from '../../core/math';
import type { Rng } from '../../core/Rng';
import type { BodyPartId } from '../health/BodyParts';

export type HeadSubzone = 'head' | 'ears' | 'face';
export type HitSide = 'front' | 'side' | 'back';

export interface HitZoneConfig {
  front: Record<string, number>;
  side: Record<string, number>;
  back: Record<string, number>;
  sideAngleDeg: number;
  backAngleDeg: number;
  headBase: number;
  headAimBonus: number;
  headCloseBonus: number;
  closeMeters: number;
  headSubzones: Record<string, number>;
  /** Множитель шанса попасть в голову, когда ИИ стреляет по игроку. */
  aiVsPlayerHeadMult?: { regular: number; elite: number };
  /** Веса частей тела при попадании в высунувшиеся голову/плечо. */
  lean?: { head: number; thorax: number; arm: number };
}

export interface HitZoneResult {
  part: BodyPartId;
  sub: HeadSubzone | null;
  side: HitSide;
}

/**
 * bulletAngle — направление полёта пули; targetFacing — куда смотрит цель.
 */
export function hitSide(bulletAngle: number, targetFacing: number, cfg: HitZoneConfig): HitSide {
  const fromAngle = bulletAngle + Math.PI; // откуда пришла пуля
  const rel = Math.abs(radToDeg(angleDiff(targetFacing, fromAngle)));
  if (rel < cfg.sideAngleDeg) return 'front';
  if (rel < cfg.backAngleDeg) return 'side';
  return 'back';
}

export function headChance(cfg: HitZoneConfig, shooterAiming: boolean, distanceMeters: number): number {
  let c = cfg.headBase;
  if (shooterAiming) c += cfg.headAimBonus;
  if (distanceMeters < cfg.closeMeters) c += cfg.headCloseBonus * (1 - distanceMeters / cfg.closeMeters);
  return c;
}

function headSub(rng: Rng, cfg: HitZoneConfig): HeadSubzone {
  return rng.weighted(Object.entries(cfg.headSubzones), ([, w]) => w)[0] as HeadSubzone;
}

/** Попадание в высунувшуюся при выглядывании часть тела; lean > 0 — наклон вправо. */
export function resolveLeanHitZone(lean: number, rng: Rng, cfg: HitZoneConfig): HitZoneResult {
  const w = cfg.lean ?? { head: 40, thorax: 25, arm: 35 };
  const arm: BodyPartId = lean > 0 ? 'rightArm' : 'leftArm';
  const table: Array<[BodyPartId, number]> = [
    ['head', w.head],
    ['thorax', w.thorax],
    [arm, w.arm],
  ];
  const part = rng.weighted(table, ([, v]) => v)[0];
  return { part, sub: part === 'head' ? headSub(rng, cfg) : null, side: 'side' };
}

export function resolveHitZone(bulletAngle: number, targetFacing: number, shooterAiming: boolean, distanceMeters: number, rng: Rng, cfg: HitZoneConfig, headMult = 1): HitZoneResult {
  const side = hitSide(bulletAngle, targetFacing, cfg);
  if (rng.chance(headChance(cfg, shooterAiming, distanceMeters) * headMult)) return { part: 'head', sub: headSub(rng, cfg), side };
  const table = Object.entries(cfg[side]);
  const part = rng.weighted(table, ([, w]) => w)[0] as BodyPartId;
  return { part, sub: null, side };
}
