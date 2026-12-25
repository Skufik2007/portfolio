"""Права пользователя агента по ролям конфигурации 1С.

Агент работает от имени сотрудника с ролью конфигурации (Кладовщик, МастерПриемщик), а не с полными
правами. Роль задаётся в prototype/onec.json полем "role" или переменной окружения ONEC_ROLE; пусто или
"Администратор" означает полные права, как раньше.

Почему ограничение делает MCP-сервер, а не сама 1С: внешнее соединение (COM) под пользователем с ролью
Кладовщик или МастерПриемщик невозможно, у этих ролей в конфигурации нет права «Внешнее соединение».
Поэтому сервер подключается техническим пользователем, а перед каждым инструментом сверяет нужные права
с правами роли из выгрузки конфигурации (карта системы, раздел «права» у объектов Роль.*). Ограничение
действует на уровне объектов (справочник, документ, регистр); ограничения на уровне записей (RLS)
в конфигурации нет.
"""

import os
import re
from typing import Any

FULL_ACCESS = ("", "Администратор")

# Что читает каждый готовый инструмент (видно по запросам в com_1c.py и fake_1c.py).
READS: dict[str, tuple[str, ...]] = {
    "get_parts_stock": ("Справочник.Запчасти", "РегистрНакопления.ОстаткиЗапчастей"),
    "get_services": ("Справочник.Услуги", "РегистрСведений.ЦеныУслуг"),
    "find_client": ("Справочник.Клиенты", "Справочник.Автомобили", "Документ.ЗаказНаряд",
                    "РегистрНакопления.ВзаиморасчетыСКлиентами"),
    "list_work_orders": ("Документ.ЗаказНаряд", "РегистрНакопления.ВзаиморасчетыСКлиентами"),
    "get_work_order": ("Документ.ЗаказНаряд", "РегистрНакопления.ВзаиморасчетыСКлиентами"),
    "list_debtors": ("РегистрНакопления.ВзаиморасчетыСКлиентами",),
    "list_masters": ("Справочник.Сотрудники",),
    "list_suppliers": ("Справочник.Поставщики",),
}
# Документы, которые универсальная запись проводит сразу (заказ-наряд только записывается).
POSTED_ON_CREATE = ("Документ.ПоступлениеЗапчастей", "Документ.ОплатаОтКлиента")
RIGHT_NAMES = {"Read": "чтение", "Insert": "добавление", "Update": "изменение", "Posting": "проведение"}
_TABLE = re.compile(r"\b(Справочник|Документ|РегистрНакопления|РегистрСведений)\.([\wЁё]+)")


def configured_role() -> str:
    import onec_settings

    return (os.environ.get("ONEC_ROLE") or onec_settings.load().get("role") or "").strip()


def _query_tables(text: str) -> list[str]:
    body = re.sub(r'"[^"]*"', "", re.sub(r"//[^\n]*", "", text or ""))
    return list(dict.fromkeys(f"{kind}.{name}" for kind, name in _TABLE.findall(body)))


def needs(tool: str, args: dict[str, Any]) -> list[tuple[str, str]]:
    """Права, без которых инструмент не выполнить: [(объект, право)]."""
    if tool in READS:
        return [(obj, "Read") for obj in READS[tool]]
    if tool == "run_query":
        return [(obj, "Read") for obj in _query_tables(str(args.get("query", "")))]
    if tool == "create_work_order":
        return [("Документ.ЗаказНаряд", "Insert")]
    if tool == "create_part":
        return [("Справочник.Запчасти", "Insert")]
    if tool == "create_parts_receipt":
        return [("Документ.ПоступлениеЗапчастей", "Insert"), ("Документ.ПоступлениеЗапчастей", "Posting")]
    if tool == "set_work_order_status":
        # как status_name в com_1c и fake_1c: «Выполнен» = запись с проведением
        posting = " ".join(str(args.get("status", "")).lower().replace("ё", "е").split()).startswith(
            ("выполн", "закры", "готов"))
        return [("Документ.ЗаказНаряд", "Update")] + ([("Документ.ЗаказНаряд", "Posting")] if posting else [])
    if tool == "set_service_price":
        return [("РегистрСведений.ЦеныУслуг", "Update")]
    if tool in ("create_object", "update_object"):
        import system_map

        obj = str(args.get("object", ""))
        try:
            obj = system_map.resolve(system_map.load_map(), obj) or obj
        except FileNotFoundError:
            pass
        if tool == "update_object":
            return [(obj, "Update")]
        return [(obj, "Insert")] + ([(obj, "Posting")] if obj in POSTED_ON_CREATE else [])
    return []  # карта системы и служебные инструменты прав на данные не требуют


class Access:
    """Права одной роли из карты системы. role пустая или Администратор — без ограничений."""

    def __init__(self, data: dict, role: str = "") -> None:
        self.role = role
        self.full = role in FULL_ACCESS
        self.rights: dict[str, list[str]] = {}
        self.external_connection = True
        if not self.full:
            obj = data["объекты"].get(f"Роль.{role}")
            if obj is None or "права" not in obj:
                known = [n.split(".", 1)[1] for n in data["объекты"] if n.startswith("Роль.")]
                raise ValueError(f"Роль «{role}» не найдена в карте системы. Есть: {', '.join(known)}.")
            self.rights = obj["права"]
            self.external_connection = "ExternalConnection" in obj.get("права_конфигурации", [])

    def missing(self, tool: str, args: dict[str, Any]) -> list[tuple[str, str]]:
        if self.full:
            return []
        return [(obj, right) for obj, right in needs(tool, args) if right not in self.rights.get(obj, [])]

    def denied(self, tool: str, args: dict[str, Any]) -> dict | None:
        """Ответ инструмента при нехватке прав или None, если всё разрешено."""
        lacking = self.missing(tool, args)
        if not lacking:
            return None
        what = "; ".join(f"{RIGHT_NAMES.get(r, r)}: {obj}" for obj, r in lacking)
        return {"ошибка": f"Недостаточно прав у роли «{self.role}» ({what}). Действие не выполнено: его может "
                          "сделать сотрудник с другой ролью или администратор в 1С.",
                "роль": self.role, "нет_прав": [{"объект": o, "право": RIGHT_NAMES.get(r, r)} for o, r in lacking]}

    def summary(self) -> str:
        if self.full:
            return "полные права (технический пользователь)"
        parts = [f"{obj}: {', '.join(RIGHT_NAMES.get(r, r) for r in rights if r in RIGHT_NAMES)}"
                 for obj, rights in self.rights.items() if any(r in RIGHT_NAMES for r in rights)]
        return f"роль «{self.role}»; доступно: " + "; ".join(parts)
