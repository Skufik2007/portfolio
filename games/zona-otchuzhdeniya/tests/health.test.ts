import { describe, expect, it } from 'vitest';
import { Balance, items } from '../src/config/GameData';
import { Rng } from '../src/core/Rng';
import { applyDamage, createHealth, tickHealth, isBlack, inPain, type HealthConfig } from '../src/systems/health/BodyParts';
import { applyMedical } from '../src/systems/health/MedicalSystem';
import { createItem } from '../src/systems/inventory/Item';

const cfg = Balance.health as unknown as HealthConfig;
const db = items();

describe('Части тела и смерть', () => {
  it('смерть от урона в голову', () => {
    const h = createHealth(cfg);
    applyDamage(h, 'head', 36, cfg, new Rng(1));
    expect(h.dead).toBe(true);
    expect(h.deathPart).toBe('head');
  });
  it('смерть от урона в грудь', () => {
    const h = createHealth(cfg);
    applyDamage(h, 'thorax', 40, cfg, new Rng(1));
    expect(h.dead).toBe(false);
    applyDamage(h, 'thorax', 50, cfg, new Rng(1));
    expect(h.dead).toBe(true);
  });
  it('урон по «чёрной» ноге распределяется и в итоге убивает', () => {
    const h = createHealth(cfg);
    const rng = new Rng(3);
    applyDamage(h, 'leftLeg', 65, cfg, rng);
    expect(isBlack(h.parts.leftLeg)).toBe(true);
    expect(h.dead).toBe(false);
    const thoraxBefore = h.parts.thorax.hp;
    applyDamage(h, 'leftLeg', 30, cfg, rng);
    expect(h.parts.thorax.hp).toBeLessThan(thoraxBefore);
    for (let i = 0; i < 40 && !h.dead; i++) applyDamage(h, 'leftLeg', 40, cfg, rng);
    expect(h.dead).toBe(true);
  });
});

describe('Кровотечения и медицина', () => {
  it('кровотечение без лечения убивает', () => {
    const h = createHealth(cfg);
    h.parts.thorax.heavyBleed = true;
    const rng = new Rng(5);
    let t = 0;
    while (!h.dead && t < 600) {
      tickHealth(h, 0.5, cfg, rng, { sprinting: false, noSurvival: true });
      t += 0.5;
    }
    expect(h.dead).toBe(true);
  });
  it('лёгкое кровотечение на руке тоже убивает (через «чёрную» конечность)', () => {
    const h = createHealth(cfg);
    h.parts.leftArm.lightBleed = true;
    const rng = new Rng(6);
    let t = 0;
    while (!h.dead && t < 3600) {
      tickHealth(h, 1, cfg, rng, { sprinting: false, noSurvival: true });
      t += 1;
    }
    expect(h.dead).toBe(true);
  });
  it('бинт останавливает лёгкое кровотечение, жгут — тяжёлое', () => {
    const h = createHealth(cfg);
    h.parts.leftLeg.lightBleed = true;
    h.parts.thorax.heavyBleed = true;
    const bandage = createItem(db, 'med_bandage');
    const r = applyMedical(db.get('med_bandage'), bandage, h, cfg);
    expect(r.applied).toBe(true);
    expect(r.depleted).toBe(true);
    expect(h.parts.leftLeg.lightBleed).toBe(false);
    expect(h.parts.thorax.heavyBleed).toBe(true);
    applyMedical(db.get('med_tourniquet'), createItem(db, 'med_tourniquet'), h, cfg);
    expect(h.parts.thorax.heavyBleed).toBe(false);
  });
  it('аптечка сначала снимает кровотечения, потом лечит HP и тратит очки', () => {
    const h = createHealth(cfg);
    applyDamage(h, 'stomach', 30, cfg, new Rng(1));
    h.parts.rightArm.lightBleed = true;
    const kit = createItem(db, 'med_salva');
    applyMedical(db.get('med_salva'), kit, h, cfg);
    expect(h.parts.rightArm.lightBleed).toBe(false);
    expect(h.parts.stomach.hp).toBeGreaterThan(40);
    expect(kit.res).toBeLessThan(400);
  });
  it('хирургия возвращает «чёрную» часть к 1 HP и снижает максимум', () => {
    const h = createHealth(cfg);
    applyDamage(h, 'rightLeg', 70, cfg, new Rng(1));
    expect(isBlack(h.parts.rightLeg)).toBe(true);
    applyMedical(db.get('med_surgery'), createItem(db, 'med_surgery'), h, cfg);
    expect(h.parts.rightLeg.hp).toBe(1);
    expect(h.parts.rightLeg.max).toBeLessThan(65);
  });
  it('обезболивающее снимает боль', () => {
    const h = createHealth(cfg);
    applyDamage(h, 'leftArm', 10, cfg, new Rng(1));
    expect(inPain(h)).toBe(true);
    applyMedical(db.get('med_analgin'), createItem(db, 'med_analgin'), h, cfg);
    expect(inPain(h)).toBe(false);
  });
  it('еда и вода восполняют показатели, при нуле — урон', () => {
    const h = createHealth(cfg);
    h.hydration = 10;
    applyMedical(db.get('f_water'), createItem(db, 'f_water'), h, cfg);
    expect(h.hydration).toBe(70);
    h.hydration = 0;
    const before = h.parts.thorax.hp;
    tickHealth(h, 10, cfg, new Rng(1), { sprinting: false });
    expect(h.parts.thorax.hp).toBeLessThan(before);
  });
});
