"""Шина событий. Модули не знают друг о друге и общаются только через темы.

publish() можно вызывать из любого потока: сигнал Qt доставит событие в главный поток,
поэтому настоящий агент сможет работать в отдельном потоке со своим циклом asyncio.
"""

from collections import defaultdict
from collections.abc import Callable
from typing import Any

from PySide6.QtCore import QObject, Signal


class Topics:
    AGENT_EVENT = "agent.event"            # событие агента (AgentEvent), рисует чат
    ACTION_RESOLVED = "agent.action"       # пользователь подтвердил или отменил запись
    BROWSER_OPEN = "browser.open"          # {"url": ..., "title": ...}
    SHOW_PAGE = "ui.show_page"             # id модуля-страницы
    STATUS = "ui.status"                   # строка для строки состояния
    REPORT_OPEN = "reports.open"           # аргументы run_query {"query", "parameters"}: открыть в «Отчётах»
    CHAT_DRAFT = "chat.draft"              # текст в поле ввода ассистента (без отправки)
    CHAT_INSERT = "chat.insert"            # вставить текст у курсора в поле ввода (Alt + клик по блоку сайта)
    VIEW = "ui.view"                       # что открыто: {"page": id страницы} или {"url": адрес вкладки браузера}


Handler = Callable[[Any], None]


class EventBus(QObject):
    _emitted = Signal(str, object)

    def __init__(self) -> None:
        super().__init__()
        self._handlers: dict[str, list[Handler]] = defaultdict(list)
        self._emitted.connect(self._dispatch)

    def subscribe(self, topic: str, handler: Handler) -> Callable[[], None]:
        self._handlers[topic].append(handler)
        return lambda: self._handlers[topic].remove(handler)

    def publish(self, topic: str, payload: Any = None) -> None:
        self._emitted.emit(topic, payload)

    def _dispatch(self, topic: str, payload: Any) -> None:
        for handler in list(self._handlers.get(topic, ())):
            handler(payload)
