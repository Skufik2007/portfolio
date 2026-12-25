"""Единый формат карты системы (версия 2) и работа с ним.

Карта версии 2 одинакова для всех типов систем (1С, Битрикс24, веб, Excel, Word): объекты, их поля
и табличные части, действия с уровнем риска, правила с источником, связи, права и состояние.
Описание формата: проект_универсальная_карта.md, раздел 5.

Карта 1С хранится в старом формате (версия 1, system_map.py): from_onec() строит из неё представление
версии 2, файл версии 1 не переписывается.
"""

import re
from typing import Any

FORMAT_VERSION = 2

ACTION_KINDS = ("чтение", "создание", "изменение", "удаление", "проведение", "навигация")
RISKS = ("нет", "запись", "необратимо")
SOURCES = ("структура", "код", "llm", "человек")
STATES = ("черновик", "подтверждено", "устарело")

# Поля с персональными данными: значения не выдаются агенту и не уходят во внешние модели.
_PD = re.compile(r"телефон|\bтел\b|\bмоб|сотов|phone|e-?mail|почт|\bинн\b|^инн|inn\b|\bvin\b|^vin|паспорт|"
                 r"passport|снилс|адрес|address|дата ?рожд|\bд\.\s?р\.|birth", re.I)


def is_pd(name: str, synonym: str = "") -> bool:
    """Поле с персональными данными по имени или синониму (телефон, e-mail, ИНН, VIN, паспорт, адрес)."""
    return bool(_PD.search(name) or _PD.search(synonym))


# ---------------------------------------------------------------- проверка формата

def validate(data: dict) -> list[str]:
    """Ошибки формата карты версии 2; пустой список, если карта корректна."""
    errors: list[str] = []
    if data.get("версия_формата") != FORMAT_VERSION:
        errors.append(f"версия_формата должна быть {FORMAT_VERSION}")
    system = data.get("система") or {}
    for key in ("id", "тип", "название"):
        if not system.get(key):
            errors.append(f"система: нет поля «{key}»")
    objects = data.get("объекты")
    if not isinstance(objects, dict):
        return errors + ["нет раздела «объекты»"]
    for name, obj in objects.items():
        where = f"объект {name}"
        if obj.get("имя") != name:
            errors.append(f"{where}: имя не совпадает с ключом")
        if obj.get("состояние") not in STATES:
            errors.append(f"{where}: состояние должно быть одним из {STATES}")
        for f in _all_fields(obj):
            if not f.get("имя"):
                errors.append(f"{where}: поле без имени")
        for a in obj.get("действия", []):
            if a.get("вид") not in ACTION_KINDS:
                errors.append(f"{where}, действие {a.get('имя')}: вид «{a.get('вид')}» не из {ACTION_KINDS}")
            if a.get("риск") not in RISKS:
                errors.append(f"{where}, действие {a.get('имя')}: риск «{a.get('риск')}» не из {RISKS}")
            if a.get("источник") not in SOURCES:
                errors.append(f"{where}, действие {a.get('имя')}: источник «{a.get('источник')}» не из {SOURCES}")
            if a.get("вид") != "чтение" and a.get("риск") == "нет":
                errors.append(f"{where}, действие {a.get('имя')}: действие записи с риском «нет»")
        for r in obj.get("правила", []):
            if r.get("источник") not in SOURCES:
                errors.append(f"{where}: правило с источником «{r.get('источник')}»")
    for e in data.get("связи", []):
        for end in ("от", "к"):
            if e.get(end) not in objects:
                errors.append(f"связь {e.get('от')} -> {e.get('к')}: нет объекта «{e.get(end)}»")
    return errors


def _all_fields(obj: dict) -> list[dict]:
    return [*obj.get("поля", []), *(f for t in obj.get("таблицы", []) for f in t.get("поля", []))]


# ---------------------------------------------------------------- адаптер карты 1С (версия 1)

_ONEC_KINDS = {
    "Справочники": "справочник", "Документы": "документ", "Регистры накопления": "регистр накопления",
    "Регистры сведений": "регистр сведений", "Перечисления": "перечисление", "Отчёты": "отчёт",
    "Обработки": "обработка", "Общие модули": "модуль", "Общие формы": "форма", "Подсистемы": "раздел",
    "Роли": "роль",
}
_ONEC_RIGHTS = {"Read": "чтение", "Insert": "создание", "Update": "изменение", "Delete": "удаление",
                "Posting": "проведение", "UndoPosting": "отмена проведения", "Use": "использование"}
_ONEC_DATA = ("Справочник.", "Документ.", "РегистрНакопления.", "РегистрСведений.", "Перечисление.")

# Действия записи 1С, у которых есть отдельные инструменты MCP-сервера (написаны и проверены разработчиком).
ONEC_SKILLS: dict[str, list[tuple[str, str, str]]] = {
    "Документ.ЗаказНаряд": [("создать заказ-наряд", "создание", "create_work_order"),
                            ("сменить статус", "проведение", "set_work_order_status")],
    "Справочник.Запчасти": [("добавить запчасть", "создание", "create_part")],
    "Документ.ПоступлениеЗапчастей": [("оприходовать запчасти", "проведение", "create_parts_receipt")],
    "РегистрСведений.ЦеныУслуг": [("установить цену услуги", "создание", "set_service_price")],
}


def _onec_field(f: dict, group: str) -> dict:
    out = {"имя": f["имя"], "синоним": f.get("синоним", ""), "тип": " | ".join(f.get("тип", [])),
           "обязательный": bool(f.get("обязательный")), "пд": is_pd(f["имя"], f.get("синоним", "")),
           "только_чтение": False}
    if group != "реквизиты":
        out["группа"] = group
    return out


def _onec_actions(name: str) -> list[dict]:
    def action(title: str, kind: str, tool: str) -> dict:
        return {"имя": title, "вид": kind, "риск": "нет" if kind == "чтение" else "запись",
                "как": {"инструмент": tool}, "источник": "код", "подтверждено": True}

    if not name.startswith(_ONEC_DATA):
        return []
    actions = [action("прочитать запросом", "чтение", "run_query")]
    if name.startswith("Справочник."):
        actions += [action("создать элемент", "создание", "create_object"),
                    action("изменить элемент", "изменение", "update_object")]
    elif name.startswith("Документ."):
        actions.append(action("создать документ", "создание", "create_object"))
    actions += [action(*skill) for skill in ONEC_SKILLS.get(name, [])]
    return actions


def _onec_rules(obj: dict) -> list[dict]:
    rules = [{"текст": f"{c['процедура']}: если {c['условие']} -> «{c['сообщение']}»", "источник": "код",
              "проверено": True} for c in obj.get("проверки", [])]
    desc = obj.get("описание") or {}
    rules += [{"текст": r, "источник": "llm", "проверено": bool(desc.get("проверено"))}
              for r in desc.get("правила", [])]
    return rules


def from_onec(v1: dict, system_id: str = "1c", title: str = "") -> dict:
    """Представление карты 1С (версия 1, system_map.py) в формате версии 2. Исходная карта не меняется."""
    conf = v1.get("конфигурация", {})
    rights: dict[str, dict[str, list[str]]] = {}
    for name, obj in v1["объекты"].items():
        if name.startswith("Роль."):
            role = name.split(".", 1)[1]
            for target, granted in (obj.get("права") or {}).items():
                rights.setdefault(target, {})[role] = [_ONEC_RIGHTS.get(r, r) for r in granted]
    objects: dict[str, dict] = {}
    for name, obj in v1["объекты"].items():
        desc = obj.get("описание") or {}
        fields = [_onec_field(f, group) for group in ("измерения", "ресурсы", "реквизиты")
                  for f in obj.get(group, [])]
        item: dict[str, Any] = {
            "имя": name,
            "вид": _ONEC_KINDS.get(obj.get("вид", ""), obj.get("вид", "")),
            "синоним": obj.get("синоним", ""),
            "поля": fields,
            "действия": _onec_actions(name),
            "правила": _onec_rules(obj),
            "описание": {"назначение": desc.get("назначение", ""),
                         "типовые_вопросы": list(desc.get("типовые_вопросы", []))},
            "хеш": obj.get("хеш", ""),
            # описания написала модель и сверила с кодом; человек их ещё не подтверждал
            "состояние": "черновик",
        }
        if obj.get("стандартные_реквизиты"):
            item["служебные_поля"] = list(obj["стандартные_реквизиты"])
        if obj.get("табличные_части"):
            item["таблицы"] = [{"имя": t["имя"], "синоним": t.get("синоним", ""),
                                "поля": [_onec_field(f, "реквизиты") for f in t.get("реквизиты", [])]}
                               for t in obj["табличные_части"]]
        if obj.get("значения"):
            item["значения"] = [v["имя"] for v in obj["значения"]]
        if obj.get("подсистемы"):
            item["разделы"] = list(obj["подсистемы"])
        if name in rights:
            item["права"] = rights[name]
        objects[name] = item
    links = [{"от": e["от"], "к": e["к"], "связь": e.get("связь", ""), "через": e.get("через", "")}
             for e in v1.get("связи", []) if e["от"] in objects and e["к"] in objects]
    return {
        "версия_формата": FORMAT_VERSION,
        "система": {"id": system_id, "тип": "1c",
                    "название": title or conf.get("синоним") or conf.get("имя") or "1С",
                    "адрес": v1.get("источник", ""), "построена": v1.get("построена", ""),
                    "разведчик": "system_map (выгрузка конфигурации 1С)"},
        "объекты": objects,
        "связи": links,
    }


# ---------------------------------------------------------------- поиск и карточки (общие для всех систем)

_SERVICE_KINDS = ("роль", "раздел")


def _words(text: str) -> list[str]:
    text = re.sub(r"(?<=[а-яёa-z])(?=[А-ЯЁA-Z])", " ", text)  # ЗаказНаряд -> Заказ Наряд
    text = text.lower().replace("ё", "е")
    return [w[:5] if len(w) > 5 else w for w in re.findall(r"[а-яa-z0-9]+", text) if len(w) > 1]


def _search_text(obj: dict) -> tuple[str, str]:
    head = " ".join([obj["имя"], obj.get("синоним", "")])
    desc = obj.get("описание") or {}
    body = [desc.get("назначение", ""), *desc.get("типовые_вопросы", [])]
    body += [f"{f['имя']} {f.get('синоним', '')}" for f in obj.get("поля", [])]
    for t in obj.get("таблицы", []):
        body += [t["имя"], t.get("синоним", ""), *(f["имя"] for f in t.get("поля", []))]
    body += [a["имя"] for a in obj.get("действия", [])]
    return head, " ".join(body)


def search(data: dict, query: str, limit: int = 8) -> list[tuple[str, float]]:
    """Поиск по словам: совпадение в имени и синониме весит больше, чем в описании, полях и действиях."""
    q = set(_words(query))
    if not q:
        return []
    scored = []
    for name, obj in data["объекты"].items():
        if obj.get("вид") in _SERVICE_KINDS:
            continue
        head, body = _search_text(obj)
        head_w, body_w = set(_words(head)), _words(body)
        score = 3.0 * len(q & head_w) + sum(0.5 for w in body_w if w in q) ** 0.5
        if score > 0:
            scored.append((name, round(score, 2)))
    scored.sort(key=lambda x: -x[1])
    return scored[:limit]


def resolve(data: dict, name: str) -> str | None:
    """Объект по полному имени, по имени без вида (после первой точки) или по синониму."""
    objects = data["объекты"]
    if name in objects:
        return name
    low = name.lower().replace("ё", "е").strip()
    for full, obj in objects.items():
        short = full.split(".", 1)[-1].lower()
        if low in (full.lower(), short, obj.get("синоним", "").lower().replace("ё", "е")):
            return full
    found = search(data, name, limit=1)
    return found[0][0] if found else None


def overview(data: dict) -> str:
    """Краткий обзор для агента: объекты по видам с назначением в одну строку."""
    system = data["система"]
    lines = [f"Система «{system['название']}» (тип {system['тип']}), объектов: {len(data['объекты'])}."]
    kinds: dict[str, list[dict]] = {}
    for obj in data["объекты"].values():
        if obj.get("вид") not in _SERVICE_KINDS:
            kinds.setdefault(obj.get("вид", ""), []).append(obj)
    for kind, items in kinds.items():
        lines.append(f"\n{kind or 'прочее'}:")
        for o in items:
            purpose = (o.get("описание") or {}).get("назначение", "")
            lines.append(f"- {o['имя']} ({o.get('синоним', '')})" + (f": {purpose}" if purpose else ""))
    return "\n".join(lines)


def _field_line(f: dict) -> str:
    marks = [m for m, on in (("обязательный", f.get("обязательный")), ("персональные данные", f.get("пд")),
                             ("только чтение", f.get("только_чтение"))) if on]
    line = f"- {f['имя']}: {f.get('тип') or '?'}" + (f" ({', '.join(marks)})" if marks else "")
    # подпись поля и допустимые значения нужны агенту: по подписи он находит поле («шапка» -> «Цветовая тема»),
    # по значениям списка понимает, что можно записать, не угадывая
    label = f.get("синоним")
    if label and label != f["имя"]:
        line += f" · «{label}»"
    if f.get("значения"):
        line += " · значения: " + ", ".join(str(v) for v in f["значения"] if str(v).strip())
    elif f.get("значений"):
        line += f" · список из {f['значений']} значений"
    limits = f.get("ограничения") or {}
    if limits:
        line += " · " + ", ".join(f"{k} {v}" for k, v in limits.items())
    return line


def object_card(data: dict, name: str) -> str:
    """Карточка объекта в Markdown: поля, действия с риском, правила с источником, связи."""
    obj = data["объекты"][name]
    out = [f"## {obj['имя']}", f"*{obj.get('вид', '')}* · {obj.get('синоним', '')} · состояние: {obj.get('состояние')}"]
    desc = obj.get("описание") or {}
    if desc.get("назначение"):
        out += ["", f"**Назначение.** {desc['назначение']}"]
    if obj.get("поля"):
        out += ["", "**Поля:**", *(_field_line(f) for f in obj["поля"])]
    for t in obj.get("таблицы", []):
        out += ["", f"**Таблица {t['имя']}:**", *(_field_line(f) for f in t.get("поля", []))]
    if obj.get("значения"):
        out += ["", "**Значения:** " + ", ".join(obj["значения"])]
    if obj.get("действия"):
        out += ["", "**Действия:**"]
        out += [f"- {a['имя']} ({a['вид']}, риск: {a['риск']}"
                + ("" if a.get("подтверждено") else ", не подтверждено человеком") + ")"
                for a in obj["действия"]]
    if obj.get("правила"):
        out += ["", "**Правила:**", *(f"- {r['текст']} [{r['источник']}"
                                      + ("" if r.get("проверено") else ", не проверено") + "]"
                                      for r in obj["правила"])]
    incoming = [e for e in data.get("связи", []) if e["к"] == name]
    outgoing = [e for e in data.get("связи", []) if e["от"] == name]
    if outgoing:
        out += ["", "**Ссылается на:**", *(f"- {e['к']} ({e['связь']}, {e['через']})" for e in outgoing)]
    if incoming:
        out += ["", "**На этот объект ссылаются:**", *(f"- {e['от']} ({e['связь']}, {e['через']})" for e in incoming)]
    if desc.get("типовые_вопросы"):
        out += ["", "**Типовые вопросы:**", *(f"- {q}" for q in desc["типовые_вопросы"])]
    return "\n".join(out)


def find_action(data: dict, object_name: str, action: str) -> tuple[str, dict] | dict:
    """Действие объекта по имени или виду. Возвращает (полное имя объекта, действие) или {"ошибка": ...}."""
    full = resolve(data, object_name)
    if full is None:
        return {"ошибка": f"Объект '{object_name}' не найден в карте системы"}
    actions = data["объекты"][full].get("действия", [])
    low = action.lower().strip()
    found = next((a for a in actions if a["имя"].lower() == low), None) or next(
        (a for a in actions if a["вид"] == low), None)
    if found is None:
        return {"ошибка": f"У объекта {full} нет действия «{action}»",
                "действия": [a["имя"] for a in actions]}
    return full, found
