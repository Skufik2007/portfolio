"""Parser for data loaded by AJAX and for a search form with pagination
(scrapethissite.com sandbox).

1. Oscar-winning films 2010-2015: the page fills the table with JavaScript,
   the script calls the same AJAX endpoint directly.
2. Hockey teams: search form + pagination, every page is parsed.
Both datasets go to one Excel workbook with a chart.

Usage:  py ajax_parser.py
"""
import requests
from lxml import html
from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.styles import Font, PatternFill

BASE = "https://www.scrapethissite.com/pages"
s = requests.Session()
s.headers["User-Agent"] = "Mozilla/5.0 AjaxParser/1.0"


def films():
    rows = []
    for year in range(2010, 2016):
        for f in s.get(f"{BASE}/ajax-javascript/", params={"ajax": "true", "year": year}, timeout=20).json():
            rows.append([year, f["title"].strip(), f["nominations"], f["awards"], "да" if f.get("best_picture") else ""])
        print(f"films {year}: {len(rows)}")
    return rows


def hockey(query=""):
    rows, page = [], 1
    while True:
        doc = html.fromstring(s.get(f"{BASE}/forms/", params={"q": query, "page_num": page, "per_page": 100}, timeout=20).text)
        trs = doc.xpath("//tr[@class='team']")
        if not trs:
            return rows
        for tr in trs:
            cell = lambda c: tr.xpath(f"string(td[contains(concat(' ', @class, ' '), ' {c} ')])").strip()  # noqa: E731
            rows.append([cell("name"), int(cell("year")), int(cell("wins")), int(cell("losses")),
                         float(cell("pct") or 0), int(cell("gf")), int(cell("ga"))])
        print(f"hockey page {page}: {len(rows)}")
        page += 1


def sheet(wb, title, head, rows, color, widths):
    ws = wb.create_sheet(title)
    ws.append(head)
    for r in rows:
        ws.append(r)
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor=color)
    for i, w in enumerate(widths):
        ws.column_dimensions[chr(65 + i)].width = w
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions
    return ws


def main():
    wb = Workbook()
    wb.remove(wb.active)
    f = films()
    ws = sheet(wb, "Оскар 2010-2015", ["Год", "Фильм", "Номинаций", "Наград", "Лучший фильм"], f, "C00000", (8, 44, 12, 10, 14))
    h = hockey()
    sheet(wb, "Хоккейные команды", ["Команда", "Сезон", "Победы", "Поражения", "% побед", "Забито", "Пропущено"], h, "1F4E78", (30, 8, 9, 11, 9, 9, 11))

    top = sorted(f, key=lambda r: -r[3])[:10]
    t = wb.create_sheet("Топ по наградам")
    t.append(["Фильм", "Наград"])
    for r in top:
        t.append([r[1], r[3]])
    t.column_dimensions["A"].width = 40
    ch = BarChart()
    ch.type = "bar"
    ch.title = "Топ-10 фильмов по числу наград"
    ch.add_data(Reference(t, min_col=2, min_row=1, max_row=len(top) + 1), titles_from_data=True)
    ch.set_categories(Reference(t, min_col=1, min_row=2, max_row=len(top) + 1))
    ch.height, ch.width = 9, 18
    t.add_chart(ch, "D2")
    wb.save("ajax_data.xlsx")
    print(f"saved {len(f)} films and {len(h)} team seasons to ajax_data.xlsx")


if __name__ == "__main__":
    main()
