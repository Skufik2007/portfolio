"""Правка документов Word агентом по номерам блоков (план_правка_word.md).

Блоки тела документа: абзацы p-1, p-2, … по порядку (пустые тоже считаются, чтобы номера не сдвигались),
таблицы t-1, …, ячейки t-1:r2c3 (строка и столбец с 1). Колонтитулы и надписи только читаются.

Правки (все за одно подтверждение, номера относятся к документу до правки):
  {"заменить": "фрагмент", "на": "новый"}      во всех абзацах тела и ячейках таблиц
  {"блок": "p-12" | "t-1:r3c2", "текст": "…"}  текст абзаца или ячейки
  {"после": "p-12", "текст": "…"}              новый абзац с оформлением p-12
  {"удалить": "p-12"}                          удалить абзац
  {"таблица": "t-1", "строка": ["…", …]}       строка в конец таблицы с оформлением последней строки

Исходный файл не меняется: результат сохраняется новым файлом в «Результаты». «из_результата»: true берёт за
основу последний результат правки этого документа. Персональные данные: агент видит текст с маской; блок со
скрытыми данными целиком не переписывается, ПД в новый текст не пишутся.
"""

from __future__ import annotations

import copy
import re
from pathlib import Path
from typing import Any

import docx
from docx.oxml.ns import qn
from docx.table import Table, _Row
from docx.text.paragraph import Paragraph

import docs_scout

SUFFIX = "изменено"
_CELL = re.compile(r"^t-(\d+):r(\d+)c(\d+)$")
_PARA = re.compile(r"^p-(\d+)$")
_TABLE = re.compile(r"^t-(\d+)$")
HIDDEN = "скрыт]"


class WordError(docs_scout.DocsError):
    pass


# ---------------------------------------------------------------- блоки

def _body_paragraphs(document) -> list[Paragraph]:
    return list(document.paragraphs)


def _kind(p: Paragraph) -> str:
    style = (p.style.name if p.style is not None else "") or ""
    if style.startswith(("Heading", "Заголовок", "Title", "Название")):
        return "заголовок"
    ppr = p._p.pPr
    if (ppr is not None and ppr.numPr is not None) or style.startswith(("List", "Список")):
        return "пункт списка"
    return "абзац"


def _unique_cells(row: _Row) -> list:
    seen, cells = set(), []
    for cell in row.cells:
        if id(cell._tc) not in seen:
            seen.add(id(cell._tc))
            cells.append(cell)
    return cells


def word_blocks(document) -> dict:
    """Блоки для агента: непустые абзацы с номерами и таблицы с номерами ячеек (текст с маской ПД)."""
    blocks = [{"блок": f"p-{i}", "вид": _kind(p), "текст": docs_scout.mask_pd(p.text.strip())}
              for i, p in enumerate(_body_paragraphs(document), start=1) if p.text.strip()]
    tables = []
    for n, table in enumerate(document.tables, start=1):
        rows = []
        for r, row in enumerate(table.rows, start=1):
            rows.append({f"t-{n}:r{r}c{c}": docs_scout.mask_pd(cell.text.strip(), strict=False)
                         for c, cell in enumerate(_unique_cells(row), start=1)})
        tables.append({"таблица": f"t-{n}", "строки": rows})
    return {"блоки": blocks, "таблицы_по_ячейкам": tables}


# ---------------------------------------------------------------- правка

def _has_pd(text: str) -> bool:
    return docs_scout.mask_pd(text) != text


def _check_new_text(text: Any, where: str) -> str:
    if not isinstance(text, str):
        raise WordError(f"{where}: текст должен быть строкой")
    if HIDDEN in text:
        raise WordError(f"{where}: в тексте маска скрытых данных («…скрыт]»), её нельзя записывать в документ")
    if _has_pd(text):
        raise WordError(f"{where}: персональные данные (телефон, e-mail, ИНН, паспорт, VIN) через агента "
                        "не записываются")
    return text


def _set_text(paragraph: Paragraph, text: str) -> None:
    """Текст в первый фрагмент (его оформление сохраняется), остальные фрагменты пустеют."""
    runs = paragraph.runs
    if runs:
        runs[0].text = text
        for run in runs[1:]:
            run.text = ""
    else:
        paragraph.add_run(text)


def _set_cell(cell, text: str) -> None:
    paragraphs = cell.paragraphs
    _set_text(paragraphs[0], text)
    for p in paragraphs[1:]:
        p._p.getparent().remove(p._p)


def _replace(paragraph: Paragraph, old: str, new: str) -> int:
    """Заменить фрагмент в абзаце; внутри одного фрагмента оформление не трогается."""
    count = paragraph.text.count(old)
    if not count:
        return 0
    in_runs = sum(r.text.count(old) for r in paragraph.runs)
    if in_runs == count:
        for run in paragraph.runs:
            if old in run.text:
                run.text = run.text.replace(old, new)
    else:
        _set_text(paragraph, paragraph.text.replace(old, new))
    return count


def _all_paragraphs(document) -> list[Paragraph]:
    """Абзацы тела и ячеек таблиц (любой глубины), без колонтитулов."""
    body = document.element.body
    return [Paragraph(p, None) for p in body.iter(qn("w:p"))]


def _snapshot(document) -> list[str]:
    return [p.text for p in _all_paragraphs(document)]


def _source(folder: Path, rel: str, from_result: bool) -> Path:
    if not from_result:
        return folder / rel
    stem = Path(rel).stem
    found = sorted((p for p in (folder / docs_scout.RESULTS).glob(f"{stem} {SUFFIX} (*).docx")),
                   key=lambda p: p.stat().st_mtime)
    if not found:
        raise WordError(f"Результатов правки {rel} ещё нет: уберите «из_результата»")
    return found[-1]


def edit_document(folder: Path, obj: dict, values: dict, dry_run: bool = False) -> dict:
    rel = obj["файл"]
    edits = values.get("правки")
    if not isinstance(edits, list) or not edits:
        raise WordError("Нужен список «правки», например [{\"блок\": \"p-3\", \"текст\": \"…\"}]")
    src = _source(folder, rel, bool(values.get("из_результата")))
    document = docx.Document(src)
    paragraphs = _body_paragraphs(document)
    tables = document.tables

    def para(ref: Any, where: str) -> Paragraph:
        m = _PARA.match(str(ref or ""))
        if not m or not 1 <= int(m.group(1)) <= len(paragraphs):
            raise WordError(f"{where}: нет абзаца {ref} (абзацев {len(paragraphs)})")
        return paragraphs[int(m.group(1)) - 1]

    def cell(ref: str, where: str):
        m = _CELL.match(ref)
        t, r, c = (int(x) for x in m.groups())
        if not 1 <= t <= len(tables):
            raise WordError(f"{where}: нет таблицы t-{t}")
        rows = tables[t - 1].rows
        if not 1 <= r <= len(rows):
            raise WordError(f"{where}: в t-{t} нет строки {r} (строк {len(rows)})")
        cells = _unique_cells(rows[r - 1])
        if not 1 <= c <= len(cells):
            raise WordError(f"{where}: в t-{t} строка {r} нет столбца {c} (столбцов {len(cells)})")
        return cells[c - 1]

    # сначала все цели по документу до правки, потом изменения: номера не сдвигаются
    plan: list[tuple] = []
    report: list[dict] = []
    deleted: set[int] = set()
    for i, e in enumerate(edits, 1):
        where = f"Правка {i}"
        if not isinstance(e, dict):
            raise WordError(f"{where}: нужен объект")
        if "заменить" in e:
            old = e["заменить"]
            if not isinstance(old, str) or not old:
                raise WordError(f"{where}: «заменить» должен быть непустым фрагментом текста")
            if HIDDEN in old:
                raise WordError(f"{where}: фрагмент со скрытыми данными заменить нельзя")
            new = _check_new_text(e.get("на", ""), where)
            plan.append(("replace", old, new))
            report.append({"блок": "весь документ", "было": old, "стало": new})
        elif "блок" in e:
            ref = str(e["блок"])
            text = _check_new_text(e.get("текст"), where)
            if _CELL.match(ref):
                target = cell(ref, where)
                before = target.text
                plan.append(("cell", target, text))
            else:
                target = para(ref, where)
                before = target.text
                plan.append(("para", target, text))
            if _has_pd(before):
                raise WordError(f"{where}: в {ref} есть скрытые данные, целиком его менять нельзя; замените "
                                "нужный фрагмент через «заменить»")
            report.append({"блок": ref, "было": before, "стало": text})
        elif "после" in e:
            target = para(e["после"], where)
            text = _check_new_text(e.get("текст"), where)
            plan.append(("insert", target, text))
            report.append({"блок": f"новый абзац после {e['после']}", "было": "", "стало": text})
        elif "удалить" in e:
            target = para(e["удалить"], where)
            if target._p.find(qn("w:pPr")) is not None and target._p.pPr.find(qn("w:sectPr")) is not None:
                raise WordError(f"{where}: в {e['удалить']} разрыв раздела документа, его удалять нельзя")
            if id(target._p) in deleted:
                raise WordError(f"{where}: {e['удалить']} уже удаляется")
            deleted.add(id(target._p))
            plan.append(("delete", target, None))
            report.append({"блок": str(e["удалить"]), "было": docs_scout.mask_pd(target.text), "стало": "(удалён)"})
        elif "таблица" in e:
            m = _TABLE.match(str(e["таблица"]))
            if not m or not 1 <= int(m.group(1)) <= len(tables):
                raise WordError(f"{where}: нет таблицы {e['таблица']} (таблиц {len(tables)})")
            table: Table = tables[int(m.group(1)) - 1]
            values_row = e.get("строка")
            width = len(_unique_cells(table.rows[-1]))
            if not isinstance(values_row, list) or len(values_row) != width:
                raise WordError(f"{where}: «строка» должна быть списком из {width} значений")
            texts = [_check_new_text(str(v), where) for v in values_row]
            plan.append(("row", table, texts))
            report.append({"блок": f"{e['таблица']}: новая строка", "было": "", "стало": " | ".join(texts)})
        else:
            raise WordError(f"{where}: неизвестная правка, нужен ключ «заменить», «блок», «после», «удалить» "
                            "или «таблица»")
    for kind, target, text in plan:
        if kind in ("para", "insert") and id(target._p) in deleted:
            raise WordError("Один и тот же абзац и меняется, и удаляется")

    # замена фрагмента: проверка, что он есть (в видимом агенту тексте)
    for kind, old, _new in plan:
        if kind == "replace":
            visible = sum(docs_scout.mask_pd(p.text).count(old) for p in _all_paragraphs(document))
            if not visible:
                raise WordError(f"Фрагмент «{old}» в документе не найден")
    if dry_run:
        for r in report:
            r["было"], r["стало"] = docs_scout.mask_pd(str(r["было"])), docs_scout.mask_pd(str(r["стало"]))
        return {"проверка": "пройдена", "файл": rel, "основа": src.relative_to(folder).as_posix(),
                "изменения": report}

    for kind, target, text in plan:
        if kind == "replace":
            n = sum(_replace(p, target, text) for p in _all_paragraphs(document))
            for r in report:
                if r["блок"] == "весь документ" and r["было"] == target:
                    r["блок"] = f"весь документ ({n} раз)"
        elif kind == "para":
            _set_text(target, text)
        elif kind == "cell":
            _set_cell(target, text)
        elif kind == "insert":
            new = copy.deepcopy(target._p)
            first = target.runs[0]._r.rPr if target.runs else None
            for child in list(new):
                if child.tag != qn("w:pPr"):
                    new.remove(child)
            target._p.addnext(new)
            added = Paragraph(new, target._parent)
            run = added.add_run(text)
            if first is not None:
                run._r.insert(0, copy.deepcopy(first))
        elif kind == "delete":
            target._p.getparent().remove(target._p)
        elif kind == "row":
            last = target.rows[-1]._tr
            new_tr = copy.deepcopy(last)
            last.addnext(new_tr)
            row = _Row(new_tr, target)
            for c, value in zip(_unique_cells(row), text):
                _set_cell(c, value)
    in_memory = _snapshot(document)
    out = docs_scout._result_path(folder, rel, SUFFIX)
    out.parent.mkdir(parents=True, exist_ok=True)
    document.save(out)
    try:
        reopened = _snapshot(docx.Document(out))
    except Exception as exc:  # файл не открывается: результат не оставляем
        out.unlink(missing_ok=True)
        raise WordError(f"Результат не открылся после записи ({exc}); файл не сохранён") from exc
    if reopened != in_memory:
        out.unlink(missing_ok=True)
        raise WordError("Сверка после записи не прошла: текст сохранённого файла отличается; файл не сохранён")
    for r in report:
        r["было"], r["стало"] = docs_scout.mask_pd(str(r["было"])), docs_scout.mask_pd(str(r["стало"]))
    return {"создан_файл": out.relative_to(folder).as_posix(), "изменения": report,
            "основа": src.relative_to(folder).as_posix(),
            "примечание": "Исходный файл не изменён. Следующая правка этого документа поверх этой: "
                          "«из_результата»: true."}
