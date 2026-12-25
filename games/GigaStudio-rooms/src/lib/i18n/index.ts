// Локализация: русский — исходный язык, строки в коде пишутся по-русски и
// оборачиваются в t(). Для английского перевод ищется в словарях по исходной строке.
// Плейсхолдеры: t("Волна {n}", { n: 3 }).
import { EN_DEFS } from "./en-defs";
import { EN_ENGINE } from "./en-engine";
import { EN_UI } from "./en-ui";

export type Lang = "ru" | "en";

const EN: Record<string, string> = { ...EN_DEFS, ...EN_ENGINE, ...EN_UI };

let lang: Lang = "ru";
const missing = new Set<string>();

export function getLang(): Lang {
  return lang;
}

export function setLang(next: Lang) {
  lang = next;
  if (typeof document !== "undefined") document.documentElement.lang = next;
}

// язык платформы в формате ISO 639-1 -> язык игры.
// Русский для русскоязычных интерфейсов СНГ, английский для остальных
export function langFromCode(code: string | undefined | null): Lang {
  const c = (code ?? "").toLowerCase().slice(0, 2);
  return ["ru", "be", "kk", "uk", "uz"].includes(c) ? "ru" : "en";
}

export function t(ru: string, vars?: Record<string, string | number>): string {
  let s = ru;
  if (lang === "en") {
    const en = EN[ru];
    if (en !== undefined) s = en;
    else if (process.env.NODE_ENV !== "production" && !missing.has(ru)) {
      missing.add(ru);
      console.warn("[i18n] нет перевода:", ru);
    }
  }
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
