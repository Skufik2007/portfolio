"""Tells what to order for the warehouse and when.

Takes current stock and sales for the last 90 days, counts how many days the
stock will last and suggests an order rounded to full packages. Goods that
run out before a delivery can arrive are marked as urgent. The workbook keeps
live formulas: change the stock or the reserve in days and it recalculates.

Usage:  py sklad.py [--reserve 21] [--out zakaz.xlsx]
"""
import argparse
import sys
from collections import Counter, defaultdict
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Font

sys.path.append(str(Path(__file__).resolve().parent.parent))
from common import xl  # noqa: E402

DAYS = 90
STATES = {"Срочно": "F9D3D0", "Скоро": "FDEBC2", "Хватает": "DDF3E4", "Не продаётся": "E4E8EC"}


def read(path):
    return [r for r in load_workbook(path, data_only=True).active.iter_rows(min_row=2, values_only=True) if r[0]]


def plan(stock, sales, reserve):
    sold = Counter()
    for _, sku, q in sales:
        sold[sku] += q
    items = []
    for sku, name, supplier, lead, pack, price, left, way in stock:
        rate = sold[sku] / DAYS
        cover = (left + way) / rate if rate else None
        if not rate:
            state = "Не продаётся"
        elif cover <= lead:
            state = "Срочно"
        elif cover <= lead + reserve:
            state = "Скоро"
        else:
            state = "Хватает"
        need = max(0, rate * (lead + reserve) - left - way)
        order = -(-need // pack) * pack
        items.append(dict(sku=sku, name=name, supplier=supplier, lead=lead, pack=pack, price=price, left=left, way=way, sold=sold[sku], cover=cover, state=state, order=int(order)))
    # ABC: A gives 80% of the turnover, B the next 15%, C the rest
    total, run = sum(i["sold"] * i["price"] for i in items) or 1, 0
    for i in sorted(items, key=lambda i: -i["sold"] * i["price"]):
        i["abc"] = "A" if run < .8 * total else "B" if run < .95 * total else "C"
        run += i["sold"] * i["price"]
    order = list(STATES)
    items.sort(key=lambda i: (order.index(i["state"]), i["cover"] if i["cover"] is not None else 9e9))
    return items


HEAD = ["Артикул", "Товар", "ABC", "Поставщик", "Остаток", "В пути", "Продано за 90 дней", "Срок поставки", "В упаковке", "Хватит на, дней", "Статус", "Заказать, шт", "Закупка", "Сумма заказа"]


def build(items, reserve, out):
    wb = Workbook()
    ws = wb.active
    ws.title = "Что заказать"
    xl.title(ws, "Что заказать", "Остаток, запас в днях и упаковку можно менять, статус и заказ пересчитаются")
    ws["J1"], ws["L1"] = "Запас, дней", reserve
    ws["J1"].font = ws["L1"].font = Font(name=xl.FONT, bold=True, size=12)
    ws["L1"].fill = xl.fill("FFF4C2")
    top = 4
    xl.header(ws, top, HEAD, right=4)
    data = []
    for r, i in enumerate(items, top + 1):
        rate = f"(G{r}/{DAYS})"
        data.append((i["sku"], i["name"], i["abc"], i["supplier"], i["left"], i["way"], i["sold"], i["lead"], i["pack"],
                     f'=IF(G{r}=0,"",(E{r}+F{r})/{rate})',
                     f'=IF(G{r}=0,"Не продаётся",IF(J{r}<=H{r},"Срочно",IF(J{r}<=H{r}+$L$1,"Скоро","Хватает")))',
                     f"=CEILING(MAX(0,{rate}*(H{r}+$L$1)-E{r}-F{r}),I{r})", i["price"], f"=L{r}*M{r}"))
    last = xl.rows(ws, top + 1, data, (None, None, None, None, *[xl.INT] * 6, None, xl.INT, xl.RUB, xl.RUB))
    for state, color in STATES.items():
        ws.conditional_formatting.add(f"J{top + 1}:L{last}", FormulaRule(formula=[f'$K{top + 1}="{state}"'], fill=xl.fill(color)))
    for r in range(top + 1, last + 1):
        ws.cell(r, 11).alignment = xl.Alignment(horizontal="left")
        ws.cell(r, 12).font = Font(name=xl.FONT, bold=True)
    xl.widths(ws, 10, 38, 6, 13, 10, 9, 12, 11, 10, 11, 14, 11, 11, 13)
    xl.freeze(ws, f"C{top + 1}", last, len(HEAD), top=top)

    s = wb.create_sheet("Сводка", 0)
    s.sheet_view.showGridLines = False
    area = lambda c: f"'Что заказать'!${c}${top + 1}:${c}${last}"  # noqa: E731
    xl.title(s, "Склад на сегодня", f"{len(items)} товаров, продажи за {DAYS} дней", col=2)
    xl.kpi(s, 4, 2, "Закончатся до поставки", f'=COUNTIF({area("K")},"Срочно")', xl.INT, span=1)
    xl.kpi(s, 4, 4, "Сумма заказа", f"=SUM({area('N')})", xl.RUB, span=2)
    xl.kpi(s, 4, 7, "Лежит без продаж", f'=SUMPRODUCT(({area("G")}=0)*{area("E")}*{area("M")})', xl.RUB, span=2)
    xl.header(s, 8, ["Статус", "Товаров"], col=2, right=1)
    xl.rows(s, 9, [(k, f'=COUNTIF({area("K")},B{9 + n})') for n, k in enumerate(STATES)], (None, xl.INT), col=2)
    for n, color in enumerate(STATES.values()):
        s.cell(9 + n, 2).fill = xl.fill(color)
    cost = defaultdict(int)
    for i in items:
        cost[i["supplier"]] += i["order"] * i["price"]
    names = sorted(cost, key=lambda n: -cost[n])
    xl.header(s, 15, ["Поставщик", "Позиций", "Сумма заказа"], col=2, right=1)
    xl.rows(s, 16, [(n, f'=COUNTIFS({area("D")},B{16 + k},{area("L")},">0")', f'=SUMIFS({area("N")},{area("D")},B{16 + k})') for k, n in enumerate(names)], (None, xl.INT, xl.RUB), col=2)
    xl.widths(s, 3, 28, 12, 16, 12, 3, 14, 14)
    xl.bars(s, "F8", "Сколько заказать у поставщиков", xl.ref(s, 4, 15, 4, 15 + len(names)), xl.ref(s, 2, 16, 2, 15 + len(names)), horizontal=True, size=(14, 6), labels=xl.RUB_LABEL, gap=50, top=max(cost.values()))

    # one ready order per supplier
    by = defaultdict(list)
    for i in items:
        if i["order"]:
            by[i["supplier"]].append(i)
    for n in names:
        o = wb.create_sheet(f"Заказ {n}")
        xl.title(o, f"Заказ поставщику «{n}»", "")
        xl.header(o, 4, ["Артикул", "Товар", "Кол-во", "Цена", "Сумма"], right=2)
        k = xl.rows(o, 5, [(i["sku"], i["name"], i["order"], i["price"], f"=C{r}*D{r}") for r, i in enumerate(by[n], 5)], (None, None, xl.INT, xl.RUB, xl.RUB))
        for c, v in ((2, "Итого"), (3, f"=SUM(C5:C{k})"), (5, f"=SUM(E5:E{k})")):
            o.cell(k + 1, c, v).font = Font(name=xl.FONT, bold=True)
            o.cell(k + 1, c).number_format = xl.INT if c == 3 else xl.RUB
        xl.widths(o, 11, 40, 10, 12, 14)
    wb.save(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--stock", default="stock.xlsx")
    ap.add_argument("--sales", default="sales_90d.xlsx")
    ap.add_argument("--reserve", type=int, default=21, help="на сколько дней держать запас")
    ap.add_argument("--out", default="zakaz.xlsx")
    a = ap.parse_args()
    items = plan(read(a.stock), read(a.sales), a.reserve)
    build(items, a.reserve, a.out)
    count = Counter(i["state"] for i in items)
    for k in STATES:
        print(f"{k:<14}{count[k]:>4}")
    total = f"{sum(i['order'] * i['price'] for i in items):,.0f}".replace(",", " ")
    print(f"заказать на {total} руб. -> {a.out}")


if __name__ == "__main__":
    main()
