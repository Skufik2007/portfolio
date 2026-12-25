"""Показ: агент меняет мини-сайт по запросу, изменения видны во встроенном браузере приложения.

Запуск:  python prototype/landing_demo.py     мини-сайт и приложение
         python prototype/landing_site.py     только мини-сайт

Что делает:
- запускает мини-сайт prototype/landing_site.py на 127.0.0.1:8766 (если он ещё не запущен);
- пишет временный реестр prototype/data/landing/connections_landing.json: копия рабочего реестра, где
  подключение «web» указывает на мини-сайт и свою карту data/landing/landing_map.json. Рабочий реестр,
  карта демо-админки и промпт маршрутизатора для обычного запуска не меняются;
- запускает приложение с этим реестром (переменная CONNECTIONS) и заглушкой 1С (ONEC_BACKEND=stub):
  копия базы 1С через COM не открывается, её хеш не меняется; открывает во «Браузере» сайт и редактор.

Дальше человек в приложении: «Карта» -> «Сайт» -> «Разведать сайт», галочка «Разрешено агенту» у действия
«Сохранить» экрана /admin/, затем запрос в чате, например «Поменяй на сайте заголовок на ...».
"""

from __future__ import annotations

import argparse
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import landing_site

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
FOLDER = HERE / "data" / "landing"
REGISTRY = FOLDER / "connections_landing.json"
MAP = FOLDER / "landing_map.json"
BASE = f"http://127.0.0.1:{landing_site.DEFAULT_PORT}/"

ROUTE = ("сайт автосервиса (одностраничник) и его редактор во встроенном браузере: заголовок, подзаголовок, "
         "текст кнопки, акция на сайте (показать, скрыть, текст), часы работы на сайте, цветовая тема сайта, "
         "список услуг на сайте, блок «О нас», история изменений страницы")
HINT = ("Кроме 1С доступен сайт автосервиса: одностраничник и его «Редактор страницы» во вкладке встроенного "
        "браузера приложения, инструменты с префиксом web_. Экраны, поля формы и действия узнавай через "
        "web_describe_system, web_search_system_map и web_describe_object; историю изменений читай web_read; "
        "страницу меняй действием «Сохранить» экрана редактора через web_act, передавая только поля, которые "
        "нужно изменить (остальные останутся как есть). Выполнять можно только действия, разрешённые в карте. "
        "Если вкладка сайта не открыта, попроси пользователя открыть сайт во встроенном браузере.")


def write_registry() -> Path:
    data = json.loads((HERE / "connections.json").read_text(encoding="utf-8"))
    for conn in data["подключения"]:
        if conn["id"] == "web":
            conn.update({"название": "Мини-сайт автосервиса", "адрес": BASE, "карта": str(MAP),
                         "маршрут": ROUTE, "подсказка_исполнителю": HINT})
    FOLDER.mkdir(parents=True, exist_ok=True)
    REGISTRY.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    return REGISTRY


def site_running(port: int = landing_site.DEFAULT_PORT) -> bool:
    with socket.socket() as s:
        s.settimeout(0.3)
        return s.connect_ex(("127.0.0.1", port)) == 0


def start_site() -> subprocess.Popen | None:
    if site_running():
        return None
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    proc = subprocess.Popen([sys.executable, str(HERE / "landing_site.py")], cwd=str(HERE), creationflags=flags)
    for _ in range(50):
        if site_running():
            return proc
        time.sleep(0.1)
    proc.kill()
    raise RuntimeError("Мини-сайт не запустился на 127.0.0.1:8766")


def start_app(registry: Path) -> subprocess.Popen:
    env = dict(os.environ, CONNECTIONS=str(registry), ONEC_BACKEND="stub",
               FAKE_1C_CREATED=str(Path(tempfile.gettempdir()) / "landing_demo_fake_1c_created.json"))
    python = Path(sys.executable)
    pythonw = python.with_name("pythonw.exe")
    exe = str(pythonw if pythonw.exists() else python)
    return subprocess.Popen([exe, "-m", "desktop", "--open", BASE, "--open", BASE + "admin/", "--page", "browser"],
                            cwd=str(ROOT), env=env)


def main() -> None:
    argparse.ArgumentParser(description=__doc__.splitlines()[0]).parse_args()
    site = start_site()
    registry = write_registry()
    app = start_app(registry)
    print(f"Мини-сайт {BASE}, редактор {BASE}admin/; реестр {registry}; приложение pid {app.pid}", flush=True)
    app.wait()
    if site is not None:
        site.terminate()


if __name__ == "__main__":
    main()
