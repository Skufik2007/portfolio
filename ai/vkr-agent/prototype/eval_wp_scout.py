"""Проверка разведчика веба на независимом сайте: локальный WordPress + WooCommerce (стенд D:/В/wp_stand).

Шаги: снимок базы SQLite и файлов плагинов до обхода; окно QWebEngineView с отладочным портом на странице
входа WordPress; вход выполняет человек; обход разведчиком в безопасном режиме (только /wp-admin/);
снимок после обхода и сравнение; поиск значений из базы (клиенты, адреса, комментарии) в карте.
Сравнение карты с эталоном (data/wp_etalon.json, составлен по документации до обхода) делает
eval_wp_compare.py по сохранённой карте.

  python prototype/eval_wp_scout.py            # стенд WordPress должен быть запущен (wp_stand/README.md)
"""

from __future__ import annotations

import hashlib
import json
import os
import socket
import sqlite3
import subprocess
import sys
import threading
import time
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import map_format  # noqa: E402
import web_cdp  # noqa: E402
import web_cdp_probe  # noqa: E402
import web_scout  # noqa: E402

STAND = HERE.parent / "wp_stand"
SITE = STAND / "site" / "wordpress"
BASE = "http://127.0.0.1:9400"
ENDPOINT = web_cdp_probe.PROBE_ENDPOINT
OUT = STAND / "results"
LOGIN_TIMEOUT = 600  # секунд на вход человеком

# Деловые таблицы: их изменение за обход означает изменение данных сайта.
TABLES = ("wp_posts", "wp_postmeta", "wp_comments", "wp_commentmeta", "wp_users", "wp_usermeta", "wp_terms",
          "wp_term_taxonomy", "wp_term_relationships", "wp_wc_product_meta_lookup", "wp_wc_customer_lookup",
          "wp_wc_order_stats", "wp_woocommerce_order_items", "wp_woocommerce_order_itemmeta")
# Служебные записи настроек, которые WordPress меняет сам при любом запросе (кеши, расписание).
VOLATILE_OPTIONS = ("_transient_", "_site_transient_", "cron", "action_scheduler_lock", "woocommerce_admin_last_orders",
                    "jetpack_", "wc_remote_inbox", "woocommerce_marketplace_suggestions")


def db_path() -> Path:
    found = sorted((SITE / "wp-content" / "database").glob(".ht.*/.ht.sqlite"))
    if not found:
        raise FileNotFoundError("База стенда не найдена: запустите стенд (wp_stand/README.md)")
    return found[0]


def _rows(con: sqlite3.Connection, table: str) -> dict[str, str]:
    cols = [r[1] for r in con.execute(f"PRAGMA table_info({table})")]
    if not cols:
        return {}
    key = cols[0]
    return {str(r[0]): hashlib.sha256(json.dumps(r, ensure_ascii=False, default=str).encode()).hexdigest()[:16]
            for r in con.execute(f"SELECT * FROM {table} ORDER BY {key}")}


def db_snapshot() -> dict:
    con = sqlite3.connect(f"file:{db_path().as_posix()}?mode=ro", uri=True)
    try:
        snap = {t: _rows(con, t) for t in TABLES}
        snap["wp_options"] = {name: hashlib.sha256(str(value).encode()).hexdigest()[:16]
                              for name, value in con.execute("SELECT option_name, option_value FROM wp_options")
                              if not any(v in name for v in VOLATILE_OPTIONS)}
        posts = {str(r[0]): r[1:] for r in con.execute("SELECT ID, post_type, post_status, post_title FROM wp_posts")}
    finally:
        con.close()
    snap["_posts"] = posts
    return snap


def db_diff(before: dict, after: dict) -> dict:
    out = {}
    for table in (*TABLES, "wp_options"):
        b, a = before.get(table, {}), after.get(table, {})
        added = sorted(set(a) - set(b))
        removed = sorted(set(b) - set(a))
        changed = sorted(k for k in set(a) & set(b) if a[k] != b[k])
        if added or removed or changed:
            out[table] = {"добавлено": added[:20], "удалено": removed[:20], "изменено": changed[:20],
                          "всего": [len(added), len(removed), len(changed)]}
    if "wp_posts" in out:
        posts = {**before["_posts"], **after["_posts"]}
        out["wp_posts"]["записи"] = {k: list(posts[k]) for k in
                                     out["wp_posts"]["добавлено"] + out["wp_posts"]["изменено"] if k in posts}
    return out


def files_snapshot() -> dict[str, str]:
    root = SITE / "wp-content"
    out = {}
    for sub in ("plugins", "themes", "mu-plugins", "uploads"):
        for p in (root / sub).rglob("*") if (root / sub).exists() else []:
            if p.is_file():
                st = p.stat()
                out[p.relative_to(root).as_posix()] = f"{st.st_size}:{st.st_mtime_ns}"
    return out


def data_values() -> set[str]:
    """Значения из базы, которых не должно быть в карте: клиенты, адреса, телефоны, e-mail, тексты комментариев,
    названия записей и товаров (это данные, а не структура)."""
    con = sqlite3.connect(f"file:{db_path().as_posix()}?mode=ro", uri=True)
    values: set[str] = set()
    try:
        for (v,) in con.execute("SELECT meta_value FROM wp_usermeta WHERE meta_key IN ('first_name','last_name',"
                                "'billing_phone','billing_email','billing_address_1','billing_first_name',"
                                "'billing_last_name')"):
            values.add(v)
        for row in con.execute("SELECT user_email, display_name FROM wp_users WHERE user_login LIKE 'demo.%'"):
            values.update(row)
        for row in con.execute("SELECT comment_author, comment_content FROM wp_comments WHERE comment_type='comment'"):
            values.update(row)
        for (v,) in con.execute("SELECT post_title FROM wp_posts WHERE post_type IN ('post','product') "
                                "AND post_status IN ('publish','draft','trash')"):
            values.add(v)
    finally:
        con.close()
    return {v for v in values if isinstance(v, str) and len(v.strip()) >= 5}


def wait_login(page: web_cdp.Page) -> str:
    """Ждёт, пока человек войдёт в админку в окне стенда."""
    end = time.time() + LOGIN_TIMEOUT
    while time.time() < end:
        try:
            href = page.js("location.href")
            ready = page.js("!!document.querySelector('#wpadminbar') && !document.querySelector('#loginform')")
        except Exception:  # страница перезагружается
            href, ready = "", False
        if ready and "/wp-admin" in href:
            time.sleep(3)  # перенаправления после входа: обход начинается со спокойной страницы
            try:
                links = page.js("document.readyState === 'complete' ? document.links.length : 0")
            except Exception:
                links = 0
            if links:
                return href
            continue
        time.sleep(1)
    raise TimeoutError("Вход в админку не выполнен за отведённое время")


TITLE = "WordPress + WooCommerce (локальный стенд)"


class RecordingBrowser(web_scout.CdpBrowser):
    """Вкладка безопасного режима, которая запоминает снимки: при падении окна карта строится по пройденному."""

    def __init__(self, page) -> None:
        super().__init__(page)
        self.visited: list[str] = []
        self.snaps: list[dict] = []

    def navigate(self, url: str) -> str:
        print(f"  {len(self.visited) + 1:3d} -> {url.replace(BASE, '')}", flush=True)  # до перехода: виден адрес сбоя
        final = super().navigate(url)
        self.visited.append(final)
        return final

    def snapshot(self) -> dict:
        snap = super().snapshot()
        self.snaps.append(snap)
        return snap

    def partial_map(self, exc: Exception, elapsed: float) -> dict:
        snapshots: dict[str, list[dict]] = {}
        for snap in self.snaps:
            group = snapshots.setdefault(web_scout.pattern(snap["url"]), [])
            if len(group) < web_scout.MAX_INSTANCES and all(s["url"] != snap["url"] for s in group):
                group.append(snap)
        info = {"страниц": len(self.visited), "экранов": len(snapshots), "время_с": round(elapsed, 1),
                "посещено": sorted({web_scout.pattern(u) for u in self.visited}), "пропущено": [],
                "не_обойдено": None, "заблокировано_запросов": len(self.blocked),
                "прерван": f"{type(exc).__name__}: {exc}"}
        return web_scout.build_map(snapshots, BASE + "/", [BASE + "/wp-admin/"], title=TITLE, crawl=info)


def save(data: dict, before: dict, elapsed: float, blocked: list, files_before: dict,
         visited: list[str], snaps: list[dict] | None = None) -> dict:
    time.sleep(3)  # запросы, начатые последней страницей
    after = db_snapshot()
    files_after = files_snapshot()
    text = json.dumps(data, ensure_ascii=False)
    result = {
        "дата": datetime.now().isoformat(timespec="seconds"),
        "обход": dict(data["обход"]),
        "время_с": round(elapsed, 1),
        "изменения_базы": db_diff(before, after),
        "изменения_файлов": sorted(k for k in set(files_before) | set(files_after)
                                   if files_before.get(k) != files_after.get(k)),
        "заблокировано": sorted({f"{m} {u.split('?')[0]}" for m, u in blocked}),
        "утечка_значений": sorted(v for v in data_values() if v in text),
        "ошибки_формата": map_format.validate(data),
        "адреса": [u.replace(BASE, "") for u in visited],
    }
    stamp = datetime.now().strftime("%Y%m%d_%H%M")
    (OUT / f"wp_map_{stamp}.json").write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    if snaps is not None:  # снимки страниц: карту можно пересобрать без нового обхода (build_map)
        (OUT / f"wp_snaps_{stamp}.json").write_text(json.dumps(snaps, ensure_ascii=False), encoding="utf-8")
    (OUT / f"wp_scan_{stamp}.json").write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    result["файлы"] = [f"wp_map_{stamp}.json", f"wp_scan_{stamp}.json"]
    return result


def report(res: dict) -> None:
    print(json.dumps({k: res[k] for k in ("время_с", "изменения_базы", "изменения_файлов", "утечка_значений",
                                          "ошибки_формата", "файлы")}, ensure_ascii=False, indent=1), flush=True)
    print("страниц", res["обход"]["страниц"], "экранов", res["обход"]["экранов"],
          "заблокировано запросов", res["обход"]["заблокировано_запросов"], flush=True)


def run() -> dict:
    OUT.mkdir(exist_ok=True)
    files_before = files_snapshot()
    qt_log = open(OUT / "qt_window.log", "w", encoding="utf-8")
    env = {**os.environ, "PYTHONFAULTHANDLER": "1", "QTWEBENGINE_CHROMIUM_FLAGS": "--enable-logging=stderr --v=0"}
    qt = subprocess.Popen([sys.executable, str(HERE / "web_cdp_probe.py"), "--qt-host", BASE + "/wp-login.php", ENDPOINT],
                          stdout=qt_log, stderr=subprocess.STDOUT, env=env)
    try:
        web_cdp.wait_endpoint(ENDPOINT)
        web_cdp.wait_page(BASE, ENDPOINT, 60)
        with web_cdp.Page.open(BASE, ENDPOINT, timeout=120) as page:
            print("Окно стенда открыто: войдите в админку WordPress, обход начнётся сам.", flush=True)
            wait_login(page)
            print("Вход выполнен, обход начат.", flush=True)
            before = db_snapshot()
            stamp0 = datetime.now().strftime("%Y%m%d_%H%M")
            (OUT / f"wp_db_before_{stamp0}.json").write_text(json.dumps(before, ensure_ascii=False), encoding="utf-8")
            browser = RecordingBrowser(page)
            started = time.time()
            stop = threading.Event()

            def watchdog() -> None:
                """Окно упало: сохранить карту по пройденным страницам и завершить процесс (ожидание ответа
                CDP от умершего окна иначе может не прерваться)."""
                qt.wait()
                if stop.is_set():
                    return
                print(f"Окно стенда закрылось (код {qt.returncode}), обход прерван.", flush=True)
                try:
                    data = browser.partial_map(RuntimeError(f"окно стенда закрылось, код {qt.returncode}"),
                                               time.time() - started)
                    report(save(data, before, time.time() - started, list(browser.blocked), files_before,
                                     browser.visited, browser.snaps))
                finally:
                    qt_log.close()
                    os._exit(3)
            threading.Thread(target=watchdog, daemon=True).start()
            try:
                data = web_scout.scan(browser, BASE + "/", start=["/wp-admin/"], whitelist=[BASE + "/wp-admin/"],
                                      title=TITLE)
            except Exception as exc:  # noqa: BLE001  сессия потеряна и т. п.: карта по пройденным страницам
                print(f"Обход прерван: {type(exc).__name__}: {exc}", flush=True)
                data = browser.partial_map(exc, time.time() - started)
            stop.set()
            return save(data, before, time.time() - started, list(browser.blocked), files_before, browser.visited,
                        browser.snaps)
    finally:
        qt.kill()
        qt.wait()
        qt_log.close()


def main() -> None:
    report(run())


if __name__ == "__main__":
    main()
