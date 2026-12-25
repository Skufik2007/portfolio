import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/Rng';
import { raycast, lineOfSight } from '../src/systems/world/Raycast';
import { moveCircle } from '../src/systems/world/Collision';
import { computeVisibility, canSeePoint, makeVisionParams } from '../src/systems/perception/VisionSystem';
import { hearSound, SoundSystem, type HearingConfig } from '../src/systems/perception/SoundSystem';
import perception from '../src/data/balance/perception.json';
import { gridFromAscii, loadMap } from './helpers';

const T = 32;
const c = (t: number) => (t + 0.5) * T;

describe('Raycast', () => {
  const g = gridFromAscii(['..........', '.....#....', '..........']);
  it('останавливается на стене', () => {
    const hit = raycast(g, c(0), c(1), 1, 0, 1000, (x, y) => g.blocksVision(x, y));
    expect(hit.hit).toBe(true);
    expect(hit.tx).toBe(5);
    expect(hit.dist).toBeCloseTo(5 * T - c(0));
  });
  it('LOS сквозь стену нет, мимо — есть', () => {
    const blocks = (x: number, y: number) => g.blocksVision(x, y);
    expect(lineOfSight(g, c(0), c(1), c(9), c(1), blocks)).toBe(false);
    expect(lineOfSight(g, c(0), c(0), c(9), c(0), blocks)).toBe(true);
  });
});

describe('Collision', () => {
  it('не проходит сквозь стену', () => {
    const g = gridFromAscii(['.....', '..#..', '.....']);
    const p = { x: c(0), y: c(1) };
    moveCircle(g, p, 11, 200, 0);
    expect(p.x).toBeLessThanOrEqual(2 * T - 11 + 0.01);
  });
});

describe('Vision', () => {
  const cfg = perception.vision;
  const params = makeVisionParams(cfg, cfg.dayRange, cfg.peripheryRadius, T);
  const g = gridFromAscii(['....................', '..........#.........', '....................', '.....*..............']);
  it('видно в конусе, не видно за стеной и сзади', () => {
    const vis = computeVisibility(g, c(2), c(1), 0, params);
    expect(vis.contains(c(8), c(1))).toBe(true);
    expect(vis.contains(c(14), c(1))).toBe(false); // за стеной
    expect(vis.contains(c(0) - 40, c(1))).toBe(false); // сзади, дальше периферии
    expect(vis.contains(c(2) - 20, c(1))).toBe(true); // периферия
  });
  it('куст блокирует обзор ИИ', () => {
    expect(canSeePoint(g, c(2), c(3), 0, params, c(8), c(3))).toBe(false);
    expect(canSeePoint(g, c(2), c(2), 0, params, c(8), c(2))).toBe(true);
  });
  it('помечает исследованные клетки', () => {
    const seen = new Set<string>();
    computeVisibility(g, c(2), c(1), 0, params, [], (x, y) => seen.add(`${x},${y}`));
    expect(seen.has('10,1')).toBe(true);
    expect(seen.has('15,1')).toBe(false);
  });
  it('дым закрывает обзор', () => {
    expect(canSeePoint(g, c(2), c(0), 0, params, c(12), c(0), [{ x: c(7), y: c(0), r: 48 }])).toBe(false);
  });
});

describe('Sound', () => {
  const hearing = perception.sound.hearing as HearingConfig;
  const snd = new SoundSystem(perception.sound.types, T);
  const open = gridFromAscii(['..............................']);
  const walled = gridFromAscii(['..........#..........', '..........#..........']);
  it('выстрел слышно, затухание стеной снижает интенсивность', () => {
    const ev = snd.emit('gunshot', c(0), c(0), 'x', 0);
    const l = { x: c(20), y: c(0), hasHeadphones: false, hearingMult: 1 };
    const a = hearSound(open, l, ev, hearing, new Rng(1));
    const ev2 = snd.emit('gunshot', c(0), c(0), 'x', 0);
    const b = hearSound(walled, l, ev2, hearing, new Rng(1));
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect(b!.intensity).toBeLessThan(a!.intensity);
    expect(b!.muffled).toBe(true);
  });
  it('тихий шаг вприсядку далеко не слышен, наушники увеличивают радиус', () => {
    const ev = snd.emit('step_walk', c(0), c(0), 'x', 0);
    const far = { x: c(10), y: c(0), hasHeadphones: false, hearingMult: 1 };
    expect(hearSound(open, far, ev, hearing, new Rng(2))).toBeNull();
    expect(hearSound(open, { ...far, hasHeadphones: true }, ev, hearing, new Rng(2))).not.toBeNull();
    const crouch = snd.emit('step_crouch', c(0), c(0), 'x', 0);
    expect(hearSound(open, { ...far, x: c(5) }, crouch, hearing, new Rng(2))).toBeNull();
  });
});

describe('Карта zone_north', () => {
  const map = loadMap('zone_north.tmj');
  it('разобрана корректно', () => {
    expect(map.grid.width).toBe(200);
    expect(map.extracts.length).toBeGreaterThanOrEqual(8);
    expect(map.spawns.length).toBeGreaterThanOrEqual(10);
    expect(map.grid.doors.length).toBeGreaterThan(40);
    expect(map.grid.doors.filter((d) => d.locked).length).toBeGreaterThanOrEqual(8);
    // босс завода (Директор) задаётся зоной обитания и точками (data/ai/bosses.json), а не ai_zone
    expect(map.bossZones.boss_zone_factory?.length).toBeGreaterThan(0);
    expect(map.bossPoints.some((p) => p.kind === 'spawn')).toBe(true);
  });
  it('у каждой группы спавна есть минимум 3 эвакуации', () => {
    for (const group of ['north', 'west', 'east', 'south']) {
      expect(map.extracts.filter((e) => e.groups.includes(group)).length).toBeGreaterThanOrEqual(3);
    }
  });
  it('точки спавна проходимы', () => {
    for (const s of map.spawns) expect(map.grid.isSolid(map.grid.toTile(s.x), map.grid.toTile(s.y))).toBe(false);
  });
});
