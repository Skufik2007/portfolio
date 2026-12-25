/**
 * Сохранение одного слота: localStorage + версионирование схемы + миграции + экспорт/импорт в файл.
 * Слоты и копия в папке saves/ — SaveStore.
 * Модуль не зависит от Phaser; хранилище абстрагировано для тестов.
 */

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Обёртка сейва: версия схемы + произвольные данные. */
export interface SaveEnvelope<T> {
  schema: number;
  savedAt: number;
  game: 'zona-otchuzhdeniya';
  data: T;
}

/** Миграция из версии N в N+1. */
export type Migration = (data: any) => any;

export class SaveError extends Error {}

export class SaveSystem<T> {
  constructor(
    private readonly storage: StorageLike,
    private readonly key: string,
    readonly currentSchema: number,
    private readonly migrations: Record<number, Migration>,
  ) {}

  hasSave(): boolean {
    return this.storage.getItem(this.key) !== null;
  }

  /** Записать и вернуть JSON (его же SaveStore отправляет в файл). */
  save(data: T): string {
    const json = this.serialize(data);
    this.write(json);
    return json;
  }

  serialize(data: T): string {
    const env: SaveEnvelope<T> = { schema: this.currentSchema, savedAt: Date.now(), game: 'zona-otchuzhdeniya', data };
    return JSON.stringify(env);
  }

  /** Записать готовый JSON сохранения (импорт, восстановление из копии). */
  write(json: string): void {
    this.storage.setItem(this.key, json);
    // Резервная копия предыдущего успешного сохранения.
    this.storage.setItem(`${this.key}_backup`, json);
  }

  load(): T | null {
    const raw = this.storage.getItem(this.key);
    if (raw === null) return null;
    try {
      return this.parse(raw);
    } catch (e) {
      const backup = this.storage.getItem(`${this.key}_backup`);
      if (backup && backup !== raw) return this.parse(backup);
      throw e;
    }
  }

  delete(): void {
    this.storage.removeItem(this.key);
    this.storage.removeItem(`${this.key}_backup`);
  }

  /** Разбирает JSON сейва (из хранилища или файла) и прогоняет миграции. */
  parse(raw: string): T {
    let env: SaveEnvelope<unknown>;
    try {
      env = JSON.parse(raw);
    } catch {
      throw new SaveError('Файл сохранения повреждён (невалидный JSON)');
    }
    if (!env || typeof env !== 'object' || env.game !== 'zona-otchuzhdeniya' || typeof env.schema !== 'number') {
      throw new SaveError('Это не файл сохранения «Мёртвой полосы»');
    }
    if (env.schema > this.currentSchema) {
      throw new SaveError(`Сохранение из более новой версии игры (схема ${env.schema} > ${this.currentSchema})`);
    }
    let data: any = env.data;
    for (let v = env.schema; v < this.currentSchema; v++) {
      const m = this.migrations[v];
      if (!m) throw new SaveError(`Нет миграции со схемы ${v} на ${v + 1}`);
      data = m(data);
    }
    return data as T;
  }

  /** Строка для экспорта в файл. */
  exportString(data: T): string {
    const env: SaveEnvelope<T> = { schema: this.currentSchema, savedAt: Date.now(), game: 'zona-otchuzhdeniya', data };
    return JSON.stringify(env, null, 1);
  }
}

/** Хранилище в памяти (для тестов и если localStorage недоступен). */
export class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

export function getBrowserStorage(): StorageLike {
  try {
    const ls = window.localStorage;
    const probe = '__zona_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return ls;
  } catch {
    return new MemoryStorage();
  }
}

/** Скачивание строки как файла (браузер). */
export function downloadTextFile(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Выбор файла пользователем и чтение его как текста (браузер). */
export function pickTextFile(accept = '.json'): Promise<string> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return reject(new SaveError('Файл не выбран'));
      file.text().then(resolve, reject);
    };
    input.click();
  });
}
