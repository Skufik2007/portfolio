/**
 * Боец сверху из деталей: ноги, торс, жилет, рюкзак, руки, оружие (с модулями), голова/шлем.
 * Анимации: шаг (ноги появляются из-под корпуса поочерёдно, лёгкое покачивание), бег
 * (оружие опущено вбок), прицеливание (оружие к плечу), отдача, перезарядка, присед, лёжа,
 * выглядывание, вздрагивание от попадания, бросок гранаты (оружие в левую руку, граната к груди,
 * замах с разворотом корпуса, резкий бросок). Снаряжение видно: цвет бронежилета, рюкзак, шлем.
 */
import Phaser from 'phaser';
import { items } from '../../config/GameData';
import { clamp } from '../../core/math';
import type { Character, Faction } from '../../systems/raid/Character';
import type { WeaponRuntime } from '../../systems/combat/CombatSystem';
import { SHIELD_TEX_RADIUS, SPRITE_RES, ensureCharacterTextures, ensureKnifeTexture, weaponTopTexture, type WeaponTop } from './CharacterSprites';

/** Цвет куртки/штанов по фракции (дикие — разнобой). */
const CLOTHES: Record<Faction, Array<[number, number]>> = {
  player: [[0x6e7d57, 0x4f5642]],
  pmc: [
    [0x58646b, 0x3b454c],
    [0x5d6352, 0x3f4436],
  ],
  wild: [
    [0x2c3f78, 0x23315c],
    [0x5b5b58, 0x33332f],
    [0x6b5335, 0x3b3226],
    [0x3e5a3e, 0x2f3a2c],
    [0x7a2a2a, 0x2e2b2a],
  ],
  raider: [[0x2f3844, 0x262b31]],
  boss: [[0x5a3b2b, 0x2e2a28]],
  guard: [[0x3c3a36, 0x2c2a27]],
  dummy: [[0xb8a878, 0x8a7a58]],
};

/** Совместимость: основной цвет фракции (метки, миникарта). */
export const FACTION_TINT: Record<Faction, number> = Object.fromEntries(Object.entries(CLOTHES).map(([k, v]) => [k, v[0][0]])) as Record<Faction, number>;

const INV = 1 / SPRITE_RES;
const ARM_LEN = 12;
const RECOIL_TIME = 0.09;
const HIT_FLASH = 0.14;
/** Предел сдвига головы при выглядывании (px) — на случай рассинхрона точки глаз. */
const MAX_LEAN_PX = 24;
/** Скорость перехода между позами оружия (1/с). */
const POSE_SPEED = 14;
/** Фазы броска гранаты (доля длительности действия): к груди → замах → бросок → доводка. */
const THROW_READY = 0.3;
const THROW_WIND = 0.62;
const THROW_RELEASE = 0.92;

const smooth = (a: number, b: number, t: number) => {
  const k = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
const mix = (a: { x: number; y: number }, b: { x: number; y: number }, k: number) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function colorOf(id: string | undefined, fallback: number): number {
  if (!id) return fallback;
  const c = items().get(id).color;
  return c ? Phaser.Display.Color.HexStringToColor(c).color : fallback;
}

/** Смешать цвет с белым/чёрным (k>1 — светлее). */
function shadeColor(c: number, k: number): number {
  const r = Math.min(255, ((c >> 16) & 255) * k);
  const g = Math.min(255, ((c >> 8) & 255) * k);
  const b = Math.min(255, (c & 255) * k);
  return (r << 16) | (g << 8) | b;
}

export class CharacterView {
  readonly root: Phaser.GameObjects.Container;
  private readonly shadow: Phaser.GameObjects.Image;
  private readonly legL: Phaser.GameObjects.Image;
  private readonly legR: Phaser.GameObjects.Image;
  private readonly torso: Phaser.GameObjects.Image;
  private readonly vest: Phaser.GameObjects.Image;
  private readonly pack: Phaser.GameObjects.Image;
  private readonly armL: Phaser.GameObjects.Image;
  private readonly armR: Phaser.GameObjects.Image;
  private readonly gun: Phaser.GameObjects.Image;
  private readonly handL: Phaser.GameObjects.Image;
  private readonly handR: Phaser.GameObjects.Image;
  /** Граната в руке при броске. */
  private readonly nade: Phaser.GameObjects.Image;
  /** Щит перед корпусом (только у босса). */
  private readonly shieldImg: Phaser.GameObjects.Image | null;
  private readonly head: Phaser.GameObjects.Image;
  private readonly helmet: Phaser.GameObjects.Image;
  private readonly headset: Phaser.GameObjects.Image;
  private readonly nvg: Phaser.GameObjects.Image;
  private label: Phaser.GameObjects.Text | null = null;
  private readonly jacket: number;
  private readonly pants: number;
  private phase = 0;
  private gunKey = '';
  private weapon: WeaponTop | null = null;
  private melee = false;
  private equipKey = '';
  /** Сглаженная поза оружия (x, y, поворот). */
  private pose: { x: number; y: number; r: number } | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    readonly ch: Character,
    parent?: Phaser.GameObjects.Layer | null,
  ) {
    ensureCharacterTextures(scene);
    const h = hashStr(ch.id);
    const variants = CLOTHES[ch.faction] ?? CLOTHES.wild;
    [this.jacket, this.pants] = variants[h % variants.length];
    const img = (key: string) => scene.add.image(0, 0, key).setScale(INV);
    this.shadow = img('ch_shadow').setAlpha(0.8);
    this.legL = img('ch_leg').setTint(this.pants);
    this.legR = img('ch_leg').setTint(this.pants);
    this.torso = img('ch_torso').setTint(this.jacket);
    this.vest = img('ch_vest').setVisible(false);
    this.pack = img('ch_pack').setVisible(false);
    this.armL = img('ch_arm').setOrigin(0, 0.5).setTint(this.jacket);
    this.armR = img('ch_arm').setOrigin(0, 0.5).setTint(this.jacket);
    this.gun = img('ch_hand').setOrigin(0, 0.5).setVisible(false);
    this.handL = img('ch_hand');
    this.handR = img('ch_hand');
    this.nade = scene.add.image(0, 0, 'grenade').setScale(0.9).setVisible(false);
    this.shieldImg = ch.shield ? img('ch_shield').setScale((INV * ch.shield.radiusPx) / SHIELD_TEX_RADIUS) : null;
    this.head = img(`ch_head_${(h >>> 3) % 4}`);
    this.helmet = img('ch_helmet').setVisible(false);
    this.headset = img('ch_headset').setVisible(false);
    this.nvg = img('ch_nvg').setVisible(false);
    this.root = scene.add.container(ch.x, ch.y, [
      this.shadow,
      this.legL,
      this.legR,
      this.torso,
      this.vest,
      this.pack,
      this.armL,
      this.armR,
      this.gun,
      this.handL,
      this.handR,
      this.nade,
      ...(this.shieldImg ? [this.shieldImg] : []),
      this.head,
      this.helmet,
      this.headset,
      this.nvg,
    ]);
    this.phase = (h % 628) / 100;
    if (parent) parent.add(this.root);
  }

  setLabel(scene: Phaser.Scene, text: string | null): void {
    if (!text) {
      this.label?.destroy();
      this.label = null;
      return;
    }
    if (!this.label) {
      this.label = scene.add.text(0, -26, text, { fontFamily: 'Consolas, monospace', fontSize: '10px', color: '#ffe070', backgroundColor: 'rgba(0,0,0,0.5)' }).setOrigin(0.5);
      this.root.add(this.label);
    } else this.label.setText(text);
  }

  /** Снаряжение поменялось — перекрасить жилет, рюкзак, шлем. */
  private refreshEquipment(): void {
    const s = this.ch.equipment.slots;
    const key = `${s.armor?.id}|${s.rig?.id}|${s.backpack?.id}|${s.helmet?.id}|${s.headphones?.id}|${s.face?.id}`;
    if (key === this.equipKey) return;
    this.equipKey = key;
    const vestId = s.armor?.id ?? s.rig?.id;
    this.vest.setVisible(!!vestId);
    if (vestId) {
      this.vest.setTint(colorOf(vestId, 0x4f5443));
      this.vest.setScale(INV * (s.armor ? 1 : 0.85));
    }
    this.pack.setVisible(!!s.backpack);
    if (s.backpack) this.pack.setTint(colorOf(s.backpack.id, 0x4f5a3a)).setScale(INV * (0.9 + items().get(s.backpack.id).w * 0.05));
    this.helmet.setVisible(!!s.helmet);
    if (s.helmet) this.helmet.setTint(colorOf(s.helmet.id, 0x4c5a3c));
    this.headset.setVisible(!!s.headphones);
  }

  private refreshWeapon(): void {
    const w = this.ch.activeWeapon;
    let key = '';
    let top: WeaponTop | null = null;
    let melee = false;
    if (w) {
      const def = items().get(w.id);
      if (def.weapon) {
        top = weaponTopTexture(this.scene, w);
        key = top?.key ?? '';
      } else if (def.melee) {
        key = ensureKnifeTexture(this.scene);
        melee = true;
      }
    }
    if (key === this.gunKey) return;
    this.gunKey = key;
    this.weapon = top;
    this.pose = null; // другое оружие — своя поза без перехода
    this.melee = melee;
    this.gun.setVisible(!!key);
    if (key) this.gun.setTexture(key).setOrigin(0, 0.5).setScale(INV);
  }

  update(dt = 1 / 60, time = 0): void {
    const ch = this.ch;
    this.root.setPosition(ch.x, ch.y);
    this.root.setRotation(ch.facing);
    // подпись (отладка) — всегда над головой и не вращается вместе с персонажем
    if (this.label) this.label.setPosition(-26 * Math.sin(ch.facing), -26 * Math.cos(ch.facing)).setRotation(-ch.facing);
    this.refreshEquipment();
    this.refreshWeapon();

    // --- шаг ---
    const moving = ch.moving && ch.speed > 5;
    const stride = ch.stance === 'prone' ? 0 : ch.sprinting ? 6 : ch.stance === 'crouch' ? 3 : 4.5;
    if (moving) this.phase += (ch.speed * dt) / (ch.sprinting ? 16 : 12);
    const s = moving ? Math.sin(this.phase) : 0;
    const bob = moving ? Math.abs(Math.cos(this.phase)) : 0;

    // --- тень (не вращается вместе с телом: сдвиг в мировых координатах) ---
    const sx = 3;
    const sy = 4;
    const cf = Math.cos(-ch.facing);
    const sf = Math.sin(-ch.facing);
    this.shadow.setPosition(sx * cf - sy * sf, sx * sf + sy * cf);
    this.shadow.setScale(INV * (ch.stance === 'prone' ? 1.25 : 1), INV * (ch.stance === 'prone' ? 0.8 : 1));

    // --- ноги / стойка ---
    // Выглядывание: голова, корпус и оружие уходят вбок ровно к точке глаз/ствола, из которой
    // персонаж видит и стреляет (ch.eyeX/eyeY — уже с упором в стену). leanY — сдвиг вправо от взгляда.
    const ex = ch.eyeX - ch.x;
    const ey = ch.eyeY - ch.y;
    const leanY = Math.abs(ch.lean) < 0.01 ? 0 : clamp(-ex * Math.sin(ch.facing) + ey * Math.cos(ch.facing), -MAX_LEAN_PX, MAX_LEAN_PX);
    if (ch.stance === 'prone') {
      this.legL.setPosition(-15, -3).setScale(INV * 1.2, INV);
      this.legR.setPosition(-15, 3).setScale(INV * 1.2, INV);
      this.torso.setPosition(-2, leanY * 0.45).setScale(INV * 1.25, INV * 0.95);
    } else if (ch.stance === 'crouch') {
      this.legL.setPosition(4 + s * stride, -5).setScale(INV * 0.9, INV);
      this.legR.setPosition(4 - s * stride, 5).setScale(INV * 0.9, INV);
      this.torso.setPosition(-1, leanY * 0.55).setScale(INV * 0.92, INV * 0.95);
    } else {
      this.legL.setPosition(-1 + s * stride, -4.5).setScale(INV);
      this.legR.setPosition(-1 - s * stride, 4.5).setScale(INV);
      const k = 1 + bob * 0.025;
      this.torso.setPosition(0, leanY * 0.55).setScale(INV * k, INV * k);
    }
    // --- бросок гранаты: p — доля действия, twist — разворот корпуса (правое плечо назад > 0) ---
    const throwing = ch.action?.kind === 'throw';
    const p = throwing && ch.action ? Math.min(1, ch.action.elapsed / Math.max(0.01, ch.action.duration)) : 0;
    const twist = throwing ? smooth(THROW_READY, THROW_WIND, p) * 0.4 - smooth(THROW_WIND, THROW_RELEASE, p) * 0.7 : 0;
    this.torso.setRotation((moving ? s * 0.05 : 0) + twist);
    this.vest.setPosition(this.torso.x + 0.5, this.torso.y).setRotation(this.torso.rotation);
    this.pack.setPosition(this.torso.x - 8.5, this.torso.y).setRotation(this.torso.rotation);

    // --- попадание: вспышка и толчок ---
    const hurt = time - ch.lastHurtTime;
    const flash = hurt >= 0 && hurt < HIT_FLASH;
    this.torso.setTint(flash ? 0xff7a6a : this.jacket);
    const knock = flash ? (1 - hurt / HIT_FLASH) * 2 : 0;

    // --- оружие и руки ---
    const rt = ch.tags.weapon as WeaponRuntime | undefined;
    const since = rt ? time - rt.lastShotTime : 99;
    const kick = since >= 0 && since < RECOIL_TIME ? (1 - since / RECOIL_TIME) : 0;
    const reloading = ch.action?.kind === 'reload' || ch.action?.kind === 'load_internal' || ch.action?.kind === 'chamber';
    const tc = Math.cos(twist);
    const ts = Math.sin(twist);
    const shL = { x: 1 * tc + 8 * ts + this.torso.x, y: 1 * ts - 8 * tc + this.torso.y };
    const shR = { x: 1 * tc - 8 * ts + this.torso.x, y: 1 * ts + 8 * tc + this.torso.y };
    let handL = { x: 5, y: -7 + s * -2 };
    let handR = { x: 5, y: 7 + s * 2 };
    if (this.weapon && this.gun.visible) {
      const len = this.weapon.len;
      let gx: number;
      let gy: number;
      let rot: number;
      if (this.weapon.cls === 'pistol' && ch.shield) {
        // из-за правого края щита, не опуская его
        gx = 8;
        gy = 15;
        rot = 0.05;
      } else if (this.weapon.cls === 'pistol') {
        gx = 7;
        gy = 1.5;
        rot = 0;
        if (ch.sprinting) {
          // на бегу пистолет прижат к груди стволом вперёд
          gx = 4;
          gy = 4;
          rot = 0.12 + s * 0.05;
        }
      } else {
        // приклад у правого плеча, оружие правее головы (щека к прикладу при прицеливании)
        gx = ch.aiming ? -4 : -6;
        gy = ch.aiming ? 6 : 7.5;
        rot = ch.aiming ? 0 : 0.1;
        if (ch.sprinting) {
          // на бегу винтовка у груди стволом вперёд, чуть вниз-внутрь, покачивается в такт шагам
          gx = -3;
          gy = 6.5;
          rot = -0.1 + s * 0.06;
        }
      }
      if (reloading) {
        rot += 0.45;
        gx -= 2;
      }
      if (throwing) {
        // оружие уходит в левую руку стволом вперёд-влево, освобождая правую
        const k = smooth(0, 0.2, p);
        const pistol = this.weapon.cls === 'pistol';
        gx += ((pistol ? 4 : -3) - gx) * k;
        gy += ((pistol ? -5 : -2.5) - gy) * k;
        rot += ((pistol ? -0.5 : -0.65) - rot) * k;
      }
      // плавный переход между позами (бег, прицел, перезарядка) — без рывков
      const pk = 1 - Math.exp(-dt * POSE_SPEED);
      const pose = (this.pose ??= { x: gx, y: gy, r: rot });
      pose.x += (gx - pose.x) * pk;
      pose.y += (gy - pose.y) * pk;
      pose.r += (rot - pose.r) * pk;
      gx = pose.x;
      gy = pose.y;
      rot = pose.r;
      gx -= kick * 3 + knock;
      rot += kick * (Math.sin(time * 90) * 0.04);
      gy += s * 0.6 + leanY;
      this.gun.setPosition(gx, gy).setRotation(rot);
      const along = (k: number, side = 0) => ({ x: gx + Math.cos(rot) * len * k - Math.sin(rot) * side, y: gy + Math.sin(rot) * len * k + Math.cos(rot) * side });
      if (throwing) {
        handL = along(this.weapon.cls === 'pistol' ? 0.3 : 0.5, 0.6);
      } else if (ch.shield) {
        // правая рука — пистолет, левая держит щит изнутри
        handR = along(0.3, 0.5);
        handL = { x: 13, y: -5 };
      } else if (this.weapon.cls === 'pistol') {
        handR = along(0.3, 0.5);
        handL = along(0.3, -1.8);
      } else {
        handR = along(0.36, 0.6);
        handL = reloading ? along(0.42 + Math.sin(time * 9) * 0.06, 3.5) : along(0.68, -0.6);
      }
    } else if (this.melee && this.gun.visible) {
      const jab = kick > 0 ? kick * 6 : 0;
      if (throwing) {
        // нож перехвачен левой рукой
        this.gun.setPosition(6, -7).setRotation(-0.4);
        handL = { x: 6, y: -7 };
      } else {
        this.gun.setPosition(9 + jab, 8).setRotation(-0.2);
        handR = { x: 9 + jab, y: 8 };
        handL = { x: 3, y: -8 + s * -2 };
      }
    }
    if (throwing) {
      // правая рука: граната к груди → замах назад-вбок → резкий бросок вперёд (ускорение) → доводка
      const chest = { x: 7, y: 3.5 };
      const back = { x: -9 + this.torso.x, y: 12.5 };
      const fwd = { x: 14, y: 1.5 };
      const swing = Math.min(1, Math.max(0, (p - THROW_WIND) / (THROW_RELEASE - THROW_WIND)));
      handR = mix(handR, chest, smooth(0, THROW_READY, p));
      handR = mix(handR, back, smooth(THROW_READY, THROW_WIND, p));
      handR = mix(handR, fwd, swing * swing);
      this.nade.setPosition(handR.x + 1.5, handR.y).setVisible(true);
    } else this.nade.setVisible(false);
    this.placeArm(this.armL, shL, handL);
    this.placeArm(this.armR, shR, handR);
    this.handL.setPosition(handL.x, handL.y);
    this.handR.setPosition(handR.x, handR.y);

    // --- голова и снаряжение на ней ---
    const hx = 1 + this.torso.x * 0.5;
    const hy = leanY;
    this.head.setPosition(hx, hy);
    this.helmet.setPosition(hx, hy);
    this.headset.setPosition(hx, hy);
    const face = ch.equipment.slots.face;
    this.nvg.setPosition(hx + 5, hy).setVisible(ch.nvgOn && !!face && items().get(face.id).category === 'nvg');
    this.root.setAlpha(ch.alive ? 1 : 0.9);
  }

  /** Дульный срез нарисованного оружия в мировых координатах (для вспышки выстрела). */
  muzzleWorld(): { x: number; y: number } | null {
    if (!this.weapon || !this.gun.visible) return null;
    const lx = this.gun.x + Math.cos(this.gun.rotation) * this.weapon.len;
    const ly = this.gun.y + Math.sin(this.gun.rotation) * this.weapon.len;
    const c = Math.cos(this.root.rotation);
    const s = Math.sin(this.root.rotation);
    return { x: this.root.x + lx * c - ly * s, y: this.root.y + lx * s + ly * c };
  }

  private placeArm(arm: Phaser.GameObjects.Image, from: { x: number; y: number }, to: { x: number; y: number }): void {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const d = Math.max(3, Math.hypot(dx, dy));
    arm.setPosition(from.x, from.y);
    arm.setRotation(Math.atan2(dy, dx));
    arm.setScale((d / ARM_LEN) * INV, INV);
  }

  destroy(): void {
    this.root.destroy();
  }
}

/**
 * Тело погибшего: та же фигура, раскинутые руки и ноги, оружие рядом, растекающаяся кровь.
 * Возвращает контейнер (для слоя под маской видимости) и функцию анимации лужи.
 */
export function makeCorpse(scene: Phaser.Scene, ch: Character, x: number, y: number, facing: number): { root: Phaser.GameObjects.Container; pool: Phaser.GameObjects.Image } {
  ensureCharacterTextures(scene);
  const h = hashStr(ch.id);
  const variants = CLOTHES[ch.faction] ?? CLOTHES.wild;
  const [jacket, pants] = variants[h % variants.length];
  const dark = (c: number) => shadeColor(c, 0.8);
  const img = (key: string, px: number, py: number, rot = 0) => scene.add.image(px, py, key).setScale(INV).setRotation(rot);
  const spread = ((h >>> 5) % 100) / 100;
  const parts: Phaser.GameObjects.GameObject[] = [];
  parts.push(img('ch_leg', -12, -6, -0.3 - spread * 0.3).setTint(dark(pants)));
  parts.push(img('ch_leg', -12, 6, 0.25 + spread * 0.3).setTint(dark(pants)));
  parts.push(img('ch_torso', 0, 0).setTint(dark(jacket)));
  const s = ch.equipment.slots;
  const vestId = s.armor?.id ?? s.rig?.id;
  if (vestId) parts.push(img('ch_vest', 0.5, 0).setTint(dark(colorOf(vestId, 0x4f5443))));
  if (s.backpack) parts.push(img('ch_pack', -8.5, 0).setTint(dark(colorOf(s.backpack.id, 0x4f5a3a))));
  const armL = img('ch_arm', 1, -8, -1.3 - spread * 0.5).setOrigin(0, 0.5).setTint(dark(jacket));
  const armR = img('ch_arm', 1, 8, 1.1 + spread * 0.6).setOrigin(0, 0.5).setTint(dark(jacket));
  parts.push(armL, armR);
  parts.push(img('ch_hand', 1 + Math.cos(-1.3 - spread * 0.5) * 12, -8 + Math.sin(-1.3 - spread * 0.5) * 12));
  parts.push(img('ch_hand', 1 + Math.cos(1.1 + spread * 0.6) * 12, 8 + Math.sin(1.1 + spread * 0.6) * 12));
  parts.push(img(`ch_head_${(h >>> 3) % 4}`, 4, 0));
  if (s.helmet) parts.push(img('ch_helmet', 4, 0).setTint(dark(colorOf(s.helmet.id, 0x4c5a3c))));
  // щит остаётся лежать рядом с телом — декорация без взаимодействия (не предмет, в лут не попадает)
  if (ch.shield) parts.push(img('ch_shield', 10, -6, -0.9 - spread).setScale((INV * ch.shield.radiusPx) / SHIELD_TEX_RADIUS).setTint(0xb0b0b0));
  const pool = scene.add.image(x - Math.cos(facing) * 2, y - Math.sin(facing) * 2, 'blood').setAlpha(0.85).setRotation(h % 6).setScale(0.3);
  const root = scene.add.container(x, y, parts).setRotation(facing + (spread - 0.5) * 0.6);
  return { root, pool };
}
