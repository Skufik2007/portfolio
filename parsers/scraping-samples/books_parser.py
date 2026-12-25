"""Catalog parser for an online bookstore (books.toscrape.com).

Collects every product from all catalog pages, opens each product card
and saves the result to a formatted Excel file.

Usage:  py books_parser.py [--workers 8] [--out books.xlsx]
"""
import argparse
import re
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import urljoin

import requests
from lxml import html
from openpyxl import Workbook
from openpyxl.formatting.rule import ColorScaleRule
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

BASE = "https://books.toscrape.com/"
HEADERS = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) CatalogParser/1.0"}
RATING = {"One": 1, "Two": 2, "Three": 3, "Four": 4, "Five": 5}

session = requests.Session()
session.headers.update(HEADERS)


def fetch(url, retries=3):
    for attempt in range(retries):
        try:
            r = session.get(url, timeout=20)
            r.raise_for_status()
            r.encoding = "utf-8"
            return html.fromstring(r.text)
        except requests.RequestException:
            if attempt == retries - 1:
                raise
            time.sleep(1.5 * (attempt + 1))


def catalog_links():
    """Walk the pagination and return links to all product cards."""
    links, url = [], urljoin(BASE, "catalogue/page-1.html")
    while url:
        doc = fetch(url)
        links += [urljoin(url, a) for a in doc.xpath("//article[@class='product_pod']/h3/a/@href")]
        nxt = doc.xpath("//li[@class='next']/a/@href")
        url = urljoin(url, nxt[0]) if nxt else None
        print(f"\rpages: {len(links) // 20}  products: {len(links)}", end="")
    print()
    return links


def parse_product(url):
    doc = fetch(url)
    table = {r.xpath("string(th)"): r.xpath("string(td)") for r in doc.xpath("//table[@class='table table-striped']/tr")}
    stock = re.search(r"\d+", table.get("Availability", ""))
    rating = doc.xpath("//p[contains(@class,'star-rating')]/@class")[0].split()[-1]
    return {
        "Название": doc.xpath("string(//h1)").strip(),
        "Категория": doc.xpath("string(//ul[@class='breadcrumb']/li[3]/a)").strip(),
        "Цена, £": float(table["Price (incl. tax)"].replace("£", "")),
        "Рейтинг": RATING.get(rating, 0),
        "В наличии, шт": int(stock.group()) if stock else 0,
        "UPC": table.get("UPC", ""),
        "Ссылка": url,
    }


def save_excel(rows, path):
    wb = Workbook()
    ws = wb.active
    ws.title = "Товары"
    cols = list(rows[0].keys())
    ws.append(cols)
    for r in rows:
        ws.append([r[c] for c in cols])

    head = PatternFill("solid", fgColor="1F4E78")
    for cell in ws[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = head
        cell.alignment = Alignment(horizontal="center", vertical="center")
    widths = {"Название": 52, "Категория": 18, "Цена, £": 10, "Рейтинг": 10, "В наличии, шт": 14, "UPC": 20, "Ссылка": 60}
    for i, c in enumerate(cols, 1):
        ws.column_dimensions[get_column_letter(i)].width = widths.get(c, 14)
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions
    n = len(rows) + 1
    ws.conditional_formatting.add(f"C2:C{n}", ColorScaleRule(start_type="min", start_color="C6EFCE", end_type="max", end_color="F8CBAD"))

    # summary sheet by category
    s = wb.create_sheet("Сводка")
    s.append(["Категория", "Товаров", "Средняя цена, £", "Средний рейтинг"])
    cats = {}
    for r in rows:
        cats.setdefault(r["Категория"], []).append(r)
    for name, items in sorted(cats.items(), key=lambda kv: -len(kv[1])):
        s.append([name, len(items), round(sum(i["Цена, £"] for i in items) / len(items), 2),
                  round(sum(i["Рейтинг"] for i in items) / len(items), 2)])
    for cell in s[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = head
    for col, w in zip("ABCD", (26, 10, 16, 16)):
        s.column_dimensions[col].width = w
    wb.save(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--out", default="books.xlsx")
    args = ap.parse_args()

    t0 = time.time()
    links = catalog_links()
    rows, errors = [], 0
    with ThreadPoolExecutor(args.workers) as pool:
        futures = [pool.submit(parse_product, u) for u in links]
        for i, f in enumerate(as_completed(futures), 1):
            try:
                rows.append(f.result())
            except Exception:
                errors += 1
            print(f"\rcards: {i}/{len(links)}  errors: {errors}", end="")
    print()
    rows.sort(key=lambda r: (r["Категория"], r["Название"]))
    save_excel(rows, args.out)
    print(f"saved {len(rows)} products to {args.out} in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
