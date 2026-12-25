/**
 * Локализация. Все строки интерфейса — в src/i18n/<lang>.json.
 * Названия контента (предметы, торговцы, квесты) берутся из данных, но могут быть
 * переопределены в файле локали в разделе content.<id>.
 */
import ru from './ru.json';

type Dict = { [k: string]: string | Dict };

const locales: Record<string, Dict> = { ru: ru as Dict };
let current = 'ru';

export function setLocale(lang: string): void {
  if (locales[lang]) current = lang;
}

export function registerLocale(lang: string, dict: Dict): void {
  locales[lang] = dict;
}

function lookup(dict: Dict, key: string): string | undefined {
  let node: string | Dict | undefined = dict;
  for (const part of key.split('.')) {
    if (!node || typeof node === 'string') return undefined;
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

/** Перевод по ключу с подстановкой параметров {name}. */
export function t(key: string, params?: Record<string, string | number>): string {
  let s = lookup(locales[current], key) ?? lookup(locales.ru, key) ?? key;
  if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/** Имя контента: переопределение из локали или значение по умолчанию из данных. */
export function tContent(id: string, field: string, fallback: string): string {
  return lookup(locales[current], `content.${id}.${field}`) ?? fallback;
}

/** Склонение числительных: plural(5, ['патрон','патрона','патронов']). */
export function plural(n: number, forms: [string, string, string]): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b > 1 && b < 5) return forms[1];
  if (b === 1) return forms[0];
  return forms[2];
}
