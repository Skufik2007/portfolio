import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/Rng';
import { EventBus } from '../src/core/EventBus';
import { MemoryStorage, SaveSystem, SaveError } from '../src/core/SaveSystem';
import { angleDiff, normAngle, segmentCircle } from '../src/core/math';

describe('Rng', () => {
  it('детерминирован по сиду', () => {
    const a = new Rng('seed-1');
    const b = new Rng('seed-1');
    for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.next());
  });
  it('разные сиды дают разные последовательности', () => {
    expect(new Rng('a').next()).not.toBe(new Rng('b').next());
  });
  it('int в пределах', () => {
    const r = new Rng(42);
    for (let i = 0; i < 1000; i++) {
      const v = r.int(3, 7);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(7);
    }
  });
  it('weighted учитывает веса', () => {
    const r = new Rng('w');
    let heavy = 0;
    for (let i = 0; i < 2000; i++) if (r.weighted(['a', 'b'], (x) => (x === 'a' ? 9 : 1)) === 'a') heavy++;
    expect(heavy / 2000).toBeGreaterThan(0.85);
  });
});

describe('math', () => {
  it('normAngle/angleDiff', () => {
    expect(normAngle(Math.PI * 3)).toBeCloseTo(Math.PI);
    expect(angleDiff(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2);
  });
  it('segmentCircle', () => {
    expect(segmentCircle(0, 0, 10, 0, 5, 0, 1)).toBeCloseTo(0.4);
    expect(segmentCircle(0, 0, 10, 0, 5, 5, 1)).toBe(-1);
  });
});

describe('EventBus', () => {
  it('on/emit/off', () => {
    const bus = new EventBus<{ ping: { n: number } }>();
    let got = 0;
    const off = bus.on('ping', (p) => (got += p.n));
    bus.emit('ping', { n: 2 });
    off();
    bus.emit('ping', { n: 5 });
    expect(got).toBe(2);
  });
});

describe('SaveSystem', () => {
  it('сохраняет и загружает', () => {
    const s = new SaveSystem<{ x: number }>(new MemoryStorage(), 'k', 1, {});
    s.save({ x: 5 });
    expect(s.load()).toEqual({ x: 5 });
  });
  it('применяет миграции по цепочке', () => {
    const storage = new MemoryStorage();
    storage.setItem('k', JSON.stringify({ schema: 1, savedAt: 0, game: 'zona-otchuzhdeniya', data: { money: 10 } }));
    const s = new SaveSystem<{ money: number; level: number; stash: string[] }>(storage, 'k', 3, {
      1: (d) => ({ ...d, level: 1 }),
      2: (d) => ({ ...d, stash: [] }),
    });
    expect(s.load()).toEqual({ money: 10, level: 1, stash: [] });
  });
  it('отвергает чужой файл и сейв из будущего', () => {
    const s = new SaveSystem<object>(new MemoryStorage(), 'k', 1, {});
    expect(() => s.parse('{"foo":1}')).toThrow(SaveError);
    expect(() => s.parse(JSON.stringify({ schema: 9, game: 'zona-otchuzhdeniya', data: {} }))).toThrow(SaveError);
  });
  it('экспорт -> импорт даёт те же данные', () => {
    const s = new SaveSystem<{ a: number[] }>(new MemoryStorage(), 'k', 2, {});
    const str = s.exportString({ a: [1, 2, 3] });
    expect(s.parse(str)).toEqual({ a: [1, 2, 3] });
  });
});
