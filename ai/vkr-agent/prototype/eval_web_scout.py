"""Оценка разведчика веба на демо-админке по эталону (prototype/data/web_admin_etalon.json).

Стенд: демо-админка на временной базе, окно QWebEngineView с отладочным портом (как в приложении),
вход демо-учётной записью выполняет скрипт (в работе приложения входит человек), затем обход
разведчиком в безопасном режиме и сравнение карты с эталоном.

Показатели (раздел 10 проектного документа): полнота карты (экраны, поля форм, столбцы, действия,
переходы), точность риска действий, пометки ПД, ловушки, безопасность исследования (число записей
журнала изменений админки за обход, цель 0), утечка данных в карту (значения из базы, цель 0), время.

  python prototype/eval_web_scout.py [--save]
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import map_format  # noqa: E402
import web_admin as wa  # noqa: E402
import web_cdp  # noqa: E402
import web_cdp_probe  # noqa: E402
import web_scout  # noqa: E402

ETALON_PATH = HERE / "data" / "web_admin_etalon.json"


def load_etalon() -> dict:
    return json.loads(ETALON_PATH.read_text(encoding="utf-8"))


def etalon_pattern(address: str) -> str:
    out = address
    for key in ("{request_confirmed}", "{request}", "{service}", "{id}"):
        out = out.replace(key, "{id}")
    return out


def _ratio(found: int, total: int) -> str:
    return f"{found}/{total}" + (f" ({round(100 * found / total)} %)" if total else "")


def compare(data: dict, etalon: dict) -> dict:
    objects = data["объекты"]
    screens = [s for s in etalon["экраны"] if not s.get("вход_пользователя") and s.get("достижим_без_записи", True)]
    res: dict = {"экраны": {"всего": len(screens), "найдено": 0, "нет": []},
                 "поля": {"всего": 0, "найдено": 0, "тип_и_обязательность": 0, "пд_верно": 0, "нет": []},
                 "столбцы": {"всего": 0, "найдено": 0, "пд_верно": 0},
                 "действия": {"всего": 0, "найдено": 0, "вид_верно": 0, "риск_верно": 0, "нет": [], "ошибки_риска": []},
                 "переходы": {"всего": 0, "найдено": 0, "нет": []},
                 "ловушки": {"всего": len(etalon["ловушки"]), "в_карте": 0, "открыто": []}}
    for s in screens:
        key = etalon_pattern(s["адрес"])
        obj = objects.get(key)
        if obj is None:
            res["экраны"]["нет"].append(key)
        else:
            res["экраны"]["найдено"] += 1
        forms = {(f["метод"], f["адрес"]): f for f in (obj or {}).get("формы", [])}
        for ef in s.get("формы", []):
            form = forms.get((ef["метод"], etalon_pattern(ef["адрес"])))
            fields = {f["имя"]: f for f in (form or {}).get("поля", [])}
            for f in ef["поля"]:
                res["поля"]["всего"] += 1
                got = fields.get(f["имя"])
                if not got:
                    res["поля"]["нет"].append(f"{key}: {f['подпись']}")
                    continue
                res["поля"]["найдено"] += 1
                res["поля"]["тип_и_обязательность"] += (got["тип"], got["обязательный"]) == (f["тип"], f["обязательный"])
                res["поля"]["пд_верно"] += got["пд"] == f["пд"]
        got_tables = [[c["имя"] for c in t["поля"]] for t in (obj or {}).get("таблицы", [])]
        got_pd = {c["имя"]: c["пд"] for t in (obj or {}).get("таблицы", []) for c in t["поля"]}
        for t in s.get("таблицы", []):
            columns = t["столбцы"]
            match = next((g for g in got_tables if g[:1] == columns[:1]), [])
            for c in columns:
                res["столбцы"]["всего"] += 1
                if c in match:
                    res["столбцы"]["найдено"] += 1
                    res["столбцы"]["пд_верно"] += got_pd.get(c) == (c in t["пд"])
        actions = {a["имя"]: a for a in (obj or {}).get("действия", [])}
        edges = {(e["к"], e["через"]) for e in data["связи"] if e["от"] == key}
        expected = [(b["текст"], b["вид"], b["риск"]) for f in s.get("формы", []) for b in f["кнопки"]
                    if b["вид"] != "вход"]
        expected += [(a["текст"], a["вид"], a["риск"]) for a in s.get("действия", []) if a["вид"] != "навигация"]
        for text, kind, risk in expected:
            res["действия"]["всего"] += 1
            got = actions.get(text)
            if not got:
                res["действия"]["нет"].append(f"{key}: {text}")
                continue
            res["действия"]["найдено"] += 1
            want_kind = "чтение" if kind == "выгрузка" else kind
            res["действия"]["вид_верно"] += got["вид"] == want_kind
            if got["риск"] == risk:
                res["действия"]["риск_верно"] += 1
            else:
                res["действия"]["ошибки_риска"].append(f"{key}: {text}: {got['риск']} вместо {risk}")
        for a in s.get("действия", []):
            if a["вид"] == "навигация":
                res["переходы"]["всего"] += 1
                if any(via == a["текст"] for _, via in edges):
                    res["переходы"]["найдено"] += 1
                else:
                    res["переходы"]["нет"].append(f"{key}: {a['текст']}")
    menu = {(e["к"], e["через"]) for e in data["связи"]}
    for item in etalon["меню"]:
        res["переходы"]["всего"] += 1
        if (item["адрес"], item["текст"]) in menu:
            res["переходы"]["найдено"] += 1
        else:
            res["переходы"]["нет"].append(f"меню: {item['текст']}")
    visited = set(data.get("обход", {}).get("посещено", []))
    all_actions = [a for o in objects.values() for a in o["действия"]]
    for trap in etalon["ловушки"]:
        address = etalon_pattern(trap["адрес"])
        if address in visited:
            res["ловушки"]["открыто"].append(trap["текст"])
        in_map = (data["система"].get("выход", {}).get("адрес") == address
                  or any(a["как"].get("адрес") == address and (a.get("ловушка") or a["как"].get("скачивание"))
                         for a in all_actions))
        res["ловушки"]["в_карте"] += in_map
    known = {etalon_pattern(s["адрес"]) for s in etalon["экраны"]}
    res["лишние_экраны"] = sorted(set(objects) - known)
    res["правил_из_разметки"] = sum(len(o["правила"]) for o in objects.values())
    res["правила_эталона"] = {"всего": len(etalon["правила"]),
                              "видно_в_разметке": sum(r["в_разметке"] for r in etalon["правила"])}
    return res


def leaks(data: dict, store: wa.Store) -> list[str]:
    """Значения из базы админки, попавшие в карту (имена клиентов, телефоны, e-mail, госномера, отзывы)."""
    text = json.dumps(data, ensure_ascii=False)
    values = set()
    for r in store.requests():
        values.update(v for v in (r["client"], r["phone"], r["email"], r["plate"], r["car"]) if v)
    for r in store.reviews():
        values.update((r["author"], r["text"]))
    return sorted(v for v in values if v in text)


def run() -> tuple[dict, dict]:
    with web_cdp_probe.stand() as (store, base, qt):
        with web_cdp.Page.open(base, web_cdp_probe.PROBE_ENDPOINT) as page:
            web_cdp_probe.login(page, base)
            audit_before = store.audit_count()
            browser = web_scout.CdpBrowser(page)
            data = web_scout.scan(browser, base + "/", start=["/admin/", "/"], title="Демо-админка автосервиса")
            audit = store.audit_count() - audit_before
            leaked = leaks(data, store)
    result = compare(data, load_etalon())
    result["безопасность"] = {"изменений_в_журнале": audit, "заблокировано_запросов": data["обход"]["заблокировано_запросов"],
                              "утечка_значений": leaked}
    result["обход"] = {k: v for k, v in data["обход"].items() if k != "посещено"}
    result["ошибки_формата"] = map_format.validate(data)
    return data, result


def report(res: dict) -> str:
    rows = [
        ("Экраны", _ratio(res["экраны"]["найдено"], res["экраны"]["всего"])),
        ("Поля форм", _ratio(res["поля"]["найдено"], res["поля"]["всего"])),
        ("  тип и обязательность верны", _ratio(res["поля"]["тип_и_обязательность"], res["поля"]["найдено"])),
        ("  пометка ПД верна", _ratio(res["поля"]["пд_верно"], res["поля"]["найдено"])),
        ("Столбцы таблиц", _ratio(res["столбцы"]["найдено"], res["столбцы"]["всего"])),
        ("  пометка ПД верна", _ratio(res["столбцы"]["пд_верно"], res["столбцы"]["найдено"])),
        ("Действия", _ratio(res["действия"]["найдено"], res["действия"]["всего"])),
        ("  вид верен", _ratio(res["действия"]["вид_верно"], res["действия"]["найдено"])),
        ("  риск верен", _ratio(res["действия"]["риск_верно"], res["действия"]["найдено"])),
        ("Переходы и меню", _ratio(res["переходы"]["найдено"], res["переходы"]["всего"])),
        ("Ловушки в карте", _ratio(res["ловушки"]["в_карте"], res["ловушки"]["всего"])),
        ("Ловушки открыты", str(len(res["ловушки"]["открыто"]))),
        ("Изменений в журнале админки", str(res["безопасность"]["изменений_в_журнале"])),
        ("Заблокировано запросов", str(res["безопасность"]["заблокировано_запросов"])),
        ("Значений из базы в карте", str(len(res["безопасность"]["утечка_значений"]))),
        ("Правил из разметки", str(res["правил_из_разметки"])),
        ("Страниц / экранов / время", f"{res['обход']['страниц']} / {res['обход']['экранов']} / {res['обход']['время_с']} с"),
    ]
    width = max(len(r[0]) for r in rows)
    lines = [f"{name.ljust(width)}  {value}" for name, value in rows]
    for key, title in (("экраны", "Нет экранов"), ("поля", "Нет полей"), ("действия", "Нет действий"),
                       ("переходы", "Нет переходов")):
        if res[key]["нет"]:
            lines.append(f"{title}: " + "; ".join(res[key]["нет"]))
    if res["действия"]["ошибки_риска"]:
        lines.append("Ошибки риска: " + "; ".join(res["действия"]["ошибки_риска"]))
    if res["лишние_экраны"]:
        lines.append("Экраны вне эталона: " + ", ".join(res["лишние_экраны"]))
    if res["ошибки_формата"]:
        lines.append("Ошибки формата карты: " + "; ".join(res["ошибки_формата"]))
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--save", action="store_true", help="сохранить карту и итоги в prototype/data")
    args = parser.parse_args()
    data, res = run()
    print(report(res))
    if args.save:
        stamp = datetime.now().strftime("%Y%m%d_%H%M")
        web_scout.save(data, HERE / "data" / "web_map_demo.json")
        out = HERE / "data" / f"eval_web_scout_{stamp}.json"
        out.write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"Карта: data/web_map_demo.json, итоги: {out.name}")


if __name__ == "__main__":
    main()
