"""Reference-data parser: all countries of the world with capital,
population and area (scrapethissite.com sandbox).

Cleans the numbers, adds population density and saves the same data
in three formats: Excel (with chart and summary), CSV and JSON,
plus a PNG chart.

Usage:  py countries_parser.py [--out countries]
"""
import argparse
import csv
import json
import time

import matplotlib
import requests
from lxml import html
from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.formatting.rule import ColorScaleRule
from openpyxl.styles import Font, PatternFill

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

URL = "https://www.scrapethissite.com/pages/simple/"
HEAD = ["Страна", "Столица", "Население", "Площадь, км²", "Плотность, чел/км²"]


def to_num(text):
    text = text.strip().replace(",", "")
    try:
        return float(text)
    except ValueError:
        return 0.0


def parse():
    r = requests.get(URL, headers={"User-Agent": "Mozilla/5.0 CountriesParser/1.0"}, timeout=30)
    r.raise_for_status()
    doc = html.fromstring(r.text)
    rows = []
    for c in doc.xpath("//div[contains(@class, 'country') and .//h3]"):
        get = lambda x: c.xpath(f"string(.//*[contains(@class, '{x}')])").strip()  # noqa: E731
        name = " ".join(c.xpath("string(.//h3)").split())
        pop = int(to_num(get("country-population")))
        area = to_num(get("country-area"))
        density = round(pop / area, 2 if pop < 10 * area else 1) if area else 0
        rows.append([name, get("country-capital") or "-", pop, area, density])
    return sorted(rows, key=lambda r: r[0])


def save_excel(rows, path):
    wb = Workbook()
    ws = wb.active
    ws.title = "Страны"
    ws.append(HEAD)
    for r in rows:
        ws.append(r)
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="0E7C7B")
    for col, w in zip("ABCDE", (34, 22, 15, 15, 20)):
        ws.column_dimensions[col].width = w
    for col in "CD":
        for cell in ws[col][1:]:
            cell.number_format = "#,##0"
    ws.conditional_formatting.add(f"E2:E{len(rows) + 1}", ColorScaleRule(
        start_type="percentile", start_value=5, start_color="FFFFFF",
        end_type="percentile", end_value=95, end_color="F8696B"))
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions

    top = sorted(rows, key=lambda r: -r[2])[:15]
    t = wb.create_sheet("Топ-15 по населению")
    t.append(["Страна", "Население, млн"])
    for r in top:
        t.append([r[0], round(r[2] / 1e6, 1)])
    t.column_dimensions["A"].width = 30
    ch = BarChart()
    ch.type = "bar"
    ch.title = "Топ-15 стран по населению, млн"
    ch.add_data(Reference(t, min_col=2, min_row=1, max_row=len(top) + 1), titles_from_data=True)
    ch.set_categories(Reference(t, min_col=1, min_row=2, max_row=len(top) + 1))
    ch.height, ch.width = 10, 18
    t.add_chart(ch, "D2")

    s = wb.create_sheet("Сводка")
    total_pop = sum(r[2] for r in rows)
    total_area = sum(r[3] for r in rows)
    for k, v in [("Стран", len(rows)), ("Население всего", total_pop), ("Площадь всего, км²", round(total_area)),
                 ("Средняя плотность, чел/км²", round(total_pop / total_area, 1)),
                 ("Самая населённая", top[0][0]), ("Самая большая", max(rows, key=lambda r: r[3])[0])]:
        s.append([k, v])
    s.column_dimensions["A"].width = 30
    s.column_dimensions["B"].width = 22
    wb.save(path)


def save_chart(rows, path):
    top = sorted(rows, key=lambda r: -r[4])[:12]
    top = [r for r in top][::-1]
    fig, ax = plt.subplots(figsize=(7.2, 8.6), dpi=130)
    ax.barh([r[0] for r in top], [r[4] for r in top], color="#0e7c7b")
    ax.set_title("Самая высокая плотность населения, чел/км²", fontsize=13, loc="left")
    ax.spines[["top", "right"]].set_visible(False)
    ax.grid(axis="x", alpha=.3)
    for i, r in enumerate(top):
        ax.text(r[4], i, f" {r[4]:,.0f}".replace(",", " "), va="center", fontsize=9)
    fig.tight_layout()
    fig.savefig(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="countries")
    a = ap.parse_args()
    t0 = time.time()
    rows = parse()
    print(f"countries: {len(rows)}")
    save_excel(rows, f"{a.out}.xlsx")
    with open(f"{a.out}.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(HEAD)
        w.writerows(rows)
    with open(f"{a.out}.json", "w", encoding="utf-8") as f:
        json.dump([dict(zip(["country", "capital", "population", "area_km2", "density"], r)) for r in rows],
                  f, ensure_ascii=False, indent=2)
    save_chart(rows, f"{a.out}_density.png")
    print(f"saved {len(rows)} countries to {a.out}.xlsx / .csv / .json in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
