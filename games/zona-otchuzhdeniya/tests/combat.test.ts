import { describe, expect, it } from 'vitest';
import { Balance, items } from '../src/config/GameData';
import { Rng } from '../src/core/Rng';
import { penetrationChance, resolveArmorHit, effectiveArmorValue } from '../src/systems/ballistics/Penetration';
import { applyHit, protectingArmor, type HitConfig } from '../src/systems/ballistics/ArmorSystem';
import { resolveHitZone, resolveLeanHitZone, hitSide, type HitZoneConfig } from '../src/systems/ballistics/HitZoneResolver';
import { ProjectileSystem, type ProjectileHost } from '../src/systems/combat/Projectiles';
import type { Character } from '../src/systems/raid/Character';
import { gridFromAscii } from './helpers';
import { computeWeaponStats } from '../src/systems/ballistics/WeaponStats';
import { createItem } from '../src/systems/inventory/Item';
import { createEquipment } from '../src/systems/inventory/Equipment';
import { createHealth, type HealthConfig } from '../src/systems/health/BodyParts';

const db = items();
const pen = Balance.combat.penetration;
const hitCfg: HitConfig = { penetration: pen, health: Balance.health as unknown as HealthConfig, armorMaterials: Balance.armorMaterials, fragmentationMult: 1.5 };
const ammo = (id: string) => db.get(id).ammo!;

describe('Формула пробития', () => {
  it('эффективный класс снижается с износом', () => {
    expect(effectiveArmorValue(5, 1, pen)).toBe(50);
    expect(effectiveArmorValue(5, 0.5, pen)).toBeLessThan(50);
  });
  it('шанс монотонен по пробитию и падает почти до нуля при сильно меньшем пробитии', () => {
    expect(penetrationChance(55, 5, 1, pen)).toBeGreaterThan(0.8);
    expect(penetrationChance(50, 5, 1, pen)).toBeCloseTo(0.75);
    expect(penetrationChance(12, 5, 1, pen)).toBeLessThan(0.01);
    expect(penetrationChance(30, 5, 1, pen)).toBeLessThan(penetrationChance(40, 5, 1, pen));
  });
  it('изношенная броня защищает хуже', () => {
    expect(penetrationChance(34, 4, 0.3, pen)).toBeGreaterThan(penetrationChance(34, 4, 1, pen));
  });
});

describe('Критерий: бронебойный пробивает 5 класс, мягкий — нет', () => {
  const vestDef = db.get('ar_granit5');
  const armor = vestDef.armor!;
  const destr = Balance.armorMaterials[armor.material].destructibility;
  const input = (ammoId: string, durability = armor.durability) => ({
    damage: ammo(ammoId).damage,
    penetration: ammo(ammoId).penetration,
    armorDamagePct: ammo(ammoId).armorDamage,
    armorClass: armor.class,
    durability,
    maxDurability: armor.durability,
    destructibility: destr,
    bluntThroughput: armor.bluntThroughput,
  });
  it('5,45 БС пробивает «Гранит-5» в большинстве случаев', () => {
    const rng = new Rng('ap');
    let pens = 0;
    for (let i = 0; i < 1000; i++) if (resolveArmorHit(input('a_545_bs'), pen, rng.next()).penetrated) pens++;
    expect(pens / 1000).toBeGreaterThan(0.8);
  });
  it('5,45 ОП (мягкая) не пробивает, но наносит тупой урон и портит броню', () => {
    const rng = new Rng('soft');
    for (let i = 0; i < 500; i++) {
      const r = resolveArmorHit(input('a_545_sp'), pen, rng.next());
      expect(r.penetrated).toBe(false);
      expect(r.bodyDamage).toBeGreaterThan(0);
      expect(r.bodyDamage).toBeLessThan(ammo('a_545_sp').damage * 0.5);
      expect(r.newDurability).toBeLessThan(armor.durability);
    }
  });
  it('непробитие портит броню сильнее, чем пробитие тем же патроном', () => {
    const blocked = resolveArmorHit(input('a_545_ps'), pen, 0.9999);
    const pierced = resolveArmorHit(input('a_545_ps'), pen, 0);
    expect(blocked.penetrated).toBe(false);
    expect(pierced.penetrated).toBe(true);
    expect(blocked.armorWear).toBeGreaterThan(pierced.armorWear);
  });
});

describe('Зоны попадания', () => {
  const cfg = Balance.combat.hitZones as unknown as HitZoneConfig;
  it('определяет сторону по углу прихода', () => {
    // цель смотрит вправо (0), пуля летит влево (π) — пришла спереди
    expect(hitSide(Math.PI, 0, cfg)).toBe('front');
    expect(hitSide(0, 0, cfg)).toBe('back');
    expect(hitSide(Math.PI / 2, 0, cfg)).toBe('side');
  });
  it('голова — малый шанс, растёт при прицеливании вблизи', () => {
    const count = (aim: boolean, dist: number) => {
      const rng = new Rng(`hz${aim}${dist}`);
      let heads = 0;
      for (let i = 0; i < 5000; i++) if (resolveHitZone(Math.PI, 0, aim, dist, rng, cfg).part === 'head') heads++;
      return heads / 5000;
    };
    const far = count(false, 40);
    const close = count(true, 2);
    expect(far).toBeGreaterThan(0.06);
    expect(far).toBeLessThan(0.13);
    expect(close).toBeGreaterThan(far);
  });
  it('в высунувшуюся при выглядывании часть попадает голова, грудь или рука со стороны наклона', () => {
    const rng = new Rng('lean');
    const parts = new Map<string, number>();
    for (let i = 0; i < 3000; i++) {
      const z = resolveLeanHitZone(1, rng, cfg);
      parts.set(z.part, (parts.get(z.part) ?? 0) + 1);
    }
    expect([...parts.keys()].sort()).toEqual(['head', 'rightArm', 'thorax']);
    expect((parts.get('head') ?? 0) / 3000).toBeGreaterThan(0.3);
    expect(resolveLeanHitZone(-1, rng, cfg).part).not.toBe('rightArm');
  });
  it('пуля попадает в высунувшуюся при выглядывании голову, пролетая мимо корпуса', () => {
    const grid = gridFromAscii(['.......', '.......', '.......', '.......'], 32);
    const headY = 2.5 * 32 - 0.55 * 32;
    const target = { id: 't', alive: true, x: 4.5 * 32, y: 2.5 * 32, radius: 0.36 * 32, lean: 0, eyeX: 0, eyeY: 0, stance: 'stand' } as unknown as Character;
    const shoot = (lean: number) => {
      target.lean = lean;
      target.eyeX = target.x;
      target.eyeY = target.y - lean * 0.55 * 32; // смотрит вправо: наклон «влево» = вверх
      const ps = new ProjectileSystem({ maxRangePx: 5000, minSpeedPx: 1, dragPerPx: 0, damageFalloff: 0, penetrationFalloff: 0, ignoreShooterSeconds: 0, lowCover: { blockChance: 0, crouchBonus: 0, shooterAdjacentPx: 0, protectPx: 0 }, ricochet: { maxGrazingRad: 0, speedKeep: 1, damageKeep: 1 } });
      const hits: boolean[] = [];
      const host: ProjectileHost = { grid, rng: new Rng('p'), time: 0, charactersAlong: () => [target], onCharacterHit: (_p, _ch, _x, _y, l) => hits.push(l), onImpact: () => {} };
      // пуля летит горизонтально на уровне головы, мимо корпуса
      ps.spawn({ x: 0, y: headY, dx: 1, dy: 0, speed: 800, damage: 50, penetration: 30, armorDamage: 0, lightBleed: 0, heavyBleed: 0, frag: 0, ricochetChance: 0, tracer: false, fragment: false, shooterId: 's', shooterAiming: true, weaponId: 'w', ammoId: 'a', born: 0 });
      for (let i = 0; i < 60; i++) ps.update(1 / 60, host);
      return hits;
    };
    expect(shoot(1)).toEqual([true]);
    expect(shoot(0)).toEqual([]); // без наклона на этой высоте никого нет
  });
  it('шлем защищает только свои подзоны', () => {
    const eq = createEquipment();
    eq.slots.helmet = createItem(db, 'hm_ssh68'); // только head
    expect(protectingArmor(db, eq, 'head', 'head')).not.toBeNull();
    expect(protectingArmor(db, eq, 'head', 'face')).toBeNull();
    eq.slots.armor = createItem(db, 'ar_strazh3');
    expect(protectingArmor(db, eq, 'thorax', null)).not.toBeNull();
    expect(protectingArmor(db, eq, 'leftArm', null)).toBeNull();
    expect(protectingArmor(db, eq, 'leftLeg', null)).toBeNull();
  });
});

describe('Попадание в персонажа', () => {
  it('броня изнашивается, голова без шлема — смерть от одного мощного попадания', () => {
    const eq = createEquipment();
    const h = createHealth(hitCfg.health);
    const r = applyHit(db, eq, h, 'head', 'head', { damage: 90, penetration: 42, armorDamagePct: 60, lightBleedChance: 0, heavyBleedChance: 0, fragmentationChance: 0 }, hitCfg, new Rng(1));
    expect(r.damage.killed).toBe(true);
    expect(h.dead).toBe(true);
  });
  it('модули меняют статы оружия', () => {
    const ak = createItem(db, 'w_ak545', { withDefaults: true });
    const base = computeWeaponStats(db, ak, 1.6);
    ak.mods!.muzzle = createItem(db, 'mz_supp_545');
    const supp = computeWeaponStats(db, ak, 1.6);
    expect(supp.suppressed).toBe(true);
    expect(supp.verticalRecoil).toBeLessThan(base.verticalRecoil);
    expect(supp.ergonomics).toBeLessThan(base.ergonomics);
    ak.mods!.stock = null;
    expect(computeWeaponStats(db, ak, 1.6).verticalRecoil).toBeGreaterThan(supp.verticalRecoil);
  });
});

describe('Прицельный выстрел («Филин»)', () => {
  it('задержка дыхания и неподвижная цель повышают шанс в голову; у винтовки есть настройки', () => {
    const cfg = Balance.combat.hitZones as unknown as HitZoneConfig;
    const mk = items().get('w_vb54').weapon!.marksman!;
    expect(mk.headMultMax).toBeGreaterThan(1);
    expect(mk.stillTargetMult).toBeGreaterThan(1);
    const heads = (mult: number) => {
      const rng = new Rng('mk');
      let n = 0;
      for (let i = 0; i < 6000; i++) if (resolveHitZone(Math.PI, 0, true, 40, rng, cfg, mult).part === 'head') n++;
      return n;
    };
    const base = heads(1);
    const steady = heads(mk.headMultMax);
    const both = heads(mk.headMultMax * mk.stillTargetMult);
    expect(steady).toBeGreaterThan(base * 1.8);
    expect(both).toBeGreaterThan(steady * 1.3);
  });
});
