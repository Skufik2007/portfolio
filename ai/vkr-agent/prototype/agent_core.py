"""Ядро агента-диспетчера без ввода-вывода.

Ядро ничего не печатает и не спрашивает у консоли: о каждом шаге оно сообщает через emit(kind, data),
а подтверждение записи запрашивает через confirm(name, args, verdict). Поэтому одно и то же ядро
работает и в консоли (dispatcher.py), и в настольном приложении (desktop/).

События emit:
  info     {"text"}                         служебное сообщение (что подключено, что отключено)
  route    {"route", "seconds"}             решение маршрутизатора
  tool     {"name", "args", "result"}       вызов инструмента MCP
  review_start {"name", "args"}             проверяющий начал оценку записи
  review   {"name", "args", "verdict"}      вердикт проверяющего перед записью
  answer   {"text"}                         ответ пользователю
  error    {"text"}                         ошибка, чат продолжает работать
"""

import asyncio
import json
import os
import sys
from datetime import date
from collections.abc import Awaitable, Callable
from contextlib import AsyncExitStack
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from mcp import Client, StdioServerParameters
from openai import APIStatusError, AsyncOpenAI

import connections
import experience

HERE = Path(__file__).resolve().parent
# Поставщики исполнителя. Оба OpenAI-совместимые; thinking: принимает ли API
# параметр мышления DeepSeek. AI STAR: сервис-посредник с моделями Claude, параметры мышления не проверены.
PROVIDERS = {
    "deepseek": {"имя": "DeepSeek", "адрес": "https://api.deepseek.com", "ключ": "DEEPSEEK_API_KEY",
                 "модель": "deepseek-flash", "thinking": True},
    "star": {"имя": "AI STAR", "адрес": "https://ai.starimg.ru/v1", "ключ": "STARIMG_API_KEY",
             "модель": "claude-sonnet-5-5", "thinking": False},
    # GraceShop: второй сервис-посредник (проверено 14.12.2026: /v1/models 26 моделей, вызов инструмента верный)
    "grace": {"имя": "Grace", "адрес": "https://graceapi.abrdns.com/v1", "ключ": "GRACE_API_KEY",
              "модель": "claude-sonnet-5-5", "thinking": False},
}
DEFAULT_PROVIDER = "deepseek"


def executor_config(provider: str | None = None) -> dict:
    """Исполнитель: provider или основной из EXECUTOR_PROVIDER. EXECUTOR_MODEL меняет модель только основного;
    запасные поставщики (EXECUTOR_FALLBACK) берут свою модель по умолчанию. Окружение читается в момент вызова,
    поэтому учитывается .env, загруженный после импорта модуля."""
    main = (os.environ.get("EXECUTOR_PROVIDER") or DEFAULT_PROVIDER).strip().lower()
    pid = (provider or main).strip().lower()
    if pid not in PROVIDERS:
        raise RuntimeError(f"Неизвестный исполнитель {pid}. Допустимо: {', '.join(PROVIDERS)}.")
    model = (os.environ.get("EXECUTOR_MODEL") if pid == main else None) or PROVIDERS[pid]["модель"]
    return {"id": pid, **PROVIDERS[pid], "модель": model}


def executor_chain() -> list[dict]:
    """Основной исполнитель и запасные из EXECUTOR_FALLBACK (через запятую, по порядку, без повторов)."""
    chain = [executor_config()]
    for pid in (os.environ.get("EXECUTOR_FALLBACK") or "").split(","):
        pid = pid.strip().lower()
        if pid and pid not in [c["id"] for c in chain]:
            chain.append(executor_config(pid))
    return chain


def executor_credentials(chain: list[dict] | None = None) -> list[tuple[dict, str]]:
    """Пары (поставщик, ключ) в порядке перебора: все ключи основного, затем ключи запасных."""
    return [(cfg, key) for cfg in (chain or executor_chain()) for key in executor_keys(cfg)]


MAX_KEYS = 9
# Признаки исчерпанного ключа в тексте ошибки. AI STAR при нуле на балансе отвечает 422 «Budget has been exceeded!»
# (журнал чата 14.12.2026); 429 бывает и о квоте, и о частоте запросов.
BUDGET_WORDS = ("budget", "quota", "balance", "insufficient", "credit", "баланс")
EXHAUSTED_WORDS = BUDGET_WORDS + ("limit", "token", "лимит", "токен")


def executor_keys(cfg: dict) -> list[str]:
    """Ключи исполнителя по порядку: <КЛЮЧ>, <КЛЮЧ>_2 … <КЛЮЧ>_9; пустые пропускаются."""
    names = [cfg["ключ"]] + [f"{cfg['ключ']}_{i}" for i in range(2, MAX_KEYS + 1)]
    return [v.strip() for v in (os.environ.get(n) or "" for n in names) if v.strip()]


def key_exhausted(exc: Exception) -> bool:
    """Ошибка API, после которой стоит взять следующий ключ: доступ или оплата (401, 402, 403); 400 или 422 о
    бюджете, квоте или балансе (так отвечает AI STAR); 429 о квоте, балансе или лимите. Прочие ошибки (другие 400
    и 422, например длина контекста, 5xx, сеть) ключ не меняют."""
    if not isinstance(exc, APIStatusError):
        return False
    if exc.status_code in (401, 402, 403):
        return True
    text = str(exc).lower()
    if exc.status_code in (400, 422):
        return any(w in text for w in BUDGET_WORDS)
    return exc.status_code == 429 and any(w in text for w in EXHAUSTED_WORDS)


def executor_extra(cfg: dict) -> dict:
    """extra_body запроса: параметр мышления только у поставщиков, которые его принимают."""
    if not cfg["thinking"]:
        return {}
    extra: dict = {"thinking": {"type": "enabled" if THINKING == "enabled" else "disabled"}}
    if THINKING == "enabled" and EFFORT:
        extra["reasoning_effort"] = EFFORT
    return extra


def cached_tokens(usage) -> int | None:
    """Часть запроса из кэша: prompt_cache_hit_tokens (DeepSeek) или prompt_tokens_details.cached_tokens."""
    hit = getattr(usage, "prompt_cache_hit_tokens", None)
    if hit is not None:
        return hit
    details = getattr(usage, "prompt_tokens_details", None)
    return getattr(details, "cached_tokens", None) if details is not None else None


MODEL = os.environ.get("EXECUTOR_MODEL") or PROVIDERS[DEFAULT_PROVIDER]["модель"]  # прежнее имя для скриптов
# Мышление исполнителя включено по умолчанию (сравнение 25.11.2026, eval_site_live.py: 6/7 против 5/7 при
# почти том же расходе токенов, ответ медленнее примерно на треть); EXECUTOR_THINKING=disabled выключает,
# EXECUTOR_EFFORT=low|high|max задаёт глубину.
THINKING = (os.environ.get("EXECUTOR_THINKING") or "enabled").lower()
EFFORT = os.environ.get("EXECUTOR_EFFORT") or ""
BASE_URL = "https://api.deepseek.com"
MAX_STEPS = 8
# Лимит токенов исполнителя на один запрос пользователя (сумма total_tokens всех шагов). При достижении следующий
# шаг становится последним: ответ по уже полученным данным, как при исчерпании шагов. 0 выключает лимит.
DEFAULT_TOKEN_LIMIT = 200_000


def token_limit() -> int:
    """EXECUTOR_TOKEN_LIMIT в момент вызова (учитывает .env, загруженный после импорта)."""
    raw = (os.environ.get("EXECUTOR_TOKEN_LIMIT") or "").strip()
    try:
        return max(0, int(raw)) if raw else DEFAULT_TOKEN_LIMIT
    except ValueError:
        return DEFAULT_TOKEN_LIMIT
# Служебная реплика только для последнего шага (в историю диалога не попадает).
FINAL_STEP = ("Лимит обращений к инструментам исчерпан. Ответь пользователю сейчас по уже полученным данным. "
              "Если правильный запрос вернул пустой результат или 0, так и скажи. Если данных для ответа "
              "не хватает, честно скажи, что удалось и что не удалось выяснить.")

# Правка со скриптом: человек должен узнать от агента, что делает скрипт, до карточки подтверждения
# (живая проверка 25.11.2026: агент сказал о скрипте только в ответе после выполнения).
SCRIPT_FIRST = ("правка содержит скрипт (JavaScript); карточка подтверждения не показана, запись не делалась. "
                "Повтори этот же вызов и в том же ответе текстом коротко объясни пользователю: что делает скрипт, "
                "обращается ли он к сети и что сохраняет; слово «скрипт» обязательно")
SCRIPT_NOTE = ("Правка добавляет или меняет скрипт (JavaScript). Агент не объяснил, что он делает: "
               "посмотрите изменение в карточке, прежде чем выполнять.")


# Память опыта (проект_самообучение.md, шаг 3): инструмент ядра <система>_remember для систем, кроме 1С.
REMEMBER = "remember"
REMEMBER_DOC = (
    "Запомнить неочевидное о системе на будущие запросы: где что лежит (вид «место», якорь: точный текст из "
    "системы), как сделать задачу (вид «рецепт», только после успешной правки в этом запросе), что не "
    "получилось и почему (вид «ошибка»), правило работы (вид «правило», применяется после подтверждения "
    "человеком). Очевидное и то, что есть в карте, не записывайте. Телефоны и e-mail не записывайте.")
REMEMBER_PARAMS = {
    "type": "object",
    "properties": {
        "вид": {"type": "string", "enum": list(experience.KINDS)},
        "объект": {"type": "string", "description": "Объект системы, например 'contacts.html'; '*' для всех"},
        "текст": {"type": "string", "description": "Коротко, до 300 символов"},
        "якорь": {"type": "string", "description": "Точный текст из системы, по которому место найдётся снова"},
    },
    "required": ["вид", "объект", "текст"],
}


def has_script(precheck: dict | None) -> bool:
    """В правке (итог проверки по карте) есть изменение с пометкой «скрипт»."""
    return any(isinstance(c, dict) and c.get("скрипт") for c in (precheck or {}).get("изменения") or [])


def mentions_script(text: str | None) -> bool:
    low = (text or "").lower()
    return "скрипт" in low or "javascript" in low

# Ответы на запросы к системам, которые ещё не подключены, и на «прочее» (реестр connections.json).
NOT_CONNECTED = connections.not_connected_answers()

# Основная система: у её инструментов имена без префикса (как до подключения других систем).
PRIMARY = "1c"
SERVER_1C = connections.server_params(PRIMARY)

SYSTEM_PROMPT = (
    "Ты помощник сотрудника автосервиса. Отвечай по-русски, коротко и по делу. "
    "Данные о клиентах, автомобилях, запчастях, услугах и ценах бери только из инструментов 1С, "
    "ничего не придумывай. Если запрос неоднозначен (у клиента несколько машин, подходит "
    "несколько запчастей), уточни у пользователя. "
    "Если инструмент вернул ошибку, скажи об этом пользователю. "
    "Ответь на все части вопроса. Если готовый инструмент не вернул часть запрошенных сведений "
    "(например, год выпуска или модель автомобиля), сам добери их запросом run_query по карте системы, "
    "а не предлагай посмотреть позже и не пиши, что их нет. "
    "Инструменты, которые меняют данные, выполняются только после подтверждения пользователем. "
    "Подтверждение спрашивает сама система, поэтому не проси его в тексте ответа: "
    "когда пользователь просит изменить данные, сразу вызывай нужный инструмент. "
    "Если под вопрос на чтение нет готового инструмента, узнай нужные таблицы и поля через "
    "search_system_map и describe_object и составь запрос для run_query. Если run_query вернул ошибку, "
    "исправь запрос по тексту ошибки и попробуй ещё раз. Прежде чем сказать, что каких-то данных в 1С нет "
    "(например, истории цен), поищи подходящий объект в карте системы. "
    "Остатки, долги и цены «сейчас» запрашивай без даты (.Остатки(), .СрезПоследних()): дата без времени "
    "означает начало дня и не учитывает сегодняшние документы. "
    "Суммы, количества, средние и проценты не считай в уме по строкам: получай итог запросом "
    "(СУММА, КОЛИЧЕСТВО, СРЕДНЕЕ) и называй число из ответа инструмента. "
    "Выручку, продажи и другие итоги по документам бери из регистров (в них только проведённые документы); "
    "если считаешь по самим документам, добавляй условие Т.Ссылка.Проведен (для шапки Т.Проведен). "
    "Исправляя запрос после ошибки, не убирай условия, которые требует вопрос: проверь имена таблиц, полей "
    "и значений перечислений через describe_object. "
    "Если верно составленный запрос вернул пустой результат, NULL или 0, это и есть ответ: таких данных нет "
    "(«не было», «0»). Скажи это, назвав период и условие, и не перепроверяй ноль обходными запросами. "
    "Чтобы создать или изменить данные, для которых нет отдельного инструмента (клиент, автомобиль, "
    "поставщик, сотрудник, оплата, цена запчасти и т. п.), посмотри реквизиты через describe_object "
    "и вызови create_object или update_object. Не говори, что действие невозможно, пока не проверил "
    "эти инструменты. Если не хватает обязательных реквизитов, спроси их у пользователя. "
    "Дату документа не указывай: документы вводятся текущей датой. Телефон, e-mail, ИНН и VIN через тебя "
    "не записываются и не выдаются, поэтому не предлагай их внести или продиктовать: их заполняют в 1С вручную."
)

Emit = Callable[[str, dict[str, Any]], None]
Confirm = Callable[[str, dict, dict | None], Awaitable[bool]]



FULL_ON = " Полный доступ к сайту сейчас включён (человек включил его на странице «Системы»)."
FULL_OFF = (" Полный доступ к сайту сейчас выключен: без него нельзя добавить новые теги, кнопки, блоки и "
            "всплывающие окна, скрипты, новые страницы и файлы, удалить страницу или файл; можно менять тексты, "
            "ссылки, картинки из папки, цвета и стили, скрывать и показывать блоки, добавлять раздел действием "
            "«добавить раздел». Режим проверять чтением карточек не нужно.")


def full_access_note(conn: dict) -> str:
    """Текущий режим сайта-папки из реестра: агент не выясняет его по списку действий в карточках
    (живой отказ шага 4: 3 лишних вызова и 73 тыс. токенов)."""
    if conn.get("тип") != "site_files":
        return ""
    return FULL_ON if conn.get("полный_доступ") else FULL_OFF


def system_prompt(systems: list[str] | None = None) -> str:
    """Промпт исполнителя с сегодняшней датой: без неё модель берёт «сегодня» из данных или из обучения.
    Для подключённых систем, кроме 1С, добавляется их подсказка из реестра (поле «подсказка_исполнителю»);
    при работе только с 1С промпт прежний."""
    extra = [c.get("подсказка_исполнителю", "") + full_access_note(c) for c in connections.connections()
             if c["id"] in (systems or []) and c["id"] != PRIMARY]
    extra_text = " ".join(e for e in extra if e)
    return f"{SYSTEM_PROMPT} {extra_text + ' ' if extra_text else ''}Сегодня {date.today():%d.%m.%Y}."


def tool_name(system: str, name: str) -> str:
    """Имя инструмента для модели: у 1С прежнее, у остальных систем с префиксом, например docs_read."""
    return name if system == PRIMARY else f"{system}_{name}"


def tool_system(name: str) -> str:
    """Система, которой принадлежит инструмент, по имени для модели."""
    for conn in connections.connections():
        if conn["id"] != PRIMARY and name.startswith(conn["id"] + "_"):
            return conn["id"]
    return PRIMARY


class McpTools:
    """Инструменты одного MCP-сервера в виде, понятном OpenAI-совместимому API.

    Инструмент считается безопасным (только чтение), только если сервер явно пометил его
    read_only_hint=True. Всё остальное считается записью и требует подтверждения человеком.
    """

    def __init__(self, client: Client, tools: list) -> None:
        self._client = client
        self.names = {t.name for t in tools}
        self.read_only = {t.name for t in tools if t.annotations and t.annotations.read_only_hint is True}
        self.schemas = [
            {
                "type": "function",
                "function": {"name": t.name, "description": t.description or "", "parameters": t.input_schema},
            }
            for t in tools
        ]

    async def call(self, name: str, args: dict) -> dict:
        result = await self._client.call_tool(name, args)
        text = "\n".join(block.text for block in result.content if getattr(block, "text", None) is not None)
        if result.is_error:
            return {"ошибка": text}
        if isinstance(result.structured_content, dict):
            return result.structured_content
        try:
            data = json.loads(text)
        except json.JSONDecodeError:
            return {"результат": text}
        return data if isinstance(data, dict) else {"результат": data}

    async def read(self, name: str, args: dict) -> dict:
        """Вызов только инструментов чтения (им пользуется проверяющий)."""
        if name not in self.read_only:
            return {"ошибка": f"Инструмент {name} не предназначен только для чтения"}
        return await self.call(name, args)


class ToolSet:
    """Инструменты нескольких MCP-серверов для исполнителя. Имена 1С прежние, у остальных систем
    с префиксом (docs_read), а в описании пометка системы. Служебный check_write других систем модели
    не показывается: его вызывает само ядро перед записью. schemas и names относятся к активным системам
    (по маршруту), call и read работают со всеми."""

    def __init__(self, servers: dict[str, "McpTools"], titles: dict[str, str] | None = None) -> None:
        self.servers = servers
        self.owner: dict[str, tuple[str, str]] = {}
        self.read_only: set[str] = set()
        self._schemas: dict[str, list[dict]] = {}
        self.hidden: set[str] = set()
        for sid, tools in servers.items():
            schemas = []
            for schema in tools.schemas:
                original = schema["function"]["name"]
                public = tool_name(sid, original)
                self.owner[public] = (sid, original)
                if original in tools.read_only:
                    self.read_only.add(public)
                if sid != PRIMARY and original == "check_write":
                    continue
                function = dict(schema["function"], name=public)
                if sid != PRIMARY:
                    function["description"] = f"[{(titles or {}).get(sid, sid)}] {function['description']}"
                schemas.append({"type": "function", "function": function})
            self._schemas[sid] = schemas
        self.active: list[str] = []
        self.activate(list(servers))

    def activate(self, systems: list[str]) -> None:
        self.active = [s for s in systems if s in self.servers]
        self.schemas = [s for sid in self.active for s in self._schemas[sid]
                        if s["function"]["name"] not in self.hidden]
        self.names = {s["function"]["name"] for s in self.schemas}

    def hide(self, names: set[str]) -> None:
        """Скрыть инструменты от модели (сравнение «без карты системы» в eval_agent.py)."""
        self.hidden |= set(names)
        self.activate(self.active)

    async def call(self, name: str, args: dict) -> dict:
        sid, original = self.owner[name]
        return await self.servers[sid].call(original, args)

    async def read(self, name: str, args: dict) -> dict:
        """Вызов только инструментов чтения (им пользуется проверяющий)."""
        if name not in self.read_only:
            return {"ошибка": f"Инструмент {name} не предназначен только для чтения"}
        return await self.call(name, args)

    async def precheck(self, name: str, args: dict) -> dict | None:
        """Проверка записи сервером-владельцем инструмента (check_write) без изменения данных."""
        sid, original = self.owner[name]
        server = self.servers[sid]
        if "check_write" not in server.read_only:
            return None
        return await server.call("check_write", {"tool": original, "args": args})

    async def cancel(self, name: str, args: dict) -> None:
        """Человек отказался от записи: сервер-владелец убирает следы проверки (черновик предпросмотра сайта).
        Серверы без такого действия отвечают «проверка не требуется»; ошибки не мешают ответу."""
        sid, original = self.owner[name]
        server = self.servers[sid]
        if sid == PRIMARY or "check_write" not in server.read_only:
            return
        try:
            await server.call("check_write", {"tool": "cancel", "args": {"tool": original, **args}})
        except Exception:  # noqa: BLE001
            pass


class AgentCore:
    def __init__(self, emit: Emit, confirm: Confirm, use_router: bool | None = None,
                 systems: list[str] | None = None, memory: bool = True) -> None:
        """systems: какие подключения из реестра запускать; по умолчанию все включённые.
        memory: False отключает память опыта (блок, инструмент remember, сигналы): режим стенда «без памяти»."""
        self.emit = emit
        self.confirm = confirm
        self.systems = systems
        self.memory = memory
        self.use_router = os.environ.get("ROUTER", "").lower() == "local" if use_router is None else use_router
        self._stack = AsyncExitStack()
        self.router = None
        self.reviewer = None
        self.tools: ToolSet | None = None
        self.executor: dict | None = None  # executor_config(), задаётся в start()
        self.model = MODEL
        self._creds: list[tuple[dict, str]] = []  # (поставщик, ключ) в порядке перебора, задаётся в start()
        self._cred_index = 0
        self.messages: list[dict] = [{"role": "system", "content": system_prompt()}]
        self._previous: str | None = None
        self._previous_route: str | None = None
        self._last_answer: str | None = None
        self._script_asked = False  # в этом запросе исполнителя уже просили объяснить скрипт
        self._shown: dict[str, list[str]] = {}  # id записей опыта, выданных в этом запросе, по системам
        self._wrote: set[str] = set()  # системы с подтверждённой успешной записью в этом запросе

    async def start(self) -> None:
        """Подключает исполнителя, маршрутизатор, проверяющего и MCP-сервер 1С. Бросает RuntimeError без ключа."""
        load_dotenv(HERE.parent / ".env")
        chain = executor_chain()
        creds = executor_credentials(chain)
        if not creds:
            names = ", ".join(c["ключ"] for c in chain)
            raise RuntimeError(f"Не найден ключ исполнителя ({names}). "
                               "Скопируйте .env.example в .env и впишите туда ключ.")
        self._creds, self._cred_index = creds, 0
        self._use_credential(0)
        cfg = self.executor

        if self.use_router:
            from router import Router

            self.router = Router()
            self.emit("info", {"text": f"Маршрутизатор: {self.router.model} (локально, Ollama)"})
        if cfg["thinking"]:
            mode = f"мышление {'включено' if THINKING == 'enabled' else 'выключено'}"
        else:
            mode = "параметры мышления не передаются"
        more = f", ключей: {len(creds)}" if len(creds) > 1 else ""
        if len(chain) > 1:
            more += ", запасные: " + ", ".join(f"{c['имя']} ({c['модель']})" for c in chain[1:])
        self.emit("info", {"text": f"Исполнитель: {cfg['имя']}, {self.model}, {mode}{more}"})

        if os.environ.get("GIGACHAT_CREDENTIALS"):
            from reviewer import Reviewer

            self.reviewer = Reviewer()
        else:
            self.emit("info", {"text": "GIGACHAT_CREDENTIALS не задан: проверяющий отключён, "
                                       "действия подтверждаются без проверки."})

        registry = connections.load()
        ids = self.systems or [c["id"] for c in registry["подключения"] if connections.is_connected(c["id"], registry)]
        servers: dict[str, McpTools] = {}
        for sid in ids:
            client = await self._stack.enter_async_context(Client(connections.server_params(sid, registry)))
            servers[sid] = McpTools(client, (await client.list_tools()).tools)
            title = "1С" if sid == PRIMARY else connections.get(sid, registry)["название"]
            self.emit("info", {"text": f"MCP-сервер {title} подключён, инструменты: "
                                       f"{', '.join(sorted(servers[sid].names))}"})
        titles = {c["id"]: c.get("заголовок") or c["название"] for c in registry["подключения"]}
        self.tools = ToolSet(servers, titles)
        self.messages[0]["content"] = system_prompt(self.tools.active)

    async def aclose(self) -> None:
        await self._stack.aclose()
        if self.router is not None:
            await self.router.aclose()

    def reset(self) -> None:
        """Новый диалог: история исполнителя и контекст маршрутизатора очищаются."""
        del self.messages[1:]
        self.messages[0]["content"] = system_prompt(self.tools.active if self.tools else None)
        self._previous = self._previous_route = self._last_answer = None

    async def handle(self, question: str, context: str | None = None) -> None:
        """Один запрос пользователя: маршрутизация, работа исполнителя, ответ через emit.
        context: система, открытая у пользователя на экране (подсказка маршрутизатору)."""
        if self.router is not None:
            try:
                route, elapsed = await self.router.route(
                    question, self._previous, self._previous_route, self._last_answer,
                    **({"context": context} if context else {}))
            except Exception as exc:  # Ollama не запущен или недоступен
                self.emit("error", {"text": f"Маршрутизатор недоступен: {exc!r}"})
                return
            self.emit("route", {"route": route, "seconds": elapsed})
            self._previous, self._previous_route = question, route
            if self.tools is not None and route not in self.tools.servers:
                self._last_answer = NOT_CONNECTED.get(route) or f"Система «{route}» сейчас не подключена."
                self.emit("answer", {"text": self._last_answer})
                return
            # инструменты выбранной системы; для других систем добавляется 1С (данные для выгрузок и актов)
            if self.tools is not None:
                self.tools.activate([route] if route == PRIMARY else [route, PRIMARY])
        if self.tools is not None:
            # промпт каждый запрос заново: режим полного доступа мог смениться на «Системах» (меняется только
            # при переключении, префикс для кэша иначе тот же)
            self.messages[0]["content"] = system_prompt(self.tools.active)

        history_len = len(self.messages)
        self._script_asked = False
        self._wrote = set()
        self.messages.append({"role": "user", "content": self._with_experience(question)})
        try:
            self._last_answer = await self._ask()
            self.emit("answer", {"text": self._last_answer})
        except Exception as exc:  # сетевые ошибки и ошибки API показываем, не роняя чат
            self.emit("error", {"text": str(exc)})
            del self.messages[history_len:]  # убираем незавершённый обмен, чтобы история осталась корректной

    # --- память опыта
    def _memory_systems(self) -> list[str]:
        if not self.memory:
            return []
        return [s for s in (getattr(self.tools, "active", None) or []) if s != PRIMARY]

    def _memory(self, sid: str) -> experience.Memory | None:
        try:
            conn = connections.get(sid)
        except (OSError, ValueError):
            return None
        return experience.Memory(conn) if conn else None

    def _schemas(self) -> list[dict]:
        extra = [{"type": "function", "function": {
            "name": tool_name(sid, REMEMBER), "description": f"[{sid}] {REMEMBER_DOC}",
            "parameters": REMEMBER_PARAMS}} for sid in self._memory_systems()]
        return self.tools.schemas + extra

    def _with_experience(self, question: str) -> str:
        """Опыт активных систем (кроме 1С), подходящий к словам запроса, перед текстом пользователя.
        Блок идёт в сообщение пользователя, а не в системный промпт: префикс диалога для кэша не меняется."""
        found: dict[str, list[dict]] = {}
        self._shown = {}
        for sid in self._memory_systems():
            mem = self._memory(sid)
            if mem is None:
                continue
            try:
                items = mem.select(question)
            except (OSError, ValueError) as exc:
                self.emit("info", {"text": f"Опыт системы {sid} не прочитан: {exc}"})
                continue
            self._shown[sid] = [r["id"] for r in items]
            if items:
                found[connections.get(sid).get("название", sid)] = items
                self.emit("tool", {"name": tool_name(sid, "experience"), "args": {"запрос": question},
                                   "result": {"выдано": len(items), "записи": self._shown[sid]}})
        text = experience.block(found)
        return f"{text}\n\nЗапрос пользователя: {question}" if text else question

    def _remember(self, sid: str, args: dict) -> dict:
        mem = self._memory(sid)
        if mem is None:
            return {"ошибка": f"Система {sid} не найдена в реестре"}
        if args.get("вид") == "рецепт" and sid not in self._wrote:
            return {"ошибка": "Рецепт записывается после подтверждённой успешной правки в этом запросе"}
        try:
            rec = mem.add(args.get("вид", ""), args.get("объект", "*"), args.get("текст", ""), args.get("якорь"),
                          "запрос")
        except (experience.ExperienceError, OSError) as exc:
            return {"ошибка": str(exc)}
        note = "применится после подтверждения человеком" if rec["статус"] == "ждёт человека" else "применяется"
        return {"запомнено": rec["id"], "статус": note}

    def _signal(self, name: str, args: dict, kind: str, text: str = "") -> None:
        """Сигнал ядра в память опыта без LLM: error, reject или success. Ошибки памяти запрос не роняют."""
        sid = tool_system(name)
        if sid not in self._memory_systems():
            return
        mem = self._memory(sid)
        if mem is None:
            return
        objs = experience.objects_of(args)
        try:
            if kind == "error":
                mem.on_error(objs[0] if len(objs) == 1 else "*", text)
            elif kind == "reject":
                mem.on_reject(objs, str(args.get("action", "")), self._shown.get(sid, []))
            else:
                mem.on_success(objs, self._shown.get(sid, []))
                self._wrote.add(sid)
        except (OSError, ValueError) as exc:
            self.emit("info", {"text": f"Опыт не записан: {exc}"})

    async def _check(self, name: str, args: dict) -> dict | None:
        if self.reviewer is None:
            return None
        self.emit("review_start", {"name": name, "args": args})
        facts = await self.reviewer.collect_facts(name, args, self.tools.read)
        verdict = await asyncio.to_thread(self.reviewer.review, name, args, facts)
        self.emit("review", {"name": name, "args": args, "verdict": verdict})
        return verdict

    async def _run_tool(self, name: str, raw_args: str, said: str | None = None) -> dict:
        """said: текст, который исполнитель написал вместе с вызовом (пояснение до карточки)."""
        try:
            args = json.loads(raw_args or "{}")
        except json.JSONDecodeError:
            return {"ошибка": "Некорректные аргументы инструмента (не JSON)"}
        sid = tool_system(name)
        if name == tool_name(sid, REMEMBER) and sid in self._memory_systems():
            result = self._remember(sid, args)
            self.emit("tool", {"name": name, "args": args, "result": result})
            return result
        if name not in self.tools.names:
            return {"ошибка": f"Неизвестный инструмент {name}"}

        if name in self.tools.read_only:
            result = await self.tools.call(name, args)
            self.emit("tool", {"name": name, "args": args, "result": result})
            return result

        # данные, которые не пройдут проверки по карте, не отправляются проверяющему и человеку
        precheck = await self.tools.precheck(name, args)
        if precheck is not None:
            if "ошибка" in precheck:
                self.emit("tool", {"name": name, "args": args, "result": precheck})
                self._signal(name, args, "error", str(precheck["ошибка"]))
                return {**precheck, "не_выполнено": "данные не прошли проверку, запись не делалась; исправь и повтори"}
            if precheck.get("без_изменений"):
                # всё уже так, как просят: карточка подтверждения не нужна, запись не делается
                await self.tools.cancel(name, args)
                self.emit("tool", {"name": name, "args": args, "result": precheck})
                return {**precheck, "не_выполнено": "изменять нечего: уже так, как просит пользователь; "
                                                    "запись не делалась, скажи об этом пользователю"}
            if has_script(precheck):
                # о скрипте агент говорит до карточки: без пояснения один раз просим его повторить вызов
                # с пояснением; если и тогда не объяснил, вместо пояснения агента строка ядра
                if not mentions_script(said) and not self._script_asked:
                    self._script_asked = True
                    await self.tools.cancel(name, args)
                    return {"не_выполнено": SCRIPT_FIRST}
                self.emit("note", {"text": said.strip() if mentions_script(said) else SCRIPT_NOTE})
            # итог проверки (например, «было -> стало») показывается человеку в карточке подтверждения
            self.emit("precheck", {"name": name, "args": args, "result": precheck})

        verdict = await self._check(name, args)
        if not await self.confirm(name, args, verdict):
            await self.tools.cancel(name, args)
            self._signal(name, args, "reject")
            return {"отменено": "Пользователь отказался, данные не изменены", "проверка": verdict}
        result = await self.tools.call(name, args)
        self.emit("tool", {"name": name, "args": args, "result": result})
        if "ошибка" in result:
            self._signal(name, args, "error", str(result["ошибка"]))
        else:
            self._signal(name, args, "success")
        return {**result, "проверка": verdict}

    def _emit_usage(self, response, step: dict | None = None) -> int:
        """Расход токенов одного вызова исполнителя (для журнала чата и замера, план_замер.md).
        step: номер шага в запросе, сумма за запрос с этим шагом и объём отправленного (символов в сообщениях и
        схемах инструментов) для разбора, на каком шаге растёт расход. Возвращает total_tokens шага."""
        usage = getattr(response, "usage", None)
        if usage is None:
            return 0
        data = {"модель": getattr(self, "model", MODEL), "всего": getattr(usage, "total_tokens", 0) or 0,
                "запрос": getattr(usage, "prompt_tokens", 0) or 0,
                "ответ": getattr(usage, "completion_tokens", 0) or 0}
        hit = cached_tokens(usage)  # часть запроса из кэша (дешевле)
        if hit is not None:
            data["из_кэша"] = hit
        if step:
            data.update({"шаг": step["шаг"], "за_запрос": step["за_запрос"] + data["всего"],
                         "символов": step["символов"]})
        self.emit("usage", data)
        return data["всего"]

    def _key_number(self, index: int) -> int:
        """Номер ключа внутри своего поставщика (1, 2, …) для сообщений."""
        pid = self._creds[index][0]["id"]
        return sum(1 for cfg, _ in self._creds[:index + 1] if cfg["id"] == pid)

    def _use_credential(self, index: int) -> None:
        cfg, key = self._creds[index]
        self._cred_index = index
        self.executor = cfg
        self.model = cfg["модель"]
        self.extra = executor_extra(cfg)
        self.llm = AsyncOpenAI(api_key=key, base_url=cfg["адрес"])

    async def _create(self, **kwargs):
        """Вызов модели; при исчерпанном или недоступном ключе тот же вызов повторяется со следующим ключом,
        после ключей основного поставщика идут запасные (EXECUTOR_FALLBACK): модель и extra_body меняются."""
        while True:
            try:
                return await self.llm.chat.completions.create(**kwargs)
            except APIStatusError as exc:
                if not key_exhausted(exc):
                    raise
                creds = self._creds
                old = self.executor or {}
                what = f"Ключ {self._key_number(self._cred_index)} {old.get('имя', 'исполнителя')}" if creds \
                    else "Ключ исполнителя"
                if self._cred_index + 1 >= len(creds):
                    names = ", ".join(dict.fromkeys(cfg["имя"] for cfg, _ in creds)) or old.get("имя", "")
                    raise RuntimeError(f"Все ключи исполнителя исчерпаны или недоступны ({names}; ключей: "
                                       f"{len(creds) or 1}). Последний ответ: {exc.status_code} {exc}") from exc
                self._use_credential(self._cred_index + 1)
                new = self.executor
                target = f"ключ {self._key_number(self._cred_index)}" if new["id"] == old.get("id") else \
                    f"{new['имя']} ({new['модель']}), ключ {self._key_number(self._cred_index)}"
                self.emit("info", {"text": f"{what} исчерпан или недоступен ({exc.status_code}), "
                                           f"переключаюсь на {target}."})
                kwargs["model"] = self.model
                kwargs["extra_body"] = self.extra

    async def _ask(self) -> str:
        """Исполнитель: модель вызывает инструменты 1С, пока не даст ответ пользователю.

        Последний шаг идёт без инструментов (tool_choice="none") с просьбой ответить по уже полученным данным:
        иначе на исчерпании шагов пользователь получал только «не удалось завершить запрос», даже если
        нужный результат уже был в истории (наборы K32, K40)."""
        limit = token_limit()
        spent = 0
        over = False  # лимит токенов достигнут: этот шаг последний
        for step in range(MAX_STEPS):
            last = over or step == MAX_STEPS - 1
            messages = self.messages + [{"role": "user", "content": FINAL_STEP}] if last else self.messages
            schemas = self._schemas()
            sent = len(json.dumps(messages, ensure_ascii=False)) + len(json.dumps(schemas, ensure_ascii=False))
            response = await self._create(
                model=self.model,
                messages=messages,
                tools=schemas,
                tool_choice="none" if last else "auto",
                extra_body=self.extra,
            )
            spent += self._emit_usage(response, {"шаг": step + 1, "за_запрос": spent, "символов": sent})
            if limit and spent >= limit and not last:
                over = True
            msg = response.choices[0].message
            # в режиме мышления с инструментами рассуждение каждого шага возвращается API в следующих
            # запросах, иначе ошибка 400 (документация DeepSeek, thinking mode)
            reasoning = getattr(msg, "reasoning_content", None)
            thought = {"reasoning_content": reasoning} if reasoning else {}

            if last or not msg.tool_calls:
                answer = msg.content or ("Не удалось завершить запрос за отведённое число шагов." if last else "")
                self.messages.append({"role": "assistant", "content": answer, **thought})
                return answer

            self.messages.append(
                {
                    "role": "assistant",
                    **thought,
                    "content": msg.content or "",
                    "tool_calls": [
                        {
                            "id": tc.id,
                            "type": "function",
                            "function": {"name": tc.function.name, "arguments": tc.function.arguments},
                        }
                        for tc in msg.tool_calls
                    ],
                }
            )
            for tc in msg.tool_calls:
                result = await self._run_tool(tc.function.name, tc.function.arguments, msg.content)
                self.messages.append(
                    {
                        "role": "tool",
                        "tool_call_id": tc.id,
                        "content": json.dumps(result, ensure_ascii=False),
                    }
                )
            if over:
                self.emit("info", {"text": f"Лимит токенов на запрос ({limit:,}) достигнут: {spent:,}. "
                                           "Ассистент отвечает по уже полученным данным.".replace(",", " ")})
        return "Не удалось завершить запрос за отведённое число шагов."  # недостижимо: последний шаг без инструментов
