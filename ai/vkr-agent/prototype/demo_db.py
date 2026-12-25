"""Демо-база 1С в SQLite: схема по карте системы, данные из заглушки fake_1c.

Нужна, чтобы универсальные запросы (query_1c.py) работали без лицензии 1С. Таблицы названы как объекты
в языке запросов: «Справочник.Клиенты», «Документ.ЗаказНаряд.Услуги», «РегистрНакопления.Продажи».
Ссылки хранятся строкой «<объект>:<ключ>», например «Справочник.Клиенты:3» или
«Перечисление.СтатусыЗаказНарядов:Выполнен».

Документы «проводятся» так же, как в модулях конфигурации: выполненный заказ-наряд пишет расход
по остаткам запчастей, приход долга во взаиморасчёты и строки продаж; поступление запчастей даёт
остатки. Поэтому итоги совпадают с fake_1c: долги 17 550 руб., остатки запчастей как в справочнике.

Персональные данные (телефоны, e-mail, ИНН, VIN) в демо-базу не загружаются.
"""

import sqlite3
from datetime import date

import fake_1c
import system_map as sm

KINDS_WITH_TABLES = ("Справочник.", "Документ.", "Перечисление.", "РегистрНакопления.", "РегистрСведений.")
PRICES_FROM = "2026-07-01 00:00:00"
PRICES_RAISED = "2026-09-15 00:00:00"
RECEIPT_DATE = "2026-07-01 09:00:00"
PURCHASE_RATIO = 0.7  # закупочная цена запчасти от цены продажи

# Строки старых заказ-нарядов (в fake_1c у них только шапка): суммы сходятся с WORK_ORDERS.
OLD_ORDER_ROWS = {
    "00000000005": ("Сидоров", ["Замена моторного масла", "Замена масляного фильтра"],
                    [("Масло моторное 5W-40, 4 л", 1), ("Фильтр масляный", 1)]),
    "00000000008": ("Сидоров", ["Замена моторного масла", "Замена масляного фильтра"],
                    [("Масло моторное 5W-40, 4 л", 1), ("Фильтр масляный", 1)]),
    "00000000011": ("Климов", ["Компьютерная диагностика", "Замена передних тормозных колодок",
                               "Диагностика электрооборудования"], []),
    "00000000013": ("Сидоров", ["Замена моторного масла", "Замена масляного фильтра"],
                    [("Масло моторное 5W-40, 4 л", 1), ("Фильтр масляный", 1)]),
    "00000000041": ("Климов", ["Замена передних тормозных колодок"], []),
    "00000000042": ("Климов", ["Развал-схождение"], []),
}
STATUS_KEYS = {"Открыт": "Открыт", "В работе": "ВРаботе", "Выполнен": "Выполнен"}


def table_columns(obj: dict) -> list[str]:
    cols = list(obj.get("стандартные_реквизиты", []))
    if "Родитель" in cols and "ЭтоГруппа" not in cols:
        cols.append("ЭтоГруппа")
    if obj["имя"].startswith("Перечисление."):
        cols += ["Имя", "Синоним", "Порядок"]
    for key in ("измерения", "ресурсы", "реквизиты"):
        cols += [f["имя"] for f in obj.get(key, [])]
    return cols


def schema(data: dict) -> dict[str, dict[str, list[str]]]:
    """Таблицы демо-базы: имя → {колонка: типы}. Типы нужны транслятору для обращения через точку."""
    tables: dict[str, dict[str, list[str]]] = {}
    for name, obj in data["объекты"].items():
        if not name.startswith(KINDS_WITH_TABLES):
            continue
        types: dict[str, list[str]] = {}
        for col in table_columns(obj):
            types[col] = []
        if "Ссылка" in types:
            types["Ссылка"] = [name]
        if "Владелец" in types:
            types["Владелец"] = obj.get("владельцы", [])
        if "Родитель" in types:
            types["Родитель"] = [name]
        if "Регистратор" in types:
            types["Регистратор"] = [n for n, o in data["объекты"].items() if name in o.get("движения_по_регистрам", [])]
        for key in ("измерения", "ресурсы", "реквизиты"):
            for f in obj.get(key, []):
                types[f["имя"]] = f["тип"]
        tables[name] = types
        for ts in obj.get("табличные_части", []):
            ts_types = {"Ссылка": [name], "НомерСтроки": []}
            ts_types.update({f["имя"]: f["тип"] for f in ts["реквизиты"]})
            tables[f"{name}.{ts['имя']}"] = ts_types
    return tables


def _q(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


class _Builder:
    def __init__(self, conn: sqlite3.Connection, tables: dict) -> None:
        self.conn = conn
        self.tables = tables
        self.counters: dict[str, int] = {}
        self.refs: dict[tuple[str, str], str] = {}   # (таблица, ключ) → ссылка

    def ref(self, table: str, key: str) -> str:
        return self.refs[(table, key)]

    def insert(self, table: str, row: dict, key: str | None = None) -> str | None:
        if "Ссылка" in self.tables[table] and "Ссылка" not in row:
            n = self.counters[table] = self.counters.get(table, 0) + 1
            row["Ссылка"] = f"{table}:{n}"
            row.setdefault("ПометкаУдаления", 0)
        cols = [c for c in row if c in self.tables[table]]
        self.conn.execute(
            f"INSERT INTO {_q(table)} ({', '.join(_q(c) for c in cols)}) VALUES ({', '.join('?' for _ in cols)})",
            [row[c] for c in cols])
        if key is not None:
            self.refs[(table, key)] = row["Ссылка"]
        return row.get("Ссылка")


def _surname(name: str) -> str:
    return name.split()[0]


def build(data: dict | None = None) -> sqlite3.Connection:
    data = data or sm.load_map()
    tables = schema(data)
    conn = sqlite3.connect(":memory:", check_same_thread=False)
    for table, cols in tables.items():
        conn.execute(f"CREATE TABLE {_q(table)} ({', '.join(_q(c) for c in cols)})")
    b = _Builder(conn, tables)

    # перечисления
    for name, obj in data["объекты"].items():
        if name.startswith("Перечисление."):
            for i, v in enumerate(obj.get("значения", [])):
                b.insert(name, {"Ссылка": f"{name}:{v['имя']}", "Имя": v["имя"],
                                "Синоним": v.get("синоним") or v["имя"], "Порядок": i})

    # справочники
    for i, c in enumerate(fake_1c.CLIENTS, 1):
        client = b.insert("Справочник.Клиенты", {"Код": f"{i:09d}", "Наименование": c["наименование"]},
                          key=c["наименование"])
        for car in c["автомобили"]:
            b.insert("Справочник.Автомобили", {
                "Код": f"{len(b.refs):09d}", "Владелец": client, "Марка": car["марка"], "Модель": car["модель"],
                "ГосНомер": car["госномер"], "Наименование": f"{car['марка']} {car['модель']} ({car['госномер']})",
                "ГодВыпуска": car.get("год"),
            }, key=car["госномер"])
    for i, m in enumerate(fake_1c.MASTERS, 1):
        b.insert("Справочник.Сотрудники", {"Код": f"{i:09d}", "Наименование": m["наименование"],
                                          "Должность": m["должность"]}, key=_surname(m["наименование"]))
    suppliers = [b.insert("Справочник.Поставщики", {"Код": f"{i:09d}", "Наименование": s["наименование"]},
                          key=s["наименование"]) for i, s in enumerate(fake_1c.SUPPLIERS, 1)]
    supplier = suppliers[0]
    for i, p in enumerate(fake_1c.PARTS, 1):
        b.insert("Справочник.Запчасти", {"Код": f"{i:09d}", "Наименование": p["наименование"], "ЭтоГруппа": 0,
                                         "Артикул": p["артикул"], "ЕдиницаИзмерения": p.get("единица", "шт"),
                                         "ЦенаПродажи": p["цена"]}, key=p["наименование"])
    groups = {}
    for group, service, base in fake_1c._SERVICES:
        if group not in groups:
            groups[group] = b.insert("Справочник.Услуги", {"Код": f"{len(groups) + 1:09d}", "Наименование": group,
                                                           "ЭтоГруппа": 1})
        ref = b.insert("Справочник.Услуги", {"Код": f"{len(b.refs):09d}", "Наименование": service, "ЭтоГруппа": 0,
                                             "Родитель": groups[group]}, key=service)
        # регистр сведений ЦеныУслуг: базовые цены и повышение с 15.09
        b.insert("РегистрСведений.ЦеныУслуг", {"Период": PRICES_FROM, "Услуга": ref, "Цена": base})
        raised = fake_1c._current_price(group, base)
        if raised != base:
            b.insert("РегистрСведений.ЦеныУслуг", {"Период": PRICES_RAISED, "Услуга": ref, "Цена": raised})
        for change in fake_1c.PRICE_CHANGES:  # новые цены, записанные агентом
            if change["услуга"] == service:
                b.insert("РегистрСведений.ЦеныУслуг", {"Период": change["дата"] + " 00:00:00", "Услуга": ref,
                                                       "Цена": change["цена"]})

    def service_price(service: str, day: str) -> float:
        group, base = next((g, p) for g, s, p in fake_1c._SERVICES if s == service)
        return fake_1c._current_price(group, base) if day >= PRICES_RAISED[:10] else base

    # заказ-наряды: старые с восстановленными строками и созданные агентом
    used: dict[str, int] = {}
    orders = []
    order_refs: dict[str, str] = {}
    for o in fake_1c.WORK_ORDERS:
        if o["номер"] in OLD_ORDER_ROWS:
            master, services, parts = OLD_ORDER_ROWS[o["номер"]]
            s_rows = [(s, 1, service_price(s, o["дата"])) for s in services]
            p_rows = [(p, q, fake_1c.BASE_PART_PRICES[p]) for p, q in parts]
        else:
            master = _surname(o["мастер"]) if o.get("мастер") else ""
            s_rows = [(r["услуга"], r["количество"], r["цена"]) for r in o.get("услуги", [])]
            p_rows = [(r["запчасть"], r["количество"], r["цена"]) for r in o.get("запчасти", [])]
        total = sum(q * p for _, q, p in s_rows + p_rows)
        if total != o["сумма"]:
            raise ValueError(f"Сумма заказ-наряда {o['номер']} не сходится: {total} != {o['сумма']}")
        posted = o["статус"] == "Выполнен"
        doc = b.insert("Документ.ЗаказНаряд", {
            "Номер": o["номер"], "Дата": f"{o['дата']} 10:00:00", "Проведен": int(posted),
            "Клиент": b.ref("Справочник.Клиенты", o["клиент"]),
            "Автомобиль": b.ref("Справочник.Автомобили", o["автомобиль"]),
            "Мастер": b.ref("Справочник.Сотрудники", master) if master else None,
            "Статус": f"Перечисление.СтатусыЗаказНарядов:{STATUS_KEYS[o['статус']]}",
            "СуммаДокумента": total, "Пробег": o.get("пробег"),
        })
        for n, (s, q, p) in enumerate(s_rows, 1):
            b.insert("Документ.ЗаказНаряд.Услуги", {"Ссылка": doc, "НомерСтроки": n,
                                                     "Услуга": b.ref("Справочник.Услуги", s),
                                                     "Количество": q, "Цена": p, "Сумма": q * p})
        for n, (part, q, p) in enumerate(p_rows, 1):
            b.insert("Документ.ЗаказНаряд.Запчасти", {"Ссылка": doc, "НомерСтроки": n,
                                                       "Запчасть": b.ref("Справочник.Запчасти", part),
                                                       "Количество": q, "Цена": p, "Сумма": q * p})
            if posted:
                used[part] = used.get(part, 0) + q
        orders.append((o, doc, master, s_rows, p_rows, posted))
        order_refs[o["номер"]] = doc

    # начальное поступление: столько, чтобы после списаний и поступлений агента остались остатки из fake_1c
    received: dict[str, int] = {}
    for r in fake_1c.RECEIPTS:
        for row in r["строки"]:
            received[row["запчасть"]] = received.get(row["запчасть"], 0) + row["количество"]
    receipt_rows = [(p, p_["остаток"] + used.get(p, 0) - received.get(p, 0), round(p_["цена"] * PURCHASE_RATIO, 2))
                    for p_ in fake_1c.PARTS for p in [p_["наименование"]]]
    receipt_rows = [r for r in receipt_rows if r[1] > 0]
    receipt = b.insert("Документ.ПоступлениеЗапчастей", {
        "Номер": "00000000001", "Дата": RECEIPT_DATE, "Проведен": 1, "Поставщик": supplier,
        "НомерНакладной": "АТ-0701", "СуммаДокумента": sum(q * c for _, q, c in receipt_rows)})
    for n, (part, q, cost) in enumerate(receipt_rows, 1):
        ref = b.ref("Справочник.Запчасти", part)
        b.insert("Документ.ПоступлениеЗапчастей.Запчасти", {"Ссылка": receipt, "НомерСтроки": n, "Запчасть": ref,
                                                             "Количество": q, "Цена": cost, "Сумма": q * cost})
        b.insert("РегистрНакопления.ОстаткиЗапчастей", {"Период": RECEIPT_DATE, "Регистратор": receipt,
                                                         "ВидДвижения": "Приход", "Запчасть": ref,
                                                         "Количество": q, "Сумма": q * cost})
    cost_of = {part: cost for part, _, cost in receipt_rows}

    # поступления, проведённые агентом
    for r in fake_1c.RECEIPTS:
        period = f"{r['дата']} 12:00:00"
        doc = b.insert("Документ.ПоступлениеЗапчастей", {
            "Номер": r["номер"], "Дата": period, "Проведен": 1,
            "Поставщик": b.ref("Справочник.Поставщики", r["поставщик"]),
            "НомерНакладной": r["накладная"], "СуммаДокумента": r["сумма"]})
        for n, row in enumerate(r["строки"], 1):
            ref = b.ref("Справочник.Запчасти", row["запчасть"])
            b.insert("Документ.ПоступлениеЗапчастей.Запчасти", {
                "Ссылка": doc, "НомерСтроки": n, "Запчасть": ref, "Количество": row["количество"],
                "Цена": row["цена"], "Сумма": row["сумма"]})
            b.insert("РегистрНакопления.ОстаткиЗапчастей", {
                "Период": period, "Регистратор": doc, "ВидДвижения": "Приход", "Запчасть": ref,
                "Количество": row["количество"], "Сумма": row["сумма"]})
            cost_of.setdefault(row["запчасть"], row["цена"])

    # проведение выполненных заказ-нарядов
    for o, doc, master, s_rows, p_rows, posted in orders:
        if not posted:
            continue
        period = f"{o['дата']} 10:00:00"
        client = b.ref("Справочник.Клиенты", o["клиент"])
        master_ref = b.ref("Справочник.Сотрудники", master) if master else None
        b.insert("РегистрНакопления.ВзаиморасчетыСКлиентами", {
            "Период": period, "Регистратор": doc, "ВидДвижения": "Приход", "Клиент": client,
            "ЗаказНаряд": doc, "Сумма": o["сумма"]})
        for s, q, p in s_rows:
            b.insert("РегистрНакопления.Продажи", {"Период": period, "Регистратор": doc, "Мастер": master_ref,
                                                    "Номенклатура": b.ref("Справочник.Услуги", s),
                                                    "Клиент": client, "Количество": q, "Сумма": q * p})
        for part, q, p in p_rows:
            ref = b.ref("Справочник.Запчасти", part)
            b.insert("РегистрНакопления.Продажи", {"Период": period, "Регистратор": doc, "Мастер": master_ref,
                                                    "Номенклатура": ref, "Клиент": client,
                                                    "Количество": q, "Сумма": q * p})
            b.insert("РегистрНакопления.ОстаткиЗапчастей", {"Период": period, "Регистратор": doc,
                                                             "ВидДвижения": "Расход", "Запчасть": ref,
                                                             "Количество": q, "Сумма": q * cost_of[part]})

    # оплаты от клиентов, проведённые агентом: расход по взаиморасчётам
    for pay in fake_1c.PAYMENTS:
        period = f"{pay['дата']} 13:00:00"
        client = b.ref("Справочник.Клиенты", pay["клиент"])
        order = order_refs[pay["заказ_наряд"]]
        doc = b.insert("Документ.ОплатаОтКлиента", {
            "Номер": pay["номер"], "Дата": period, "Проведен": 1, "Клиент": client, "ЗаказНаряд": order,
            "ФормаОплаты": f"Перечисление.ФормыОплаты:{pay['форма_оплаты']}", "Сумма": pay["сумма"]})
        b.insert("РегистрНакопления.ВзаиморасчетыСКлиентами", {
            "Период": period, "Регистратор": doc, "ВидДвижения": "Расход", "Клиент": client,
            "ЗаказНаряд": order, "Сумма": pay["сумма"]})
    conn.commit()
    conn.execute("PRAGMA query_only = ON")  # дальше только чтение
    return conn


def presentations(conn: sqlite3.Connection, tables: dict) -> dict[str, str]:
    """Ссылка → представление, как в 1С: наименование, «Документ № от дата», синоним значения перечисления."""
    result = {}
    for table, cols in tables.items():
        if "Ссылка" not in cols or table.count(".") > 1:
            continue
        if "Наименование" in cols:
            rows = conn.execute(f"SELECT Ссылка, Наименование FROM {_q(table)}")
            result.update({r: n for r, n in rows})
        elif "Номер" in cols:
            short = table.split(".", 1)[1]
            for r, num, d in conn.execute(f"SELECT Ссылка, Номер, Дата FROM {_q(table)}"):
                day = date.fromisoformat(d[:10]).strftime("%d.%m.%Y")
                result[r] = f"{short} {num} от {day}"
        elif "Синоним" in cols:
            result.update({r: s for r, s in conn.execute(f"SELECT Ссылка, Синоним FROM {_q(table)}")})
    return result
