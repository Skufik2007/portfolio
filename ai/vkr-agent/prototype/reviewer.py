"""Агент-проверяющий на GigaChat (модель другого семейства, чем у диспетчера).

Перед любым действием, которое меняет данные, проверяющий:
1. сам, независимо от диспетчера, собирает факты из 1С через инструменты чтения MCP-сервера;
2. просит GigaChat оценить риски действия по этим фактам;
3. возвращает вердикт, который показывается человеку перед подтверждением.

Проверяющий ничего не блокирует сам: окончательное решение всегда за человеком.
Если GigaChat недоступен, это явно сообщается, а подтверждение всё равно спрашивается.

Ключ: переменная окружения GIGACHAT_CREDENTIALS (Authorization Key из личного кабинета Studio).
Сертификат НУЦ Минцифры: файл .crt/.cer/.pem в папке certs/ в корне проекта.
Сертификат используется только этим клиентом и не устанавливается в систему.
"""

import json
import re
import ssl
from collections.abc import Awaitable, Callable
from datetime import date
from pathlib import Path

import certifi
from gigachat import GigaChat
from gigachat.models import Chat, Messages, MessagesRole

MODEL = "GigaChat-2-Pro"
CERTS_DIR = Path(__file__).resolve().parent.parent / "certs"

SYSTEM_PROMPT = (
    "Ты проверяющий в корпоративной системе. Тебе дают действие, которое агент собирается выполнить "
    "в учётной системе автосервиса, и факты из этой системы. Найди риски и нарушения деловых правил: "
    "неоплаченный долг клиента по прошлым заказ-нарядам, нехватка запчастей на складе "
    "(заказ-наряд создастся, но провести его при нехватке будет нельзя), у клиента уже есть "
    "незакрытый заказ-наряд на этот автомобиль, автомобиль не принадлежит клиенту, "
    "нулевое или подозрительно большое количество, несуществующий клиент, услуга или запчасть. "
    "Для новой запчасти (create_part): похожая запчасть уже есть в справочнике (возможный дубль), "
    "цена продажи заметно отличается от цен похожих запчастей. "
    "Для поступления (create_parts_receipt): закупочная цена выше цены продажи или близка к ней, "
    "поставщика нет в справочнике, необычно большое количество по сравнению с текущим остатком. "
    "Для create_object и update_object: нарушение правил объекта из карты системы, похожий элемент уже есть "
    "(возможный дубль), оплата больше долга или по чужому заказ-наряду, резкое изменение цены. "
    "Для смены статуса заказ-наряда (set_work_order_status): статус «Выполнен» проводит документ "
    "(списание запчастей, долг клиента на сумму документа), поэтому важны нехватка запчастей, пустой или "
    "нулевой документ, отсутствие мастера, уже большой долг клиента; возврат из «В работе» в «Открыт» — "
    "обычное действие. "
    "Для новой цены услуги (set_service_price): резкое изменение относительно текущей цены (больше чем "
    "на треть), цена заметно выше или ниже похожих услуг той же группы, дата начала действия далеко в будущем. "
    "Дата документа в прошлом или будущем — серьёзное замечание. Сегодняшняя дата дана в поле «сегодня»: "
    "«прошлое» и «будущее» определяй только относительно неё. Для docs_act и docs_export_table (акт по "
    "шаблону Word, файл Excel) дата уже выполненного заказ-наряда в акте нормальна, это не замечание. Не советуй заполнить телефон, e-mail, ИНН "
    "или VIN: агент эти поля не записывает. "
    "Для site_act (правка сайта, факты в «правка_сайта»: было и стало, «затронет» у переменной стилей): "
    "риски — правка меняет больше, чем видно по названию (переменная цвета затрагивает и другие элементы), "
    "заменяет или убирает существующее содержимое, пустой или бессмысленный текст, заглушка вместо настоящей "
    "картинки. Обычная правка текста или цвета без таких рисков — «можно». "
    "Опирайся только на переданные факты, ничего не придумывай. "
    "Ответь строго одним JSON-объектом без пояснений вокруг: "
    '{"решение": "можно" | "с предупреждением" | "нельзя", "замечания": ["..."]}. '
    "Если рисков нет, верни решение \"можно\" и пустой список замечаний."
)


def _ssl_context() -> ssl.SSLContext:
    """Стандартные корневые сертификаты плюс сертификаты из папки certs/ (PEM или DER)."""
    ctx = ssl.create_default_context(cafile=certifi.where())
    for path in sorted(CERTS_DIR.glob("*")):
        if path.suffix.lower() not in {".crt", ".cer", ".pem"}:
            continue
        data = path.read_bytes()
        if b"BEGIN CERTIFICATE" in data:
            ctx.load_verify_locations(cadata=data.decode("ascii"))
        else:
            ctx.load_verify_locations(cadata=data)  # двоичный формат DER
    return ctx


ReadTool = Callable[[str, dict], Awaitable[dict]]


async def collect_facts(action: str, args: dict, read: ReadTool) -> dict:
    """Факты для проверки берутся из 1С через инструменты чтения MCP-сервера, а не из слов диспетчера."""
    facts: dict = {}
    if action == "create_work_order":
        facts["клиент"] = await read("find_client", {"name": str(args.get("client", ""))})
        stock = {}
        for line in args.get("parts") or []:
            name = str(line.get("part", "")) if isinstance(line, dict) else str(line)
            stock[name] = await read("get_parts_stock", {"part": name})
        if stock:
            facts["остатки_запчастей"] = stock
    elif action == "create_part":
        similar = {}
        for key in ("name", "article"):
            value = str(args.get(key, "")).strip()
            if value:
                similar[value] = await read("get_parts_stock", {"part": value})
        facts["похожие_запчасти"] = similar
    elif action == "create_parts_receipt":
        facts["поставщики"] = await read("list_suppliers", {})
        stock = {}
        for line in args.get("lines") or []:
            name = str(line.get("part", "")) if isinstance(line, dict) else str(line)
            stock[name] = await read("get_parts_stock", {"part": name})
        facts["запчасти_и_цены_продажи"] = stock
    elif action in ("create_object", "update_object"):
        obj = str(args.get("object", ""))
        card = await read("describe_object", {"name": obj})
        full = card.get("объект", obj)
        facts["правила_объекта"] = card.get("карточка", card)
        fields = args.get("fields") or {}
        name = str(args.get("key") or fields.get("Наименование") or "").strip()
        if name and full.startswith("Справочник."):
            # совпадение по любому значимому слову: фамилия, название фирмы, модель (ООО, ИП и инициалы пропускаются)
            words = [w for w in re.findall(r"\w+", name) if len(w) >= 4 and w.upper() not in {"ООО", "ОАО", "ЗАО"}][:4]
            if words:
                condition = " ИЛИ ".join(f"Т.Наименование ПОДОБНО &С{i}" for i in range(len(words)))
                facts["похожие_элементы"] = await read("run_query", {
                    "query": f"ВЫБРАТЬ ПЕРВЫЕ 10 Т.Наименование КАК Наименование ИЗ {full} КАК Т ГДЕ {condition}",
                    "parameters": {f"С{i}": f"%{w}%" for i, w in enumerate(words)}})
        if full == "Справочник.Запчасти" or full == "Документ.ПоступлениеЗапчастей":
            facts["запчасти"] = await read("get_parts_stock", {"part": name}) if name else {}
        if full == "Документ.ОплатаОтКлиента":
            facts["должники"] = await read("list_debtors", {})
    elif action == "set_work_order_status":
        order = await read("get_work_order", {"number": str(args.get("number", ""))})
        facts["заказ_наряд"] = order
        doc = order.get("заказ_наряд") or {}
        stock = {}
        for line in doc.get("запчасти") or []:
            name = str(line.get("запчасть", ""))
            if name:
                stock[name] = await read("get_parts_stock", {"part": name})
        if stock:
            facts["остатки_запчастей"] = stock
        if doc.get("клиент"):
            facts["клиент"] = await read("find_client", {"name": str(doc["клиент"])})
    elif action == "set_service_price":
        facts["услуга"] = await read("get_services", {"query": str(args.get("service", ""))})
        group = next((s.get("группа") for s in facts["услуга"].get("услуги") or []), None)
        if group:
            facts["услуги_той_же_группы"] = await read("get_services", {"query": str(group)})
    elif action == "docs_act" and args.get("object"):
        # действие с файлом: карточка листа или шаблона (столбцы, поля, правила) из карты документов
        facts["файл"] = await read("docs_describe_object", {"name": str(args["object"])})
    elif action == "site_act" and args.get("object"):
        # правка сайта: «было -> стало» (что ещё затронет переменная стилей) по проверке сервера сайта
        check = await read("site_check_write", {"tool": "act", "args": args})
        facts["правка_сайта"] = {k: check.get(k) for k in ("файл", "изменения", "новые_файлы", "ошибка") if check.get(k)}
    return facts


def _parse_verdict(text: str) -> dict:
    match = re.search(r"\{.*\}", text, re.DOTALL)
    if not match:
        raise ValueError(f"Ответ проверяющего не похож на JSON: {text[:200]}")
    verdict = json.loads(match.group(0))
    decision = str(verdict.get("решение", "")).strip().lower()
    if decision not in {"можно", "с предупреждением", "нельзя"} and verdict.get("замечания"):
        # модель вернула «неизвестно» или другое слово, но с замечаниями: показать их как предупреждение
        verdict["решение"] = "с предупреждением"
    if verdict.get("решение") not in {"можно", "с предупреждением", "нельзя"}:
        raise ValueError(f"Неизвестное решение проверяющего: {verdict.get('решение')}")
    verdict["замечания"] = [str(x) for x in verdict.get("замечания") or []]
    return verdict


class Reviewer:
    def __init__(self) -> None:
        # Ключ и прочие настройки библиотека читает из переменных окружения GIGACHAT_*.
        self._client = GigaChat(model=MODEL, ssl_context=_ssl_context(), timeout=60)

    collect_facts = staticmethod(collect_facts)

    def review(self, action: str, args: dict, facts: dict) -> dict:
        # без сегодняшней даты модель судит о «будущем» по своим данным обучения (прогон 23.11.2026)
        task = {"сегодня": date.today().strftime("%d.%m.%Y"), "действие": action, "параметры": args,
                "факты_из_1С": facts}
        try:
            response = self._client.chat(
                Chat(
                    messages=[
                        Messages(role=MessagesRole.SYSTEM, content=SYSTEM_PROMPT),
                        Messages(role=MessagesRole.USER, content=json.dumps(task, ensure_ascii=False)),
                    ],
                    temperature=0.1,
                    max_tokens=400,
                )
            )
            verdict = _parse_verdict(response.choices[0].message.content)
        except Exception as exc:  # сеть, сертификат, лимиты, неверный ответ модели
            verdict = {"решение": "недоступен", "замечания": [f"Проверяющий не ответил: {exc}"]}
        return side_effect_rule(action, facts, verdict)


def side_effect_rule(action: str, facts: dict, verdict: dict) -> dict:
    """Правило кодом, не моделью: если правка стилей сайта меняет и другие элементы («затронет» у переменной),
    в замечаниях всегда есть их список, а «можно» становится «с предупреждением» (живой прогон 24.11.2026:
    модель пропускала смену --accent без замечаний)."""
    if action != "site_act":
        return verdict
    notes = []
    for change in (facts.get("правка_сайта") or {}).get("изменения") or []:
        # побочное изменение: переменная красит больше одного элемента (своя переменная одного элемента не в счёт)
        if isinstance(change, dict) and change.get("переменная") and len(change.get("затронет") or []) > 1:
            name = change.get("переменная") or change.get("блок") or "значение"
            notes.append(f"{name} меняет не только нужный элемент, затронет: {'; '.join(map(str, change['затронет']))}")
    for change in (facts.get("правка_сайта") or {}).get("изменения") or []:
        if isinstance(change, dict) and change.get("скрипт"):
            notes.append(f"{change.get('блок') or 'правка'}: вставляет или меняет скрипт (JavaScript): "
                         "проверьте, что он делает, прежде чем выполнять")
        if isinstance(change, dict) and str(change.get("блок", "")).endswith(" целиком"):
            notes.append(f"{change['блок']}: файл переписывается полностью")
    if not notes:
        return verdict
    verdict = {**verdict, "замечания": [*verdict.get("замечания", []), *notes]}
    if verdict.get("решение") == "можно":
        verdict["решение"] = "с предупреждением"
    return verdict
