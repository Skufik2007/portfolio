/**
 * Вступительный ролик на движке игры (показывается один раз — при первом входе в новое сохранение).
 * Постановка: по лесной дороге идёт БМП-1 → засада бандитов («ВЗРЫВАЙ!») → фугас под БМП → десант
 * выходит и отстреливается → выстрел из гранатомёта по группе → вся группа мертва, «мы» лежим далеко
 * в стороне, бандиты угоняют БМП → затемнение. Дальше — пробуждение в тире и обучение (RaidScene).
 * Пробел / Esc / кнопка — пропустить.
 */
import Phaser from 'phaser';
import { items } from '../config/GameData';
import { G } from '../core/GameState';
import { createEquipment } from '../systems/inventory/Equipment';
import { createItem } from '../systems/inventory/Item';
import { Character } from '../systems/raid/Character';
import { h, uiRoot } from '../ui/dom';
import { showRaidLoading } from '../ui/LoadingTips';
import { CLOUD_VARIANTS, ensureEffectTextures } from './raid/EffectSprites';
import { BMP_DOOR_KEY, BMP_KEY, BMP_LEN, ensureBmpTextures } from './intro/BmpSprite';
import { CharacterView, makeCorpse } from './views/CharacterView';

const WORLD_W = 3200;
const WORLD_H = 1100;
const ROAD_Y = 560;
const ROAD_H = 120;
/** Где фугас: БМП встаёт тут. */
const AMBUSH_X = 1500;
/** Где после взрыва лежит герой — далеко от БМП, на поляне у дороги. */
const ME_X = AMBUSH_X - 40 - 330;
const ME_Y = ROAD_Y + 210;

interface Actor {
  ch: Character;
  view: CharacterView;
}

/** Запуск обучения после ролика (или после пропуска). */
export function startTutorial(scene: Phaser.Scene): void {
  if (G.profile) G.profile.flags.introSeen = true;
  G.raidRequest = { mapId: 'range', night: false, practice: true, seed: `tutorial_${Date.now()}`, tutorial: true };
  showRaidLoading('Тир');
  setTimeout(() => scene.scene.start('Raid'), 60);
}

export class IntroScene extends Phaser.Scene {
  private actors: Actor[] = [];
  private bmp!: Phaser.GameObjects.Container;
  private bmpSpeed = 0;
  private smokeFrom: (() => { x: number; y: number }) | null = null;
  private smokeTimer = 0;
  private skipBtn: HTMLElement | null = null;
  private caption!: HTMLElement;
  private overlay: HTMLElement | null = null;
  private done = false;
  private t = 0;

  constructor() {
    super('Intro');
  }

  create(): void {
    this.done = false;
    this.actors = [];
    this.t = 0;
    ensureEffectTextures(this);
    ensureBmpTextures(this);
    const cam = this.cameras.main;
    cam.setBounds(0, 0, WORLD_W, WORLD_H);
    cam.setBackgroundColor('#0b0d0b');
    this.drawScenery();

    // БМП: корпус и две кормовые двери (открываются, когда выходит десант)
    const doorL = this.add.image(-BMP_LEN / 2 - 2, -14, BMP_DOOR_KEY).setScale(0.5).setOrigin(0.5, 1).setVisible(false);
    const doorR = this.add.image(-BMP_LEN / 2 - 2, 14, BMP_DOOR_KEY).setScale(0.5).setOrigin(0.5, 0).setVisible(false);
    this.bmp = this.add.container(260, ROAD_Y, [this.add.image(0, 0, BMP_KEY).setScale(0.5), doorL, doorR]).setDepth(5);
    // скорость подобрана так, чтобы БМП дошла до фугаса ровно к взрыву (8,2 с)
    this.bmpSpeed = (AMBUSH_X - 40 - 260) / 8.2;

    // засада: трое бандитов в кустах к северу от дороги, у одного гранатомёт
    const bandits = [
      this.actor('wild', 'w_ak545', AMBUSH_X + 180, ROAD_Y - 250, Math.PI / 2 + 0.3),
      this.actor('wild', 'w_ak545', AMBUSH_X + 260, ROAD_Y - 230, Math.PI / 2 + 0.2),
      this.actor('wild', 'w_pzf3', AMBUSH_X + 100, ROAD_Y - 270, Math.PI / 2 + 0.5),
    ];
    for (const b of bandits) b.ch.stance = 'crouch';
    this.drawBushes(AMBUSH_X + 180, ROAD_Y - 250);

    // подписи, «киношные» полосы
    const barCss = 'position:absolute;left:0;right:0;height:10vh;background:#000;pointer-events:none';
    this.caption = h('div', { style: 'position:absolute;left:0;right:0;bottom:0;height:10vh;display:flex;align-items:center;justify-content:center;color:#d6d3c4;font-size:18px;opacity:0;transition:opacity .6s;pointer-events:none' });
    this.skipBtn = h('button', { class: 'btn small', style: 'position:absolute;right:16px;bottom:calc(5vh - 14px);pointer-events:auto', onclick: () => this.finish() }, 'Пропустить ▸');
    this.overlay = h('div', { style: 'position:absolute;inset:0;z-index:200;pointer-events:none' }, h('div', { style: `${barCss};top:0` }), h('div', { style: `${barCss};bottom:0` }), this.caption, this.skipBtn);
    uiRoot().appendChild(this.overlay);
    this.input.keyboard?.on('keydown-SPACE', () => this.finish());
    this.input.keyboard?.on('keydown-ESC', () => this.finish());
    this.events.once('shutdown', () => this.overlay?.remove());

    cam.fadeIn(1200, 0, 0, 0);
    cam.startFollow(this.bmp, true, 0.08, 0.08);
    cam.setZoom(1.05);
    this.say(0.6, 4.2, 'Мёртвая полоса. Дорога на северную промзону.');

    // --- постановка по времени ---
    const at = (sec: number, fn: () => void) => this.time.delayedCall(sec * 1000, () => !this.done && fn());
    // засада
    at(4.6, () => {
      cam.stopFollow();
      cam.centerOn(AMBUSH_X + 190, ROAD_Y - 220);
    });
    at(5.8, () => this.speech(bandits[0], 'ВЗРЫВАЙ!', 2.2));
    // фугас
    at(8.2, () => {
      cam.centerOn(this.bmp.x, ROAD_Y - 30);
      this.explosion(this.bmp.x + 70, ROAD_Y + 14, 1.3);
      this.bmpSpeed = 0;
      this.smokeFrom = () => ({ x: this.bmp.x + 60, y: ROAD_Y });
    });
    // десант выходит из кормы и занимает позиции
    const squad: Actor[] = [];
    at(9.8, () => {
      doorL.setVisible(true).setRotation(-1.2);
      doorR.setVisible(true).setRotation(1.2);
      const rearX = this.bmp.x - BMP_LEN / 2 - 14;
      const spots: Array<[number, number]> = [
        [rearX - 60, ROAD_Y - 70],
        [rearX - 20, ROAD_Y - 90],
        [rearX - 110, ROAD_Y - 40],
        [rearX + 40, ROAD_Y - 75],
        [rearX - 70, ROAD_Y + 40],
      ];
      spots.forEach(([x, y], i) => {
        const a = this.actor('player', 'w_ak545', rearX, ROAD_Y + (i % 2 ? 10 : -10), Math.PI, true);
        squad.push(a);
        this.time.delayedCall(i * 260, () => this.walk(a, x, y, 1.1, -Math.PI / 2 + 0.25 * (i - 2)));
      });
    });
    // отстреливаются по кустам
    for (let k = 0; k < 9; k++) at(11.4 + k * 0.22, () => {
      const a = squad[k % squad.length];
      if (a) this.shot(a, AMBUSH_X + 150 + (k % 3) * 40, ROAD_Y - 250);
    });
    // гранатомёт
    at(13.3, () => {
      const from = bandits[2].ch;
      cam.pan(squad[0]?.ch.x ?? this.bmp.x, ROAD_Y - 60, 300);
      this.rocket(from.x, from.y, (squad[0]?.ch.x ?? this.bmp.x) - 10, ROAD_Y - 60);
    });
    // последствия: все мертвы, «мы» — далеко в стороне, БМП угоняют
    let me: Phaser.GameObjects.Container | null = null;
    // БМП уезжает не по часам, а когда сел последний бандит
    let boarded = 0;
    const depart = () => {
      doorL.setRotation(0);
      doorR.setRotation(0);
      at(0.4, () => (this.bmpSpeed = 120));
      at(1.2, () => {
        if (!me) return;
        cam.pan(me.x, me.y, 2500, 'Sine.easeInOut');
        cam.zoomTo(1.7, 4500, 'Sine.easeInOut');
      });
      at(4.4, () => cam.fadeOut(2200, 0, 0, 0));
      at(7.1, () => this.finish());
    };
    at(14.3, () => {
      cam.flash(400, 255, 240, 220);
      for (const a of squad) {
        const cx = a.ch.x + Phaser.Math.Between(-20, 20);
        const cy = a.ch.y + Phaser.Math.Between(-15, 15);
        this.add.image(cx + Phaser.Math.Between(-4, 4), cy + Phaser.Math.Between(-4, 4), `fx_blood_${Phaser.Math.Between(0, 3)}`).setDepth(3).setScale(Phaser.Math.FloatBetween(1, 1.5)).setRotation(Math.random() * 6).setAlpha(0.9);
        const c = makeCorpse(this, a.ch, cx, cy, Math.random() * Math.PI * 2);
        c.root.setDepth(4);
        a.view.root.destroy();
      }
      const meCh = new Character({ name: 'Вы', faction: 'player', equipment: createEquipment(), radius: 12 });
      const meX = ME_X;
      const meY = ME_Y;
      me = makeCorpse(this, meCh, meX, meY, 2.4).root.setDepth(4);

      this.scorch(squad[0]?.ch.x ?? meX, ROAD_Y - 60);
      // бандиты по одному подходят к корме и садятся в БМП
      const doorX = this.bmp.x - BMP_LEN / 2 - 10;
      bandits.forEach((b, i) => {
        b.ch.stance = 'stand';
        b.ch.x = b.ch.eyeX = doorX - 120 - i * 50;
        b.ch.y = b.ch.eyeY = ROAD_Y - 150 - i * 30;
        this.time.delayedCall(400 + i * 1100, () => {
          if (this.done) return;
          this.walk(b, doorX - 8, ROAD_Y, 1.7, 0, () => {
            b.view.root.setVisible(false);
            if (++boarded === bandits.length) depart();
          });
        });
      });
      cam.centerOn(this.bmp.x - 120, ROAD_Y + 60);
    });
    // страховка: ролик не зависнет, даже если посадка не завершилась
    at(30, () => this.finish());
  }

  override update(_time: number, deltaMs: number): void {
    const dt = Math.min(0.05, deltaMs / 1000);
    this.t += dt;
    this.bmp.x += this.bmpSpeed * dt;
    for (const a of this.actors) if (a.view.root.active) a.view.update(dt, this.t);
    // дым от подбитой БМП
    if (this.smokeFrom) {
      this.smokeTimer -= dt;
      if (this.smokeTimer <= 0) {
        this.smokeTimer = 0.18;
        const p = this.smokeFrom();
        this.puff(p.x + Phaser.Math.Between(-8, 8), p.y + Phaser.Math.Between(-8, 8), 0x3a3a38, 0.55, 2.4);
      }
    }
  }

  private finish(): void {
    if (this.done) return;
    this.done = true;
    this.overlay?.remove();
    startTutorial(this);
  }

  // ===================================================================== декорации
  private drawScenery(): void {
    const grass = this.textures.exists('mat_grass') ? 'mat_grass' : null;
    if (grass) this.add.tileSprite(0, 0, WORLD_W, WORLD_H, grass).setOrigin(0).setTint(0x9aa58a);
    else this.add.rectangle(0, 0, WORLD_W, WORLD_H, 0x2f3a26).setOrigin(0);
    const dirt = this.textures.exists('mat_dirt') ? 'mat_dirt' : null;
    if (dirt) this.add.tileSprite(0, ROAD_Y - ROAD_H / 2, WORLD_W, ROAD_H, dirt).setOrigin(0).setTint(0xb0a088);
    else this.add.rectangle(0, ROAD_Y - ROAD_H / 2, WORLD_W, ROAD_H, 0x5a4c38).setOrigin(0);
    // колеи и обочины
    const g = this.add.graphics();
    g.fillStyle(0x000000, 0.12);
    g.fillRect(0, ROAD_Y - 34, WORLD_W, 12);
    g.fillRect(0, ROAD_Y + 22, WORLD_W, 12);
    g.fillStyle(0x24301c, 0.5);
    g.fillRect(0, ROAD_Y - ROAD_H / 2 - 6, WORLD_W, 6);
    g.fillRect(0, ROAD_Y + ROAD_H / 2, WORLD_W, 6);
    // деревья вдоль дороги (кроны сверху)
    const rnd = new Phaser.Math.RandomDataGenerator(['intro']);
    for (let i = 0; i < 140; i++) {
      const x = rnd.between(0, WORLD_W);
      const north = rnd.frac() < 0.5;
      const y = north ? rnd.between(40, ROAD_Y - ROAD_H / 2 - 70) : rnd.between(ROAD_Y + ROAD_H / 2 + 70, WORLD_H - 40);
      if (Math.abs(x - (AMBUSH_X + 180)) < 160 && north && y > ROAD_Y - 330) continue; // поляна засады
      if (Math.hypot(x - ME_X, y - ME_Y) < 130) continue; // поляна, где лежит герой
      this.tree(x, y, rnd.between(28, 52), rnd.frac());
    }
  }

  private tree(x: number, y: number, r: number, v: number): void {
    const g = this.add.graphics().setDepth(20);
    g.fillStyle(0x000000, 0.28);
    g.fillCircle(x + r * 0.25, y + r * 0.3, r);
    const base = v < 0.3 ? 0x24361e : v < 0.7 ? 0x2c4224 : 0x34492a;
    g.fillStyle(base, 1);
    g.fillCircle(x, y, r);
    g.fillStyle(0x4a6238, 0.55);
    for (let k = 0; k < 5; k++) g.fillCircle(x - r * 0.3 + (k % 3) * r * 0.25, y - r * 0.35 + Math.floor(k / 3) * r * 0.3, r * 0.38);
  }

  private drawBushes(cx: number, cy: number): void {
    const g = this.add.graphics().setDepth(19);
    const rnd = new Phaser.Math.RandomDataGenerator(['bush']);
    for (let i = 0; i < 16; i++) {
      const x = cx + rnd.between(-170, 170);
      const y = cy + rnd.between(-20, 70);
      const r = rnd.between(14, 24);
      g.fillStyle(0x2a3d22, 0.82);
      g.fillCircle(x, y, r);
      g.fillStyle(0x3f5730, 0.5);
      g.fillCircle(x - r * 0.3, y - r * 0.3, r * 0.5);
    }
  }

  // ===================================================================== актёры
  private actor(faction: 'wild' | 'player', weapon: string, x: number, y: number, facing: number, kit = false): Actor {
    const db = items();
    const eq = createEquipment();
    eq.slots.primary = createItem(db, weapon, { withDefaults: true });
    if (kit) {
      eq.slots.helmet = createItem(db, 'hm_sfera4');
      eq.slots.armor = createItem(db, 'ar_korund4');
    }
    const ch = new Character({ name: faction === 'wild' ? 'Бандит' : 'Боец', faction, equipment: eq, radius: 12 });
    ch.activeSlot = 'primary';
    ch.x = ch.eyeX = x;
    ch.y = ch.eyeY = y;
    ch.facing = facing;
    const view = new CharacterView(this, ch);
    view.root.setDepth(8);
    const a = { ch, view };
    this.actors.push(a);
    return a;
  }

  private walk(a: Actor, x: number, y: number, sec: number, faceAfter: number, onArrive?: () => void): void {
    const ch = a.ch;
    ch.facing = Math.atan2(y - ch.y, x - ch.x);
    ch.moving = true;
    ch.speed = Math.hypot(x - ch.x, y - ch.y) / sec;
    this.tweens.add({
      targets: ch,
      x,
      y,
      eyeX: x,
      eyeY: y,
      duration: sec * 1000,
      onComplete: () => {
        ch.moving = false;
        ch.speed = 0;
        ch.facing = faceAfter;
        onArrive?.();
      },
    });
  }

  private speech(a: Actor, text: string, sec: number): void {
    const t = this.add
      .text(a.ch.x, a.ch.y - 20, text, { fontFamily: 'Segoe UI, Arial', fontSize: '11px', color: '#f0ead0', backgroundColor: 'rgba(0,0,0,0.55)', padding: { x: 4, y: 2 } })
      .setOrigin(0.5, 1)
      .setDepth(60);
    this.time.delayedCall(sec * 1000, () => t.destroy());
  }

  private say(start: number, sec: number, text: string): void {
    this.time.delayedCall(start * 1000, () => {
      this.caption.textContent = text;
      this.caption.style.opacity = '1';
      this.time.delayedCall(sec * 1000, () => (this.caption.style.opacity = '0'));
    });
  }

  // ===================================================================== эффекты
  private shot(a: Actor, tx: number, ty: number): void {
    const ch = a.ch;
    ch.facing = Math.atan2(ty - ch.y, tx - ch.x) + Phaser.Math.FloatBetween(-0.06, 0.06);
    ch.tags.weapon = { lastShotTime: this.t };
    const mx = ch.x + Math.cos(ch.facing) * 26;
    const my = ch.y + Math.sin(ch.facing) * 26;
    const fl = this.add.image(mx, my, 'fx_flash').setRotation(ch.facing).setOrigin(0, 0.5).setScale(0.7).setBlendMode(Phaser.BlendModes.ADD).setDepth(30);
    this.tweens.add({ targets: fl, alpha: 0, duration: 70, onComplete: () => fl.destroy() });
    const tr = this.add.line(0, 0, mx, my, tx + Phaser.Math.Between(-30, 30), ty + Phaser.Math.Between(-30, 30), 0xffe6a0, 0.8).setOrigin(0).setDepth(29);
    this.tweens.add({ targets: tr, alpha: 0, duration: 120, onComplete: () => tr.destroy() });
    G.audio.play('shot_rifle', { volume: 0.55 });
  }

  private rocket(x0: number, y0: number, x1: number, y1: number): void {
    const r = this.add.rectangle(x0, y0, 14, 4, 0x3a4030).setDepth(31).setRotation(Math.atan2(y1 - y0, x1 - x0));
    G.audio.play('shot_heavy', { volume: 0.8 });
    let last = 0;
    this.tweens.add({
      targets: r,
      x: x1,
      y: y1,
      duration: 480,
      onUpdate: () => {
        if (this.t - last > 0.025) {
          last = this.t;
          this.puff(r.x, r.y, 0xcfcac0, 0.45, 0.9);
        }
      },
      onComplete: () => {
        r.destroy();
        this.explosion(x1, y1, 1.6);
      },
    });
  }

  private explosion(x: number, y: number, k: number): void {
    const glow = this.add.image(x, y, 'fx_glow').setTint(0xffa040).setBlendMode(Phaser.BlendModes.ADD).setScale(2.4 * k).setDepth(40);
    this.tweens.add({ targets: glow, alpha: 0, scale: 3.4 * k, duration: 500, onComplete: () => glow.destroy() });
    const ring = this.add.image(x, y, 'fx_ring').setScale(0.4).setDepth(39).setAlpha(0.8);
    this.tweens.add({ targets: ring, scale: 4 * k, alpha: 0, duration: 450, onComplete: () => ring.destroy() });
    for (let i = 0; i < 10; i++) this.puff(x + Phaser.Math.Between(-30, 30) * k, y + Phaser.Math.Between(-30, 30) * k, i < 4 ? 0x5a4a3a : 0x6a6a66, 0.85, 2.6 * k);
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = this.add.image(x, y, 'fx_spark').setRotation(a).setBlendMode(Phaser.BlendModes.ADD).setDepth(41);
      this.tweens.add({ targets: s, x: x + Math.cos(a) * 120 * k, y: y + Math.sin(a) * 120 * k, alpha: 0, duration: 380, onComplete: () => s.destroy() });
    }
    this.scorch(x, y);
    this.cameras.main.shake(450, 0.012 * k);
    G.audio.play('explosion', { volume: 1 });
  }

  private scorch(x: number, y: number): void {
    this.add.image(x, y, 'fx_scorch').setDepth(3).setAlpha(0.8).setScale(1.2).setRotation(Math.random() * 6);
  }

  private puff(x: number, y: number, tint: number, alpha: number, scale: number): void {
    const p = this.add.image(x, y, `fx_cloud_${Math.floor(Math.random() * CLOUD_VARIANTS)}`).setTint(tint).setAlpha(alpha).setScale(scale * 0.35).setDepth(35);
    this.tweens.add({ targets: p, scale: scale, alpha: 0, y: y - 30, x: x + Phaser.Math.Between(-20, 20), duration: 2200, onComplete: () => p.destroy() });
  }
}
