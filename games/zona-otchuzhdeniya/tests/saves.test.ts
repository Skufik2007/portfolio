import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSavesHandler, MAX_BACKUPS } from '../tools/saves/savesApi';
import { FileSaves, SaveStore, slotKey, summarize } from '../src/core/SaveStore';
import { MemoryStorage } from '../src/core/SaveSystem';

const save = (nickname: string, savedAt: number, level = 1) => JSON.stringify({ schema: 1, savedAt, game: 'zona-otchuzhdeniya', data: { nickname, level, difficulty: 'hardcore', stats: { raids: level } } });

let dir: string;
let server: http.Server;
let base: string;

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zona-saves-'));
  const handler = createSavesHandler(dir);
  server = http.createServer((req, res) => void handler(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/saves`;
});

afterEach(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('API сохранений в файлах', () => {
  it('записывает, читает и перечисляет', async () => {
    const f = new FileSaves(base);
    expect(await f.init()).toBe(true);
    expect(f.dir).toBe(path.resolve(dir));
    f.write('slot1', save('Волк', 100));
    await f.flush();
    expect(await f.read('slot1')).toBe(save('Волк', 100));
    const again = new FileSaves(base);
    await again.init();
    expect(again.has('slot1')).toBe(true);
    expect(fs.existsSync(path.join(dir, 'slot1.json.tmp'))).toBe(false);
  });

  it('не принимает чужие файлы и опасные имена', async () => {
    expect((await fetch(`${base}/slot1`, { method: 'PUT', body: '{"hello":1}' })).status).toBe(400);
    expect((await fetch(`${base}/..%2Fevil`, { method: 'PUT', body: save('x', 1) })).status).toBe(400);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('делает резервные копии: первая перезапись сразу, дальше по интервалу или по запросу', async () => {
    const f = new FileSaves(base);
    await f.init();
    f.write('slot1', save('А', 1));
    await f.flush();
    expect(await f.backups('slot1')).toEqual([]); // перезаписывать было нечего
    f.write('slot1', save('А', 2));
    await f.flush();
    f.write('slot1', save('А', 3));
    await f.flush();
    let list = await f.backups('slot1');
    expect(list).toHaveLength(1); // вторая копия — только через 10 минут
    expect(summarize(await f.readBackup('slot1', list[0].file))?.savedAt).toBe(1);
    f.write('slot1', save('А', 4), true);
    await f.flush();
    list = await f.backups('slot1');
    expect(list).toHaveLength(2);
    expect(summarize(await f.readBackup('slot1', list[0].file))?.savedAt).toBe(3); // новые первыми
  });

  it('хранит не больше MAX_BACKUPS копий', async () => {
    const f = new FileSaves(base);
    await f.init();
    for (let i = 0; i < MAX_BACKUPS + 4; i++) {
      f.write('slot2', save('Б', i), true);
      await f.flush();
    }
    expect(await f.backups('slot2')).toHaveLength(MAX_BACKUPS);
  });

  it('удаление переносит файл в deleted, а не стирает', async () => {
    const f = new FileSaves(base);
    await f.init();
    f.write('slot3', save('В', 5));
    await f.remove('slot3');
    expect(fs.existsSync(path.join(dir, 'slot3.json'))).toBe(false);
    const del = fs.readdirSync(path.join(dir, 'deleted'));
    expect(del).toHaveLength(1);
    expect(fs.readFileSync(path.join(dir, 'deleted', del[0]), 'utf8')).toBe(save('В', 5));
  });
});

describe('SaveStore: сверка браузера и папки', () => {
  it('берёт более свежую копию в каждом слоте', async () => {
    const files = new FileSaves(base);
    const storage = new MemoryStorage();
    // слот 1: в браузере новее → уходит в файл; слот 2: в файле новее → в браузер; слот 3: только в файле
    storage.setItem(slotKey(1), save('Браузер', 200));
    storage.setItem(slotKey(2), save('Старый', 100));
    fs.writeFileSync(path.join(dir, 'slot1.json'), save('Файл', 150));
    fs.writeFileSync(path.join(dir, 'slot2.json'), save('Новый', 300));
    fs.writeFileSync(path.join(dir, 'slot3.json'), save('Только файл', 50));
    const store = new SaveStore(storage, files);
    await store.init();
    await files.flush();
    expect(store.info(1)?.nickname).toBe('Браузер');
    expect(summarize(fs.readFileSync(path.join(dir, 'slot1.json'), 'utf8'))?.nickname).toBe('Браузер');
    expect(store.info(2)?.nickname).toBe('Новый');
    expect(store.info(3)?.nickname).toBe('Только файл');
    expect(store.lastSlot()).toBe(2); // самый свежий, раз последний слот не записан
  });

  it('восстанавливает прогресс после очистки браузера', async () => {
    const files = new FileSaves(base);
    const a = new SaveStore(new MemoryStorage(), files);
    await a.init();
    a.mirror(1, save('Сталкер', 500, 20));
    await files.flush();
    // «новый браузер»: хранилище пустое
    const b = new SaveStore(new MemoryStorage(), new FileSaves(base));
    await b.init();
    expect(b.info(1)).toMatchObject({ nickname: 'Сталкер', level: 20 });
  });

  it('не возвращает слот, удалённый в другом браузере, но возвращает, если в нём играли после удаления', async () => {
    const files = new FileSaves(base);
    await files.init();
    files.write('slot1', save('Удалённый', 100));
    files.write('slot2', save('Живой', 100));
    await files.remove('slot1');
    await files.remove('slot2');
    const storage = new MemoryStorage();
    storage.setItem(slotKey(1), save('Удалённый', 100)); // копия старше удаления
    storage.setItem(slotKey(2), save('Живой', Date.now() + 60000)); // играли уже после удаления
    const store = new SaveStore(storage, new FileSaves(base));
    await store.init();
    await store.files.flush();
    expect(store.used(1)).toBe(false);
    expect(store.info(2)?.nickname).toBe('Живой');
    expect(fs.existsSync(path.join(dir, 'slot1.json'))).toBe(false);
    expect(fs.existsSync(path.join(dir, 'slot2.json'))).toBe(true);
  });

  it('переносит сохранение старой версии (без слотов) в слот 1', () => {
    const storage = new MemoryStorage();
    storage.setItem('zona_profile', save('Ветеран', 10));
    const store = new SaveStore(storage, new FileSaves('http://127.0.0.1:1/none'));
    expect(store.info(1)?.nickname).toBe('Ветеран');
    expect(storage.getItem('zona_profile')).toBeNull();
  });

  it('без сервера работает только с браузером', async () => {
    const store = new SaveStore(new MemoryStorage(), new FileSaves('http://127.0.0.1:1/none'));
    await store.init();
    expect(store.files.available).toBe(false);
    expect(store.freeSlot()).toBe(1);
  });
});
