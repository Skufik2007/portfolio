"""1С через COM: те же функции, что у заглушки fake_1c, но на настоящей базе.

Запросы и запись выполняет 32-битный посредник com_bridge.ps1 (платформа 1С 32-битная, Python 64-битный).
Проверки заполнения, ПередЗаписью и ОбработкаПроведения выполняет сама конфигурация, поэтому отдельных
правил здесь почти нет: ошибки и сообщения 1С возвращаются агенту как есть.

Телефоны, e-mail, ИНН и VIN в ответы не попадают и не записываются (как и в заглушке).
"""

import json
import queue
import re
import subprocess
import threading
from datetime import date, datetime
from pathlib import Path
from typing import Any

import onec_settings
import query_1c

HERE = Path(__file__).resolve().parent
POWERSHELL_32 = Path(r"C:\Windows\SysWOW64\WindowsPowerShell\v1.0\powershell.exe")
TIMEOUT = 120
MAX_ROWS = query_1c.MAX_ROWS
# новый заказ-наряд только записывается (статус «Открыт»): проводится он в 1С, когда работы выполнены
NOT_POSTED_ON_CREATE = {"Документ.ЗаказНаряд"}
# наименование, которое в конфигурации складывается из реквизитов (так заполнены все элементы базы)
DEFAULT_NAMES = {"Справочник.Автомобили": "{Марка} {Модель} ({ГосНомер})"}


class ComError(Exception):
    pass


class Bridge:
    """Процесс-посредник с открытым внешним соединением. Запускается при первом обращении."""

    def __init__(self, connection: str) -> None:
        self.connection = connection
        self._proc: subprocess.Popen | None = None
        self._lines: queue.Queue = queue.Queue()
        self._lock = threading.Lock()
        self.config = ""

    def _start(self) -> None:
        self._proc = subprocess.Popen(
            [str(POWERSHELL_32), "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(HERE / "com_bridge.ps1")],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        self._lines = queue.Queue()
        threading.Thread(target=self._reader, args=(self._proc, self._lines), daemon=True).start()
        answer = self._send({"op": "connect", "conn": self.connection})
        if not answer.get("ok"):
            self.close()
            raise ComError(f"Не удалось подключиться к 1С: {answer.get('error')}")
        self.config = answer.get("config", "")

    @staticmethod
    def _reader(proc: subprocess.Popen, lines: queue.Queue) -> None:
        for raw in proc.stdout:
            lines.put(raw.decode("utf-8-sig", "replace"))
        lines.put(None)

    def _send(self, command: dict) -> dict:
        assert self._proc is not None and self._proc.stdin is not None
        self._proc.stdin.write((json.dumps(command, ensure_ascii=False) + "\n").encode("utf-8"))
        self._proc.stdin.flush()
        try:
            line = self._lines.get(timeout=TIMEOUT)
        except queue.Empty:
            self.close()
            raise ComError(f"1С не ответила за {TIMEOUT} с") from None
        if line is None:
            self.close()
            raise ComError("Посредник COM завершился")
        return json.loads(line)

    def call(self, command: dict) -> dict:
        with self._lock:
            if self._proc is None or self._proc.poll() is not None:
                self._start()
            return self._send(command)

    def close(self) -> None:
        if self._proc is not None:
            try:
                self._proc.kill()
            except OSError:
                pass
        self._proc = None


_bridge: Bridge | None = None


def bridge() -> Bridge:
    global _bridge
    if _bridge is None:
        settings = onec_settings.load()
        if not settings.get("connection"):
            raise ComError("В prototype/onec.json не задана строка подключения connection")
        _bridge = Bridge(settings["connection"])
    return _bridge


# ---------- значения ----------

_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?)?$")


def to_1c(value: Any) -> Any:
    """Параметр запроса: строки вида ГГГГ-ММ-ДД становятся датами."""
    if isinstance(value, str) and _DATE.match(value.strip()):
        return {"__date": value.strip().replace(" ", "T")}
    if isinstance(value, (date, datetime)):
        return {"__date": value.isoformat()}
    return value


def text(value: Any) -> Any:
    """Значение из ответа посредника в виде для агента: ссылки и перечисления — представлением."""
    return value["text"] if isinstance(value, dict) and "text" in value else value


def query(text_: str, params: dict | None = None, limit: int = MAX_ROWS) -> dict:
    answer = bridge().call({"op": "query", "text": text_, "params": {k: to_1c(v) for k, v in (params or {}).items()},
                            "limit": limit})
    if not answer.get("ok"):
        raise query_1c.QueryError(_clean(answer.get("error", "")))
    return answer


def rows(text_: str, params: dict | None = None, limit: int = 1000) -> list[dict]:
    """Строки запроса словарями {колонка: значение}; ссылки остаются словарями с uuid."""
    answer = query(text_, params, limit)
    return [dict(zip(answer["columns"], r)) for r in answer["rows"]]


def _clean(message: str) -> str:
    """Сообщение 1С без служебного префикса {Модуль(строка)}: и лишних пробелов."""
    message = re.sub(r"\{[^}]*\}:?", "", message)
    return re.sub(r"\s+", " ", message).strip(" :")


# ---------- поиск (как в заглушке: основы слов, без учёта регистра и «ё») ----------

def _norm(value: Any) -> str:
    return " ".join(str(value or "").lower().replace("ё", "е").replace("«", "").replace("»", "").split())


def _stems(value: str) -> list[str]:
    return [w[: max(4, len(w) - 2)] if len(w) > 4 else w for w in _norm(value).split()]


def _matches(query_: str, *fields: Any) -> bool:
    haystack = _norm(" ".join(str(f or "") for f in fields)).replace(" ", "")
    return all(stem.replace(" ", "") in haystack for stem in _stems(query_))


def _pick(items: list[dict], value: str, *keys: str) -> tuple[dict | None, list[str]]:
    """Один элемент по точному совпадению или по основам слов; иначе (None, варианты)."""
    exact = [i for i in items if any(_norm(text(i.get(k))) == _norm(value) for k in keys)]
    found = exact or [i for i in items if _matches(value, *(text(i.get(k)) for k in keys))]
    return (found[0] if len(found) == 1 else None), [text(i.get(keys[0])) for i in found][:10]


def _num(value: Any) -> Any:
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return value


def _day(value: Any) -> str:
    return str(value or "")[:10]


def _uuid(value: Any) -> str | None:
    return value.get("uuid") if isinstance(value, dict) else None


# ---------- чтение ----------

def _parts() -> list[dict]:
    return rows("""
        ВЫБРАТЬ З.Ссылка КАК Ссылка, З.Наименование КАК Наименование, З.Артикул КАК Артикул,
            З.ЦенаПродажи КАК Цена, З.ЕдиницаИзмерения КАК Единица, ЕСТЬNULL(О.КоличествоОстаток, 0) КАК Остаток
        ИЗ Справочник.Запчасти КАК З
            ЛЕВОЕ СОЕДИНЕНИЕ РегистрНакопления.ОстаткиЗапчастей.Остатки КАК О ПО О.Запчасть = З.Ссылка
        ГДЕ НЕ З.ЭтоГруппа И НЕ З.ПометкаУдаления
        УПОРЯДОЧИТЬ ПО З.Наименование""")


def get_parts_stock(part: str = "") -> dict:
    """Остатки запчастей (регистр ОстаткиЗапчастей): все позиции, подходящие под запрос."""
    found = [p for p in _parts() if not part or _matches(part, p["Наименование"], p["Артикул"])]
    if not found:
        return {"ошибка": f"Запчасть '{part}' не найдена"}
    return {"запчасти": [{"наименование": p["Наименование"], "артикул": p["Артикул"], "цена": _num(p["Цена"]),
                          "единица": p["Единица"], "остаток": _num(p["Остаток"])} for p in found]}


def get_services(query_: str = "") -> dict:
    """Услуги с текущей ценой по прейскуранту (срез последних регистра ЦеныУслуг)."""
    items = rows("""
        ВЫБРАТЬ У.Наименование КАК Наименование, У.Родитель.Наименование КАК Группа, Ц.Цена КАК Цена
        ИЗ Справочник.Услуги КАК У
            ЛЕВОЕ СОЕДИНЕНИЕ РегистрСведений.ЦеныУслуг.СрезПоследних(&Сейчас) КАК Ц ПО Ц.Услуга = У.Ссылка
        ГДЕ НЕ У.ЭтоГруппа И НЕ У.ПометкаУдаления
        УПОРЯДОЧИТЬ ПО У.Наименование""", {"Сейчас": datetime.now()})
    found = [s for s in items if not query_ or _matches(query_, s["Наименование"], s["Группа"])]
    if not found:
        return {"ошибка": f"Услуга '{query_}' не найдена", "группы": sorted({s["Группа"] or "" for s in items})}
    return {"услуги": [{"наименование": s["Наименование"], "группа": s["Группа"], "цена": _num(s["Цена"])}
                       for s in found]}


def _clients() -> list[dict]:
    return rows("ВЫБРАТЬ К.Ссылка КАК Ссылка, К.Наименование КАК Наименование ИЗ Справочник.Клиенты КАК К "
                "ГДЕ НЕ К.ПометкаУдаления УПОРЯДОЧИТЬ ПО К.Наименование")


def _cars() -> list[dict]:
    return rows("""
        ВЫБРАТЬ А.Ссылка КАК Ссылка, А.Наименование КАК Наименование, А.Владелец КАК Владелец, А.Марка КАК Марка,
            А.Модель КАК Модель, А.ГосНомер КАК ГосНомер, А.ГодВыпуска КАК ГодВыпуска
        ИЗ Справочник.Автомобили КАК А ГДЕ НЕ А.ПометкаУдаления""")


def _find_client(name: str) -> tuple[dict | None, list[str]]:
    plate = _norm(name).replace(" ", "")
    car = next((c for c in _cars() if _norm(c["ГосНомер"]) == plate), None)
    clients = _clients()
    if car is not None:
        return next((c for c in clients if _uuid(c["Ссылка"]) == _uuid(car["Владелец"])), None), []
    return _pick(clients, name, "Наименование")


def _debts(client_uuid: str | None = None) -> list[dict]:
    items = rows("""
        ВЫБРАТЬ Р.Клиент КАК Клиент, Р.ЗаказНаряд.Номер КАК Номер, Р.ЗаказНаряд.Дата КАК Дата,
            Р.СуммаОстаток КАК Долг
        ИЗ РегистрНакопления.ВзаиморасчетыСКлиентами.Остатки КАК Р
        ГДЕ Р.СуммаОстаток > 0
        УПОРЯДОЧИТЬ ПО Номер""")
    return [d for d in items if client_uuid is None or _uuid(d["Клиент"]) == client_uuid]


def _orders() -> list[dict]:
    return rows("""
        ВЫБРАТЬ З.Ссылка КАК Ссылка, З.Номер КАК Номер, З.Дата КАК Дата, З.Клиент КАК Клиент,
            З.Автомобиль.ГосНомер КАК Автомобиль, З.Автомобиль.Марка КАК Марка, З.Автомобиль.Модель КАК Модель,
            З.Статус КАК Статус, З.СуммаДокумента КАК Сумма,
            З.Мастер КАК Мастер, ЕСТЬNULL(Р.СуммаОстаток, 0) КАК Долг
        ИЗ Документ.ЗаказНаряд КАК З
            ЛЕВОЕ СОЕДИНЕНИЕ РегистрНакопления.ВзаиморасчетыСКлиентами.Остатки КАК Р ПО Р.ЗаказНаряд = З.Ссылка
        ГДЕ НЕ З.ПометкаУдаления
        УПОРЯДОЧИТЬ ПО Номер УБЫВ""")


def _order_head(o: dict) -> dict:
    car = " ".join(x for x in (text(o.get("Марка")), text(o.get("Модель"))) if x)
    head = {"номер": o["Номер"], "дата": _day(o["Дата"]), "клиент": text(o["Клиент"]), "автомобиль": o["Автомобиль"],
            **({"марка_модель": car} if car else {}),
            "статус": text(o["Статус"]), "сумма": _num(o["Сумма"]), "долг": _num(o["Долг"])}
    if text(o["Мастер"]):
        head["мастер"] = text(o["Мастер"])
    return head


def find_client(name: str) -> dict:
    """Карточка клиента: автомобили, долги по заказ-нарядам, незакрытые заказ-наряды."""
    client, variants = _find_client(name)
    if client is None:
        return {"ошибка": f"Клиент '{name}' не найден" + (" или неоднозначен" if variants else ""),
                **({"варианты": variants} if variants else {})}
    uuid = _uuid(client["Ссылка"])
    cars = [{"марка": c["Марка"], "модель": c["Модель"], "госномер": c["ГосНомер"],
             **({"год": int(_num(c["ГодВыпуска"]))} if _num(c["ГодВыпуска"]) else {})}
            for c in _cars() if _uuid(c["Владелец"]) == uuid]
    debts = [{"заказ_наряд": d["Номер"], "дата": _day(d["Дата"]), "долг": _num(d["Долг"])} for d in _debts(uuid)]
    open_orders = [{"заказ_наряд": o["Номер"], "дата": _day(o["Дата"]), "автомобиль": o["Автомобиль"],
                    "статус": text(o["Статус"])}
                   for o in _orders() if _uuid(o["Клиент"]) == uuid and text(o["Статус"]) != "Выполнен"]
    return {"наименование": client["Наименование"], "автомобили": cars,
            "долг_всего": _num(sum(d["долг"] for d in debts)), "долги": debts, "незакрытые_заказ_наряды": open_orders}


def list_debtors() -> dict:
    """Задолженность клиентов по заказ-нарядам (остатки регистра ВзаиморасчетыСКлиентами)."""
    by_client: dict[str, list[dict]] = {}
    for d in _debts():
        by_client.setdefault(text(d["Клиент"]), []).append(
            {"заказ_наряд": d["Номер"], "дата": _day(d["Дата"]), "долг": _num(d["Долг"])})
    debtors = [{"клиент": n, "долг_всего": _num(sum(x["долг"] for x in ds)), "долги": ds} for n, ds in by_client.items()]
    debtors.sort(key=lambda d: d["долг_всего"], reverse=True)
    return {"должники": debtors, "итого": _num(sum(d["долг_всего"] for d in debtors))}


def list_masters() -> dict:
    items = rows("ВЫБРАТЬ С.Наименование КАК Наименование, С.Должность КАК Должность "
                 "ИЗ Справочник.Сотрудники КАК С ГДЕ НЕ С.ПометкаУдаления УПОРЯДОЧИТЬ ПО С.Наименование")
    return {"мастера": [{"наименование": m["Наименование"], "должность": m["Должность"]} for m in items]}


def list_suppliers() -> dict:
    items = rows("ВЫБРАТЬ П.Наименование КАК Наименование ИЗ Справочник.Поставщики КАК П "
                 "ГДЕ НЕ П.ПометкаУдаления УПОРЯДОЧИТЬ ПО П.Наименование")
    return {"поставщики": [p["Наименование"] for p in items]}


def list_work_orders(client: str = "", status: str = "") -> dict:
    """Журнал документов ЗаказНаряд, новые сверху. Отбор по клиенту (фамилия или госномер) и статусу."""
    orders = _orders()
    if client:
        found, _ = _find_client(client)
        if found is not None:
            orders = [o for o in orders if _uuid(o["Клиент"]) == _uuid(found["Ссылка"])]
        else:
            orders = [o for o in orders if _matches(client, o["Автомобиль"])]
    if status:
        orders = [o for o in orders if _norm(status) in _norm(text(o["Статус"]))]
    return {"заказ_наряды": [_order_head(o) for o in orders[:MAX_ROWS]], "всего": len(orders)}


def _full_number(number: Any) -> str | None:
    digits = "".join(ch for ch in str(number) if ch.isdigit())
    return f"{int(digits):011d}" if digits else None


def get_work_order(number: str) -> dict:
    """Документ ЗаказНаряд целиком: шапка, услуги и запчасти с ценами."""
    full = _full_number(number)
    if full is None:
        return {"ошибка": "Укажите номер заказ-наряда"}
    order = next((o for o in _orders() if o["Номер"] == full), None)
    if order is None:
        return {"ошибка": f"Заказ-наряд {full} не найден"}
    result = _order_head(order)
    params = {"Документ": {"__ref": "Документ.ЗаказНаряд", "uuid": _uuid(order["Ссылка"])}}
    for key, ts, item in (("услуги", "Услуги", "Услуга"), ("запчасти", "Запчасти", "Запчасть")):
        lines = rows(f"ВЫБРАТЬ Т.{item} КАК Позиция, Т.Количество КАК Количество, Т.Цена КАК Цена, Т.Сумма КАК Сумма "
                     f"ИЗ Документ.ЗаказНаряд.{ts} КАК Т ГДЕ Т.Ссылка = &Документ УПОРЯДОЧИТЬ ПО Т.НомерСтроки", params)
        result[key] = [{item.lower(): text(r["Позиция"]), "количество": _num(r["Количество"]), "цена": _num(r["Цена"]),
                        "сумма": _num(r["Сумма"])} for r in lines]
    return {"заказ_наряд": result}


def run_query(text_: str, params: dict | None = None) -> dict:
    """Произвольный запрос на языке 1С (только чтение, без полей с персональными данными, до 200 строк)."""
    body = re.sub(r"//[^\n]*", "", text_).strip()
    if not re.match(r"^(ВЫБРАТЬ|SELECT)\b", body, re.IGNORECASE):
        raise query_1c.QueryError("Разрешены только запросы на чтение, начинающиеся с ВЫБРАТЬ.")
    words = set(re.findall(r"[\wЁё]+", re.sub(r'"[^"]*"', "", body)))
    blocked = sorted(words & query_1c.PD_FIELDS)
    if blocked:
        raise query_1c.QueryError(f"Поле {blocked[0]} содержит персональные данные и через агента не выдаётся.")
    answer = query(body, params)
    result = {"колонки": answer["columns"], "строки": [[_num(text(v)) for v in r] for r in answer["rows"]],
              "всего_строк": len(answer["rows"])}
    if answer.get("truncated"):
        result["обрезано"] = f"показаны первые {MAX_ROWS} строк, уточните отбор"
    return result


# ---------- запись ----------
# Проверки по карте делает object_writer (те же, что для заглушки). Дальше объект создаётся в 1С,
# заполняется (ОбработкаЗаполнения), проверяется методом ПроверитьЗаполнение() и записывается
# или проводится: модули объектов конфигурации отрабатывают сами, их сообщения возвращаются агенту.

_map_cache: dict = {}


def _system_map() -> dict:
    import system_map as sm

    mtime = sm.MAP_PATH.stat().st_mtime if sm.MAP_PATH.exists() else None
    if _map_cache.get("mtime") != mtime:
        _map_cache.update(mtime=mtime, data=sm.load_map())
    return _map_cache["data"]


SEARCH_FIELDS = ("Код", "Артикул", "ГосНомер")


def _lookup(type_name: str, value: str) -> dict:
    """Ссылка по представлению: наименование, код, артикул, госномер или номер документа."""
    import object_writer as ow

    if type_name.startswith("Документ."):
        full = _full_number(value)
        found = rows(f"ВЫБРАТЬ Т.Ссылка КАК Ссылка ИЗ {type_name} КАК Т ГДЕ Т.Номер = &Номер", {"Номер": full or value})
        if len(found) != 1:
            raise ow.WriteError(f"{type_name} № {value} не найден.")
        return {"__ref": type_name, "uuid": _uuid(found[0]["Ссылка"]), "text": text(found[0]["Ссылка"])}
    if not type_name.startswith("Справочник."):
        raise ow.WriteError(f"Ссылки на {type_name} через агента не заполняются.")
    columns = set(ow.spec(_system_map(), type_name).fields) | {"Код"}
    extra = [f for f in SEARCH_FIELDS if f in columns]
    select = ", ".join(["Т.Ссылка КАК Ссылка", "Т.Наименование КАК Наименование"] + [f"Т.{f} КАК {f}" for f in extra])
    items = rows(f"ВЫБРАТЬ {select} ИЗ {type_name} КАК Т ГДЕ НЕ Т.ПометкаУдаления")
    found, variants = _pick(items, value, "Наименование", *extra)
    if found is None:
        what = type_name.split(".", 1)[1]
        raise ow.WriteError(f"{what}: '{value}' не найден" + (" или неоднозначен" if variants else "") + ".",
                            варианты=variants)
    return {"__ref": type_name, "uuid": _uuid(found["Ссылка"]), "text": found["Наименование"]}


def _bridge_value(field, value: Any) -> Any:
    """Значение реквизита для посредника: перечисления и даты получают свою разметку, ссылки уже размечены."""
    if value is None or isinstance(value, (dict, bool)):
        return value
    kind = (field.types or [""])[0]
    if kind.startswith("Перечисление."):
        return {"__enum": kind, "value": value}
    if kind == "Дата":
        if value == date.today().isoformat():
            return {"__date": datetime.now().replace(microsecond=0).isoformat()}
        return {"__date": value}
    return value


def _payload(spec, values: dict, tables: dict | None = None) -> tuple[dict, dict]:
    fields = {k: _bridge_value(spec.fields[k], v) for k, v in values.items() if k in spec.fields}
    out_tables = {name: [{k: _bridge_value(spec.tables[name][k], v) for k, v in row.items() if v is not None}
                         for row in rows_]
                  for name, rows_ in (tables or {}).items()}
    return fields, out_tables


def _readable(values: dict) -> dict:
    return {k: text(v) for k, v in values.items()}


def _failure(answer: dict) -> dict:
    messages = [_clean(m) for m in answer.get("messages") or [] if m]
    error = _clean(answer.get("error", "")) or "1С отказала в записи"
    return {"ошибка": "; ".join(dict.fromkeys(messages)) or error, **({"сообщения_1С": messages} if messages else {})}


def _duplicate(object_name: str, name: str | None) -> dict | None:
    if not name or not object_name.startswith("Справочник."):
        return None
    same = [r["Наименование"] for r in rows(f"ВЫБРАТЬ Т.Наименование КАК Наименование ИЗ {object_name} КАК Т "
                                            "ГДЕ НЕ Т.ПометкаУдаления")
            if _norm(r["Наименование"]) == _norm(name)]
    return {"ошибка": f"«{name}» уже есть в справочнике.", "найдено": same} if same else None


def create_object(object_name: str, fields: dict, tables: dict | None = None, dry_run: bool = False) -> dict:
    """Создаёт элемент справочника или документ в 1С по карте системы. dry_run=True только проверяет
    (по карте и методом ПроверитьЗаполнение в 1С) и ничего не записывает."""
    import object_writer as ow

    try:
        s, v = ow.prepare_create(_system_map(), object_name, fields, tables, _lookup, compute_amounts=False)
    except ow.WriteError as exc:
        return exc.as_result()
    pattern = DEFAULT_NAMES.get(s.name)
    if pattern and not v["реквизиты"].get("Наименование"):
        parts = {k: text(x) or "" for k, x in v["реквизиты"].items()}
        v["реквизиты"]["Наименование"] = " ".join(pattern.format_map({**{k: "" for k in s.fields}, **parts}).split())
    duplicate = _duplicate(s.name, v["реквизиты"].get("Наименование"))
    if duplicate is not None:
        return {"объект": s.name, **duplicate}
    out_fields, out_tables = _payload(s, v["реквизиты"], v["табличные_части"])
    if dry_run:
        mode = "check"
    elif s.is_document and s.name not in NOT_POSTED_ON_CREATE:
        mode = "post"
    else:
        mode = "write"
    answer = bridge().call({"op": "write", "object": s.name, "fields": out_fields, "tables": out_tables, "mode": mode})
    if not answer.get("ok"):
        return {"объект": s.name, **_failure(answer)}
    if dry_run:
        return {"проверка": "пройдена", "объект": s.name, "реквизиты": _readable(v["реквизиты"])}
    created = {"представление": answer.get("text")}
    if s.is_document:
        created.update(номер=answer.get("number"), проведён=answer.get("posted"))
    else:
        created["код"] = answer.get("code")
    messages = [_clean(m) for m in answer.get("messages") or [] if m]
    return {"объект": s.name, "создан": created, "реквизиты": _readable(v["реквизиты"]),
            **({"сообщения_1С": messages} if messages else {})}


def update_object(object_name: str, key: str, fields: dict, dry_run: bool = False) -> dict:
    """Меняет реквизиты элемента справочника в 1С (документы через агента не меняются)."""
    import object_writer as ow

    try:
        s, values = ow.prepare_update(_system_map(), object_name, fields, _lookup)
        found = _lookup(s.name, key)
    except ow.WriteError as exc:
        return exc.as_result()
    names = ", ".join(f"Т.{k} КАК {k}" for k in values)
    current = rows(f"ВЫБРАТЬ {names} ИЗ {s.name} КАК Т ГДЕ Т.Ссылка = &Ссылка",
                   {"Ссылка": {"__ref": s.name, "uuid": found["uuid"]}})
    before = {k: _num(text(current[0].get(k))) for k in values} if current else {}
    out_fields, _ = _payload(s, values)
    answer = bridge().call({"op": "write", "object": s.name, "uuid": found["uuid"], "fields": out_fields,
                            "mode": "check" if dry_run else "write"})
    if not answer.get("ok"):
        return {"объект": s.name, **_failure(answer)}
    result = {"объект": s.name, "элемент": found["text"], "было": before}
    if dry_run:
        return {"проверка": "пройдена", **result, "станет": _readable(values)}
    return {**result, "изменён": found["text"], "стало": _readable(values)}


# ---------- отдельные инструменты записи поверх универсальной ----------

def create_part(name: str, article: str, price: float, unit: str = "шт", dry_run: bool = False) -> dict:
    """Элемент справочника Запчасти. Остаток появляется только поступлением."""
    article = (article or "").strip().upper()
    if not article or not str(name).strip():
        return {"ошибка": "Заполните наименование и артикул запчасти."}
    if not isinstance(price, (int, float)) or isinstance(price, bool) or price <= 0:
        return {"ошибка": "Цена продажи должна быть числом больше нуля."}
    same = [p["Наименование"] for p in _parts() if _norm(p["Артикул"]) == _norm(article)]
    if same:
        return {"ошибка": "Запчасть с таким артикулом уже есть в справочнике.", "найдено": same}
    result = create_object("Справочник.Запчасти", {"Наименование": name, "Артикул": article, "ЦенаПродажи": price,
                                                   "ЕдиницаИзмерения": unit or "шт"}, dry_run=dry_run)
    if "ошибка" in result or dry_run:
        return result
    return {"создана_запчасть": {"наименование": name, "артикул": article, "цена": price, "единица": unit or "шт",
                                 "остаток": 0, "код": result["создан"].get("код")}}


def create_parts_receipt(supplier: str, lines: list[dict], invoice: str = "", dry_run: bool = False) -> dict:
    """Документ ПоступлениеЗапчастей с проведением: приход по регистру ОстаткиЗапчастей."""
    if not lines:
        return {"ошибка": "Добавьте хотя бы одну строку с запчастью."}
    rows_ = [{"Запчасть": str(l.get("part", "")), "Количество": l.get("quantity"), "Цена": l.get("cost")} for l in lines]
    for r in rows_:
        if not isinstance(r["Количество"], int) or isinstance(r["Количество"], bool) or r["Количество"] <= 0:
            return {"ошибка": f"Количество запчасти '{r['Запчасть']}' должно быть целым числом больше нуля"}
        if not isinstance(r["Цена"], (int, float)) or r["Цена"] <= 0:
            return {"ошибка": f"Закупочная цена запчасти '{r['Запчасть']}' должна быть числом больше нуля"}
    result = create_object("Документ.ПоступлениеЗапчастей", {"Поставщик": supplier, "НомерНакладной": invoice or None},
                           {"Запчасти": rows_}, dry_run=dry_run)
    if "ошибка" in result or dry_run:
        return result
    number = result["создан"]["номер"]
    head = rows("ВЫБРАТЬ Т.СуммаДокумента КАК Сумма, Т.Поставщик КАК Поставщик ИЗ Документ.ПоступлениеЗапчастей КАК Т "
                "ГДЕ Т.Номер = &Номер", {"Номер": number})
    names = [text(_lookup("Справочник.Запчасти", r["Запчасть"])) for r in rows_]
    stock = {p["Наименование"]: _num(p["Остаток"]) for p in _parts() if p["Наименование"] in names}
    return {"проведено_поступление": {"номер": number, "проведён": result["создан"].get("проведён"),
                                      "поставщик": text(head[0]["Поставщик"]) if head else supplier,
                                      "накладная": invoice, "сумма": _num(head[0]["Сумма"]) if head else None},
            "остатки_после": stock}


STATUSES = {"Открыт": "Открыт", "В работе": "ВРаботе", "Выполнен": "Выполнен"}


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


def _shortage(order_uuid: str) -> list[str]:
    """Нехватка запчастей для проведения (та же проверка, что в СписатьЗапчасти модуля объекта)."""
    lines = rows("""
        ВЫБРАТЬ Т.Запчасть КАК Запчасть, СУММА(Т.Количество) КАК Нужно,
            ЕСТЬNULL(МАКСИМУМ(О.КоличествоОстаток), 0) КАК Остаток
        ИЗ Документ.ЗаказНаряд.Запчасти КАК Т
            ЛЕВОЕ СОЕДИНЕНИЕ РегистрНакопления.ОстаткиЗапчастей.Остатки КАК О ПО О.Запчасть = Т.Запчасть
        ГДЕ Т.Ссылка = &Документ
        СГРУППИРОВАТЬ ПО Т.Запчасть""", {"Документ": {"__ref": "Документ.ЗаказНаряд", "uuid": order_uuid}})
    return [f"Не хватает запчасти «{text(r['Запчасть'])}»: нужно {_num(r['Нужно'])}, на складе {_num(r['Остаток'])}."
            for r in lines if (r["Нужно"] or 0) > (r["Остаток"] or 0)]


def set_work_order_status(number: str, status: str, dry_run: bool = False) -> dict:
    """Меняет статус документа ЗаказНаряд. «Выполнен» записывается с проведением: ОбработкаПроведения
    конфигурации списывает запчасти, пишет продажи и долг клиента; при нехватке 1С отказывает и статус
    не меняется. Проведённый выполненный заказ-наряд через агента не меняется (отмена проведения — вручную)."""
    full = _full_number(number)
    if full is None:
        return {"ошибка": "Укажите номер заказ-наряда"}
    found = rows("ВЫБРАТЬ З.Ссылка КАК Ссылка, З.Статус КАК Статус, З.Проведен КАК Проведен, З.Клиент КАК Клиент, "
                 "З.Автомобиль.ГосНомер КАК Автомобиль, З.ПометкаУдаления КАК Удалён "
                 "ИЗ Документ.ЗаказНаряд КАК З ГДЕ З.Номер = &Номер", {"Номер": full})
    if len(found) != 1 or found[0]["Удалён"]:
        return {"ошибка": f"Заказ-наряд {full} не найден"}
    doc = found[0]
    new = status_name(status)
    if new is None:
        return {"ошибка": f"Неизвестный статус '{status}'. Допустимо: {', '.join(STATUSES)}."}
    old, posted = text(doc["Статус"]), bool(doc["Проведен"])
    if posted:
        return {"ошибка": f"Заказ-наряд {full} уже выполнен и проведён. Отмена проведения и возврат статуса "
                          "через агента не выполняются: это делается в 1С вручную."}
    if new == old and new != "Выполнен":
        return {"ошибка": f"Заказ-наряд {full} уже в статусе «{old}»."}
    uuid = _uuid(doc["Ссылка"])
    if new == "Выполнен":
        short = _shortage(uuid)
        if short:
            return {"ошибка": " ".join(short) + " Заказ-наряд не проведён, статус не изменён."}
    fields = {"Статус": {"__enum": "Перечисление.СтатусыЗаказНарядов", "value": STATUSES[new]}}
    mode = "check" if dry_run else ("post" if new == "Выполнен" else "write")
    answer = bridge().call({"op": "write", "object": "Документ.ЗаказНаряд", "uuid": uuid, "fields": fields,
                            "mode": mode})
    if not answer.get("ok"):
        return {"заказ_наряд": full, **_failure(answer)}
    if dry_run:
        return {"проверка": "пройдена", "заказ_наряд": full, "клиент": text(doc["Клиент"]),
                "автомобиль": doc["Автомобиль"], "было": old, "станет": new, "проведение": new == "Выполнен"}
    order = get_work_order(full).get("заказ_наряд", {})
    result = {"заказ_наряд": full, "клиент": text(doc["Клиент"]), "было": old, "стало": order.get("статус", new),
              "проведён": answer.get("posted")}
    if new == "Выполнен":
        result["долг_по_заказ_наряду"] = order.get("долг")
        names = {p["запчасть"] for p in order.get("запчасти", [])}
        if names:
            result["остатки_после"] = {p["Наименование"]: _num(p["Остаток"]) for p in _parts()
                                       if p["Наименование"] in names}
    messages = [_clean(m) for m in answer.get("messages") or [] if m]
    return {"изменён_статус": result, **({"сообщения_1С": messages} if messages else {})}


def _price_date(value: str) -> tuple[date | None, str | None]:
    """Дата начала действия цены: пусто — сегодня; задним числом цены не меняются (по ним заполнены документы)."""
    if not str(value or "").strip():
        return date.today(), None
    try:
        day = date.fromisoformat(str(value).strip()[:10])
    except ValueError:
        return None, f"Дата '{value}' не распознана, нужен формат ГГГГ-ММ-ДД."
    if day < date.today():
        return None, ("Цену задним числом не меняем: по прежней цене уже заполнены документы. "
                      "Укажите сегодняшнюю или будущую дату.")
    return day, None


def set_service_price(service: str, price: float, date_: str = "", dry_run: bool = False) -> dict:
    """Новая цена услуги: запись регистра сведений ЦеныУслуг (период — дата начала действия, день).
    Запись на ту же дату заменяется. Уже созданные заказ-наряды не меняются: цена хранится в их строках."""
    if not isinstance(price, (int, float)) or isinstance(price, bool) or price <= 0:
        return {"ошибка": "Цена услуги должна быть числом больше нуля."}
    day, problem = _price_date(date_)
    if problem:
        return {"ошибка": problem}
    items = rows("""
        ВЫБРАТЬ У.Ссылка КАК Ссылка, У.Наименование КАК Наименование, Ц.Цена КАК Цена
        ИЗ Справочник.Услуги КАК У
            ЛЕВОЕ СОЕДИНЕНИЕ РегистрСведений.ЦеныУслуг.СрезПоследних(&Дата) КАК Ц ПО Ц.Услуга = У.Ссылка
        ГДЕ НЕ У.ЭтоГруппа И НЕ У.ПометкаУдаления""", {"Дата": datetime.combine(day, datetime.max.time()).replace(microsecond=0)})
    found, variants = _pick(items, service, "Наименование")
    if found is None:
        return {"ошибка": f"Услуга '{service}' не найдена" + (" или неоднозначна" if variants else ""),
                **({"варианты": variants} if variants else {})}
    old = _num(found["Цена"])
    if old is not None and float(old) == float(price):
        return {"ошибка": f"Цена услуги «{found['Наименование']}» на {day:%d.%m.%Y} уже {old} руб."}
    same_day = rows("ВЫБРАТЬ Ц.Цена КАК Цена ИЗ РегистрСведений.ЦеныУслуг КАК Ц "
                    "ГДЕ Ц.Услуга = &Услуга И Ц.Период = &Дата",
                    {"Услуга": {"__ref": "Справочник.Услуги", "uuid": _uuid(found["Ссылка"])}, "Дата": day})
    head = {"услуга": found["Наименование"], "было": old, "станет": _num(price), "действует_с": day.isoformat()}
    if same_day:
        head["заменяется_запись_на_эту_дату"] = True
    answer = bridge().call({"op": "record", "register": "РегистрСведений.ЦеныУслуг", "period": {"__date": day.isoformat()},
                            "values": {"Услуга": {"__ref": "Справочник.Услуги", "uuid": _uuid(found["Ссылка"])},
                                       "Цена": price},
                            "mode": "check" if dry_run else "write"})
    if not answer.get("ok"):
        return {"услуга": found["Наименование"], **_failure(answer)}
    if dry_run:
        return {"проверка": "пройдена", **head}
    now = get_services(found["Наименование"]).get("услуги", [])
    current = next((s["цена"] for s in now if s["наименование"] == found["Наименование"]), None)
    result = {**{k: v for k, v in head.items() if k != "станет"}, "стало": _num(price), "текущая_цена": current}
    if day > date.today():
        result["примечание"] = "До даты начала действия применяется прежняя цена."
    return {"изменена_цена": result}


def list_users() -> dict:
    """Пользователи информационной базы и их роли (только имена, без паролей)."""
    answer = bridge().call({"op": "users"})
    if not answer.get("ok"):
        raise ComError(answer.get("error", "1С не вернула список пользователей"))
    return {"пользователи": answer.get("users") or []}


def metadata() -> dict:
    """Состав метаданных живой базы: объекты, реквизиты, табличные части, значения перечислений."""
    answer = bridge().call({"op": "meta"})
    if not answer.get("ok"):
        raise ComError(answer.get("error", "1С не вернула метаданные"))
    return answer.get("objects") or {}


def create_work_order(client: str, car: str = "", services: list[str] | None = None, parts: list[dict] | None = None,
                      master: str = "", mileage: int | None = None, dry_run: bool = False) -> dict:
    """Документ ЗаказНаряд (записывается без проведения, статус задаёт заполнение документа в 1С)."""
    found, variants = _find_client(client)
    if found is None:
        return {"ошибка": f"Клиент '{client}' не найден" + (" или неоднозначен" if variants else ""),
                **({"варианты": variants} if variants else {})}
    own = [c for c in _cars() if _uuid(c["Владелец"]) == _uuid(found["Ссылка"])]
    if car:
        chosen = [c for c in own if _matches(car, c["Наименование"], c["ГосНомер"])]
        if not chosen:
            return {"ошибка": f"У клиента нет автомобиля '{car}'", "автомобили_клиента": [c["Наименование"] for c in own]}
    else:
        chosen = own
    if len(chosen) != 1:
        return {"ошибка": "Уточните автомобиль", "автомобили_клиента": [c["Наименование"] for c in own]}
    fields = {"Клиент": found["Наименование"], "Автомобиль": chosen[0]["ГосНомер"], "Мастер": master or None}
    if mileage is not None:
        fields["Пробег"] = mileage
    tables = {}
    if services:
        tables["Услуги"] = [{"Услуга": s, "Количество": 1} for s in services]
    if parts:
        tables["Запчасти"] = [{"Запчасть": p.get("part"), "Количество": p.get("quantity", 1)} for p in parts]
    result = create_object("Документ.ЗаказНаряд", fields, tables, dry_run=dry_run)
    if "ошибка" in result or dry_run:
        return result
    order = get_work_order(result["создан"]["номер"]).get("заказ_наряд", {})
    return {"создан_заказ_наряд": order}
