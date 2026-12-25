"""Мини-сайт автосервиса (одностраничник) для проверки: агент меняет страницу по запросу.

Запуск:  python prototype/landing_site.py [--port 8766] [--state путь.json]

Только 127.0.0.1. Две части:
  /          публичная страница; раз в секунду спрашивает /api/version и, если страница изменилась,
             обновляет блоки без перезагрузки и подсвечивает изменённые;
  /admin/    «Редактор страницы»: форма блоков (POST /admin/save), предпросмотр и история изменений.
Входа нет: сайт учебный и слушает только этот компьютер. Состояние хранится в JSON-файле
(по умолчанию prototype/data/landing/landing_state.json), исходный вид возвращает кнопка
«Вернуть исходный вид» или удаление файла.
"""

from __future__ import annotations

import argparse
import html
import json
import os
import threading
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

HERE = Path(__file__).resolve().parent
DEFAULT_STATE = HERE / "data" / "landing" / "landing_state.json"
DEFAULT_PORT = 8766

THEMES = {
    "blue": ("Синяя", "#2f6fed", "#e8effd"),
    "green": ("Зелёная", "#1f9d61", "#e3f6ec"),
    "orange": ("Оранжевая", "#e0701b", "#fdeedf"),
    "dark": ("Тёмная", "#3a4456", "#e7eaf0"),
    "red": ("Красная", "#d23a3a", "#fde7e7"),
    "burgundy": ("Бордовая", "#7d1f35", "#f6e4e8"),
}

DEFAULTS = {
    "title": "Автосервис «Мотор»",
    "subtitle": "Ремонт и обслуживание легковых автомобилей в Туле",
    "button": "Записаться на сервис",
    "promo_show": True,
    "promo": "Скидка 15 % на диагностику подвески до конца месяца",
    "hours": "Пн-Сб 9:00-20:00",
    "theme": "blue",
    "services": "Замена масла\nКомпьютерная диагностика\nШиномонтаж\nРемонт подвески",
    "about": "Работаем с 2012 года. Шесть постов, гарантия на работы 6 месяцев.",
}

# поле -> (подпись, обязательное, наибольшая длина)
FIELDS = {
    "title": ("Заголовок", True, 80),
    "subtitle": ("Подзаголовок", False, 160),
    "button": ("Текст кнопки", True, 30),
    "promo_show": ("Показывать акцию", False, 0),
    "promo": ("Текст акции", False, 200),
    "hours": ("Часы работы", True, 60),
    "theme": ("Цветовая тема", True, 0),
    "services": ("Услуги (по одной в строке)", False, 600),
    "about": ("О нас", False, 500),
}
MAX_SERVICES = 10
MAX_SERVICE_LEN = 60
MAX_HISTORY = 30


class Store:
    """Состояние страницы: значения блоков, номер версии и история изменений."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.lock = threading.Lock()
        if path.exists():
            data = json.loads(path.read_text(encoding="utf-8"))
        else:
            data = {"content": dict(DEFAULTS), "version": 1, "history": []}
        data["content"] = {**DEFAULTS, **data.get("content", {})}
        self.data = data

    def snapshot(self) -> dict:
        with self.lock:
            return json.loads(json.dumps(self.data))

    def _save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data, ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(tmp, self.path)

    def update(self, new: dict, note: str = "") -> list[str]:
        """Записать новые значения; вернуть подписи изменённых полей."""
        with self.lock:
            old = self.data["content"]
            changed = [k for k in FIELDS if k in new and new[k] != old.get(k)]
            if not changed:
                return []
            for k in changed:
                old[k] = new[k]
            self.data["version"] += 1
            self.data["history"].insert(0, {
                "время": datetime.now().strftime("%d.%m.%Y %H:%M:%S"),
                "изменено": ", ".join(FIELDS[k][0] for k in changed),
                "новое значение": note or "; ".join(_short(new[k]) for k in changed),
            })
            del self.data["history"][MAX_HISTORY:]
            self._save()
            return [FIELDS[k][0] for k in changed]


def _short(value) -> str:
    if isinstance(value, bool):
        return "да" if value else "нет"
    text = " / ".join(str(value).split("\n"))
    return text if len(text) <= 70 else text[:67] + "..."


def validate(form: dict[str, str]) -> tuple[dict, list[str]]:
    """Проверка формы редактора на сервере (браузер проверяет то же по разметке)."""
    values: dict = {}
    errors: list[str] = []
    for name, (label, required, maxlen) in FIELDS.items():
        if name == "promo_show":
            values[name] = form.get(name, "") in ("1", "on", "true")
            continue
        text = form.get(name, "").replace("\r\n", "\n").strip()
        if required and not text:
            errors.append(f"«{label}» не может быть пустым")
        if maxlen and len(text) > maxlen:
            errors.append(f"«{label}» длиннее {maxlen} знаков")
        values[name] = text
    if values["theme"] and values["theme"] not in THEMES:
        errors.append(f"«Цветовая тема»: нет темы «{values['theme']}»")
    lines = [s.strip() for s in values["services"].split("\n") if s.strip()]
    if len(lines) > MAX_SERVICES:
        errors.append(f"Услуг больше {MAX_SERVICES}")
    if any(len(s) > MAX_SERVICE_LEN for s in lines):
        errors.append(f"Название услуги длиннее {MAX_SERVICE_LEN} знаков")
    values["services"] = "\n".join(lines)
    if values["promo_show"] and not values["promo"]:
        errors.append("Чтобы показывать акцию, заполните «Текст акции»")
    return values, errors


# ---------------------------------------------------------------- страницы

E = html.escape

BASE_CSS = """
*{box-sizing:border-box} body{margin:0;font-family:"Segoe UI",system-ui,sans-serif;color:#1d2430;background:#f6f7f9}
a{color:var(--accent)}
"""

PUBLIC_JS = r"""
(() => {
  const themes = %THEMES%;
  let version = %VERSION%;
  const set = (block, apply) => {
    const el = document.querySelector(`[data-block="${block}"]`);
    if (!el) return;
    apply(el);
  };
  const flash = blocks => {
    for (const b of blocks) {
      const el = document.querySelector(`[data-block="${b}"]`);
      if (!el) continue;
      el.classList.remove('changed'); void el.offsetWidth; el.classList.add('changed');
    }
  };
  const render = (c, changed) => {
    set('title', el => el.textContent = c.title);
    set('subtitle', el => el.textContent = c.subtitle);
    set('button', el => el.textContent = c.button);
    set('hours', el => el.textContent = c.hours);
    set('about', el => el.textContent = c.about);
    set('promo', el => { el.hidden = !c.promo_show; el.querySelector('span').textContent = c.promo; });
    set('services', el => {
      el.replaceChildren(...c.services.split('\n').filter(Boolean).map(s => {
        const li = document.createElement('li'); li.textContent = s; return li; }));
    });
    const t = themes[c.theme] || themes.blue;
    document.documentElement.style.setProperty('--accent', t[1]);
    document.documentElement.style.setProperty('--accent-soft', t[2]);
    if (changed.includes('theme')) flash(['hero']);
    flash(changed.filter(k => k !== 'theme' && k !== 'promo_show').concat(changed.includes('promo_show') ? ['promo'] : []));
  };
  let last = %CONTENT%;
  const toast = document.getElementById('toast');
  const poll = async () => {
    try {
      const v = await (await fetch('/api/version', {cache: 'no-store'})).json();
      if (v.version !== version) {
        const data = await (await fetch('/api/content', {cache: 'no-store'})).json();
        const changed = Object.keys(data.content).filter(k => JSON.stringify(data.content[k]) !== JSON.stringify(last[k]));
        version = data.version; last = data.content;
        render(data.content, changed);
        if (changed.length && toast) {
          toast.textContent = 'Изменено: ' + data.changed_labels.join(', ');
          toast.classList.add('show');
          clearTimeout(window.__toastTimer);
          window.__toastTimer = setTimeout(() => toast.classList.remove('show'), 4000);
        }
      }
    } catch (e) { /* сервер перезапускается */ }
    setTimeout(poll, 1000);
  };
  setTimeout(poll, 1000);
})();
"""


def public_page(state: dict, preview: bool = False) -> str:
    c = state["content"]
    theme = THEMES.get(c["theme"], THEMES["blue"])
    services = "".join(f"<li>{E(s)}</li>" for s in c["services"].split("\n") if s)
    script = (PUBLIC_JS.replace("%THEMES%", json.dumps(THEMES, ensure_ascii=False))
              .replace("%VERSION%", str(state["version"]))
              .replace("%CONTENT%", json.dumps(c, ensure_ascii=False).replace("<", "\\u003c")))
    admin_link = "" if preview else '<a class="edit" href="/admin/">Редактор страницы</a>'
    return f"""<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>{E(c['title'])}</title>
<style>{BASE_CSS}
:root{{--accent:{theme[1]};--accent-soft:{theme[2]}}}
.hero{{background:var(--accent);color:#fff;padding:56px 24px 48px;text-align:center;transition:background .4s}}
.hero h1{{margin:0 0 10px;font-size:34px;font-weight:650}} .hero p{{margin:0 0 24px;font-size:17px;opacity:.92}}
.cta{{display:inline-block;background:#fff;color:var(--accent);padding:12px 26px;border-radius:24px;font-weight:600;
text-decoration:none}}
.promo{{background:var(--accent-soft);border-left:4px solid var(--accent);margin:24px auto 0;max-width:760px;
padding:14px 18px;border-radius:8px;font-weight:500}}
main{{max-width:760px;margin:0 auto;padding:8px 24px 40px}}
section{{background:#fff;border:1px solid #e1e5eb;border-radius:12px;padding:18px 22px;margin-top:18px}}
h2{{font-size:17px;margin:0 0 10px;color:var(--accent)}} ul{{margin:0;padding-left:20px;line-height:1.7}}
.edit{{position:fixed;right:14px;bottom:14px;background:#1d2430;color:#fff;padding:8px 14px;border-radius:18px;
font-size:13px;text-decoration:none;opacity:.85}}
.changed{{animation:flash 2.4s ease-out}}
@keyframes flash{{0%{{box-shadow:0 0 0 4px #ffcf3f;background-color:#fff3c4}}100%{{box-shadow:0 0 0 0 transparent}}}}
#toast{{position:fixed;left:50%;top:14px;transform:translate(-50%,-80px);background:#1d2430;color:#fff;
padding:10px 18px;border-radius:20px;font-size:14px;transition:transform .3s;z-index:9}}
#toast.show{{transform:translate(-50%,0)}}
</style></head><body>
<div id="toast" role="status"></div>
<header class="hero" data-block="hero">
  <h1 data-block="title">{E(c['title'])}</h1>
  <p data-block="subtitle">{E(c['subtitle'])}</p>
  <span class="cta" data-block="button">{E(c['button'])}</span>
</header>
<div class="promo" data-block="promo"{'' if c['promo_show'] else ' hidden'}><span>{E(c['promo'])}</span></div>
<main>
  <section><h2>Услуги</h2><ul data-block="services">{services}</ul></section>
  <section><h2>О нас</h2><p data-block="about">{E(c['about'])}</p></section>
  <section><h2>Часы работы</h2><p data-block="hours">{E(c['hours'])}</p></section>
</main>
{admin_link}
<script>{script}</script>
</body></html>"""


def admin_page(state: dict, *, errors: list[str] | None = None, message: str = "", form: dict | None = None) -> str:
    c = {**state["content"], **(form or {})}

    def text(name: str) -> str:
        label, required, maxlen = FIELDS[name]
        return (f'<label for="{name}">{E(label)}{" *" if required else ""}</label>'
                f'<input id="{name}" name="{name}" type="text" value="{E(str(c[name]))}"'
                f'{" required" if required else ""} maxlength="{maxlen}">')

    def area(name: str, rows: int) -> str:
        label, required, maxlen = FIELDS[name]
        return (f'<label for="{name}">{E(label)}</label>'
                f'<textarea id="{name}" name="{name}" rows="{rows}" maxlength="{maxlen}">{E(str(c[name]))}</textarea>')

    options = "".join(f'<option value="{k}"{" selected" if c["theme"] == k else ""}>{E(v[0])}</option>'
                      for k, v in THEMES.items())
    history = "".join(f"<tr><td>{E(h['время'])}</td><td>{E(h['изменено'])}</td><td>{E(h['новое значение'])}</td></tr>"
                      for h in state["history"]) or '<tr><td colspan="3">Изменений пока не было</td></tr>'
    now = state["content"]
    current = "".join(
        f"<dt>{E(FIELDS[k][0])}</dt><dd>{E(THEMES.get(now[k], ('?',))[0] if k == 'theme' else _short(now[k]))}</dd>"
        for k in FIELDS)
    alert = ""
    if errors:
        alert = '<div class="alert error">' + "<br>".join(E(e) for e in errors) + "</div>"
    elif message:
        alert = f'<div class="alert ok">{E(message)}</div>'
    return f"""<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Редактор страницы</title>
<style>{BASE_CSS}
:root{{--accent:#2f6fed}}
.top{{display:flex;align-items:center;gap:16px;padding:12px 20px;background:#1e2532;color:#fff}}
.top a{{color:#b9c2cf;text-decoration:none}} .top h1{{font-size:16px;margin:0;font-weight:600}}
.wrap{{display:grid;grid-template-columns:minmax(300px,420px) 1fr;gap:18px;padding:18px}}
@media (max-width:900px){{.wrap{{grid-template-columns:1fr}}}}
.card{{background:#fff;border:1px solid #e1e5eb;border-radius:10px;padding:16px}}
label{{display:block;font-size:13px;color:#687385;margin:10px 0 4px}}
input[type=text],select,textarea{{width:100%;padding:7px 9px;border:1px solid #cfd5de;border-radius:6px;font:inherit}}
.check{{display:flex;align-items:center;gap:8px;margin-top:12px}} .check label{{margin:0}}
button{{margin-top:14px;padding:8px 18px;border-radius:6px;border:0;background:#2f6fed;color:#fff;font:inherit;cursor:pointer}}
button.secondary{{background:#eef1f5;color:#1d2430}}
iframe{{width:100%;height:560px;border:1px solid #e1e5eb;border-radius:10px;background:#fff}}
.alert{{padding:10px 14px;border-radius:8px;margin-bottom:12px}} .ok{{background:#e3f6ec}} .error{{background:#fde8e8}}
table{{width:100%;border-collapse:collapse;font-size:13px}} th,td{{text-align:left;padding:6px 8px;border-bottom:1px solid #eef1f5}}
h2{{font-size:15px;margin:0 0 6px}}
.now{{display:grid;grid-template-columns:max-content 1fr;gap:4px 14px;margin:0;font-size:13px}}
.now dt{{color:#687385}} .now dd{{margin:0}}
</style></head><body>
<nav class="top"><h1>Редактор страницы</h1><a href="/">Открыть сайт</a></nav>
<div class="wrap">
 <div>
  {alert}
  <div class="card"><h2>Блоки страницы</h2>
  <form method="post" action="/admin/save">
   {text("title")}{text("subtitle")}{text("button")}
   <div class="check"><input id="promo_show" name="promo_show" type="checkbox" value="1"{" checked" if c["promo_show"] else ""}>
   <label for="promo_show">{FIELDS["promo_show"][0]}</label></div>
   {text("promo")}{text("hours")}
   <label for="theme">Цветовая тема *</label><select id="theme" name="theme" required>{options}</select>
   {area("services", 5)}{area("about", 3)}
   <button type="submit">Сохранить</button>
  </form>
  <form method="post" action="/admin/reset"><button class="secondary" type="submit">Вернуть исходный вид</button></form>
  </div>
 </div>
 <div>
  <div class="card"><h2>Сейчас на сайте</h2><dl class="now">{current}</dl></div>
  <div class="card" style="margin-top:18px"><h2>Предпросмотр</h2><iframe src="/?preview=1" title="Предпросмотр"></iframe></div>
  <div class="card" style="margin-top:18px"><h2>История изменений</h2>
   <table><thead><tr><th>Время</th><th>Что изменено</th><th>Новое значение</th></tr></thead>
   <tbody>{history}</tbody></table></div>
 </div>
</div>
</body></html>"""


# ---------------------------------------------------------------- сервер

class Handler(BaseHTTPRequestHandler):
    server: "LandingServer"

    def log_message(self, fmt, *args) -> None:  # тихий сервер
        pass

    def _send(self, body: str, status: int = 200, ctype: str = "text/html; charset=utf-8") -> None:
        data = body.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def _json(self, obj: dict) -> None:
        self._send(json.dumps(obj, ensure_ascii=False), ctype="application/json; charset=utf-8")

    def _redirect(self, location: str) -> None:
        self.send_response(303)
        self.send_header("Location", location)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:
        url = urlsplit(self.path)
        query = parse_qs(url.query)
        state = self.server.store.snapshot()
        if url.path == "/":
            self._send(public_page(state, preview="preview" in query))
        elif url.path == "/api/version":
            self._json({"version": state["version"]})
        elif url.path == "/api/content":
            last = state["history"][0]["изменено"].split(", ") if state["history"] else []
            self._json({"version": state["version"], "content": state["content"], "changed_labels": last})
        elif url.path in ("/admin", "/admin/"):
            saved = query.get("saved", [""])[0]
            message = f"Сохранено: {saved}" if saved else ""
            self._send(admin_page(state, message=message))
        else:
            self._send("<h1>Страница не найдена</h1>", 404)

    def do_POST(self) -> None:
        url = urlsplit(self.path)
        length = int(self.headers.get("Content-Length") or 0)
        if length > 64_000:
            self._send("<h1>Слишком большой запрос</h1>", 413)
            return
        raw = self.rfile.read(length).decode("utf-8", "replace")
        form = {k: v[-1] for k, v in parse_qs(raw, keep_blank_values=True).items()}
        store = self.server.store
        if url.path == "/admin/save":
            values, errors = validate(form)
            if errors:
                self._send(admin_page(store.snapshot(), errors=errors, form=values), 400)
                return
            changed = store.update(values)
            self._redirect("/admin/?saved=" + _quote(", ".join(changed) or "без изменений"))
        elif url.path == "/admin/reset":
            changed = store.update(dict(DEFAULTS), note="исходный вид")
            self._redirect("/admin/?saved=" + _quote(", ".join(changed) or "без изменений"))
        else:
            self._send("<h1>Страница не найдена</h1>", 404)


def _quote(text: str) -> str:
    from urllib.parse import quote
    return quote(text)


class LandingServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, port: int, state_path: Path) -> None:
        self.store = Store(state_path)
        super().__init__(("127.0.0.1", port), Handler)


def start(port: int = DEFAULT_PORT, state_path: Path = DEFAULT_STATE) -> LandingServer:
    """Запустить сервер в фоновом потоке (для тестов и стендов)."""
    server = LandingServer(port, state_path)
    threading.Thread(target=server.serve_forever, name="landing", daemon=True).start()
    return server


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--state", type=Path, default=Path(os.environ.get("LANDING_STATE") or DEFAULT_STATE))
    args = parser.parse_args()
    server = LandingServer(args.port, args.state)
    print(f"Мини-сайт: http://127.0.0.1:{args.port}/  редактор: http://127.0.0.1:{args.port}/admin/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
