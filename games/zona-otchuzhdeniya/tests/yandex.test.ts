import zlib from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { AdPolicy } from '../src/platform/AdPolicy';
import { PauseGate } from '../src/platform/PauseGate';
import { CLOUD_BUDGET_BYTES, CloudSaves, buildPayload, byteLength, type CloudBackend, type CloudSlot } from '../src/platform/CloudSaves';
import { YandexSdk, type SdkHost, type YaSdk } from '../src/platform/YandexSdk';
import { SaveStore, slotKey } from '../src/core/SaveStore';
import { MemoryStorage, SaveSystem } from '../src/core/SaveSystem';
import { applyStartingKit } from '../src/core/GameState';
import { PROFILE_MIGRATIONS, PROFILE_SCHEMA, createBlankProfile, type Profile } from '../src/systems/profile/Profile';
import { crc32, makeZip } from '../tools/zip';

const save = (nickname: string, savedAt: number, pad = 0) =>
  JSON.stringify({ schema: 1, savedAt, game: 'zona-otchuzhdeniya', data: { nickname, level: 1, difficulty: 'casual', stats: { raids: 1 }, pad: 'я'.repeat(pad) } });

describe('YandexSdk без SDK (локальный запуск)', () => {
  it('init не зависает, всё — заглушки', async () => {
    const sdk = new YandexSdk({});
    expect(await sdk.init()).toBe(false);
    expect(sdk.available).toBe(false);
    expect(sdk.lang()).toBe('ru');
    expect(await sdk.showFullscreen()).toBe(false);
    expect(await sdk.showRewarded()).toBe(false);
    expect(await sdk.loadData()).toBeNull();
    expect(await sdk.saveData({ a: 1 })).toBe(false);
    expect(() => (sdk.gameReady(), sdk.gameplayStart(), sdk.gameplayStop())).not.toThrow();
  });

  it('init с зависшим SDK обрывается по таймауту', async () => {
    const sdk = new YandexSdk({ YaGames: { init: () => new Promise(() => {}) } });
    expect(await sdk.init(20)).toBe(false);
  });
});

function fakeSdk(over: Partial<{ lang: string; rewarded: boolean }> = {}) {
  const handlers = new Map<string, () => void>();
  const calls: string[] = [];
  const data: Record<string, unknown> = {};
  const sdk: YaSdk = {
    environment: { i18n: { lang: over.lang ?? 'en' } },
    features: { LoadingAPI: { ready: () => void calls.push('ready') }, GameplayAPI: { start: () => void calls.push('start'), stop: () => void calls.push('stop') } },
    adv: {
      showFullscreenAdv: ({ callbacks }) => {
        callbacks.onOpen?.();
        callbacks.onClose?.(true);
      },
      showRewardedVideo: ({ callbacks }) => {
        callbacks.onOpen?.();
        if (over.rewarded !== false) callbacks.onRewarded?.();
        callbacks.onClose?.(true);
      },
    },
    getPlayer: async () => ({ getData: async () => ({ ...data }), setData: async (d) => void Object.assign(data, d) }),
    on: (e, cb) => void handlers.set(e, cb),
    off: (e) => void handlers.delete(e),
  };
  const host: SdkHost = { YaGames: { init: async () => sdk } };
  return { sdk, host, handlers, calls, data };
}

describe('YandexSdk с SDK', () => {
  it('язык, разметка, пауза на время рекламы, события платформы', async () => {
    const f = fakeSdk({ lang: 'TR' });
    const sdk = new YandexSdk(f.host);
    expect(await sdk.init()).toBe(true);
    expect(sdk.lang()).toBe('tr');
    sdk.gameReady();
    sdk.gameReady();
    sdk.gameplayStart();
    sdk.gameplayStart();
    sdk.gameplayStop();
    expect(f.calls).toEqual(['ready', 'start', 'stop']);
    const log: string[] = [];
    sdk.onPause((r) => log.push(`pause:${r}`));
    sdk.onResume((r) => log.push(`resume:${r}`));
    expect(await sdk.showFullscreen()).toBe(true);
    expect(await sdk.showRewarded()).toBe(true);
    f.handlers.get('game_api_pause')?.();
    f.handlers.get('game_api_resume')?.();
    expect(log).toEqual(['pause:ad', 'resume:ad', 'pause:ad', 'resume:ad', 'pause:platform', 'resume:platform']);
  });

  it('rewarded без засчитанного просмотра — false; данные игрока', async () => {
    const f = fakeSdk({ rewarded: false });
    const sdk = new YandexSdk(f.host);
    await sdk.init();
    expect(await sdk.showRewarded()).toBe(false);
    expect(await sdk.saveData({ slot1: { x: 1 } }, true)).toBe(true);
    expect(await sdk.loadData()).toEqual({ slot1: { x: 1 } });
  });

  it('реклама, которая не открылась, не оставляет паузу', async () => {
    vi.useFakeTimers();
    const f = fakeSdk();
    const stuck: YaSdk = { ...f.sdk, adv: { showFullscreenAdv: () => {}, showRewardedVideo: () => {} } };
    const sdk = new YandexSdk({ YaGames: { init: async () => stuck } });
    await sdk.init();
    const pause = vi.fn();
    sdk.onPause(pause);
    const p = sdk.showFullscreen();
    await vi.advanceTimersByTimeAsync(11_000);
    expect(await p).toBe(false);
    expect(pause).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe('AdPolicy', () => {
  it('минимум 3 минуты между запросами и один показ на рейд', () => {
    const p = new AdPolicy();
    const raid1 = {};
    expect(p.tryAcquire(1000, raid1)).toBe(true);
    expect(p.tryAcquire(1000 + 60_000, {})).toBe(false);
    expect(p.waitMs(1000 + 60_000)).toBe(120_000);
    expect(p.tryAcquire(1000 + 180_000, raid1)).toBe(false); // тот же рейд
    expect(p.tryAcquire(1000 + 180_000, {})).toBe(true);
  });
});

describe('PauseGate', () => {
  it('пауза держится, пока есть хоть одна причина', () => {
    const calls: boolean[] = [];
    const g = new PauseGate((p) => calls.push(p));
    g.add('ad');
    g.add('hidden');
    g.remove('ad');
    expect(g.paused).toBe(true);
    g.remove('hidden');
    expect(calls).toEqual([true, false]);
  });
});

describe('Облачные сохранения', () => {
  const memBackend = (available = true) => {
    const data: Record<string, unknown> = {};
    const b: CloudBackend & { data: Record<string, unknown>; saves: number } = {
      available,
      data,
      saves: 0,
      loadData: async () => ({ ...data }),
      saveData: async (d) => {
        b.saves++;
        Object.assign(data, d);
        return true;
      },
    };
    return b;
  };

  it('типичное сохранение влезает в лимит 200 КБ (три слота)', () => {
    const p: Profile = createBlankProfile('Тест', 'casual');
    applyStartingKit(p);
    const json = new SaveSystem<Profile>(new MemoryStorage(), 'k', PROFILE_SCHEMA, PROFILE_MIGRATIONS).serialize(p);
    const size = byteLength(json);
    console.log(`Чистый профиль со стартовым набором: ${size} байт`);
    expect(size * 3).toBeLessThan(CLOUD_BUDGET_BYTES);
  });

  it('при нехватке места остаются текущий слот и самые свежие', () => {
    const slots = new Map<number, CloudSlot>([
      [1, { json: save('A', 100, 50_000), deletedAt: null }],
      [2, { json: save('B', 300, 50_000), deletedAt: null }],
      [3, { json: save('C', 200, 50_000), deletedAt: null }],
    ]);
    const { data, dropped } = buildPayload(slots, 1, 250_000);
    expect(Object.keys(data).filter((k) => data[k] !== null).sort()).toEqual(['slot1', 'slot2']);
    expect(dropped).toEqual([3]);
    expect(data.slot3).toBeNull();
  });

  it('запись склеивается: несколько сохранений — одна отправка', async () => {
    vi.useFakeTimers();
    const b = memBackend();
    const c = new CloudSaves(b, 1000);
    c.queue(1, save('A', 1));
    c.queue(1, save('A', 2));
    await vi.advanceTimersByTimeAsync(1500);
    expect(b.saves).toBe(1);
    expect((b.data.slot1 as { savedAt: number }).savedAt).toBe(2);
    vi.useRealTimers();
  });

  it('при старте побеждает более свежая копия, удаление не воскрешает слот', async () => {
    const b = memBackend();
    b.data.slot1 = JSON.parse(save('Облако', 500));
    b.data.slot2 = JSON.parse(save('Облако2', 100));
    b.data.slot3 = { deleted: 900 };
    const storage = new MemoryStorage();
    storage.setItem(slotKey(1), save('Локально', 400));
    storage.setItem(slotKey(2), save('Локально2', 200));
    storage.setItem(slotKey(3), save('Старый', 300));
    const store = new SaveStore(storage, undefined, new CloudSaves(b, 10));
    await store.init();
    expect(store.info(1)?.nickname).toBe('Облако');
    expect(store.info(2)?.nickname).toBe('Локально2');
    expect(store.used(3)).toBe(false);
    await store.cloud?.flush();
    expect((b.data.slot2 as { savedAt: number }).savedAt).toBe(200);
  });

  it('без облака SaveStore работает как раньше', async () => {
    const store = new SaveStore(new MemoryStorage(), undefined, new CloudSaves(memBackend(false)));
    store.mirror(1, save('A', 1));
    await store.remove(1);
    expect(store.used(1)).toBe(false);
  });
});

describe('ZIP для Яндекс Игр', () => {
  it('index.html в корне, пути через «/», данные читаются', () => {
    const zip = makeZip([
      { name: 'index.html', data: Buffer.from('<html></html>') },
      { name: 'assets/a.js', data: Buffer.from('x'.repeat(1000)) },
    ]);
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    expect(zip.toString('latin1')).toContain('assets/a.js');
    expect(zip.toString('latin1')).not.toContain('\\');
    expect(zip.readUInt16LE(zip.length - 22 + 10)).toBe(2);
    expect(zip.readUInt32LE(14)).toBe(crc32(Buffer.from('<html></html>')));
    const off = 30 + 'index.html'.length + zip.readUInt32LE(18);
    const clen = zip.readUInt32LE(off + 18);
    const start = off + 30 + 'assets/a.js'.length;
    expect(zlib.inflateRawSync(zip.subarray(start, start + clen)).toString()).toBe('x'.repeat(1000));
  });
});
