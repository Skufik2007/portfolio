"""MCP-сервер документов: файлы Excel и Word рабочей папки на общей основе подключения (connector_base).

Карту строит разведчик docs_scout по структуре файлов. Карта пересобирается сама, если в папке
появились, исчезли или изменились файлы; что изменилось, видно в describe_system (поле «карта»).
Чтение и действия идут через общие инструменты read и act, выгрузка таблицы в новый файл через
export_table. Исходные файлы не меняются: результаты сохраняются в подпапку «Результаты».

Папка задаётся в реестре подключений (connections.json, поле «папка») или переменной DOCS_FOLDER.
"""

import os
import sys
from pathlib import Path
from typing import Annotated, Any

from mcp.server.mcpserver import MCPServer
from pydantic import Field

import connections
import connector_base
import docs_scout
import docs_word
import map_format

HERE = Path(__file__).resolve().parent
_CONN = connections.get("docs") or {}
FOLDER = Path(os.environ.get("DOCS_FOLDER") or HERE / (_CONN.get("папка") or "data/docs")).resolve()
MAP_PATH = Path(os.environ.get("DOCS_MAP") or HERE / (_CONN.get("карта") or "data/docs_map.json"))

server = MCPServer(
    name="docs",
    title="Документы Excel и Word (рабочая папка)",
    instructions="Файлы Excel и Word рабочей папки: таблицы, шаблоны документов, регламенты. "
    "Исходные файлы не меняются, результаты сохраняются новыми файлами в папку «Результаты».",
)


class DocsConnector(connector_base.Connector):
    id = "docs"
    kind = "docs"
    title = "Документы Excel и Word"
    tool_docs = {
        "describe_system": "Обзор рабочей папки документов: какие есть файлы Excel (листы и столбцы) и Word "
                           "(шаблоны с полями, регламенты), что изменилось с прошлого раза.",
        "search_system_map": "Поиск файлов, листов и шаблонов рабочей папки по смыслу запроса.",
        "search_system_map.query": "Слова о том, что нужно найти, например 'прайс поставщика' или 'акт'",
        "describe_object": "Карточка файла или листа: столбцы и их типы, ключевой столбец, поля шаблона Word "
                           "и строки его таблиц, доступные действия.",
        "describe_object.name": "Имя из карты: 'Файл.xlsx/Лист' или 'Файл.docx', либо часть названия",
        "read": "Прочитать строки листа Excel (с отбором по столбцам) или текст и таблицы документа Word. "
                "Столбцы с персональными данными не выдаются, телефоны и e-mail в тексте скрыты.",
        "read.object": "Лист 'Файл.xlsx/Лист' или документ 'Файл.docx' из карты",
        "read.filter": "Отбор строк листа: столбец -> значение (точное совпадение без учёта регистра)",
        "read.fields": "Какие столбцы вернуть; пусто - все, кроме персональных данных",
        "act": "Действие с файлом из карты: «добавить строки» и «изменить строку» на листе Excel, "
               "«заполнить шаблон» и «изменить документ» Word (номера блоков берутся из read документа). Результат сохраняется новым файлом в папку «Результаты», исходный "
               "не меняется. Меняет данные: перед выполнением система спросит подтверждение у пользователя.",
        "act.object": "Лист 'Файл.xlsx/Лист' или документ 'Файл.docx' из карты",
        "act.action": "Имя действия из карточки: 'добавить строки', 'изменить строку', 'заполнить шаблон', "
                      "'изменить документ'",
        "act.values": ("Для «добавить строки»: {\"строки\": [{столбец: значение}, ...]}. Для «изменить строку»: "
                       "ключевой столбец и новые значения, например {\"Артикул\": \"OIL-5W40-4\", \"Цена, руб.\": 1900}. "
                       "Для «заполнить шаблон»: все поля шаблона и строки таблиц, например {\"номер\": \"31\", "
                       "\"Таблица 1\": [{\"наименование\": \"Развал-схождение\", \"количество\": 1, ...}]}. "
                       "Для «изменить документ»: {\"правки\": [...]}, номера блоков из read документа: "
                       "{\"заменить\": \"фрагмент\", \"на\": \"новый\"}, {\"блок\": \"p-12\", \"текст\": \"...\"}, "
                       "{\"блок\": \"t-1:r3c2\", \"текст\": \"...\"}, {\"после\": \"p-12\", \"текст\": \"...\"}, "
                       "{\"удалить\": \"p-12\"}, {\"таблица\": \"t-1\", \"строка\": [\"...\", ...]}; "
                       "следующая правка того же документа поверх прошлой: \"из_результата\": true"),
    }

    def __init__(self, folder: Path = FOLDER, map_path: Path = MAP_PATH) -> None:
        super().__init__()
        self.folder, self.map_path = folder, map_path
        self._docs_map = docs_scout.MapCache(folder, map_path, self.id, self.title)
        self._seen: dict | None = None

    @property
    def _last_changes(self) -> dict:
        return self._docs_map.last_changes

    def raw_map(self) -> dict:
        """Карта папки; пересобирается, если файлы изменились (сравнение по времени и размеру)."""
        data = self._docs_map.get()
        if data is not self._seen:
            self._seen = data
            if any(self._last_changes.values()):
                print(f"[docs] структура файлов изменилась, карта пересобрана: {self._last_changes}", file=sys.stderr)
        return data

    def freshness(self) -> dict:
        data = self.raw_map()
        result: dict[str, Any] = {"карта_построена": data["система"]["построена"], "актуальна": True,
                                  "папка": str(self.folder),
                                  "проверка": "карта пересобирается сама при изменении файлов"}
        if any(self._last_changes.values()):
            result["последние_изменения"] = self._last_changes
        if data.get("ошибки_чтения"):
            result["не_прочитаны"] = data["ошибки_чтения"]
        return result

    def _obj(self, full: str) -> dict:
        return self.map()["объекты"][full]

    def read(self, object_name: str, filter: dict | None = None, fields: list[str] | None = None,
             limit: int = 200) -> dict:
        full = map_format.resolve(self.map(), object_name)
        if full is not None and self._obj(full)["вид"] in ("документ Word", "шаблон Word"):
            if filter or fields:
                return {"ошибка": "У документа Word нет столбцов: читается весь текст, отбор не нужен"}
            return docs_scout.read_document(self.folder, self._obj(full))
        return super().read(object_name, filter, fields, limit)

    def read_rows(self, object_name: str, filter: dict, fields: list[str], limit: int) -> dict:
        return docs_scout.read_sheet(self.folder, self._obj(object_name), filter, fields, limit)

    def run_action(self, object_name: str, action: dict, values: dict, dry_run: bool = False) -> dict:
        obj = self._obj(object_name)
        op = action["как"]["операция"]
        try:
            if op == "append":
                return docs_scout.append_rows(self.folder, obj, values, dry_run)
            if op == "update":
                return docs_scout.update_row(self.folder, obj, values, dry_run)
            if op == "fill":
                return docs_scout.fill_template(self.folder, obj, values, dry_run)
            if op == "edit":
                return docs_word.edit_document(self.folder, obj, values, dry_run)
        except docs_scout.DocsError as exc:  # в том числе docs_word.WordError
            return {"ошибка": str(exc)}
        return {"ошибка": f"Операция {op} не поддерживается"}


CONNECTOR = DocsConnector()
connector_base.register(server, CONNECTOR)

Cell = str | float | int | bool | None


@server.tool(annotations=connector_base.WRITE)
def export_table(
    title: Annotated[str, Field(description="Название таблицы, станет именем файла и листа, например 'Должники на 22.11.2026'")],
    columns: Annotated[list[str], Field(description="Заголовки столбцов")],
    rows: Annotated[list[list[Cell]], Field(description="Строки: списки значений в порядке столбцов")],
) -> dict:
    """Выгрузить таблицу в новый файл Excel в папку «Результаты» (например, данные из 1С: должники, остатки,
    выручка). Данные сначала получи инструментами системы-источника. Столбцы с персональными данными
    (телефон, e-mail, ИНН, VIN) не выгружаются. Меняет данные: перед выполнением система спросит подтверждение."""
    try:
        return docs_scout.export_table(CONNECTOR.folder, title, columns, rows)
    except docs_scout.DocsError as exc:
        return {"ошибка": str(exc)}


@server.tool(annotations=connector_base.READ)
def check_write(
    tool: Annotated[str, Field(description="Имя инструмента записи")],
    args: Annotated[dict, Field(description="Аргументы, с которыми его собираются вызвать")],
) -> dict:
    """Служебный: проверка записи без изменения файлов. Вызывается ядром агента до проверяющего и подтверждения."""
    try:
        if tool == "act":
            return CONNECTOR.act(args.get("object", ""), args.get("action", ""), args.get("values") or {}, dry_run=True)
        if tool == "export_table":
            return docs_scout.export_table(CONNECTOR.folder, args.get("title", ""), args.get("columns") or [],
                                           args.get("rows") or [], dry_run=True)
    except docs_scout.DocsError as exc:
        return {"ошибка": str(exc)}
    except (KeyError, TypeError, AttributeError) as exc:
        return {"ошибка": f"Некорректные аргументы: {exc}"}
    return {"проверка": "не требуется"}


if __name__ == "__main__":
    server.run()  # транспорт stdio
