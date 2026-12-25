"""Тестовая заглушка 1С по образцу конфигурации «Автосервис» (курсовой проект).

Объекты и правила повторяют конфигурацию (выгрузка в D:\\6 семестр\\kursovaya\\src):
справочники Клиенты, Автомобили, Запчасти, Услуги, Сотрудники; регистр ОстаткиЗапчастей;
регистр ВзаиморасчетыСКлиентами; регистр сведений ЦеныУслуг; документ ЗаказНаряд.
Данные взяты из модуля ДемоДанные и журнала заполнения базы (часть клиентов, вымышленные лица),
остатки приблизительные.

Агенты обращаются к этим функциям только через MCP-сервер (mcp_1c_server.py). Набор функций
модуля и есть интерфейс к 1С: реализация через COM или OData должна давать те же функции
с теми же ответами.

Контакты клиентов (телефон, e-mail) и VIN в ответы не попадают: агентам они не нужны,
а ответы инструментов уходят во внешнюю модель.
"""

import json
import os
from datetime import date
from pathlib import Path

# Справочник Сотрудники (мастер-приёмщик заказ-наряды не выполняет).
MASTERS = [
    {"наименование": "Сидоров Андрей Николаевич", "должность": "Мастер-моторист"},
    {"наименование": "Климов Денис Юрьевич", "должность": "Мастер по ходовой части"},
    {"наименование": "Захаров Виктор Павлович", "должность": "Автоэлектрик"},
]

# Справочник Поставщики (ИНН и телефон в ответы не попадают).
SUPPLIERS = [
    {"наименование": "ООО «Автодеталь-Тула»"},
    {"наименование": "ООО «МоторСнаб»"},
]

# Документы ПоступлениеЗапчастей, созданные агентом (начальное поступление от 01.07.2026 есть только в демо-базе).
RECEIPTS: list[dict] = []

# Документы ОплатаОтКлиента, созданные агентом, и изменения реквизитов справочников (универсальная запись).
PAYMENTS: list[dict] = []
CHANGES: list[dict] = []
# Смены статуса заказ-нарядов через агента (перевод в «Выполнен» = проведение).
STATUS_CHANGES: list[dict] = []
# Новые цены услуг через агента (записи регистра сведений ЦеныУслуг: услуга, цена, дата начала действия).
PRICE_CHANGES: list[dict] = []

# Справочник Услуги (группа, наименование, цена по прейскуранту с 01.07.2026).
_SERVICES = [
    ("Техническое обслуживание", "Замена моторного масла", 800),
    ("Техническое обслуживание", "Замена масляного фильтра", 400),
    ("Техническое обслуживание", "Замена воздушного фильтра", 400),
    ("Техническое обслуживание", "Замена салонного фильтра", 500),
    ("Техническое обслуживание", "Комплексное ТО", 3500),
    ("Двигатель", "Компьютерная диагностика", 1200),
    ("Двигатель", "Замена свечей зажигания", 900),
    ("Двигатель", "Замена ремня ГРМ", 6500),
    ("Двигатель", "Замена помпы", 4000),
    ("Двигатель", "Промывка инжектора", 2500),
    ("Ходовая часть", "Диагностика подвески", 800),
    ("Ходовая часть", "Замена передних тормозных колодок", 1200),
    ("Ходовая часть", "Замена тормозных дисков", 2400),
    ("Ходовая часть", "Замена амортизатора", 2000),
    ("Ходовая часть", "Замена шаровой опоры", 1800),
    ("Электрика", "Замена аккумулятора", 500),
    ("Электрика", "Диагностика электрооборудования", 1500),
    ("Электрика", "Замена генератора", 3000),
    ("Электрика", "Замена ламп фар", 400),
    ("Электрика", "Ремонт стартера", 3500),
    ("Шиномонтаж и прочее", "Шиномонтаж (комплект)", 2400),
    ("Шиномонтаж и прочее", "Балансировка колёс (комплект)", 1200),
    ("Шиномонтаж и прочее", "Развал-схождение", 2000),
    ("Шиномонтаж и прочее", "Заправка кондиционера", 2500),
    ("Шиномонтаж и прочее", "Мойка двигателя", 1000),
]


def _current_price(group: str, price: int) -> int:
    """Регистр ЦеныУслуг: с 15.09.2026 работы по ТО и двигателю подорожали на 10 % (округление до 50 руб.)."""
    if group in {"Техническое обслуживание", "Двигатель"}:
        return round(price * 1.1 / 50) * 50
    return price


SERVICES = [
    {"наименование": name, "группа": group, "цена": _current_price(group, price)}
    for group, name, price in _SERVICES
]

# Справочник Запчасти и остатки по регистру ОстаткиЗапчастей.
PARTS = [
    {"наименование": n, "артикул": a, "цена": p, "остаток": q}
    for n, a, p, q in [
        ("Масло моторное 5W-40, 4 л", "OIL-5W40-4", 2900, 14),
        ("Масло моторное 5W-30, 4 л", "OIL-5W30-4", 3200, 9),
        ("Антифриз G12, 5 л", "AF-G12-5", 1300, 8),
        ("Тормозная жидкость DOT-4, 1 л", "BF-DOT4-1", 450, 7),
        ("Фильтр масляный", "FLT-OIL", 450, 18),
        ("Фильтр воздушный", "FLT-AIR", 650, 19),
        ("Фильтр салонный", "FLT-CAB", 700, 14),
        ("Фильтр топливный", "FLT-FUEL", 900, 8),
        ("Колодки тормозные передние", "BRK-PAD-F", 2400, 3),
        ("Колодки тормозные задние", "BRK-PAD-R", 2100, 8),
        ("Диск тормозной передний", "BRK-DSC-F", 3200, 8),
        ("Свеча зажигания", "ENG-SPARK", 450, 24),
        ("Ремень ГРМ", "ENG-TBELT", 3500, 2),
        ("Ролик натяжной ГРМ", "ENG-TROLL", 1800, 2),
        ("Помпа водяная", "ENG-PUMP", 4200, 1),
        ("Ремень генератора", "ENG-ABELT", 1200, 5),
        ("Амортизатор передний", "SUS-SHOCK-F", 4800, 6),
        ("Опора шаровая", "SUS-BJOINT", 1600, 4),
        ("Стойка стабилизатора", "SUS-LINK", 900, 6),
        ("Аккумулятор 60 Ач", "EL-BAT60", 7500, 3),
        ("Лампа H4", "EL-H4", 350, 16),
        ("Лампа H7", "EL-H7", 380, 20),
        ("Генератор", "EL-ALT", 14500, 2),
    ]
]

# Цены запчастей до изменений через агента: по ним считаны строки старых заказ-нарядов.
BASE_PART_PRICES = {p["наименование"]: p["цена"] for p in PARTS}

# Справочник Клиенты с подчинённым справочником Автомобили.
CLIENTS = [
    {"наименование": "Иванов Сергей Петрович", "автомобили": [
        {"марка": "Lada", "модель": "Vesta", "госномер": "А123ВС71"},
        {"марка": "Renault", "модель": "Logan", "госномер": "Е456КМ71"},
    ]},
    {"наименование": "Кузнецова Анна Викторовна", "автомобили": [
        {"марка": "Kia", "модель": "Rio", "госномер": "О777ТТ71"},
    ]},
    {"наименование": "Смирнов Алексей Игоревич", "автомобили": [
        {"марка": "Hyundai", "модель": "Solaris", "госномер": "М234ОР71"},
    ]},
    {"наименование": "Васильева Елена Сергеевна", "автомобили": [
        {"марка": "Toyota", "модель": "Camry", "госномер": "В555АВ71"},
    ]},
    {"наименование": "Новиков Павел Евгеньевич", "автомобили": [
        {"марка": "Ford", "модель": "Focus", "госномер": "Р246ТУ71"},
        {"марка": "Nissan", "модель": "Qashqai", "госномер": "С135ХА71"},
    ]},
    {"наименование": "ООО «ТулаСтройТранс»", "автомобили": [
        {"марка": "ГАЗ", "модель": "ГАЗель Next", "госномер": "А001АА71"},
    ]},
]

# Документы ЗаказНаряд: выполненные с неоплаченным долгом (регистр ВзаиморасчетыСКлиентами) и незакрытые.
WORK_ORDERS: list[dict] = [
    {"номер": "00000000005", "дата": "2026-08-07", "клиент": "Васильева Елена Сергеевна",
     "автомобиль": "В555АВ71", "статус": "Выполнен", "сумма": 4550, "долг": 4550},
    {"номер": "00000000008", "дата": "2026-08-15", "клиент": "Иванов Сергей Петрович",
     "автомобиль": "А123ВС71", "статус": "Выполнен", "сумма": 4550, "долг": 4550},
    {"номер": "00000000011", "дата": "2026-08-21", "клиент": "Кузнецова Анна Викторовна",
     "автомобиль": "О777ТТ71", "статус": "Выполнен", "сумма": 3900, "долг": 3900},
    {"номер": "00000000013", "дата": "2026-08-27", "клиент": "Васильева Елена Сергеевна",
     "автомобиль": "В555АВ71", "статус": "Выполнен", "сумма": 4550, "долг": 4550},
    {"номер": "00000000041", "дата": "2026-10-12", "клиент": "Смирнов Алексей Игоревич",
     "автомобиль": "М234ОР71", "статус": "Открыт", "сумма": 1200, "долг": 0},
    {"номер": "00000000042", "дата": "2026-10-12", "клиент": "Новиков Павел Евгеньевич",
     "автомобиль": "С135ХА71", "статус": "В работе", "сумма": 2000, "долг": 0},
]


def _norm(text: str) -> str:
    return " ".join(text.lower().replace("ё", "е").replace("«", "").replace("»", "").split())


def _stems(text: str) -> list[str]:
    """Грубые основы слов запроса, чтобы «колодок» находило «колодки», а «Иванова» находило «Иванов»."""
    return [w[: max(4, len(w) - 2)] if len(w) > 4 else w for w in _norm(text).split()]


def _matches(query: str, *fields: str) -> bool:
    haystack = _norm(" ".join(fields)).replace(" ", "")
    return all(stem.replace(" ", "") in haystack for stem in _stems(query))


def _client_words(name: str, query_words: int) -> list[str]:
    """Слова наименования, по которым ищется клиент.

    Отчество физлица учитывается, только если в запросе полное ФИО: иначе «Петров» нашёл бы «Петровича».
    """
    words = _norm(name).split()
    if len(words) == 3 and words[0] not in {"ооо", "ип", "ао", "пао"} and query_words < 3:
        return words[:2]
    return words


def _find_client(name: str) -> dict | None:
    """Поиск клиента по наименованию (каждое слово запроса — начало слова наименования) или госномеру."""
    query = _norm(name).replace(" ", "")
    for client in CLIENTS:
        if query in (_norm(car["госномер"]) for car in client["автомобили"]):
            return client
    stems = _stems(name)
    for client in CLIENTS:
        words = _client_words(client["наименование"], len(stems))
        if all(any(w.startswith(stem) for w in words) for stem in stems):
            return client
    return None


def _find_one(items: list[dict], query: str, *keys: str) -> tuple[dict | None, list[str]]:
    """Возвращает (найденный элемент, список кандидатов); элемент найден, только если кандидат один."""
    exact = [i for i in items if any(_norm(i[k]) == _norm(query) for k in keys)]
    found = exact or [i for i in items if _matches(query, *(i[k] for k in keys))]
    return (found[0] if len(found) == 1 else None), [i["наименование"] for i in found]


def get_parts_stock(part: str = "") -> dict:
    """Остатки запчастей: все позиции, подходящие под запрос (по наименованию или артикулу)."""
    rows = [p for p in PARTS if not part or _matches(part, p["наименование"], p["артикул"])]
    if not rows:
        return {"ошибка": f"Запчасть '{part}' не найдена"}
    return {"запчасти": rows}


def service_price(name: str, day: str | None = None) -> float:
    """Цена услуги на дату (срез последних регистра ЦеныУслуг с учётом записей агента)."""
    day = day or date.today().isoformat()
    base = next(s["цена"] for s in SERVICES if s["наименование"] == name)
    later = [c for c in PRICE_CHANGES if c["услуга"] == name and c["дата"] <= day]
    return max(later, key=lambda c: (c["дата"], PRICE_CHANGES.index(c)))["цена"] if later else base


def get_services(query: str = "") -> dict:
    """Услуги с текущей ценой по прейскуранту (регистр ЦеныУслуг)."""
    rows = [{**s, "цена": service_price(s["наименование"])} for s in SERVICES
            if not query or _matches(query, s["наименование"], s["группа"])]
    if not rows:
        return {"ошибка": f"Услуга '{query}' не найдена", "группы": sorted({s["группа"] for s in SERVICES})}
    return {"услуги": rows}


def find_client(name: str) -> dict:
    """Карточка клиента: автомобили, долги по заказ-нарядам, незакрытые заказ-наряды."""
    client = _find_client(name)
    if client is None:
        return {"ошибка": f"Клиент '{name}' не найден"}
    orders = [o for o in WORK_ORDERS if o["клиент"] == client["наименование"]]
    debts = [{"заказ_наряд": o["номер"], "дата": o["дата"], "долг": o["долг"]} for o in orders if o["долг"] > 0]
    open_orders = [
        {"заказ_наряд": o["номер"], "дата": o["дата"], "автомобиль": o["автомобиль"], "статус": o["статус"]}
        for o in orders
        if o["статус"] != "Выполнен"
    ]
    return {
        "наименование": client["наименование"],
        "автомобили": client["автомобили"],
        "долг_всего": sum(d["долг"] for d in debts),
        "долги": debts,
        "незакрытые_заказ_наряды": open_orders,
    }


def list_debtors() -> dict:
    """Дебиторская задолженность клиентов по выполненным заказ-нарядам (остатки регистра ВзаиморасчетыСКлиентами)."""
    by_client: dict[str, list[dict]] = {}
    for o in WORK_ORDERS:
        if o["долг"] > 0:
            by_client.setdefault(o["клиент"], []).append(
                {"заказ_наряд": o["номер"], "дата": o["дата"], "долг": o["долг"]})
    debtors = [
        {"клиент": name, "долг_всего": sum(d["долг"] for d in debts), "долги": debts}
        for name, debts in by_client.items()
    ]
    debtors.sort(key=lambda d: d["долг_всего"], reverse=True)
    return {"должники": debtors, "итого": sum(d["долг_всего"] for d in debtors)}


def list_masters() -> dict:
    return {"мастера": MASTERS}


def _order_head(o: dict) -> dict:
    head = {k: o[k] for k in ("номер", "дата", "клиент", "автомобиль", "статус", "сумма", "долг")}
    car = next((c for c in _all_cars() if c["госномер"] == o["автомобиль"]), None)
    if car is not None:
        head["марка_модель"] = f"{car['марка']} {car['модель']}".strip()
    return head | ({"мастер": o["мастер"]} if o.get("мастер") else {})


def list_work_orders(client: str = "", status: str = "") -> dict:
    """Журнал документов ЗаказНаряд, новые сверху. Отбор по клиенту (фамилия или госномер) и статусу."""
    orders = WORK_ORDERS
    if client:
        c = _find_client(client)
        if c is not None:
            orders = [o for o in orders if o["клиент"] == c["наименование"]]
        else:
            orders = [o for o in orders if _matches(client, o["автомобиль"])]
    if status:
        orders = [o for o in orders if _norm(status) in _norm(o["статус"])]
    orders = sorted(orders, key=lambda o: o["номер"], reverse=True)
    return {"заказ_наряды": [_order_head(o) for o in orders], "всего": len(orders)}


def get_work_order(number: str) -> dict:
    """Документ ЗаказНаряд целиком: шапка, услуги и запчасти (если они известны заглушке)."""
    digits = "".join(ch for ch in number if ch.isdigit())
    if not digits:
        return {"ошибка": "Укажите номер заказ-наряда"}
    full = f"{int(digits):011d}"
    order = next((o for o in WORK_ORDERS if o["номер"] == full), None)
    if order is None:
        return {"ошибка": f"Заказ-наряд {full} не найден"}
    result = _order_head(order)
    for key in ("услуги", "запчасти"):
        if key in order:
            result[key] = order[key]
    return {"заказ_наряд": result}


# Созданные агентом объекты (заказ-наряды, запчасти, поступления) сохраняются в файл, чтобы переживать
# перезапуск приложения. Удалите файл, чтобы вернуть заглушку к исходным данным.
# FAKE_1C_CREATED задаёт другой файл (тесты работают на исходных данных, не трогая созданное агентом).
CREATED_PATH = Path(os.environ.get("FAKE_1C_CREATED") or Path(__file__).resolve().parent / "data" / "fake_1c_created.json")
CREATED_KINDS = ("поставщики", "сотрудники", "клиенты", "автомобили", "запчасти", "изменения",
                 "поступления", "заказ_наряды", "оплаты", "статусы", "цены")


def _read_created() -> dict[str, list[dict]]:
    if not CREATED_PATH.exists():
        return {k: [] for k in CREATED_KINDS}
    raw = json.loads(CREATED_PATH.read_text(encoding="utf-8"))
    if isinstance(raw, list):  # прежний формат: только заказ-наряды
        raw = {"заказ_наряды": raw}
    return {k: raw.get(k, []) for k in CREATED_KINDS}


def _save_created(kind: str, item: dict) -> None:
    created = _read_created()
    created[kind].append(item)
    CREATED_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = CREATED_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(created, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(CREATED_PATH)


def _post_receipt(receipt: dict) -> None:
    """Проведение поступления: приход по регистру ОстаткиЗапчастей."""
    for row in receipt["строки"]:
        part = next(p for p in PARTS if p["наименование"] == row["запчасть"])
        part["остаток"] += row["количество"]


def _load_created() -> None:
    """Подгружает объекты, созданные агентом (в том числе другим процессом). Повторный вызов безопасен."""
    created = _read_created()
    for item in created["поставщики"]:
        if not any(x["наименование"] == item["наименование"] for x in SUPPLIERS):
            SUPPLIERS.append(item)
    for item in created["сотрудники"]:
        if not any(x["наименование"] == item["наименование"] for x in MASTERS):
            MASTERS.append(item)
    for item in created["клиенты"]:
        if not any(x["наименование"] == item["наименование"] for x in CLIENTS):
            CLIENTS.append({**item, "автомобили": []})
    for item in created["автомобили"]:
        if not any(c["госномер"] == item["госномер"] for x in CLIENTS for c in x["автомобили"]):
            owner = next(x for x in CLIENTS if x["наименование"] == item["владелец"])
            owner["автомобили"].append({k: v for k, v in item.items() if k != "владелец"})
    known_parts = {p["наименование"] for p in PARTS}
    for part in created["запчасти"]:
        if part["наименование"] not in known_parts:
            PARTS.append({**part, "остаток": 0})
    applied = {c["id"] for c in CHANGES}
    for change in created["изменения"]:
        if change["id"] not in applied:
            _apply_change(change)
    known_receipts = {r["номер"] for r in RECEIPTS}
    for receipt in created["поступления"]:
        if receipt["номер"] not in known_receipts:
            RECEIPTS.append(receipt)
            _post_receipt(receipt)
    known = {o["номер"] for o in WORK_ORDERS}
    for order in created["заказ_наряды"]:
        if order["номер"] not in known:
            WORK_ORDERS.append(order)
    known_payments = {x["номер"] for x in PAYMENTS}
    for payment in created["оплаты"]:
        if payment["номер"] not in known_payments:
            _post_payment(payment)
    applied_prices = {c["id"] for c in PRICE_CHANGES}
    for change in created["цены"]:
        if change["id"] not in applied_prices:
            PRICE_CHANGES.append(change)
    applied_statuses = {c["id"] for c in STATUS_CHANGES}
    for change in created["статусы"]:
        if change["id"] not in applied_statuses:
            _apply_status(change)


def create_work_order(
    client: str,
    car: str = "",
    services: list[str] | None = None,
    parts: list[dict] | None = None,
    master: str = "",
    mileage: int | None = None,
) -> dict:
    """Создаёт документ ЗаказНаряд в статусе «Открыт» (без проведения, учёт не меняется).

    Изменяет данные, поэтому вызывается только после подтверждения человеком.
    Проверки повторяют модуль объекта ЗаказНаряд: автомобиль должен принадлежать клиенту,
    в документе должна быть хотя бы одна услуга или запчасть, мастер обязателен. Остаток запчастей, как и в 1С,
    проверяется только при проведении выполненного заказ-наряда.
    """
    services = services or []
    parts = parts or []
    c = _find_client(client)
    if c is None:
        return {"ошибка": f"Клиент '{client}' не найден"}

    cars = c["автомобили"]
    if car:
        chosen = [x for x in cars if _matches(car, x["марка"], x["модель"], x["госномер"])]
        if not chosen:
            owner = next((o for o in CLIENTS for x in o["автомобили"] if _matches(car, x["госномер"])), None)
            if owner is not None:
                return {"ошибка": f"Автомобиль {car} принадлежит другому клиенту."}
            return {"ошибка": f"У клиента нет автомобиля '{car}'", "автомобили_клиента": cars}
    else:
        chosen = cars
    if len(chosen) != 1:
        return {"ошибка": "Уточните автомобиль", "автомобили_клиента": cars}
    auto = chosen[0]

    if not services and not parts:
        return {"ошибка": "Добавьте хотя бы одну услугу или запчасть."}

    service_rows = []
    for name in services:
        s, candidates = _find_one(SERVICES, name, "наименование")
        if s is None:
            return {"ошибка": f"Услуга '{name}' не найдена или неоднозначна", "варианты": candidates}
        price = service_price(s["наименование"])
        service_rows.append({"услуга": s["наименование"], "количество": 1, "цена": price, "сумма": price})

    part_rows = []
    for row in parts:
        name, qty = str(row.get("part", "")), row.get("quantity", 0)
        if not isinstance(qty, int) or qty <= 0:
            return {"ошибка": f"Количество запчасти '{name}' должно быть целым числом больше нуля"}
        p, candidates = _find_one(PARTS, name, "наименование", "артикул")
        if p is None:
            return {"ошибка": f"Запчасть '{name}' не найдена или неоднозначна", "варианты": candidates}
        part_rows.append({"запчасть": p["наименование"], "количество": qty, "цена": p["цена"], "сумма": p["цена"] * qty})

    # в конфигурации реквизит Мастер обязателен: настоящая 1С отклоняет документ без него
    # (ПроверитьЗаполнение), заглушка повторяет это
    if not master:
        return {"ошибка": "Заказ-наряды: не заполнены обязательные реквизиты: Мастер.",
                "мастера": [m["наименование"] for m in MASTERS]}
    m, candidates = _find_one(MASTERS, master, "наименование", "должность")
    if m is None:
        return {"ошибка": f"Мастер '{master}' не найден или неоднозначен", "варианты": candidates}
    master_name = m["наименование"]

    number = f"{max(int(o['номер']) for o in WORK_ORDERS) + 1:011d}"
    total = sum(r["сумма"] for r in service_rows + part_rows)
    order = {
        "номер": number, "дата": date.today().isoformat(), "клиент": c["наименование"],
        "автомобиль": auto["госномер"], "статус": "Открыт", "сумма": total, "долг": 0,
        "мастер": master_name, "услуги": service_rows, "запчасти": part_rows,
    }
    if mileage is not None:
        order["пробег"] = mileage
    WORK_ORDERS.append(order)
    _save_created("заказ_наряды", order)
    return {
        "создан_заказ_наряд": {
            "номер": number,
            "статус": "Открыт",
            "клиент": c["наименование"],
            "автомобиль": f"{auto['марка']} {auto['модель']} ({auto['госномер']})",
            "мастер": master_name,
            "услуги": service_rows,
            "запчасти": part_rows,
            "сумма_документа": total,
        }
    }


def list_suppliers() -> dict:
    """Справочник Поставщики (только наименования)."""
    return {"поставщики": [s["наименование"] for s in SUPPLIERS]}


def _price(value) -> float | None:
    """Цена: число больше нуля, не больше двух знаков после запятой; иначе None."""
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value <= 0:
        return None
    value = round(float(value), 2)
    return int(value) if value.is_integer() else value


def create_part(name: str, article: str, price: float, unit: str = "шт") -> dict:
    """Создаёт элемент справочника Запчасти с нулевым остатком.

    Изменяет данные, поэтому вызывается только после подтверждения человеком. Остаток появляется
    только документом ПоступлениеЗапчастей. Проверки: наименование и артикул заполнены и не повторяют
    существующие (в 1С это не запрещено, но дубль номенклатуры ломает учёт), цена продажи больше нуля.
    """
    name, article, unit = name.strip(), article.strip().upper(), (unit or "шт").strip()
    if not name or not article:
        return {"ошибка": "Заполните наименование и артикул запчасти."}
    if len(article) > 30 or len(unit) > 10:
        return {"ошибка": "Артикул не длиннее 30 символов, единица измерения не длиннее 10."}
    cost = _price(price)
    if cost is None:
        return {"ошибка": "Цена продажи должна быть числом больше нуля."}
    same = [p["наименование"] for p in PARTS if p["артикул"].upper() == article or _norm(p["наименование"]) == _norm(name)]
    if same:
        return {"ошибка": "Такая запчасть уже есть в справочнике (совпадает артикул или наименование).",
                "найдено": same}
    part = {"наименование": name, "артикул": article, "цена": cost, "единица": unit}
    PARTS.append({**part, "остаток": 0})
    _save_created("запчасти", part)
    return {"создана_запчасть": {**part, "остаток": 0}}


def create_parts_receipt(supplier: str, lines: list[dict], invoice: str = "") -> dict:
    """Создаёт и проводит документ ПоступлениеЗапчастей: приход по регистру ОстаткиЗапчастей.

    Изменяет данные, поэтому вызывается только после подтверждения человеком. Проверки повторяют
    документ: поставщик заполнен, в каждой строке запчасть, количество и цена; сумма строки =
    количество × цена, сумма документа = итог строк.
    """
    s, candidates = _find_one(SUPPLIERS, supplier, "наименование") if supplier.strip() else (None, [])
    if s is None:
        return {"ошибка": f"Поставщик '{supplier}' не найден или неоднозначен",
                "варианты": candidates or [x["наименование"] for x in SUPPLIERS]}
    if not lines:
        return {"ошибка": "Добавьте хотя бы одну строку с запчастью."}
    rows = []
    for line in lines:
        name, qty = str(line.get("part", "")), line.get("quantity", 0)
        p, candidates = _find_one(PARTS, name, "наименование", "артикул")
        if p is None:
            return {"ошибка": f"Запчасть '{name}' не найдена или неоднозначна", "варианты": candidates}
        if isinstance(qty, bool) or not isinstance(qty, int) or qty <= 0:
            return {"ошибка": f"Количество запчасти '{p['наименование']}' должно быть целым числом больше нуля"}
        cost = _price(line.get("cost"))
        if cost is None:
            return {"ошибка": f"Закупочная цена запчасти '{p['наименование']}' должна быть числом больше нуля"}
        rows.append({"запчасть": p["наименование"], "количество": qty, "цена": cost,
                     "сумма": round(qty * cost, 2)})
    number = f"{len(RECEIPTS) + 2:011d}"  # 00000000001 — начальное поступление от 01.07.2026
    receipt = {"номер": number, "дата": date.today().isoformat(), "поставщик": s["наименование"],
               "накладная": invoice.strip()[:20], "строки": rows,
               "сумма": round(sum(r["сумма"] for r in rows), 2)}
    RECEIPTS.append(receipt)
    _post_receipt(receipt)
    _save_created("поступления", receipt)
    stock = {r["запчасть"]: next(p["остаток"] for p in PARTS if p["наименование"] == r["запчасть"]) for r in rows}
    return {"проведено_поступление": receipt, "остатки_после": stock}


# ---------- универсальная запись по карте системы ----------
# Проверки по карте делает object_writer, здесь только хранилище заглушки: поиск ссылок и запись
# в списки выше. В настоящей 1С этот слой заменяется вызовами COM (СоздатьЭлемент, СоздатьДокумент,
# Записать), а проверки модулей объектов и проведение выполняет сама 1С.

_map_cache: dict = {}


def _system_map() -> dict:
    import system_map as sm

    mtime = sm.MAP_PATH.stat().st_mtime if sm.MAP_PATH.exists() else None
    if _map_cache.get("mtime") != mtime:
        _map_cache.update(mtime=mtime, data=sm.load_map())
    return _map_cache["data"]


def _pick(items: list[dict], value: str, *keys: str, what: str) -> dict:
    from object_writer import WriteError

    found, candidates = _find_one(items, value, *keys)
    if found is None:
        raise WriteError(f"{what} '{value}' не найден или неоднозначен.", варианты=candidates[:10])
    return found


def _all_cars() -> list[dict]:
    return [{**car, "наименование": f"{car['марка']} {car['модель']} ({car['госномер']})", "владелец": c["наименование"]}
            for c in CLIENTS for car in c["автомобили"]]


def _lookup(type_name: str, value: str) -> str:
    """Ссылка по представлению: наименование, артикул, госномер или номер документа."""
    from object_writer import WriteError

    if type_name == "Справочник.Клиенты":
        exact = next((c for c in CLIENTS if _norm(c["наименование"]) == _norm(value)), None)
        found = exact or _find_client(value)
        if found is None:
            raise WriteError(f"Клиент '{value}' не найден.")
        return found["наименование"]
    if type_name == "Справочник.Автомобили":
        return _pick(_all_cars(), value, "наименование", "госномер", what="Автомобиль")["госномер"]
    if type_name == "Справочник.Сотрудники":
        return _pick(MASTERS, value, "наименование", "должность", what="Сотрудник")["наименование"]
    if type_name == "Справочник.Запчасти":
        return _pick(PARTS, value, "наименование", "артикул", what="Запчасть")["наименование"]
    if type_name == "Справочник.Поставщики":
        return _pick(SUPPLIERS, value, "наименование", what="Поставщик")["наименование"]
    if type_name == "Справочник.Услуги":
        groups = [{"наименование": g} for g in dict.fromkeys(s["группа"] for s in SERVICES)]
        return _pick(SERVICES + groups, value, "наименование", what="Услуга")["наименование"]
    if type_name == "Документ.ЗаказНаряд":
        number = value.split()[-1].lstrip("№").strip()
        full = number.zfill(11) if number.isdigit() else number
        if not any(o["номер"] == full for o in WORK_ORDERS):
            raise WriteError(f"Заказ-наряд {value} не найден.")
        return full
    raise WriteError(f"Ссылки на {type_name} на заглушке не поддерживаются.")


def _duplicate(items: list[dict], name: str, what: str) -> dict | None:
    same = [x["наименование"] for x in items if _norm(x["наименование"]) == _norm(name)]
    return {"ошибка": f"{what} «{name}» уже есть в справочнике.", "найдено": same} if same else None


def _post_payment(payment: dict) -> None:
    """Проведение оплаты: расход по регистру ВзаиморасчетыСКлиентами (долг по заказ-наряду уменьшается)."""
    order = next(o for o in WORK_ORDERS if o["номер"] == payment["заказ_наряд"])
    debt = round(order["долг"] - payment["сумма"], 2)
    order["долг"] = int(debt) if float(debt).is_integer() else debt
    PAYMENTS.append(payment)


def create_payment(client: str, order: str, form: str, amount: float) -> dict:
    """Документ ОплатаОтКлиента с проведением. Проверки модуля объекта: заказ-наряд того же клиента,
    сумма больше нуля и не больше долга по заказ-наряду."""
    o = next(x for x in WORK_ORDERS if x["номер"] == order)
    if o["клиент"] != client:
        return {"ошибка": f"Заказ-наряд {order} оформлен на другого клиента ({o['клиент']})."}
    if amount <= 0:
        return {"ошибка": "Сумма оплаты должна быть больше нуля."}
    if amount > o["долг"]:
        return {"ошибка": f"Сумма оплаты {amount} больше долга по заказ-наряду ({o['долг']}). "
                          "Такую оплату провести нельзя."}
    payment = {"номер": f"{len(PAYMENTS) + 1:011d}", "дата": date.today().isoformat(), "клиент": client,
               "заказ_наряд": order, "форма_оплаты": form, "сумма": amount}
    _post_payment(payment)
    _save_created("оплаты", payment)
    return {"проведена_оплата": payment, "остаток_долга_по_заказ_наряду": o["долг"]}


# реквизиты справочников, которые заглушка умеет менять: объект -> {реквизит карты: ключ в списке}
_UPDATABLE = {
    "Справочник.Запчасти": {"Артикул": "артикул", "ЦенаПродажи": "цена", "ЕдиницаИзмерения": "единица"},
    "Справочник.Автомобили": {"Марка": "марка", "Модель": "модель", "ГодВыпуска": "год"},
    "Справочник.Сотрудники": {"Должность": "должность"},
}


def _target(object_name: str, key: str) -> dict:
    if object_name == "Справочник.Запчасти":
        return next(p for p in PARTS if p["наименование"] == key)
    if object_name == "Справочник.Автомобили":
        return next(car for c in CLIENTS for car in c["автомобили"] if car["госномер"] == key)
    return next(m for m in MASTERS if m["наименование"] == key)


def _apply_change(change: dict) -> None:
    item = _target(change["объект"], change["ключ"])
    for field_name, value in change["реквизиты"].items():
        item[_UPDATABLE[change["объект"]][field_name]] = value
    CHANGES.append(change)


def _precheck(s, f: dict) -> dict | None:
    """Проверки, которые не меняют данные: дубли, уникальность госномера, оплата, поддержка объекта."""
    name = f.get("Наименование")
    if s.name == "Справочник.Клиенты":
        if not name:
            return {"ошибка": "Клиенты: заполните наименование (ФИО или название организации)."}
        return _duplicate(CLIENTS, name, "Клиент")
    if s.name == "Справочник.Поставщики":
        return _duplicate(SUPPLIERS, name, "Поставщик")
    if s.name == "Справочник.Сотрудники":
        return _duplicate(MASTERS, name, "Сотрудник")
    if s.name == "Справочник.Автомобили":
        plate = f["ГосНомер"].replace(" ", "").upper()
        other = next((c for c in _all_cars() if _norm(c["госномер"]) == _norm(plate)), None)
        if other is not None:
            return {"ошибка": f"Автомобиль с госномером {plate} уже есть: {other['наименование']}."}
        return None
    if s.name == "Документ.ЗаказНаряд":
        if f.get("Статус") not in (None, "Открыт"):
            return {"ошибка": "Новый заказ-наряд создаётся в статусе «Открыт». Статус меняется по ходу работ (set_work_order_status)."}
        return None
    if s.name == "Документ.ОплатаОтКлиента":
        o = next(x for x in WORK_ORDERS if x["номер"] == f["ЗаказНаряд"])
        if o["клиент"] != f["Клиент"]:
            return {"ошибка": f"Заказ-наряд {o['номер']} оформлен на другого клиента ({o['клиент']})."}
        if f["Сумма"] <= 0 or f["Сумма"] > o["долг"]:
            return {"ошибка": f"Сумма оплаты должна быть больше нуля и не больше долга по заказ-наряду ({o['долг']})."}
        return None
    if s.name in ("Справочник.Запчасти", "Документ.ПоступлениеЗапчастей"):
        return None
    reason = " (цена новой услуги хранится в регистре ЦеныУслуг)" if s.name == "Справочник.Услуги" else ""
    return {"ошибка": f"{s.synonym}: на заглушке запись этого объекта не поддерживается{reason}. "
                      "В настоящей 1С через COM запись будет доступна."}


def create_object(object_name: str, fields: dict, tables: dict | None = None, dry_run: bool = False) -> dict:
    """Создаёт элемент справочника или документ по карте системы (универсальная запись).
    dry_run=True только проверяет данные (до подтверждения человеком) и ничего не записывает."""
    import object_writer as ow

    try:
        s, v = ow.prepare_create(_system_map(), object_name, fields, tables, _lookup)
    except ow.WriteError as exc:
        return exc.as_result()
    f, t = v["реквизиты"], v["табличные_части"]
    name = f.get("Наименование")
    problem = _precheck(s, f)
    if problem is not None:
        return {"объект": s.name, **problem}
    if dry_run:
        return {"проверка": "пройдена", "объект": s.name, **v}
    if s.name == "Справочник.Клиенты":
        CLIENTS.append({"наименование": name, "автомобили": []})
        _save_created("клиенты", {"наименование": name})
        result = {"создан": {"клиент": name}}
    elif s.name == "Справочник.Поставщики":
        SUPPLIERS.append({"наименование": name})
        _save_created("поставщики", {"наименование": name})
        result = {"создан": {"поставщик": name}}
    elif s.name == "Справочник.Сотрудники":
        item = {"наименование": name, "должность": f.get("Должность") or ""}
        MASTERS.append(item)
        _save_created("сотрудники", item)
        result = {"создан": {"сотрудник": item}}
    elif s.name == "Справочник.Автомобили":
        car = {"марка": f["Марка"], "модель": f.get("Модель") or "", "госномер": f["ГосНомер"].replace(" ", "").upper()}
        if f.get("ГодВыпуска"):
            car["год"] = f["ГодВыпуска"]
        next(c for c in CLIENTS if c["наименование"] == f["Владелец"])["автомобили"].append(car)
        _save_created("автомобили", {**car, "владелец": f["Владелец"]})
        result = {"создан": {"автомобиль": car, "владелец": f["Владелец"]}}
    elif s.name == "Справочник.Запчасти":
        result = create_part(name, f.get("Артикул") or "", f.get("ЦенаПродажи") or 0, f.get("ЕдиницаИзмерения") or "шт")
    elif s.name == "Документ.ЗаказНаряд":
        result = create_work_order(
            f["Клиент"], f["Автомобиль"], [r["Услуга"] for r in t.get("Услуги", [])],
            [{"part": r["Запчасть"], "quantity": r["Количество"]} for r in t.get("Запчасти", [])],
            f.get("Мастер") or "", f.get("Пробег"))
    elif s.name == "Документ.ПоступлениеЗапчастей":
        result = create_parts_receipt(
            f["Поставщик"], [{"part": r["Запчасть"], "quantity": r["Количество"], "cost": r["Цена"]}
                             for r in t.get("Запчасти", [])], f.get("НомерНакладной") or "")
    else:  # Документ.ОплатаОтКлиента; прочие объекты отсеяны в _precheck
        result = create_payment(f["Клиент"], f["ЗаказНаряд"], f["ФормаОплаты"], f["Сумма"])
    return {"объект": s.name, **result}


def update_object(object_name: str, key: str, fields: dict, dry_run: bool = False) -> dict:
    """Меняет реквизиты элемента справочника по карте системы (универсальная запись).
    dry_run=True только проверяет данные и ничего не меняет."""
    import uuid

    import object_writer as ow

    try:
        s, values = ow.prepare_update(_system_map(), object_name, fields, _lookup)
        found = _lookup(s.name, key)
    except ow.WriteError as exc:
        return exc.as_result()
    allowed = _UPDATABLE.get(s.name, {})
    blocked = [s.fields[k].synonym for k in values if k not in allowed]
    if blocked:
        return {"ошибка": f"На заглушке нельзя изменить: {', '.join(blocked)}. "
                          f"Можно: {', '.join(s.fields[k].synonym for k in allowed) or 'ничего'}. "
                          "В настоящей 1С через COM будут доступны все реквизиты."}
    if s.name == "Справочник.Запчасти":
        if "ЦенаПродажи" in values and (values["ЦенаПродажи"] or 0) <= 0:
            return {"ошибка": "Цена продажи должна быть больше нуля."}
        if values.get("Артикул"):
            values["Артикул"] = values["Артикул"].upper()
            same = [p["наименование"] for p in PARTS if p["артикул"] == values["Артикул"] and p["наименование"] != found]
            if same:
                return {"ошибка": f"Артикул {values['Артикул']} уже у другой запчасти.", "найдено": same}
    before = {k: _target(s.name, found).get(allowed[k]) for k in values}
    if dry_run:
        return {"проверка": "пройдена", "объект": s.name, "элемент": found, "было": before, "станет": values}
    change = {"id": uuid.uuid4().hex[:12], "объект": s.name, "ключ": found, "реквизиты": values,
              "дата": date.today().isoformat()}
    _apply_change(change)
    _save_created("изменения", change)
    return {"объект": s.name, "изменён": found, "было": before, "стало": values}


# ---------- статус заказ-наряда ----------

STATUSES = ("Открыт", "В работе", "Выполнен")


def status_name(value: str) -> str | None:
    """Статус из слов пользователя: «в работу», «закрыт», «выполнен» и т. п."""
    v = _norm(str(value))
    if v.startswith("откр"):
        return "Открыт"
    if "работ" in v:
        return "В работе"
    if v.startswith(("выполн", "закры", "готов")):
        return "Выполнен"
    return None


def _apply_status(change: dict) -> None:
    """Смена статуса; «Выполнен» проводит документ: списание запчастей и приход долга клиента."""
    order = next(o for o in WORK_ORDERS if o["номер"] == change["номер"])
    order["статус"] = change["статус"]
    if change["статус"] == "Выполнен":
        for row in order.get("запчасти", []):
            part = next(p for p in PARTS if p["наименование"] == row["запчасть"])
            part["остаток"] -= row["количество"]
        order["долг"] = order["сумма"]
    STATUS_CHANGES.append(change)


def set_work_order_status(number: str, status: str, dry_run: bool = False) -> dict:
    """Меняет статус заказ-наряда. «Выполнен» означает проведение (как ОбработкаПроведения в 1С): запчасти
    списываются со склада, сумма становится долгом клиента; при нехватке запчастей документ не проводится.
    Выполненный (проведённый) заказ-наряд через агента не меняется."""
    import uuid

    digits = "".join(ch for ch in str(number) if ch.isdigit())
    order = next((o for o in WORK_ORDERS if digits and o["номер"] == f"{int(digits):011d}"), None)
    if order is None:
        return {"ошибка": f"Заказ-наряд {number} не найден"}
    new = status_name(status)
    if new is None:
        return {"ошибка": f"Неизвестный статус '{status}'. Допустимо: {', '.join(STATUSES)}."}
    old = order["статус"]
    if old == "Выполнен":
        return {"ошибка": f"Заказ-наряд {order['номер']} уже выполнен и проведён. Отмена проведения и возврат "
                          "статуса через агента не выполняются: это делается в 1С вручную."}
    if new == old:
        return {"ошибка": f"Заказ-наряд {order['номер']} уже в статусе «{old}»."}
    if new == "Выполнен":
        if not order.get("услуги") and not order.get("запчасти") and order["сумма"] == 0:
            return {"ошибка": "Добавьте хотя бы одну услугу или запчасть."}
        short = []
        for row in order.get("запчасти", []):
            part = next(p for p in PARTS if p["наименование"] == row["запчасть"])
            if row["количество"] > part["остаток"]:
                short.append(f"Не хватает запчасти «{part['наименование']}»: нужно {row['количество']}, "
                             f"на складе {part['остаток']}.")
        if short:
            return {"ошибка": " ".join(short) + " Заказ-наряд не проведён, статус не изменён."}
    head = {"заказ_наряд": order["номер"], "клиент": order["клиент"], "автомобиль": order["автомобиль"],
            "было": old, "станет": new, "проведение": new == "Выполнен"}
    if dry_run:
        return {"проверка": "пройдена", **head}
    change = {"id": uuid.uuid4().hex[:12], "номер": order["номер"], "статус": new, "дата": date.today().isoformat()}
    _apply_status(change)
    _save_created("статусы", change)
    result = {"заказ_наряд": order["номер"], "клиент": order["клиент"], "было": old, "стало": new,
              "проведён": new == "Выполнен"}
    if new == "Выполнен":
        result["долг_по_заказ_наряду"] = order["долг"]
        names = {r["запчасть"] for r in order.get("запчасти", [])}
        if names:
            result["остатки_после"] = {p["наименование"]: p["остаток"] for p in PARTS if p["наименование"] in names}
    return {"изменён_статус": result}


def set_service_price(service: str, price: float, date_: str = "", dry_run: bool = False) -> dict:
    """Новая цена услуги с даты (по умолчанию сегодня): запись регистра сведений ЦеныУслуг.
    Задним числом цены не меняются; запись на ту же дату заменяется."""
    import uuid

    value = _price(price)
    if value is None:
        return {"ошибка": "Цена услуги должна быть числом больше нуля."}
    raw = str(date_ or "").strip()
    try:
        day = date.fromisoformat(raw[:10]) if raw else date.today()
    except ValueError:
        return {"ошибка": f"Дата '{date_}' не распознана, нужен формат ГГГГ-ММ-ДД."}
    if day < date.today():
        return {"ошибка": "Цену задним числом не меняем: по прежней цене уже заполнены документы. "
                          "Укажите сегодняшнюю или будущую дату."}
    found = ([s for s in SERVICES if _norm(s["наименование"]) == _norm(service)]
             or [s for s in SERVICES if _matches(service, s["наименование"])])
    if len(found) != 1:
        return {"ошибка": f"Услуга '{service}' не найдена" + (" или неоднозначна" if found else ""),
                **({"варианты": [s["наименование"] for s in found][:10]} if found else {})}
    name = found[0]["наименование"]
    old = service_price(name, day.isoformat())
    if float(old) == value:
        return {"ошибка": f"Цена услуги «{name}» на {day:%d.%m.%Y} уже {old} руб."}
    head = {"услуга": name, "было": old, "станет": value, "действует_с": day.isoformat()}
    if any(c["услуга"] == name and c["дата"] == day.isoformat() for c in PRICE_CHANGES):
        head["заменяется_запись_на_эту_дату"] = True
    if dry_run:
        return {"проверка": "пройдена", **head}
    change = {"id": uuid.uuid4().hex[:12], "услуга": name, "цена": value, "дата": day.isoformat()}
    PRICE_CHANGES.append(change)
    _save_created("цены", change)
    result = {**{k: v for k, v in head.items() if k != "станет"}, "стало": value, "текущая_цена": service_price(name)}
    if day > date.today():
        result["примечание"] = "До даты начала действия применяется прежняя цена."
    return {"изменена_цена": result}


_load_created()
