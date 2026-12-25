/**
 * Движение персонажей: скорость по стойке/бегу/прицеливанию/поверхности/весу, коллизии,
 * выносливость ног, шаги как звуковые события (громкость зависит от скорости, поверхности,
 * веса и приседа), шорох кустов, выглядывание из-за укрытия.
 */
import { angleDiff, clamp, degToRad, rotateTowards } from '../../core/math';
import type { PlayerBalance, WorldBalance } from '../../config/GameData';
import { moveCircle } from '../world/Collision';
import { raycast } from '../world/Raycast';
import type { WorldGrid } from '../world/WorldGrid';
import type { SoundSystem, SoundType } from '../perception/SoundSystem';
import type { Character } from './Character';
import { shieldSpeedFactor } from '../combat/Shield';

export interface MovementHooks {
  /** Доп. множитель скорости (ранения, перегруз, стимуляторы). */
  speedMult(ch: Character): number;
  /** Можно ли бежать (переломы, «чёрные» ноги, тяжёлый перегруз). */
  canSprint(ch: Character): boolean;
  /** Множитель расхода выносливости (перегруз). */
  staminaDrainMult(ch: Character): number;
  /** Множитель восстановления выносливости (стимуляторы, навык). */
  staminaRegenMult(ch: Character): number;
  /** Множитель громкости шагов (навык скрытности). */
  stepNoiseMult(ch: Character): number;
  /** Действие (лечение, обыск) замедляет движение. */
  busy(ch: Character): boolean;
}

export interface MovementContext {
  grid: WorldGrid;
  sounds: SoundSystem;
  time: number;
  player: PlayerBalance;
  world: WorldBalance;
  noclip: boolean;
  /** Смещение точки обзора при выглядывании (тайлы). */
  leanOffset: number;
  hooks: MovementHooks;
}

export function updateMovement(ch: Character, dt: number, ctx: MovementContext): void {
  const pb = ctx.player;
  const ts = ctx.grid.tileSize;
  const it = ch.intent;

  // --- Поворот (всегда за мышью / взглядом, в том числе на бегу) ---
  const turn = degToRad(ch.turnRateDeg ?? (ch.aiming ? pb.speeds.aimTurnRateDeg : pb.speeds.turnRateDeg)) * dt;
  ch.facing = rotateTowards(ch.facing, it.lookAngle, turn);

  // --- Прицеливание / бег ---
  const moveLen = Math.hypot(it.moveX, it.moveY);
  const mx = moveLen > 0 ? it.moveX / moveLen : 0;
  const my = moveLen > 0 ? it.moveY / moveLen : 0;
  const moveAngle = Math.atan2(my, mx);
  const relMove = moveLen > 0 ? Math.abs(angleDiff(ch.facing, moveAngle)) : 0;
  const wantSprint = it.sprint && moveLen > 0 && relMove < degToRad(70) && !it.aim && ch.lean === 0;
  const canSprint = ch.canSprint && !ch.legsExhausted && ctx.hooks.canSprint(ch) && !ctx.hooks.busy(ch);
  ch.sprinting = wantSprint && canSprint;
  if (ch.sprinting && ch.stance !== 'stand') ch.stance = 'stand';
  ch.aiming = it.aim && !ch.sprinting;

  // --- Скорость ---
  let speed = ch.stance === 'crouch' ? pb.speeds.crouch : ch.stance === 'prone' ? pb.speeds.prone : pb.speeds.walk;
  if (ch.sprinting) speed = pb.speeds.sprint;
  if (ch.aiming) speed *= pb.speeds.aimMult;
  if (relMove > degToRad(110)) speed *= pb.speeds.backwardMult;
  else if (relMove > degToRad(60)) speed *= pb.speeds.strafeMult;
  if (ctx.hooks.busy(ch)) speed *= pb.speeds.actionMult;
  const tx = ctx.grid.toTile(ch.x);
  const ty = ctx.grid.toTile(ch.y);
  const surface = ctx.grid.surfaceAt(tx, ty);
  speed *= surface.speed;
  const inBush = ctx.grid.isBush(tx, ty);
  if (inBush) speed *= ctx.world.vegetation.bush.speedMult;
  speed *= ctx.hooks.speedMult(ch) * ch.speedMult * shieldSpeedFactor(ch.shield, ctx.time);
  const targetVx = mx * speed * ts;
  const targetVy = my * speed * ts;
  const k = clamp(pb.speeds.accel * dt, 0, 1);
  ch.vx += (targetVx - ch.vx) * k;
  ch.vy += (targetVy - ch.vy) * k;
  if (moveLen === 0 && Math.hypot(ch.vx, ch.vy) < 2) {
    ch.vx = 0;
    ch.vy = 0;
  }

  // --- Перемещение с коллизиями ---
  const ox = ch.x;
  const oy = ch.y;
  const p = { x: ch.x, y: ch.y };
  if (ctx.noclip) {
    p.x += ch.vx * dt;
    p.y += ch.vy * dt;
  } else moveCircle(ctx.grid, p, ch.radius, ch.vx * dt, ch.vy * dt);
  ch.x = clamp(p.x, ch.radius, ctx.grid.pixelWidth - ch.radius);
  ch.y = clamp(p.y, ch.radius, ctx.grid.pixelHeight - ch.radius);
  const moved = Math.hypot(ch.x - ox, ch.y - oy);
  ch.speed = dt > 0 ? moved / dt : 0;
  ch.moving = moved > 0.05;

  // --- Выносливость ног ---
  const st = pb.stamina;
  if (ch.sprinting && ch.moving) {
    ch.legs -= st.sprintDrain * ctx.hooks.staminaDrainMult(ch) * dt;
    if (ch.legs <= 0) {
      ch.legs = 0;
      ch.legsExhausted = true;
    }
  } else {
    const regen = (ch.moving ? st.legsRegen : st.legsRegenStill) * ctx.hooks.staminaRegenMult(ch);
    ch.legs = Math.min(ch.legsMax, ch.legs + regen * dt);
    if (ch.legsExhausted && ch.legs >= st.legsExhaustedRecover) ch.legsExhausted = false;
  }
  // Одышка — громкий звук
  if (ch.legsExhausted || ch.armsExhausted) {
    ch.breathTimer -= dt;
    if (ch.breathTimer <= 0) {
      ch.breathTimer = st.breathSoundInterval;
      ctx.sounds.emit('breath', ch.x, ch.y, ch.id, ctx.time);
    }
  }

  // --- Шаги ---
  if (ch.moving) {
    ch.stepAccum += moved / ts;
    const fs = pb.footsteps;
    const stride = ch.sprinting ? fs.sprintStrideMeters : ch.stance !== 'stand' ? fs.crouchStrideMeters : fs.strideMeters;
    if (ch.stepAccum >= stride) {
      ch.stepAccum = 0;
      const type: SoundType = ch.sprinting ? 'step_sprint' : ch.stance !== 'stand' ? 'step_crouch' : 'step_walk';
      const weightMult = 1 + ch.weight * pb.weight.noisePerKg;
      const mult = surface.noise * weightMult * ctx.hooks.stepNoiseMult(ch) * ch.stepLoudness;
      ctx.sounds.emit(type, ch.x, ch.y, ch.id, ctx.time, { radiusMult: mult, tag: ch.stepProfile ? `${ch.stepProfile}:${surface.id}` : surface.id });
    }
  }
  // Шорох при входе в куст
  if (tx !== ch.lastTileX || ty !== ch.lastTileY) {
    if (inBush && ch.moving) ctx.sounds.emit('bush', ch.x, ch.y, ch.id, ctx.time, { radiusMult: ch.stance === 'stand' ? 1 : 0.5 });
    ch.lastTileX = tx;
    ch.lastTileY = ty;
  }
  ch.inBush = inBush;

  // --- Выглядывание ---
  const leanTarget = ch.sprinting ? 0 : it.lean;
  const ls = ctx.player.speeds.accel * 0.5 * dt;
  ch.lean += clamp(leanTarget - ch.lean, -ls, ls);
  updateEye(ch, ctx.grid, ctx.leanOffset);
}

/** Точка глаз/ствола: сдвиг вбок при выглядывании, не заходя в стену. */
export function updateEye(ch: Character, grid: WorldGrid, leanOffsetTiles: number): void {
  if (Math.abs(ch.lean) < 0.01) {
    ch.eyeX = ch.x;
    ch.eyeY = ch.y;
    return;
  }
  const side = ch.facing + (ch.lean > 0 ? Math.PI / 2 : -Math.PI / 2);
  const want = Math.abs(ch.lean) * leanOffsetTiles * grid.tileSize;
  const dx = Math.cos(side);
  const dy = Math.sin(side);
  const hit = raycast(grid, ch.x, ch.y, dx, dy, want + 4, (x, y) => grid.isSolid(x, y));
  const d = Math.max(0, Math.min(want, hit.dist - 5));
  ch.eyeX = ch.x + dx * d;
  ch.eyeY = ch.y + dy * d;
}
