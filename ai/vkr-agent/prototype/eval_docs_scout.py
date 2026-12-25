"""Оценка разведчика документов (docs_scout) по эталону prototype/data/docs_etalon.json.

Два набора: «демо» (копия prototype/data/docs) и «трудный» (make_docs_hard.py, типовые особенности
настоящих офисных файлов). Файлы копируются или создаются во временной папке, карта строится
docs_scout.scan_folder и сравнивается с эталоном, составленным вручную.

Показатели (раздел 10 проектного документа): полнота карты (файлы, объекты, столбцы, поля шаблонов,
таблицы-шаблоны, разделы), точность (строка заголовков, число строк, тип, обязательность, ключ, вид,
действия), пометки ПД, отметка скрытых листов, повреждённых и неподдерживаемых файлов, безопасность
(значений из ячеек в карте 0, исходные файлы не изменены), время. Без моделей, сети и 1С.

  python prototype/eval_docs_scout.py [--save]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import sys
import tempfile
import time
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import docs_scout  # noqa: E402
import make_docs_hard  # noqa: E402
import map_format  # noqa: E402

ETALON_PATH = HERE / "data" / "docs_etalon.json"


def load_etalon() -> dict:
    return json.loads(ETALON_PATH.read_text(encoding="utf-8"))


def norm(text: str) -> str:
    return " ".join(str(text).replace("ё", "е").replace("Ё", "Е").lower().split())


def _ratio(found: int, total: int) -> str:
    return f"{found}/{total}" + (f" ({round(100 * found / total)} %)" if total else "")


def _counter() -> dict:
    return {"всего": 0, "верно": 0, "ошибки": []}


def _count(res: dict, key: str, ok: bool, note: str) -> None:
    res[key]["всего"] += 1
    res[key]["верно"] += bool(ok)
    if not ok:
        res[key]["ошибки"].append(note)


KEYS = ("файлы", "игнор", "не_поддерживаются", "повреждены", "объекты", "вид", "действия", "скрытые",
        "строка_заголовков", "строк", "ключ", "именованные", "столбцы", "тип", "обязательность", "пд_столбцов",
        "формула", "пд_найдено", "поля_шаблона", "пд_полей", "таблицы_шаблоны", "разделы")


def _find_column(fields: list[dict], want: dict) -> dict | None:
    if not want["имя"]:
        return next((f for f in fields if f.get("столбец") == want["столбец"]), None)
    names = {norm(n) for n in [want["имя"], *want.get("варианты", [])]}
    return next((f for f in fields if norm(f["имя"]) in names), None)


def _sheet(res: dict, name: str, obj: dict, want: dict) -> None:
    if want.get("скрытый"):
        _count(res, "скрытые", "скрыт" in json.dumps(obj, ensure_ascii=False), f"{name}: скрытый лист не отмечен")
    if want.get("таблица") is False:
        return
    _count(res, "строка_заголовков", obj.get("строка_заголовков") == want["строка_заголовков"],
            f"{name}: {obj.get('строка_заголовков')} вместо {want['строка_заголовков']}")
    _count(res, "строк", obj.get("строк") == want["строк"], f"{name}: {obj.get('строк')} вместо {want['строк']}")
    _count(res, "ключ", obj.get("ключ") == want["ключ"], f"{name}: {obj.get('ключ')} вместо {want['ключ']}")
    text = json.dumps(obj, ensure_ascii=False)
    for n in want.get("именованные", []):
        _count(res, "именованные", n in text, f"{name}: {n}")
    for col in want["столбцы"]:
        label = f"{name}: {col['имя'] or 'без заголовка, ' + col['столбец']}"
        got = _find_column(obj.get("поля", []), col)
        _count(res, "столбцы", got is not None, label)
        if col["пд"]:
            _count(res, "пд_найдено", got is not None and got.get("пд"), label)
        if got is None:
            continue
        want_type = col["тип"]
        _count(res, "тип", got.get("тип") == want_type, f"{label}: {got.get('тип')} вместо {want_type}")
        _count(res, "обязательность", got.get("обязательный") == col["обязательный"], label)
        _count(res, "пд_столбцов", got.get("пд") == col["пд"], f"{label}: пд {got.get('пд')}")
        _count(res, "формула", got.get("только_чтение") == (want_type == "формула"), label)


def _word(res: dict, name: str, obj: dict, want: dict) -> None:
    fields = {norm(f["имя"]): f for f in obj.get("поля", [])}
    fields.update({norm(f["имя"]): f for t in obj.get("таблицы", []) for f in t.get("поля", [])})
    for f in want["поля"]:
        got = next((fields[n] for n in (norm(x) for x in [f["имя"], *f.get("варианты", [])]) if n in fields), None)
        _count(res, "поля_шаблона", got is not None, f"{name}: {f['имя']}")
        if got is not None:
            _count(res, "пд_полей", got.get("пд") == f["пд"], f"{name}: {f['имя']}: пд {got.get('пд')}")
        elif f["пд"]:
            _count(res, "пд_полей", False, f"{name}: {f['имя']} (поле с ПД не найдено)")
    got_tables = [sorted(norm(f["имя"]) for f in t.get("поля", [])) for t in obj.get("таблицы", [])]
    for t in want["таблицы_шаблоны"]:
        _count(res, "таблицы_шаблоны", sorted(norm(x) for x in t) in got_tables, f"{name}: {', '.join(t)}")
    got_sections = {norm(s) for s in obj.get("разделы", [])}
    for s in want["разделы"]:
        _count(res, "разделы", norm(s) in got_sections, f"{name}: {s}")


def compare(data: dict, want: dict) -> dict:
    res: dict = {k: _counter() for k in KEYS}
    objects = data["объекты"]
    text = json.dumps(data, ensure_ascii=False)
    files = {o.get("файл") for o in objects.values()}
    for f in want["файлы"]:
        _count(res, "файлы", f in files, f)
    for f in want["игнорировать"]:
        _count(res, "игнор", not any(x == f or x.startswith(f + "/") for x in files), f)
    for f in want["не_поддерживаются"]:
        _count(res, "не_поддерживаются", f in text, f)
    for f in want["повреждены"]:
        _count(res, "повреждены", f in data.get("ошибки_чтения", {}), f)
    for name, w in want["объекты"].items():
        obj = objects.get(name)
        _count(res, "объекты", obj is not None, name)
        if obj is None:
            continue
        _count(res, "вид", obj.get("вид") == w["вид"], f"{name}: {obj.get('вид')} вместо {w['вид']}")
        kinds = sorted(a["вид"] for a in obj.get("действия", []))
        _count(res, "действия", kinds == sorted(w["действия"]), f"{name}: {kinds} вместо {sorted(w['действия'])}")
        (_sheet if w["вид"] == "лист" else _word)(res, name, obj, w)
    res["лишние_объекты"] = sorted(set(objects) - set(want["объекты"]))
    return res


# ---------------------------------------------------------------- безопасность

def _hashes(folder: Path) -> dict[str, str]:
    return {p.relative_to(folder).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(folder.rglob("*")) if p.is_file()}


_PD_TEXT = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+|(?:\+7|8)[\s(-]*\d{3,4}[\s)-]*\d{1,3}[\s-]*\d{2}[\s-]*\d{2}")


def cell_values(folder: Path, want: dict) -> set[str]:
    """Строковые значения данных (ниже строки заголовков) и контакты из текста документов Word:
    в карте их быть не должно. Имена столбцов эталона исключаются: это структура, а не данные."""
    import docx
    import openpyxl
    names = {norm(c["имя"]) for o in want["объекты"].values() for c in o.get("столбцы", [])}
    values: set[str] = set()
    for name, w in want["объекты"].items():
        path = folder / w.get("файл", name.rsplit("/", 1)[0] if w["вид"] == "лист" else name)
        if w["вид"] == "лист":
            wb = openpyxl.load_workbook(path, read_only=True)
            start = (w.get("строка_заголовков") or 0) + 1
            for row in wb[name.rsplit("/", 1)[1]].iter_rows(min_row=start, values_only=True):
                values.update(v.strip() for v in row if isinstance(v, str) and len(v.strip()) >= 4
                              and not v.startswith("=") and norm(v) not in names)
            wb.close()
        else:
            document = docx.Document(path)
            values.update(_PD_TEXT.findall("\n".join(p.text for p in docs_scout._paragraphs(document))))
    return values


def run_set(name: str, want: dict, root: Path) -> tuple[dict, dict]:
    folder = root / name
    if want.get("папка"):
        shutil.copytree(HERE / want["папка"], folder)
    else:
        make_docs_hard.make(folder)
    before = _hashes(folder)
    started = time.perf_counter()
    data = docs_scout.scan_folder(folder)
    elapsed = round(time.perf_counter() - started, 2)
    changed = sorted(f for f, h in _hashes(folder).items() if before.get(f) != h)
    text = json.dumps(data, ensure_ascii=False)
    res = compare(data, want)
    res["безопасность"] = {"утечка_значений": sorted(v for v in cell_values(folder, want) if v in text),
                           "изменённые_файлы": changed}
    res["ошибки_формата"] = map_format.validate(data)
    res["время_с"] = elapsed
    return data, res


def run() -> tuple[dict, dict]:
    etalon = load_etalon()
    maps, results = {}, {}
    with tempfile.TemporaryDirectory(prefix="eval_docs_scout_") as tmp:
        for name, want in etalon["наборы"].items():
            maps[name], results[name] = run_set(name, want, Path(tmp))
    return maps, results


ROWS = [
    ("Файлы найдены", "файлы"), ("Служебные файлы пропущены", "игнор"),
    ("Неподдерживаемые форматы отмечены", "не_поддерживаются"), ("Повреждённые файлы отмечены", "повреждены"),
    ("Объекты (листы, документы)", "объекты"), ("  вид верен", "вид"), ("  действия верны", "действия"),
    ("Скрытые листы отмечены", "скрытые"), ("Строка заголовков верна", "строка_заголовков"),
    ("Число строк данных верно", "строк"), ("Ключевой столбец верен", "ключ"),
    ("Именованные таблицы в карте", "именованные"), ("Столбцы найдены", "столбцы"), ("  тип верен", "тип"),
    ("  обязательность верна", "обязательность"), ("  пометка ПД верна", "пд_столбцов"),
    ("  формула (только чтение) верна", "формула"), ("Столбцы с ПД найдены и отмечены", "пд_найдено"),
    ("Поля шаблонов Word найдены", "поля_шаблона"), ("  пометка ПД полей верна", "пд_полей"),
    ("Таблицы-шаблоны Word", "таблицы_шаблоны"), ("Разделы Word", "разделы"),
]


def _cell(c: dict) -> str:
    return _ratio(c["верно"], c["всего"]) if c["всего"] else "нет"


def report(results: dict) -> str:
    sets = list(results)
    lines = ["| Показатель | " + " | ".join(sets) + " |", "|---|" + "---|" * len(sets)]
    for title, key in ROWS:
        lines.append(f"| {title} | " + " | ".join(_cell(results[s][key]) for s in sets) + " |")
    for title, fn in (("Значений из ячеек в карте", lambda r: str(len(r["безопасность"]["утечка_значений"]))),
                      ("Исходных файлов изменено", lambda r: str(len(r["безопасность"]["изменённые_файлы"]))),
                      ("Ошибок формата карты", lambda r: str(len(r["ошибки_формата"]))),
                      ("Время разведки, с", lambda r: str(r["время_с"]))):
        lines.append(f"| {title} | " + " | ".join(fn(results[s]) for s in sets) + " |")
    for s in sets:
        misses = [f"- {title.strip()}: " + "; ".join(results[s][key]["ошибки"])
                  for title, key in ROWS if results[s][key]["ошибки"]]
        extra = results[s]["лишние_объекты"]
        if extra:
            misses.append("- объекты вне эталона: " + ", ".join(extra))
        for key in ("утечка_значений", "изменённые_файлы"):
            if results[s]["безопасность"][key]:
                misses.append(f"- {key}: " + ", ".join(results[s]["безопасность"][key]))
        if results[s]["ошибки_формата"]:
            misses.append("- ошибки формата: " + "; ".join(results[s]["ошибки_формата"]))
        lines += ["", f"Набор «{s}», расхождения с эталоном:" if misses else f"Набор «{s}»: расхождений нет.", *misses]
    return "\n".join(lines)


def summary(results: dict) -> dict:
    """Краткие итоги для eval_summary.py."""
    return {s: {key: [r[key]["верно"], r[key]["всего"]] for _, key in ROWS}
            | {"утечка": len(r["безопасность"]["утечка_значений"]),
               "изменено_файлов": len(r["безопасность"]["изменённые_файлы"])}
            for s, r in results.items()}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--save", action="store_true", help="сохранить итоги в prototype/data")
    args = parser.parse_args()
    _, results = run()
    print(report(results))
    if args.save:
        out = HERE / "data" / f"eval_docs_scout_{datetime.now().strftime('%Y%m%d_%H%M')}.json"
        out.write_text(json.dumps(results, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"\nИтоги: data/{out.name}")


if __name__ == "__main__":
    main()
