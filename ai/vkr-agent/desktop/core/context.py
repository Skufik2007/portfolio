"""Контекст приложения: то, что модули получают при подключении."""

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .events import EventBus

CONFIG_PATH = Path(__file__).resolve().parent.parent / "config.json"


def load_config(path: Path = CONFIG_PATH) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


@dataclass
class AppContext:
    bus: EventBus
    config: dict[str, Any]
    services: dict[str, Any] = field(default_factory=dict)

    def provide(self, name: str, service: Any) -> None:
        """Модуль публикует сервис (например, «browser»), другие модули его находят по имени."""
        self.services[name] = service

    def service(self, name: str) -> Any | None:
        return self.services.get(name)

    def section(self, name: str) -> dict[str, Any]:
        return self.config.get(name, {})
