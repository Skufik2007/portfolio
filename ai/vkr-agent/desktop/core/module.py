"""Контракт модуля. Новая функция приложения = новый пакет в desktop/modules с create_module()."""

from abc import ABC, abstractmethod
from collections.abc import Callable
from dataclasses import dataclass
from enum import Enum

from PySide6.QtWidgets import QWidget

from .context import AppContext


class Slot(Enum):
    ASSISTANT = "assistant"  # чат с агентом; компоновка решает, где он стоит
    PAGE = "page"            # рабочая страница: браузер, системы, журнал и т. п.


@dataclass(frozen=True)
class Command:
    """Команда для палитры (Ctrl+K)."""

    title: str
    run: Callable[[], None]
    hint: str = ""


class AppModule(ABC):
    id: str = ""
    title: str = ""
    icon: str = ""  # глиф Segoe Fluent Icons / MDL2
    slot: Slot = Slot.PAGE
    order: int = 100

    def setup(self, ctx: AppContext) -> None:
        """Вызывается до создания виджетов: здесь модуль подписывается на события и публикует сервисы."""
        self.ctx = ctx

    @abstractmethod
    def create_widget(self) -> QWidget:
        """Основной виджет модуля. Вызывается один раз."""

    def create_status_widget(self) -> QWidget | None:
        """Необязательный маленький виджет для строки состояния."""
        return None

    def commands(self) -> list[Command]:
        return []

    def shutdown(self) -> None:
        pass
