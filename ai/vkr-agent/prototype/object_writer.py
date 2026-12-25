"""Универсальная запись в 1С по карте системы: проверка и приведение данных до записи.

Модуль не знает, где хранятся данные. Он по карте (prototype/data/system_map.json) проверяет, что объект
существует и его можно записывать, что реквизиты есть у объекта, значения подходят по типу и длине,
обязательные заполнены, ссылки указывают на существующие элементы, а значения перечислений допустимы.
Ссылки разрешает хранилище (функция lookup), поэтому один и тот же модуль работает с заглушкой
и с настоящей базой через COM.

Поля с персональными данными (телефон, e-mail, ИНН, VIN) через агента не записываются: значения
прошли бы через внешнюю модель.
"""

import re
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

from query_1c import PD_FIELDS

WRITABLE_KINDS = ("Справочник.", "Документ.")
_STRING = re.compile(r"^Строка\((\d+)\)$")
_NUMBER = re.compile(r"^Число\((\d+),(\d+)\)$")


class WriteError(Exception):
    def __init__(self, message: str, **details: Any) -> None:
        super().__init__(message)
        self.details = details

    def as_result(self) -> dict:
        return {"ошибка": str(self), **self.details}


# lookup(тип, значение) -> представление найденного элемента; при отсутствии или неоднозначности WriteError
Lookup = Callable[[str, str], str]


@dataclass
class Field:
    name: str
    synonym: str
    types: list[str]
    required: bool = False


@dataclass
class ObjectSpec:
    name: str
    synonym: str
    fields: dict[str, Field]
    tables: dict[str, dict[str, Field]] = field(default_factory=dict)
    rules: list[str] = field(default_factory=list)

    @property
    def is_document(self) -> bool:
        return self.name.startswith("Документ.")


def _fields(items: list[dict]) -> dict[str, Field]:
    return {f["имя"]: Field(f["имя"], f.get("синоним") or f["имя"], list(f.get("тип") or []), bool(f.get("обязательный")))
            for f in items}


def spec(data: dict, name: str) -> ObjectSpec:
    """Описание объекта для записи. Имя можно дать полностью, коротко или синонимом."""
    import system_map as sm

    # для записи только точное совпадение: нечёткий поиск мог бы записать «Контрагентов» в «Поставщиков»
    low = _key(name)
    full = next((n for n, o in data["объекты"].items()
                 if low in (_key(n), _key(n.split(".", 1)[-1]), _key(o.get("синоним") or ""))), None)
    if full is None:
        similar = [n for n, _ in sm.search(data, name, limit=5) if n.startswith(WRITABLE_KINDS)]
        raise WriteError(f"Объект '{name}' не найден в карте системы.", похожие=similar)
    if not full.startswith(WRITABLE_KINDS):
        raise WriteError(f"{full}: записывать можно только справочники и документы. Регистры меняются "
                         "проведением документов, остальные объекты не хранят данные.")
    obj = data["объекты"][full]
    standard = obj.get("стандартные_реквизиты", [])
    fields: dict[str, Field] = {}
    if "Наименование" in standard:
        # если модуль объекта обрабатывает «перед записью», наименование может заполняться там (Автомобили)
        fills_itself = any(p.get("событие") == "перед записью"
                           for m in obj.get("модули", []) for p in m.get("процедуры", []))
        fields["Наименование"] = Field("Наименование", "Наименование", ["Строка(150)"], not fills_itself)
    if "Владелец" in standard:
        fields["Владелец"] = Field("Владелец", "Владелец", obj.get("владельцы", []), True)
    if "Родитель" in standard:
        fields["Родитель"] = Field("Родитель", "Группа", [full])
    if "Дата" in standard:
        fields["Дата"] = Field("Дата", "Дата", ["Дата"])
    fields.update(_fields(obj.get("реквизиты", [])))
    tables = {t["имя"]: _fields(t["реквизиты"]) for t in obj.get("табличные_части", [])}
    rules = list(obj.get("описание", {}).get("правила", []))
    rules += [c["сообщение"] for c in obj.get("проверки", []) if c.get("сообщение")]
    return ObjectSpec(full, obj.get("синоним") or full, fields, tables, rules)


def _key(name: str) -> str:
    return re.sub(r"[\s_\-.,]", "", name).lower()


def _match_field(fields: dict[str, Field], key: str) -> Field | None:
    k = _key(key)
    return next((f for f in fields.values() if _key(f.name) == k or _key(f.synonym) == k), None)


def _enum_value(data: dict, enum: str, value: str) -> str:
    values = data["объекты"].get(enum, {}).get("значения", [])
    k = _key(str(value).split(".")[-1])
    found = next((v for v in values if k in (_key(v["имя"]), _key(v.get("синоним") or ""))), None)
    if found is None:
        raise WriteError(f"Недопустимое значение '{value}' для {enum}.",
                         допустимые=[v.get("синоним") or v["имя"] for v in values])
    return found["имя"]


def convert(data: dict, f: Field, value: Any, lookup: Lookup) -> Any:
    """Значение реквизита в виде, который хранится: строка, число, дата ГГГГ-ММ-ДД, булево, имя значения
    перечисления или представление ссылки. Пустое значение возвращается как None."""
    if value is None or (isinstance(value, str) and not value.strip()):
        return None
    errors = []
    for t in f.types or ["Строка(0)"]:
        try:
            if m := _STRING.match(t):
                text = str(value).strip()
                limit = int(m.group(1))
                if limit and len(text) > limit:
                    raise WriteError(f"{f.synonym}: не длиннее {limit} символов, сейчас {len(text)}.")
                return text
            if m := _NUMBER.match(t):
                digits, scale = int(m.group(1)), int(m.group(2))
                if isinstance(value, bool):
                    raise WriteError(f"{f.synonym}: нужно число.")
                try:
                    number = float(str(value).replace(" ", "").replace(",", "."))
                except ValueError:
                    raise WriteError(f"{f.synonym}: нужно число, получено '{value}'.") from None
                number = round(number, scale)
                if abs(number) >= 10 ** (digits - scale):
                    raise WriteError(f"{f.synonym}: слишком большое число ({digits - scale} цифр до запятой).")
                return int(number) if scale == 0 or number.is_integer() else number
            if t == "Дата":
                text = str(value).strip()[:10]
                try:
                    return datetime.strptime(text, "%Y-%m-%d").date().isoformat()
                except ValueError:
                    raise WriteError(f"{f.synonym}: дата в виде ГГГГ-ММ-ДД, получено '{value}'.") from None
            if t == "Булево":
                if isinstance(value, bool):
                    return value
                text = str(value).strip().lower()
                if text in ("да", "истина", "true", "1"):
                    return True
                if text in ("нет", "ложь", "false", "0"):
                    return False
                raise WriteError(f"{f.synonym}: нужно Да или Нет.")
            if t.startswith("Перечисление."):
                return _enum_value(data, t, value)
            if t.startswith(("Справочник.", "Документ.")):
                return lookup(t, str(value).strip())
            raise WriteError(f"{f.synonym}: тип {t} через агента не записывается.")
        except WriteError as exc:
            errors.append(exc)
    if len(errors) == 1:
        raise errors[0]
    raise WriteError(f"{f.synonym}: значение '{value}' не подходит ни к одному типу ({', '.join(f.types)}).")


def _fill(data: dict, fields: dict[str, Field], values: dict, lookup: Lookup, where: str) -> dict:
    out: dict[str, Any] = {}
    for key, value in (values or {}).items():
        f = _match_field(fields, key)
        if f is None:
            raise WriteError(f"{where}: нет реквизита '{key}'.", реквизиты=[x.name for x in fields.values()])
        if f.name in PD_FIELDS:
            raise WriteError(f"{f.synonym} содержит персональные данные и через агента не записывается. "
                             "Заполните его в 1С вручную.")
        out[f.name] = convert(data, f, value, lookup)
    return out


def _amounts(row: dict) -> None:
    """Сумма строки = Количество × Цена, если не указана (так считают модули документов конфигурации)."""
    if row.get("Сумма") is None and row.get("Количество") is not None and row.get("Цена") is not None:
        total = round(row["Количество"] * row["Цена"], 2)
        row["Сумма"] = int(total) if float(total).is_integer() else total


def _missing(fields: dict[str, Field], values: dict) -> list[str]:
    return [f.synonym for f in fields.values() if f.required and values.get(f.name) is None]


def prepare_create(data: dict, name: str, fields: dict, tables: dict | None, lookup: Lookup,
                   compute_amounts: bool = True) -> tuple[ObjectSpec, dict]:
    """Проверяет данные нового объекта. Возвращает (описание, {"реквизиты": {...}, "табличные_части": {...}}).
    compute_amounts=False: суммы не досчитываются (в настоящей 1С их считает модуль объекта)."""
    s = spec(data, name)
    values = _fill(data, s.fields, fields, lookup, s.synonym)
    if s.is_document:
        # документы через агента вводятся только текущей датой: задним числом они меняли бы прошлые
        # остатки и взаиморасчёты (модель может подставить дату из данных, не зная сегодняшнего числа)
        today = date.today().isoformat()
        if values.get("Дата") not in (None, today):
            raise WriteError(f"Дата документа {values['Дата']} не сегодняшняя. Через агента документы вводятся "
                             f"только текущей датой ({today}); задним числом их вводят в 1С вручную. "
                             "Не указывай Дата, она ставится сама.")
        values["Дата"] = today
    rows: dict[str, list[dict]] = {}
    for tkey, items in (tables or {}).items():
        tname = next((t for t in s.tables if _key(t) == _key(tkey)), None)
        if tname is None:
            raise WriteError(f"{s.synonym}: нет табличной части '{tkey}'.", табличные_части=list(s.tables))
        if not isinstance(items, list):
            raise WriteError(f"Табличная часть {tname}: нужен список строк.")
        rows[tname] = []
        for n, item in enumerate(items, 1):
            row = _fill(data, s.tables[tname], item, lookup, f"{tname}, строка {n}")
            if compute_amounts:
                _amounts(row)
            if miss := _missing(s.tables[tname], row):
                raise WriteError(f"{tname}, строка {n}: не заполнено {', '.join(miss)}.")
            rows[tname].append(row)
    if compute_amounts and "СуммаДокумента" in s.fields and values.get("СуммаДокумента") is None and rows:
        total = round(sum(r.get("Сумма") or 0 for t in rows.values() for r in t), 2)
        values["СуммаДокумента"] = int(total) if float(total).is_integer() else total
    if miss := _missing(s.fields, values):
        raise WriteError(f"{s.synonym}: не заполнены обязательные реквизиты: {', '.join(miss)}.",
                         реквизиты=[f"{f.synonym}{' (обязательный)' if f.required else ''}: {', '.join(f.types)}"
                                    for f in s.fields.values() if f.name not in PD_FIELDS])
    return s, {"реквизиты": values, "табличные_части": rows}


def prepare_update(data: dict, name: str, fields: dict, lookup: Lookup) -> tuple[ObjectSpec, dict]:
    """Проверяет изменение реквизитов справочника. Документы через агента не изменяются."""
    s = spec(data, name)
    if s.is_document:
        raise WriteError("Записанные документы через агента не изменяются: создайте новый документ или "
                         "исправьте этот в 1С вручную.")
    if not fields:
        raise WriteError("Укажите, какие реквизиты изменить.")
    values = _fill(data, s.fields, fields, lookup, s.synonym)
    cleared = [s.fields[k].synonym for k, v in values.items() if v is None and s.fields[k].required]
    if cleared:
        raise WriteError(f"Нельзя очистить обязательные реквизиты: {', '.join(cleared)}.")
    return s, values
