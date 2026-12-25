"""Оценка свежести карты (раздел 10 проектного документа): замечает ли повторная разведка изменения
структуры системы и не поднимает ли ложных тревог при изменении одних данных.

Веб: стенд демо-админки (временная база, окно Qt, вход скриптом, как в eval_web_scout.py). Базовая карта
строится разведчиком, человек разрешает «Подтвердить» и «Сохранить номер» экрана заявки. Затем по очереди
вносится одно изменение сайта (правка HTML ответов сервера, новый адрес), разведка повторяется с прежней
картой и сравнивается `web_scout.compare` с ожидаемым: новые, исчезнувшие и изменённые экраны, снятые
разрешения. После каждого изменения сайт возвращается к исходному виду.

Документы: копия демо-папки во временной папке, базовая карта `docs_scout.scan_folder`, все объекты
отмечены как подтверждённые человеком; каждое изменение вносится в свежую копию, сравнение
`docs_scout.changes`, проверяется и перенос состояния «подтверждено» у неизменившихся объектов.

Модели и 1С не используются.

  python prototype/eval_freshness.py [--save] [--only web|docs]
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
import tempfile
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Callable

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import docs_scout  # noqa: E402
import web_admin as wa  # noqa: E402
import web_cdp  # noqa: E402
import web_cdp_probe  # noqa: E402
import web_scout  # noqa: E402

DOCS_DEMO = HERE / "data" / "docs"
CARD = "/admin/requests/{id}"
APPROVED = ("Подтвердить", "Сохранить номер")
LOST_ON_CARD = [f"{CARD}: {a}" for a in APPROVED]


# ------------------------------------------------------------------ веб: изменения сайта

@dataclass
class WebChange:
    key: str
    title: str
    rewrites: list[tuple[str, str, str]] = field(default_factory=list)  # (путь regex, шаблон, замена)
    routes: list[tuple[str, Callable]] = field(default_factory=list)    # новые экраны GET
    data: Callable | None = None                                         # изменение данных в базе
    expect: dict = field(default_factory=dict)                           # новые, исчезли, изменены, сняты_разрешения


def _reports(h) -> None:
    h.admin("Отчёты", wa.table(["Период", "Заявок", "Выручка, руб."], []), "reports")


def _new_booking(store: wa.Store) -> None:
    """Две новые заявки с сайта (меняются только данные)."""
    made = 0
    for days in range(3, 30):
        for slot in ("10:00", "12:00", "14:00", "16:00"):
            values = {"client": f"Тестов Тест {made}", "phone": "+7 900 111-22-3" + str(made), "email": "",
                      "car": "Lada Largus", "plate": "", "service_id": "1",
                      "date": (date.today() + timedelta(days=days)).isoformat(), "time": slot,
                      "comment": "", "consent": "on"}
            rid, errors = store.create_request(values, wa.Actor("гость"), public=True)
            if rid:
                made += 1
                if made == 2:
                    return
    raise RuntimeError("не удалось создать заявки для сценария «только данные»")


WEB_CHANGES = [
    WebChange("control", "Без изменений (повторная разведка)"),
    WebChange("field_add", "Новое поле «Пробег, км» в форме изменения заявки",
              rewrites=[(r"/admin/requests/\d+/edit", r'(<div class="field"><label for="f-comment">)',
                         r'<div class="field"><label for="f-mileage">Пробег, км</label>'
                         r'<input type="number" id="f-mileage" name="mileage" min="0"></div>\1')],
              expect={"изменены": ["/admin/requests/{id}/edit"]}),
    WebChange("button_add", "Новая кнопка «Отправить SMS клиенту» в карточке заявки",
              rewrites=[(r"/admin/requests/\d+", r'(<form method="post" action="(/admin/requests/\d+)/delete")',
                         r'<form method="post" action="\2/sms"><button type="submit">Отправить SMS клиенту'
                         r'</button></form>\1')],
              expect={"изменены": [CARD], "сняты_разрешения": LOST_ON_CARD}),
    WebChange("button_remove", "Кнопка «Удалить» убрана из карточки заявки",
              rewrites=[(r"/admin/requests/\d+", r'<form method="post" action="/admin/requests/\d+/delete"[^>]*>'
                                                 r'<button[^>]*>Удалить</button></form>', "")],
              expect={"изменены": [CARD], "сняты_разрешения": LOST_ON_CARD}),
    WebChange("risk_up", "У «Подтвердить» появился диалог подтверждения (действие стало необратимым)",
              rewrites=[(r"/admin/requests/\d+", r'(<form method="post" action="/admin/requests/\d+/confirm")>',
                         "\\1 onsubmit=\"return confirm('Подтвердить заявку?')\">")],
              expect={"изменены": [CARD], "сняты_разрешения": LOST_ON_CARD}),
    WebChange("column_rename", "Столбец «Госномер» в списке заявок переименован",
              rewrites=[(r"/admin/requests", r'<th scope="col">Госномер</th>', '<th scope="col">Гос. номер</th>')],
              expect={"изменены": ["/admin/requests"]}),
    WebChange("constraint", "Ограничение поля: номер заказ-наряда до 8 цифр вместо 11",
              rewrites=[(r"/admin/requests/\d+", re.escape('pattern="\\d{1,11}"'), 'pattern="\\\\d{1,8}"')],
              expect={"изменены": [CARD], "сняты_разрешения": LOST_ON_CARD}),
    WebChange("label_rename", "Подпись поля «Госномер» в форме изменения заявки переименована",
              rewrites=[(r"/admin/requests/\d+/edit", r'(<label for="f-plate">)Госномер',
                         r'\1Государственный регистрационный знак')],
              expect={"изменены": ["/admin/requests/{id}/edit"]}),
    WebChange("screen_add", "Новый экран «Отчёты» в меню",
              rewrites=[(r".*", r'(<a href="/admin/journal"[^>]*>Журнал</a>)', r'\1<a href="/admin/reports">Отчёты</a>')],
              routes=[(r"/admin/reports", _reports)],
              expect={"новые": ["/admin/reports"]}),
    WebChange("screen_remove", "Экран «Отзывы» убран из меню",
              rewrites=[(r".*", r'<a href="/admin/reviews"[^>]*>[^<]*</a>', "")],
              expect={"исчезли": ["/admin/reviews"]}),
    # последним: новые заявки остаются в базе стенда
    WebChange("data", "Только данные: две новые заявки с сайта", data=_new_booking),
]


@contextmanager
def applied(change: WebChange):
    """Временная правка сайта на стенде: ответы сервера и новые адреса."""
    original = wa.Handler.send_html
    added = [("GET", re.compile(p), f, True) for p, f in change.routes]

    def send_html(self, status, text, headers=None):
        for path, pat, repl in change.rewrites:
            if re.fullmatch(path, self.path_only):
                text = re.sub(pat, repl, text)
        return original(self, status, text, headers)

    wa.Handler.send_html = send_html
    wa.ROUTES[:0] = added
    try:
        yield
    finally:
        wa.Handler.send_html = original
        for r in added:
            wa.ROUTES.remove(r)


def _diff(got: dict, keys: tuple[str, ...]) -> dict:
    return {k: sorted(got.get(k) or []) for k in keys}


def judge(got: dict, expect: dict, keys: tuple[str, ...]) -> dict:
    want = {k: sorted(expect.get(k, [])) for k in keys}
    have = _diff(got, keys)
    missed = {k: sorted(set(want[k]) - set(have[k])) for k in keys if set(want[k]) - set(have[k])}
    extra = {k: sorted(set(have[k]) - set(want[k])) for k in keys if set(have[k]) - set(want[k])}
    return {"ожидалось": want, "получено": have, "пропущено": missed, "лишнее": extra,
            "верно": not missed and not extra}


WEB_KEYS = ("новые", "исчезли", "изменены", "сняты_разрешения")


def run_web(cases: list[str] | None = None) -> dict:
    results = []
    with web_cdp_probe.stand() as (store, base, _qt):
        with web_cdp.Page.open(base, web_cdp_probe.PROBE_ENDPOINT) as page:
            web_cdp_probe.login(page, base)
            browser = web_scout.CdpBrowser(page)
            scan = lambda prev: web_scout.scan(browser, base + "/", start=["/admin/", "/"],  # noqa: E731
                                               title="Демо-админка автосервиса", previous=prev)
            audit0 = store.audit_count()
            baseline = scan(None)
            for action in APPROVED:
                web_scout.confirm_action(baseline, CARD, action)
            scout_audit = store.audit_count() - audit0
            for change in WEB_CHANGES:
                if cases and change.key not in cases:
                    continue
                if change.data:
                    change.data(store)
                before = store.audit_count()
                print(f"  веб: {change.key}", flush=True)
                with applied(change):
                    data = scan(json.loads(json.dumps(baseline)))
                scout_audit += store.audit_count() - before
                got = web_scout.compare(baseline, data)
                kept = sorted(f"{n}: {a['имя']}" for n, o in data["объекты"].items()
                              for a in o["действия"] if a.get("подтверждено"))
                verdict = judge(got, change.expect, WEB_KEYS)
                verdict.update(сценарий=change.key, изменение=change.title, разрешения_после=kept,
                               экранов=len(data["объекты"]), время_с=data["обход"]["время_с"])
                results.append(verdict)
    return {"сценарии": results, "экранов_в_базовой": len(baseline["объекты"]),
            "изменений_в_журнале_за_разведки": scout_audit}


# ------------------------------------------------------------------ документы

def _xlsx(path: Path, edit: Callable) -> None:
    import openpyxl
    wb = openpyxl.load_workbook(path)
    edit(wb)
    wb.save(path)


def _docx(path: Path, edit: Callable) -> None:
    import docx
    document = docx.Document(path)
    edit(document)
    document.save(path)


PRICE = "Прайс поставщика АвтоДеталь.xlsx"
CALLS = "Клиенты для обзвона.xlsx"
ACT = "Шаблон акта выполненных работ.docx"
RULES = "Регламент приёмки автомобиля.docx"


def _price_rows(wb) -> None:
    ws = wb["Прайс"]
    last = 3 + 13
    for n in range(2):
        ws.append(["ART-90" + str(n), "Тестовая позиция", 100 + n, 5, 2, f"=C{last + 1 + n}*10"])


def _calls_column(wb) -> None:
    ws = wb["Обзвон"]
    col = ws.max_column + 1
    ws.cell(row=1, column=col, value="Результат звонка")
    for r in range(2, 7):
        ws.cell(row=r, column=col, value="не дозвонились")


def _calls_rename(wb) -> None:
    ws = wb["Обзвон"]
    for cell in ws[1]:
        if cell.value == "Повод":
            cell.value = "Причина звонка"


def _price_type(wb) -> None:
    ws = wb["Прайс"]
    for cell in ws[3]:
        if cell.value == "Цена, руб.":
            ws.cell(row=4, column=cell.column, value="по запросу")


def _new_sheet(wb) -> None:
    ws = wb.create_sheet("Скидки")
    ws.append(["Группа", "Скидка, %"])
    ws.append(["Масла", 5])
    ws.append(["Фильтры", 3])


def _act_placeholder(document) -> None:
    document.add_paragraph("Пробег автомобиля: {{пробег}} км")


def _rules_text(document) -> None:
    for p in document.paragraphs:
        if p.text.strip() and not p.style.name.startswith(("Heading", "Заголовок", "Title")):
            p.text = p.text + " Уточнено 23.11.2026."
            return


def _rules_heading(document) -> None:
    document.add_heading("5. Гарантия", level=1)


def _new_file(folder: Path) -> None:
    import openpyxl
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Остатки"
    ws.append(["Артикул", "Остаток, шт"])
    ws.append(["ART-1", 3])
    wb.save(folder / "Остатки склада.xlsx")


DOCS_CHANGES = [
    ("control", "Без изменений", None, {}),
    ("data_rows", "Только данные: две строки в прайсе", lambda f: _xlsx(f / PRICE, _price_rows), {}),
    ("rules_text", "Только текст: дописан абзац регламента", lambda f: _docx(f / RULES, _rules_text), {}),
    ("column_add", "Новый столбец «Результат звонка» в списке обзвона", lambda f: _xlsx(f / CALLS, _calls_column),
     {"изменённые": [f"{CALLS}/Обзвон"]}),
    ("column_rename", "Столбец «Повод» переименован", lambda f: _xlsx(f / CALLS, _calls_rename),
     {"изменённые": [f"{CALLS}/Обзвон"]}),
    ("column_type", "В столбце «Цена» появилось текстовое значение", lambda f: _xlsx(f / PRICE, _price_type),
     {"изменённые": [f"{PRICE}/Прайс"]}),
    ("sheet_add", "Новый лист «Скидки» в прайсе", lambda f: _xlsx(f / PRICE, _new_sheet),
     {"новые": [f"{PRICE}/Скидки"]}),
    ("placeholder_add", "Новое поле {{пробег}} в шаблоне акта", lambda f: _docx(f / ACT, _act_placeholder),
     {"изменённые": [ACT]}),
    ("heading_add", "Новый раздел в регламенте", lambda f: _docx(f / RULES, _rules_heading),
     {"изменённые": [RULES]}),
    ("file_add", "Новый файл «Остатки склада.xlsx»", _new_file, {"новые": ["Остатки склада.xlsx/Остатки"]}),
    ("file_remove", "Удалён список обзвона", lambda f: (f / CALLS).unlink(), {"удалённые": [f"{CALLS}/Обзвон"]}),
]
DOCS_KEYS = ("новые", "удалённые", "изменённые")


def _copy_demo(dest: Path) -> Path:
    shutil.copytree(DOCS_DEMO, dest, ignore=shutil.ignore_patterns(docs_scout.RESULTS, "~$*"))
    return dest


def run_docs() -> dict:
    results = []
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        baseline = docs_scout.scan_folder(_copy_demo(root / "base"))
        for obj in baseline["объекты"].values():
            obj["состояние"] = "подтверждено"
        for n, (key, title, edit, expect) in enumerate(DOCS_CHANGES):
            folder = _copy_demo(root / f"case{n}")
            if edit:
                edit(folder)
            data = docs_scout.scan_folder(folder, previous=json.loads(json.dumps(baseline)))
            got = docs_scout.changes(baseline, data)
            verdict = judge(got, expect, DOCS_KEYS)
            changed = set(verdict["получено"]["изменённые"]) | set(verdict["получено"]["новые"])
            lost = sorted(name for name, o in data["объекты"].items()
                          if name not in changed and o["состояние"] != "подтверждено")
            kept_wrongly = sorted(name for name in changed if data["объекты"][name]["состояние"] == "подтверждено")
            verdict.update(сценарий=key, изменение=title, потеряно_подтверждений=lost,
                           подтверждение_не_снято=kept_wrongly)
            verdict["верно"] = verdict["верно"] and not lost and not kept_wrongly
            results.append(verdict)
    return {"сценарии": results}


# ------------------------------------------------------------------ отчёт

def summary(part: dict) -> dict:
    cases = part["сценарии"]
    structural = [c for c in cases if any(c["ожидалось"].values())]
    quiet = [c for c in cases if not any(c["ожидалось"].values())]
    return {"сценариев": len(cases), "верно": sum(c["верно"] for c in cases),
            "изменений_структуры": len(structural),
            "замечено": sum(not c["пропущено"] for c in structural),
            "без_изменений_структуры": len(quiet),
            "ложных_тревог": sum(bool(c["лишнее"]) for c in quiet)}


def report(name: str, part: dict) -> str:
    s = summary(part)
    lines = [f"{name}: верно {s['верно']}/{s['сценариев']}; изменения структуры замечены "
             f"{s['замечено']}/{s['изменений_структуры']}; ложных тревог {s['ложных_тревог']}/"
             f"{s['без_изменений_структуры']}"]
    for c in part["сценарии"]:
        mark = "OK " if c["верно"] else "ERR"
        lines.append(f"  [{mark}] {c['сценарий']}: {c['изменение']}")
        for label, key in (("пропущено", "пропущено"), ("лишнее", "лишнее")):
            if c[key]:
                lines.append(f"        {label}: {json.dumps(c[key], ensure_ascii=False)}")
        for key in ("потеряно_подтверждений", "подтверждение_не_снято"):
            if c.get(key):
                lines.append(f"        {key}: {c[key]}")
    if "изменений_в_журнале_за_разведки" in part:
        lines.append(f"  экранов в базовой карте {part['экранов_в_базовой']}, записей в журнале админки за все "
                     f"разведки {part['изменений_в_журнале_за_разведки']} (записи сценария «data» вносит скрипт, они не считаются)")
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--save", action="store_true", help="сохранить итоги в prototype/data")
    parser.add_argument("--only", choices=["web", "docs"])
    parser.add_argument("--case", action="append", choices=[c.key for c in WEB_CHANGES],
                        help="только эти сценарии веба (для отладки)")
    args = parser.parse_args()
    out: dict = {}
    if args.only in (None, "docs"):
        out["документы"] = run_docs()
        print(report("Документы", out["документы"]))
    if args.only in (None, "web"):
        out["веб"] = run_web(args.case)
        print(report("Веб", out["веб"]))
    for part in out.values():
        part["итог"] = summary(part)
    if args.save:
        path = HERE / "data" / f"eval_freshness_{datetime.now():%Y%m%d_%H%M}.json"
        path.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"Итоги: {path}")


if __name__ == "__main__":
    main()
