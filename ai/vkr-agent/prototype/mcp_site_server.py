"""MCP-сервер сайта без админ-панели: папка со статическими файлами (HTML и CSS) на общей основе подключения.

Карту строит разведчик site_files по структуре файлов, она пересобирается сама при изменении папки.
Чтение и правки идут через общие read и act; act меняет только указанные блоки страницы или переменные
стилей, копия файла до правки сохраняется в .history, «откатить последнее изменение» её возвращает.

Подключение «site» в реестре (connections.json): поля «папка», «карта», «просмотр»; переменные
SITE_FOLDER и SITE_MAP переопределяют реестр.
"""

import os
from pathlib import Path
from typing import Annotated

from mcp.server.mcpserver import MCPServer
from pydantic import Field

import connections
import connector_base
import map_format
import site_files

HERE = Path(__file__).resolve().parent
_CONN = connections.get("site") or {}
FOLDER = Path(os.environ.get("SITE_FOLDER") or HERE / (_CONN.get("папка") or "data/site_demo")).resolve()
MAP_PATH = Path(os.environ.get("SITE_MAP") or HERE / (_CONN.get("карта") or "data/site_map.json"))
PREVIEW = _CONN.get("просмотр") or ""


def full_access() -> bool:
    """Полный доступ включает человек (поле «полный_доступ» подключения); реестр читается при каждом вызове."""
    try:
        return bool((connections.get("site") or {}).get("полный_доступ"))
    except (OSError, ValueError):
        return False

server = MCPServer(
    name="site",
    title="Сайт (папка с файлами)",
    instructions="Сайт без админ-панели: страницы HTML и стили CSS в папке. Место находит find по тексту; "
    "каждая правка проходит проверку разницы (без полного доступа меняется только текст и значения стилей), "
    "копия до правки сохраняется, последнее изменение можно откатить.",
)


class SiteConnector(connector_base.Connector):
    id = "site"
    kind = "site_files"
    title = "Сайт (папка с файлами)"
    tool_docs = {
        "describe_system": "Обзор сайта по карте: страницы (блоки: заголовки, абзацы, списки, ссылки, картинки, "
                           "контейнеры) и файлы стилей (переменные цветов и размеров).",
        "search_system_map": "Поиск страниц и файлов стилей сайта по смыслу запроса.",
        "search_system_map.query": "Слова о том, что нужно найти, например 'главная страница' или 'цвета'",
        "describe_object": "Карточка страницы или файла стилей: блоки с видом и местом на странице (номер блока "
                           "нужен для правки), переменные стилей, действия и правила.",
        "describe_object.name": "Файл из карты, например 'index.html' или 'style.css'",
        "read": "Прочитать текущее содержимое страницы по блокам (номер блока, вид, где стоит, текст) или "
                "значения переменных стилей. Телефоны и e-mail в тексте скрыты.",
        "read.object": "Файл из карты: 'index.html' или 'style.css'",
        "read.filter": "Не используется: оставьте пустым",
        "read.fields": "Номера блоков (например ['h1-1', 'ul-1']) или имена переменных; пусто - все. "
                       "['весь файл'] - текст файла целиком (телефоны и e-mail скрыты)",
        "act": "Изменить сайт: действия страницы «изменить блоки», «добавить раздел», «скрыть блоки», «показать "
               "блоки», «заменить фрагмент», «откатить последнее изменение»; действия файла стилей «изменить "
               "стили», «назначить переменную элементу», «заменить фрагмент» и «откатить последнее изменение». Меняет файлы сайта: перед выполнением пользователь видит черновик во "
               "вкладке сайта и подтверждает его.",
        "act.object": "Файл из карты: 'index.html' или 'style.css'",
        "act.action": "Имя действия из карточки, например 'изменить блоки'",
        "act.values": ("«изменить блоки»: номер блока -> новое значение: текст для заголовка или абзаца, список "
                       "строк для списка, {\"текст\": ..., \"адрес\": ...} для ссылки, {\"подпись\": ..., "
                       "\"файл\": ...} для картинки, например {\"h1-1\": \"Зимний сервис\", \"ul-1\": [\"Шиномонтаж\"]}. "
                       "«добавить раздел»: {\"заголовок\": ..., \"текст\": ..., \"картинки\": 3 (число заглушек) или "
                       "[{\"подпись\": ..., \"файл\": \"имеющийся.jpg\"}], \"после\": \"#about\"}. "
                       "«скрыть блоки»/«показать блоки»: {\"блоки\": [\"#promo\"]}. «изменить стили»: переменная -> "
                       "значение, цвет в виде #rrggbb, например {\"--accent\": \"#7d1f35\"}; новое имя создаёт "
                       "переменную. «назначить переменную элементу»: {\"селектор\": \".hero\", \"свойство\": "
                       "\"background\", \"переменная\": \"--hero-bg\", \"значение\": \"#cc2222\"} (значение только "
                       "для новой переменной): так меняется цвет одного элемента, остальные не трогаются. Откат: {}. "
                       "Объект 'папка сайта': «вернуть резервную копию» {\"копия\": \"последняя\"}; «несколько "
                       "правок» {\"правки\": [{\"объект\": ..., \"действие\": ..., \"значения\": {...}}, ...]}: "
                       "все действия задачи одним вызовом и одним подтверждением. «заменить фрагмент» "
                       "{\"найти\": точный HTML из site_find, \"заменить\": новый}: без полного доступа меняется "
                       "только текст (теги и атрибуты те же), в стилях только значения. Только в режиме полного "
                       "доступа (если действие есть в карточке): «записать файл целиком» {\"содержимое\": ...}, "
                       "у 'папка сайта' «создать файл» {\"файл\": \"about.html\", \"содержимое\": ...} и "
                       "«удалить файл» {\"файл\": ...}"),
    }

    def __init__(self, folder: Path = FOLDER, map_path: Path = MAP_PATH, preview: str = PREVIEW) -> None:
        super().__init__()
        self.folder = folder
        self.map_path = map_path
        self.cache = site_files.MapCache(folder, map_path, self.id, self.title, preview, full=full_access)

    def raw_map(self) -> dict:
        return self.cache.get()

    def experience(self):
        """Опыт рядом с картой: тот же файл, что у ядра (experience.path_for по полю «карта» реестра)."""
        import experience

        return experience.Memory({"id": self.id, "тип": self.kind, "папка": str(self.folder),
                                  "карта": str(self.map_path)})

    def freshness(self) -> dict:
        data = self.raw_map()
        last = site_files.last_change(self.folder)
        return {"карта_построена": data["система"]["построена"], "актуальна": True, "папка": str(self.folder),
                "проверка": "карта пересобирается сама при изменении файлов",
                **({"просмотр": data["система"]["просмотр"]} if data["система"].get("просмотр") else {}),
                **({"последнее_изменение": {k: last[k] for k in ("время", "файл", "действие") if k in last}}
                   if last else {})}

    def read(self, object_name: str, filter: dict | None = None, fields: list[str] | None = None,
             limit: int = 200) -> dict:
        full = map_format.resolve(self.map(), object_name)
        if full is None:
            return {"ошибка": f"Файл '{object_name}' не найден в карте сайта"}
        try:
            return site_files.read_page(self.folder, full, fields, full=full_access())
        except site_files.SiteError as exc:
            return {"ошибка": str(exc)}

    preview_next = False  # проверка перед подтверждением: показать черновик во вкладке сайта

    def run_action(self, object_name: str, action: dict, values: dict, dry_run: bool = False) -> dict:
        if action["как"]["операция"] == "batch":
            checked = self._batch_values(values)
            if "ошибка" in checked:
                return checked
            values = checked
        return site_files.perform(self.folder, object_name, action["как"]["операция"], values, dry_run,
                                  preview=dry_run and self.preview_next, full=full_access())

    def _batch_values(self, values: dict) -> dict:
        """«Несколько правок»: имена файлов по карте и те же проверки, что у отдельного act (действие есть в
        карточке файла и подтверждено, поля с ПД не пишутся). Файл, созданный раньше в этой же пачке, в карте
        ещё не виден: для него действие проверяется по имени при выполнении."""
        import site_full

        data = self.map()
        steps = []
        for i, step in enumerate(values.get("правки") or [], 1):
            if not isinstance(step, dict):
                steps.append(step)
                continue
            obj = str(step.get("объект", "")).strip()
            # только точное имя файла: нечёткий поиск по карте превращал новый price.html в index.html
            full = next((n for n in data["объекты"] if n.lower() == obj.lower()), None) if obj else None
            if full is not None and full != site_full.FOLDER_OBJECT:
                found = map_format.find_action(data, full, str(step.get("действие", "")))
                if isinstance(found, dict):
                    return {"ошибка": f"Правка {i}: {found.get('ошибка', found)}"}
                fields = {f["имя"]: f for f in data["объекты"][full].get("поля", [])}
                pd = [k for k in (step.get("значения") or {}) if fields.get(k, {}).get("пд")]
                if pd:
                    return {"ошибка": f"Правка {i}: поля с персональными данными через агента не записываются: "
                                      f"{', '.join(pd)}"}
                obj = full
            steps.append({**step, "объект": obj})
        return {**values, "правки": steps}


CONNECTOR = SiteConnector()
connector_base.register(server, CONNECTOR)


@server.tool(annotations=connector_base.READ)
def check_write(
    tool: Annotated[str, Field(description="Имя инструмента записи")],
    args: Annotated[dict, Field(description="Аргументы, с которыми его собираются вызвать")],
) -> dict:
    """Служебный: проверка правки без изменения файлов сайта. Вызывается ядром агента до проверяющего
    и подтверждения; правка показывается черновиком во вкладке сайта (предпросмотр). tool='cancel':
    человек отказался, черновик убирается."""
    if tool == "cancel":
        return {"черновик_убран": site_files.clear_draft(CONNECTOR.folder)}
    if tool != "act":
        return {"проверка": "не требуется"}
    CONNECTOR.preview_next = True
    try:
        return CONNECTOR.act(args.get("object", ""), args.get("action", ""), args.get("values") or {}, dry_run=True)
    except FileNotFoundError as exc:
        return {"ошибка": str(exc)}
    except (KeyError, TypeError, AttributeError) as exc:
        return {"ошибка": f"Некорректные аргументы: {exc}"}
    finally:
        CONNECTOR.preview_next = False


@server.tool(annotations=connector_base.READ)
def find(
    text: Annotated[str, Field(description="Слова или фраза, как они видны на сайте, например '© 2025', "
                                           "'Суббота', 'Диагностика ходовой'; или имя переменной стилей")],
    files: Annotated[list[str] | None, Field(description="Файлы, где искать; пусто - все страницы и стили")] = None,
) -> dict:
    """Найти место на сайте по тексту: файл, номер блока, где стоит и точный HTML блока. Точный HTML годится
    для «заменить фрагмент» («найти»). Начинайте с этого инструмента, а не с угадывания номеров блоков.
    Ищет и в заголовке вкладки (title-1), описаниях для поисковиков (meta-description, meta-og-title …) и
    комментариях стилей: при замене названия проверяйте и их."""
    try:
        return site_files.find(CONNECTOR.folder, text, files)
    except site_files.SiteError as exc:
        return {"ошибка": str(exc)}


if __name__ == "__main__":
    server.run()  # транспорт stdio
