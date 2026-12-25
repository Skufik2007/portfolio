"""Collects monthly sales files of all branches into one report.

Branches keep their files differently: other column names and order, a title
above the table, numbers stored as text, total rows, CSV in an old encoding.
The script finds the header row by meaning, cleans the values and builds a
workbook with live formulas and charts.

Usage:  py svod.py [folder with files] [--out svod.xlsx]
"""
import argparse
import csv
import re
import sys
from collections import defaultdict
from datetime import date, datetime
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font

sys.path.append(str(Path(__file__).resolve().parent.parent))
from common import xl  # noqa: E402

FIELDS = {
    "date": ("дата", "дата продажи", "день"),
    "item": ("товар", "наименование", "номенклатура", "позиция"),
    "qty": ("кол-во", "количество", "шт.", "шт"),
    "price": ("цена", "цена за шт", "цена, руб."),
    "sum": ("сумма", "итого", "сумма, руб.", "выручка"),
}
NAMES = {alias: field for field, aliases in FIELDS.items() for alias in aliases}


def number(v):
    """'12 500,00 ₽' -> 12500.0"""
    if isinstance(v, (int, float)):
        return float(v)
    s = re.sub(r"[^\d,.\-]", "", str(v or "")).replace(",", ".")
    return float(s) if s else None


def day(v):
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    for f in ("%d.%m.%Y", "%Y-%m-%d", "%d/%m/%Y"):
        try:
            return datetime.strptime(str(v).strip(), f).date()
        except ValueError:
            pass
    return None


def read_table(path):
    if path.suffix.lower() == ".csv":
        raw = path.read_bytes()
        try:
            text = raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = raw.decode("cp1251")
        return list(csv.reader(text.splitlines(), delimiter=";"))
    wb = load_workbook(path, data_only=True, read_only=True)
    try:
        return [list(r) for r in wb.active.iter_rows(values_only=True)]
    finally:
        wb.close()


def find_header(table):
    for i, row in enumerate(table[:20]):
        cols = {NAMES[key]: j for j, v in enumerate(row) if (key := str(v or "").strip().lower()) in NAMES}
        if {"date", "item", "qty"} <= cols.keys():
            return i, cols
    raise ValueError("не найдена строка с заголовками")


def parse(path):
    """Returns clean rows and notes about what had to be fixed."""
    table = read_table(path)
    top, cols = find_header(table)
    rows, notes, skipped = [], set(), 0
    if top:
        notes.add(f"шапка в строке {top + 1}")
    if path.suffix.lower() == ".csv":
        notes.add("старый CSV")
    for r in table[top + 1:]:
        get = lambda k: r[cols[k]] if k in cols and cols[k] < len(r) else None  # noqa: E731
        d, item, qty = day(get("date")), re.sub(r"\s+", " ", str(get("item") or "")).strip(), number(get("qty"))
        if not d or not qty:
            if any(v not in (None, "") for v in r):
                skipped += 1
                notes.add("строка ИТОГО пропущена" if "итого" in item.lower() else "есть пустые строки")
            continue
        price, total = number(get("price")), number(get("sum"))
        if isinstance(get("price"), str):
            notes.add("числа были текстом")
        if total is None:
            total = qty * price
            notes.add("сумма посчитана")
        rows.append((d, item.capitalize(), int(qty), price, total))
    return rows, sorted(notes), skipped


def build(data, log, out):
    wb = Workbook()
    ws, ds, js = wb.active, wb.create_sheet("Данные"), wb.create_sheet("Журнал")
    ws.title = "Сводка"
    n = len(data) + 1

    # all sales
    xl.header(ds, 1, ["Филиал", "Месяц", "Дата", "Товар", "Кол-во", "Цена", "Сумма"])
    xl.rows(ds, 2, [(b, d.replace(day=1), d, i, q, p, s) for b, d, i, q, p, s in data], (None, "[$-419]mmmm", xl.DATE, None, xl.INT, xl.RUB, xl.RUB), border=False)
    xl.widths(ds, 14, 12, 12, 26, 9, 12, 13)
    xl.freeze(ds, "A2", n, 7)

    # summary
    branches = sorted({r[0] for r in data})
    months = sorted({r[1].replace(day=1) for r in data})
    first, last = months[0], months[-1]
    ws.sheet_view.showGridLines = False
    xl.title(ws, "Продажи филиалов", f"{len(log)} файлов, {first:%d.%m.%Y} по {max(r[1] for r in data):%d.%m.%Y}", col=2)
    col = {k: f"Данные!${c}$2:${c}${n}" for k, c in dict(branch="A", month="B", item="D", qty="E", sum="G").items()}
    xl.kpi(ws, 4, 2, "Выручка", f"=SUM({col['sum']})", xl.RUB, span=1)
    xl.kpi(ws, 4, 4, "Продаж", f"=COUNT({col['sum']})", xl.INT)
    xl.kpi(ws, 4, 7, "Средний чек", f"=AVERAGE({col['sum']})", xl.RUB, span=1)

    top = 8
    m = len(months)
    xl.header(ws, top, ["Филиал", *months, "Всего", "Рост за период"], col=2, right=1)
    for j in range(m):
        ws.cell(top, 3 + j).number_format = "[$-419]mmmm"
    L = xl.get_column_letter
    for i, b in enumerate(branches):
        r = top + 1 + i
        line = [b] + [f"=SUMIFS({col['sum']},{col['branch']},$B{r},{col['month']},{L(3 + j)}${top})" for j in range(m)]
        line += [f"=SUM(C{r}:{L(2 + m)}{r})", f"={L(2 + m)}{r}/C{r}-1"]
        xl.rows(ws, r, [line], [None] + [xl.RUB] * (m + 1) + ["+0%;[Red]-0%"], col=2)
    r = top + 1 + len(branches)
    xl.rows(ws, r, [["Всего"] + [f"=SUM({L(3 + j)}{top + 1}:{L(3 + j)}{r - 1})" for j in range(m + 1)] + [f"={L(2 + m)}{r}/C{r}-1"]], [None] + [xl.RUB] * (m + 1) + ["+0%;[Red]-0%"], col=2)
    for c in ws[r]:
        c.font = Font(name=xl.FONT, bold=True)

    # top goods, sorted by revenue
    by_item = defaultdict(float)
    for x in data:
        by_item[x[2]] += x[5]
    goods = sorted(by_item, key=by_item.get, reverse=True)[:10]
    gt = r + 3
    xl.header(ws, gt, ["Топ-10 товаров", "Штук", "Выручка"], col=2, right=1)
    xl.rows(ws, gt + 1, [[g, f"=SUMIFS({col['qty']},{col['item']},$B{gt + 1 + i})", f"=SUMIFS({col['sum']},{col['item']},$B{gt + 1 + i})"] for i, g in enumerate(goods)], (None, xl.INT, xl.RUB), col=2)

    xl.widths(ws, 3, 27, 15, 15, 15, 15, 17, 3, 15, 15, 15, 15, 15)
    # month as series would hide branches, so branches are the series
    from openpyxl.chart import Series
    ch = xl.bars(ws, "I4", "Выручка по месяцам", xl.ref(ws, 2, top, 2, top), xl.ref(ws, 3, top, 2 + m), size=(17.5, 7.4), legend="b", gap=70)
    ch.series = []
    for i in range(len(branches)):
        s = Series(xl.ref(ws, 3, top + 1 + i, 2 + m), title_from_data=False, title=branches[i])
        s.graphicalProperties.solidFill = xl.SERIES[i]
        s.graphicalProperties.line.noFill = True
        ch.series.append(s)
    ch.set_categories(xl.ref(ws, 3, top, 2 + m))
    ch.overlap = -6
    xl.bars(ws, f"I{gt}", "Топ-10 товаров по выручке", xl.ref(ws, 4, gt, 4, gt + len(goods)), xl.ref(ws, 2, gt + 1, 2, gt + len(goods)), horizontal=True, size=(17.5, 8.6), labels=xl.RUB_LABEL, gap=45, top=by_item[goods[0]])

    # what was read
    xl.header(js, 1, ["Файл", "Строк", "Пропущено", "Сумма", "Что исправлено"])
    xl.rows(js, 2, log, (None, xl.INT, xl.INT, xl.RUB, None))
    xl.widths(js, 26, 10, 12, 16, 60)
    wb.save(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folder", nargs="?", default="input")
    ap.add_argument("--out", default="svod.xlsx")
    a = ap.parse_args()
    data, log = [], []
    for f in sorted(p for p in Path(a.folder).iterdir() if p.suffix.lower() in (".xlsx", ".csv") and not p.name.startswith("~$")):
        rows, notes, skipped = parse(f)
        branch = f.stem.split("_")[0]
        data += [(branch, *r) for r in rows]
        log.append((f.name, len(rows), skipped, sum(r[4] for r in rows), ", ".join(notes) or "без правок"))
        print(f"{f.name:<20}{len(rows):>5} строк   {log[-1][4]}")
    data.sort(key=lambda r: (r[1], r[0]))
    build(data, log, a.out)
    total = f"{sum(r[5] for r in data):,.0f}".replace(",", " ")
    print(f"готово: {len(log)} файлов, {len(data)} строк, {total} руб. -> {a.out}")


if __name__ == "__main__":
    main()
