"""Разведчик и исполнитель для файлов Excel (xlsx) и Word (docx) рабочей папки.

Разведчик строит карту версии 2 (map_format.py) только по структуре файлов: листы, строка заголовков,
типы столбцов, ключевой столбец, именованные диапазоны; разделы документа Word, таблицы и поля
для подстановки {{имя}}. Значения ячеек читаются локально лишь для определения типа столбца и в карту
не попадают.

Исполнитель читает строки листа и текст документа (персональные данные маскируются), добавляет
и изменяет строки, заполняет шаблоны Word и выгружает таблицы в новый файл Excel. Исходные файлы
не меняются никогда: результат всегда сохраняется новым файлом в подпапке «Результаты».
"""

import copy
import hashlib
import json
import os
import re
import shutil
import threading
from datetime import date, datetime, time
from pathlib import Path
from typing import Any

import docx
import openpyxl
import openpyxl.styles
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.table import _Row
from docx.text.paragraph import Paragraph
from openpyxl.utils import column_index_from_string, get_column_letter

import map_format

RESULTS = "Результаты"
EXCEL = (".xlsx", ".xlsm")
WORD = (".docx",)
MAX_ROWS = 200
HEADER_SCAN = 30  # строка заголовков ищется в первых строках листа (над шапкой бывают пояснения)
TYPE_SCAN = 30  # сколько строк смотреть для определения типа столбца
MAX_GAP = 3  # пустых строк подряд внутри таблицы; больше означает конец таблицы
_TYPED = ("число", "дата", "логическое")
PLACEHOLDER = re.compile(r"\{\{\s*([^{}]+?)\s*\}\}")
_KEY_NAMES = re.compile(r"артикул|код|номер|^id$|^№", re.I)

# Маскирование персональных данных в свободном тексте (документы Word, текстовые ячейки).
_MASKS = [
    (re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+"), "[e-mail скрыт]"),
    (re.compile(r"(?<!\d)(?:\+7|8)[\s(-]*\d{3,4}[\s)-]*\d{1,3}[\s-]*\d{2}[\s-]*\d{2}(?!\d)"), "[телефон скрыт]"),
    (re.compile(r"\b[A-HJ-NPR-Z0-9]{17}\b"), "[VIN скрыт]"),
    (re.compile(r"(?<!\d)\d{4}\s\d{6}(?!\d)"), "[паспорт скрыт]"),  # серия и номер через пробел
    (re.compile(r"(?<!\d)\d{10}(?:\d{2})?(?!\d)"), "[ИНН скрыт]"),
]


def mask_pd(text: str, strict: bool = True) -> str:
    """strict=False маскирует только телефоны и e-mail: в ячейках таблиц длинные цифровые коды
    (артикулы, номера) не должны приниматься за ИНН или паспорт."""
    for pattern, repl in _MASKS if strict else _MASKS[:2]:
        text = pattern.sub(repl, text)
    return text


def _hash(value: Any) -> str:
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:16]


def _value_type(value: Any) -> str | None:
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        return "логическое"
    if isinstance(value, (int, float)):
        return "число"
    if isinstance(value, (datetime, date, time)):
        return "дата"
    if isinstance(value, str) and value.startswith("="):
        return "формула"
    return "строка"


def _plain(value: Any) -> Any:
    """Значение ячейки для ответа: даты строкой, целые числа без «.0»."""
    if isinstance(value, datetime):
        return value.date().isoformat() if value.time() == time() else value.isoformat(sep=" ")
    if isinstance(value, (date, time)):
        return value.isoformat()
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str):
        return mask_pd(value, strict=False)
    return value


# ---------------------------------------------------------------- Excel

def _header_row(ws) -> int | None:
    """Первая строка, где не меньше двух текстовых ячеек и за ней есть данные (шапка таблицы)."""
    rows = list(ws.iter_rows(min_row=1, max_row=min(ws.max_row, HEADER_SCAN), values_only=True))
    for i, row in enumerate(rows, start=1):
        texts = [v for v in row if isinstance(v, str) and v.strip() and not v.startswith("=")]
        if len(texts) >= 2 and len(texts) >= sum(v is not None for v in row) - 1:
            return i
    return None


def _clean(value: Any) -> str:
    return " ".join(value.split()) if isinstance(value, str) else ""


def _two_row_header(ws, header: int) -> bool:
    """Шапка в две строки: в строке заголовков есть объединённые ячейки (по вертикали на две строки
    или по горизонтали над несколькими столбцами), а следующая строка содержит только подписи."""
    merged = [r for r in ws.merged_cells.ranges if r.min_row == header and (r.max_row > header or r.max_col > r.min_col)]
    if not merged:
        return False
    below = [c.value for c in ws[header + 1] if c.value not in (None, "")]
    return bool(below) and all(isinstance(v, str) and not v.startswith("=") for v in below)


def _columns(ws, header: int, two_rows: bool = False, span: tuple[int, int] | None = None) -> list[dict]:
    """Столбцы таблицы. Для двухстрочной шапки имя складывается из верхней (объединённой) и нижней подписи:
    «Цена, руб.» над «закупка» даёт «Цена, руб. закупка»."""
    first, last = span or (1, ws.max_column)
    merged = [r for r in ws.merged_cells.ranges if r.min_row <= header <= r.max_row]
    cols = []
    for col in range(first, last + 1):
        rng = next((r for r in merged if r.min_col <= col <= r.max_col), None)
        top = _clean(ws.cell(rng.min_row, rng.min_col).value if rng else ws.cell(header, col).value)
        sub = ""
        if two_rows and not (rng and rng.max_row > header):
            sub = _clean(ws.cell(header + 1, col).value)
        name = " ".join(x for x in dict.fromkeys((top, sub)) if x)
        if name:
            cols.append({"имя": name, "столбец": col})
    return cols


def _fits(values: dict, kinds: dict[str, set]) -> bool:
    """Строка после пустых строк продолжает таблицу, если её значения совпадают по типу со столбцами,
    где тип однозначен (число, дата, логическое). Без таких столбцов продолжение не признаётся:
    это может быть другая таблица ниже на том же листе."""
    typed = {c: k for c, k in kinds.items() if len(k) == 1 and next(iter(k)) in _TYPED}
    hits = 0
    for col, kind in typed.items():
        t = _value_type(values.get(col))
        if t is None:
            continue
        if t not in kind:
            return False
        hits += 1
    return hits > 0


def _numbered_rows(ws, header: int, cols: list[dict], end: int | None = None) -> list[tuple[int, dict]]:
    """Строки данных листа с номерами строк Excel. Пустые строки внутри таблицы пропускаются: после них
    таблица продолжается, если следующая строка похожа на данные (_fits) или лежит внутри диапазона
    «умной таблицы» Excel (end). Больше MAX_GAP пустых строк подряд означает конец таблицы."""
    out: list[tuple[int, dict]] = []
    gap = 0
    for n, row in enumerate(ws.iter_rows(min_row=header + 1, max_row=end), start=header + 1):
        values = {c["имя"]: row[c["столбец"] - 1].value if c["столбец"] - 1 < len(row) else None for c in cols}
        if all(v is None or v == "" for v in values.values()):
            gap += 1
            if end is None and gap > MAX_GAP:
                break
            continue
        if gap and end is None:
            sample = [r for _, r in out[:TYPE_SCAN]]
            kinds = {c["имя"]: {t for r in sample if (t := _value_type(r[c["имя"]])) is not None} for c in cols}
            if not _fits(values, kinds):
                break
        gap = 0
        out.append((n, values))
    return out


def _sheet_rows(ws, header: int, cols: list[dict], end: int | None = None) -> list[dict]:
    return [values for _, values in _numbered_rows(ws, header, cols, end)]


def _table_end(obj: dict) -> int | None:
    """Последняя строка «умной таблицы» Excel, если лист описан по ней."""
    ref = (obj.get("таблица_excel") or {}).get("диапазон")
    return int(re.sub(r"^\D+", "", ref.split(":")[-1])) if ref else None


def sheet_rows(ws, obj: dict, cols: list[dict]) -> list[dict]:
    """Строки данных листа по описанию объекта карты (для вкладки «Документы»)."""
    return _sheet_rows(ws, obj["строка_заголовков"], cols, _table_end(obj))


def _excel_table(ws):
    """Первая «умная таблица» Excel на листе (ListObject) или None."""
    tables = list(getattr(ws, "tables", {}).values())
    return tables[0] if tables else None


def scan_xlsx(path: Path, rel: str) -> list[dict]:
    wb = openpyxl.load_workbook(path, data_only=False)
    names = sorted(wb.defined_names.keys()) if hasattr(wb.defined_names, "keys") else []
    objects = []
    for ws in wb.worksheets:
        table = _excel_table(ws)
        span, end = None, None
        if table is not None:
            first, last = table.ref.split(":")
            header = int(re.sub(r"^\D+", "", first))
            end = int(re.sub(r"^\D+", "", last))
            span = (column_index_from_string(re.sub(r"\d+$", "", first)),
                    column_index_from_string(re.sub(r"\d+$", "", last)))
        else:
            header = _header_row(ws)
        name = f"{rel}/{ws.title}"
        obj: dict[str, Any] = {"имя": name, "вид": "лист", "синоним": f"{Path(rel).stem}, лист {ws.title}",
                               "файл": rel, "лист": ws.title, "поля": [], "действия": [], "правила": [],
                               "описание": {"назначение": ""}, "состояние": "черновик"}
        if ws.sheet_state != "visible":
            obj["скрытый"] = True
        if header is None:
            obj["описание"]["назначение"] = "Лист без таблицы (строка заголовков не найдена)."
            obj["хеш"] = _hash([ws.title, None])
            objects.append(obj)
            continue
        two_rows = table is None and _two_row_header(ws, header)
        cols = _columns(ws, header, two_rows, span)
        if two_rows:
            header += 1
        rows = _sheet_rows(ws, header, cols, end)
        if table is not None:
            obj["таблица_excel"] = {"имя": table.displayName, "диапазон": table.ref}
        fields = []
        for c in cols:
            kinds = {t for r in rows[:TYPE_SCAN] if (t := _value_type(r[c["имя"]])) is not None}
            required = bool(rows) and all(r[c["имя"]] not in (None, "") for r in rows)
            fields.append({"имя": c["имя"], "синоним": "", "тип": " | ".join(sorted(kinds)) or "пусто",
                           "обязательный": required, "пд": map_format.is_pd(c["имя"]), "только_чтение": "формула" in kinds,
                           "столбец": get_column_letter(c["столбец"])})
        key = next((f["имя"] for f in fields if _KEY_NAMES.search(f["имя"]) and rows
                    and len({str(r[f["имя"]]) for r in rows}) == len(rows) and f["обязательный"]), None)
        obj.update(
            поля=fields, строка_заголовков=header, строк=len(rows),
            описание={"назначение": f"Таблица на листе «{ws.title}» файла {rel}: "
                                    f"{', '.join(f['имя'] for f in fields)}."},
            действия=_sheet_actions(key),
            хеш=_hash([ws.title, header, [(f["имя"], f["тип"]) for f in fields]]),
        )
        if obj.get("скрытый"):
            obj["описание"]["назначение"] += " Лист скрыт в Excel."
        if key:
            obj["ключ"] = key
            obj["правила"].append({"текст": f"Столбец «{key}» уникален и заполнен во всех строках: по нему "
                                            "находятся строки для изменения.", "источник": "структура", "проверено": True})
        if names:
            obj["именованные_диапазоны"] = names
        objects.append(obj)
    return objects


def _action(name: str, kind: str, op: str) -> dict:
    return {"имя": name, "вид": kind, "риск": "нет" if kind == "чтение" else "запись",
            "как": {"операция": op}, "источник": "код", "подтверждено": True}


def _sheet_actions(key: str | None) -> list[dict]:
    actions = [_action("прочитать строки", "чтение", "read"),
               _action("добавить строки", "создание", "append")]
    if key:
        actions.append(_action("изменить строку", "изменение", "update"))
    return actions


# ---------------------------------------------------------------- Word

_MERGE = re.compile(r'MERGEFIELD\s+(?:"([^"]+)"|(\S+))', re.I)


def _roots(document) -> list:
    """Корневые элементы частей документа: тело и собственные (не унаследованные) колонтитулы."""
    roots = [document.element.body]
    for section in document.sections:
        for part in (section.header, section.footer, section.first_page_header, section.first_page_footer,
                     section.even_page_header, section.even_page_footer):
            if not part.is_linked_to_previous:
                roots.append(part._element)
    return roots


def _paragraphs(document) -> list:
    """Все абзацы документа на любой глубине: тело, ячейки таблиц (и вложенных), надписи, элементы
    управления содержимым, колонтитулы."""
    return [Paragraph(p, None) for root in _roots(document) for p in root.iter(qn("w:p"))]


def _complex_fields(p) -> list[dict]:
    """Составные поля Word в абзаце (fldChar begin, instrText, separate, результат, end)."""
    fields, cur, state = [], None, None
    for r in p.xpath("./w:r | ./w:hyperlink/w:r"):
        fc = r.find(qn("w:fldChar"))
        if fc is not None:
            kind = fc.get(qn("w:fldCharType"))
            if kind == "begin":
                cur, state = {"код": "", "фрагменты": [r], "результат": []}, "код"
            elif kind == "separate" and cur:
                state = "результат"
                cur["фрагменты"].append(r)
            elif kind == "end" and cur:
                cur["фрагменты"].append(r)
                fields.append(cur)
                cur, state = None, None
            continue
        if state == "код":
            cur["код"] += "".join(x.text or "" for x in r.iter(qn("w:instrText")))
            cur["фрагменты"].append(r)
        elif state == "результат":
            cur["результат"].append(r)
            cur["фрагменты"].append(r)
    return fields


def _merge_name(code: str) -> str | None:
    m = _MERGE.search(code or "")
    return (m.group(1) or m.group(2)) if m else None


def _content_control_name(sdt) -> str | None:
    pr = sdt.find(qn("w:sdtPr"))
    if pr is None or pr.find(qn("w:docPartObj")) is not None:  # оглавление и стандартные блоки не поля
        return None
    for tag in ("w:alias", "w:tag"):
        el = pr.find(qn(tag))
        if el is not None and (el.get(qn("w:val")) or "").strip():
            return el.get(qn("w:val")).strip()
    return None


def _special_fields(document) -> list[tuple[str, str]]:
    """Поля слияния MERGEFIELD и элементы управления содержимым: (имя, вид)."""
    found = []
    for root in _roots(document):
        for el in root.iter(qn("w:fldSimple")):
            if name := _merge_name(el.get(qn("w:instr"))):
                found.append((name, "слияние"))
        for p in root.iter(qn("w:p")):
            found += [(n, "слияние") for f in _complex_fields(p) if (n := _merge_name(f["код"]))]
        for sdt in root.iter(qn("w:sdt")):
            if name := _content_control_name(sdt):
                found.append((name, "элемент управления"))
    return found


def _text_run(template, text: str):
    """Новый фрагмент текста с оформлением фрагмента-образца."""
    run = OxmlElement("w:r")
    rpr = template.find(qn("w:rPr")) if template is not None else None
    if rpr is not None:
        rpr = copy.deepcopy(rpr)
        for style in rpr.findall(qn("w:rStyle")):  # стиль «Текст заполнителя» серый
            rpr.remove(style)
        run.append(rpr)
    t = OxmlElement("w:t")
    t.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
    t.text = text
    run.append(t)
    return run


def _fill_special(document, values: dict) -> None:
    """Подстановка значений в поля слияния и элементы управления содержимым."""
    for root in _roots(document):
        for el in list(root.iter(qn("w:fldSimple"))):
            name = _merge_name(el.get(qn("w:instr")))
            if name in values:
                el.addprevious(_text_run(el.find(qn("w:r")), str(values[name])))
                el.getparent().remove(el)
        for p in list(root.iter(qn("w:p"))):
            for f in _complex_fields(p):
                name = _merge_name(f["код"])
                if name in values:
                    first = f["фрагменты"][0]
                    first.addprevious(_text_run((f["результат"] or [first])[0], str(values[name])))
                    for r in f["фрагменты"]:
                        r.getparent().remove(r)
        for sdt in list(root.iter(qn("w:sdt"))):
            name = _content_control_name(sdt)
            if name not in values:
                continue
            pr, content = sdt.find(qn("w:sdtPr")), sdt.find(qn("w:sdtContent"))
            for el in pr.findall(qn("w:showingPlcHdr")):
                pr.remove(el)
            runs = list(content.iter(qn("w:r")))
            new = _text_run(runs[0] if runs else None, str(values[name]))
            for r in runs:
                r.getparent().remove(r)
            target = next(content.iter(qn("w:p")), None)
            (target if target is not None else content).append(new)


def _template_row(table) -> int | None:
    for i, row in enumerate(table.rows):
        if any(PLACEHOLDER.search(c.text) for c in row.cells):
            return i
    return None


def scan_docx(path: Path, rel: str) -> list[dict]:
    document = docx.Document(path)
    headings = [p.text.strip() for p in document.paragraphs
                if p.text.strip() and (p.style.name.startswith(("Heading", "Заголовок", "Title")))]
    tables, in_tables = [], set()
    for n, table in enumerate(document.tables, start=1):
        head = [" ".join(c.text.split()) for c in table.rows[0].cells] if table.rows else []
        t: dict[str, Any] = {"имя": f"Таблица {n}", "синоним": ", ".join(h for h in head if h), "поля": []}
        row = _template_row(table)
        if row is not None:
            names = list(dict.fromkeys(m for c in table.rows[row].cells for m in PLACEHOLDER.findall(c.text)))
            in_tables.update(names)
            t["поля"] = [{"имя": m, "синоним": "", "тип": "текст", "обязательный": True, "пд": map_format.is_pd(m),
                          "только_чтение": False} for m in names]
            t["строка_шаблона"] = row
        tables.append(t)
    placeholders = list(dict.fromkeys(m for p in _paragraphs(document) for m in PLACEHOLDER.findall(p.text)))
    fields = [{"имя": m, "синоним": "", "тип": "текст", "обязательный": True, "пд": map_format.is_pd(m),
               "только_чтение": False} for m in placeholders if m not in in_tables]
    known = {f["имя"] for f in fields} | in_tables
    for name, kind in dict.fromkeys(_special_fields(document)):
        if name not in known:
            known.add(name)
            fields.append({"имя": name, "синоним": "", "тип": "текст", "обязательный": True,
                           "пд": map_format.is_pd(name), "только_чтение": False, "вид_поля": kind})
    actions = [_action("прочитать текст", "чтение", "read")]
    template = bool(fields or any(t["поля"] for t in tables))
    if template:
        actions.append(_action("заполнить шаблон", "создание", "fill"))
    actions.append(_action("изменить документ", "изменение", "edit"))  # docs_word: правка по номерам блоков
    purpose = (f"Шаблон документа Word {rel}: поля для подстановки {', '.join(f['имя'] for f in fields)}."
               if template else f"Документ Word {rel}.")
    if headings:
        purpose += f" Разделы: {'; '.join(headings[:15])}."
    return [{
        "имя": rel, "вид": "шаблон Word" if template else "документ Word", "синоним": Path(rel).stem,
        "файл": rel, "поля": fields, "таблицы": tables, "разделы": headings, "действия": actions, "правила": [],
        "описание": {"назначение": purpose}, "состояние": "черновик",
        "хеш": _hash([headings, [(t["имя"], t["синоним"], [f["имя"] for f in t["поля"]]) for t in tables],
                      [f["имя"] for f in fields], [a["имя"] for a in actions]]),
    }]


# ---------------------------------------------------------------- карта папки

def _files(folder: Path) -> list[Path]:
    return sorted(p for p in folder.rglob("*")
                  if p.is_file() and p.suffix.lower() in EXCEL + WORD and not p.name.startswith("~$")
                  and RESULTS not in p.relative_to(folder).parts)


def scan_folder(folder: Path, system_id: str = "docs", title: str = "Документы Excel и Word",
                previous: dict | None = None) -> dict:
    """Карта рабочей папки. Состояние «подтверждено» у неизменившихся объектов переносится из прежней карты."""
    objects: dict[str, dict] = {}
    errors: dict[str, str] = {}
    for path in _files(folder):
        rel = path.relative_to(folder).as_posix()
        try:
            found = scan_xlsx(path, rel) if path.suffix.lower() in EXCEL else scan_docx(path, rel)
        except Exception as exc:  # повреждённый или защищённый файл не мешает остальным
            errors[rel] = f"{type(exc).__name__}: {exc}"
            continue
        for obj in found:
            old = ((previous or {}).get("объекты") or {}).get(obj["имя"])
            if old and old.get("хеш") == obj["хеш"] and old.get("состояние") == "подтверждено":
                obj["состояние"] = "подтверждено"
            objects[obj["имя"]] = obj
    data = {"версия_формата": map_format.FORMAT_VERSION,
            "система": {"id": system_id, "тип": "docs", "название": title, "адрес": str(folder),
                        "построена": datetime.now().isoformat(timespec="seconds"), "разведчик": "docs_scout 1.0"},
            "объекты": objects, "связи": []}
    if errors:
        data["ошибки_чтения"] = errors
    return data


def changes(old: dict | None, new: dict) -> dict:
    """Что изменилось в структуре файлов по сравнению с прежней картой."""
    before = {n: o.get("хеш") for n, o in ((old or {}).get("объекты") or {}).items()}
    after = {n: o.get("хеш") for n, o in new["объекты"].items()}
    return {"новые": sorted(set(after) - set(before)), "удалённые": sorted(set(before) - set(after)),
            "изменённые": sorted(n for n in set(after) & set(before) if after[n] != before[n])}


class MapCache:
    """Карта рабочей папки с пересборкой при изменении файлов (сравнение по времени и размеру).

    Карту читают и MCP-сервер документов, и вкладка «Документы» приложения: каждый держит свой кэш,
    файл карты общий и записывается атомарно.
    """

    def __init__(self, folder: Path, map_path: Path, system_id: str = "docs",
                 title: str = "Документы Excel и Word") -> None:
        self.folder, self.map_path = Path(folder), Path(map_path)
        self.system_id, self.title = system_id, title
        self._lock = threading.Lock()
        self._data: dict | None = None
        self._stamp: Any = None
        self.last_changes: dict = {}

    def _folder_stamp(self) -> tuple:
        return tuple((p.relative_to(self.folder).as_posix(), p.stat().st_mtime_ns, p.stat().st_size)
                     for p in _files(self.folder))

    def get(self) -> dict:
        with self._lock:
            if not self.folder.is_dir():
                raise FileNotFoundError(f"Рабочая папка документов не найдена: {self.folder}")
            stamp = self._folder_stamp()
            if self._data is not None and stamp == self._stamp:
                return self._data
            old = self._data
            if old is None and self.map_path.exists():
                old = json.loads(self.map_path.read_text(encoding="utf-8"))
            new = scan_folder(self.folder, self.system_id, self.title, previous=old)
            diff = changes(old, new)
            if old is None or any(diff.values()):
                self.map_path.parent.mkdir(parents=True, exist_ok=True)
                tmp = self.map_path.with_name(f"{self.map_path.name}.{os.getpid()}.tmp")
                tmp.write_text(json.dumps(new, ensure_ascii=False, indent=1), encoding="utf-8")
                tmp.replace(self.map_path)
            elif old is not None:
                new = old  # структура не изменилась: прежняя карта (с подтверждениями человека)
            self._data, self._stamp = new, stamp
            self.last_changes = diff if old is not None else {}
            return new


# ---------------------------------------------------------------- исполнитель

class DocsError(Exception):
    pass


def _result_path(folder: Path, rel: str, suffix: str = "", ext: str | None = None) -> Path:
    src = Path(rel)
    stamp = datetime.now().strftime("%Y-%m-%d %H%M%S")
    out = folder / RESULTS / f"{src.stem}{' ' + suffix if suffix else ''} ({stamp}){ext or src.suffix}"
    n = 1
    while out.exists():
        n += 1
        out = out.with_name(f"{out.stem}-{n}{out.suffix}")
    return out


def _match(cell: Any, wanted: Any) -> bool:
    if isinstance(wanted, (int, float)) and not isinstance(wanted, bool) and isinstance(cell, (int, float)):
        return float(cell) == float(wanted)
    return str(_plain(cell)).strip().lower().replace("ё", "е") == str(wanted).strip().lower().replace("ё", "е")


def read_sheet(folder: Path, obj: dict, filter: dict, fields: list[str], limit: int = MAX_ROWS) -> dict:
    if not obj.get("поля"):
        return {"ошибка": f"На листе {obj['имя']} нет таблицы"}
    wb = openpyxl.load_workbook(folder / obj["файл"], data_only=True, read_only=True)
    ws = wb[obj["лист"]]
    cols = [{"имя": f["имя"], "столбец": column_index_from_string(f["столбец"])} for f in obj["поля"]]
    rows = [r for r in sheet_rows(ws, obj, cols) if all(_match(r.get(k), v) for k, v in filter.items())]
    wb.close()
    shown = [{f: _plain(r.get(f)) for f in fields} for r in rows[:limit]]
    result = {"объект": obj["имя"], "строки": shown, "всего": len(rows)}
    if len(rows) > limit:
        result["показано"] = limit
    if any(f.get("тип") == "формула" for f in obj["поля"]):
        result["примечание"] = ("Формулы показаны значениями, сохранёнными при последнем сохранении файла в Excel; "
                                "пусто, если файл не сохранялся в Excel после изменения.")
    return result


def read_document(folder: Path, obj: dict) -> dict:
    document = docx.Document(folder / obj["файл"])
    text = "\n".join(p.text for p in document.paragraphs if p.text.strip())
    tables = [[[mask_pd(c.text.strip()) for c in row.cells] for row in t.rows] for t in document.tables]
    import docs_word

    return {"объект": obj["имя"], "текст": mask_pd(text)[:20000], "таблицы": tables,
            **docs_word.word_blocks(document),
            "примечание": "Телефоны, e-mail, ИНН, паспортные данные и VIN в тексте скрыты. Номера блоков "
                          "(p-N абзацы, t-N:rRcC ячейки) нужны для действия «изменить документ»."}


def _check_columns(obj: dict, rows: list[dict]) -> None:
    known = {f["имя"]: f for f in obj["поля"]}
    unknown = sorted({k for r in rows for k in r if k not in known})
    if unknown:
        raise DocsError(f"На листе {obj['имя']} нет столбцов: {', '.join(unknown)}. Столбцы: {', '.join(known)}")
    pd = sorted({k for r in rows for k in r if known[k].get("пд")})
    if pd:
        raise DocsError(f"Столбцы с персональными данными через агента не заполняются: {', '.join(pd)}")
    formulas = sorted({k for r in rows for k in r if known[k].get("только_чтение")})
    if formulas:
        raise DocsError(f"Столбцы с формулами не заполняются: {', '.join(formulas)}")


def _rows_from(values: dict) -> list[dict]:
    rows = values.get("строки")
    if rows is None:
        return [values]
    if not isinstance(rows, list) or not all(isinstance(r, dict) for r in rows):
        raise DocsError("«строки» должны быть списком словарей {столбец: значение}")
    return rows


def append_rows(folder: Path, obj: dict, values: dict, dry_run: bool = False) -> dict:
    rows = _rows_from(values)
    if not rows:
        raise DocsError("Нет строк для добавления")
    _check_columns(obj, rows)
    missing = sorted({f["имя"] for f in obj["поля"] if f["обязательный"] and not f["только_чтение"]
                      for r in rows if r.get(f["имя"]) in (None, "")})
    if missing:
        raise DocsError(f"Не заполнены столбцы, которые заполнены во всех строках листа: {', '.join(missing)}")
    if dry_run:
        return {"проверка": "пройдена", "строк": len(rows)}
    src = folder / obj["файл"]
    wb = openpyxl.load_workbook(src)
    ws = wb[obj["лист"]]
    cols = [{"имя": f["имя"], "столбец": column_index_from_string(f["столбец"])} for f in obj["поля"]]
    end = _table_end(obj)
    existing = _numbered_rows(ws, obj["строка_заголовков"], cols, end)
    start = (existing[-1][0] if existing else obj["строка_заголовков"]) + 1
    letters = {f["имя"]: f["столбец"] for f in obj["поля"]}
    # Строки ниже таблицы могут быть заняты (другая таблица, итоги, заметки): запись поверх запрещена.
    busy = sorted({start + i for i in range(len(rows)) for c in letters.values()
                   if ws[f"{c}{start + i}"].value not in (None, "")})
    if end is not None and start + len(rows) - 1 > end:
        busy += [n for n in range(end + 1, start + len(rows))
                 if any(ws.cell(n, c).value not in (None, "") for c in range(1, ws.max_column + 1))]
    if busy:
        raise DocsError(f"Под таблицей листа {obj['имя']} заняты строки {', '.join(map(str, sorted(set(busy))[:5]))}: "
                        "добавление остановлено, чтобы не затереть данные. Добавьте строки в Excel вручную.")
    for i, row in enumerate(rows):
        for col, value in row.items():
            ws[f"{letters[col]}{start + i}"] = value
    if end is not None and start + len(rows) - 1 > end:
        table = _excel_table(ws)
        first = table.ref.split(":")[0]
        table.ref = f"{first}:{re.sub(r'\d+$', '', table.ref.split(':')[1])}{start + len(rows) - 1}"
    out = _result_path(folder, obj["файл"], "изменено")
    out.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out)
    return {"создан_файл": out.relative_to(folder).as_posix(), "добавлено_строк": len(rows),
            "примечание": "Исходный файл не изменён."}


def update_row(folder: Path, obj: dict, values: dict, dry_run: bool = False) -> dict:
    key = obj.get("ключ")
    if not key:
        raise DocsError(f"На листе {obj['имя']} нет ключевого столбца: строку для изменения не найти")
    if values.get(key) in (None, ""):
        raise DocsError(f"Укажите значение ключевого столбца «{key}», чтобы найти строку")
    changes_ = {k: v for k, v in values.items() if k != key}
    if not changes_:
        raise DocsError("Нет новых значений")
    _check_columns(obj, [changes_])
    wb = openpyxl.load_workbook(folder / obj["файл"], data_only=True, read_only=True)
    cols = [{"имя": f["имя"], "столбец": column_index_from_string(f["столбец"])} for f in obj["поля"]]
    numbered = _numbered_rows(wb[obj["лист"]], obj["строка_заголовков"], cols, _table_end(obj))
    wb.close()
    rows = [r for _, r in numbered]
    found = [i for i, r in enumerate(rows) if _match(r.get(key), values[key])]
    if len(found) != 1:
        raise DocsError(f"Строка с {key} = {values[key]} не найдена" if not found else f"Строк с {key} = {values[key]} несколько")
    before = {k: _plain(rows[found[0]].get(k)) for k in changes_}
    if dry_run:
        return {"проверка": "пройдена", "было": before, "станет": changes_}
    out = _result_path(folder, obj["файл"], "изменено")
    out.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(folder / obj["файл"], out)
    wb = openpyxl.load_workbook(out)
    ws = wb[obj["лист"]]
    letters = {f["имя"]: f["столбец"] for f in obj["поля"]}
    row_number = numbered[found[0]][0]
    for col, value in changes_.items():
        ws[f"{letters[col]}{row_number}"] = value
    wb.save(out)
    return {"создан_файл": out.relative_to(folder).as_posix(), "было": before, "стало": changes_,
            "примечание": "Исходный файл не изменён."}


def _replace_in_paragraph(paragraph, values: dict) -> None:
    """Подстановка {{имя}} в абзаце. Если поле разбито на несколько фрагментов, текст собирается
    в первый фрагмент (его оформление сохраняется)."""
    if not PLACEHOLDER.search(paragraph.text):
        return

    def repl(m: re.Match) -> str:
        return str(values.get(m.group(1), m.group(0)))

    for run in paragraph.runs:
        if PLACEHOLDER.search(run.text):
            run.text = PLACEHOLDER.sub(repl, run.text)
    if PLACEHOLDER.search(paragraph.text) and paragraph.runs:
        text = PLACEHOLDER.sub(repl, paragraph.text)
        paragraph.runs[0].text = text
        for run in paragraph.runs[1:]:
            run.text = ""


def fill_template(folder: Path, obj: dict, values: dict, dry_run: bool = False, allow_pd: bool = False) -> dict:
    """allow_pd=True только для заполнения человеком во вкладке «Документы»: данные не покидают компьютер."""
    fields = {f["имя"] for f in obj["поля"]}
    tables = {t["имя"]: t for t in obj.get("таблицы", []) if t["поля"]}
    unknown = sorted(k for k in values if k not in fields and k not in tables)
    if unknown:
        raise DocsError(f"В шаблоне нет полей: {', '.join(unknown)}. Поля: {', '.join(sorted(fields))}; "
                        f"таблицы: {', '.join(tables) or 'нет'}")
    missing = sorted(f for f in fields if values.get(f) in (None, ""))
    if missing:
        raise DocsError(f"Не заполнены поля шаблона: {', '.join(missing)}")
    pd = sorted(f["имя"] for f in obj["поля"] if f.get("пд") and values.get(f["имя"]))
    if pd and not allow_pd:
        raise DocsError(f"Поля с персональными данными через агента не заполняются: {', '.join(pd)}")
    for name, t in tables.items():
        lines = values.get(name, [])
        if not isinstance(lines, list) or not all(isinstance(r, dict) for r in lines):
            raise DocsError(f"«{name}»: нужен список строк {{поле: значение}}")
        need = {f["имя"] for f in t["поля"]}
        bad = sorted({k for r in lines for k in r if k not in need})
        if bad:
            raise DocsError(f"В «{name}» нет полей: {', '.join(bad)}. Поля строки: {', '.join(sorted(need))}")
    if dry_run:
        return {"проверка": "пройдена"}
    document = docx.Document(folder / obj["файл"])
    for n, table in enumerate(document.tables, start=1):
        t = tables.get(f"Таблица {n}")
        if t is None:
            continue
        template = table.rows[t["строка_шаблона"]]._tr
        for line in values.get(t["имя"], []):
            new = copy.deepcopy(template)
            template.addprevious(new)
            row = _Row(new, table)
            for cell in row.cells:
                for p in cell.paragraphs:
                    _replace_in_paragraph(p, {k: _plain(v) for k, v in line.items()})
        template.getparent().remove(template)
    plain = {k: _plain(v) for k, v in values.items() if k in fields}
    for p in _paragraphs(document):
        _replace_in_paragraph(p, plain)
    _fill_special(document, plain)
    out = _result_path(folder, obj["файл"], "заполнен")
    out.parent.mkdir(parents=True, exist_ok=True)
    document.save(out)
    return {"создан_файл": out.relative_to(folder).as_posix(), "примечание": "Шаблон не изменён."}


def export_table(folder: Path, title: str, columns: list[str], rows: list[list[Any]], dry_run: bool = False) -> dict:
    """Новый файл Excel из таблицы (например, выгрузка данных 1С)."""
    if not columns:
        raise DocsError("Нет столбцов")
    pd = [c for c in columns if map_format.is_pd(c)]
    if pd:
        raise DocsError(f"Столбцы с персональными данными не выгружаются: {', '.join(pd)}")
    bad = [i for i, r in enumerate(rows, start=1) if not isinstance(r, list) or len(r) != len(columns)]
    if bad:
        raise DocsError(f"В строках {bad[:5]} число значений не совпадает с числом столбцов ({len(columns)})")
    if dry_run:
        return {"проверка": "пройдена", "строк": len(rows)}
    safe = re.sub(r'[\\/:*?"<>|]+', " ", title).strip() or "Выгрузка"
    out = _result_path(folder, safe + ".xlsx")
    out.parent.mkdir(parents=True, exist_ok=True)
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = safe[:31]
    ws.append(columns)
    for cell in ws[1]:
        cell.font = openpyxl.styles.Font(bold=True)
    for r in rows:
        ws.append(r)
    for i, c in enumerate(columns, start=1):
        width = max([len(str(c)), *(len(str(r[i - 1])) for r in rows if r[i - 1] is not None)], default=10)
        ws.column_dimensions[get_column_letter(i)].width = min(60, width + 2)
    wb.save(out)
    return {"создан_файл": out.relative_to(folder).as_posix(), "строк": len(rows)}
