"""Живые статусы систем и помощников ассистента (план_интерфейс.md, А1).

Проверки без моделей и без сетевых запросов к внешним сервисам: Ollama на этом компьютере, папки документов
и сайта, сервер просмотра, режим 1С (заглушка или COM и есть ли файл базы; к базе не подключаемся), ключи
исполнителя (DeepSeek или AI STAR, по EXECUTOR_PROVIDER) и GigaChat только «задан ли» в переменных окружения
процесса.

Статусы: ok (работает), stub (заглушка), warn (работает не полностью), bad (недоступно), off (не подключено).
"""

from __future__ import annotations

import json
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import urllib.request
from datetime import datetime
from pathlib import Path

from PySide6.QtCore import QObject, QTimer

from desktop.core.agent import PROTOTYPE_DIR

HEALTH = "systems.health"  # событие шины: {индекс системы: {"status", "text", "time"}}
INTERVAL_MS = 60_000
PREVIEW_PORT = 8767
WEB_ADMIN_PORT = 8765


def _prototype() -> None:
    if str(PROTOTYPE_DIR) not in sys.path:
        sys.path.insert(0, str(PROTOTYPE_DIR))


def port_open(port: int, host: str = "127.0.0.1", timeout: float = 0.3) -> bool:
    with socket.socket() as s:
        s.settimeout(timeout)
        return s.connect_ex((host, port)) == 0


def _folder(conn: dict) -> Path:
    folder = Path(conn.get("папка") or "")
    return folder if folder.is_absolute() else PROTOTYPE_DIR / folder


def check_onec() -> tuple[str, str]:
    _prototype()
    import onec_settings

    settings = onec_settings.load()
    if settings["backend"] != "com":
        return "stub", "заглушка: демонстрационные данные, база 1С не используется"
    m = re.search(r'File="([^"]+)"', settings.get("connection", ""))
    if not m:
        return "bad", "режим COM, но в onec.json нет пути к базе"
    base = Path(m.group(1)) / "1Cv8.1CD"
    if not base.is_file():
        return "bad", f"режим COM, файл базы не найден: {base}"
    return "ok", "копия базы через COM (подключение при первом запросе)"


def check_docs() -> tuple[str, str]:
    _prototype()
    import connections

    conn = connections.get("docs")
    if conn is None:
        return "off", "подключение документов не задано"
    folder = _folder(conn)
    if not folder.is_dir():
        return "bad", f"рабочая папка не найдена: {folder}"
    count = sum(1 for p in folder.iterdir() if p.suffix.lower() in (".xlsx", ".xlsm", ".docx"))
    return "ok", f"рабочая папка, файлов Excel и Word: {count}"


def check_site() -> tuple[str, str]:
    _prototype()
    import connections

    site = next((c for c in connections.connections() if c.get("тип") == "site_files"), None)
    if site is not None:
        folder = _folder(site)
        if not folder.is_dir():
            return "bad", f"папка сайта не найдена: {folder}"
        if not port_open(PREVIEW_PORT):
            return "warn", f"папка сайта на месте, просмотр 127.0.0.1:{PREVIEW_PORT} не запущен"
        return "ok", f"папка сайта {folder.name}, просмотр 127.0.0.1:{PREVIEW_PORT}"
    if connections.get("web") is not None:
        if port_open(WEB_ADMIN_PORT):
            return "ok", f"демо-админка 127.0.0.1:{WEB_ADMIN_PORT}"
        return "warn", f"демо-админка 127.0.0.1:{WEB_ADMIN_PORT} не запущена"
    return "off", "сайт не подключён"


def check_ollama() -> tuple[str, str]:
    _prototype()
    import router

    # localhost на Windows сначала пробует IPv6 (около 2 с лишнего ожидания), Ollama слушает 127.0.0.1
    base = router.OLLAMA_URL.rstrip("/").replace("://localhost", "://127.0.0.1")
    try:
        with urllib.request.urlopen(f"{base}/api/tags", timeout=2) as resp:
            names = [m.get("name", "") for m in json.load(resp).get("models", [])]
    except (OSError, ValueError):
        return "bad", "Ollama не отвечает: маршрутизатор недоступен"
    model = router.ROUTER_MODEL
    if not any(n == model or n.startswith(model + ":") for n in names):
        return "warn", f"Ollama работает, но модели {model} нет"
    return "ok", f"Ollama, модель {model}"


def check_key(env: str, what: str) -> tuple[str, str]:
    if os.environ.get(env):
        return "ok", f"{what}: ключ задан (сеть не проверялась)"
    return "warn", f"{what}: ключ не найден (появится после подключения агента, если он есть в .env)"


def check_executor() -> tuple[str, str]:
    """Выбранный исполнитель (EXECUTOR_PROVIDER) и задан ли его ключ, без сетевого запроса."""
    _prototype()
    import agent_core

    chain = agent_core.executor_chain()
    parts = []
    for i, cfg in enumerate(chain):
        count = len(agent_core.executor_keys(cfg))
        keys = f"ключей {count}" if count else "ключ не найден"
        parts.append(f"{'запасной ' if i else ''}{cfg['имя']}, {cfg['модель']}: {keys}")
    text = "; ".join(parts) + " (сеть не проверялась)"
    main_keys = len(agent_core.executor_keys(chain[0]))
    if main_keys and len(chain) == 1 and main_keys == 1:
        return check_key(chain[0]["ключ"], f"{chain[0]['имя']}, {chain[0]['модель']}")
    return ("ok" if main_keys else "warn"), text  # без ключа основного работает только запасной


CHECKS = {
    "onec": check_onec,
    "docs": check_docs,
    "site": check_site,
    "ollama": check_ollama,
    "executor": check_executor,
    "deepseek": lambda: check_key("DEEPSEEK_API_KEY", "DeepSeek"),
    "gigachat": lambda: check_key("GIGACHAT_CREDENTIALS", "GigaChat"),
}


def check(item: dict) -> dict:
    """Статус одной системы из config.json: по полю check, без него прежний ручной status."""
    fn = CHECKS.get(item.get("check", ""))
    if fn is None:
        status, text = item.get("status", "off"), ""  # проверять нечего: описание уже на карточке
    else:
        try:
            status, text = fn()
        except Exception as exc:  # проверка не должна ронять приложение
            status, text = "bad", f"проверка не удалась: {exc}"
    return {"status": status, "text": text, "time": datetime.now().strftime("%H:%M:%S")}


def check_all(items: list[dict]) -> dict[int, dict]:
    return {i: check(item) for i, item in enumerate(items)}


def ollama_exe() -> str | None:
    found = shutil.which("ollama")
    if found:
        return found
    path = Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Ollama" / "ollama.exe"
    return str(path) if path.is_file() else None


def start_ollama() -> str:
    """Запустить «ollama serve» скрытым отдельным процессом; текст для строки состояния."""
    exe = ollama_exe()
    if exe is None:
        return "Ollama не найдена на этом компьютере"
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "DETACHED_PROCESS", 0)
    subprocess.Popen([exe, "serve"], creationflags=flags, stdin=subprocess.DEVNULL,
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True)
    return "Ollama запускается…"


class HealthMonitor(QObject):
    """Проверка при старте и раз в минуту в фоновом потоке; итог публикуется на шину (HEALTH)."""

    def __init__(self, bus, items: list[dict], interval_ms: int = INTERVAL_MS) -> None:
        super().__init__()
        self.bus, self.items = bus, items
        self.latest: dict[int, dict] = {}
        self._running = False
        self.timer = QTimer(self)
        self.timer.timeout.connect(self.run_now)
        self.timer.start(interval_ms)
        bus.subscribe(HEALTH, self._store)

    def _store(self, results: dict) -> None:
        self.latest = results
        self._running = False

    def run_now(self) -> None:
        if self._running:
            return
        self._running = True
        threading.Thread(target=lambda: self.bus.publish(HEALTH, check_all(self.items)),
                         name="health", daemon=True).start()
