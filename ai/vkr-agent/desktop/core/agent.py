"""Связь интерфейса с агентом.

Интерфейс видит агента только через AgentBackend и события на шине (Topics.AGENT_EVENT).
LiveAgent запускает ядро prototype/agent_core.py в отдельном потоке со своим циклом asyncio;
события ядра публикуются через EventBus, и сигнал Qt доставляет их в главный поток.
DemoAgent проигрывает заготовленные сценарии без сети и моделей (для показа и проверки интерфейса).
"""

import asyncio
import itertools
import json
import sys
import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from PySide6.QtCore import QTimer

from .events import EventBus, Topics

PROTOTYPE_DIR = Path(__file__).resolve().parents[2] / "prototype"


@dataclass
class AgentEvent:
    pass


@dataclass
class UserMessage(AgentEvent):
    text: str


@dataclass
class RouteEvent(AgentEvent):
    system: str          # "1c" | "bitrix" | "other"
    seconds: float


@dataclass
class ToolCallEvent(AgentEvent):
    system: str
    name: str
    args: dict[str, Any]
    summary: str = ""
    details: str = ""    # полный ответ инструмента


@dataclass
class ConfirmRequest(AgentEvent):
    action_id: str
    system: str
    tool: str
    args: dict[str, Any]
    verdict: str | None = None                          # решение проверяющего; None, если он отключён
    warnings: list[str] = field(default_factory=list)   # замечания проверяющего
    changes: list[dict] = field(default_factory=list)   # «было -> стало» из проверки по карте (если система её даёт)


@dataclass
class UsageEvent(AgentEvent):
    """Расход токенов одного вызова исполнителя: в журнал чата для замера (план_замер.md), чат его не рисует."""
    model: str
    total: int
    prompt: int = 0
    completion: int = 0
    cached: int | None = None
    step: int | None = None  # номер шага исполнителя в запросе
    request_total: int | None = None  # токенов за запрос с этим шагом
    chars: int | None = None  # символов отправлено (сообщения и схемы инструментов)


@dataclass
class AnswerEvent(AgentEvent):
    text: str


@dataclass
class ErrorEvent(AgentEvent):
    text: str


@dataclass
class InfoEvent(AgentEvent):
    """Служебное сообщение ядра (подключение, переключение ключа, лимит токенов): строка состояния и журнал чата,
    в ленту чата не выводится."""
    text: str


@dataclass
class BusyEvent(AgentEvent):
    busy: bool
    label: str = ""


SYSTEM_TITLES = {"1c": "1С", "bitrix": "Битрикс24", "docs": "Документы", "web": "Сайт", "site": "Сайт (файлы)",
                 "other": "вне систем"}
TOOL_TITLES = {"create_work_order": "Создать заказ-наряд", "create_part": "Добавить запчасть в справочник",
               "create_parts_receipt": "Оприходовать запчасти (поступление)",
               "create_object": "Создать объект в 1С", "update_object": "Изменить объект в 1С",
               "set_work_order_status": "Сменить статус заказ-наряда",
               "set_service_price": "Изменить цену услуги",
               "docs_act": "Действие с файлом Excel или Word", "docs_export_table": "Выгрузить таблицу в Excel",
               "web_act": "Действие на сайте (админка)", "site_act": "Изменить файлы сайта",
               "site_undo": "Отменить правку сайта (кнопкой)"}
ARG_TITLES = {"client": "клиент", "car": "автомобиль", "services": "услуги", "parts": "запчасти",
              "master": "мастер", "name": "клиент", "part": "запчасть", "service": "услуга",
              "article": "артикул", "price": "цена продажи, ₽", "unit": "ед. изм.", "supplier": "поставщик",
              "lines": "запчасти", "invoice": "накладная", "object": "объект", "key": "элемент",
              "fields": "реквизиты", "tables": "табличные части", "number": "заказ-наряд", "status": "новый статус",
              "action": "действие", "values": "значения", "title": "название", "columns": "столбцы", "rows": "строки"}


TOOL_ARG_TITLES = {"create_part": {"name": "наименование"},
                   "set_service_price": {"price": "новая цена, ₽", "date": "действует с"}}


def describe_args(args: dict[str, Any], tool: str = "") -> list[tuple[str, str]]:
    """Параметры действия в читаемом виде для карточки подтверждения и журнала."""
    titles = {**ARG_TITLES, **TOOL_ARG_TITLES.get(tool, {})}
    rows = []
    for key, value in args.items():
        if value in ("", [], None, {}):
            continue
        if isinstance(value, dict):
            if key == "tables":
                for name, table in value.items():
                    lines = ["; ".join(f"{k}: {v}" for k, v in r.items()) for r in table if isinstance(r, dict)]
                    rows.append((name, " | ".join(lines)))
                continue
            for k, v in value.items():
                rows.append((k, str(v)))
            continue
        if isinstance(value, list):
            items = []
            for item in value:
                if isinstance(item, dict) and "part" in item:
                    text = f"{item['part']} × {item.get('quantity', 1)}"
                    if item.get("cost") is not None:
                        text += f" по {item['cost']} ₽"
                    items.append(text)
                else:
                    items.append(str(item))
            text = ", ".join(items)
        else:
            text = str(value)
        rows.append((titles.get(key, key), text))
    return rows


def summarize_result(result: Any, limit: int = 110) -> str:
    """Короткая сводка ответа инструмента для строки в чате (полный ответ показывается в подсказке)."""
    if not isinstance(result, dict):
        text = str(result)
    elif "ошибка" in result:
        text = f"ошибка: {result['ошибка']}"
    else:
        parts = []
        for key, value in result.items():
            if isinstance(value, list):
                parts.append(f"{key}: {len(value)}")
            elif isinstance(value, dict):
                parts.append(f"{key}: {value['номер']}" if "номер" in value else key)
            else:
                parts.append(f"{key}: {value}")
        text = ", ".join(parts)
    return text if len(text) <= limit else text[: limit - 1] + "…"


STEP_TITLES = {
    "find_client": "Поиск клиента", "get_services": "Услуги и цены", "get_parts_stock": "Остатки на складе",
    "run_query": "Запрос к базе", "list_work_orders": "Список заказ-нарядов", "get_work_order": "Заказ-наряд",
    "list_debtors": "Список должников", "list_masters": "Список мастеров", "list_suppliers": "Список поставщиков",
    "check_write": "Проверка записи по карте", "describe_system": "Обзор системы",
    "search_system_map": "Поиск в карте системы", "describe_object": "Описание объекта", "read": "Чтение",
    "act": "Действие выполнено", "export_table": "Таблица выгружена в Excel",
    "create_work_order": "Заказ-наряд создан", "create_part": "Запчасть добавлена в справочник",
    "create_parts_receipt": "Поступление запчастей оформлено", "create_object": "Объект создан в 1С",
    "update_object": "Объект изменён в 1С", "set_work_order_status": "Статус заказ-наряда изменён",
    "set_service_price": "Цена услуги изменена",
    "remember": "Запомнено на будущее", "experience": "Учтён опыт прошлых запросов",
}
STEP_ARG = {"find_client": "name", "get_services": "query", "get_parts_stock": "part", "get_work_order": "number",
            "search_system_map": "query", "describe_object": "name", "read": "object", "act": "object",
            "create_work_order": "client", "set_work_order_status": "number", "set_service_price": "service",
            "create_part": "name", "remember": "текст"}


def human_step(system: str, name: str, args: dict[str, Any], summary: str = "") -> tuple[str, bool]:
    """Шаг агента простыми словами для ленты чата: («Проверила склад: масло 5W-40», ошибка ли).
    Технические имя и параметры инструмента показываются отдельно, под «подробнее»."""
    prefix, _, rest = name.partition("_")
    base = rest if prefix in ("docs", "web", "site", "bitrix") and rest else name
    title = STEP_TITLES.get(base) or TOOL_TITLES.get(name) or f"Обращение: {base}"
    key = STEP_ARG.get(base)
    value = args.get(key) if key else None
    if base == "act" and args.get("action"):
        value = " · ".join(str(v) for v in (args.get("action"), args.get("object")) if v)
    if base == "read" and args.get("fields"):
        value = f"{args.get('object', '')}: {', '.join(map(str, args['fields']))}"
    text = f"{title}: {value}" if value not in (None, "", [], {}) else title
    failed = summary.startswith("ошибка")
    if failed:
        text += f" ({summary})"
    return text, failed


def route_step(system: str, seconds: float) -> str:
    """Первый шаг: куда ушёл запрос."""
    if system == "other":
        return f"Запрос вне подключённых систем · {seconds:.1f} с"
    return f"Запрос к системе «{SYSTEM_TITLES.get(system, system)}» · {seconds:.1f} с"


def view_connection(url: str) -> tuple[str, str] | None:
    """Подключение по адресу вкладки браузера: (id, название) или None."""
    system = view_system("browser", url)
    if system is None:
        return None
    try:
        import connections

        conn = next((c for c in connections.connections() if c["id"] == system), None)
    except (OSError, ValueError, KeyError):
        conn = None
    return system, (conn or {}).get("название") or SYSTEM_TITLES.get(system, system)


PAGE_SYSTEMS = {"documents": "docs", "reports": "1c"}


def view_system(page: str, url: str) -> str | None:
    """Система по открытой странице приложения: во «Браузере» по адресу вкладки (поля «адрес» и «просмотр»
    подключений в реестре), «Документы» -> docs, «Отчёты» -> 1c; иначе None (маршрутизатор решает сам)."""
    if page == "browser":
        if not url.startswith(("http://", "https://")):
            return None
        if str(PROTOTYPE_DIR) not in sys.path:
            sys.path.insert(0, str(PROTOTYPE_DIR))
        try:
            import connections

            for conn in connections.connections():
                if not connections.is_connected(conn["id"]):
                    continue
                for key in ("адрес", "просмотр"):
                    base = (conn.get(key) or "").rstrip("/")
                    if base.startswith("http") and (url == base or url.startswith(base + "/")):
                        return conn["id"]
        except (OSError, ValueError, KeyError):
            return None
        return None
    return PAGE_SYSTEMS.get(page)


class AgentBackend(ABC):
    def __init__(self, bus: EventBus) -> None:
        self.bus = bus

    def emit(self, event: AgentEvent) -> None:
        self.bus.publish(Topics.AGENT_EVENT, event)

    @abstractmethod
    def send(self, text: str) -> None:
        """Принять сообщение пользователя. Ответ приходит событиями."""

    @abstractmethod
    def resolve(self, action_id: str, approved: bool) -> None:
        """Решение пользователя по ConfirmRequest."""

    def reset(self) -> None:
        """Начать новый диалог."""

    def shutdown(self) -> None:
        """Освободить ресурсы при выходе из приложения."""


class LiveAgent(AgentBackend):
    """Настоящий агент: ядро agent_core в фоновом потоке."""

    def __init__(self, bus: EventBus, use_router: bool) -> None:
        super().__init__(bus)
        if str(PROTOTYPE_DIR) not in sys.path:
            sys.path.insert(0, str(PROTOTYPE_DIR))
        from agent_core import AgentCore  # ядро и его зависимости лежат в prototype/

        self._ids = itertools.count(1)
        self._pending: dict[str, tuple[asyncio.Future, ConfirmRequest]] = {}
        self._loop = asyncio.new_event_loop()
        self._core = AgentCore(self._on_core_event, self._confirm, use_router=use_router)
        self._lock: asyncio.Lock | None = None
        self._started = False
        self._view: dict[str, str] = {"page": "", "url": ""}
        bus.subscribe(Topics.VIEW, self._on_view)
        self._thread = threading.Thread(target=self._run, name="agent", daemon=True)
        self._thread.start()

    # --- поток агента ---
    def _run(self) -> None:
        asyncio.set_event_loop(self._loop)
        self._lock = asyncio.Lock()
        self.emit(BusyEvent(True, "подключение…"))
        try:
            self._loop.run_until_complete(self._core.start())
            self._started = True
            self.bus.publish(Topics.STATUS, "Агент подключён")
        except Exception as exc:
            self.emit(ErrorEvent(f"Агент не запущен: {exc}"))
        self.emit(BusyEvent(False))
        self._loop.run_forever()

    def _on_core_event(self, kind: str, data: dict) -> None:
        if kind == "info":
            self.bus.publish(Topics.STATUS, data["text"])
            self.emit(InfoEvent(data["text"]))
        elif kind == "route":
            self.emit(RouteEvent(data["route"], data["seconds"]))
        elif kind == "tool":
            self.emit(ToolCallEvent(self._system_of(data["name"]), data["name"], data["args"], summarize_result(data["result"]),
                                    json.dumps(data["result"], ensure_ascii=False, indent=1)))
        elif kind == "review_start":
            self.emit(BusyEvent(True, "проверяющий оценивает…"))
        elif kind == "usage":
            self.emit(UsageEvent(data.get("модель", ""), data.get("всего", 0), data.get("запрос", 0),
                                 data.get("ответ", 0), data.get("из_кэша"), data.get("шаг"),
                                 data.get("за_запрос"), data.get("символов")))
        elif kind in ("answer", "note"):  # note: пояснение агента до карточки подтверждения (о скрипте)
            self.emit(AnswerEvent(data["text"]))
        elif kind == "error":
            self.emit(ErrorEvent(data["text"]))
        elif kind == "precheck":
            self._precheck = data
            if (data.get("result") or {}).get("предпросмотр"):
                # черновик правки сайта показан во вкладке: открыть «Браузер», чтобы человек видел его до решения
                self.bus.publish(Topics.SHOW_PAGE, "browser")

    @staticmethod
    def _system_of(name: str) -> str:
        """Система инструмента по имени: у 1С имена без префикса, у документов docs_…"""
        from agent_core import tool_system

        return tool_system(name)

    async def _confirm(self, name: str, args: dict, verdict: dict | None) -> bool:
        check = getattr(self, "_precheck", None)
        self._precheck = None
        changes = []
        if check and check.get("name") == name and check.get("args") == args:
            changes = [c for c in (check["result"].get("изменения") or []) if isinstance(c, dict) and "стало" in c]
        request = ConfirmRequest(
            action_id=str(next(self._ids)), system=self._system_of(name), tool=name, args=args,
            verdict=verdict["решение"] if verdict else None,
            warnings=verdict["замечания"] if verdict else [],
            changes=changes,
        )
        future = self._loop.create_future()
        self._pending[request.action_id] = (future, request)
        self.emit(BusyEvent(True, "ждёт подтверждения"))
        self.emit(request)
        approved = await future
        self.emit(BusyEvent(True, "думает…"))
        return approved

    async def _handle(self, text: str, context: str | None = None) -> None:
        async with self._lock:
            self.emit(BusyEvent(True, "думает…"))
            try:
                await self._core.handle(text, context)
            finally:
                self.emit(BusyEvent(False))

    # --- что открыто у пользователя на экране ---
    def _on_view(self, payload: dict) -> None:
        self._view.update({k: v for k, v in (payload or {}).items() if k in ("page", "url")})

    def context_system(self) -> str | None:
        """Система, открытая на экране: вкладка браузера с адресом подключения, «Документы» или «Отчёты» (1С)."""
        return view_system(self._view.get("page", ""), self._view.get("url", ""))

    # --- вызовы из интерфейса (главный поток) ---
    def send(self, text: str) -> None:
        self.emit(UserMessage(text))
        if not self._started:
            self.emit(ErrorEvent("Агент ещё не подключён или не запустился."))
            return
        asyncio.run_coroutine_threadsafe(self._handle(text, self.context_system()), self._loop)

    def resolve(self, action_id: str, approved: bool) -> None:
        item = self._pending.pop(action_id, None)
        if item is None:
            return
        future, request = item
        self.bus.publish(Topics.ACTION_RESOLVED, {"request": request, "approved": approved})
        self._loop.call_soon_threadsafe(lambda: future.done() or future.set_result(approved))

    def reset(self) -> None:
        self._loop.call_soon_threadsafe(self._core.reset)

    def shutdown(self) -> None:
        for future, _ in self._pending.values():
            self._loop.call_soon_threadsafe(lambda f=future: f.done() or f.set_result(False))
        if self._started:
            try:
                asyncio.run_coroutine_threadsafe(self._core.aclose(), self._loop).result(timeout=5)
            except Exception:
                pass
        self._loop.call_soon_threadsafe(self._loop.stop)
        self._thread.join(timeout=5)


class DemoAgent(AgentBackend):
    """Проигрывает сценарии на данных fake_1c, без сети и моделей."""

    STEP_MS = 450

    def __init__(self, bus: EventBus) -> None:
        super().__init__(bus)
        self._ids = itertools.count(1)
        self._pending: dict[str, ConfirmRequest] = {}
        QTimer.singleShot(0, lambda: bus.publish(Topics.STATUS, "Демо-режим: ответы заготовлены"))

    def _play(self, steps: list[AgentEvent]) -> None:
        self.emit(BusyEvent(True, "думает…"))
        for i, event in enumerate(steps, start=1):
            QTimer.singleShot(i * self.STEP_MS, lambda e=event: self.emit(e))
        QTimer.singleShot((len(steps) + 1) * self.STEP_MS, lambda: self.emit(BusyEvent(False)))

    def send(self, text: str) -> None:
        self.emit(UserMessage(text))
        q = text.lower()
        if "васильев" in q:
            action_id = str(next(self._ids))
            request = ConfirmRequest(
                action_id=action_id,
                system="1c",
                tool="create_work_order",
                args={"client": "Васильева", "car": "В555АВ71", "services": ["Замена масла в двигателе"],
                      "parts": [{"part": "Масло моторное 5W-40, 4 л", "quantity": 1},
                                {"part": "Фильтр масляный", "quantity": 1}]},
                verdict="с предупреждением",
                warnings=["У клиента долг 9 100 ₽ по заказ-нарядам 00000000005 и 00000000013."],
            )
            self._pending[action_id] = request
            self._play([
                RouteEvent("1c", 0.41),
                ToolCallEvent("1c", "find_client", {"name": "Васильева"},
                              "Васильева Елена Сергеевна, 1 автомобиль, долг 9 100 ₽"),
                ToolCallEvent("1c", "get_parts_stock", {"part": "масло 5W-40"},
                              "Масло моторное 5W-40, 4 л: 14 шт."),
                request,
            ])
        elif "колод" in q:
            self._play([
                RouteEvent("1c", 0.38),
                ToolCallEvent("1c", "get_parts_stock", {"part": "колодки передние"},
                              "Колодки тормозные передние: 3 шт."),
                AnswerEvent("На складе 3 комплекта передних тормозных колодок (BRK-PAD-F), цена 2 400 ₽."),
            ])
        elif "выручк" in q:
            query = ("ВЫБРАТЬ П.Мастер КАК Мастер, СУММА(П.СуммаОборот) КАК Выручка "
                     "ИЗ РегистрНакопления.Продажи.Обороты(&Начало, &Конец) КАК П "
                     "СГРУППИРОВАТЬ ПО П.Мастер УПОРЯДОЧИТЬ ПО Выручка УБЫВ")
            self._play([
                RouteEvent("1c", 0.40),
                ToolCallEvent("1c", "run_query", {"query": query,
                                                  "parameters": {"Начало": "2026-08-01", "Конец": "2026-11-30"}},
                              "колонки: 2, строки: 2, всего_строк: 2"),
                AnswerEvent("Выручка за август–ноябрь: Сидоров А. Н. 13 650 ₽, Климов Д. Ю. 3 900 ₽."),
            ])
        elif any(w in q for w in ("сделк", "задач", "битрикс")):
            self._play([
                RouteEvent("bitrix", 0.36),
                AnswerEvent("Запрос относится к Битрикс24. Эта система пока не подключена к прототипу."),
            ])
        else:
            self._play([
                RouteEvent("other", 0.35),
                AnswerEvent("Демо-режим: настоящий агент не подключён. Попробуйте примеры над полем ввода."),
            ])

    def resolve(self, action_id: str, approved: bool) -> None:
        request = self._pending.pop(action_id, None)
        if request is None:
            return
        self.bus.publish(Topics.ACTION_RESOLVED, {"request": request, "approved": approved})
        if approved:
            text = "Заказ-наряд 00000000043 создан в 1С, статус «Открыт». Напомните клиенту о долге 9 100 ₽."
        else:
            text = "Действие отменено, данные в 1С не изменены."
        self._play([AnswerEvent(text)])


def create_agent(config: dict, bus: EventBus) -> AgentBackend:
    from .chat_log import ChatLog

    backend = config.get("backend", "demo")
    if backend == "live":
        agent: AgentBackend = LiveAgent(bus, use_router=bool(config.get("router", True)))
        agent.chat_log = ChatLog(bus, context=agent.context_system)
        return agent
    if backend == "demo":
        agent = DemoAgent(bus)
        agent.chat_log = ChatLog(bus)
        return agent
    raise ValueError(f"Неизвестный бэкенд агента: {backend}")
