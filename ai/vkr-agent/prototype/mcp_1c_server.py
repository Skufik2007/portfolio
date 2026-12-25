"""MCP-сервер 1С: даёт агентам доступ к учётной системе по протоколу Model Context Protocol.

Сейчас данные берутся из заглушки fake_1c (по образцу конфигурации «Автосервис»). При переходе
на настоящую 1С меняется только этот слой (функции будут обращаться к базе через COM или OData),
а диспетчер и проверяющий остаются без изменений.

Каждый инструмент помечен аннотацией:
- read_only_hint=True  — только чтение, выполняется без подтверждения;
- read_only_hint=False — меняет данные, клиент обязан спросить подтверждение у человека.

Запуск отдельно не нужен: диспетчер сам стартует сервер как дочерний процесс (транспорт stdio).
Ручная проверка: python prototype/mcp_1c_server.py (ждёт JSON-RPC на stdin).
"""

import functools
import inspect
import re
import sys
import threading
from typing import Annotated

from mcp.server.mcpserver import MCPServer
from pydantic import BaseModel, Field

import access
import connector_base
import map_format
import onec_settings
import query_1c
import reports
import system_map

server = MCPServer(
    name="1c",
    title="1С:Предприятие, конфигурация «Автосервис» (тестовая база)",
    instructions="Инструменты учётной системы автосервиса: клиенты и их автомобили, долги, "
    "запчасти и остатки на складе, услуги и цены, мастера, заказ-наряды.",
)

# Заглушка fake_1c или настоящая 1С через COM (prototype/onec.json): набор функций у них одинаковый.
ON_COM = onec_settings.load()["backend"] == "com"
onec = onec_settings.backend_module()
SOURCE = "1С (COM, копия базы)" if ON_COM else "демо-база по данным заглушки 1С"

# Права роли пользователя агента (prototype/onec.json "role" или ONEC_ROLE), подробнее в access.py.
_ROLE = access.configured_role()
ACCESS = access.Access(system_map.load_map() if _ROLE not in access.FULL_ACCESS else {}, _ROLE)
if not ACCESS.full:
    print(f"[1c] права агента: {ACCESS.summary()}", file=sys.stderr)


def guarded(fn):
    """Перед инструментом сверяет нужные ему права с правами роли; без прав возвращает ошибку, не трогая 1С."""
    signature = inspect.signature(fn)

    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        bound = signature.bind(*args, **kwargs)
        bound.apply_defaults()
        denied = ACCESS.denied(fn.__name__, dict(bound.arguments))
        return denied if denied is not None else fn(*args, **kwargs)

    return wrapper


READ, WRITE = connector_base.READ, connector_base.WRITE


class PartLine(BaseModel):
    part: Annotated[str, Field(description="Наименование или артикул запчасти, например 'Колодки тормозные передние'")]
    quantity: Annotated[int, Field(description="Количество, целое число больше нуля")]


class ReceiptLine(BaseModel):
    part: Annotated[str, Field(description="Наименование или артикул запчасти из справочника")]
    quantity: Annotated[int, Field(description="Количество, целое число больше нуля")]
    cost: Annotated[float, Field(description="Закупочная цена за единицу, руб.")]


@server.tool(annotations=READ)
@guarded
def get_parts_stock(
    part: Annotated[str, Field(description="Часть наименования или артикул запчасти, например 'колодки'; пусто — все")] = "",
) -> dict:
    """Остатки запчастей на складе из 1С: наименование, артикул, цена продажи, остаток в штуках."""
    return onec.get_parts_stock(part)


@server.tool(annotations=READ)
@guarded
def get_services(
    query: Annotated[str, Field(description="Часть названия услуги или группы, например 'ГРМ'; пусто — весь прейскурант")] = "",
) -> dict:
    """Услуги автосервиса и их текущие цены по прейскуранту 1С."""
    return onec.get_services(query)


@server.tool(annotations=READ)
@guarded
def find_client(
    name: Annotated[str, Field(description="Фамилия или наименование клиента либо госномер автомобиля")],
) -> dict:
    """Карточка клиента из 1С: автомобили (марка, модель, госномер, год выпуска, если заполнен), долги по заказ-нарядам, незакрытые заказ-наряды."""
    return onec.find_client(name)


class OneCConnector(connector_base.Connector):
    """Подключение 1С на общей основе. Карта хранится в формате версии 1 (system_map.py); для агента
    обзор, поиск и карточка остаются прежними (тексты 1С), а представление версии 2 строит адаптер
    map_format.from_onec. Свои навыки (run_query, create_object, ...) заменяют общие read и act."""

    id = "1c"
    kind = "1c"
    title = "1С «Автосервис»"
    generic_tools = False
    tool_docs = {
        "describe_system": "Обзор устройства базы 1С по карте системы: какие есть справочники, документы, регистры, "
                           "отчёты и для чего они. Для вопросов «что умеет база», «где хранится…», «как устроен учёт».",
        "search_system_map": "Поиск объектов 1С (справочников, документов, регистров, отчётов) по смыслу запроса в карте системы.",
        "search_system_map.query": "Слова о том, что нужно найти, например 'остатки запчастей' или 'оплата'",
        "describe_object": "Карточка объекта 1С из карты системы: реквизиты и их типы, табличные части, связи, регистры, "
                           "правила из кода, виртуальные таблицы и примеры запросов.",
        "describe_object.name": "Имя объекта, например 'Документ.ЗаказНаряд', 'ЗаказНаряд' или синоним 'Заказ-наряды'",
    }

    def __init__(self) -> None:
        super().__init__()
        self._raw: dict = {}
        self._fresh: dict = {}
        self._fresh_lock = threading.Lock()

    def raw_map(self) -> dict:
        """Карта системы (prototype/data/system_map.json); перечитывается, если файл пересобран."""
        mtime = system_map.MAP_PATH.stat().st_mtime if system_map.MAP_PATH.exists() else None
        if self._raw.get("mtime") != mtime:
            self._raw.update(mtime=mtime, data=system_map.load_map())
        return self._raw["data"]

    def to_v2(self, raw: dict) -> dict:
        return map_format.from_onec(raw, self.id, self.title)

    def overview(self) -> str:
        return system_map.overview(self.raw_map())

    def search(self, query: str) -> list[dict]:
        data = self.raw_map()
        return [{"объект": name, "синоним": data["объекты"][name].get("синоним", ""),
                 "назначение": data["объекты"][name].get("описание", {}).get("назначение", "")}
                for name, _ in system_map.search(data, query)]

    def resolve(self, name: str) -> str | None:
        return system_map.resolve(self.raw_map(), name)

    def card(self, full: str) -> str:
        return system_map.object_card(self.raw_map(), full)

    def freshness(self) -> dict:
        """Сверка карты с выгрузкой конфигурации и (на COM) с метаданными живой базы. Выполняется при старте
        сервера в фоне и повторяется, если карту пересобрали. Результат кэшируется по времени сборки карты."""
        with self._fresh_lock:
            data = self.raw_map()
            if self._fresh.get("построена") == data.get("построена"):
                return self._fresh["итог"]
            try:
                result = system_map.freshness(data, onec.metadata() if ON_COM else None)
            except Exception as exc:  # 1С недоступна: сверяем хотя бы с выгрузкой
                result = {**system_map.freshness(data), "база": f"не проверена: {exc}"}
            self._fresh.update(построена=data.get("построена"), итог=result)
            if not result["актуальна"]:
                print(f"[1c] карта системы устарела: {result}", file=sys.stderr)
            return result

    def warning(self) -> dict:
        """Предупреждение в ответы инструментов карты, если проверка уже показала, что карта устарела."""
        result = self._fresh.get("итог")
        if result is None or result.get("актуальна"):
            return {}
        return {"предупреждение": "Карта системы расходится с конфигурацией 1С: имена полей и объектов могут "
                                  "быть неточными. " + result.get("что_делать", "")}


CONNECTOR = OneCConnector()
check_map_freshness = CONNECTOR.freshness


def _start_freshness_check() -> None:
    def run() -> None:
        try:
            check_map_freshness()
        except Exception as exc:  # карты нет: об этом скажут сами инструменты карты
            print(f"[1c] проверка карты не выполнена: {exc}", file=sys.stderr)

    threading.Thread(target=run, daemon=True, name="map-freshness").start()


# describe_system, search_system_map, describe_object из общей основы (на этом месте, чтобы порядок
# инструментов для агента не изменился)
connector_base.register(server, CONNECTOR, guarded)


_demo_db = reports.DemoDatabase()  # только для заглушки; пересобирается при изменении карты или данных


@server.tool(annotations=READ)
@guarded
def run_query(
    query: Annotated[str, Field(description=(
        "Текст запроса на языке запросов 1С, например: ВЫБРАТЬ П.Мастер, СУММА(П.СуммаОборот) КАК Выручка "
        "ИЗ РегистрНакопления.Продажи.Обороты(&Начало, &Конец) КАК П СГРУППИРОВАТЬ ПО П.Мастер"))],
    parameters: Annotated[dict[str, str | float | int] | None, Field(description=(
        "Значения параметров &Имя без знака &, даты в виде ГГГГ-ММ-ДД, например {\"Начало\": \"2026-10-01\"}"))] = None,
) -> dict:
    """Универсальное чтение данных 1С запросом на языке запросов 1С. Используй, когда нет готового инструмента
    под вопрос (выручка, статистика, отборы, рейтинги, сравнения периодов). Имена таблиц и полей бери из карты
    системы (describe_object): «Справочник.Клиенты», «Документ.ЗаказНаряд», табличная часть
    «Документ.ЗаказНаряд.Услуги» (поле Ссылка ведёт на документ), виртуальные таблицы «.Остатки(&Дата, Условие)»,
    «.Обороты(&Начало, &Конец, Месяц, Условие)», «.СрезПоследних(&Дата, Условие)». Для данных на текущий момент
    (остатки, долги, действующие цены) дату не передавай: «.Остатки()», «.Остатки(, Условие)», «.СрезПоследних()»;
    дата ГГГГ-ММ-ДД означает начало дня (00:00) и не учитывает движения этого дня, поэтому конец периода
    задавай с временем, например «2026-09-30T23:59:59». В справочниках Запчасти и Услуги есть папки-группы:
    считая или перечисляя элементы, добавляй «НЕ Т.ЭтоГруппа». Итоги (суммы, количества, средние, доли)
    считай в самом запросе функциями СУММА, КОЛИЧЕСТВО, СРЕДНЕЕ, а не складывай строки сам. Параметр бывает только
    строкой, числом или датой, ссылку им не передать: отбирай по наименованию («Т.Мастер.Наименование ПОДОБНО
    &Мастер» со значением «Климов%»), а не «Т.Мастер = &Мастер». Ресурсы виртуальных таблиц
    называются СуммаОстаток, КоличествоОборот, СуммаПриход и т. п. В условии внутри скобок виртуальной таблицы
    поля пишутся без псевдонима: «.Обороты(&Начало, &Конец, , Номенклатура.Наименование = &Услуга) КАК П».
    Полей Период и Регистратор у «.Обороты(&Начало, &Конец)» нет: они появляются только с периодичностью
    («.Обороты(&Начало, &Конец, Регистратор)» или «…, День)»). Пустой результат без ошибки значит, что таких
    данных нет (ответ «0» или «не было»), а не что запрос неверен. Значения перечислений: ЗНАЧЕНИЕ(Перечисление.Имя.Значение).
    Всегда давай таблицам псевдонимы (КАК Т) и обращайся к полям через них, к реквизитам ссылок через точку
    (Т.Клиент.Наименование). Нельзя: «*», ПОМЕСТИТЬ, пакеты через «;», поля с персональными данными
    (Телефон, Email, ИНН, VIN). Ссылки в ответе показываются наименованиями. Не больше 200 строк."""
    try:
        result = onec.run_query(query, parameters) if ON_COM else _demo_db.run(query, parameters)
    except FileNotFoundError as exc:
        return {"ошибка": str(exc)}
    except query_1c.QueryError as exc:
        return {"ошибка": str(exc)}
    return {**result, **_empty_hint(result, parameters), "источник": SOURCE}


_DATE_PARAM = re.compile(r"^\d{4}-\d{2}-\d{2}")


ZERO_ANSWER = ("Запрос выполнен без ошибок, подходящих записей нет (СУММА по пустой выборке даёт NULL, "
               "КОЛИЧЕСТВО даёт 0). Если таблица, период и условия соответствуют вопросу, это и есть ответ: "
               "таких данных нет, итог 0. Так и скажи пользователю, назвав период и условие; не перепроверяй "
               "пустой результат обходными запросами.")


def _empty_hint(result: dict, parameters: dict | None) -> dict:
    """Подсказка при нулевом результате. Агент склонен не доверять пустому ответу и тратить шаги на повторные
    запросы (наборы K32, K40), поэтому прямо говорим, что ноль тоже ответ. Если при этом есть строковые
    параметры, вероятнее, что строку сравнили со ссылкой: 1С не выдаёт ошибку, а просто ничего не находит."""
    rows = result.get("строки") or []
    zero = not rows or all(v is None or (v == 0 and not isinstance(v, bool)) for row in rows for v in row)
    if not zero:
        return {}
    texts = [k for k, v in (parameters or {}).items() if isinstance(v, str) and not _DATE_PARAM.match(v)]
    if not texts:
        return {"подсказка": ZERO_ANSWER}
    return {"подсказка": f"Пустой результат. Если параметр {', '.join('&' + t for t in texts)} сравнивается со "
                         "ссылкой (Т.Мастер = &Мастер), 1С ничего не найдёт: сравнивай наименование, например "
                         "Т.Мастер.Наименование ПОДОБНО &Мастер со значением «Климов%». " + ZERO_ANSWER}


@server.tool(annotations=READ)
@guarded
def list_work_orders(
    client: Annotated[str, Field(description="Фамилия клиента или госномер; пусто — все")] = "",
    status: Annotated[str, Field(description="Статус: Открыт, В работе, Выполнен; пусто — любой")] = "",
) -> dict:
    """Журнал заказ-нарядов из 1С, новые сверху: номер, дата, клиент, автомобиль, статус, сумма, долг. Для вопросов «покажи заказ-наряды», «что сейчас в работе», «последний заказ-наряд»."""
    return onec.list_work_orders(client, status)


@server.tool(annotations=READ)
@guarded
def get_work_order(
    number: Annotated[str, Field(description="Номер заказ-наряда, можно без ведущих нулей, например '43'")],
) -> dict:
    """Заказ-наряд целиком: шапка (клиент, госномер и марка с моделью автомобиля, статус, сумма, долг, мастер), услуги и запчасти с ценами."""
    return onec.get_work_order(number)


@server.tool(annotations=READ)
@guarded
def list_debtors() -> dict:
    """Все клиенты с долгами: сумма долга и заказ-наряды, по которым он возник, итог по всем. Для вопросов «кто нам должен», «список должников»."""
    return onec.list_debtors()


@server.tool(annotations=READ)
@guarded
def list_masters() -> dict:
    """Мастера автосервиса и их специализация."""
    return onec.list_masters()


@server.tool(annotations=WRITE)
@guarded
def create_work_order(
    client: Annotated[str, Field(description="Фамилия или наименование клиента")],
    car: Annotated[str, Field(description="Госномер или марка/модель автомобиля; можно пусто, если у клиента одна машина")] = "",
    services: Annotated[list[str], Field(description="Наименования услуг из прейскуранта")] = [],
    parts: Annotated[list[PartLine], Field(description="Запчасти и их количество")] = [],
    master: Annotated[str, Field(description="Фамилия мастера; обязательно: без мастера 1С не создаст заказ-наряд. "
                                             "Если пользователь не назвал мастера, спроси его (список: list_masters)")] = "",
) -> dict:
    """Создать заказ-наряд в 1С (статус «Открыт», без проведения). Меняет данные: перед выполнением система спросит подтверждение у пользователя."""
    return onec.create_work_order(client, car, services, [p.model_dump() for p in parts], master)


@server.tool(annotations=READ)
@guarded
def list_suppliers() -> dict:
    """Поставщики запчастей (справочник Поставщики, только наименования)."""
    return onec.list_suppliers()


@server.tool(annotations=WRITE)
@guarded
def create_part(
    name: Annotated[str, Field(description="Наименование запчасти, например 'Фильтр масляный Mann W712'")],
    article: Annotated[str, Field(description="Артикул, до 30 символов, например 'FLT-OIL-MANN'")],
    price: Annotated[float, Field(description="Цена продажи за единицу, руб., больше нуля")],
    unit: Annotated[str, Field(description="Единица измерения: шт, л, комплект")] = "шт",
) -> dict:
    """Добавить новую запчасть в справочник Запчасти 1С с нулевым остатком. Остаток на складе появляется
    только поступлением (create_parts_receipt). Перед вызовом проверь get_parts_stock, нет ли уже такой запчасти.
    Меняет данные: перед выполнением система спросит подтверждение у пользователя."""
    return onec.create_part(name, article, price, unit)


@server.tool(annotations=WRITE)
@guarded
def create_parts_receipt(
    supplier: Annotated[str, Field(description="Поставщик из справочника (list_suppliers)")],
    lines: Annotated[list[ReceiptLine], Field(description="Строки: запчасть, количество, закупочная цена")],
    invoice: Annotated[str, Field(description="Номер накладной поставщика; можно пусто")] = "",
) -> dict:
    """Оприходовать запчасти на склад: создать и провести документ «Поступление запчастей» в 1С. Это
    единственный способ увеличить остаток; уменьшить остаток или поменять цену продажи так нельзя.
    Если запчасти нет в справочнике, сначала create_part. Если пользователь не назвал поставщика или
    закупочную цену, спроси. Меняет данные: перед выполнением система спросит подтверждение у пользователя."""
    return onec.create_parts_receipt(supplier, [line.model_dump() for line in lines], invoice)


Value = str | float | int | bool


@server.tool(annotations=WRITE)
@guarded
def create_object(
    object: Annotated[str, Field(description="Справочник или документ из карты системы, например "
                                             "'Справочник.Поставщики', 'Документ.ОплатаОтКлиента'")],
    fields: Annotated[dict[str, Value], Field(description=(
        "Реквизиты: имя реквизита из describe_object → значение. Ссылки указывай наименованием, госномером, "
        "артикулом или номером документа; перечисления значением ('Наличные'); даты ГГГГ-ММ-ДД. "
        "Код, Номер и суммы документа заполняются сами."))],
    tables: Annotated[dict[str, list[dict[str, Value]]] | None, Field(description=(
        "Табличные части документа: имя → список строк {реквизит: значение}, например "
        "{\"Запчасти\": [{\"Запчасть\": \"ENG-PUMP\", \"Количество\": 2, \"Цена\": 2900}]}"))] = None,
) -> dict:
    """Универсальная запись: создать элемент любого справочника или документ 1С по карте системы
    (клиент, автомобиль клиента, поставщик, сотрудник, запчасть, заказ-наряд, поступление запчастей,
    оплата от клиента). Сначала узнай реквизиты и обязательные поля через describe_object. Проверяет
    реквизиты, типы, обязательность и ссылки по карте; документы с известным проведением проводятся
    (поступление увеличивает остатки, оплата уменьшает долг). Поля с персональными данными (телефон,
    e-mail, ИНН, VIN) не записываются. Меняет данные: перед выполнением система спросит подтверждение."""
    return onec.create_object(object, fields, tables)


@server.tool(annotations=WRITE)
@guarded
def update_object(
    object: Annotated[str, Field(description="Справочник из карты системы, например 'Справочник.Запчасти'")],
    key: Annotated[str, Field(description="Какой элемент изменить: наименование, артикул или госномер")],
    fields: Annotated[dict[str, Value], Field(description="Новые значения реквизитов: имя реквизита → значение")],
) -> dict:
    """Универсальная запись: изменить реквизиты элемента справочника 1С (например, цену продажи запчасти,
    должность сотрудника, модель автомобиля). Документы так не меняются (статус заказ-наряда меняет
    set_work_order_status, цену услуги set_service_price). Меняет данные: перед выполнением система спросит подтверждение у пользователя."""
    return onec.update_object(object, key, fields)


@server.tool(annotations=WRITE)
@guarded
def set_work_order_status(
    number: Annotated[str, Field(description="Номер заказ-наряда, например '30' или '00000000030'")],
    status: Annotated[str, Field(description="Новый статус: 'Открыт', 'В работе' или 'Выполнен'")],
) -> dict:
    """Сменить статус заказ-наряда: взять в работу, вернуть в «Открыт» или закрыть («Выполнен»).
    «Выполнен» проводит документ: 1С списывает запчасти со склада, записывает продажи и долг клиента
    на сумму документа; если запчастей не хватает, документ не проводится и статус не меняется.
    Выполненный проведённый заказ-наряд этим инструментом не меняется (отмена проведения только вручную в 1С).
    Состав документа (услуги, запчасти) инструмент не меняет. Меняет данные: перед выполнением система
    спросит подтверждение у пользователя."""
    return onec.set_work_order_status(number, status)


@server.tool(annotations=WRITE)
@guarded
def set_service_price(
    service: Annotated[str, Field(description="Наименование услуги из прейскуранта, например 'Замена ремня ГРМ'")],
    price: Annotated[float, Field(description="Новая цена, руб., больше нуля")],
    date: Annotated[str, Field(description="С какой даты действует цена, ГГГГ-ММ-ДД; пусто — с сегодняшнего дня")] = "",
) -> dict:
    """Изменить цену услуги в прейскуранте: запись в регистр сведений ЦеныУслуг с даты начала действия.
    История цен сохраняется; задним числом цену не изменить (по ней уже заполнены документы). Уже созданные
    заказ-наряды не меняются, новая цена попадает в новые. Цена запчасти меняется не здесь, а реквизитом
    ЦенаПродажи (update_object). Меняет данные: перед выполнением система спросит подтверждение у пользователя."""
    return onec.set_service_price(service, price, date)


@server.tool(annotations=READ)
def check_write(
    tool: Annotated[str, Field(description="Имя инструмента записи")],
    args: Annotated[dict, Field(description="Аргументы, с которыми его собираются вызвать")],
) -> dict:
    """Служебный: проверка записи по карте системы без изменения данных. Вызывается ядром агента до
    проверяющего и подтверждения человеком, чтобы не спрашивать подтверждение для заведомо неверных данных."""
    denied = ACCESS.denied(tool, args or {})
    if denied is not None:
        return denied
    try:
        if tool == "create_object":
            return onec.create_object(args.get("object", ""), args.get("fields") or {}, args.get("tables"), dry_run=True)
        if tool == "update_object":
            return onec.update_object(args.get("object", ""), args.get("key", ""), args.get("fields") or {},
                                      dry_run=True)
        if tool == "set_work_order_status":
            return onec.set_work_order_status(args.get("number", ""), args.get("status", ""), dry_run=True)
        if tool == "set_service_price":
            return onec.set_service_price(args.get("service", ""), args.get("price"), args.get("date", ""), dry_run=True)
        # на настоящей 1С отдельные инструменты записи тоже проверяются заранее (ПроверитьЗаполнение)
        if ON_COM and tool == "create_work_order":
            return onec.create_work_order(args.get("client", ""), args.get("car", ""), args.get("services") or [],
                                          args.get("parts") or [], args.get("master", ""), dry_run=True)
        if ON_COM and tool == "create_part":
            return onec.create_part(args.get("name", ""), args.get("article", ""), args.get("price"),
                                    args.get("unit", "шт"), dry_run=True)
        if ON_COM and tool == "create_parts_receipt":
            return onec.create_parts_receipt(args.get("supplier", ""), args.get("lines") or [], args.get("invoice", ""),
                                             dry_run=True)
    except (KeyError, TypeError, AttributeError) as exc:
        return {"ошибка": f"Некорректные аргументы: {exc}"}
    return {"проверка": "не требуется"}


if __name__ == "__main__":
    _start_freshness_check()
    server.run()  # транспорт stdio
