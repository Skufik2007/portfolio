/**
 * Сохранения в файлах: HTTP API для локального сервера (npm run dev / vite preview).
 * Такой же API реализует сервер архива для игроков (tools/launcher/server.ps1).
 *
 *   GET    /api/saves                        → { ok, dir, files: [{ name, mtime, size }], deleted: [{ name, mtime }] }
 *   GET    /api/saves/<name>                 → содержимое сохранения
 *   PUT    /api/saves/<name>[?backup=1]      → записать (старая версия уходит в резервные копии)
 *   DELETE /api/saves/<name>                 → не удаляет, а переносит в saves/deleted/ (дата файла = время
 *                                               удаления: по ней другой браузер понимает, что его копия удалена)
 *   GET    /api/saves/<name>/backups         → { backups: [{ file, mtime, size }] } (новые первыми)
 *   GET    /api/saves/<name>/backups/<file>  → содержимое резервной копии
 *
 * Резервная копия создаётся перед перезаписью, если последней копии этого слота больше
 * BACKUP_INTERVAL_MS (или по ?backup=1), хранятся MAX_BACKUPS последних. Запись атомарная:
 * временный файл → переименование, поэтому сбой посреди записи не портит сохранение.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

export const BACKUP_INTERVAL_MS = 10 * 60 * 1000;
export const MAX_BACKUPS = 10;
const MAX_BODY = 8 * 1024 * 1024;
const NAME = /^[a-z0-9_-]{1,32}$/i;
const BACKUP_FILE = /^[a-z0-9_-]{1,80}\.json$/i;
const PREFIX = '/api/saves';

type Next = (err?: unknown) => void;

function stamp(d = new Date()): string {
  const p = (n: number, l = 2) => String(n).padStart(l, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}-${p(d.getMilliseconds(), 3)}`;
}

function send(res: ServerResponse, code: number, body: unknown, type = 'application/json; charset=utf-8'): void {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(text);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** Похоже ли на сохранение этой игры (не пускаем мусор в папку). */
function isSave(text: string): boolean {
  try {
    const env = JSON.parse(text);
    return !!env && env.game === 'zona-otchuzhdeniya' && typeof env.schema === 'number';
  } catch {
    return false;
  }
}

function listJson(dir: string): Array<{ file: string; mtime: number; size: number }> {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const st = fs.statSync(path.join(dir, f));
      return { file: f, mtime: st.mtimeMs, size: st.size };
    });
}

function writeAtomic(file: string, text: string): void {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}

export function createSavesHandler(dir: string) {
  const backupsDir = path.join(dir, 'backups');
  const deletedDir = path.join(dir, 'deleted');
  const slotBackups = (name: string) =>
    listJson(backupsDir)
      .filter((b) => b.file.startsWith(`${name}_`))
      .sort((a, b) => b.file.localeCompare(a.file));

  return async (req: IncomingMessage, res: ServerResponse, next?: Next): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== PREFIX && !url.pathname.startsWith(`${PREFIX}/`)) {
      if (next) next();
      else send(res, 404, { ok: false });
      return;
    }
    try {
      const parts = url.pathname.slice(PREFIX.length).split('/').filter(Boolean);
      const method = req.method ?? 'GET';
      if (parts.length === 0) {
        if (method !== 'GET') return send(res, 405, { ok: false });
        const files = listJson(dir).map((f) => ({ name: f.file.replace(/\.json$/, ''), mtime: f.mtime, size: f.size }));
        // Последнее удаление каждого слота
        const deleted = new Map<string, number>();
        for (const d of listJson(deletedDir)) {
          const m = /^(.+)_\d{4}-\d{2}-\d{2}_/.exec(d.file);
          if (m && NAME.test(m[1])) deleted.set(m[1], Math.max(deleted.get(m[1]) ?? 0, d.mtime));
        }
        return send(res, 200, {
          ok: true,
          dir: path.resolve(dir),
          files: files.filter((f) => NAME.test(f.name)),
          deleted: [...deleted].map(([name, mtime]) => ({ name, mtime })),
        });
      }
      const name = parts[0];
      if (!NAME.test(name)) return send(res, 400, { ok: false, error: 'bad name' });
      const file = path.join(dir, `${name}.json`);

      if (parts.length === 1) {
        if (method === 'GET') {
          if (!fs.existsSync(file)) return send(res, 404, { ok: false });
          return send(res, 200, fs.readFileSync(file, 'utf8'));
        }
        if (method === 'PUT') {
          const text = await readBody(req);
          if (!isSave(text)) return send(res, 400, { ok: false, error: 'not a save' });
          fs.mkdirSync(dir, { recursive: true });
          if (fs.existsSync(file)) {
            const last = slotBackups(name)[0];
            const due = !last || Date.now() - last.mtime >= BACKUP_INTERVAL_MS || url.searchParams.has('backup');
            if (due) {
              fs.mkdirSync(backupsDir, { recursive: true });
              // не copyFile: на Windows копия сохраняет старую дату изменения, а по ней считается интервал
              fs.writeFileSync(path.join(backupsDir, `${name}_${stamp()}.json`), fs.readFileSync(file));
              for (const old of slotBackups(name).slice(MAX_BACKUPS)) fs.unlinkSync(path.join(backupsDir, old.file));
            }
          }
          writeAtomic(file, text);
          return send(res, 200, { ok: true });
        }
        if (method === 'DELETE') {
          if (fs.existsSync(file)) {
            fs.mkdirSync(deletedDir, { recursive: true });
            const dest = path.join(deletedDir, `${name}_${stamp()}.json`);
            fs.renameSync(file, dest);
            const now = new Date();
            fs.utimesSync(dest, now, now);
          }
          return send(res, 200, { ok: true });
        }
        return send(res, 405, { ok: false });
      }

      if (parts[1] === 'backups' && method === 'GET') {
        if (parts.length === 2) return send(res, 200, { ok: true, backups: slotBackups(name) });
        const bf = parts[2];
        if (parts.length === 3 && BACKUP_FILE.test(bf) && bf.startsWith(`${name}_`)) {
          const p = path.join(backupsDir, bf);
          if (fs.existsSync(p)) return send(res, 200, fs.readFileSync(p, 'utf8'));
        }
        return send(res, 404, { ok: false });
      }
      return send(res, 404, { ok: false });
    } catch (e) {
      return send(res, 500, { ok: false, error: (e as Error).message });
    }
  };
}
