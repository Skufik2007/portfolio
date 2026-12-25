/**
 * Доступ к локациям. Часть локаций закрыта, пока не выполнено задание с наградой unlockLocation
 * (data/progression/locations.json). Открытые хранятся в профиле (ext.unlockedMaps) и переживают сейвы.
 */
import locationsJson from '../../data/progression/locations.json';
import type { Profile } from './Profile';

interface LocationLock {
  lockedUntilQuest: string;
  grandfatherQuests?: string[];
}

export const LOCATION_LOCKS = (locationsJson as unknown as { locations: Record<string, LocationLock> }).locations;

export function unlockedMaps(p: Profile): string[] {
  const list = Array.isArray(p.ext.unlockedMaps) ? (p.ext.unlockedMaps as string[]) : [];
  p.ext.unlockedMaps = list;
  return list;
}

export function isMapUnlocked(p: Profile, mapId: string): boolean {
  return !LOCATION_LOCKS[mapId] || unlockedMaps(p).includes(mapId);
}

/** Открыть локацию; true — если была закрыта. */
export function unlockMap(p: Profile, mapId: string): boolean {
  const list = unlockedMaps(p);
  if (list.includes(mapId)) return false;
  list.push(mapId);
  return true;
}

/** Id задания, которое открывает локацию (для подсказки «Требуется: …»). */
export function lockQuestOf(mapId: string): string | null {
  return LOCATION_LOCKS[mapId]?.lockedUntilQuest ?? null;
}

/**
 * Миграция старых сейвов: поле unlockedMaps появляется пустым, но если игрок уже начал или
 * выполнил задания в закрытой локации (значит, бывал там), доступ сохраняется.
 */
export function grandfatherUnlocks(ext: Record<string, unknown>): string[] {
  const quests = (ext.quests ?? {}) as Record<string, { status?: string }>;
  const out = Array.isArray(ext.unlockedMaps) ? [...(ext.unlockedMaps as string[])] : [];
  for (const [mapId, lock] of Object.entries(LOCATION_LOCKS)) {
    if (out.includes(mapId)) continue;
    const q = [lock.lockedUntilQuest, ...(lock.grandfatherQuests ?? [])];
    if (q.some((id) => quests[id]?.status === 'active' || quests[id]?.status === 'completed')) out.push(mapId);
  }
  return out;
}
