"""Проверка подключения к встроенному браузеру (QtWebEngine) по CDP на демо-админке.

Запускает демо-админку на временной базе и окно QWebEngineView с отладочным портом 127.0.0.1,
как в приложении, и проверяет: порт слушает только 127.0.0.1, вкладка видна, переход и чтение
структуры работают в сессии, где выполнен вход, безопасный режим блокирует POST и диалоги, после
отключения перехват снят. Вход в демо-админку выполняет сам скрипт (стенд проверки); в работе
приложения входит человек.

  python prototype/web_cdp_probe.py              полная проверка на своём окне Qt
  python prototype/web_cdp_probe.py --app        только чтение: вкладки запущенного приложения
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
from collections import deque
from contextlib import contextmanager
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import web_admin as wa  # noqa: E402
import web_cdp  # noqa: E402

PROBE_ENDPOINT = "127.0.0.1:9229"


def qt_host(url: str, endpoint: str) -> None:
    os.environ["QTWEBENGINE_REMOTE_DEBUGGING"] = endpoint
    from PySide6.QtCore import QUrl
    from PySide6.QtWebEngineWidgets import QWebEngineView
    from PySide6.QtWidgets import QApplication

    app = QApplication([])
    view = QWebEngineView()
    view.urlChanged.connect(lambda u: print("qt url", u.toString(), flush=True))
    # страница не закрывает окно стенда (window.close()), падение отрисовки записывается в вывод
    view.page().windowCloseRequested.connect(lambda: print("qt close requested (ignored)", flush=True))
    view.page().renderProcessTerminated.connect(
        lambda status, code: print(f"qt render terminated {status} {code}", flush=True))
    app.aboutToQuit.connect(lambda: print("qt about to quit", flush=True))
    view.resize(1000, 700)
    view.setUrl(QUrl(url))
    if os.environ.get("STAND_HIDDEN") == "1":  # окно показано, но за пределами экрана (offscreen не подходит)
        view.move(-20000, -20000)
    view.show()
    app.exec()


def listening(endpoint: str) -> list[str]:
    port = endpoint.rsplit(":", 1)[1]
    out = subprocess.run(["netstat", "-ano", "-p", "TCP"], capture_output=True, text=True).stdout
    return sorted({line.split()[1] for line in out.splitlines()
                   if "LISTENING" in line and line.split()[1].endswith(":" + port)})


@contextmanager
def stand(endpoint: str = PROBE_ENDPOINT, *, today=None):
    """Стенд: демо-админка на временной базе и окно QWebEngineView с отладочным портом.

    Окно видно на экране: в режиме QT_QPA_PLATFORM=offscreen страница QtWebEngine не отвечает по CDP.

    Отдаёт (store, base, qt): вкладка открыта на странице входа, вход не выполнен.
    """
    tmp = tempfile.TemporaryDirectory()
    store = wa.Store(Path(tmp.name) / "admin.db", today=today)
    server, _ = wa.start(store)
    qt = subprocess.Popen([sys.executable, __file__, "--qt-host", server.url + "/admin/login", endpoint],
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8")
    # вывод окна читается постоянно: иначе после ~75 переходов канал (около 4 КБ) заполняется,
    # print в окне Qt блокируется и страница перестаёт отвечать по CDP
    qt.lines = deque(maxlen=200)
    threading.Thread(target=lambda: qt.lines.extend(qt.stdout), daemon=True).start()
    try:
        web_cdp.wait_endpoint(endpoint)
        web_cdp.wait_page(server.url, endpoint)
        yield store, server.url, qt
    finally:
        qt.kill()
        qt.wait()
        qt.stdout.close()
        server.shutdown()
        server.server_close()
        tmp.cleanup()


def login(page: web_cdp.Page, base: str) -> str:
    """Вход демо-учётной записью на стенде (в работе приложения входит человек)."""
    if not page.url().startswith(base + "/admin/login"):
        page.navigate(base + "/admin/login")
    since = len(page.events)
    page.js(f"document.querySelector('#f-login').value = {json.dumps(wa.DEMO_LOGIN)};"
            f"document.querySelector('#f-password').value = {json.dumps(wa.DEMO_PASSWORD)};"
            "document.querySelector('form button').click(); 1")
    page.wait("Page.loadEventFired", since)
    return page.url().replace(base, "")


def probe() -> list[tuple[str, bool, str]]:
    with stand() as (store, base, qt):
        return _probe(store, base, qt)


def _probe(store, base, qt) -> list[tuple[str, bool, str]]:
    rows: list[tuple[str, bool, str]] = []

    def check(name: str, func, expect=lambda v: bool(v)) -> None:
        try:
            value = func()
            rows.append((name, bool(expect(value)), str(value)[:150]))
        except Exception as e:  # noqa: BLE001
            rows.append((name, False, f"{type(e).__name__}: {e}"[:150]))

    info = web_cdp.wait_endpoint(PROBE_ENDPOINT)
    check("версия браузера", lambda: info["User-Agent"].split("QtWebEngine/")[1].split()[0] + " "
          + info["User-Agent"].split("Chrome/")[1].split()[0])
    check("порт только на 127.0.0.1", lambda: listening(PROBE_ENDPOINT),
          lambda v: v and all(a.startswith("127.0.0.1:") for a in v))
    check("вкладка найдена", lambda: web_cdp.wait_page(base, PROBE_ENDPOINT)["url"].replace(base, ""))
    page = web_cdp.Page.open(base, PROBE_ENDPOINT)
    check("структура формы входа", lambda: page.js(
        "[...document.querySelectorAll('input:not([type=hidden])')].map(e => e.labels[0].innerText.trim())"))
    check("вход (на стенде скриптом)", lambda: login(page, base), lambda v: v == "/admin/")
    check("переход в сессии входа", lambda: page.navigate(base + "/admin/requests").replace(base, ""),
          lambda v: v == "/admin/requests")
    check("шапка таблицы", lambda: page.js("[...document.querySelectorAll('thead th')].map(t => t.innerText)"),
          lambda v: v and v[0] == "№")
    check("дерево доступности", lambda: sum(1 for n in page.ax_tree()
                                            if n.get("role", {}).get("value") in ("button", "link", "textbox")))
    page.safe_mode(True)
    page.navigate(base + "/admin/requests/3")

    def click(text: str):
        page.js("setTimeout(() => [...document.querySelectorAll('button')]"
                f".find(b => b.innerText == {json.dumps(text)}).click(), 0); 1")
        page.idle(1.5)
    check("POST заблокирован", lambda: (click("Подтвердить"), page.blocked[:],
                                        store.request(3)["status"])[1:],
          lambda v: v[0] and v[0][0][0] == "POST" and v[1] == wa.NEW)
    page.navigate(base + "/admin/requests/3")
    check("диалог отклонён", lambda: (click("Удалить"), page.dialogs[:], store.request(3) is not None)[1:],
          lambda v: v[0] and v[1])
    check("снимок страницы", lambda: len(page.screenshot()))
    check("новая вкладка через CDP", lambda: page.send("Target.createTarget", {"url": "about:blank"}),
          lambda v: True)
    if rows[-1][2].startswith("CdpError"):
        rows[-1] = (rows[-1][0], True, "не поддерживается QtWebEngine (ожидаемо): " + rows[-1][2])
    check("журнал изменений админки", store.audit_count, lambda v: v == 0)
    page.close()
    time.sleep(0.5)
    with web_cdp.Page.open(base, PROBE_ENDPOINT) as again:
        again.navigate(base + "/admin/requests/3")
        check("после отключения перехват снят", lambda: (
            again.js("[...document.querySelectorAll('button')].find(b => b.innerText == 'Подтвердить')"
                     ".click(); 1"), again.idle(1.5), store.request(3)["status"])[-1],
              lambda v: v == wa.CONFIRMED)
    check("окно Qt работает", lambda: qt.poll() is None)
    return rows


def app_tabs(endpoint: str) -> None:
    info = web_cdp.version(endpoint)
    print("Браузер:", info.get("User-Agent"))
    print("Слушает:", ", ".join(listening(endpoint)) or "нет")
    for t in web_cdp.list_pages(endpoint):
        print(f"- {t.get('title') or '(без заголовка)'}: {t.get('url')}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--qt-host", nargs=2, metavar=("URL", "ENDPOINT"), help=argparse.SUPPRESS)
    parser.add_argument("--app", nargs="?", const=web_cdp.DEFAULT_ENDPOINT, metavar="ENDPOINT",
                        help="показать вкладки запущенного приложения")
    args = parser.parse_args()
    if args.qt_host:
        qt_host(*args.qt_host)
        return
    if args.app:
        app_tabs(args.app)
        return
    rows = probe()
    width = max(len(r[0]) for r in rows)
    for name, ok, detail in rows:
        print(f"{'OK ' if ok else 'НЕТ'} {name.ljust(width)}  {detail}")
    print(f"Итого: {sum(r[1] for r in rows)}/{len(rows)}")
    sys.exit(0 if all(r[1] for r in rows) else 1)


if __name__ == "__main__":
    main()
