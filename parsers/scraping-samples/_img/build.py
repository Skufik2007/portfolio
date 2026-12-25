"""Builds portfolio slides (HTML) from the real parser code and output files."""
import html as H
import keyword
import re
import sys
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(__file__).resolve().parent

KW = set(keyword.kwlist) | {"print", "range", "len", "int", "float", "open", "sorted", "sum", "round", "zip", "min", "max"}
TOK = re.compile(r'(?P<c>#[^\n]*)|(?P<s>"""[\s\S]*?"""|f?"[^"\n]*"|f?\'[^\'\n]*\')|(?P<n>\b\d+(?:\.\d+)?\b)|(?P<w>\b[A-Za-z_]\w*\b)')


def hl(code):
    out, pos = [], 0
    for m in TOK.finditer(code):
        out.append(H.escape(code[pos:m.start()]))
        t = m.group()
        if m.lastgroup == "c":
            out.append(f'<i class="cm">{H.escape(t)}</i>')
        elif m.lastgroup == "s":
            out.append(f'<i class="st">{H.escape(t)}</i>')
        elif m.lastgroup == "n":
            out.append(f'<i class="nu">{t}</i>')
        elif t in KW:
            out.append(f'<i class="kw">{t}</i>')
        elif code[m.end():m.end() + 1] == "(":
            out.append(f'<i class="fn">{t}</i>')
        else:
            out.append(t)
        pos = m.end()
    out.append(H.escape(code[pos:]))
    return "".join(out)


def code_block(file, start, end):
    lines = (ROOT / file).read_text(encoding="utf-8").splitlines()[start - 1:end]
    body = hl("\n".join(lines)).split("\n")
    nums = "\n".join(str(i) for i in range(start, start + len(body)))
    return f'<div class="code"><pre class="ln">{nums}</pre><pre>{chr(10).join(body)}</pre></div>'


def sheet_rows(file, sheet, n, cols=None, trim=None, step=1):
    ws = load_workbook(ROOT / file, read_only=True)[sheet]
    rows = []
    for i, r in enumerate(ws.iter_rows(values_only=True)):
        if i > 0 and (i - 1) % step:
            continue
        if len(rows) > n:
            break
        r = list(r if cols is None else [r[c] for c in cols])
        rows.append(["" if v is None else (v.strftime("%d.%m.%Y") if hasattr(v, "strftime") else v) for v in r])
    if trim:
        rows = [[(str(v)[:trim[j]] + "…") if j in trim and len(str(v)) > trim[j] else v for j, v in enumerate(r)] for r in rows]
    return rows


def table(rows, color, widths, total=None, tabs=("Лист1",)):
    letters = "ABCDEFGHIJ"
    head = "".join(f'<th style="width:{w}px">{letters[i]}</th>' for i, w in enumerate(widths))
    trs = []
    for i, r in enumerate(rows):
        cls = ' class="h"' if i == 0 else ""
        cells = "".join(f"<td{' style=background:' + color if i == 0 else ''}>{H.escape(str(v))}</td>" for v in r)
        trs.append(f"<tr{cls}><td class='rn'>{i + 1}</td>{cells}</tr>")
    tabs_html = "".join(f'<span class="{"on" if j == 0 else ""}">{t}</span>' for j, t in enumerate(tabs))
    foot = f'<div class="xf"><div class="tabs">{tabs_html}</div><span>{total or ""}</span></div>'
    return f'<div class="xl"><table><tr class="cl"><td class="rn"></td>{head}</tr>{"".join(trs)}</table>{foot}</div>'


CSS = (OUT / "style.css").read_text(encoding="utf-8")


def page(name, body):
    (OUT / f"{name}.html").write_text(
        f'<!doctype html><html><head><meta charset="utf-8"><link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600&family=Manrope:wght@500;600;700;800&display=swap" rel="stylesheet"><style>{CSS}</style></head><body>{body}</body></html>',
        encoding="utf-8")


def win(title, inner, cls=""):
    return f'<div class="win {cls}"><div class="bar"><i></i><i></i><i></i><span>{title}</span></div>{inner}</div>'


def term(lines):
    out = []
    for l in lines:
        if l.startswith("$ "):
            out.append(f'<b class="pr">PS parsers&gt;</b> {H.escape(l[2:])}')
        elif l.startswith("saved") or l.startswith("logged"):
            out.append(f'<b class="ok">{H.escape(l)}</b>')
        else:
            out.append(H.escape(l))
    return f'<pre class="term">{chr(10).join(out)}</pre>'


def cover(name, tag, title, sub, chips, left, right, accent):
    chips_html = "".join(f"<span>{c}</span>" for c in chips)
    page(name, f'''<div class="slide" style="--a:{accent}">
<div class="head"><div class="tag">{tag}</div><h1>{title}</h1><p>{sub}</p><div class="chips">{chips_html}</div></div>
<div class="stage">{left}{right}</div></div>''')


def full(name, accent, label, inner):
    page(name, f'<div class="slide full" style="--a:{accent}"><div class="lbl">{label}</div>{inner}</div>')


if __name__ == "__main__":
    which = sys.argv[1:] or ["books", "api", "login", "ajax"]
    if "books" in which:
        rows = sheet_rows("books.xlsx", "Товары", 16, cols=[0, 1, 2, 3, 4], trim={0: 44}, step=61)
        t = table(rows, "#1F4E78", (330, 130, 80, 70, 110), "1 000 строк", ("Товары", "Сводка"))
        cover("books-1", "Парсер сайта → Excel", "Парсер каталога<br>интернет-магазина",
              "Обходит все страницы каталога, открывает каждую карточку товара и собирает данные в Excel", ["Python", "requests + lxml", "8 потоков", "1 000 товаров за 69 сек"],
              win("books_parser.py", code_block("books_parser.py", 42, 68), "c1"),
              win("books.xlsx — Excel", t, "x1"), "#2f7bd8")
        full("books-2", "#2f7bd8", "Результат: books.xlsx, 1 000 товаров, автофильтр, цветовая шкала цен и лист-сводка",
             win("books.xlsx — Excel", table(sheet_rows("books.xlsx", "Товары", 24, cols=[0, 1, 2, 3, 4, 5], trim={0: 60}, step=41), "#1F4E78", (560, 200, 110, 100, 150, 250), "1 000 строк", ("Товары", "Сводка")), "wide"))
        full("books-3", "#2f7bd8", "Код и запуск: пагинация, многопоточность, повторные попытки при ошибках",
             f'<div class="two">{win("books_parser.py", code_block("books_parser.py", 110, 131))}{win("Терминал", term(["$ py books_parser.py --workers 8", "pages: 50  products: 1000", "cards: 1000/1000  errors: 0", "saved 1000 products to books.xlsx in 69s", "", "$ py show_summary.py books.xlsx", "Категория              Товаров  Цена, £  Рейтинг"] + [f"{r[0]:<23}{r[1]:>7}{r[2]:>9}{r[3]:>9}" for r in sheet_rows("books.xlsx", "Сводка", 10)[1:]]), "t")}</div>')
    if "api" in which:
        rows = sheet_rows("quotes.xlsx", "Цитаты", 14, trim={2: 58, 3: 26})
        cover("api-1", "Парсинг через скрытый API", "Сбор данных<br>через API сайта",
              "Сайт отдаёт контент через JavaScript. Парсер находит внутренний JSON-API и забирает данные напрямую: быстрее и надёжнее, чем HTML", ["JSON", "Excel", "графики", "100 записей за 3 сек"],
              win("quotes_api_parser.py", code_block("quotes_api_parser.py", 22, 40), "c1"),
              win("quotes.xlsx — Excel", table(rows, "#375623", (36, 150, 380, 190), "100 строк", ("Цитаты", "Статистика")), "x1"), "#3b9d5d")
        full("api-2", "#3b9d5d", "Результат: JSON для разработчиков, Excel для людей и график по тегам",
             f'<div class="two">{win("quotes.json", "<pre class=json>" + H.escape((ROOT / "quotes.json").read_text(encoding="utf-8")[:1500]) + "</pre>")}{win("quotes_tags.png", "<img class=chart src=../quotes_tags.png>")}</div>')
    if "login" in which:
        rows = sheet_rows("quotes_authors.xlsx", "Цитаты и авторы", 14, cols=[0, 1, 2, 3], trim={2: 28, 3: 46})
        cover("login-1", "Парсинг с авторизацией", "Парсер сайта<br>с входом по логину",
              "Логинится через форму с CSRF-защитой, держит сессию и собирает данные, которые видны только после входа", ["сессии и cookies", "CSRF-токен", "CSV + Excel", "100 записей, 50 авторов"],
              win("login_parser.py", code_block("login_parser.py", 20, 37), "c1"),
              win("quotes_authors.xlsx — Excel", table(rows, "#7030A0", (150, 130, 210, 330), "100 строк", ("Цитаты и авторы",)), "x1"), "#8b4fd0")
        csv_lines = (ROOT / "quotes_authors.csv").read_text(encoding="utf-8-sig").splitlines()[:12]
        full("login-2", "#8b4fd0", "Код обхода страниц и готовый CSV для импорта в любую CRM или таблицу",
             f'<div class="two">{win("login_parser.py", code_block("login_parser.py", 40, 66))}{win("quotes_authors.csv", "<pre class=json>" + H.escape(chr(10).join(l[:120] for l in csv_lines)) + "</pre>")}</div>')
    if "ajax" in which:
        rows = sheet_rows("ajax_data.xlsx", "Оскар 2010-2015", 14)
        cover("ajax-1", "Динамические сайты и формы", "Парсер AJAX-сайта<br>и поисковой формы",
              "Данные подгружаются скриптами и через форму поиска с пагинацией. Парсер вызывает запросы напрямую и собирает всё в одну книгу Excel", ["AJAX", "формы и пагинация", "Excel + диаграмма", "669 записей"],
              win("ajax_parser.py", code_block("ajax_parser.py", 22, 44), "c1"),
              win("ajax_data.xlsx — Excel", table(rows, "#C00000", (60, 330, 110, 90, 120), "87 строк", ("Оскар 2010-2015", "Хоккейные команды", "Топ по наградам")), "x1"), "#e0523f")
        rows2 = sheet_rows("ajax_data.xlsx", "Хоккейные команды", 22)
        full("ajax-2", "#e0523f", "Второй лист: 582 сезона хоккейных команд со всех страниц поисковой формы",
             win("ajax_data.xlsx — Excel", table(rows2, "#1F4E78", (420, 130, 140, 160, 130, 150, 170), "582 строки", ("Хоккейные команды", "Оскар 2010-2015", "Топ по наградам")), "wide"))
    if "countries" in which:
        sp = lambda v: f"{v:,.0f}".replace(",", " ") if isinstance(v, (int, float)) else v  # noqa: E731
        rows = [[r[0], r[1], sp(r[2]), sp(r[3]), r[4]] if i else r
                for i, r in enumerate(sheet_rows("countries.xlsx", "Страны", 14, trim={0: 22}, step=17))]
        cover("countries-1", "Справочники → Excel, CSV, JSON", "Парсер справочника<br>в три формата",
              "Собирает справочные данные, чистит числа, считает новые показатели и сохраняет в Excel, CSV и JSON сразу", ["очистка данных", "расчётные поля", "Excel + диаграмма", "250 записей за 2,4 сек"],
              win("countries_parser.py", code_block("countries_parser.py", 30, 50), "c1"),
              win("countries.xlsx — Excel", table(rows, "#0E7C7B", (190, 140, 120, 120, 100), "250 строк", ("Страны", "Топ-15 по населению", "Сводка")), "x1"), "#14a3a1")
        full("countries-2", "#14a3a1", "Результат: JSON для сайта или приложения и график, построенный по собранным данным",
             f'<div class="two">{win("countries.json", "<pre class=json>" + H.escape((ROOT / "countries.json").read_text(encoding="utf-8")[:1500]) + "</pre>")}{win("countries_density.png", "<img class=chart src=../countries_density.png>")}</div>')
    print("ok")
