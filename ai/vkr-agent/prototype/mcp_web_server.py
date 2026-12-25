"""MCP-сервер веба: сайт или админ-панель во вкладке встроенного браузера приложения (общая основа connector_base).

Карту строит разведчик web_scout (экраны, формы, таблицы, действия с риском). Сервер подключается к вкладке
приложения по CDP (web_cdp, отладочный порт только 127.0.0.1); вход в систему выполняет человек. Чтение и
действия идут через общие инструменты read и act (исполнитель web_actions):
- read читает таблицу экрана или поля карточки, ПД не выдаются;
- act выполняет только действия, разрешённые человеком в карте (web_scout.py --confirm), необратимые
  запрещены; вкладка остаётся в безопасном режиме и пропускает ровно один запрос записи этого действия.

Настройки: реестр подключений (connections.json, подключение «web»: адрес, cdp, карта) или переменные
WEB_BASE, WEB_CDP, WEB_MAP.
"""

import json
import os
from pathlib import Path
from typing import Annotated

from mcp.server.mcpserver import MCPServer
from pydantic import Field

import connections
import connector_base
import map_format
import web_actions
import web_cdp

HERE = Path(__file__).resolve().parent
_CONN = connections.get("web") or {}
BASE = os.environ.get("WEB_BASE") or _CONN.get("адрес") or "http://127.0.0.1:8765/"
ENDPOINT = os.environ.get("WEB_CDP") or _CONN.get("cdp") or web_cdp.DEFAULT_ENDPOINT
MAP_PATH = Path(os.environ.get("WEB_MAP") or HERE / (_CONN.get("карта") or "data/web_map.json"))

server = MCPServer(
    name="web",
    title=_CONN.get("название") or "Веб-система",
    instructions="Сайт или админ-панель во вкладке встроенного браузера приложения. Экраны, формы и действия "
    "описаны в карте системы; действия записи выполняются только после подтверждения пользователем.",
)


class WebConnector(connector_base.Connector):
    id = "web"
    kind = "web"
    title = _CONN.get("название") or "Веб-система"
    tool_docs = {
        "describe_system": "Обзор веб-системы по карте разведчика: экраны (списки, карточки, формы), "
                           "действия записи и их риск, когда построена карта.",
        "search_system_map": "Поиск экранов веб-системы по смыслу запроса (заявки, услуги, расписание, ...).",
        "search_system_map.query": "Слова о том, что нужно найти, например 'заявки' или 'цена услуги'",
        "describe_object": "Карточка экрана: поля форм с типами и ограничениями, столбцы таблиц, действия "
                           "с риском и пометкой, разрешены ли они агенту, переходы.",
        "describe_object.name": "Экран из карты: адрес вида '/admin/requests/{id}' или его название",
        "read": "Прочитать таблицу экрана (строки с отбором по столбцам) или поля карточки записи. Экран "
                "открывается во вкладке браузера приложения. Столбцы с персональными данными не выдаются.",
        "read.object": "Экран из карты, например '/admin/requests' или '/admin/requests/{id}'",
        "read.filter": ("Отбор: столбец таблицы -> значение (например {\"Статус\": \"Новая\"}); поле формы "
                        "отбора экрана -> значение (например {\"q\": \"Kia\"}); для карточки номер записи {\"id\": 3}"),
        "read.fields": "Какие столбцы вернуть; пусто - все, кроме персональных данных",
        "act": "Выполнить действие экрана из карты: заполнить его форму и нажать кнопку во вкладке браузера "
               "приложения. Доступны только действия, разрешённые человеком в карте; необратимые запрещены. "
               "Меняет данные: перед выполнением система спросит подтверждение у пользователя.",
        "act.object": "Экран из карты, на котором находится действие, например '/admin/requests/{id}'",
        "act.action": "Имя действия из карточки экрана (текст кнопки), например 'Подтвердить'",
        "act.values": ("Поля формы действия: имя поля -> значение (имена из карточки экрана); для экрана "
                       "с {id} номер записи в поле id, например {\"id\": 3, \"work_order\": \"43\"}"),
    }

    def __init__(self, base: str = BASE, endpoint: str = ENDPOINT, map_path: Path = MAP_PATH) -> None:
        super().__init__()
        self.base, self.endpoint, self.map_path = base, endpoint, map_path
        self._raw: dict | None = None
        self._stamp = None

    def raw_map(self) -> dict:
        if not self.map_path.exists():
            raise FileNotFoundError(f"Карта веб-системы не построена: запустите разведчик "
                                    f"(python prototype/web_scout.py {self.base})")
        stamp = self.map_path.stat().st_mtime_ns
        if stamp != self._stamp:
            self._raw, self._stamp = json.loads(self.map_path.read_text(encoding="utf-8")), stamp
        return self._raw

    def freshness(self) -> dict:
        data = self.raw_map()
        actions = [a for o in data["объекты"].values() for a in o["действия"] if a["вид"] != "чтение"]
        return {"карта_построена": data["система"]["построена"], "адрес": self.base,
                "действий_записи": len(actions), "разрешено_агенту": sum(bool(a.get("подтверждено")) for a in actions),
                "проверка": "структура сверяется повторным запуском разведчика"}

    def _page(self) -> web_cdp.Page:
        return web_cdp.Page.open(self.base, self.endpoint)

    def read(self, object_name: str, filter: dict | None = None, fields: list[str] | None = None,
             limit: int = 200) -> dict:
        full = map_format.resolve(self.map(), object_name)
        if full is None:
            return {"ошибка": f"Экран '{object_name}' не найден в карте системы"}
        try:
            with self._page() as page:
                return web_actions.read_screen(page, self.base, self.map()["объекты"][full], filter or {}, fields,
                                               min(limit, 200))
        except (web_cdp.CdpError, OSError) as exc:
            return {"ошибка": f"Нет связи с браузером приложения: {exc}"}

    def run_action(self, object_name: str, action: dict, values: dict, dry_run: bool = False) -> dict:
        obj = self.map()["объекты"][object_name]
        if dry_run:
            return web_actions.check(self.base, obj, action, values)
        try:
            with self._page() as page:
                return web_actions.perform(page, self.base, obj, action, values)
        except (web_cdp.CdpError, OSError) as exc:
            return {"ошибка": f"Нет связи с браузером приложения: {exc}"}


CONNECTOR = WebConnector()
connector_base.register(server, CONNECTOR)


@server.tool(annotations=connector_base.READ)
def check_write(
    tool: Annotated[str, Field(description="Имя инструмента записи")],
    args: Annotated[dict, Field(description="Аргументы, с которыми его собираются вызвать")],
) -> dict:
    """Служебный: проверка действия по карте без браузера. Вызывается ядром агента до проверяющего и подтверждения."""
    if tool != "act":
        return {"проверка": "не требуется"}
    try:
        return CONNECTOR.act(args.get("object", ""), args.get("action", ""), args.get("values") or {}, dry_run=True)
    except FileNotFoundError as exc:
        return {"ошибка": str(exc)}
    except (KeyError, TypeError, AttributeError) as exc:
        return {"ошибка": f"Некорректные аргументы: {exc}"}


if __name__ == "__main__":
    server.run()  # транспорт stdio
