/**
 * Облачные сохранения в данных игрока Яндекс Игр (player.setData/getData).
 *
 * Ограничения платформы: до 200 КБ данных на игрока, setData — не чаще 100 раз за 5 минут.
 * Поэтому запись откладывается и склеивается (последняя версия слота), а если все три слота
 * вместе не влезают в бюджет — в облаке остаётся текущий слот и самые свежие из остальных
 * (локально в браузере остаются все). Слот хранится объектом, а не строкой: так в JSON нет
 * экранирования кавычек (экономия ~5–10%).
 */
import { ysdk } from './YandexSdk';

/** Бюджет облака на все слоты: лимит 200 КБ минус запас на служебные ключи и погрешность подсчёта. */
export const CLOUD_BUDGET_BYTES = 184 * 1024;
/** Пауза перед отправкой: сохранений за игру много, а запросов к платформе — не больше 100 за 5 минут. */
const FLUSH_DELAY_MS = 20_000;

export const cloudKey = (slot: number): string => `slot${slot}`;

/** Что нужно от SDK (для тестов подставляется заглушка). */
export interface CloudBackend {
  readonly available: boolean;
  loadData(): Promise<Record<string, unknown> | null>;
  saveData(data: Record<string, unknown>, flush?: boolean): Promise<boolean>;
}

/** Содержимое слота в облаке: сохранение либо метка удаления. */
export interface CloudSlot {
  json: string | null;
  /** Когда слот удалили (мс); json при этом null. */
  deletedAt: number | null;
}

/** Размер строки в байтах UTF-8 (кириллица — 2 байта на букву). */
export function byteLength(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) (n += 4), i++;
    else n += 3;
  }
  return n;
}

function savedAtOf(json: string): number {
  try {
    const t = (JSON.parse(json) as { savedAt?: unknown }).savedAt;
    return typeof t === 'number' ? t : 0;
  } catch {
    return 0;
  }
}

/**
 * Что отправить в облако. Текущий слот — всегда; остальные — от свежих к старым, пока влезают в бюджет.
 * Слоты, которые не влезли, получают null (освобождают место в облаке; локально они целы).
 */
export function buildPayload(slots: ReadonlyMap<number, CloudSlot>, activeSlot: number, budget = CLOUD_BUDGET_BYTES): { data: Record<string, unknown>; dropped: number[] } {
  const data: Record<string, unknown> = {};
  const dropped: number[] = [];
  const withSave = [...slots.entries()]
    .filter(([, s]) => s.json)
    .map(([n, s]) => ({ n, json: s.json as string, at: savedAtOf(s.json as string) }))
    .sort((a, b) => (a.n === activeSlot ? -1 : b.n === activeSlot ? 1 : b.at - a.at));
  let total = 0;
  for (const s of withSave) {
    const size = byteLength(s.json);
    // Текущий слот отправляем всегда: без него облако бесполезно. Если и он не влезает — платформа вернёт ошибку.
    if (s.n === activeSlot || total + size <= budget) {
      total += size;
      data[cloudKey(s.n)] = JSON.parse(s.json);
    } else {
      dropped.push(s.n);
      data[cloudKey(s.n)] = null;
    }
  }
  for (const [n, s] of slots) if (!s.json && s.deletedAt !== null) data[cloudKey(n)] = { deleted: s.deletedAt };
  return { data, dropped };
}

export class CloudSaves {
  /** Что, по нашим данным, лежит в облаке сейчас. */
  private readonly known = new Map<number, CloudSlot>();
  private active = 1;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  private sending: Promise<void> = Promise.resolve();
  /** Слоты, не поместившиеся в облако при последней отправке. */
  dropped: number[] = [];
  lastError = '';

  constructor(
    private readonly backend: CloudBackend = ysdk,
    private readonly delayMs = FLUSH_DELAY_MS,
  ) {}

  get available(): boolean {
    return this.backend.available;
  }

  /** Прочитать слоты из облака (пусто, если облака нет или оно не ответило). */
  async read(): Promise<Map<number, CloudSlot>> {
    const out = new Map<number, CloudSlot>();
    if (!this.available) return out;
    const data = await this.backend.loadData();
    if (!data) return out;
    for (const n of [1, 2, 3, 4, 5]) {
      const v = data[cloudKey(n)];
      if (!v || typeof v !== 'object') continue;
      const del = (v as { deleted?: unknown }).deleted;
      const slot: CloudSlot = typeof del === 'number' ? { json: null, deletedAt: del } : { json: JSON.stringify(v), deletedAt: null };
      out.set(n, slot);
      this.known.set(n, slot);
    }
    return out;
  }

  /** Поставить свежее сохранение слота в очередь на отправку (ничего не делает без облака). */
  queue(slot: number, json: string): void {
    if (!this.available) return;
    this.known.set(slot, { json, deletedAt: null });
    this.active = slot;
    this.schedule();
  }

  /** Слот удалён: в облаке остаётся метка, чтобы другое устройство не вернуло его старой копией. */
  remove(slot: number, at = Date.now()): void {
    if (!this.available) return;
    this.known.set(slot, { json: null, deletedAt: at });
    this.schedule();
  }

  private schedule(): void {
    this.dirty = true;
    this.timer ??= setTimeout(() => void this.flush(), this.delayMs);
  }

  /** Отправить накопленное немедленно (скрытие вкладки, выход в меню). */
  flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.dirty || !this.available) return this.sending;
    this.dirty = false;
    const { data, dropped } = buildPayload(this.known, this.active);
    this.dropped = dropped;
    this.sending = this.sending.then(async () => {
      const ok = await this.backend.saveData(data, true);
      this.lastError = ok ? '' : 'облако не приняло данные';
      if (!ok) this.dirty = true;
    });
    return this.sending;
  }
}
