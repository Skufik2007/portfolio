/**
 * Боевая система рейда: оружие в руках персонажей (стрельба, отдача, разброс, режимы огня,
 * осечки/заклинивания, перезарядки, проверка магазина), нож, гранаты и снаряды.
 * Использует ту же модель урона/брони для игрока и ИИ.
 */
import { Balance, items, type CombatBalance } from '../../config/GameData';
import { G } from '../../core/GameState';
import { angleDiff, clamp, degToRad, dist, segmentCircle } from '../../core/math';
import { t } from '../../i18n';
import type { HitConfig, HitProjectileStats } from '../ballistics/ArmorSystem';
import { resolveHitZone, resolveLeanHitZone, type HitZoneConfig } from '../ballistics/HitZoneResolver';
import { computeWeaponStats, magFillWord, type EffectiveWeapon } from '../ballistics/WeaponStats';
import { effectValue, hasEffect, inPain, isBlack, addEffect, type BodyPartId, type HealthConfig } from '../health/BodyParts';
import { characterGrids, findAmmoStacks, findMagazines, autoPlace, detach, findLocation } from '../inventory/Equipment';
import { removeFromGrid } from '../inventory/Grid';
import type { BlastStats, FireMode, ItemDef, ItemInstance, RocketStats } from '../inventory/Item';
import { flareNvgAround, nvgActive, nvgCfg } from '../perception/NightVision';
import { lineOfSight } from '../world/Raycast';
import type { MaterialDef } from '../world/WorldGrid';
import type { Character, WeaponSlot } from '../raid/Character';
import type { RaidWorld } from '../raid/RaidWorld';
import { ProjectileSystem, type Projectile, type ProjectileConfig, type ImpactKind } from './Projectiles';
import { registerShieldHit, shieldActive, shieldCovers, shieldPierceChance } from './Shield';
import { RocketSystem, backblastIntensity, backblastReflects, blastFalloff, blastWallFactor, type Rocket, type RocketHost } from './Rockets';

export interface WeaponRuntime {
  cooldown: number;
  burstLeft: number;
  /** Для одиночного огня: спуск отпущен с прошлого выстрела. */
  triggerReset: boolean;
  /** Раскрытие разброса от отдачи (градусы). */
  bloom: number;
  /** Увод прицела от горизонтальной отдачи (градусы). */
  drift: number;
  /** Помпа/затвор: время до досыла следующего патрона. */
  cycleTimer: number;
  malfunction: null | 'misfire' | 'jam';
  /** 0..1 — насколько «вскинуто» оружие при прицеливании. */
  aimProgress: number;
  /** Задержка дыхания (прицельный выстрел): секунды неподвижного полного прицела. */
  steady: number;
  shots: number;
  lastShotTime: number;
  /** Кэш статов оружия. */
  statsFor: string;
  stats: EffectiveWeapon | null;
  meleeCooldown: number;
}

export interface Grenade {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  fuse: number;
  def: ItemDef;
  throwerId: string;
  /** Точка броска (для правила навеса). */
  airborne: number;
}

export interface SmokeState {
  x: number;
  y: number;
  r: number;
  maxR: number;
  remaining: number;
  total: number;
  flare: boolean;
}

export type WorldEffect =
  | { type: 'muzzle'; x: number; y: number; angle: number; suppressed: boolean; shooterId: string }
  | { type: 'impact'; x: number; y: number; impact: string; kind: ImpactKind }
  | { type: 'blood'; x: number; y: number; angle: number; amount: number }
  | { type: 'casing'; x: number; y: number; angle: number }
  | { type: 'explosion'; x: number; y: number; r: number; kind: string }
  | { type: 'backblast'; x: number; y: number; angle: number; length: number }
  | { type: 'melee'; x: number; y: number; angle: number };

const FIRE_MODE_KEYS: Record<FireMode, string> = { single: 'raid.modeSingle', burst: 'raid.modeBurst', auto: 'raid.modeAuto' };

export class CombatSystem {
  readonly projectiles: ProjectileSystem;
  /** Ракеты гранатомётов. */
  readonly rockets = new RocketSystem();
  private readonly rocketHost: RocketHost;
  readonly grenades: Grenade[] = [];
  readonly smokes: SmokeState[] = [];
  private grenadeSeq = 0;
  readonly cfg: CombatBalance = Balance.combat;
  readonly hitCfg: HitConfig;
  private readonly ts: number;

  constructor(private readonly w: RaidWorld) {
    this.ts = w.grid.tileSize;
    const c = this.cfg;
    const pc: ProjectileConfig = {
      maxRangePx: c.bullets.maxRangeMeters * this.ts,
      minSpeedPx: c.bullets.minSpeedMps * c.bullets.speedScale * this.ts,
      dragPerPx: c.bullets.dragPerMeter / this.ts,
      damageFalloff: c.bullets.damageFalloff,
      penetrationFalloff: c.bullets.penetrationFalloff,
      ignoreShooterSeconds: c.bullets.ignoreShooterSeconds,
      lowCover: {
        blockChance: c.lowCover.blockChance,
        crouchBonus: c.lowCover.crouchBonus,
        shooterAdjacentPx: c.lowCover.shooterAdjacentMeters * this.ts,
        protectPx: c.lowCover.protectMeters * this.ts,
      },
      ricochet: { maxGrazingRad: degToRad(c.ricochet.maxGrazingDeg), speedKeep: c.ricochet.speedKeep, damageKeep: c.ricochet.damageKeep },
    };
    this.projectiles = new ProjectileSystem(pc);
    this.hitCfg = {
      penetration: c.penetration,
      health: Balance.health as unknown as HealthConfig,
      armorMaterials: Balance.armorMaterials,
      fragmentationMult: 1.5,
    };
    this.rocketHost = {
      grid: w.grid,
      time: 0,
      charactersAlong: (x0, y0, x1, y1) => w.projectileHost.charactersAlong(x0, y0, x1, y1),
      onDetonate: (r, x, y) => this.explode(x, y, r.stats.blast, r.shooterId, r.weaponId, r.ammoId),
      onDud: (r, x, y, hit) => this.rocketDud(r, x, y, hit),
    };
  }

  // ============================================================
  // Состояние оружия
  // ============================================================
  runtime(ch: Character): WeaponRuntime {
    let rt = ch.tags.weapon as WeaponRuntime | undefined;
    if (!rt) {
      rt = { cooldown: 0, burstLeft: 0, triggerReset: true, bloom: 0, drift: 0, cycleTimer: 0, malfunction: null, aimProgress: 0, steady: 0, shots: 0, lastShotTime: -99, statsFor: '', stats: null, meleeCooldown: 0 };
      ch.tags.weapon = rt;
    }
    return rt;
  }

  weaponStats(ch: Character): EffectiveWeapon | null {
    const wpn = ch.activeWeapon;
    if (!wpn || !items().get(wpn.id).weapon) return null;
    const rt = this.runtime(ch);
    const key = `${wpn.uid}:${Object.values(wpn.mods ?? {})
      .map((m) => m?.id ?? '-')
      .join(',')}:${wpn.mag?.id ?? '-'}`;
    if (rt.statsFor !== key || !rt.stats) {
      rt.stats = computeWeaponStats(items(), wpn, this.cfg.recoil.noStockMult);
      rt.statsFor = key;
    }
    return rt.stats;
  }

  /** Текущий разброс (градусы, полный угол от оси до края). */
  currentSpread(ch: Character): number {
    const s = this.weaponStats(ch);
    const rt = this.runtime(ch);
    const sp = this.cfg.spread;
    if (!s) return sp.hipBaseDeg;
    const laser = s.laser || (s.irLaser && nvgActive(this.w, ch));
    let hip = sp.hipBaseDeg * (s.w.class === 'pistol' ? sp.pistolHipMult : 1) * (laser ? sp.laserHipMult : 1);
    let aim = Math.max(sp.aimMinDeg, s.accuracyMoa * sp.moaToDeg) * (s.scope?.aimSpreadMult ?? 1);
    if (s.w.class === 'shotgun') {
      hip *= 0.8;
      aim *= 1.5;
    }
    let spread = hip + (aim - hip) * rt.aimProgress;
    if (ch.sprinting) spread += sp.sprintAddDeg;
    else if (ch.moving) spread += sp.movingAddDeg * (ch.aiming ? 0.5 : 1);
    spread *= ch.stance === 'crouch' ? sp.crouchMult : ch.stance === 'prone' ? sp.proneMult : 1;
    spread += rt.bloom;
    spread += this.healthSpreadAdd(ch);
    if (ch.armsExhausted) spread += sp.armsExhaustedAddDeg;
    // стрельба из-за щита одной рукой — хуже точность
    if (shieldActive(ch.shield)) spread *= 1 + ch.shield.cfg.accuracyPenaltyWithShield;
    return spread;
  }

  private healthSpreadAdd(ch: Character): number {
    const h = ch.health;
    if (!h) return 0;
    const sp = this.cfg.spread;
    let add = 0;
    if (inPain(h)) add += sp.painAddDeg;
    if (hasEffect(h, 'tremor')) add += sp.tremorAddDeg;
    for (const arm of ['leftArm', 'rightArm'] as BodyPartId[]) {
      if (isBlack(h.parts[arm])) add += sp.blackArmAddDeg;
      else if (h.parts[arm].fracture) add += sp.brokenArmAddDeg;
    }
    return add;
  }

  /** Направление ствола с учётом увода от отдачи. */
  /**
   * Дульный срез в мире: оружие у правого плеча (пистолет — по центру, у босса — из-за края щита),
   * как его рисует CharacterView. Если ствол упёрся в стену — пуля вылетает от глаз (не сквозь стену).
   */
  muzzlePoint(ch: Character, angle: number, s: EffectiveWeapon): { x: number; y: number } {
    const pistol = s.w.class === 'pistol';
    const side = ch.shield ? 15 : pistol ? 1.5 : ch.aiming ? 6 : 7.5;
    const back = pistol ? (ch.shield ? 8 : 7) : ch.aiming ? -4 : -6;
    const fwd = back + s.length;
    const c = Math.cos(angle);
    const sn = Math.sin(angle);
    const x = ch.eyeX + c * fwd - sn * side;
    const y = ch.eyeY + sn * fwd + c * side;
    const g = this.w.grid;
    if (g.isSolid(g.toTile(x), g.toTile(y)) || !lineOfSight(g, ch.eyeX, ch.eyeY, x, y, (tx, ty) => g.isSolid(tx, ty))) return { x: ch.eyeX, y: ch.eyeY };
    return { x, y };
  }

  aimAngle(ch: Character): number {
    return ch.facing + degToRad(this.runtime(ch).drift);
  }

  // ============================================================
  // Кадр
  // ============================================================
  update(dt: number): void {
    for (const ch of this.w.characters) {
      if (!ch.alive) continue;
      this.updateCharacterWeapon(ch, dt);
    }
    this.projectiles.update(dt, this.w.projectileHost);
    this.rocketHost.time = this.w.time;
    this.rockets.update(dt, this.rocketHost);
    this.updateGrenades(dt);
    this.updateSmokes(dt);
  }

  private updateCharacterWeapon(ch: Character, dt: number): void {
    const rt = this.runtime(ch);
    const s = this.weaponStats(ch);
    const rc = this.cfg.recoil;
    rt.cooldown = Math.max(0, rt.cooldown - dt);
    rt.meleeCooldown = Math.max(0, rt.meleeCooldown - dt);
    const ergo = s?.ergonomics ?? 50;
    const recover = rc.bloomRecoverBase + ergo * rc.bloomRecoverPerErgo;
    rt.bloom *= Math.exp(-recover * dt);
    rt.drift *= Math.exp(-rc.driftRecover * dt);
    // Вскидка при прицеливании
    const sp = this.cfg.spread;
    // гранатомёт: подготовка к выстрелу — launcher.aimTime; начало — со звуком (слышат все рядом)
    const aimTime = s?.w.launcher ? s.w.launcher.aimTime : Math.max(0.15, sp.aimTimeBase + ergo * sp.aimTimePerErgo);
    if (ch.aiming && s) {
      if (s.w.launcher && rt.aimProgress === 0 && ch.activeWeapon?.chamber) this.w.sounds.emit('pzf_arm', ch.x, ch.y, ch.id, this.w.time);
      rt.aimProgress = Math.min(1, rt.aimProgress + dt / aimTime);
    } else rt.aimProgress = Math.max(0, rt.aimProgress - dt * 4);
    // задержка дыхания: стоишь и держишь полный прицел — выстрел «собирается»
    if (s?.w.marksman && ch.aiming && rt.aimProgress >= 1 && !ch.moving) rt.steady = Math.min(s.w.marksman.steadySec, rt.steady + dt);
    else rt.steady = 0;
    // Выносливость рук при прицеливании
    const st = Balance.player.stamina;
    if (ch.aiming && s) {
      const wt = s.def.weight;
      ch.arms -= (st.armsAimDrainBase + wt * st.armsAimDrainPerWeightKg) * (1 - ergo / 200) * dt;
      if (ch.arms <= 0) {
        ch.arms = 0;
        ch.armsExhausted = true;
      }
    } else {
      ch.arms = Math.min(ch.armsMax, ch.arms + st.armsRegen * dt);
      if (ch.armsExhausted && ch.arms >= st.armsExhaustedRecover) ch.armsExhausted = false;
    }
    // Досыл после помпы/затвора
    if (rt.cycleTimer > 0) {
      rt.cycleTimer -= dt;
      if (rt.cycleTimer <= 0) {
        rt.cycleTimer = 0;
        const wpn = ch.activeWeapon;
        if (wpn && !wpn.chamber) {
          this.feedChamber(wpn);
          this.w.sounds.emit('reload', ch.x, ch.y, ch.id, this.w.time, { radiusMult: 0.6, tag: s?.w.class === 'shotgun' ? 'pump' : 'bolt' });
        }
      }
    }
    // Спуск
    const it = ch.intent;
    const wpn = ch.activeWeapon;
    if (!wpn) return;
    const def = items().get(wpn.id);
    if (def.melee) {
      if (it.firePressed) this.meleeAttack(ch, def);
      if (!it.fire) rt.triggerReset = true;
      return;
    }
    // Быстрый клик (нажали и отпустили между кадрами) тоже считается выстрелом;
    // начатая очередь отстреливается до конца.
    if (s && (it.fire || it.firePressed || rt.burstLeft > 0)) this.tryFire(ch, wpn, s, rt);
    if (!it.fire) rt.triggerReset = true;
  }

  // ============================================================
  // Стрельба
  // ============================================================
  canFire(ch: Character): boolean {
    if (!ch.alive || ch.sprinting) return false;
    if (ch.action?.blocksFire) return false;
    return true;
  }

  private tryFire(ch: Character, wpn: ItemInstance, s: EffectiveWeapon, rt: WeaponRuntime): void {
    if (!this.canFire(ch)) {
      // Выстрел прерывает поштучную зарядку встроенного магазина
      if (ch.action?.kind === 'load_internal' && ch.intent.firePressed) this.w.cancelAction(ch);
      return;
    }
    if (rt.cooldown > 0 || rt.cycleTimer > 0) return;
    // гранатомёт стреляет только после полной подготовки (прицеливание launcher.aimTime)
    if (s.w.launcher && wpn.chamber && (!ch.aiming || rt.aimProgress < 1)) {
      if (ch.isPlayer && ch.intent.firePressed) this.w.notifyPlayer(t('raid.launcherAim', { s: s.w.launcher.aimTime.toFixed(1) }));
      return;
    }
    const mode = wpn.fireMode ?? 'single';
    const trigger = ch.intent.fire || ch.intent.firePressed;
    if (mode === 'single' && (!rt.triggerReset || !trigger)) return;
    if (mode === 'auto' && !trigger) return;
    if (mode === 'burst' && rt.burstLeft <= 0) {
      if (!rt.triggerReset || !trigger) return;
      rt.burstLeft = s.w.burstCount ?? 3;
    }
    rt.triggerReset = false;
    if (rt.malfunction) {
      rt.burstLeft = 0;
      if (ch.intent.firePressed) this.dryFire(ch, rt);
      return;
    }
    if (!wpn.chamber) {
      rt.burstLeft = 0;
      if (!ch.intent.firePressed) return;
      // Патронник пуст, но магазин заряжен — передёрнуть затвор
      if ((wpn.mag?.ammo?.length ?? 0) > 0 || (wpn.ammo?.length ?? 0) > 0) this.rackBolt(ch, wpn);
      else this.dryFire(ch, rt);
      return;
    }
    this.fireRound(ch, wpn, s, rt);
    if (mode === 'burst') rt.burstLeft--;
  }

  private dryFire(ch: Character, rt: WeaponRuntime): void {
    rt.cooldown = 0.25;
    this.w.sounds.emit('dryfire', ch.x, ch.y, ch.id, this.w.time);
    if (ch.isPlayer && rt.malfunction) this.w.notifyPlayer(rt.malfunction === 'misfire' ? t('raid.misfire') : t('raid.jammed'));
  }

  /** Шанс задержки: износ оружия, качество патрона, магазин. */
  malfunctionChance(wpn: ItemInstance, ammoDef: ItemDef): number {
    const m = this.cfg.malfunction;
    const def = items().get(wpn.id);
    const durFrac = (wpn.dur ?? 100) / (wpn.maxDur ?? def.weapon?.durability ?? 100);
    const wear = Math.pow(1 - clamp(durFrac, 0, 1), m.wearCurve) * m.wearChanceMax;
    const magMult = wpn.mag ? (items().get(wpn.mag.id).magazine?.malfunctionMult ?? 1) : 1;
    return (m.baseChance + wear) * (ammoDef.ammo?.misfireMult ?? 1) * magMult;
  }

  private fireRound(ch: Character, wpn: ItemInstance, s: EffectiveWeapon, rt: WeaponRuntime): void {
    const db = items();
    const ammoId = wpn.chamber as string;
    const ammoDef = db.get(ammoId);
    const ammo = ammoDef.ammo;
    if (!ammo) {
      wpn.chamber = null;
      return;
    }
    // Задержка / осечка
    if (this.w.rng.chance(this.malfunctionChance(wpn, ammoDef))) {
      rt.malfunction = this.w.rng.chance(this.cfg.malfunction.misfireShare) ? 'misfire' : 'jam';
      this.dryFire(ch, rt);
      return;
    }
    if (ammo.rocket) {
      this.fireRocket(ch, wpn, s, rt, ammoId, ammo.rocket);
      return;
    }
    wpn.chamber = null;
    const spreadDeg = this.currentSpread(ch);
    const base = this.aimAngle(ch);
    const pellets = ammo.pellets ?? 1;
    const speed = ammo.speed * s.velocityMult * this.cfg.bullets.speedScale * this.ts;
    const mp = this.muzzlePoint(ch, base, s);
    const mk = s.w.marksman;
    const headMult = mk ? 1 + (mk.headMultMax - 1) * Math.min(1, rt.steady / mk.steadySec) : undefined;
    rt.steady = 0;
    for (let i = 0; i < pellets; i++) {
      let a = base + degToRad(clamp(this.w.rng.gauss(0, spreadDeg * 0.5), -spreadDeg, spreadDeg));
      if (pellets > 1) {
        const sd = (ammo.spreadDeg ?? 5) * (s.w.pelletSpreadMult ?? 1);
        a += degToRad(this.w.rng.range(-sd, sd) * 0.5);
      }
      this.projectiles.spawn({
        x: mp.x,
        y: mp.y,
        dx: Math.cos(a),
        dy: Math.sin(a),
        speed: speed * this.w.rng.range(0.97, 1.03),
        damage: ammo.damage,
        penetration: ammo.penetration,
        armorDamage: ammo.armorDamage,
        lightBleed: ammo.lightBleedChance,
        heavyBleed: ammo.heavyBleedChance,
        frag: ammo.fragmentationChance,
        ricochetChance: ammo.ricochetChance,
        tracer: ammo.tracer,
        fragment: false,
        shooterId: ch.id,
        shooterAiming: ch.aiming && rt.aimProgress > 0.6,
        headMult,
        stillHeadMult: mk?.stillTargetMult,
        weaponId: wpn.id,
        ammoId,
        born: this.w.time,
      });
    }
    // Досыл
    if (s.w.cycleTime) rt.cycleTimer = s.w.cycleTime;
    else this.feedChamber(wpn);
    // Отдача
    const rc = this.cfg.recoil;
    const skill = this.w.recoilSkillMult(ch);
    const stanceMult = ch.stance === 'crouch' ? rc.crouchMult : ch.stance === 'prone' ? rc.proneMult : 1;
    const aimMult = ch.aiming ? rc.aimMult : 1;
    const stimMult = 1 + (ch.health ? effectValue(ch.health, 'recoil') : 0);
    const mult = skill * stanceMult * aimMult * (ammo.recoilMult ?? 1) * stimMult;
    rt.bloom = Math.min(rc.bloomMaxDeg, rt.bloom + s.verticalRecoil * rc.verticalToBloomDeg * mult);
    rt.drift += this.w.rng.gauss(0, 1) * s.horizontalRecoil * rc.horizontalToDriftDeg * mult;
    rt.cooldown = s.interval;
    rt.shots++;
    rt.lastShotTime = this.w.time;
    // Износ
    wpn.dur = Math.max(1, (wpn.dur ?? 100) - this.cfg.malfunction.wearPerShot);
    // Звук и эффекты
    const soundTag = s.w.soundTag ?? (s.w.class === 'pistol' || s.w.class === 'smg' ? 'pistol' : s.w.class === 'shotgun' ? 'shotgun' : s.w.class === 'sniper' ? 'heavy' : 'rifle');
    const supp = s.suppressed;
    this.w.sounds.emit(supp ? 'gunshot_supp' : 'gunshot', ch.eyeX, ch.eyeY, ch.id, this.w.time, { suppressed: supp, tag: soundTag, radiusMult: supp && ammo.subsonic ? 0.7 : 1 });
    this.w.effects.push({ type: 'muzzle', x: mp.x, y: mp.y, angle: base, suppressed: supp, shooterId: ch.id });
    if (!s.w.cycleTime) this.w.effects.push({ type: 'casing', x: ch.x, y: ch.y, angle: ch.facing + Math.PI / 2 });
    G.bus.emit('shot_fired', { shooterId: ch.id, x: ch.x, y: ch.y, angle: base, weaponId: wpn.id, ammoId, suppressed: supp });
  }

  // ============================================================
  // Гранатомёт: ракета, взрыв, реактивная струя
  // ============================================================
  private fireRocket(ch: Character, wpn: ItemInstance, s: EffectiveWeapon, rt: WeaponRuntime, ammoId: string, rocket: RocketStats): void {
    wpn.chamber = null;
    const spreadDeg = this.currentSpread(ch);
    const a = this.aimAngle(ch) + degToRad(clamp(this.w.rng.gauss(0, spreadDeg * 0.5), -spreadDeg, spreadDeg));
    const mp = this.muzzlePoint(ch, a, s);
    this.rockets.launch({
      x: mp.x,
      y: mp.y,
      dx: Math.cos(a),
      dy: Math.sin(a),
      speedPx: rocket.speedMetersPerSec * this.ts,
      ammoId,
      weaponId: wpn.id,
      shooterId: ch.id,
      stats: rocket,
      born: this.w.time,
    });
    this.feedChamber(wpn);
    rt.bloom = Math.min(this.cfg.recoil.bloomMaxDeg, rt.bloom + s.verticalRecoil * this.cfg.recoil.verticalToBloomDeg);
    rt.cooldown = s.interval;
    rt.shots++;
    rt.lastShotTime = this.w.time;
    rt.aimProgress = 0;
    wpn.dur = Math.max(1, (wpn.dur ?? 100) - this.cfg.malfunction.wearPerShot * 10);
    // очень громко: слышно на всю локацию
    this.w.sounds.emit('rocket_launch', ch.eyeX, ch.eyeY, ch.id, this.w.time, { tag: 'rocket' });
    this.w.effects.push({ type: 'muzzle', x: mp.x, y: mp.y, angle: a, suppressed: false, shooterId: ch.id });
    this.backblast(ch, s);
    ch.markInventoryChanged();
    G.bus.emit('shot_fired', { shooterId: ch.id, x: ch.x, y: ch.y, angle: a, weaponId: wpn.id, ammoId, suppressed: false });
  }

  /** Реактивная струя: урон стоящим позади; стена вплотную позади отражает струю в стрелка. */
  private backblast(ch: Character, s: EffectiveWeapon): void {
    const bb = s.w.launcher?.backblast;
    if (!bb) return;
    const ts = this.ts;
    const back = ch.facing + Math.PI;
    this.w.effects.push({ type: 'backblast', x: ch.x + Math.cos(back) * ts * 0.5, y: ch.y + Math.sin(back) * ts * 0.5, angle: back, length: bb.lengthMeters * ts });
    const g = this.w.grid;
    for (const other of this.w.characters) {
      if (other === ch || !other.alive) continue;
      const k = backblastIntensity(ch.x, ch.y, ch.facing, other.x, other.y, bb, ts);
      if (k <= 0 || !lineOfSight(g, ch.x, ch.y, other.x, other.y, (x, y) => g.isSolid(x, y))) continue;
      this.blastHit(other, bb.damage * k, 8, 20, Math.atan2(ch.y - other.y, ch.x - other.x), dist(ch.x, ch.y, other.x, other.y), ch, s.def.id, bb.contusionSec * k);
    }
    if (backblastReflects(g, ch.x, ch.y, ch.facing, bb)) {
      this.blastHit(ch, bb.wallReflectDamage, 8, 20, back, ts * 0.5, ch, s.def.id, bb.contusionSec);
      if (ch.isPlayer) this.w.notifyPlayer(t('raid.backblastReflect'));
    }
  }

  /**
   * Взрыв (ракета): осколки, ударная волна по радиусу с убыванием, сквозь тонкие стены с ослаблением,
   * щит спереди держит волну; вспышка засвечивает ПНВ. attackerId — стрелявший (для урона и статистики).
   */
  explode(x: number, y: number, blast: BlastStats, attackerId: string, weaponId: string, ammoId = ''): void {
    const w = this.w;
    const ts = this.ts;
    const attacker = w.characterById(attackerId);
    const r = blast.radiusMeters * ts;
    w.sounds.emit('explosion', x, y, attackerId, w.time, { tag: 'rocket', radiusMult: 1.3 });
    w.effects.push({ type: 'explosion', x, y, r, kind: 'rocket' });
    const gc = this.cfg.grenades;
    for (let i = 0; i < blast.fragments; i++) {
      const a = w.rng.range(0, Math.PI * 2);
      this.projectiles.spawn({
        x,
        y,
        dx: Math.cos(a),
        dy: Math.sin(a),
        speed: gc.fragmentSpeedMps * this.cfg.bullets.speedScale * ts * w.rng.range(0.7, 1.25),
        damage: blast.fragmentDamage,
        penetration: blast.fragmentPenetration,
        armorDamage: 30,
        lightBleed: 0.45,
        heavyBleed: 0.2,
        frag: 0,
        ricochetChance: 0,
        tracer: false,
        fragment: true,
        shooterId: `blast_${w.time.toFixed(3)}`,
        ownerId: attackerId,
        shooterAiming: false,
        weaponId,
        ammoId,
        born: w.time,
      });
    }
    for (const ch of [...w.characters]) {
      if (!ch.alive || ch.tags.noHit) continue;
      const d = dist(ch.x, ch.y, x, y);
      const f = blastFalloff(blast, d / ts);
      if (f <= 0) continue;
      const k = blastWallFactor(w.grid, x, y, ch.x, ch.y, blast);
      if (k <= 0.02) continue;
      const dmg = blast.coreDamage * f * k;
      const from = Math.atan2(y - ch.y, x - ch.x);
      // взрыв перед щитом: щит держит ударную волну (осколки — отдельными снарядами)
      if (shieldActive(ch.shield) && shieldCovers(ch.facing, from, ch.shield.cfg.arcDeg)) {
        this.shieldImpact(ch, ch.x + Math.cos(ch.facing) * ch.shield.radiusPx, ch.y + Math.sin(ch.facing) * ch.shield.radiusPx, dmg, attacker);
        if (ch.health) addEffect(ch.health, 'contusion', blast.contusionSec * f * ch.shield.cfg.flashFrontMult, 1);
        continue;
      }
      this.blastHit(ch, dmg, blast.penetration, blast.armorDamagePct, from, d, attacker, weaponId, blast.contusionSec * f);
    }
    const fl = nvgCfg().flare;
    flareNvgAround(w, x, y, blast.nvgFlareRadiusMeters * ts, fl.explosionSec * 1.3);
  }

  /** Урон ударной волной: по телу (грудь, живот, руки, ноги) + контузия. */
  private blastHit(ch: Character, dmg: number, penetration: number, armorPct: number, fromAngle: number, distance: number, attacker: Character | null, weaponId: string, contusionSec: number): void {
    if (dmg <= 0) return;
    const parts: Array<[BodyPartId, number]> = [
      ['thorax', 0.28],
      ['stomach', 0.22],
      ['leftArm', 0.1],
      ['rightArm', 0.1],
      ['leftLeg', 0.15],
      ['rightLeg', 0.15],
    ];
    for (const [part, share] of parts) {
      if (!ch.alive) break;
      this.w.damageCharacter(ch, part, null, { damage: dmg * share, penetration, armorDamagePct: armorPct, lightBleedChance: 0.45, heavyBleedChance: 0.2, fragmentationChance: 0 }, { attacker, weaponId, ammoId: '', fromAngle, distance, cause: 'explosion' });
    }
    if (ch.alive && ch.health && contusionSec > 0) addEffect(ch.health, 'contusion', contusionSec, 1);
  }

  /** Невзведённая ракета: удар болванкой, без взрыва. */
  private rocketDud(r: Rocket, x: number, y: number, hit: Character | null): void {
    const w = this.w;
    w.effects.push({ type: 'impact', x, y, impact: 'metal', kind: 'stop' });
    w.sounds.emit('impact', x, y, r.shooterId, w.time, { tag: 'metal', radiusMult: 1.6 });
    if (!hit) return;
    const ammo = items().get(r.ammoId).ammo;
    const shooter = w.characterById(r.shooterId);
    if (shieldActive(hit.shield) && shieldCovers(hit.facing, Math.atan2(r.oy - hit.y, r.ox - hit.x), hit.shield.cfg.arcDeg)) {
      this.shieldImpact(hit, x, y, ammo?.damage ?? 40, shooter);
      return;
    }
    const zone = resolveHitZone(Math.atan2(r.dy, r.dx), hit.facing, true, dist(r.ox, r.oy, x, y) / this.ts, w.rng, this.cfg.hitZones as unknown as HitZoneConfig);
    w.damageCharacter(
      hit,
      zone.part,
      zone.sub,
      { damage: ammo?.damage ?? 40, penetration: ammo?.penetration ?? 10, armorDamagePct: ammo?.armorDamage ?? 30, lightBleedChance: ammo?.lightBleedChance ?? 0.2, heavyBleedChance: ammo?.heavyBleedChance ?? 0.1, fragmentationChance: 0 },
      { attacker: shooter, weaponId: r.weaponId, ammoId: r.ammoId, fromAngle: Math.atan2(-r.dy, -r.dx), distance: dist(r.ox, r.oy, x, y), cause: 'bullet' },
    );
  }

  /** Передёрнуть затвор: дослать патрон (действие с временем). */
  rackBolt(ch: Character, wpn: ItemInstance): void {
    if (ch.action) return;
    this.w.startAction(ch, {
      kind: 'chamber',
      label: '',
      duration: this.cfg.reload.chamberTime,
      slow: false,
      cancelOnSprint: false,
      blocksFire: true,
      onComplete: () => {
        this.feedChamber(wpn);
        this.w.sounds.emit('reload', ch.x, ch.y, ch.id, this.w.time, { radiusMult: 0.6, tag: 'bolt' });
      },
    });
  }

  /** Досылает патрон из магазина (или встроенного магазина) в патронник. */
  feedChamber(wpn: ItemInstance): void {
    if (wpn.chamber) return;
    if (wpn.mag?.ammo?.length) wpn.chamber = wpn.mag.ammo.pop() ?? null;
    else if (wpn.ammo?.length) wpn.chamber = wpn.ammo.pop() ?? null;
  }

  // ============================================================
  // Перезарядка, режим огня, задержки, проверка магазина
  // ============================================================
  private reloadTimeMult(ch: Character, s: EffectiveWeapon): number {
    let m = 1 - (s.ergonomics - 50) * this.cfg.reload.ergoTimeBonus;
    const h = ch.health;
    if (h) {
      const hc = Balance.health;
      for (const arm of ['leftArm', 'rightArm'] as BodyPartId[]) {
        if (isBlack(h.parts[arm])) m *= hc.blackPenalty.armReloadMult;
        else if (h.parts[arm].fracture) m *= hc.fracture.armReloadMult;
      }
    }
    return m * this.w.reloadSkillMult(ch);
  }

  /** R — быстрая перезарядка (магазин падает на землю); tactical — магазин убирается в разгрузку. */
  reload(ch: Character, tactical: boolean): boolean {
    const wpn = ch.activeWeapon;
    const s = this.weaponStats(ch);
    if (!wpn || !s || ch.action) return false;
    const db = items();
    const rt = this.runtime(ch);
    if (s.w.internalMag) return this.startInternalLoad(ch, wpn, s);
    const cands = findMagazines(db, ch.equipment, s.def, wpn.mag ?? undefined).filter((c) => (c.mag.ammo?.length ?? 0) > 0);
    if (!cands.length) {
      if (ch.isPlayer) this.w.notifyPlayer(t('raid.noAmmo'));
      return false;
    }
    const pick = cands[0];
    const needChamber = !wpn.chamber;
    const dur =
      s.w.reloadTime * (tactical ? this.cfg.reload.tacticalMult : 1) * (pick.slow ? this.cfg.reload.backpackMult : 1) * this.reloadTimeMult(ch, s) + (needChamber ? this.cfg.reload.chamberTime : 0);
    this.w.sounds.emit('reload', ch.x, ch.y, ch.id, this.w.time, { tag: 'mag_out' });
    this.w.startAction(ch, {
      kind: 'reload',
      label: t('raid.reloading'),
      duration: dur,
      slow: false,
      cancelOnSprint: true,
      blocksFire: true,
      onComplete: () => {
        const loc = findLocation(ch.equipment, pick.mag);
        if (!loc) return;
        detach(ch.equipment, loc, pick.mag);
        const old = wpn.mag;
        wpn.mag = pick.mag;
        if (old) {
          // старый магазин — обратно в разгрузку/карманы (место освободил новый); нет места — на землю
          const stored = autoPlace(db, characterGrids(ch.equipment, { includeBackpack: false }), old);
          if (!stored) {
            this.w.dropItem(ch, old);
            this.w.sounds.emit('mag_drop', ch.x, ch.y, ch.id, this.w.time);
          }
        }
        if (!wpn.chamber) this.feedChamber(wpn);
        rt.malfunction = null;
        ch.markInventoryChanged();
        this.w.sounds.emit('reload', ch.x, ch.y, ch.id, this.w.time, { tag: 'mag_in' });
      },
    });
    return true;
  }

  /** Поштучная зарядка встроенного магазина (помпа, болтовка). Прерывается выстрелом. */
  private startInternalLoad(ch: Character, wpn: ItemInstance, s: EffectiveWeapon): boolean {
    const cap = s.w.internalMag ?? 0;
    const stacks = findAmmoStacks(items(), ch.equipment, s.w.caliber);
    // у гранатомёта заряд один — тот, что в стволе
    const inside = (wpn.ammo?.length ?? 0) + (s.w.launcher && wpn.chamber ? 1 : 0);
    if (inside >= cap) {
      if (!wpn.chamber && wpn.ammo?.length) {
        this.feedChamber(wpn);
        if (wpn.chamber && s.w.cycleTime) this.w.sounds.emit('reload', ch.x, ch.y, ch.id, this.w.time, { radiusMult: 0.6, tag: s.w.class === 'shotgun' ? 'pump' : 'bolt' });
      }
      return false;
    }
    if (!stacks.length) {
      if (ch.isPlayer) this.w.notifyPlayer(t('raid.noAmmo'));
      return false;
    }
    // Предпочитаем тот же тип патрона, что уже внутри
    const pref = wpn.ammo?.[wpn.ammo.length - 1] ?? wpn.chamber;
    const stack = stacks.find((x) => x.item.id === pref) ?? stacks[0];
    // обойма: сразу пачкой (до clipSize патронов) за одно действие
    const perAction = Math.max(1, Math.min(s.w.clipSize ?? 1, cap - inside));
    this.w.startAction(ch, {
      kind: 'load_internal',
      label: t('raid.reloading'),
      // затвор ещё ходит после выстрела — сначала его цикл, потом патрон (звуки не путаются)
      duration: s.w.reloadTime * this.reloadTimeMult(ch, s) + this.runtime(ch).cycleTimer,
      slow: false,
      cancelOnSprint: true,
      blocksFire: !!s.w.clipSize || !!s.w.launcher,
      onComplete: () => {
        if (stack.item.count <= 0) return;
        const n = Math.min(perAction, stack.item.count);
        stack.item.count -= n;
        if (stack.item.count <= 0) removeFromGrid(stack.ref.grid, stack.item);
        wpn.ammo = wpn.ammo ?? [];
        for (let i = 0; i < n; i++) wpn.ammo.push(stack.item.id);
        ch.markInventoryChanged();
        this.w.sounds.emit('reload', ch.x, ch.y, ch.id, this.w.time, { radiusMult: 0.7, tag: 'round_in' });
        const rt = this.runtime(ch);
        // ствол пуст — дослать затвором (со звуком затвора)
        if (!wpn.chamber && rt.cycleTimer <= 0) {
          this.feedChamber(wpn);
          if (wpn.chamber && s.w.cycleTime) this.w.sounds.emit('reload', ch.x, ch.y, ch.id, this.w.time, { radiusMult: 0.6, tag: s.w.class === 'shotgun' ? 'pump' : 'bolt' });
        }
        // продолжаем, пока есть место и патроны
        if (!ch.intent.fire) this.startInternalLoad(ch, wpn, s);
      },
    });
    return true;
  }

  cycleFireMode(ch: Character): FireMode | null {
    const wpn = ch.activeWeapon;
    const s = this.weaponStats(ch);
    if (!wpn || !s || s.fireModes.length < 2) return null;
    const i = s.fireModes.indexOf(wpn.fireMode ?? s.fireModes[0]);
    wpn.fireMode = s.fireModes[(i + 1) % s.fireModes.length];
    this.w.sounds.emit('dryfire', ch.x, ch.y, ch.id, this.w.time, { radiusMult: 0.4 });
    return wpn.fireMode;
  }

  fireModeName(mode: FireMode): string {
    return t(FIRE_MODE_KEYS[mode]);
  }

  fixMalfunction(ch: Character): boolean {
    const rt = this.runtime(ch);
    const wpn = ch.activeWeapon;
    if (!rt.malfunction || !wpn || ch.action) return false;
    this.w.startAction(ch, {
      kind: 'fix',
      label: t('raid.fixing'),
      duration: this.cfg.malfunction.fixTime,
      slow: false,
      cancelOnSprint: true,
      blocksFire: true,
      onComplete: () => {
        // Проблемный патрон выбрасывается
        wpn.chamber = null;
        rt.malfunction = null;
        this.feedChamber(wpn);
        this.w.sounds.emit('reload', ch.x, ch.y, ch.id, this.w.time, { tag: 'bolt' });
      },
    });
    return true;
  }

  /** Alt+R — приблизительная проверка патронов в магазине. */
  checkMagazine(ch: Character): boolean {
    const wpn = ch.activeWeapon;
    const s = this.weaponStats(ch);
    if (!wpn || !s || ch.action) return false;
    this.w.startAction(ch, {
      kind: 'check',
      label: t('raid.checking'),
      duration: this.cfg.reload.checkMagTime,
      slow: false,
      cancelOnSprint: true,
      blocksFire: true,
      onComplete: () => {
        const cap = s.w.internalMag ?? (wpn.mag ? (items().get(wpn.mag.id).magazine?.capacity ?? 1) : 0);
        const n = s.w.internalMag ? (wpn.ammo?.length ?? 0) : (wpn.mag?.ammo?.length ?? 0);
        if (ch.isPlayer) {
          if (!s.w.internalMag && !wpn.mag) this.w.notifyPlayer(t('raid.noMag'));
          else {
            const word = magFillWord(n, cap);
            const key = { full: 'raid.magFull', almostFull: 'raid.magAlmostFull', half: 'raid.magHalf', low: 'raid.magLow', empty: 'raid.magEmpty' }[word];
            this.w.notifyPlayer(t(key));
          }
        }
      },
    });
    return true;
  }

  switchWeapon(ch: Character, slot: WeaponSlot): boolean {
    if (ch.activeSlot === slot || !ch.equipment.slots[slot]) return false;
    if (ch.action && ch.action.kind !== 'switch') this.w.cancelAction(ch);
    const def = items().get((ch.equipment.slots[slot] as ItemInstance).id);
    const dur = def.weapon?.class === 'pistol' || def.melee ? this.cfg.reload.pistolSwitchTime : this.cfg.reload.weaponSwitchTime;
    this.w.startAction(ch, {
      kind: 'switch',
      label: '',
      duration: dur,
      slow: false,
      cancelOnSprint: false,
      blocksFire: true,
      onComplete: () => {
        ch.activeSlot = slot;
        const rt = this.runtime(ch);
        rt.bloom = 0;
        rt.drift = 0;
        // новое оружие вскидывается заново (у гранатомёта — полная подготовка к выстрелу)
        rt.aimProgress = 0;
        rt.malfunction = null;
        rt.cycleTimer = 0;
      },
    });
    return true;
  }

  // ============================================================
  // Нож
  // ============================================================
  private meleeAttack(ch: Character, def: ItemDef): void {
    const rt = this.runtime(ch);
    const m = def.melee;
    if (!m || rt.meleeCooldown > 0 || ch.action?.blocksFire || ch.sprinting) return;
    rt.meleeCooldown = m.cooldown;
    ch.arms = Math.max(0, ch.arms - this.cfg.melee.armsCost);
    this.w.sounds.emit('melee', ch.x, ch.y, ch.id, this.w.time);
    this.w.effects.push({ type: 'melee', x: ch.x, y: ch.y, angle: ch.facing });
    const range = m.range * this.ts + ch.radius;
    const half = degToRad(m.arcDeg / 2);
    for (const other of this.w.characters) {
      if (other === ch || !other.alive) continue;
      const d = dist(ch.x, ch.y, other.x, other.y);
      if (d > range + other.radius) continue;
      const ang = Math.atan2(other.y - ch.y, other.x - ch.x);
      if (Math.abs(angleDiff(ch.facing, ang)) > half) continue;
      if (!lineOfSight(this.w.grid, ch.x, ch.y, other.x, other.y, (x, y) => this.w.grid.isSolid(x, y))) continue;
      // удар спереди приходится в щит
      if (shieldActive(other.shield) && shieldCovers(other.facing, ang + Math.PI, other.shield.cfg.arcDeg)) {
        const r = other.shield.radiusPx;
        this.shieldImpact(other, other.x + Math.cos(ang + Math.PI) * r, other.y + Math.sin(ang + Math.PI) * r, m.damage, ch);
        break;
      }
      const zone = resolveHitZone(ang, other.facing, true, d / this.ts, this.w.rng, this.cfg.hitZones as unknown as HitZoneConfig);
      this.w.damageCharacter(
        other,
        zone.part,
        zone.sub,
        { damage: m.damage, penetration: m.penetration, armorDamagePct: 20, lightBleedChance: m.bleedChance, heavyBleedChance: m.bleedChance * 0.35, fragmentationChance: 0 },
        { attacker: ch, weaponId: def.id, ammoId: '', fromAngle: ang, distance: d, cause: 'melee' },
      );
      break;
    }
  }

  // ============================================================
  // Попадания снарядов
  // ============================================================
  onProjectileHit(p: Projectile, target: Character, x: number, y: number, lean = false): void {
    const shooter = this.w.characterById(p.ownerId ?? p.shooterId);
    const d = Math.hypot(x - p.ox, y - p.oy);
    const cur = ProjectileSystem.currentDamage(p, this.projectiles.cfg);
    const zones = this.cfg.hitZones as unknown as HitZoneConfig;
    // ИИ по игроку попадает в голову реже (боссы и свита — чаще обычных)
    const am = zones.aiVsPlayerHeadMult;
    let headMult = am && target.isPlayer && shooter && !shooter.isPlayer ? (shooter.faction === 'boss' || shooter.tags.squad ? am.elite : am.regular) : 1;
    // прицельный выстрел из винтовки: задержка дыхания и неподвижная цель
    headMult *= p.headMult ?? 1;
    if (p.stillHeadMult && !target.moving) headMult *= p.stillHeadMult;
    const leanZones = target.isPlayer && shooter && !shooter.isPlayer && zones.lean ? { ...zones, lean: { ...zones.lean, head: this.w.mode.aiLeanHeadWeight } } : zones;
    const zone = lean ? resolveLeanHitZone(target.lean, this.w.rng, leanZones) : resolveHitZone(Math.atan2(p.dy, p.dx), target.facing, p.shooterAiming, d / this.ts, this.w.rng, zones, headMult);
    const stats: HitProjectileStats = {
      damage: cur.damage,
      penetration: cur.penetration,
      armorDamagePct: p.armorDamage,
      lightBleedChance: p.lightBleed,
      heavyBleedChance: p.heavyBleed,
      fragmentationChance: p.frag,
    };
    this.w.damageCharacter(target, zone.part, zone.sub, stats, {
      attacker: shooter,
      weaponId: p.weaponId,
      ammoId: p.ammoId,
      fromAngle: Math.atan2(-p.dy, -p.dx),
      distance: d,
      cause: p.fragment ? 'fragment' : 'bullet',
    });
    this.w.effects.push({ type: 'blood', x, y, angle: Math.atan2(p.dy, p.dx), amount: stats.damage });
  }

  /**
   * Пуля/осколок попали в щит: урона носителю нет, искры и лязг, стаггер; иногда рикошет
   * (не у осколков). Рикошет не возвращается в носителя (Projectiles).
   */
  onShieldHit(p: Projectile, ch: Character, x: number, y: number): 'stop' | 'ricochet' | 'pierce' {
    const s = ch.shield;
    if (!s) return 'stop';
    const cur = ProjectileSystem.currentDamage(p, this.projectiles.cfg);
    // сильный (бронебойный) патрон пробивает щит и, ослабленный, летит дальше в носителя
    if (s.cfg.pierce && this.w.rng.chance(shieldPierceChance(s.cfg, cur.penetration))) {
      p.damage *= s.cfg.pierce.damageKeep;
      p.penetration *= s.cfg.pierce.penetrationKeep;
      this.shieldImpact(ch, x, y, cur.damage, this.w.characterById(p.shooterId), true);
      return 'pierce';
    }
    this.shieldImpact(ch, x, y, cur.damage, this.w.characterById(p.shooterId));
    if (!p.fragment && this.w.rng.chance(s.cfg.ricochetChance)) {
      p.speed *= s.cfg.ricochetSpeedKeep;
      p.damage *= 0.5;
      p.penetration *= 0.5;
      return 'ricochet';
    }
    return 'stop';
  }

  /** Общее для всех попаданий в щит (пуля, осколок, нож, взрыв). */
  private shieldImpact(ch: Character, x: number, y: number, damage: number, attacker: Character | null, pierced = false): void {
    const s = ch.shield;
    if (!s) return;
    registerShieldHit(s, this.w.time, damage);
    this.w.effects.push({ type: 'impact', x, y, impact: 'metal', kind: 'shield' });
    this.w.sounds.emit('impact', x, y, ch.id, this.w.time, { tag: pierced ? 'shield_pierce' : 'shield', radiusMult: 1.5 });
    for (const l of this.w.shieldListeners) l(ch, attacker, pierced);
  }

  onImpact(_p: Projectile, x: number, y: number, mat: MaterialDef, kind: ImpactKind): void {
    this.w.effects.push({ type: 'impact', x, y, impact: mat.impact, kind });
    if (kind === 'ricochet') this.w.sounds.emit('impact', x, y, 'world', this.w.time, { tag: 'metal', radiusMult: 1.2 });
    else if (this.w.rng.chance(0.5)) this.w.sounds.emit('impact', x, y, 'world', this.w.time, { tag: mat.impact });
  }

  // ============================================================
  // Гранаты
  // ============================================================
  /** Бросок гранаты с навесом в точку (tx,ty), ограниченную дальностью броска. */
  throwGrenade(ch: Character, item: ItemInstance, tx: number, ty: number): boolean {
    const def = items().get(item.id);
    if (!def.grenade || ch.action) return false;
    const gc = this.cfg.grenades;
    this.w.startAction(ch, {
      kind: 'throw',
      label: '',
      duration: gc.throwTime,
      slow: false,
      cancelOnSprint: true,
      blocksFire: true,
      onComplete: () => {
        const loc = findLocation(ch.equipment, item);
        if (!loc) return;
        if (item.count > 1) item.count--;
        else detach(ch.equipment, loc, item);
        ch.markInventoryChanged();
        const maxD = gc.maxThrowMeters * this.ts * (1 + this.w.strengthLevel(ch) * gc.strengthRangePerLevel);
        const dx = tx - ch.x;
        const dy = ty - ch.y;
        const d = clamp(Math.hypot(dx, dy), gc.minThrowMeters * this.ts, maxD);
        const a = Math.atan2(dy, dx);
        const speed = gc.throwSpeedMps * this.ts;
        // время полёта «по воздуху» — до точки прицеливания; затем катится с трением
        this.grenades.push({
          id: ++this.grenadeSeq,
          x: ch.x + Math.cos(a) * ch.radius,
          y: ch.y + Math.sin(a) * ch.radius,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          fuse: def.grenade?.fuse ?? 3,
          def,
          throwerId: ch.id,
          airborne: d / speed,
        });
        this.w.sounds.emit('grenade_bounce', ch.x, ch.y, ch.id, this.w.time, { radiusMult: 0.5 });
      },
    });
    return true;
  }

  private updateGrenades(dt: number): void {
    const g = this.w.grid;
    const gc = this.cfg.grenades;
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const gr = this.grenades[i];
      gr.fuse -= dt;
      const steps = 3;
      for (let s = 0; s < steps; s++) {
        const sdt = dt / steps;
        const nx = gr.x + gr.vx * sdt;
        const ny = gr.y + gr.vy * sdt;
        const blockX = g.isSolid(g.toTile(nx), g.toTile(gr.y)) && !(gr.airborne > 0 && g.materialAt(g.toTile(nx), g.toTile(gr.y))?.lowCover);
        const blockY = g.isSolid(g.toTile(gr.x), g.toTile(ny)) && !(gr.airborne > 0 && g.materialAt(g.toTile(gr.x), g.toTile(ny))?.lowCover);
        if (blockX) {
          gr.vx = -gr.vx * gc.bounceKeep;
          this.w.sounds.emit('grenade_bounce', gr.x, gr.y, gr.throwerId, this.w.time);
        } else gr.x = nx;
        if (blockY) {
          gr.vy = -gr.vy * gc.bounceKeep;
          this.w.sounds.emit('grenade_bounce', gr.x, gr.y, gr.throwerId, this.w.time);
        } else gr.y = ny;
      }
      if (gr.airborne > 0) gr.airborne -= dt;
      else {
        const k = Math.max(0, 1 - gc.groundFriction * dt);
        gr.vx *= k;
        gr.vy *= k;
      }
      if (gr.fuse <= 0) {
        this.grenades.splice(i, 1);
        this.detonate(gr);
      }
    }
  }

  private detonate(gr: Grenade): void {
    const def = gr.def.grenade;
    if (!def) return;
    const thrower = this.w.characterById(gr.throwerId);
    const ts = this.ts;
    const gc = this.cfg.grenades;
    switch (def.kind) {
      case 'frag': {
        this.w.sounds.emit('explosion', gr.x, gr.y, gr.throwerId, this.w.time);
        this.w.effects.push({ type: 'explosion', x: gr.x, y: gr.y, r: (def.radius ?? 5) * ts, kind: 'frag' });
        const n = def.fragments ?? 50;
        for (let i = 0; i < n; i++) {
          const a = this.w.rng.range(0, Math.PI * 2);
          this.projectiles.spawn({
            x: gr.x,
            y: gr.y,
            dx: Math.cos(a),
            dy: Math.sin(a),
            speed: gc.fragmentSpeedMps * this.cfg.bullets.speedScale * ts * this.w.rng.range(0.7, 1.2),
            damage: def.fragmentDamage ?? 25,
            penetration: def.fragmentPenetration ?? 10,
            armorDamage: 30,
            lightBleed: 0.4,
            heavyBleed: 0.15,
            frag: 0,
            ricochetChance: 0,
            tracer: false,
            fragment: true,
            shooterId: `grenade_${gr.id}`,
            ownerId: gr.throwerId,
            shooterAiming: false,
            weaponId: gr.def.id,
            ammoId: '',
            born: this.w.time,
          });
        }
        // Ударная волна рядом с эпицентром
        const core = gc.explosionDamageRadiusMeters * ts;
        for (const ch of this.w.characters) {
          if (!ch.alive || ch.tags.noHit) continue;
          const d = dist(ch.x, ch.y, gr.x, gr.y);
          if (d > core || !lineOfSight(this.w.grid, gr.x, gr.y, ch.x, ch.y, (x, y) => this.w.grid.isSolid(x, y))) continue;
          const dmg = gc.explosionCoreDamage * (1 - d / core);
          // взрыв перед щитом: щит принимает ударную волну (осколки — отдельными снарядами)
          if (shieldActive(ch.shield) && shieldCovers(ch.facing, Math.atan2(gr.y - ch.y, gr.x - ch.x), ch.shield.cfg.arcDeg)) {
            this.shieldImpact(ch, ch.x + Math.cos(ch.facing) * ch.shield.radiusPx, ch.y + Math.sin(ch.facing) * ch.shield.radiusPx, dmg, thrower);
            if (ch.health) addEffect(ch.health, 'contusion', 5 * ch.shield.cfg.flashFrontMult, 1);
            continue;
          }
          for (const part of ['leftLeg', 'rightLeg', 'stomach'] as BodyPartId[])
            this.w.damageCharacter(ch, part, null, { damage: dmg / 3, penetration: 5, armorDamagePct: 20, lightBleedChance: 0.3, heavyBleedChance: 0.1, fragmentationChance: 0 }, { attacker: thrower, weaponId: gr.def.id, ammoId: '', fromAngle: Math.atan2(gr.y - ch.y, gr.x - ch.x), distance: d, cause: 'explosion' });
          if (ch.health) addEffect(ch.health, 'contusion', 5, 1);
        }
        const fl = nvgCfg().flare;
        flareNvgAround(this.w, gr.x, gr.y, fl.explosionRadiusMeters * ts, fl.explosionSec);
        break;
      }
      case 'flash': {
        this.w.sounds.emit('flashbang', gr.x, gr.y, gr.throwerId, this.w.time);
        this.w.effects.push({ type: 'explosion', x: gr.x, y: gr.y, r: (def.radius ?? 8) * ts, kind: 'flash' });
        const range = gc.flashRangeMeters * ts;
        for (const ch of this.w.characters) {
          if (!ch.alive || !ch.health) continue;
          const d = dist(ch.x, ch.y, gr.x, gr.y);
          if (d > range) continue;
          if (!lineOfSight(this.w.grid, gr.x, gr.y, ch.eyeX, ch.eyeY, (x, y) => this.w.grid.blocksVisionHard(x, y))) continue;
          const facingIt = Math.abs(angleDiff(ch.facing, Math.atan2(gr.y - ch.y, gr.x - ch.x))) < Math.PI / 2;
          // перед щитом — эффект ослаблен, сбоку/сзади — полный
          const shielded = shieldActive(ch.shield) && shieldCovers(ch.facing, Math.atan2(gr.y - ch.y, gr.x - ch.x), ch.shield.cfg.arcDeg);
          const sm = shielded && ch.shield ? ch.shield.cfg.flashFrontMult : 1;
          const k = 1 - d / range;
          if (facingIt) addEffect(ch.health, 'blind', (def.flashDuration ?? 4) * (0.4 + 0.6 * k) * sm, 1);
          addEffect(ch.health, 'contusion', gc.flashContusionSeconds * k * sm, 1);
        }
        // ПНВ засвечивается вспышкой даже боком (светит всё вокруг)
        flareNvgAround(this.w, gr.x, gr.y, range, nvgCfg().flare.flashbangSec);
        break;
      }
      case 'smoke':
      case 'flare': {
        const flare = def.kind === 'flare';
        this.smokes.push({ x: gr.x, y: gr.y, r: ts * 0.5, maxR: (def.radius ?? 4) * ts, remaining: def.smokeDuration ?? 40, total: def.smokeDuration ?? 40, flare });
        this.w.sounds.emit(flare ? 'flare' : 'grenade_bounce', gr.x, gr.y, gr.throwerId, this.w.time);
        if (flare) G.bus.emit('flare_used', { x: gr.x, y: gr.y });
        break;
      }
    }
  }

  private updateSmokes(dt: number): void {
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const s = this.smokes[i];
      s.remaining -= dt;
      const age = s.total - s.remaining;
      s.r = Math.min(s.maxR, s.maxR * Math.min(1, age / 4));
      if (s.remaining <= 0) this.smokes.splice(i, 1);
    }
    // Для обзора — только настоящий дым (не сигнальная ракета), с ослаблением к концу
    const arr = this.w.smokes;
    arr.length = 0;
    for (const s of this.smokes) if (!s.flare && s.remaining > 3) arr.push({ x: s.x, y: s.y, r: s.r * 0.8 });
  }

  /** Отрезок пересекает окружность — используется ИИ для проверки линии огня по союзникам. */
  static segmentHitsCircle(x0: number, y0: number, x1: number, y1: number, cx: number, cy: number, r: number): boolean {
    return segmentCircle(x0, y0, x1, y1, cx, cy, r) >= 0;
  }
}
