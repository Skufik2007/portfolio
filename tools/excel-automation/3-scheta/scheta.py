"""Makes invoices from a table of orders: one Excel file per order, the sum in
words, and a register with links to every file.

Company details and the tax rate are at the top of the script. With --pdf the
invoices are also saved as PDF (Windows with Excel is needed for this).

Usage:  py scheta.py orders.xlsx [--pdf]
"""
import argparse
import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.cell.rich_text import CellRichText, TextBlock
from openpyxl.cell.text import InlineFont
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Alignment, Border, Font, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.properties import PageSetupProperties

sys.path.append(str(Path(__file__).resolve().parent.parent))
from common import xl  # noqa: E402

COMPANY = {
    "name": "ООО «Пример»", "inn": "0000000000", "kpp": "000000000", "address": "101000, г. Москва, ул. Примерная, д. 1",
    "bank": "Банк «Образец», г. Москва", "bik": "000000000", "corr": "00000000000000000000", "account": "00000000000000000000",
    "director": "Иванов И. И.", "accountant": "Петрова А. А.",
}
VAT = None  # for example 22 when prices include VAT, None for "Без НДС"
MONTHS = "января февраля марта апреля мая июня июля августа сентября октября ноября декабря".split()

ONES = ["", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять", "десять", "одиннадцать", "двенадцать", "тринадцать", "четырнадцать", "пятнадцать", "шестнадцать", "семнадцать", "восемнадцать", "девятнадцать"]
TENS = ["", "", "двадцать", "тридцать", "сорок", "пятьдесят", "шестьдесят", "семьдесят", "восемьдесят", "девяносто"]
HUNDREDS = ["", "сто", "двести", "триста", "четыреста", "пятьсот", "шестьсот", "семьсот", "восемьсот", "девятьсот"]
RUBLE, KOPECK = ("рубль", "рубля", "рублей"), ("копейка", "копейки", "копеек")
SCALES = [(None, False), (("тысяча", "тысячи", "тысяч"), True), (("миллион", "миллиона", "миллионов"), False), (("миллиард", "миллиарда", "миллиардов"), False)]


def plural(n, forms):
    n = abs(n) % 100
    if 10 < n < 20:
        return forms[2]
    return forms[0] if n % 10 == 1 else forms[1] if 1 < n % 10 < 5 else forms[2]


def in_words(total):
    """1234.5 -> 'Одна тысяча двести тридцать четыре рубля 50 копеек'"""
    kop = round(total * 100)
    rub, kop = divmod(kop, 100)
    words, n, level = [], rub, 0
    while n:
        n, part = divmod(n, 1000)
        forms, female = SCALES[level]
        if part:
            w = [HUNDREDS[part // 100]]
            rest = part % 100
            w += [ONES[rest]] if rest < 20 else [TENS[rest // 10], ONES[rest % 10]]
            if female:
                w = [{"один": "одна", "два": "две"}.get(x, x) for x in w]
            words = [x for x in w if x] + ([plural(part, forms)] if forms else []) + words
        level += 1
    text = " ".join(words or ["ноль"])
    return f"{text[0].upper()}{text[1:]} {plural(rub, RUBLE)} {kop:02d} {plural(kop, KOPECK)}"


def read_orders(path):
    orders = defaultdict(list)
    for r in load_workbook(path, data_only=True).active.iter_rows(min_row=2, values_only=True):
        if r[0]:
            orders[r[0]].append(r)
    return orders


def invoice(number, lines, path):
    _, date, client, inn, contract, *_ = lines[0]
    wb = Workbook()
    ws = wb.active
    ws.title = f"Счёт {number}"
    ws.sheet_view.showGridLines = False
    xl.widths(ws, 5, 40, 10, 8, 14, 17)
    side, bold = Side(style="thin", color="000000"), Side(style="medium", color="000000")
    box = Border(left=side, right=side, top=side, bottom=side)

    def put(ref, value, size=11, b=False, wrap=False, h=None, v="center", merge=None, fmt=None):
        c = ws[ref]
        c.value, c.font = value, Font(name="Calibri", size=size, bold=b)
        c.alignment = Alignment(horizontal=h, vertical=v, wrap_text=wrap)
        if fmt:
            c.number_format = fmt
        if merge:
            ws.merge_cells(merge)
        return c

    def frame(area):
        for row in ws[area]:
            for c in row:
                c.border = box

    k = COMPANY
    put("A1", f"{k['bank']}\nБанк получателя", wrap=True, v="top", merge="A1:C2")
    put("D1", "БИК"); put("E1", k["bik"], merge="E1:F1")
    put("D2", "Сч. №"); put("E2", k["corr"], merge="E2:F2")
    put("A3", f"ИНН {k['inn']}    КПП {k['kpp']}", merge="A3:C3")
    put("A4", f"{k['name']}\nПолучатель", wrap=True, v="top", merge="A4:C4")
    put("D3", "Сч. №", merge="D3:D4"); put("E3", k["account"], merge="E3:F4")
    frame("A1:F4")
    for r, h in ((1, 20), (2, 20), (3, 20), (4, 34)):
        ws.row_dimensions[r].height = h
    put("A6", f"Счёт на оплату № {number} от {date.day} {MONTHS[date.month - 1]} {date.year} г.", size=16, b=True, merge="A6:F6")
    ws.row_dimensions[6].height = 30
    for c in ws["A6:F6"][0]:
        c.border = Border(bottom=bold)
    for r, a, t in ((8, "Поставщик:", f"{k['name']}, ИНН {k['inn']}, {k['address']}"), (9, "Покупатель:", f"{client}, ИНН {inn}"), (10, "Основание:", f"Договор № {contract}")):
        put(f"A{r}", CellRichText(TextBlock(InlineFont(rFont="Calibri", sz=11), a + "  "), TextBlock(InlineFont(rFont="Calibri", sz=11, b=True), t)), wrap=True, v="top", merge=f"A{r}:F{r}")
        ws.row_dimensions[r].height = 20
    top = 12
    for i, t in enumerate(("№", "Товар или услуга", "Кол-во", "Ед.", "Цена", "Сумма")):
        put(f"{'ABCDEF'[i]}{top}", t, b=True, h="center")
    ws.row_dimensions[top].height = 22
    for i, (*_, name, qty, unit, price) in enumerate(lines, 1):
        r = top + i
        for col, v, h, f in (("A", i, "center", None), ("B", name, None, None), ("C", qty, "right", xl.INT), ("D", unit, "center", None), ("E", price, "right", "#,##0.00"), ("F", f"=ROUND(C{r}*E{r},2)", "right", "#,##0.00")):
            put(f"{col}{r}", v, h=h, fmt=f)
        ws.row_dimensions[r].height = 19
    end = top + len(lines)
    frame(f"A{top}:F{end}")
    total = round(sum(round(x[6] * x[8], 2) for x in lines), 2)
    put(f"E{end + 1}", "Итого:", b=True, h="right"); put(f"F{end + 1}", f"=SUM(F{top + 1}:F{end})", b=True, h="right", fmt="#,##0.00")
    put(f"E{end + 2}", f"В т. ч. НДС {VAT}%:" if VAT else "Без НДС:", b=True, h="right")
    put(f"F{end + 2}", f"=ROUND(F{end + 1}*{VAT}/{100 + VAT},2)" if VAT else "–", b=True, h="right", fmt="#,##0.00")
    put(f"E{end + 3}", "К оплате:", b=True, h="right"); put(f"F{end + 3}", f"=F{end + 1}", b=True, h="right", fmt="#,##0.00")
    shown = f"{total:,.2f}".replace(",", " ").replace(".", ",")
    put(f"A{end + 5}", f"Всего наименований {len(lines)}, на сумму {shown} руб.", merge=f"A{end + 5}:F{end + 5}")
    put(f"A{end + 6}", in_words(total), b=True, wrap=True, merge=f"A{end + 6}:F{end + 6}")
    for c in ws[f"A{end + 7}:F{end + 7}"][0]:
        c.border = Border(bottom=bold)
    put(f"A{end + 9}", f"Руководитель  ______________  {k['director']}", merge=f"A{end + 9}:B{end + 9}")
    put(f"C{end + 9}", f"Бухгалтер  ______________  {k['accountant']}", merge=f"C{end + 9}:F{end + 9}")
    ws.page_setup.paperSize, ws.page_setup.fitToHeight = 9, 1
    ws.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
    ws.print_area = f"A1:F{end + 9}"
    wb.save(path)
    return total


def register(done, path):
    wb = Workbook()
    ws = wb.active
    ws.title = "Реестр"
    xl.title(ws, "Реестр счетов", f"{done[0][1]:%d.%m.%Y} по {done[-1][1]:%d.%m.%Y}")
    xl.header(ws, 4, ["Счёт", "Дата", "Клиент", "Позиций", "Сумма", "Файл", "Оплачен"], right=99)
    last = xl.rows(ws, 5, [(n, d, c, k, s, f.name, "") for n, d, c, k, s, f in done], (None, xl.DATE, None, xl.INT, '#,##0.00 "₽"', None, None))
    for r, x in enumerate(done, 5):
        c = ws.cell(r, 6)
        c.hyperlink = f"{x[5].parent.name}/{x[5].name}"
        c.font = Font(name="Calibri", color="1F5FBF", underline="single")
    for i, v in enumerate(("Всего", "", "", f"=SUM(D5:D{last})", f"=SUM(E5:E{last})"), 1):
        c = ws.cell(last + 1, i, v)
        c.font = Font(name="Calibri", bold=True)
        c.number_format = (xl.INT, '#,##0.00 "₽"')[i == 5]
    dv = DataValidation(type="list", formula1='"да,нет"', allow_blank=True)
    ws.add_data_validation(dv)
    dv.add(f"G5:G{last}")
    ws.conditional_formatting.add(f"A5:G{last}", FormulaRule(formula=['$G5="да"'], fill=xl.fill("DDF3E4")))
    xl.widths(ws, 8, 13, 28, 11, 17, 44, 11)
    xl.freeze(ws, "A5", last, 7, top=4)
    wb.save(path)


def to_pdf(folder):
    """Exports all invoices to PDF with Excel itself."""
    ps = ("$x=New-Object -ComObject Excel.Application;$x.DisplayAlerts=$false;try{Get-ChildItem -LiteralPath '%s' -Filter *.xlsx|ForEach-Object{"
          "$w=$x.Workbooks.Open($_.FullName,0,$true);$w.ExportAsFixedFormat(0,[IO.Path]::ChangeExtension($_.FullName,'.pdf'));$w.Close($false)}}finally{$x.Quit()}") % str(folder.resolve()).replace("'", "''")
    subprocess.run(["powershell", "-NoProfile", "-Command", ps], check=True)
    return len(list(folder.glob("*.pdf")))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("file", nargs="?", default="orders.xlsx")
    ap.add_argument("--pdf", action="store_true")
    a = ap.parse_args()
    out = Path(a.file).resolve().parent / "Счета"
    out.mkdir(exist_ok=True)
    done = []
    for n, lines in read_orders(a.file).items():
        client = re.sub(r'[\\/:*?"<>|«».]', "", lines[0][2]).strip()
        path = out / f"Счёт {n:03d} {client}.xlsx"
        done.append((n, lines[0][1].date(), lines[0][2], len(lines), invoice(n, lines, path), path))
    register(done, out.parent / "Реестр счетов.xlsx")
    total = f"{sum(d[4] for d in done):,.2f}".replace(",", " ").replace(".", ",")
    print(f"создано счетов: {len(done)}, на сумму {total} руб.")
    if a.pdf:
        print(f"сохранено в PDF: {to_pdf(out)}")
    print("готово -> Счета\\, Реестр счетов.xlsx")


if __name__ == "__main__":
    main()
