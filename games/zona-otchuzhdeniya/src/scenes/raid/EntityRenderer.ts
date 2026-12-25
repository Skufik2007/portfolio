/**
 * Отрисовка динамических сущностей рейда в слое под маской видимости: ИИ, тела, предметы на земле,
 * трассеры, вспышки, попадания, кровь, гильзы, гранаты, дым, реплики.
 *
 * Эффекты — лёгкие частицы с физикой (скорость с сопротивлением, вращение, рост, затухание):
 * вспышка выстрела со светом, гильзы (остаются лежать), искры/пыль/щепки/осколки по материалу,
 * брызги и пятна крови, взрыв (свет, огненный шар, ударная волна, обломки, дым, подпалина),
 * пыль из-под ног при беге по грунту.
 */
import Phaser from 'phaser';
import { Balance, items } from '../../config/GameData';
import { G } from '../../core/GameState';
import type { RaidWorld } from '../../systems/raid/RaidWorld';
import type { WorldEffect } from '../../systems/combat/CombatSystem';
import { CharacterView, makeCorpse } from '../views/CharacterView';
import { BLOOD_VARIANTS, CLOUD_VARIANTS, ensureEffectTextures } from './EffectSprites';
import { nvgActive } from '../../systems/perception/NightVision';
import { raycast } from '../../systems/world/Raycast';

interface Particle {
  obj: Phaser.GameObjects.Image | Phaser.GameObjects.Arc;
  life: number;
  max: number;
  vx: number;
  vy: number;
  /** Сопротивление, 1/с. */
  drag: number;
  spin: number;
  /** Прирост масштаба в секунду (равномерно по осям). */
  grow: number;
  alpha0: number;
  /** linear — гаснет всё время, late — только в конце, none — не гаснет. */
  fade: 'linear' | 'late' | 'none';
  /** По окончании остаётся лежать (гильза). */
  settle?: boolean;
}

/** Максимум частиц одновременно (при перегрузке второстепенные не создаются). */
const MAX_PARTICLES = 700;
/** На каком расстоянии (тайлы) слышно попадание пули в тело. */
const FLESH_HEAR_TILES = 25;
/** Сколько гильз лежит на земле одновременно. */
const MAX_CASINGS = 160;
const ADD = Phaser.BlendModes.ADD;
/** Пыль из-под ног на бегу: цвет, плотность и число клубов по покрытию. */
const RUN_DUST: Record<string, { tint: number; alpha: number; n: number }> = {
  dirt: { tint: 0xc0ae8a, alpha: 0.75, n: 4 },
  sand: { tint: 0xe0d0a8, alpha: 0.8, n: 5 },
  gravel: { tint: 0xc4c0b4, alpha: 0.5, n: 3 },
};

interface Stride {
  acc: number;
  x: number;
  y: number;
  /** Нога: 1 правая, -1 левая. */
  foot: number;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

const ROLE_NAMES: Record<string, string> = { commander: 'командир', assault: 'штурмовик', support: 'пулемётчик', breacher: 'брейчер', grenadier: 'гранатомётчик' };

/** Подпись ИИ для отладки: состояние; у свиты босса — роль и слот укрытия, у босса — скорость поворота; у отряда Бена — роль, состояние, приём. */
function aiLabel(ch: import('../../systems/raid/Character').Character): string {
  const st = String((ch.tags.aiState as string | undefined) ?? '');
  if (!G.debug.bossDebug || !ch.tags.squad) return st;
  const role = ch.tags.squadRole as string | undefined;
  if (role) {
    const extra = role === 'commander' ? ((ch.tags.huntState as string | undefined) ?? '') : String(ch.tags.tactic ?? '');
    return `${ROLE_NAMES[role] ?? role} · ${st}${extra ? ` · ${extra}` : ''}`;
  }
  const sd = ch.tags.slotDebug as { inSlot: boolean; left: number; cooldown: number; role: string } | undefined;
  if (sd) return `${st} · ${sd.role}${sd.inSlot ? ` · слот ${sd.left.toFixed(1)}с` : sd.cooldown > 0 ? ` · кд ${sd.cooldown.toFixed(1)}с` : ''}`;
  if (ch.shield) return `${st} · поворот ${ch.turnRateDeg ?? '—'}°/с${ch.shield.fireBlockedUntil > 0 && ch.shield.streak ? ` · серия ${ch.shield.streak}` : ''}`;
  return st;
}

export class EntityRenderer {
  private views = new Map<string, CharacterView>();
  private bodyViews = new Map<string, Phaser.GameObjects.Container>();
  /** Растекающиеся лужи крови под телами. */
  private pools: Array<{ img: Phaser.GameObjects.Image; age: number; target: number }> = [];
  private groundViews = new Map<string, Phaser.GameObjects.Image>();
  private readonly tracers: Phaser.GameObjects.Graphics;
  private readonly particles: Particle[] = [];
  private readonly decals: Phaser.GameObjects.Image[] = [];
  private readonly casings: Phaser.GameObjects.Image[] = [];
  private grenadeViews = new Map<number, Phaser.GameObjects.Image>();
  private smokeViews: Phaser.GameObjects.Image[] = [];
  private speechViews = new Map<string, Phaser.GameObjects.Text>();
  /** Когда последний раз выпускали дым следа ракеты (по id ракеты). */
  private rocketTrail = new Map<number, number>();
  /** Отслеживание шагов для пыли: сброс stepAccum = шаг. */
  private strides = new Map<string, Stride>();
  private readonly playerTracers: Phaser.GameObjects.Graphics;
  /** Вид игрока (его рисует сцена отдельно) — для точки вспышки выстрела. */
  playerView: CharacterView | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly world: RaidWorld,
    private readonly layer: Phaser.GameObjects.Layer,
    private readonly unmaskedDepth: number,
    /** Глубина света от собственных выстрелов (над ночным затемнением). */
    private readonly glowDepth = unmaskedDepth,
    /** Глубина пыли из-под ног игрока (без маски видимости, под фигурой игрока). */
    private readonly playerDustDepth = unmaskedDepth,
  ) {
    ensureEffectTextures(scene);
    this.tracers = scene.add.graphics();
    layer.add(this.tracers);
    this.playerTracers = scene.add.graphics().setDepth(unmaskedDepth);
  }

  update(dt: number): void {
    const w = this.world;
    // --- ИИ ---
    for (const ch of w.characters) {
      if (ch.isPlayer) continue;
      let v = this.views.get(ch.id);
      if (ch.alive) {
        if (!v) {
          v = new CharacterView(this.scene, ch, this.layer);
          this.views.set(ch.id, v);
        }
        v.update(dt, w.time);
        v.setLabel(this.scene, G.debug.showAi || (G.debug.bossDebug && ch.tags.squad) ? aiLabel(ch) : null);
      } else if (v) {
        v.destroy();
        this.views.delete(ch.id);
      }
    }
    this.runDust();
    // --- Тела ---
    for (const b of w.bodies) {
      if (this.bodyViews.has(b.id)) continue;
      const { root, pool } = makeCorpse(this.scene, b.character, b.x, b.y, b.facing);
      this.layer.add(pool);
      this.layer.add(root);
      this.pools.push({ img: pool, age: 0, target: 1.9 + Math.random() * 0.8 });
      this.bodyViews.set(b.id, root);
    }
    for (let i = this.pools.length - 1; i >= 0; i--) {
      const p = this.pools[i];
      p.age += dt;
      const k = Math.min(1, p.age / 4);
      p.img.setScale(0.3 + (p.target - 0.3) * (1 - (1 - k) * (1 - k)));
      if (k >= 1) this.pools.splice(i, 1);
    }
    // --- Предметы на земле ---
    const seen = new Set<string>();
    for (const g of w.groundItems) {
      seen.add(g.id);
      if (this.groundViews.has(g.id)) continue;
      const def = items().get(g.item.id);
      const img = this.scene.add.image(g.x, g.y, def.weapon ? 'loot_hd_weapon' : 'loot_hd_item').setRotation(Math.random() * Math.PI).setScale(0.5);
      if (def.color && !def.weapon) img.setTint(Phaser.Display.Color.HexStringToColor(def.color).color);
      this.layer.add(img);
      this.groundViews.set(g.id, img);
    }
    for (const [id, img] of this.groundViews) {
      if (!seen.has(id)) {
        img.destroy();
        this.groundViews.delete(id);
      }
    }
    // --- Снаряды: светящийся след + яркая сердцевина ---
    this.tracers.clear();
    this.playerTracers.clear();
    const tl = Balance.combat.bullets.tracerLength;
    for (const p of w.combat.projectiles.pool) {
      if (!p.active) continue;
      const own = p.shooterId === w.player.id;
      const g = own ? this.playerTracers : this.tracers;
      const len = Math.min(tl, Math.hypot(p.x - p.tailX, p.y - p.tailY) + 4);
      const tx = p.x - p.dx * len;
      const ty = p.y - p.dy * len;
      if (p.tracer) {
        g.lineStyle(6, 0xff8a30, 0.28);
        g.lineBetween(tx, ty, p.x, p.y);
        g.lineStyle(2, 0xfff0c0, 1);
      } else if (p.fragment) g.lineStyle(1, 0xd0c0a0, 0.5);
      else {
        g.lineStyle(3, 0xfff0d0, 0.08);
        g.lineBetween(tx, ty, p.x, p.y);
        g.lineStyle(1.2, 0xfff4d8, own ? 0.4 : 0.5);
      }
      g.lineBetween(tx, ty, p.x, p.y);
    }
    this.drawRockets();
    this.drawIrLasers();
    // --- Эффекты ---
    for (const e of w.effects.splice(0)) this.spawnEffect(e);
    // --- Гранаты ---
    const gseen = new Set<number>();
    for (const gr of w.combat.grenades) {
      gseen.add(gr.id);
      let img = this.grenadeViews.get(gr.id);
      if (!img) {
        img = this.scene.add.image(gr.x, gr.y, 'grenade');
        this.layer.add(img);
        this.grenadeViews.set(gr.id, img);
      }
      img.setPosition(gr.x, gr.y);
      img.setScale(gr.airborne > 0 ? 1.4 : 1);
      if (gr.airborne > 0) img.rotation += dt * 12;
    }
    for (const [id, img] of this.grenadeViews) {
      if (!gseen.has(id)) {
        img.destroy();
        this.grenadeViews.delete(id);
      }
    }
    this.updateSmokes();
    // --- Реплики ---
    const sp = new Set<string>();
    for (const s of w.speech) {
      const ch = w.characterById(s.id);
      if (!ch || !ch.alive) continue;
      // реплики с субтитрами (отряд Бена) видны, только если игрок их услышал
      if (s.subtitle && !s.heard) continue;
      sp.add(s.id);
      let txt = this.speechViews.get(s.id);
      if (!txt) {
        txt = this.scene.add.text(0, 0, '', { fontFamily: 'Segoe UI, Arial', fontSize: '11px', color: '#f0ead0', backgroundColor: 'rgba(0,0,0,0.55)', padding: { x: 4, y: 2 } }).setOrigin(0.5, 1);
        if (!ch.isPlayer) this.layer.add(txt);
        this.speechViews.set(s.id, txt);
      }
      txt.setText(s.text);
      txt.setPosition(ch.x, ch.y - 20);
    }
    for (const [id, txt] of this.speechViews) {
      if (!sp.has(id)) {
        txt.destroy();
        this.speechViews.delete(id);
      }
    }
    this.updateParticles(dt);
  }

  // ================================================================ ракеты и ИК-лазеры

  /** Ракеты: корпус, пламя двигателя и дымный след (медленная и хорошо видимая). */
  private drawRockets(): void {
    const w = this.world;
    const g = this.tracers;
    const seen = new Set<number>();
    for (const r of w.combat.rockets.rockets) {
      seen.add(r.id);
      const tx = r.x - r.dx * 10;
      const ty = r.y - r.dy * 10;
      g.lineStyle(4, 0x3e4630, 1);
      g.lineBetween(tx, ty, r.x, r.y);
      g.lineStyle(2, 0x6a7450, 1);
      g.lineBetween(tx, ty, r.x - r.dx * 2, r.y - r.dy * 2);
      // пламя двигателя
      g.lineStyle(5, 0xff9a30, 0.55);
      g.lineBetween(tx, ty, tx - r.dx * 7, ty - r.dy * 7);
      g.lineStyle(2, 0xfff0b0, 1);
      g.lineBetween(tx, ty, tx - r.dx * 4, ty - r.dy * 4);
      const last = this.rocketTrail.get(r.id) ?? -1;
      if (w.time - last > 0.025) {
        this.rocketTrail.set(r.id, w.time);
        this.emit(this.cloudKey(), tx - r.dx * 6, ty - r.dy * 6, { life: rnd(1.4, 2.2), angle: Math.atan2(-r.dy, -r.dx) + rnd(-0.5, 0.5), speed: rnd(4, 12), drag: 1.5, spin: rnd(-0.5, 0.5), scale: 0.07, grow: 0.22, alpha: 0.55, tint: 0xbdbdb6, important: true });
        this.emit('fx_glow', tx, ty, { life: 0.06, scale: 0.18, alpha: 0.6, tint: 0xffb050, add: true });
      }
    }
    for (const id of this.rocketTrail.keys()) if (!seen.has(id)) this.rocketTrail.delete(id);
  }

  /** ИК-лазер (tac_ir) виден только игроку в ПНВ: тонкий луч от ствола до стены. */
  private drawIrLasers(): void {
    const w = this.world;
    const p = w.player;
    if (!nvgActive(w, p)) return;
    const g = this.tracers;
    const grid = w.grid;
    for (const ch of w.characters) {
      if (ch.isPlayer || !ch.alive) continue;
      const s = w.combat.weaponStats(ch);
      if (!s?.irLaser) continue;
      const st = String(ch.tags.aiState ?? '');
      if (st === 'patrol' || st === 'idle') continue;
      const tip = this.views.get(ch.id)?.muzzleWorld() ?? { x: ch.eyeX, y: ch.eyeY };
      const a = w.combat.aimAngle(ch);
      const hit = raycast(grid, tip.x, tip.y, Math.cos(a), Math.sin(a), 30 * grid.tileSize, (x, y) => grid.blocksVisionHard(x, y));
      const ex = tip.x + Math.cos(a) * hit.dist;
      const ey = tip.y + Math.sin(a) * hit.dist;
      g.lineStyle(1, 0xff4040, 0.35);
      g.lineBetween(tip.x, tip.y, ex, ey);
      g.fillStyle(0xff6060, 0.8);
      g.fillCircle(ex, ey, 1.6);
    }
  }

  // ================================================================ частицы

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vy *= k;
      p.spin *= k;
      const o = p.obj;
      o.x += p.vx * dt;
      o.y += p.vy * dt;
      o.rotation += p.spin * dt;
      if (p.grow) o.setScale(o.scaleX + p.grow * dt, o.scaleY + p.grow * dt);
      const t = Math.max(0, p.life / p.max);
      if (p.fade === 'linear') o.setAlpha(p.alpha0 * t);
      else if (p.fade === 'late') o.setAlpha(p.alpha0 * Math.min(1, t * 3));
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        if (p.settle && o instanceof Phaser.GameObjects.Image) {
          o.setAlpha(p.alpha0);
          this.casings.push(o);
          while (this.casings.length > MAX_CASINGS) this.casings.shift()?.destroy();
        } else o.destroy();
      }
    }
  }

  /**
   * Клубы пыли у ноги на каждом шаге бегущего персонажа (игрок и ИИ), только по грунту.
   * Пыль ИИ — под маской видимости (не выдаёт его за стеной), своя пыль игрока видна всегда.
   */
  private runDust(): void {
    const w = this.world;
    for (const ch of w.characters) {
      if (!ch.alive) {
        this.strides.delete(ch.id);
        continue;
      }
      let st = this.strides.get(ch.id);
      if (!st) {
        st = { acc: ch.stepAccum, x: ch.x, y: ch.y, foot: 1 };
        this.strides.set(ch.id, st);
      }
      const stepped = ch.stepAccum < st.acc;
      const dx = ch.x - st.x;
      const dy = ch.y - st.y;
      st.acc = ch.stepAccum;
      st.x = ch.x;
      st.y = ch.y;
      if (!stepped || !ch.sprinting || !ch.moving) continue;
      st.foot = -st.foot;
      const d = RUN_DUST[w.grid.surfaceAt(w.grid.toTile(ch.x), w.grid.toTile(ch.y)).id];
      if (!d) continue;
      const dir = dx || dy ? Math.atan2(dy, dx) : ch.facing;
      const back = dir + Math.PI;
      // Пятка толчковой ноги: чуть позади и сбоку от центра
      const fx = ch.x + Math.cos(back) * 5 + Math.cos(dir + Math.PI / 2) * st.foot * 4;
      const fy = ch.y + Math.sin(back) * 5 + Math.sin(dir + Math.PI / 2) * st.foot * 4;
      const layerOpt = ch.isPlayer ? { unmasked: this.playerDustDepth } : { under: true };
      for (let i = 0; i < d.n; i++) {
        // часть пыли тянется следом за бегущим (увлечена потоком воздуха), часть отлетает из-под подошвы назад
        const trail = i % 3 !== 2;
        this.emit('fx_dust', fx + rnd(-2, 2), fy + rnd(-2, 2), {
          life: rnd(0.65, 1),
          angle: trail ? dir + rnd(-1, 1) : back + rnd(-0.7, 0.7),
          speed: trail ? rnd(40, 80) : rnd(10, 25),
          drag: 3,
          spin: rnd(-1, 1),
          scale: rnd(0.16, 0.24),
          grow: rnd(0.8, 1.2),
          alpha: d.alpha * rnd(0.7, 1),
          tint: d.tint,
          ...layerOpt,
        });
      }
      // Медленное облачко, которое повисает на месте шага
      this.emit('fx_dust', fx, fy, { life: 1.2, angle: dir, speed: 15, drag: 2, scale: 0.26, grow: 0.6, alpha: d.alpha * 0.5, tint: d.tint, ...layerOpt });
    }
  }

  /** Создать частицу. important=false — пропускается при перегрузке. */
  private emit(
    key: string,
    x: number,
    y: number,
    opt: {
      life: number;
      speed?: number;
      angle?: number;
      drag?: number;
      spin?: number;
      scale?: number;
      grow?: number;
      alpha?: number;
      tint?: number;
      add?: boolean;
      fade?: Particle['fade'];
      rotation?: number;
      unmasked?: number;
      settle?: boolean;
      important?: boolean;
      origin?: [number, number];
      scaleY?: number;
      /** Под персонажами (пыль из-под ног). */
      under?: boolean;
    },
  ): Phaser.GameObjects.Image | null {
    if (!opt.important && this.particles.length >= MAX_PARTICLES) return null;
    const img = this.scene.add.image(x, y, key);
    if (opt.origin) img.setOrigin(opt.origin[0], opt.origin[1]);
    const sc = opt.scale ?? 1;
    img.setScale(sc, opt.scaleY ?? sc);
    if (opt.tint !== undefined) img.setTint(opt.tint);
    if (opt.add) img.setBlendMode(ADD);
    const a0 = opt.alpha ?? 1;
    img.setAlpha(a0);
    const ang = opt.angle ?? Math.random() * Math.PI * 2;
    img.setRotation(opt.rotation ?? ang);
    if (opt.unmasked !== undefined) img.setDepth(opt.unmasked);
    else {
      if (opt.under) img.setDepth(-1);
      this.layer.add(img);
    }
    const sp = opt.speed ?? 0;
    this.particles.push({
      obj: img,
      life: opt.life,
      max: opt.life,
      vx: Math.cos(ang) * sp,
      vy: Math.sin(ang) * sp,
      drag: opt.drag ?? 0,
      spin: opt.spin ?? 0,
      grow: opt.grow ?? 0,
      alpha0: a0,
      fade: opt.fade ?? 'linear',
      settle: opt.settle,
    });
    return img;
  }

  private addDecal(img: Phaser.GameObjects.Image): void {
    this.layer.addAt(img, 0);
    this.decals.push(img);
    const max = Balance.combat.impacts.maxDecals;
    while (this.decals.length > max) this.decals.shift()?.destroy();
  }

  private decal(key: string, x: number, y: number, scale: number, alpha: number, rotation = Math.random() * Math.PI * 2, tint?: number, origin?: [number, number]): void {
    const img = this.scene.add.image(x, y, key).setScale(scale).setAlpha(alpha).setRotation(rotation);
    if (tint !== undefined) img.setTint(tint);
    if (origin) img.setOrigin(origin[0], origin[1]);
    this.addDecal(img);
  }

  private cloudKey(): string {
    return `fx_cloud_${Math.floor(Math.random() * CLOUD_VARIANTS)}`;
  }

  // ================================================================ эффекты

  private spawnEffect(e: WorldEffect): void {
    switch (e.type) {
      case 'muzzle':
        this.muzzle(e);
        break;
      case 'impact':
        this.impact(e);
        break;
      case 'blood':
        this.blood(e);
        break;
      case 'casing':
        this.emit('fx_casing', e.x, e.y, {
          life: rnd(0.45, 0.7),
          angle: e.angle + rnd(-0.45, 0.45),
          speed: rnd(80, 140),
          drag: 5,
          spin: rnd(18, 32) * (Math.random() < 0.5 ? -1 : 1),
          scale: 0.5,
          fade: 'none',
          settle: true,
        });
        break;
      case 'explosion':
        this.explosion(e);
        break;
      case 'backblast':
        this.backblast(e);
        break;
      case 'melee': {
        const arc = this.scene.add.circle(e.x + Math.cos(e.angle) * 22, e.y + Math.sin(e.angle) * 22, 10, 0xffffff, 0.15);
        this.layer.add(arc);
        this.particles.push({ obj: arc, life: 0.12, max: 0.12, vx: 0, vy: 0, drag: 0, spin: 0, grow: 0, alpha0: 0.15, fade: 'linear' });
        break;
      }
    }
  }

  private muzzle(e: Extract<WorldEffect, { type: 'muzzle' }>): void {
    const own = e.shooterId === this.world.player.id;
    const night = this.world.night;
    const depth = own ? this.unmaskedDepth : undefined;
    const k = e.suppressed ? 0.32 : 1;
    // Вспышка — на дульном срезе нарисованного оружия (оно у правого плеча, а не по оси взгляда)
    const view = own ? this.playerView : this.views.get(e.shooterId);
    const tip = view?.muzzleWorld();
    if (tip) {
      e = { ...e, x: tip.x, y: tip.y };
    }
    this.emit('fx_flash', e.x, e.y, {
      life: 0.05,
      rotation: e.angle + rnd(-0.08, 0.08),
      origin: [0.06, 0.5],
      scale: rnd(0.42, 0.6) * k,
      scaleY: rnd(0.35, 0.55) * k,
      add: true,
      fade: 'none',
      unmasked: depth,
      important: true,
    });
    // Свет от вспышки: ночью заметнее (свой — над ночным затемнением)
    this.emit('fx_glow', e.x, e.y, {
      life: 0.08,
      scale: (e.suppressed ? 0.35 : 0.9) * (night ? 1.3 : 1),
      alpha: night ? 0.55 : 0.28,
      tint: 0xffc27a,
      add: true,
      unmasked: own ? this.glowDepth : undefined,
      important: own,
    });
    // Пороховой дымок
    if (e.suppressed || Math.random() < 0.45)
      this.emit(this.cloudKey(), e.x, e.y, {
        life: rnd(0.6, 1.0),
        angle: e.angle + rnd(-0.3, 0.3),
        speed: rnd(20, 45),
        drag: 2,
        spin: rnd(-1, 1),
        scale: 0.1,
        grow: 0.35,
        alpha: e.suppressed ? 0.22 : 0.16,
        tint: 0xc8c8c4,
      });
  }

  private impact(e: Extract<WorldEffect, { type: 'impact' }>): void {
    if (e.kind === 'shield') {
      // попадание в щит: сноп искр и вспышка, без следа на земле (щит движется)
      for (let i = 0; i < 11; i++) {
        const a = Math.random() * Math.PI * 2;
        this.emit('fx_spark', e.x, e.y, { life: rnd(0.12, 0.32), angle: a, rotation: a, speed: rnd(170, 380), drag: 6, scale: rnd(0.8, 1.3), add: true });
      }
      this.emit('fx_glow', e.x, e.y, { life: 0.08, scale: 0.28, alpha: 0.7, tint: 0xffe0a0, add: true });
      return;
    }
    const ricochet = e.kind === 'ricochet';
    switch (e.impact) {
      case 'metal': {
        const n = ricochet ? 9 : 6;
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2;
          this.emit('fx_spark', e.x, e.y, { life: rnd(0.1, 0.28), angle: a, rotation: a, speed: rnd(150, 340), drag: 6, scale: rnd(0.7, 1.2), add: true });
        }
        this.emit('fx_glow', e.x, e.y, { life: 0.06, scale: 0.2, alpha: 0.5, tint: 0xffd080, add: true });
        this.decal('fx_hole', e.x, e.y, 0.45, 0.7, undefined, 0x9a9a9a);
        break;
      }
      case 'wood':
        for (let i = 0; i < 5; i++) this.emit('fx_chip', e.x, e.y, { life: rnd(0.3, 0.5), speed: rnd(60, 150), drag: 5, spin: rnd(-20, 20), scale: rnd(0.6, 1), scaleY: 0.5, tint: 0x8a6a42 });
        this.emit('fx_dust', e.x, e.y, { life: 0.45, speed: rnd(5, 15), drag: 2, scale: 0.18, grow: 0.7, alpha: 0.35, tint: 0x9a8060 });
        this.decal('fx_hole', e.x, e.y, 0.45, 0.85);
        break;
      case 'glass':
        for (let i = 0; i < 7; i++) this.emit('fx_chip', e.x, e.y, { life: rnd(0.35, 0.6), speed: rnd(50, 140), drag: 4, spin: rnd(-30, 30), scale: rnd(0.4, 0.8), alpha: 0.8, tint: 0xcfe8f0 });
        this.emit('fx_glow', e.x, e.y, { life: 0.05, scale: 0.15, alpha: 0.35, tint: 0xcfe8ff, add: true });
        break;
      case 'dirt':
        for (let i = 0; i < 4; i++) this.emit('fx_chip', e.x, e.y, { life: rnd(0.3, 0.5), speed: rnd(40, 110), drag: 5, spin: rnd(-10, 10), scale: rnd(0.5, 0.9), tint: 0x4e4030 });
        this.emit('fx_dust', e.x, e.y, { life: 0.7, speed: rnd(5, 18), drag: 2, scale: 0.25, grow: 0.9, alpha: 0.5, tint: 0x8a7a5a });
        this.decal('fx_hole', e.x, e.y, 0.5, 0.45);
        break;
      default: {
        // бетон, камень, кирпич: крошка и пыль
        for (let i = 0; i < 5; i++) this.emit('fx_chip', e.x, e.y, { life: rnd(0.25, 0.45), speed: rnd(60, 170), drag: 5, spin: rnd(-15, 15), scale: rnd(0.4, 0.8), tint: 0xb8b2a4 });
        this.emit('fx_dust', e.x, e.y, { life: 0.6, speed: rnd(5, 15), drag: 2, scale: 0.22, grow: 0.9, alpha: 0.45, tint: 0xc9c2b0 });
        if (ricochet) for (let i = 0; i < 3; i++) {
          const a = Math.random() * Math.PI * 2;
          this.emit('fx_spark', e.x, e.y, { life: 0.12, angle: a, rotation: a, speed: rnd(160, 300), drag: 6, scale: 0.8, add: true });
        }
        this.decal('fx_hole', e.x, e.y, 0.45, 0.85);
      }
    }
  }

  private blood(e: Extract<WorldEffect, { type: 'blood' }>): void {
    // Глухой звук попадания в тело — слышно рядом (попадание в игрока озвучивает сцена)
    const p = this.world.player;
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    const hearR = FLESH_HEAR_TILES * this.world.grid.tileSize;
    if (d > 8 && d < hearR) G.audio.play('impact_flesh', { volume: 0.45 * (1 - d / hearR), pan: Math.max(-1, Math.min(1, (e.x - p.x) / 400)) });
    for (let i = 0; i < 7; i++) {
      const a = e.angle + rnd(-0.55, 0.55);
      this.emit('fx_chip', e.x, e.y, { life: rnd(0.2, 0.35), angle: a, speed: rnd(80, 210), drag: 7, scale: rnd(0.5, 0.9), scaleY: rnd(0.5, 0.9), tint: 0x7a0c0c });
    }
    this.emit('fx_dust', e.x, e.y, { life: 0.35, angle: e.angle, speed: 40, drag: 3, scale: 0.16, grow: 0.6, alpha: 0.45, tint: 0x8a1010 });
    const v = Math.floor(Math.random() * BLOOD_VARIANTS);
    this.decal(`fx_blood_${v}`, e.x + Math.cos(e.angle) * 6, e.y + Math.sin(e.angle) * 6, Math.min(1.3, 0.45 + e.amount / 70), 0.85, e.angle + rnd(-0.3, 0.3), undefined, [0.35, 0.5]);
  }

  private explosion(e: Extract<WorldEffect, { type: 'explosion' }>): void {
    const r = e.r;
    const flash = e.kind === 'flash';
    // свет и вспышка
    this.emit('fx_glow', e.x, e.y, { life: flash ? 0.45 : 0.25, scale: r / (flash ? 22 : 42), alpha: flash ? 1 : 0.6, tint: flash ? 0xffffff : 0xffa050, add: true, important: true, unmasked: this.glowDepth });
    this.emit('fx_glow', e.x, e.y, { life: 0.12, scale: r / 90, alpha: 1, tint: 0xffffff, add: true, important: true });
    // ударная волна
    this.emit('fx_ring', e.x, e.y, { life: 0.35, scale: 0.2, grow: (r / 28 - 0.2) / 0.35, alpha: 0.7, tint: flash ? 0xffffff : 0xffe0b0, important: true });
    if (flash) {
      for (let i = 0; i < 8; i++) {
        const a = Math.random() * Math.PI * 2;
        this.emit('fx_spark', e.x, e.y, { life: rnd(0.15, 0.3), angle: a, rotation: a, speed: rnd(150, 300), drag: 5, scale: 1, add: true });
      }
      for (let i = 0; i < 4; i++) this.emit(this.cloudKey(), e.x, e.y, { life: rnd(1.5, 2.5), speed: rnd(10, 30), drag: 1, spin: rnd(-0.4, 0.4), scale: r / 160, grow: 0.12, alpha: 0.4, tint: 0xd8d8d8, important: true });
    } else {
      // огненный шар
      for (let i = 0; i < 6; i++)
        this.emit(this.cloudKey(), e.x + rnd(-r, r) * 0.15, e.y + rnd(-r, r) * 0.15, { life: rnd(0.3, 0.55), speed: rnd(30, 90), drag: 3, spin: rnd(-2, 2), scale: r / 190, grow: 1.1, alpha: 0.95, tint: i % 2 ? 0xffb040 : 0xff6a20, add: true, important: true, fade: 'late' });
      // обломки
      for (let i = 0; i < 14; i++) this.emit('fx_chip', e.x, e.y, { life: rnd(0.5, 1), speed: rnd(150, 360), drag: 4, spin: rnd(-25, 25), scale: rnd(0.6, 1.2), tint: 0x3e3a34 });
      // дым
      for (let i = 0; i < 7; i++) {
        const tone = Math.floor(rnd(0x30, 0x52));
        this.emit(this.cloudKey(), e.x + rnd(-r, r) * 0.12, e.y + rnd(-r, r) * 0.12, { life: rnd(2.5, 4.5), speed: rnd(35, 85), drag: 1.2, spin: rnd(-0.4, 0.4), scale: r / 220, grow: rnd(0.12, 0.22), alpha: rnd(0.55, 0.8), tint: (tone << 16) | (tone << 8) | (tone - 4), fade: 'linear', important: true });
      }
      this.decal('fx_scorch', e.x, e.y, r / 140, 0.8);
    }
    const shake = e.kind === 'rocket' ? 0.016 : 0.008;
    if (Math.hypot(e.x - this.world.player.x, e.y - this.world.player.y) < r * 3) this.scene.cameras.main.shake(e.kind === 'rocket' ? 400 : 250, shake);
  }

  /** Реактивная струя гранатомёта: вспышка и облако пыли/дыма конусом назад. */
  private backblast(e: Extract<WorldEffect, { type: 'backblast' }>): void {
    this.emit('fx_glow', e.x, e.y, { life: 0.12, scale: e.length / 90, alpha: 0.8, tint: 0xffc070, add: true, important: true, unmasked: this.glowDepth });
    for (let i = 0; i < 12; i++) {
      const a = e.angle + rnd(-0.45, 0.45);
      this.emit(this.cloudKey(), e.x, e.y, { life: rnd(1.2, 2.2), angle: a, speed: rnd(e.length * 0.6, e.length * 1.6), drag: 2.2, spin: rnd(-0.6, 0.6), scale: 0.12, grow: 0.35, alpha: rnd(0.45, 0.7), tint: 0xb8b0a0, important: true });
    }
    for (let i = 0; i < 6; i++) this.emit('fx_spark', e.x, e.y, { life: rnd(0.1, 0.22), angle: e.angle + rnd(-0.3, 0.3), speed: rnd(200, 380), drag: 5, scale: 1.1, add: true });
  }

  // ================================================================ дымовые шашки и фальшфейеры

  private updateSmokes(): void {
    const w = this.world;
    const PER = 8;
    const smokes = w.combat.smokes;
    while (this.smokeViews.length < smokes.length * PER) {
      const img = this.scene.add.image(0, 0, this.cloudKey());
      this.layer.add(img);
      this.smokeViews.push(img);
    }
    this.smokeViews.forEach((img, i) => {
      const s = smokes[Math.floor(i / PER)];
      if (!s) {
        img.setVisible(false);
        return;
      }
      const k = i % PER;
      const a = k * 0.8 + w.time * (0.05 + (k % 3) * 0.02);
      const off = k === 0 ? 0 : s.r * (0.25 + (k % 3) * 0.15);
      img.setVisible(true);
      img.setPosition(s.x + Math.cos(a) * off, s.y + Math.sin(a) * off);
      img.setRotation(w.time * 0.1 * (k % 2 ? 1 : -1) + k);
      img.setDisplaySize(s.r * 1.5, s.r * 1.5);
      img.setTint(s.flare ? 0xff6040 : 0xd0d0cc);
      img.setBlendMode(s.flare ? ADD : Phaser.BlendModes.NORMAL);
      img.setAlpha(Math.min(0.9, s.remaining / 4) * (s.flare ? 0.45 : 0.8));
    });
  }

  destroy(): void {
    for (const v of this.views.values()) v.destroy();
    this.tracers.destroy();
    this.playerTracers.destroy();
    for (const p of this.particles) p.obj.destroy();
    this.particles.length = 0;
  }
}
