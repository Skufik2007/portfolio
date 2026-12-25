// Прогресс между забегами: достижения открывают расцветки, стартовые орудия и легендарки.
// Хранится в браузере (localStorage) и в облаке площадки (cloud-save.ts).
import { cloudSaved } from "../cloud-save";
import { HULLS, type AmmoKind, type HullKind } from "./types";

export type CamoId = "base" | "desert" | "rust" | "moloh" | "winter" | "neon";

export type AchId = "wave10" | "citadel" | "grom" | "mole" | "moloh" | "kills1000" | "hit1000" | "leg3" | "nohit" | "syn3";

export interface AchDef {
  name: string;
  desc: string;
  camo?: CamoId;
  weapon?: AmmoKind;
  legendary?: boolean; // новая легендарка в пуле (появится позже)
}

export const ACH_IDS: AchId[] = ["wave10", "citadel", "grom", "mole", "moloh", "kills1000", "hit1000", "leg3", "nohit", "syn3"];

export const ACH_DEFS: Record<AchId, AchDef> = {
  wave10: { name: "Рубеж держится", desc: "Дойти до 10-й волны", camo: "desert" },
  citadel: { name: "Штурм «Цитадели»", desc: "Убить «Цитадель»", weapon: "mg" },
  grom: { name: "Под откос", desc: "Разбить бронепоезд «Гром»", camo: "rust" },
  mole: { name: "Кротобой", desc: "Убить «Крота»", weapon: "shotgun" },
  moloh: { name: "Против стены", desc: "Убить «Молоха»", camo: "moloh", legendary: true },
  kills1000: { name: "Тысяча целей", desc: "1000 убийств за все забеги", weapon: "he" },
  hit1000: { name: "Сокрушитель", desc: "Удар на 1000+ урона", weapon: "rail" },
  leg3: { name: "Коллекционер", desc: "3 легендарки за один забег", legendary: true },
  nohit: { name: "Без царапины", desc: "Пережить волну с 10-й и дальше без урона", camo: "winter" },
  syn3: { name: "Резонанс", desc: "3 синергии за один забег", camo: "neon" },
};

export const CAMO_NAMES: Record<CamoId, string> = {
  base: "Штатная",
  desert: "Пустыня",
  rust: "Ржавчина",
  moloh: "Молох",
  winter: "Зима",
  neon: "Неон",
};

// расцветка — фильтр холста поверх модели танка
export const CAMO_FILTER: Record<CamoId, string> = {
  base: "",
  desert: "sepia(0.55) saturate(1.3) hue-rotate(-8deg) brightness(1.15)",
  rust: "sepia(0.9) saturate(2.2) hue-rotate(-28deg) brightness(0.9)",
  moloh: "sepia(1) saturate(3) hue-rotate(-35deg) brightness(0.6) contrast(1.4)",
  winter: "grayscale(0.85) brightness(1.55) contrast(0.9)",
  neon: "hue-rotate(150deg) saturate(2.4) brightness(1.1)",
};

export interface MetaState {
  done: AchId[];
  kills: number; // убийства за все забеги
  camo: CamoId;
  start: AmmoKind | null; // стартовое орудие вместо ББ-пушки
  hull: HullKind; // корпус, выбранный в ангаре
  tut: boolean; // обучение пройдено или пропущено
}

const META_KEY = "steel-rubezh-meta";

export function loadMeta(): MetaState {
  const base: MetaState = { done: [], kills: 0, camo: "base", start: null, hull: "medium", tut: false };
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(META_KEY) : null;
    if (raw) {
      const m = { ...base, ...(JSON.parse(raw) as Partial<MetaState>) };
      m.done = m.done.filter((id) => id in ACH_DEFS);
      if (!(m.hull in HULLS)) m.hull = "medium";
      // в сохранениях до обучения отметки нет: у кого есть бои, тот уже умеет играть
      m.tut ||= m.kills > 0 || m.done.length > 0;
      return m;
    }
  } catch {
    // нет хранилища: прогресс с нуля
  }
  return base;
}

export function saveMeta(m: MetaState) {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(m));
    cloudSaved();
  } catch {
    // не сохранилось
  }
}

export function unlockedCamos(m: MetaState): CamoId[] {
  return ["base", ...m.done.map((id) => ACH_DEFS[id].camo).filter((c): c is CamoId => !!c)];
}

export function unlockedWeapons(m: MetaState): AmmoKind[] {
  return m.done.map((id) => ACH_DEFS[id].weapon).filter((w): w is AmmoKind => !!w);
}
