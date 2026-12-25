"""Просмотр папки сайта во встроенном браузере с обновлением после правок.

Запуск:  python prototype/site_preview.py ПАПКА [--port 8767]

Только 127.0.0.1. Отдаёт файлы папки (кроме скрытых, например .history). В ответ со страницей HTML
подмешивается небольшой скрипт: раз в секунду он спрашивает /__site/state и, если файлы изменились,
перезагружает страницу с прежней прокруткой, подсвечивает изменённые блоки и показывает плашку
«Изменено: …». В сами файлы сайта скрипт не записывается.

Кнопка «Как было» внизу страницы: при черновике правки показывает сайт без черновика (текущие файлы),
после правки показывает копию файла до последнего изменения из .history; «Как будет» / «Как сейчас»
возвращает обычный вид. Режим хранится в cookie __site_view=before (только для просмотра, файлы не меняются)
и сбрасывается, когда меняются файлы или черновик.
"""

from __future__ import annotations

import argparse
import html
import json
import mimetypes
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

import site_files

DEFAULT_PORT = 8767

LIVE_JS = r"""
<script>
(() => {
  let stamp = null;
  let lastSeen = null;
  const KEY = '__site_reload';
  const css = document.createElement('style');
  css.textContent = '.__changed{animation:__flash 2.6s ease-out}' +
    '@keyframes __flash{0%{box-shadow:0 0 0 4px #ffcf3f;background-color:#fff3c4}100%{box-shadow:0 0 0 0 transparent}}' +
    '.__pending{outline:3px dashed #e0701b;outline-offset:3px;background-color:rgba(255,207,63,.25)}' +
    '#__toast,#__draft{position:fixed;left:50%;transform:translateX(-50%);color:#fff;z-index:99999;' +
    'font:14px "Segoe UI",sans-serif;border-radius:20px;padding:10px 18px}' +
    '#__toast{top:14px;background:#1d2430;transition:opacity .4s}' +
    '#__draft{bottom:16px;background:#c75b12;box-shadow:0 4px 18px rgba(0,0,0,.25);max-width:90%;text-align:center}' +
    '#__draft.__before{background:#4a5568}' +
    '#__draft button{margin-left:12px;border:0;border-radius:14px;padding:5px 14px;font:600 13px "Segoe UI",sans-serif;' +
    'background:#fff;color:#1d2430;cursor:pointer}' +
    '.__was{outline:3px dashed #8a94a3;outline-offset:3px;background-color:rgba(138,148,163,.18)}';
  const before = document.cookie.split('; ').includes('__site_view=before');
  const setView = on => {
    document.cookie = '__site_view=' + (on ? 'before' : '') + '; path=/' + (on ? '' : '; max-age=0');
    sessionStorage.setItem(KEY, 'view:' + (window.scrollY || 0));
    location.reload();
  };
  const bar = (text, button, onClick, grey) => {
    const el = document.createElement('div');
    el.id = '__draft';
    if (grey) el.classList.add('__before');
    el.appendChild(document.createTextNode(text));
    if (button) {
      const b = document.createElement('button');
      b.textContent = button;
      b.onclick = onClick;
      el.appendChild(b);
    }
    document.body.appendChild(el);
  };
  document.head.appendChild(css);
  const texts = (changes, key) => {
    const out = new Set();
    for (const c of changes || []) {
      const v = c[key || 'стало'];
      if (typeof v === 'string') out.add(v.trim());
      else if (Array.isArray(v)) v.forEach(x => out.add(String(x).trim()));
      else if (v && typeof v === 'object') Object.values(v).forEach(x => out.add(String(x).trim()));
    }
    return out;
  };
  const mark = (changes, cls, key) => {
    const want = texts(changes, key);
    let found = 0;
    document.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,a,button,blockquote,figcaption,img').forEach(el => {
      const t = el.tagName === 'IMG' ? (el.getAttribute('alt') || '') : el.textContent.trim();
      if (t && want.has(t)) { el.classList.add(cls); found++; }
    });
    return found;
  };
  const names = changes => (changes || []).map(c => c['блок'] || c['переменная'] || '').filter(Boolean).join(', ');
  const toast = text => {
    const el = document.createElement('div');
    el.id = '__toast';
    el.textContent = text;
    document.body.appendChild(el);
    setTimeout(() => el.style.opacity = '0', 4000);
  };
  const what = d => (d['файл'] || '') + (names(d['изменения']) ? ' (' + names(d['изменения']) + ')' : '');
  const showDraft = d => {
    if (before) {
      if (!mark(d['изменения'], '__was', 'было') && d['действие'] === 'css') document.body.classList.add('__was');
      bar('Как было: сайт без правки ' + what(d), 'Как будет', () => setView(false), true);
      return;
    }
    if (!mark(d['изменения'], '__pending') && d['действие'] === 'css') document.body.classList.add('__pending');
    bar('Предпросмотр ' + what(d) + ': изменения ещё не применены. «Выполнить» или «Отменить» в чате ассистента',
        'Как было', () => setView(true));
  };
  const showLast = last => {
    if (before) {
      if (!mark(last['изменения'], '__was', 'было') && last['действие'] === 'css') document.body.classList.add('__was');
      bar('Как было до изменения ' + last['время'] + ': ' + what(last), 'Как сейчас', () => setView(false), true);
    } else {
      bar('Последнее изменение ' + last['время'] + ': ' + what(last), 'Как было', () => setView(true));
    }
  };
  const flash = last => {
    if (!mark(last['изменения'], '__changed') && last['действие'] === 'css') document.body.classList.add('__changed');
    toast((last['действие'] === 'откат' ? 'Откат: ' : 'Изменено: ') + (last['файл'] || '') +
          (names(last['изменения']) ? ' (' + names(last['изменения']) + ')' : ''));
  };
  // правка другой страницы (например новой contacts.html): просмотр переходит на неё, иначе её не видно
  const here = decodeURIComponent(location.pathname.replace(/^\/+/, '')) || 'index.html';
  const page = f => /\.html?$/i.test(f || '') ? f : null;
  const GONE = ['удаление файла', 'откат', 'возврат копии'];
  const goTo = (f, mode) => {
    sessionStorage.setItem(KEY, mode + ':0');
    location.href = '/' + encodeURI(f);
  };
  const poll = async () => {
    try {
      const state = await (await fetch('/__site/state', {cache: 'no-store'})).json();
      // у создания и удаления файла нет «копия»: ключ правки по времени, файлу и копии
      const lastKey = state.last ? [state.last['время'], state.last['файл'], state.last['копия']].join('|') : '';
      if (stamp === null) {
        const saved = sessionStorage.getItem(KEY);
        const draftPage = state.draft && page(state.draft['файл']);
        if (!before && draftPage && draftPage !== here && !GONE.includes(state.draft['действие'])) {
          goTo(draftPage, 'draft');
          return;
        }
        const lastPage = state.last && page(state.last['страница'] || state.last['файл']);
        if (saved && saved.startsWith('applied:') && lastPage && lastPage !== here
            && !GONE.includes(state.last['действие'])) {
          goTo(lastPage, 'applied');
          return;
        }
        stamp = state.stamp;
        lastSeen = lastKey;
        if (state.draft) showDraft(state.draft);
        else if (state.last) showLast(state.last);
        if (saved) {
          const [mode, y] = saved.split(':');
          sessionStorage.removeItem(KEY);
          window.scrollTo(0, +y || 0);
          if (mode === 'applied' && state.last) flash(state.last);
          if (mode === 'rejected') toast('Правка отменена: сайт без изменений');
        }
      } else if (state.stamp !== stamp) {
        document.cookie = '__site_view=; path=/; max-age=0';  // новые файлы или черновик: обычный вид
        const mode = state.draft ? 'draft' : (lastKey && lastKey !== lastSeen ? 'applied'
                     : (document.getElementById('__draft') ? 'rejected' : 'other'));
        sessionStorage.setItem(KEY, mode + ':' + (window.scrollY || 0));
        location.reload();
        return;
      }
    } catch (e) { /* сервер просмотра перезапускается */ }
    setTimeout(poll, 1000);
  };
  // Alt + наведение: рамка вокруг блока; Alt + клик: ссылка на блок в поле ввода ассистента (план_выбор_блока.md).
  // Номер блока считает сервер просмотра тем же разбором, что видит агент; приложение ловит строку консоли.
  const PICK = 'h1,h2,h3,h4,h5,h6,p,a,button,blockquote,figcaption,li,td,th,dt,dd,summary,caption,img';
  // большой блок (раздел, карточка): как контейнер у агента, тег из списка и id или класс (header/footer без них)
  const BOX = ['SECTION', 'DIV', 'HEADER', 'FOOTER', 'NAV', 'ASIDE', 'ARTICLE', 'MAIN'];
  const own = el => el && el.closest('#__draft,#__toast');
  const isBox = el => BOX.includes(el.tagName) && (el.id || el.getAttribute('class') ||
                                                    el.tagName === 'HEADER' || el.tagName === 'FOOTER');
  const boxOf = el => { while (el && el !== document.body) { if (isBox(el)) return el; el = el.parentElement; } return null; };
  // Alt: текстовый блок под мышью, а на пустом месте большой блок; Alt + Shift: на уровень выше
  const pickTarget = e => {
    const start = e.target && e.target.closest ? e.target : null;
    if (!start || own(start)) return null;
    let el = start.closest(PICK) || boxOf(start);
    if (el && e.shiftKey) el = boxOf(el.parentElement);
    return el;
  };
  const plain = el => el.tagName === 'IMG' ? el.getAttribute('src') : el.textContent.replace(/\s+/g, ' ').trim();
  let lit = null;
  const light = el => {
    if (lit && lit !== el) lit.style.outline = lit.dataset.__outline || '';
    if (el && el !== lit) {
      el.dataset.__outline = el.style.outline;
      el.style.outline = isBox(el) ? '3px dashed #2f6fed' : '2px solid #2f6fed';  // большой блок пунктиром
    }
    lit = el;
  };
  let mouse = null;
  document.addEventListener('mousemove', e => { mouse = e.target; light(e.altKey ? pickTarget(e) : null); });
  const relight = e => { if (mouse) light(e.altKey ? pickTarget({target: mouse, shiftKey: e.shiftKey}) : null); };
  document.addEventListener('keydown', e => { if (e.key === 'Shift') relight(e); });
  document.addEventListener('keydown', e => { if (e.key === 'Alt') e.preventDefault(); });
  document.addEventListener('keyup', e => {
    if (e.key === 'Alt') { e.preventDefault(); light(null); } else if (e.key === 'Shift') relight(e);
  });
  document.addEventListener('click', async e => {
    if (!e.altKey) return;
    const el = pickTarget(e);
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    const tag = el.tagName.toLowerCase();
    let q;
    if (isBox(el)) {  // большой блок: по id или по классу и номеру среди таких же без id
      const cls = (el.getAttribute('class') || '').replace(/\s+/g, ' ').trim();
      const same = [...document.querySelectorAll(tag)].filter(x => !own(x) && !x.id && isBox(x) &&
        (x.getAttribute('class') || '').replace(/\s+/g, ' ').trim() === cls);
      q = new URLSearchParams({file: here, tag: tag, id: el.id || '', cls: cls,
                               n: String(el.id ? 0 : Math.max(0, same.indexOf(el)))});
    } else {
      const text = plain(el);
      const same = [...document.querySelectorAll(tag)].filter(x => !own(x) && plain(x) === text);
      q = new URLSearchParams({file: here, tag: tag, text: text, n: String(Math.max(0, same.indexOf(el)))});
    }
    try {
      const got = await (await fetch('/__site/pick?' + q, {cache: 'no-store'})).json();
      if (got['ссылка']) {
        console.log('__site_pick ' + JSON.stringify(got));
        toast('Ссылка на блок ' + got['блок'] + ' в поле ввода ассистента');
      } else toast('Блок не найден');
    } catch (err) { toast('Просмотр недоступен'); }
  }, true);
  poll();
})();
</script>
"""


def earlier_file(folder: Path, rel: str) -> Path | None:
    """Файл для режима «Как было»: при черновике текущий файл (None), иначе копия до последнего изменения
    сайта, если оно касалось этого файла. Новый файл последней правки (заглушка) в этом режиме не отдаётся."""
    if site_files.draft(folder) is not None:
        return None
    last = site_files.last_change(folder)
    if not last:
        return None
    name = last.get("копия") if last.get("файл") == rel else (last.get("копии") or {}).get(rel)  # «несколько правок»
    if name:
        copy = (folder / name).resolve()
        return copy if copy.is_file() and folder.resolve() in copy.parents else None
    return None


class Handler(BaseHTTPRequestHandler):
    server: "PreviewServer"

    def log_message(self, fmt, *args) -> None:
        pass

    def _send(self, data: bytes, ctype: str, status: int = 200) -> None:
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        folder = self.server.folder
        path = unquote(urlsplit(self.path).path)
        if path == "/__site/pick":  # Alt + клик в просмотре: номер блока, как его видит агент
            query = parse_qs(urlsplit(self.path).query)
            arg = lambda key, default="": (query.get(key) or [default])[0]  # noqa: E731
            try:
                got = site_files.pick(folder, arg("file") or "index.html", arg("tag"), arg("text"),
                                      int(arg("n", "0") or 0), cls=arg("cls"), el_id=arg("id"))
            except (site_files.SiteError, OSError, ValueError):
                got = None
            body = {**got, "ссылка": site_files.pick_text(got)} if got else {"ошибка": "блок не найден"}
            self._send(json.dumps(body, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")
            return
        if path == "/__site/state":
            pending = site_files.draft(folder)
            stamp = json.dumps([site_files.folder_stamp(folder), pending and pending.get("время"),
                                pending and pending.get("изменения")], ensure_ascii=False)
            body = {"stamp": stamp, "last": site_files.last_change(folder), "draft": pending,
                    "folder": str(folder.resolve())}
            self._send(json.dumps(body, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")
            return
        rel = path.lstrip("/") or "index.html"
        if rel.endswith("/"):
            rel += "index.html"
        target = (folder / rel).resolve()
        root = folder.resolve()
        if root not in target.parents or any(p.startswith(".") for p in target.relative_to(root).parts):
            self._send("Не найдено".encode("utf-8"), "text/plain; charset=utf-8", 404)
            return
        # пока человек не принял правку, вместо файла показывается черновик (предпросмотр),
        # новые файлы черновика (заглушки картинок) отдаются, хотя в папке их ещё нет
        rel_path = target.relative_to(root).as_posix()
        if "__site_view=before" in (self.headers.get("Cookie") or ""):
            pending = earlier_file(folder, rel_path)  # «Как было»: без черновика или до последнего изменения
        else:
            pending = site_files.draft_file(folder, rel_path)
        if pending is None and not target.is_file():
            if target.suffix.lower() in (".html", ".htm"):
                # страницу удалили или откатили её создание: ссылка на главную, просмотр продолжает следить
                page = ('<!doctype html><meta charset="utf-8"><body style="font:16px Segoe UI,sans-serif;'
                        'padding:40px">Страницы ' + html.escape(rel_path) + ' нет. <a href="/">На главную</a>'
                        + LIVE_JS + '</body>')
                self._send(page.encode("utf-8"), "text/html; charset=utf-8", 404)
            else:
                self._send("Не найдено".encode("utf-8"), "text/plain; charset=utf-8", 404)
            return
        ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        data = (pending or target).read_bytes()
        if target.suffix.lower() in (".html", ".htm"):
            text = data.decode("utf-8", "replace")
            pos = text.lower().rfind("</body>")
            text = text[:pos] + LIVE_JS + text[pos:] if pos >= 0 else text + LIVE_JS
            data = text.encode("utf-8")
            ctype = "text/html; charset=utf-8"
        elif ctype.startswith("text/") or ctype in ("application/javascript", "image/svg+xml"):
            ctype += "; charset=utf-8"
        self._send(data, ctype)


class PreviewServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, folder: Path, port: int = DEFAULT_PORT) -> None:
        self.folder = Path(folder)
        super().__init__(("127.0.0.1", port), Handler)


def start(folder: Path, port: int = DEFAULT_PORT) -> PreviewServer:
    server = PreviewServer(folder, port)
    threading.Thread(target=server.serve_forever, name="site-preview", daemon=True).start()
    return server


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("folder", type=Path)
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    args = parser.parse_args()
    server = PreviewServer(args.folder, args.port)
    print(f"Просмотр сайта {args.folder}: http://127.0.0.1:{args.port}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
