"""Общая основа MCP-сервера подключения: инструменты карты системы и общие чтение и действие.

Каждое подключение (1С, Битрикс24, веб, Excel, Word) описывается классом-наследником Connector:
откуда берётся карта, как проверяется её свежесть, как выполняются чтение и действия. Инструменты
регистрирует register(): describe_system, search_system_map, describe_object для всех подключений,
read и act для подключений без собственных навыков (generic_tools = True).

Тексты инструментов можно переопределить в подключении (tool_docs), чтобы агент видел описание
на языке своей системы: так MCP-сервер 1С сохраняет прежние описания без изменений.
"""

from collections.abc import Callable
from typing import Annotated, Any

from mcp.types import ToolAnnotations
from pydantic import Field

import map_format

READ = ToolAnnotations(read_only_hint=True, open_world_hint=False)
WRITE = ToolAnnotations(read_only_hint=False, destructive_hint=False, idempotent_hint=False, open_world_hint=False)

DEFAULT_DOCS = {
    "describe_system": "Обзор системы по её карте: какие в ней объекты (сущности, экраны, листы, разделы) "
                       "и для чего они, состояние и свежесть карты.",
    "search_system_map": "Поиск объектов системы по смыслу запроса в карте системы.",
    "search_system_map.query": "Слова о том, что нужно найти",
    "describe_object": "Карточка объекта из карты системы: поля и их типы, действия с уровнем риска, правила, связи.",
    "describe_object.name": "Имя объекта из карты или его синоним",
    "read": "Чтение данных объекта системы по карте: строки с выбранными полями и отбором. Поля с "
            "персональными данными не выдаются.",
    "read.object": "Имя объекта из карты (describe_object)",
    "read.filter": "Отбор: имя поля -> значение; пусто - без отбора",
    "read.fields": "Какие поля вернуть; пусто - все, кроме персональных данных",
    "act": "Выполнить действие объекта из карты (создание, изменение и т. п.). Доступны только действия, "
           "подтверждённые человеком или описанные в коде подключения. Меняет данные: перед выполнением "
           "система спросит подтверждение у пользователя.",
    "act.object": "Имя объекта из карты",
    "act.action": "Имя или вид действия из карточки объекта",
    "act.values": "Значения полей: имя поля -> значение",
}


class Connector:
    """Подключение к одной системе. Наследник задаёт raw_map(), при необходимости to_v2(), freshness(),
    warning() и для общих инструментов read_rows() и run_action()."""

    id = ""
    kind = ""
    title = ""
    generic_tools = True
    tool_docs: dict[str, str] = {}

    def __init__(self) -> None:
        self._cache: dict[str, Any] = {}

    # --- карта
    def raw_map(self) -> dict:
        """Карта в формате хранения подключения (для новых подключений сразу версия 2)."""
        raise NotImplementedError

    def to_v2(self, raw: dict) -> dict:
        return raw

    def map(self) -> dict:
        """Карта в формате версии 2; пересчитывается, если карта пересобрана."""
        raw = self.raw_map()
        stamp = (id(raw), raw.get("построена") or (raw.get("система") or {}).get("построена"))
        if self._cache.get("stamp") != stamp:
            self._cache.update(stamp=stamp, v2=self.to_v2(raw))
        return self._cache["v2"]

    def doc(self, key: str) -> str:
        return self.tool_docs.get(key) or DEFAULT_DOCS[key]

    # --- ответы инструментов карты (наследник может вернуть свой текст)
    def overview(self) -> str:
        return map_format.overview(self.map())

    def search(self, query: str) -> list[dict]:
        data = self.map()
        return [{"объект": name, "синоним": data["объекты"][name].get("синоним", ""),
                 "назначение": (data["объекты"][name].get("описание") or {}).get("назначение", "")}
                for name, _ in map_format.search(data, query)]

    def resolve(self, name: str) -> str | None:
        return map_format.resolve(self.map(), name)

    def card(self, full: str) -> str:
        text = map_format.object_card(self.map(), full)
        mem = self.experience()
        if mem is None:
            return text
        import experience

        return text + experience.card_section(mem, full)

    def experience(self):
        """Память опыта подключения (experience.Memory) или None; наследник задаёт путь карты."""
        return None

    def freshness(self) -> dict:
        return {"актуальна": True, "проверка": "не поддерживается подключением"}

    def warning(self) -> dict:
        return {}

    # --- общие чтение и действие
    def read_rows(self, object_name: str, filter: dict, fields: list[str], limit: int) -> dict:
        return {"ошибка": f"Чтение через общий инструмент для подключения {self.id} не реализовано"}

    def run_action(self, object_name: str, action: dict, values: dict, dry_run: bool = False) -> dict:
        return {"ошибка": f"Действия через общий инструмент для подключения {self.id} не реализованы"}

    def read(self, object_name: str, filter: dict | None = None, fields: list[str] | None = None,
             limit: int = 200) -> dict:
        data = self.map()
        full = map_format.resolve(data, object_name)
        if full is None:
            return {"ошибка": f"Объект '{object_name}' не найден в карте системы"}
        obj = data["объекты"][full]
        known = {f["имя"]: f for f in obj.get("поля", [])}
        asked = list(fields or [f for f, d in known.items() if not d.get("пд")])
        unknown = [f for f in [*asked, *(filter or {})] if f not in known]
        if unknown:
            return {"ошибка": f"У объекта {full} нет полей: {', '.join(unknown)}", "поля": list(known)}
        pd = [f for f in [*asked, *(filter or {})] if known[f].get("пд")]
        if pd:
            return {"ошибка": f"Поля с персональными данными не выдаются: {', '.join(pd)}"}
        return self.read_rows(full, dict(filter or {}), asked, min(limit, 200))

    def act(self, object_name: str, action: str, values: dict | None = None, dry_run: bool = False) -> dict:
        found = map_format.find_action(self.map(), object_name, action)
        if isinstance(found, dict):
            return found
        full, act = found
        if act["вид"] == "чтение":
            return {"ошибка": f"«{act['имя']}» это чтение: используйте read"}
        if not act.get("подтверждено"):
            return {"ошибка": f"Действие «{act['имя']}» объекта {full} ещё не подтверждено человеком в карте системы"}
        if act["риск"] == "необратимо":
            return {"ошибка": f"Необратимое действие «{act['имя']}» агенту запрещено: выполните его вручную"}
        fields = {f["имя"]: f for f in self.map()["объекты"][full].get("поля", [])}
        pd = [k for k in (values or {}) if fields.get(k, {}).get("пд")]
        if pd:
            return {"ошибка": f"Поля с персональными данными через агента не записываются: {', '.join(pd)}"}
        return self.run_action(full, act, dict(values or {}), dry_run=dry_run)


def _map_call(fn: Callable[[], dict]) -> dict:
    try:
        return fn()
    except FileNotFoundError as exc:  # карта ещё не построена
        return {"ошибка": str(exc)}


def register(server: Any, conn: Connector, guard: Callable = lambda fn: fn, *, generic: bool | None = None) -> None:
    """Регистрирует на MCP-сервере инструменты карты, а для подключений без навыков и read/act.
    guard оборачивает каждый инструмент (проверка прав роли), до регистрации."""

    def tool(fn: Callable, doc_key: str, annotations: ToolAnnotations = READ) -> None:
        fn.__doc__ = conn.doc(doc_key)
        server.tool(annotations=annotations)(guard(fn))

    def describe_system() -> dict:
        return _map_call(lambda: {"обзор": conn.overview(), "карта": conn.freshness()})

    def search_system_map(
        query: Annotated[str, Field(description=conn.doc("search_system_map.query"))],
    ) -> dict:
        return _map_call(lambda: {**conn.warning(), "найдено": conn.search(query)})

    def describe_object(
        name: Annotated[str, Field(description=conn.doc("describe_object.name"))],
    ) -> dict:
        def run() -> dict:
            full = conn.resolve(name)
            if full is None:
                return {"ошибка": f"Объект '{name}' не найден в карте системы"}
            return {"объект": full, "карточка": conn.card(full), **conn.warning()}

        return _map_call(run)

    tool(describe_system, "describe_system")
    tool(search_system_map, "search_system_map")
    tool(describe_object, "describe_object")

    if not (conn.generic_tools if generic is None else generic):
        return

    def read(
        object: Annotated[str, Field(description=conn.doc("read.object"))],
        filter: Annotated[dict[str, str | float | int | bool] | None, Field(description=conn.doc("read.filter"))] = None,
        fields: Annotated[list[str] | None, Field(description=conn.doc("read.fields"))] = None,
    ) -> dict:
        return _map_call(lambda: conn.read(object, filter, fields))

    def act(
        object: Annotated[str, Field(description=conn.doc("act.object"))],
        action: Annotated[str, Field(description=conn.doc("act.action"))],
        values: Annotated[dict[str, Any] | None, Field(description=conn.doc("act.values"))] = None,
    ) -> dict:
        return _map_call(lambda: conn.act(object, action, values))

    tool(read, "read")
    tool(act, "act", WRITE)
