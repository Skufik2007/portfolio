import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Balance, items } from '../src/config/GameData';
import { Rng } from '../src/core/Rng';
import { addEffect, applyDamage, createHealth, isBlack, type HealthConfig } from '../src/systems/health/BodyParts';
import { applyMedical } from '../src/systems/health/MedicalSystem';
import { createEquipment } from '../src/systems/inventory/Equipment';
import { createItem } from '../src/systems/inventory/Item';
import { createBlankProfile } from '../src/systems/profile/Profile';
import { RaidSession } from '../src/systems/raid/RaidSession';
import { RaidWorld } from '../src/systems/raid/RaidWorld';
import type { TiledMapJson } from '../src/systems/world/TiledLoader';
import { loadMap } from './helpers';

const cfg = Balance.health as unknown as HealthConfig;
const db = items();

describe('Хирургические наборы', () => {
  it('малый — 3 применения, большой — 9', () => {
    expect(db.get('med_surgery').med?.resource).toBe(3);
    expect(db.get('med_surgery_big').med?.resource).toBe(9);
  });
  it('каждая операция тратит одно применение большого набора', () => {
    const kit = createItem(db, 'med_surgery_big');
    const h = createHealth(cfg);
    applyDamage(h, 'leftLeg', 70, cfg, new Rng(1));
    applyDamage(h, 'rightLeg', 70, cfg, new Rng(2));
    applyMedical(db.get('med_surgery_big'), kit, h, cfg);
    applyMedical(db.get('med_surgery_big'), kit, h, cfg);
    expect(isBlack(h.parts.leftLeg)).toBe(false);
    expect(isBlack(h.parts.rightLeg)).toBe(false);
    expect(kit.res).toBe(7);
  });
});

describe('Бег под обезболом', () => {
  function world(): RaidWorld {
    return new RaidWorld({
      request: { mapId: 'zone_north', night: false, practice: true, seed: 'pk' },
      map: loadMap('zone_north.tmj'),
      casual: false,
      playerName: 'Тест',
      playerEquipment: createEquipment(),
      playerHealth: null,
      playerSkills: null,
      raidMinutes: 25,
    });
  }
  function trySprint(w: RaidWorld): boolean {
    const p = w.player;
    p.facing = 0;
    Object.assign(p.intent, { moveX: 1, moveY: 0, lookAngle: 0, sprint: true, aim: false, lean: 0 });
    w.update(1 / 60);
    return p.sprinting;
  }

  it('перелом ноги не даёт бежать, пока не принят обезбол', () => {
    const w = world();
    w.player.health.parts.leftLeg.fracture = true;
    expect(trySprint(w)).toBe(false);
    addEffect(w.player.health, 'painkiller', 60, 1);
    expect(trySprint(w)).toBe(true);
  });

  it('с «чёрной» ногой можно бежать под любым обезболом (в т.ч. стимулятором «Сила»)', () => {
    for (const effect of ['painkiller', 'painRelief'] as const) {
      const w = world();
      applyDamage(w.player.health, 'rightLeg', 70, cfg, new Rng(3));
      expect(isBlack(w.player.health.parts.rightLeg)).toBe(true);
      expect(trySprint(w)).toBe(false);
      addEffect(w.player.health, effect, 60, 1);
      expect(trySprint(w)).toBe(true);
    }
  });
});

describe('Обыск контейнера', () => {
  it('предметы находятся по порядку: слева направо, сверху вниз; остальные остаются скрытыми', () => {
    const json = JSON.parse(readFileSync(resolve(__dirname, '..', 'maps', 'zone_north.tmj'), 'utf8')) as TiledMapJson;
    const profile = createBlankProfile('Тест', 'hardcore');
    const s = new RaidSession(profile, { mapId: 'zone_north', night: false, practice: true, seed: 'search' }, json, false);
    const c = [...s.containers.values()].find((x) => !x.searched && x.grid.items.length >= 2);
    expect(c).toBeTruthy();
    const target = { kind: 'container' as const, c: c! };
    const order = s.searchItems(target);
    const pos = order.map((it) => c!.grid.items.find((p) => p.item === it)!);
    for (let i = 1; i < pos.length; i++) expect(pos[i].y * 100 + pos[i].x).toBeGreaterThan(pos[i - 1].y * 100 + pos[i - 1].x);
    expect(order.every((it) => s.isHidden(target, it))).toBe(true);
    expect(s.searchingNow(target)).toBe(order[0]);
    c!.revealed.add(order[0].uid);
    expect(s.isHidden(target, order[0])).toBe(false);
    expect(s.isHidden(target, order[1])).toBe(true);
    expect(s.searchingNow(target)).toBe(order[1]);
  });
});
