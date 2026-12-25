// Облачные сохранения площадки (Яндекс Игры, CrazyGames) поверх localStorage.
// localStorage остаётся рабочей копией: игра читает и пишет его синхронно, как раньше.
// При старте данные из облака сливаются с локальными, после каждой записи
// изменения уходят в облако с задержкой. Без SDK модуль ничего не делает.
import { getCloudStore, platformName, type CloudStore } from "./platform";

export const SAVE_KEYS = {
  settings: "steel-rubezh-settings",
  record: "steel-rubezh-record",
  meta: "steel-rubezh-meta",
} as const;
type SaveKey = keyof typeof SAVE_KEYS;
const ALL_KEYS = Object.keys(SAVE_KEYS) as SaveKey[];

// Яндекс: setData не чаще 100 раз за 5 минут: копим изменения и отправляем пачкой
const PUSH_DELAY_MS = 3000;

let player: CloudStore | null = null;
let ready = false;
let pushTimer: number | null = null;

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function readLocal(key: SaveKey): Obj | null {
  try {
    const raw = localStorage.getItem(SAVE_KEYS[key]);
    const v: unknown = raw ? JSON.parse(raw) : null;
    return isObj(v) ? v : null;
  } catch {
    return null;
  }
}

function writeLocal(key: SaveKey, v: Obj) {
  try {
    localStorage.setItem(SAVE_KEYS[key], JSON.stringify(v));
  } catch {
    // нет хранилища: данные остаются только в облаке
  }
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const strList = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

// слияние, при котором прогресс не теряется ни с одной стороны
function merge(key: SaveKey, local: Obj | null, cloud: Obj | null): Obj | null {
  if (!local || !cloud) return local ?? cloud;
  if (key === "record") return num(cloud.score) > num(local.score) ? cloud : local;
  if (key === "meta") {
    const done = [...new Set([...strList(local.done), ...strList(cloud.done)])];
    // выбранные расцветку и стартовое орудие берём у более продвинутой стороны
    const lead = strList(cloud.done).length >= strList(local.done).length ? cloud : local;
    return { ...local, ...cloud, done, kills: Math.max(num(local.kills), num(cloud.kills)), camo: lead.camo, start: lead.start };
  }
  // настройки: облако, чтобы игрок видел свои настройки на любом устройстве
  return { ...local, ...cloud };
}

function collect(): Obj {
  const data: Obj = {};
  for (const k of ALL_KEYS) {
    const v = readLocal(k);
    if (v) data[k] = v;
  }
  return data;
}

function push(flush: boolean) {
  if (pushTimer !== null) {
    window.clearTimeout(pushTimer);
    pushTimer = null;
  }
  if (!player || !ready) return;
  // CrazyGames бросает синхронно (dataModuleDisabled), поэтому вызов в обёртке
  Promise.resolve()
    .then(() => player?.setData(collect(), flush))
    .catch((err: unknown) => console.warn(`[${platformName}] облако не сохранило данные:`, err));
}

// загрузка из облака; onMerged вызывается, если локальные данные поменялись
export async function initCloudSave(onMerged: () => void): Promise<void> {
  player = await getCloudStore();
  if (!player) return;
  try {
    const cloud = await player.getData(ALL_KEYS);
    let changed = false;
    for (const k of ALL_KEYS) {
      const local = readLocal(k);
      const merged = merge(k, local, isObj(cloud[k]) ? cloud[k] : null);
      if (merged && JSON.stringify(merged) !== JSON.stringify(local)) {
        writeLocal(k, merged);
        changed = true;
      }
    }
    ready = true;
    if (changed) onMerged();
    push(false); // облако получает слитую версию
  } catch (err) {
    console.warn(`[${platformName}] облачные сохранения недоступны:`, err);
    return;
  }
  // уход со вкладки: отправить накопленное сразу
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && pushTimer !== null) push(true);
  });
}

// вызывать после записи в localStorage; flush — отправить без задержки (итоги забега)
export function cloudSaved(flush = false) {
  if (!player || !ready) return;
  if (flush) {
    push(true);
    return;
  }
  if (pushTimer === null) pushTimer = window.setTimeout(() => push(false), PUSH_DELAY_MS);
}
