"""Compares two price lists of a supplier and shows what has changed.

Goods are matched by code, so new names and another row order do not matter.
The result: price changes with percents, new goods, removed goods, a summary
by group and new retail prices with your markup.

Usage:  py prays.py price_old.xlsx price_new.xlsx [--markup 35]
"""
import argparse
import re
import sys
from collections import defaultdict
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Font

sys.path.append(str(Path(__file__).resolve().parent.parent))
from common import xl  # noqa: E402

FIELDS = {"code": ("код", "код товара", "артикул", "sku"), "name": ("наименование", "номенклатура", "товар", "название"),
          "group": ("группа", "категория", "раздел"), "price": ("цена, ₽", "цена", "опт, руб.", "опт", "цена, руб.")}
UP, DOWN = "C0392B", "1E7B4A"


def number(v):
    return float(v) if isinstance(v, (int, float)) else float(re.sub(r"[^\d.]", "", str(v).replace(",", ".")))


def read_price(path):
    """Finds the header row and the columns by their names."""
    rows = [list(r) for r in load_workbook(path, data_only=True).active.iter_rows(values_only=True)]
    for i, row in enumerate(rows[:20]):
        low = [str(v or "").strip().lower() for v in row]
        cols = {k: next((low.index(a) for a in names if a in low), None) for k, names in FIELDS.items()}
        if None not in cols.values():
            break
    else:
        raise SystemExit(f"{path}: не нашла колонки код, наименование, группа и цена")
    goods = {}
    for r in rows[i + 1:]:
        if r[cols["code"]]:
            goods[str(r[cols["code"]]).strip()] = (re.sub(r"\s+", " ", str(r[cols["name"]])).strip(), r[cols["group"]], number(r[cols["price"]]))
    return goods


def build(old, new, markup, out):
    both = [(c, *old[c], new[c][2]) for c in old if c in new]
    changed = sorted((r for r in both if r[3] != r[4]), key=lambda r: -(r[4] / r[3] - 1))
    added, gone = [(c, *new[c]) for c in new if c not in old], [(c, *old[c]) for c in old if c not in new]
    wb = Workbook()

    ws = wb.active
    ws.title = "Изменения цен"
    xl.title(ws, "Изменения цен", "Наценку можно поменять, розница пересчитается")
    ws["G1"], ws["H1"] = "Наценка", markup / 100
    ws["G1"].font = ws["H1"].font = Font(name=xl.FONT, bold=True, size=12)
    ws["H1"].number_format, ws["H1"].fill = "0%", xl.fill("FFF4C2")
    xl.header(ws, 4, ["Код", "Наименование", "Группа", "Было", "Стало", "Разница", "%", "Новая розница"], right=3)
    last = xl.rows(ws, 5, [(c, n, g, a, b, f"=E{r}-D{r}", f"=E{r}/D{r}-1", f"=ROUNDUP(E{r}*(1+$H$1),-1)") for r, (c, n, g, a, b) in enumerate(changed, 5)],
                   (None, None, None, "#,##0.00", "#,##0.00", "+#,##0.00;-#,##0.00", "+0.0%;-0.0%", xl.RUB))
    ws.conditional_formatting.add(f"F5:G{last}", FormulaRule(formula=["$G5>=0.1"], fill=xl.fill("F9D3D0"), font=Font(color=UP, bold=True)))
    ws.conditional_formatting.add(f"F5:G{last}", FormulaRule(formula=["$G5>0"], font=Font(color=UP)))
    ws.conditional_formatting.add(f"F5:G{last}", FormulaRule(formula=["$G5<0"], font=Font(color=DOWN)))
    xl.widths(ws, 9, 38, 15, 12, 12, 12, 10, 16)
    xl.freeze(ws, "A5", last, 8, top=4)

    for name, goods, color in (("Новинки", added, "257DE0"), ("Пропали", gone, "6B7785")):
        s = wb.create_sheet(name)
        xl.header(s, 1, ["Код", "Наименование", "Группа", "Цена"], color=color, right=3)
        xl.rows(s, 2, sorted(goods, key=lambda g: (g[2], g[1])), (None, None, None, "#,##0.00"))
        xl.widths(s, 9, 40, 16, 12)
        s.freeze_panes = "A2"

    t = wb.create_sheet("Сводка", 0)
    t.sheet_view.showGridLines = False
    xl.title(t, "Что изменилось в прайсе", f"Было {len(old)} товаров, стало {len(new)}", col=2)
    xl.kpi(t, 4, 2, "Подорожало", "=COUNTIF('Изменения цен'!G:G,\">0\")", xl.INT, span=1)
    xl.kpi(t, 4, 4, "Подешевело", "=COUNTIF('Изменения цен'!G:G,\"<0\")", xl.INT, span=2)
    xl.kpi(t, 4, 7, "Новинки / пропали", f"{len(added)} / {len(gone)}", "@", span=2)
    groups = defaultdict(list)
    for c, n, g, a, b in both:
        groups[g].append((a, b))
    lines = sorted(((g, len(v), sum(b for _, b in v) / sum(a for a, _ in v) - 1, max(b / a - 1 for a, b in v)) for g, v in groups.items()), key=lambda x: -x[2])
    xl.header(t, 8, ["Группа", "Товаров", "В среднем", "Максимум"], col=2, right=1)
    end = xl.rows(t, 9, lines, (None, xl.INT, "+0.0%;-0.0%;0.0%", "+0.0%;-0.0%;0.0%"), col=2)
    xl.widths(t, 3, 24, 11, 12, 12, 3, 14, 14)
    ch = xl.bars(t, "G8", "Средняя цена по группам, изменение", xl.ref(t, 4, 8, 4, end), xl.ref(t, 2, 9, 2, end), horizontal=True, size=(15, 8), labels="+0.0%;-0.0%;0.0%", colors=(UP,), gap=45, top=max(x[2] for x in lines))
    ch.x_axis.tickLblPos = "low"
    from openpyxl.chart.marker import DataPoint
    for k, line in enumerate(lines):
        if line[2] < 0:
            p = DataPoint(idx=k, invertIfNegative=False)
            p.graphicalProperties.solidFill = DOWN
            p.graphicalProperties.line.noFill = True
            ch.series[0].dPt.append(p)
    wb.save(out)
    return changed, added, gone, len(both) - len(changed)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("old", nargs="?", default="price_old.xlsx")
    ap.add_argument("new", nargs="?", default="price_new.xlsx")
    ap.add_argument("--markup", type=float, default=35, help="наценка в процентах")
    ap.add_argument("--out", default="changes.xlsx")
    a = ap.parse_args()
    changed, added, gone, same = build(read_price(a.old), read_price(a.new), a.markup, a.out)
    up = [r for r in changed if r[4] > r[3]]
    print(f"подорожало:     {len(up)}")
    print(f"подешевело:     {len(changed) - len(up)}")
    print(f"без изменений:  {same}")
    print(f"новинки:        {len(added)}")
    print(f"пропали:        {len(gone)}")
    top = changed[0]
    print(f"сильнее всего:  {top[1]}, {top[4] / top[3] - 1:+.1%}")
    print(f"готово -> {a.out}")


if __name__ == "__main__":
    main()
