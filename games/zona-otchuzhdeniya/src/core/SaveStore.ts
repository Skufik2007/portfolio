/**
 * Место хранения сохранений: слоты, копия в файлах, резервные копии.
 *
 * Рабочая копия каждого слота — в хранилище браузера (синхронно, мгновенно). Надёжная копия —
 * файл в папке saves/ рядом с игрой: её ведёт локальный сервер (npm run dev или «Запустить
 * игру.bat», API — tools/saves/savesApi.ts). При запуске для каждого слота берётся более свежая
 * из двух копий и дописывается в другую. Поэтому прогресс не теряется ни при смене браузера или
 * адреса игры, ни при очистке данных сайта, ни при переносе игры в другую папку.
 *
 * Если сервера нет (игра на сайте), остаётся только браузер: тогда запрашивается постоянное
 * хранилище и игрок видит напоминание про экспорт в файл.
 */
import type { StorageLike } from './SaveSystem';
import type { CloudSaves } from '../platform/CloudSaves';

export const SLOT_COUNT = 3;
const LEGACY_KEY = 'zona_profile';
const LAST_SLOT_KEY = 'zona_last_slot';

export const slotKey = (n: number): string => `zona_slot${n}`;
export const slotFile = (n: number): string => `slot${n}`;

/** Краткие сведения о сохранении для списка слотов и резервных копий. */
export interface SaveSummary {
  savedAt: number;
  nickname: string;
  level: number;
  difficulty: string;
  raids: number;
}

/** Разобрать сохранение ровно настолько, чтобы показать его в списке; null — пусто или повреждено. */
export function summarize(raw: string | null): SaveSummary | null {
  if (!raw) return null;
  try {
    const env = JSON.parse(raw);
    if (!env || env.game !== 'zona-otchuzhdeniya' || typeof env.savedAt !== 'number') return null;
    const d = env.data ?? {};
    return {
      savedAt: env.savedAt,
      nickname: String(d.nickname ?? '—'),
      level: Number(d.level ?? 1),
      difficulty: String(d.difficulty ?? ''),
      raids: Number(d.stats?.raids ?? 0),
    };
  } catch {
    return null;
  }
}

export interface BackupEntry {
  file: string;
  mtime: number;
  size: number;
}

type FetchLike = typeof fetch;

/** Клиент API сохранений в файлах. Запись идёт в фоне по очереди; для каждого файла важна только последняя версия. */
export class FileSaves {
  available = false;
  /** Полный путь к папке сохранений (показываем игроку). */
  dir = '';
  private names = new Set<string>();
  private deleted = new Map<string, number>();
  private pending = new Map<string, { text: string; backup: boolean }>();
  private busy = false;
  private idle: Array<() => void> = [];
  /** Последняя ошибка записи (показываем в экране сохранений). */
  lastError = '';

  constructor(
    private readonly base = 'api/saves',
    private readonly fetchImpl: FetchLike = (...a) => fetch(...a),
  ) {}

  private url(...parts: string[]): string {
    return [this.base, ...parts.map(encodeURIComponent)].join('/');
  }

  /** Проверить, есть ли у сервера API сохранений, и получить список файлов. */
  async init(timeoutMs = 2500): Promise<boolean> {
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeoutMs);
      const r = await this.fetchImpl(this.url(), { signal: ctl.signal, cache: 'no-store' });
      clearTimeout(timer);
      if (!r.ok) return false;
      const j = (await r.json()) as { ok?: boolean; dir?: string; files?: Array<{ name: string }>; deleted?: Array<{ name: string; mtime: number }> };
      if (!j.ok || !Array.isArray(j.files)) return false;
      this.available = true;
      this.dir = j.dir ?? '';
      this.names = new Set(j.files.map((f) => f.name));
      this.deleted = new Map((j.deleted ?? []).map((d) => [d.name, d.mtime]));
      return true;
    } catch {
      return false;
    }
  }

  has(name: string): boolean {
    return this.names.has(name);
  }

  /** Когда файл последний раз удаляли (-1 — не удаляли). */
  deletedAt(name: string): number {
    return this.deleted.get(name) ?? -1;
  }

  async read(name: string): Promise<string | null> {
    if (!this.available) return null;
    try {
      const r = await this.fetchImpl(this.url(name), { cache: 'no-store' });
      return r.ok ? await r.text() : null;
    } catch {
      return null;
    }
  }

  /** Поставить запись в очередь (не ждёт завершения). backup — принудительно сохранить прежнюю версию в резервные копии. */
  write(name: string, text: string, backup = false): void {
    if (!this.available) return;
    const prev = this.pending.get(name);
    this.pending.set(name, { text, backup: backup || !!prev?.backup });
    void this.pump();
  }

  /** Дождаться, пока все записи уйдут на диск. */
  flush(): Promise<void> {
    if (!this.busy && this.pending.size === 0) return Promise.resolve();
    return new Promise((r) => this.idle.push(r));
  }

  private async pump(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    while (this.pending.size) {
      const [name, job] = this.pending.entries().next().value as [string, { text: string; backup: boolean }];
      this.pending.delete(name);
      try {
        const r = await this.fetchImpl(this.url(name) + (job.backup ? '?backup=1' : ''), {
          method: 'PUT',
          body: job.text,
          headers: { 'Content-Type': 'application/json' },
          // при закрытии вкладки небольшой запрос успеет уйти
          keepalive: job.text.length < 60000,
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        this.names.add(name);
        this.lastError = '';
      } catch (e) {
        this.lastError = (e as Error).message;
      }
    }
    this.busy = false;
    for (const r of this.idle.splice(0)) r();
  }

  /** Удалить (сервер переносит файл в saves/deleted/, а не стирает). */
  async remove(name: string): Promise<void> {
    if (!this.available) return;
    await this.flush();
    try {
      await this.fetchImpl(this.url(name), { method: 'DELETE' });
      this.names.delete(name);
    } catch {
      /* сервер недоступен — файл останется, это не страшно */
    }
  }

  async backups(name: string): Promise<BackupEntry[]> {
    if (!this.available) return [];
    try {
      const r = await this.fetchImpl(this.url(name, 'backups'), { cache: 'no-store' });
      if (!r.ok) return [];
      const j = (await r.json()) as { backups?: BackupEntry[] };
      return j.backups ?? [];
    } catch {
      return [];
    }
  }

  async readBackup(name: string, file: string): Promise<string | null> {
    try {
      const r = await this.fetchImpl(this.url(name, 'backups', file), { cache: 'no-store' });
      return r.ok ? await r.text() : null;
    } catch {
      return null;
    }
  }
}

/** Слоты сохранений: браузер + файлы. */
export class SaveStore {
  readonly files: FileSaves;
  /** Браузер разрешил постоянное хранилище (не очистит сам при нехватке места). */
  persisted = false;

  constructor(
    private readonly storage: StorageLike,
    files?: FileSaves,
    /** Облако (Яндекс Игры); без него — только браузер и папка saves/. */
    readonly cloud?: CloudSaves,
  ) {
    this.files = files ?? new FileSaves();
    this.migrateLegacy();
  }

  /** Сохранение из версии без слотов переезжает в слот 1. */
  private migrateLegacy(): void {
    const legacy = this.storage.getItem(LEGACY_KEY);
    if (legacy === null) return;
    const n = this.freeSlot();
    if (n === null) return; // некуда перенести — старый ключ не трогаем
    try {
      this.storage.setItem(slotKey(n), legacy);
      const bak = this.storage.getItem(`${LEGACY_KEY}_backup`);
      if (bak !== null) this.storage.setItem(`${slotKey(n)}_backup`, bak);
      this.storage.removeItem(LEGACY_KEY);
      this.storage.removeItem(`${LEGACY_KEY}_backup`);
    } catch {
      /* нет места — оставим как есть */
    }
  }

  /**
   * Подключиться к папке сохранений и свести копии: в каждом слоте побеждает более свежая.
   * Без сервера — попросить у браузера постоянное хранилище. Затем свести с облаком Яндекс Игр (если оно есть).
   */
  async init(): Promise<void> {
    // На Яндекс Играх локального сервера сохранений нет — не ходим за ним зря
    const ok = this.cloud?.available ? false : await this.files.init();
    if (!ok) {
      try {
        this.persisted = (await navigator.storage?.persist?.()) ?? false;
      } catch {
        this.persisted = false;
      }
    } else await this.mergeFiles();
    await this.mergeCloud();
  }

  /** Свести браузер и папку saves/. */
  private async mergeFiles(): Promise<void> {
    for (let n = 1; n <= SLOT_COUNT; n++) {
      const local = this.storage.getItem(slotKey(n));
      const remote = this.files.has(slotFile(n)) ? await this.files.read(slotFile(n)) : null;
      const lt = summarize(local)?.savedAt ?? -1;
      const rt = summarize(remote)?.savedAt ?? -1;
      if (remote && rt > lt) {
        try {
          this.storage.setItem(slotKey(n), remote);
          this.storage.setItem(`${slotKey(n)}_backup`, remote);
        } catch {
          /* браузер переполнен — будем работать с файлом при следующем запуске */
        }
      } else if (local && lt > rt) {
        // Слот удалили (например, в другом браузере) позже, чем сохранялась эта копия, — не возвращаем его
        if (!remote && this.files.deletedAt(slotFile(n)) > lt) {
          this.storage.removeItem(slotKey(n));
          this.storage.removeItem(`${slotKey(n)}_backup`);
        } else this.files.write(slotFile(n), local);
      }
    }
  }

  /** Свести браузер и облако: побеждает более свежая копия слота; удаление в облаке тоже учитывается. */
  private async mergeCloud(): Promise<void> {
    const cloud = this.cloud;
    if (!cloud?.available) return;
    const remote = await cloud.read();
    for (let n = 1; n <= SLOT_COUNT; n++) {
      const local = this.storage.getItem(slotKey(n));
      const lt = summarize(local)?.savedAt ?? -1;
      const r = remote.get(n);
      const rt = summarize(r?.json ?? null)?.savedAt ?? -1;
      if (r?.json && rt > lt) {
        try {
          this.storage.setItem(slotKey(n), r.json);
          this.storage.setItem(`${slotKey(n)}_backup`, r.json);
        } catch {
          /* браузер переполнен — облачная копия останется на месте */
        }
      } else if (r?.deletedAt != null && r.deletedAt > lt) {
        // слот удалён на другом устройстве позже последнего сохранения здесь
        this.storage.removeItem(slotKey(n));
        this.storage.removeItem(`${slotKey(n)}_backup`);
      } else if (local && lt > rt) {
        cloud.queue(n, local);
      }
    }
    void cloud.flush();
  }

  raw(n: number): string | null {
    return this.storage.getItem(slotKey(n));
  }

  info(n: number): SaveSummary | null {
    return summarize(this.raw(n));
  }

  /** Слот занят (даже если сохранение повреждено — его нельзя молча перезаписать). */
  used(n: number): boolean {
    return this.raw(n) !== null;
  }

  freeSlot(): number | null {
    for (let n = 1; n <= SLOT_COUNT; n++) if (!this.used(n)) return n;
    return null;
  }

  /** Последний слот, в котором играли; если не записан — самый свежий. */
  lastSlot(): number {
    const v = Number(this.storage.getItem(LAST_SLOT_KEY));
    if (v >= 1 && v <= SLOT_COUNT) return v;
    let best = 1;
    let bestAt = -1;
    for (let n = 1; n <= SLOT_COUNT; n++) {
      const at = this.info(n)?.savedAt ?? -1;
      if (at > bestAt) {
        best = n;
        bestAt = at;
      }
    }
    return best;
  }

  setLastSlot(n: number): void {
    try {
      this.storage.setItem(LAST_SLOT_KEY, String(n));
    } catch {
      /* не критично */
    }
  }

  /** Отправить свежее сохранение слота в файл. */
  mirror(n: number, json: string, backup = false): void {
    this.files.write(slotFile(n), json, backup);
    this.cloud?.queue(n, json);
  }

  /** Удалить слот. В файлах он уходит в saves/deleted/. */
  async remove(n: number): Promise<void> {
    this.storage.removeItem(slotKey(n));
    this.storage.removeItem(`${slotKey(n)}_backup`);
    this.cloud?.remove(n);
    await this.files.remove(slotFile(n));
  }
}
