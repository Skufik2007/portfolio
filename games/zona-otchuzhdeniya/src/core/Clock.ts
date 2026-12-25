/**
 * Реальное время для систем хаба (крафт, страховка, перезавод торговцев, барахолка).
 * В отладке можно «перемотать» время вперёд — смещение хранится в localStorage.
 */
let offsetMs = 0;
try {
  offsetMs = Number(localStorage.getItem('zona_clock_offset') ?? 0) || 0;
} catch {
  offsetMs = 0;
}

export function now(): number {
  return Date.now() + offsetMs;
}

export function skipTime(ms: number): void {
  offsetMs += ms;
  try {
    localStorage.setItem('zona_clock_offset', String(offsetMs));
  } catch {
    /* хранилище недоступно */
  }
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h} ч ${m.toString().padStart(2, '0')} мин`;
  if (m > 0) return `${m} мин ${sec.toString().padStart(2, '0')} с`;
  return `${sec} с`;
}
