"""Отчёты по запросам 1С без Qt: выполнение в демо-базе, хранение сохранённых отчётов, подготовка графика.

Используется страницей «Отчёты» настольного приложения и MCP-сервером (общий кэш демо-базы).
"""

import csv
import io
import json
import re
import uuid
from dataclasses import asdict, dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any

import demo_db
import fake_1c
import query_1c
import system_map as sm

PARAM = re.compile(r"&([A-Za-zА-Яа-яЁё_][\wЁё]*)")
DATE_VALUE = re.compile(r"^\d{4}-\d{2}(-\d{2})?")


class DemoDatabase:
    """Демо-база с кэшем: пересобирается, если изменилась карта системы или появились новые заказ-наряды.

    Объекты, созданные агентом в другом процессе (MCP-сервер), читаются из fake_1c_created.json.
    """

    source = "демо-база по данным заглушки 1С"

    def __init__(self) -> None:
        self._key: tuple | None = None
        self._map_mtime: float | None = None
        self._map: dict | None = None
        self.conn = None
        self.tables: dict = {}
        self.pres: dict[str, str] = {}

    def system_map(self) -> dict:
        mtime = sm.MAP_PATH.stat().st_mtime if sm.MAP_PATH.exists() else None
        if self._map is None or mtime != self._map_mtime:
            self._map = sm.load_map()
            self._map_mtime = mtime
        return self._map

    def ensure(self) -> None:
        created = fake_1c.CREATED_PATH
        if created.exists():
            fake_1c._load_created()
        data = self.system_map()
        key = (data["построена"], *(len(x) for x in (fake_1c.WORK_ORDERS, fake_1c.PARTS, fake_1c.RECEIPTS,
                                                      fake_1c.PAYMENTS, fake_1c.CHANGES, fake_1c.CLIENTS,
                                                      fake_1c.SUPPLIERS, fake_1c.MASTERS, fake_1c.PRICE_CHANGES)),
               sum(len(c["автомобили"]) for c in fake_1c.CLIENTS))
        if key == self._key:
            return
        self.tables = demo_db.schema(data)
        self.conn = demo_db.build(data)
        self.pres = demo_db.presentations(self.conn, self.tables)
        query_1c.register_functions(self.conn, self.pres)
        self._key = key

    def run(self, text: str, params: dict | None = None) -> dict:
        """Результат как у инструмента run_query: колонки, строки, всего_строк, (обрезано). Ошибки: QueryError."""
        self.ensure()
        return query_1c.run_query(self.conn, self.tables, self.pres, text, params or {})


class ComDatabase:
    """Те же запросы, но к настоящей 1С через COM (prototype/com_1c.py)."""

    source = "1С (COM, копия базы)"

    def run(self, text: str, params: dict | None = None) -> dict:
        import com_1c

        return com_1c.run_query(text, params or {})


def open_database():
    """База для отчётов: настоящая 1С, если в prototype/onec.json выбран COM, иначе демо-база."""
    import onec_settings

    return ComDatabase() if onec_settings.load()["backend"] == "com" else DemoDatabase()


def query_params(text: str) -> list[str]:
    """Имена параметров &Имя в порядке появления, без повторов (регистр как в первом вхождении)."""
    seen: dict[str, str] = {}
    for name in PARAM.findall(text):
        seen.setdefault(name.upper(), name)
    return list(seen.values())


_CLAUSES = re.compile(
    r"\s+(?=(?:ИЗ|ГДЕ|СГРУППИРОВАТЬ\s+ПО|ИМЕЮЩИЕ|УПОРЯДОЧИТЬ\s+ПО|ОБЪЕДИНИТЬ(?:\s+ВСЕ)?|"
    r"(?:ЛЕВОЕ|ПРАВОЕ|ВНУТРЕННЕЕ|ПОЛНОЕ)\s+СОЕДИНЕНИЕ)\b)", re.IGNORECASE)


def pretty(text: str) -> str:
    """Переносит предложения однострочного запроса (ИЗ, ГДЕ, СГРУППИРОВАТЬ ПО…) на новые строки.
    Запросы, уже разбитые на строки, и строковые литералы не трогает."""
    text = text.strip()
    if "\n" in text or '"' in text:
        return text
    return _CLAUSES.sub("\n", text)


# ---------- сохранённые отчёты ----------

@dataclass
class Report:
    title: str
    query: str
    params: dict[str, str] = field(default_factory=dict)
    chart: dict[str, str] = field(default_factory=dict)   # x, group, value, kind (bar|line)
    id: str = field(default_factory=lambda: uuid.uuid4().hex[:10])
    saved: str = ""
    source: str = ""                                      # «агент» или пусто


EXAMPLES = [
    Report("Выручка по мастерам за период", """ВЫБРАТЬ
    П.Мастер КАК Мастер,
    СУММА(П.СуммаОборот) КАК Выручка
ИЗ
    РегистрНакопления.Продажи.Обороты(&Начало, &Конец) КАК П
СГРУППИРОВАТЬ ПО
    П.Мастер
УПОРЯДОЧИТЬ ПО
    Выручка УБЫВ""", {"Начало": "2026-08-01", "Конец": "2026-11-30"}, {"kind": "bar"}),
    Report("Выручка по месяцам и мастерам", """ВЫБРАТЬ
    П.Период КАК Месяц,
    П.Мастер КАК Мастер,
    СУММА(П.СуммаОборот) КАК Выручка
ИЗ
    РегистрНакопления.Продажи.Обороты(&Начало, &Конец, Месяц) КАК П
СГРУППИРОВАТЬ ПО
    П.Период, П.Мастер
УПОРЯДОЧИТЬ ПО
    Месяц""", {"Начало": "2026-07-01", "Конец": "2026-11-30"}, {"x": "Месяц", "group": "Мастер", "kind": "bar"}),
    Report("Рейтинг услуг", """ВЫБРАТЬ
    У.Услуга КАК Услуга,
    КОЛИЧЕСТВО(РАЗЛИЧНЫЕ У.Ссылка) КАК Заказов
ИЗ
    Документ.ЗаказНаряд.Услуги КАК У
СГРУППИРОВАТЬ ПО
    У.Услуга
УПОРЯДОЧИТЬ ПО
    Заказов УБЫВ, Услуга""", {}, {"kind": "bar"}),
    Report("Долги клиентов", """ВЫБРАТЬ
    Р.Клиент КАК Клиент,
    СУММА(Р.СуммаОстаток) КАК Долг
ИЗ
    РегистрНакопления.ВзаиморасчетыСКлиентами.Остатки(&Дата) КАК Р
СГРУППИРОВАТЬ ПО
    Р.Клиент
ИМЕЮЩИЕ
    СУММА(Р.СуммаОстаток) > 0
УПОРЯДОЧИТЬ ПО
    Долг УБЫВ""", {"Дата": "2026-11-30"}, {"kind": "bar"}),
    Report("Остатки запчастей", """ВЫБРАТЬ
    О.Запчасть.Наименование КАК Запчасть,
    О.КоличествоОстаток КАК Остаток
ИЗ
    РегистрНакопления.ОстаткиЗапчастей.Остатки КАК О
УПОРЯДОЧИТЬ ПО
    Остаток""", {}, {"kind": "bar"}),
]


class ReportStore:
    """Отчёты в JSON-файле. При первом запуске файл заполняется примерами."""

    def __init__(self, path: Path) -> None:
        self.path = path
        if path.exists():
            raw = json.loads(path.read_text(encoding="utf-8"))
            self.reports = [Report(**r) for r in raw]
        else:
            self.reports = [Report(**asdict(r)) for r in EXAMPLES]

    def get(self, report_id: str) -> Report | None:
        return next((r for r in self.reports if r.id == report_id), None)

    def save(self, report: Report) -> None:
        report.saved = datetime.now().isoformat(timespec="seconds")
        old = self.get(report.id)
        if old is None:
            self.reports.append(report)
        else:
            self.reports[self.reports.index(old)] = report
        self._write()

    def delete(self, report_id: str) -> None:
        self.reports = [r for r in self.reports if r.id != report_id]
        self._write()

    def _write(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps([asdict(r) for r in self.reports], ensure_ascii=False, indent=1), encoding="utf-8")
        tmp.replace(self.path)


# ---------- график и выгрузка ----------

def _is_number(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def column_kinds(result: dict) -> dict[str, str]:
    """Тип каждой колонки: number, date или text (пустые значения не учитываются)."""
    kinds = {}
    for i, name in enumerate(result["колонки"]):
        values = [r[i] for r in result["строки"] if r[i] not in (None, "")]
        if values and all(_is_number(v) for v in values):
            kinds[name] = "number"
        elif values and all(isinstance(v, str) and DATE_VALUE.match(v) for v in values):
            kinds[name] = "date"
        else:
            kinds[name] = "text"
    return kinds


def default_chart(result: dict, hint: dict | None = None) -> dict[str, str]:
    """Настройки графика: ось X, разбивка на серии, значение, вид. Подсказка из сохранённого отчёта учитывается,
    если такие колонки есть в результате."""
    hint = hint or {}
    kinds = column_kinds(result)
    cols = result["колонки"]
    numbers = [c for c in cols if kinds[c] == "number"]
    labels = [c for c in cols if kinds[c] != "number"]
    dates = [c for c in labels if kinds[c] == "date"]
    x = hint.get("x") if hint.get("x") in labels else (dates[0] if dates else (labels[0] if labels else ""))
    others = [c for c in labels if c != x]
    group = hint.get("group") if hint.get("group") in others else (others[0] if dates and others else "")
    value = hint.get("value") if hint.get("value") in numbers else (numbers[-1] if numbers else "")
    kind = hint.get("kind") or ("line" if x in dates and not group else "bar")
    return {"x": x, "group": group, "value": value, "kind": kind}


def chart_data(result: dict, x: str, group: str, value: str) -> tuple[list[str], dict[str, list[float]]]:
    """Категории оси X (в порядке появления) и серии {имя: значения по категориям}. Без разбивки одна серия."""
    cols = result["колонки"]
    if not x or not value:
        return [], {}
    xi, vi = cols.index(x), cols.index(value)
    gi = cols.index(group) if group else None
    categories: list[str] = []
    sums: dict[str, dict[str, float]] = {}
    for row in result["строки"]:
        cat = "" if row[xi] is None else str(row[xi])
        if cat not in categories:
            categories.append(cat)
        name = value if gi is None else ("" if row[gi] is None else str(row[gi]))
        v = row[vi] if _is_number(row[vi]) else 0
        sums.setdefault(name, {})
        sums[name][cat] = sums[name].get(cat, 0) + v
    return categories, {name: [s.get(c, 0) for c in categories] for name, s in sums.items()}


def to_csv(result: dict) -> str:
    """CSV для Excel: разделитель «;», числа с десятичной запятой."""
    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=";", lineterminator="\r\n")
    writer.writerow(result["колонки"])
    for row in result["строки"]:
        writer.writerow([str(v).replace(".", ",") if isinstance(v, float) else ("" if v is None else v) for v in row])
    return buf.getvalue()
