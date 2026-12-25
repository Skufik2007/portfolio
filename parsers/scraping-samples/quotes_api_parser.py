"""Parser that reads a site's hidden JSON API instead of HTML (quotes.toscrape.com).

The page loads its content with JavaScript; the data comes from /api/quotes?page=N.
The script walks all API pages, saves raw JSON, an Excel table and a tag chart.

Usage:  py quotes_api_parser.py
"""
import json
from collections import Counter

import matplotlib
import requests
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

API = "https://quotes.toscrape.com/api/quotes?page={}"


def collect():
    s = requests.Session()
    s.headers["User-Agent"] = "Mozilla/5.0 ApiParser/1.0"
    page, items = 1, []
    while True:
        data = s.get(API.format(page), timeout=20).json()
        for q in data["quotes"]:
            items.append({
                "author": q["author"]["name"],
                "text": q["text"].strip("“”"),
                "tags": q["tags"],
                "author_url": "https://quotes.toscrape.com" + q["author"]["goodreads_link"]
                if q["author"]["goodreads_link"].startswith("/") else q["author"]["goodreads_link"],
            })
        print(f"page {page}: total {len(items)}")
        if not data["has_next"]:
            return items
        page += 1


def main():
    items = collect()
    with open("quotes.json", "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=2)

    wb = Workbook()
    ws = wb.active
    ws.title = "Цитаты"
    ws.append(["№", "Автор", "Цитата", "Теги"])
    for i, q in enumerate(items, 1):
        ws.append([i, q["author"], q["text"], ", ".join(q["tags"])])
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="375623")
    for col, w in zip("ABCD", (6, 22, 90, 40)):
        ws.column_dimensions[col].width = w
    for row in ws.iter_rows(min_row=2):
        row[2].alignment = Alignment(wrap_text=True, vertical="top")
    ws.freeze_panes = "A2"

    authors = Counter(q["author"] for q in items)
    tags = Counter(t for q in items for t in q["tags"])
    st = wb.create_sheet("Статистика")
    st.append(["Автор", "Цитат", "", "Тег", "Упоминаний"])
    a, t = authors.most_common(15), tags.most_common(15)
    for i in range(15):
        st.append([a[i][0], a[i][1], "", t[i][0], t[i][1]])
    for c in st[1]:
        c.font = Font(bold=True)
    st.column_dimensions["A"].width = 24
    st.column_dimensions["D"].width = 16
    wb.save("quotes.xlsx")

    names, counts = zip(*tags.most_common(12))
    fig, ax = plt.subplots(figsize=(9, 5), dpi=150)
    ax.barh(names[::-1], counts[::-1], color="#3b7d4f")
    ax.set_title("Топ-12 тегов по числу цитат")
    ax.spines[["top", "right"]].set_visible(False)
    fig.tight_layout()
    fig.savefig("quotes_tags.png")
    print(f"saved {len(items)} quotes, {len(authors)} authors, {len(tags)} tags")


if __name__ == "__main__":
    main()
