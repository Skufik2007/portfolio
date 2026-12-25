"""Демо-файлы рабочей папки документов: прайс поставщика и список клиентов (Excel), шаблон акта
и регламент (Word). Данные вымышленные, по образцу заглушки 1С. Ими пользуются тесты и демонстрация.

Запуск: python prototype/make_docs_demo.py [папка]   (по умолчанию prototype/data/docs)
"""

import sys
from datetime import date
from pathlib import Path

import docx
import openpyxl
from docx.enum.text import WD_ALIGN_PARAGRAPH
from openpyxl.styles import Font

import fake_1c

DEFAULT = Path(__file__).resolve().parent / "data" / "docs"


def price_list(path: Path) -> None:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Прайс"
    ws["A1"] = "Прайс-лист ООО «АвтоДеталь» на ноябрь 2026"
    ws["A1"].font = Font(bold=True, size=13)
    ws.append([])
    ws.append(["Артикул", "Наименование", "Цена, руб.", "Наличие, шт", "Срок поставки, дней", "Сумма за 10 шт"])
    for cell in ws[3]:
        cell.font = Font(bold=True)
    for i, p in enumerate(fake_1c.PARTS[:12]):
        cost = round(p["цена"] * (0.62 + 0.03 * (i % 4)) / 10) * 10  # закупка дешевле продажи
        row = ws.max_row + 1
        ws.append([p["артикул"], p["наименование"], cost, (i * 7) % 25, 1 + i % 3, f"=C{row}*10"])
    ws.append(["FLT-AIR-MANN", "Фильтр воздушный Mann C 2433/2", 690, 12, 2, f"=C{ws.max_row + 1}*10"])
    for col, width in zip("ABCDEF", (16, 40, 12, 13, 20, 16)):
        ws.column_dimensions[col].width = width
    info = wb.create_sheet("Условия")
    info["A1"] = "Минимальная сумма заказа 5000 руб. Доставка по Туле бесплатно."
    wb.save(path)


def clients(path: Path) -> None:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Обзвон"
    ws.append(["Клиент", "Телефон", "Автомобиль", "Последний визит", "Повод"])
    for cell in ws[1]:
        cell.font = Font(bold=True)
    for n, c in enumerate(fake_1c.CLIENTS[:5]):
        car = c["автомобили"][0]
        ws.append([c["наименование"], f"8-900-000-00-0{n}", f"{car['марка']} {car['модель']}",
                   date(2026, 5 + n, 10), "Плановое ТО"])
    for col, width in zip("ABCDE", (32, 18, 22, 16, 16)):
        ws.column_dimensions[col].width = width
    wb.save(path)


def act_template(path: Path) -> None:
    d = docx.Document()
    d.add_heading("Акт выполненных работ № {{номер}}", level=1)
    d.add_paragraph("от {{дата}}")
    d.add_paragraph("Исполнитель: ООО «Автосервис», г. Тула")
    d.add_paragraph("Заказчик: {{клиент}}")
    d.add_paragraph("Автомобиль: {{автомобиль}}")
    t = d.add_table(rows=2, cols=4)
    t.style = "Table Grid"
    for cell, text in zip(t.rows[0].cells, ("Наименование", "Кол-во", "Цена, руб.", "Сумма, руб.")):
        cell.text = text
    for cell, text in zip(t.rows[1].cells, ("{{наименование}}", "{{количество}}", "{{цена}}", "{{сумма}}")):
        cell.text = text
    total = d.add_paragraph("Итого: {{итого}} руб.")
    total.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    d.add_paragraph("Работы выполнены полностью и в срок. Заказчик претензий не имеет.")
    d.add_paragraph("Мастер: {{мастер}}  ____________        Заказчик: ____________")
    d.save(path)


def regulation(path: Path) -> None:
    d = docx.Document()
    d.add_heading("Регламент приёмки автомобиля в ремонт", level=1)
    d.add_heading("1. Осмотр", level=2)
    d.add_paragraph("Мастер-приёмщик осматривает автомобиль при клиенте, фиксирует пробег, уровень топлива "
                    "и видимые повреждения кузова в листе осмотра.")
    d.add_heading("2. Заказ-наряд", level=2)
    d.add_paragraph("Заказ-наряд оформляется в 1С в статусе «Открыт». Работы начинаются только после "
                    "согласования стоимости с клиентом, после этого заказ-наряд переводится в статус «В работе».")
    d.add_heading("3. Выдача автомобиля", level=2)
    d.add_paragraph("При выдаче заказ-наряд закрывается (статус «Выполнен»), клиент подписывает акт "
                    "выполненных работ. Оплата принимается наличными или картой.")
    d.add_heading("4. Контакты", level=2)
    d.add_paragraph("Старший мастер: телефон +7 (4872) 55-12-34, почта master@autoservice.example")
    d.save(path)


def make(folder: Path = DEFAULT) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    price_list(folder / "Прайс поставщика АвтоДеталь.xlsx")
    clients(folder / "Клиенты для обзвона.xlsx")
    act_template(folder / "Шаблон акта выполненных работ.docx")
    regulation(folder / "Регламент приёмки автомобиля.docx")
    return folder


if __name__ == "__main__":
    print(make(Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT))
