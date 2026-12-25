/**
 * Архив для Яндекс Игр: содержимое dist/ (index.html в корне архива) → release/yandex.zip.
 * Запускается после `vite build` (npm run build:yandex).
 */
import fs from 'node:fs';
import path from 'node:path';
import { makeZip, type ZipEntry } from './zip.ts';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error('Нет dist/index.html — сначала npm run build');

function walk(dir: string, rel = ''): ZipEntry[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((d) => {
      const r = rel ? `${rel}/${d.name}` : d.name;
      return d.isDirectory() ? walk(path.join(dir, d.name), r) : [{ name: r, data: fs.readFileSync(path.join(dir, d.name)) }];
    });
}

const entries = walk(dist);
const zip = makeZip(entries);
const out = path.join(root, 'release', 'yandex.zip');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, zip);
const mb = (n: number) => (n / 1024 / 1024).toFixed(1);
console.log(`release/yandex.zip: ${entries.length} файлов, ${mb(zip.length)} МБ (лимит Яндекс Игр на архив — 100 МБ)`);
