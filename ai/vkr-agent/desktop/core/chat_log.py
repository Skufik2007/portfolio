"""Журнал чата: события агента и решения человека построчно в JSON (файл на каждый день).

Пишется только на этом компьютере: desktop/logs/chat_ГГГГ-ММ-ДД.jsonl (каталог можно задать переменной
окружения CHAT_LOG_DIR). Каждая строка: время, вид события и его поля. Служебные события «занят/свободен»
не пишутся; полный ответ инструмента обрезается до DETAILS_LIMIT символов.
"""

from __future__ import annotations

import json
import os
import threading
from collections.abc import Callable
from dataclasses import asdict, is_dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

from .events import EventBus, Topics

DEFAULT_DIR = Path(__file__).resolve().parents[1] / "logs"
DETAILS_LIMIT = 4000

KINDS = {"UserMessage": "запрос", "RouteEvent": "маршрут", "ToolCallEvent": "инструмент",
         "ConfirmRequest": "подтверждение", "AnswerEvent": "ответ", "ErrorEvent": "ошибка",
         "UsageEvent": "токены", "InfoEvent": "служебное"}


def log_dir() -> Path:
    return Path(os.environ.get("CHAT_LOG_DIR") or DEFAULT_DIR)


class ChatLog:
    """Слушает шину и дописывает строки в журнал. context() возвращает систему, открытую на экране."""

    def __init__(self, bus: EventBus, context: Callable[[], str | None] | None = None,
                 directory: Path | None = None) -> None:
        self.directory = Path(directory) if directory else log_dir()
        self._context = context
        self._lock = threading.Lock()
        bus.subscribe(Topics.AGENT_EVENT, self._on_event)
        bus.subscribe(Topics.ACTION_RESOLVED, self._on_resolved)

    def path(self, now: datetime | None = None) -> Path:
        return self.directory / f"chat_{(now or datetime.now()):%Y-%m-%d}.jsonl"

    def write(self, kind: str, data: dict[str, Any]) -> None:
        now = datetime.now()
        record = {"время": now.isoformat(timespec="seconds"), "событие": kind, **data}
        line = json.dumps(record, ensure_ascii=False, default=str)
        try:
            with self._lock:
                self.directory.mkdir(parents=True, exist_ok=True)
                with self.path(now).open("a", encoding="utf-8") as file:
                    file.write(line + "\n")
        except OSError:
            pass  # журнал не должен мешать работе чата

    def _on_event(self, event: Any) -> None:
        name = type(event).__name__
        kind = KINDS.get(name)
        if kind is None or not is_dataclass(event):
            return
        data = asdict(event)
        if name == "UserMessage" and self._context is not None:
            try:
                data["открыто"] = self._context()
            except Exception:
                data["открыто"] = None
        if name == "ToolCallEvent" and len(data.get("details") or "") > DETAILS_LIMIT:
            data["details"] = data["details"][:DETAILS_LIMIT] + "…"
        self.write(kind, data)

    def _on_resolved(self, payload: dict) -> None:
        request = (payload or {}).get("request")
        self.write("решение", {"action_id": getattr(request, "action_id", None),
                               "tool": getattr(request, "tool", None),
                               "выполнить": bool((payload or {}).get("approved"))})
