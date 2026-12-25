"""Карта системы 1С: структура конфигурации, связи объектов и описания для агентов.

Источник: выгрузка конфигурации в XML (Конфигуратор: Конфигурация → Выгрузить конфигурацию в файлы,
или пакетно DESIGNER /DumpConfigToFiles). Данные базы не читаются: карта строится только по метаданным
и коду, поэтому её можно отдавать внешней модели. Код перед любой моделью обезличивается (sanitize_code).

Комментарии процедур и тексты запросов, попадающие в карту, тоже проходят обезличивание.

Имена объектов в карте совпадают с языком запросов 1С: «Документ.ЗаказНаряд», «РегистрНакопления.Продажи».
"""

import hashlib
import html
import json
import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

MAP_PATH = Path(__file__).resolve().parent / "data" / "system_map.json"

NS = {
    "md": "http://v8.1c.ru/8.3/MDClasses",
    "v8": "http://v8.1c.ru/8.1/data/core",
    "xr": "http://v8.1c.ru/8.3/xcf/readable",
}


@dataclass(frozen=True)
class Kind:
    folder: str
    tag: str        # имя элемента в XML и префикс в ссылках MDObjectRef
    prefix: str     # префикс в языке запросов
    title: str      # заголовок группы


KINDS = [
    Kind("Subsystems", "Subsystem", "Подсистема", "Подсистемы"),
    Kind("Catalogs", "Catalog", "Справочник", "Справочники"),
    Kind("Documents", "Document", "Документ", "Документы"),
    Kind("Enums", "Enum", "Перечисление", "Перечисления"),
    Kind("AccumulationRegisters", "AccumulationRegister", "РегистрНакопления", "Регистры накопления"),
    Kind("InformationRegisters", "InformationRegister", "РегистрСведений", "Регистры сведений"),
    Kind("Reports", "Report", "Отчет", "Отчёты"),
    Kind("DataProcessors", "DataProcessor", "Обработка", "Обработки"),
    Kind("CommonModules", "CommonModule", "ОбщийМодуль", "Общие модули"),
    Kind("CommonForms", "CommonForm", "ОбщаяФорма", "Общие формы"),
    Kind("Roles", "Role", "Роль", "Роли"),
]
BY_TAG = {k.tag: k for k in KINDS}
BY_PREFIX = {k.prefix: k for k in KINDS}

# Ссылочные типы в XML → префиксы языка запросов
REF_TYPES = {
    "CatalogRef": "Справочник", "DocumentRef": "Документ", "EnumRef": "Перечисление",
    "ChartOfCharacteristicTypesRef": "ПланВидовХарактеристик", "ChartOfAccountsRef": "ПланСчетов",
    "BusinessProcessRef": "БизнесПроцесс", "TaskRef": "Задача", "ExchangePlanRef": "ПланОбмена",
}
MODULE_TITLES = {
    "ObjectModule.bsl": "Модуль объекта",
    "ManagerModule.bsl": "Модуль менеджера",
    "RecordSetModule.bsl": "Модуль набора записей",
    "Module.bsl": "Модуль",
    "CommandModule.bsl": "Модуль команды",
}
EVENT_HANDLERS = {
    "ОбработкаПроведения": "при проведении",
    "ОбработкаУдаленияПроведения": "при отмене проведения",
    "ОбработкаПроверкиЗаполнения": "проверка заполнения",
    "ОбработкаЗаполнения": "заполнение нового объекта",
    "ПередЗаписью": "перед записью",
    "ПриЗаписи": "при записи",
    "ПередУдалением": "перед удалением",
    "ПриКопировании": "при копировании",
}


# ---------------------------------------------------------------- разбор XML

def _text(el: ET.Element | None, path: str) -> str:
    if el is None:
        return ""
    found = el.find(path, NS)
    return (found.text or "").strip() if found is not None else ""


def _synonym(props: ET.Element) -> str:
    for item in props.findall("md:Synonym/v8:item", NS):
        if _text(item, "v8:lang") == "ru":
            return _text(item, "v8:content")
    return _text(props, "md:Synonym/v8:item/v8:content")


def _refs(props: ET.Element, tag: str) -> list[str]:
    return [ref_name(i.text or "") for i in props.findall(f"md:{tag}/xr:Item", NS) if i.text]


def ref_name(md_ref: str) -> str:
    """'Catalog.Клиенты' → 'Справочник.Клиенты'."""
    tag, _, name = md_ref.partition(".")
    kind = BY_TAG.get(tag)
    return f"{kind.prefix}.{name}" if kind else md_ref


def _types(props: ET.Element) -> list[str]:
    type_el = props.find("md:Type", NS)
    if type_el is None:
        return []
    result = []
    for t in type_el.findall("v8:Type", NS):
        raw = (t.text or "").split(":", 1)[-1]
        base, _, name = raw.partition(".")
        if base in REF_TYPES:
            result.append(f"{REF_TYPES[base]}.{name}")
        elif raw == "string":
            length = _text(type_el, "v8:StringQualifiers/v8:Length")
            result.append(f"Строка({length})" if length and length != "0" else "Строка")
        elif raw == "decimal":
            digits = _text(type_el, "v8:NumberQualifiers/v8:Digits")
            fraction = _text(type_el, "v8:NumberQualifiers/v8:FractionDigits") or "0"
            result.append(f"Число({digits},{fraction})" if digits else "Число")
        elif raw == "boolean":
            result.append("Булево")
        elif raw == "dateTime":
            parts = _text(type_el, "v8:DateQualifiers/v8:DateFractions")
            result.append({"Date": "Дата (без времени)", "Time": "Время"}.get(parts, "Дата"))
        elif raw == "ValueStorage":
            result.append("ХранилищеЗначения")
        else:
            result.append(raw)
    return result


def _fields(container: ET.Element | None, tag: str) -> list[dict]:
    if container is None:
        return []
    fields = []
    for el in container.findall(f"md:{tag}", NS):
        props = el.find("md:Properties", NS)
        fields.append({
            "имя": _text(props, "md:Name"),
            "синоним": _synonym(props),
            "тип": _types(props),
            **({"обязательный": True} if _text(props, "md:FillChecking") == "ShowError" else {}),
            **({"комментарий": c} if (c := _text(props, "md:Comment")) else {}),
        })
    return fields


def _standard_fields(kind: Kind, props: ET.Element) -> list[str]:
    if kind.tag == "Catalog":
        fields = ["Ссылка"]
        if _text(props, "md:CodeLength") not in ("", "0"):
            fields.append("Код")
        if _text(props, "md:DescriptionLength") not in ("", "0"):
            fields.append("Наименование")
        if props.find("md:Owners/xr:Item", NS) is not None:
            fields.append("Владелец")
        if _text(props, "md:Hierarchical") == "true":
            fields.append("Родитель")
            # «папки и элементы» (по умолчанию в 1С): у папок-групп ЭтоГруппа = Истина
            if _text(props, "md:HierarchyType") in ("", "HierarchyFoldersAndItems"):
                fields.append("ЭтоГруппа")
        return fields + ["ПометкаУдаления"]
    if kind.tag == "Document":
        return ["Ссылка", "Номер", "Дата", "Проведен", "ПометкаУдаления"]
    if kind.tag == "AccumulationRegister":
        fields = ["Период", "Регистратор"]
        if _text(props, "md:RegisterType") == "Balance":
            fields.append("ВидДвижения")
        return fields
    if kind.tag == "InformationRegister":
        fields = []
        if _text(props, "md:InformationRegisterPeriodicity") not in ("", "Nonperiodical"):
            fields.append("Период")
        if _text(props, "md:WriteMode") == "RecorderSubordinate":
            fields.append("Регистратор")
        return fields
    if kind.tag == "Enum":
        return ["Ссылка"]
    return []


def _virtual_tables(kind: Kind, props: ET.Element) -> list[str]:
    if kind.tag == "AccumulationRegister":
        if _text(props, "md:RegisterType") == "Balance":
            return ["Остатки", "Обороты", "ОстаткиИОбороты"]
        return ["Обороты"]
    if kind.tag == "InformationRegister" and _text(props, "md:InformationRegisterPeriodicity") not in (
            "", "Nonperiodical"):
        return ["СрезПоследних", "СрезПервых"]
    return []


_PROC_RE = re.compile(
    r"^[ \t]*(Процедура|Функция)[ \t]+([\wА-Яа-яЁё]+)[ \t]*\(([^)]*)\)[ \t]*(Экспорт)?", re.M | re.I)


def _procedures(code: str) -> list[dict]:
    procs = []
    lines = code.splitlines()
    for m in _PROC_RE.finditer(code):
        line_no = code.count("\n", 0, m.start())
        comment = []
        i = line_no - 1
        while i >= 0 and lines[i].strip().startswith("//"):
            comment.insert(0, lines[i].strip().lstrip("/").strip())
            i -= 1
        params = re.sub(r"\s+", " ", m.group(3)).strip()
        procs.append({
            "имя": m.group(2),
            "вид": "функция" if m.group(1).lower() == "функция" else "процедура",
            "параметры": params,
            "экспорт": bool(m.group(4)),
            **({"событие": EVENT_HANDLERS[m.group(2)]} if m.group(2) in EVENT_HANDLERS else {}),
            **({"комментарий": sanitize_code(" ".join(comment))} if comment else {}),
        })
    return procs


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8-sig", errors="replace")


def _modules(obj_dir: Path, src: Path) -> list[dict]:
    if not obj_dir.is_dir():
        return []
    modules = []
    for path in sorted(obj_dir.rglob("*.bsl")):
        rel = path.relative_to(obj_dir).parts
        if "Forms" in rel:
            title = f"Модуль формы {rel[rel.index('Forms') + 1]}"
        elif "Commands" in rel:
            title = f"Модуль команды {rel[rel.index('Commands') + 1]}"
        else:
            title = MODULE_TITLES.get(path.name, path.name)
        code = _read(path)
        modules.append({
            "название": title,
            "файл": str(path.relative_to(src)).replace("\\", "/"),
            "строк": code.count("\n") + 1,
            "процедуры": _procedures(code),
        })
    return modules


def _report_queries(obj_dir: Path) -> list[str]:
    queries = []
    for path in obj_dir.rglob("Template.xml") if obj_dir.is_dir() else []:
        text = _read(path)
        for m in re.finditer(r"<query>(.*?)</query>", text, re.S):
            queries.append(sanitize_code(html.unescape(m.group(1)).strip()))
    return queries


def _source_hash(xml_path: Path, obj_dir: Path) -> str:
    h = hashlib.sha256(xml_path.read_bytes())
    if obj_dir.is_dir():
        for path in sorted(obj_dir.rglob("*")):
            if path.is_file() and path.suffix in (".bsl", ".xml"):
                h.update(path.read_bytes())
    return h.hexdigest()[:16]


# Права ролей, которые важны агенту: данные (чтение, запись, проведение) и вход через внешнее соединение (COM).
DATA_RIGHTS = ("Read", "Insert", "Update", "Delete", "Posting", "UndoPosting", "Use")
CONFIG_RIGHTS = ("ExternalConnection", "Administration", "DataAdministration")
_RIGHTS_NS = "{http://v8.1c.ru/8.2/roles}"


def _role_rights(obj_dir: Path) -> tuple[dict[str, list[str]], list[str]]:
    """Права роли из Ext/Rights.xml: {объект в именах карты: [права]} и права на конфигурацию в целом.
    Объекты без прав в файле недоступны (в конфигурации setForNewObjects = false)."""
    path = obj_dir / "Ext" / "Rights.xml"
    if not path.is_file():
        return {}, []
    objects: dict[str, list[str]] = {}
    config: list[str] = []
    for item in ET.parse(path).getroot().iter(f"{_RIGHTS_NS}object"):
        name = item.findtext(f"{_RIGHTS_NS}name") or ""
        granted = [r.findtext(f"{_RIGHTS_NS}name") for r in item.iter(f"{_RIGHTS_NS}right")
                   if (r.findtext(f"{_RIGHTS_NS}value") or "").strip() == "true"]
        tag, _, rest = name.partition(".")
        if tag == "Configuration":
            config = [r for r in CONFIG_RIGHTS if r in granted]
        elif tag in BY_TAG and rest and "." not in rest:
            rights = [r for r in DATA_RIGHTS if r in granted]
            if rights:
                objects[f"{BY_TAG[tag].prefix}.{rest}"] = rights
    return dict(sorted(objects.items())), config


def _parse_object(kind: Kind, xml_path: Path, src: Path) -> dict:
    root = ET.parse(xml_path).getroot()
    el = root.find(f"md:{kind.tag}", NS)
    props = el.find("md:Properties", NS)
    children = el.find("md:ChildObjects", NS)
    name = _text(props, "md:Name")
    obj_dir = xml_path.with_suffix("")
    obj: dict[str, Any] = {
        "имя": f"{kind.prefix}.{name}",
        "вид": kind.title,
        "синоним": _synonym(props),
    }
    if comment := _text(props, "md:Comment"):
        obj["комментарий"] = comment
    if std := _standard_fields(kind, props):
        obj["стандартные_реквизиты"] = std
    for title, tag in (("измерения", "Dimension"), ("ресурсы", "Resource"), ("реквизиты", "Attribute")):
        if fields := _fields(children, tag):
            obj[title] = fields
    sections = []
    for ts in children.findall("md:TabularSection", NS) if children is not None else []:
        ts_props = ts.find("md:Properties", NS)
        sections.append({
            "имя": _text(ts_props, "md:Name"),
            "синоним": _synonym(ts_props),
            "реквизиты": _fields(ts.find("md:ChildObjects", NS), "Attribute"),
        })
    if sections:
        obj["табличные_части"] = sections
    if kind.tag == "Enum" and children is not None:
        obj["значения"] = [
            {"имя": _text(v.find("md:Properties", NS), "md:Name"), "синоним": _synonym(v.find("md:Properties", NS))}
            for v in children.findall("md:EnumValue", NS)
        ]
    if owners := _refs(props, "Owners"):
        obj["владельцы"] = owners
    if records := _refs(props, "RegisterRecords"):
        obj["движения_по_регистрам"] = records
    if content := _refs(props, "Content"):
        obj["состав"] = content
    if vt := _virtual_tables(kind, props):
        obj["виртуальные_таблицы"] = [f"{obj['имя']}.{t}" for t in vt]
    if kind.tag == "AccumulationRegister":
        obj["вид_регистра"] = "остатков" if _text(props, "md:RegisterType") == "Balance" else "оборотов"
    if kind.tag == "InformationRegister":
        obj["периодичность"] = _text(props, "md:InformationRegisterPeriodicity")
    if kind.tag == "CommonModule":
        obj["контекст"] = [t for t, p in (("сервер", "md:Server"), ("клиент", "md:ClientManagedApplication"),
                                           ("вызов сервера", "md:ServerCall"), ("глобальный", "md:Global"))
                           if _text(props, p) == "true"]
    if children is not None:
        forms = [f.text for f in children.findall("md:Form", NS) if f.text]
        commands = [_text(c.find("md:Properties", NS), "md:Name") for c in children.findall("md:Command", NS)]
        if forms:
            obj["формы"] = forms
        if commands:
            obj["команды"] = commands
    if modules := _modules(obj_dir, src):
        obj["модули"] = modules
        if checks := object_checks(src, obj):
            obj["проверки"] = checks
    if kind.tag == "Role":
        rights, config = _role_rights(obj_dir)
        obj["права"] = rights
        obj["права_конфигурации"] = config
    if kind.tag == "Report" and (queries := _report_queries(obj_dir)):
        obj["запросы"] = queries
    obj["хеш"] = _source_hash(xml_path, obj_dir)
    return obj


def _relations(objects: dict[str, dict]) -> list[dict]:
    """Граф связей: ссылки реквизитов, подчинение владельцу, движения документов по регистрам."""
    edges = []

    def refs_in(fields: list[dict], where: str, source: str) -> None:
        for f in fields:
            for t in f["тип"]:
                if t in objects and t != source:
                    edges.append({"от": source, "к": t, "связь": "ссылка", "через": f"{where}{f['имя']}"})

    for name, obj in objects.items():
        for group in ("реквизиты", "измерения", "ресурсы"):
            refs_in(obj.get(group, []), "", name)
        for ts in obj.get("табличные_части", []):
            refs_in(ts["реквизиты"], f"{ts['имя']}.", name)
        for owner in obj.get("владельцы", []):
            edges.append({"от": name, "к": owner, "связь": "подчинён владельцу", "через": "Владелец"})
        for reg in obj.get("движения_по_регистрам", []):
            edges.append({"от": name, "к": reg, "связь": "делает движения", "через": "проведение"})
    return edges


def parse_configuration(src: Path) -> dict:
    """Разбирает выгрузку конфигурации. Описания от LLM добавляет build_map.py."""
    src = Path(src)
    root = ET.parse(src / "Configuration.xml").getroot()
    conf_props = root.find("md:Configuration/md:Properties", NS)
    objects: dict[str, dict] = {}
    for kind in KINDS:
        folder = src / kind.folder
        for xml_path in sorted(folder.glob("*.xml")) if folder.is_dir() else []:
            obj = _parse_object(kind, xml_path, src)
            objects[obj["имя"]] = obj
    subsystems = {
        name.split(".", 1)[1]: obj.get("состав", [])
        for name, obj in objects.items() if name.startswith("Подсистема.")
    }
    for sub, content in subsystems.items():
        for member in content:
            if member in objects:
                objects[member].setdefault("подсистемы", []).append(sub)
    return {
        "версия_формата": 1,
        "конфигурация": {
            "имя": _text(conf_props, "md:Name"),
            "синоним": _synonym(conf_props),
            "версия": _text(conf_props, "md:Version"),
        },
        "источник": str(src),
        "построена": datetime.now().isoformat(timespec="seconds"),
        "объекты": objects,
        "связи": _relations(objects),
    }


# ---------------------------------------------------------------- свежесть карты

# Виды объектов, которые сверяются с живой базой (по ним агент читает и пишет данные).
DATA_PREFIXES = ("Справочник", "Документ", "Перечисление", "РегистрНакопления", "РегистрСведений")


def source_changes(data: dict) -> dict[str, list[str]] | None:
    """Чем выгрузка конфигурации (поле «источник») отличается от карты: по хешам XML и модулей объектов.
    None, если выгрузки на этом компьютере нет."""
    src = Path(data.get("источник") or "")
    if not (src / "Configuration.xml").is_file():
        return None
    objects = data["объекты"]
    current = {}
    for kind in KINDS:
        folder = src / kind.folder
        for xml_path in sorted(folder.glob("*.xml")) if folder.is_dir() else []:
            current[f"{kind.prefix}.{xml_path.stem}"] = _source_hash(xml_path, xml_path.with_suffix(""))
    return {
        "изменены": [n for n, h in current.items() if n in objects and objects[n].get("хеш") != h],
        "добавлены": [n for n in current if n not in objects],
        "удалены": [n for n in objects if n not in current],
    }


def _names(fields: list[dict]) -> set[str]:
    return {f["имя"] for f in fields or []}


def _set_diff(name: str, what: str, had: set[str], has: set[str]) -> str:
    parts = []
    if has - had:
        parts.append("в базе добавлены " + ", ".join(sorted(has - had)))
    if had - has:
        parts.append("в базе нет " + ", ".join(sorted(had - has)))
    return f"{name} ({what}): " + "; ".join(parts or ["отличается"])


def metadata_changes(data: dict, live: dict[str, dict]) -> list[str]:
    """Расхождения карты с метаданными живой базы (com_1c.metadata()): объекты, реквизиты, измерения,
    ресурсы, табличные части и значения перечислений. Пустой список — карта соответствует базе."""
    objects = data["объекты"]
    diffs = []
    for name, item in live.items():
        obj = objects.get(name)
        if obj is None:
            diffs.append(f"{name}: есть в базе, нет в карте")
            continue
        for key in ("реквизиты", "измерения", "ресурсы", "значения"):
            if key in item:
                had, has = _names(obj.get(key, [])), set(item[key] or [])
                if had != has:
                    diffs.append(_set_diff(name, key, had, has))
        if "табличные_части" in item:
            had_ts = {ts["имя"]: _names(ts["реквизиты"]) for ts in obj.get("табличные_части", [])}
            has_ts = {k: set(v or []) for k, v in (item["табличные_части"] or {}).items()}
            for ts in sorted(set(had_ts) | set(has_ts)):
                if had_ts.get(ts) != has_ts.get(ts):
                    diffs.append(_set_diff(f"{name}.{ts}", "табличная часть", had_ts.get(ts, set()),
                                           has_ts.get(ts, set())))
    for name in objects:
        if name.split(".", 1)[0] in DATA_PREFIXES and name not in live:
            diffs.append(f"{name}: есть в карте, нет в базе")
    return diffs


def freshness(data: dict, live: dict[str, dict] | None = None) -> dict:
    """Итог проверки свежести карты: по выгрузке конфигурации и (если передан) по живой базе."""
    result: dict[str, Any] = {"карта_построена": data.get("построена", "")}
    stale = False
    source = source_changes(data)
    if source is None:
        result["выгрузка"] = "не найдена на этом компьютере, сверка по выгрузке пропущена"
    else:
        found = {k: v for k, v in source.items() if v}
        result["выгрузка"] = found or "совпадает с картой"
        stale |= bool(found)
    if live is not None:
        diffs = metadata_changes(data, live)
        result["база"] = diffs or "совпадает с картой"
        stale |= bool(diffs)
    result["актуальна"] = not stale
    if stale:
        result["что_делать"] = ("Пересоберите карту: python prototype/build_map.py <папка выгрузки> "
                                "(--no-llm без описаний); до этого сверяйте имена полей по ошибкам 1С.")
    return result


# ---------------------------------------------------------------- обезличивание кода

_SECRETS = [
    (re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+"), "«email»"),
    (re.compile(r"\+?\d[\d\s()\-]{8,}\d"), "«телефон/номер»"),
    (re.compile(r"\b[A-HJ-NPR-Z0-9]{17}\b"), "«VIN»"),
    (re.compile(r"(?i)(парол\w*|password|token|ключ\w*)\s*=\s*\"[^\"]*\""), r'\1 = "«скрыто»"'),
]


def sanitize_code(code: str) -> str:
    """Убирает из кода то, что может оказаться персональными данными или секретами."""
    for pattern, repl in _SECRETS:
        code = pattern.sub(repl, code)
    return code


_COND_START = re.compile(r"^\s*(Если|ИначеЕсли)\b(.*)$", re.I)
_PROC_START = re.compile(r"^\s*(Процедура|Функция)\s+([\wА-Яа-яЁё]+)", re.I)
_NSTR = re.compile(r"НСтр\(\"ru\s*=\s*'([^']*)'\"\)")
_REFUSAL = re.compile(r"СообщитьОбОшибке|ВызватьИсключение|Отказ\s*=\s*Истина|Сообщить\(|СообщениеПользователю", re.I)


def extract_checks(code: str) -> list[dict]:
    """Проверки из кода без LLM: условие «Если … Тогда» и сообщение об ошибке, которое выдаётся при нём.

    Эти пары передаются модели как факты, чтобы она не придумывала и не переворачивала правила.
    """
    checks = []
    lines = code.splitlines()
    procedure = ""
    stack: list[str] = []   # условия вложенных «Если», внутреннее последним
    pending = ""            # условие, у которого ещё не встретилось «Тогда»
    collecting = False
    for i, line in enumerate(lines):
        stripped = line.split("//", 1)[0].strip()
        if stripped.startswith("#") or re.match(r"(КонецПроцедуры|КонецФункции)\b", stripped, re.I):
            procedure, stack, collecting = "", [], False   # инструкции препроцессора и конец процедуры
            continue
        if m := _PROC_START.match(stripped):
            procedure, stack, collecting = m.group(2), [], False
            continue
        if m := _COND_START.match(stripped):
            if m.group(1).lower() == "иначеесли" and stack:
                stack.pop()
            pending, collecting = m.group(2).strip(), True
        elif collecting:
            pending += " " + stripped
        if collecting and re.search(r"\bТогда\b", pending, re.I):
            stack.append(re.sub(r"\s+", " ", re.split(r"\bТогда\b", pending, flags=re.I)[0]).strip())
            collecting = False
        if re.match(r"КонецЕсли\b", stripped, re.I) and stack:
            stack.pop()
            continue
        if re.match(r"Иначе\b", stripped, re.I) and stack:
            stack[-1] = f"НЕ ({stack[-1]})"
        # сообщение может быть на этой строке, а признак отказа на следующих строках того же оператора
        window = " ".join(lines[max(i - 1, 0):i + 4])
        for message in _NSTR.findall(stripped):
            if procedure and stack and not collecting and _REFUSAL.search(window):
                checks.append({"процедура": procedure, "условие": sanitize_code(stack[-1]),
                               "сообщение": sanitize_code(message)})
    unique, seen = [], set()
    for c in checks:
        key = (c["процедура"], c["сообщение"])
        if key not in seen:
            seen.add(key)
            unique.append(c)
    return unique


def object_checks(src: Path, obj: dict) -> list[dict]:
    checks = []
    for module in obj.get("модули", []):
        for c in extract_checks(_read(Path(src) / module["файл"])):
            checks.append({"модуль": module["название"], **c})
    return checks


def object_code(src: Path, obj: dict, limit: int = 7000) -> str:
    parts = []
    for module in obj.get("модули", []):
        code = sanitize_code(_read(Path(src) / module["файл"]))
        parts.append(f"// ==== {module['название']}\n{code}")
    text = "\n\n".join(parts)
    return text if len(text) <= limit else text[:limit] + "\n// … код обрезан"


# ---------------------------------------------------------------- работа с готовой картой

def load_map(path: Path = MAP_PATH) -> dict:
    if not path.exists():
        raise FileNotFoundError(f"Карта системы не построена: запустите python prototype/build_map.py ({path})")
    return json.loads(path.read_text(encoding="utf-8"))


def save_map(data: dict, path: Path = MAP_PATH) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(path)


def _words(text: str) -> list[str]:
    text = re.sub(r"(?<=[а-яёa-z])(?=[А-ЯЁA-Z])", " ", text)  # ЗаказНаряд → Заказ Наряд
    text = text.lower().replace("ё", "е")
    return [w[:5] if len(w) > 5 else w for w in re.findall(r"[а-яa-z0-9]+", text) if len(w) > 1]


def _search_text(obj: dict) -> tuple[str, str]:
    head = " ".join([obj["имя"], obj.get("синоним", "")])
    desc = obj.get("описание", {})
    body = [desc.get("назначение", ""), *desc.get("типовые_вопросы", []), obj.get("комментарий", "")]
    for group in ("реквизиты", "измерения", "ресурсы"):
        body += [f"{f['имя']} {f['синоним']}" for f in obj.get(group, [])]
    for ts in obj.get("табличные_части", []):
        body += [ts["имя"], ts["синоним"], *(f["имя"] for f in ts["реквизиты"])]
    return head, " ".join(body)


def search(data: dict, query: str, limit: int = 8) -> list[tuple[str, float]]:
    """Простой поиск по словам: совпадение в имени и синониме весит больше, чем в описании и реквизитах."""
    q = set(_words(query))
    if not q:
        return []
    scored = []
    for name, obj in data["объекты"].items():
        if name.startswith(("Роль.", "Подсистема.")):
            continue
        head, body = _search_text(obj)
        head_w, body_w = set(_words(head)), _words(body)
        score = 3.0 * len(q & head_w) + sum(0.5 for w in body_w if w in q) ** 0.5
        if score > 0:
            scored.append((name, round(score, 2)))
    scored.sort(key=lambda x: -x[1])
    return scored[:limit]


def resolve(data: dict, name: str) -> str | None:
    """Находит объект по полному имени, по имени без вида или по синониму."""
    objects = data["объекты"]
    if name in objects:
        return name
    low = name.lower().replace("ё", "е").strip()
    for full, obj in objects.items():
        short = full.split(".", 1)[1].lower()
        if low in (full.lower(), short, obj.get("синоним", "").lower().replace("ё", "е")):
            return full
    found = search(data, name, limit=1)
    return found[0][0] if found else None


def _type_text(types: list[str]) -> str:
    return " | ".join(types) or "—"


def overview(data: dict) -> str:
    """Краткий обзор для агента: подсистемы и объекты с назначением в одну строку."""
    conf = data["конфигурация"]
    lines = [f"Конфигурация «{conf['синоним'] or conf['имя']}» ({conf['имя']}), объектов: {len(data['объекты'])}."]
    for kind in KINDS:
        if kind.tag in ("Role", "CommonForm", "Subsystem"):
            continue
        items = [o for n, o in data["объекты"].items() if n.startswith(kind.prefix + ".")]
        if not items:
            continue
        lines.append(f"\n{kind.title}:")
        for o in items:
            purpose = o.get("описание", {}).get("назначение", "")
            subs = f" [{', '.join(o['подсистемы'])}]" if o.get("подсистемы") else ""
            lines.append(f"- {o['имя']} ({o['синоним']}){subs}" + (f": {purpose}" if purpose else ""))
    return "\n".join(lines)


def object_card(data: dict, name: str, links: bool = False) -> str:
    """Карточка объекта в Markdown. links=True делает имена связанных объектов ссылками obj:…"""
    obj = data["объекты"][name]
    objects = data["объекты"]

    def ref(n: str) -> str:
        return f"[{n}](obj:{n})" if links and n in objects else n

    def types(ts: list[str]) -> str:
        return " | ".join(ref(t) for t in ts) or "—"

    def values(ts: list[str]) -> str:
        """Значения перечислений прямо в строке реквизита: без них модель угадывает имена значений."""
        names = [v["имя"] for t in ts for v in objects.get(t, {}).get("значения", [])]
        return f"; значения: {', '.join(names)} (ЗНАЧЕНИЕ({ts[0]}.{names[0]}))" if names else ""

    def field(f: dict) -> str:
        return (f"- {f['имя']}: {types(f['тип'])}" + (" (обязательный)" if f.get("обязательный") else "")
                + values(f["тип"]))

    out = [f"## {obj['имя']}", f"*{obj['вид']}* · {obj.get('синоним', '')}"]
    if obj.get("подсистемы"):
        out[-1] += f" · подсистемы: {', '.join(obj['подсистемы'])}"
    desc = obj.get("описание", {})
    if desc.get("назначение"):
        out += ["", f"**Назначение.** {desc['назначение']}"]
    if obj.get("проверки"):
        out += ["", "**Проверки в коде** (извлечены из модулей без LLM):",
                *(f"- {c['процедура']}: если `{c['условие']}` → «{c['сообщение']}»" for c in obj["проверки"])]
    if desc.get("правила"):
        out += ["", "**Правила** (сформулированы моделью, сверены с кодом):" if desc.get("проверено")
                else "**Правила** (черновик модели):", *(f"- {r}" for r in desc["правила"])]
    if desc.get("модель"):
        out += ["", f"*Описание: {desc['модель']}*"]
    if obj.get("комментарий"):
        out += ["", f"Комментарий разработчика: {obj['комментарий']}"]
    if obj.get("стандартные_реквизиты"):
        out += ["", f"**Стандартные реквизиты:** {', '.join(obj['стандартные_реквизиты'])}"]
        if "ЭтоГруппа" in obj["стандартные_реквизиты"]:
            out += ["", "**Иерархия:** в справочнике есть папки-группы (ЭтоГруппа = Истина), они не являются "
                        "элементами. Чтобы посчитать или перечислить элементы, добавляй условие НЕ Т.ЭтоГруппа."]
    for title, key in (("Измерения", "измерения"), ("Ресурсы", "ресурсы"), ("Реквизиты", "реквизиты")):
        if obj.get(key):
            out += ["", f"**{title}:**", *(field(f) for f in obj[key])]
    for ts in obj.get("табличные_части", []):
        out += ["", f"**Табличная часть {ts['имя']}:**", *(field(f) for f in ts["реквизиты"])]
    if obj.get("значения"):
        out += ["", "**Значения:** " + ", ".join(v["имя"] for v in obj["значения"])]
    if obj.get("виртуальные_таблицы"):
        out += ["", "**Виртуальные таблицы для запросов:** " + ", ".join(obj["виртуальные_таблицы"])]
    if obj.get("владельцы"):
        out += ["", "**Подчинён:** " + ", ".join(ref(o) for o in obj["владельцы"])]
    if obj.get("движения_по_регистрам"):
        out += ["", "**При проведении пишет в:** " + ", ".join(ref(r) for r in obj["движения_по_регистрам"])]
    incoming = [e for e in data["связи"] if e["к"] == name]
    if incoming:
        out += ["", "**На этот объект ссылаются:**",
                *(f"- {ref(e['от'])} ({e['связь']}, {e['через']})" for e in incoming)]
    if obj.get("состав"):
        out += ["", "**Состав:** " + ", ".join(ref(r) for r in obj["состав"])]
    for module in obj.get("модули", []):
        procs = [p for p in module["процедуры"] if p.get("экспорт") or p.get("событие")]
        if procs:
            out += ["", f"**{module['название']}** ({module['строк']} строк):"]
            out += [f"- {p['имя']}({p['параметры']})" + (f" — {p['событие']}" if p.get("событие") else "")
                    + (" — экспорт" if p.get("экспорт") else "") + (f". {p['комментарий']}" if p.get("комментарий") else "")
                    for p in procs]
    if desc.get("типовые_вопросы"):
        out += ["", "**Типовые вопросы:**", *(f"- {q}" for q in desc["типовые_вопросы"])]
    for q in obj.get("запросы", []):
        out += ["", "**Запрос отчёта:**", "```", q, "```"]
    return "\n".join(out)
