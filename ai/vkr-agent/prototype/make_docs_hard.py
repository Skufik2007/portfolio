"""Трудный набор рабочей папки документов для оценки разведчика docs_scout по эталону.

Файлы повторяют типовые особенности настоящих офисных файлов, которых нет в аккуратной демо-папке:
пустая строка посреди таблицы, двухстрочная шапка с объединёнными ячейками, две таблицы на листе,
столбец без заголовка, «умная таблица» Excel, скрытый лист, пояснения над шапкой, числа текстом,
нестандартные имена столбцов с персональными данными, подпапка, файл .xlsm; в Word поле, разбитое
на фрагменты, поля в колонтитулах, надписи, вложенной таблице, поле слияния MERGEFIELD, элемент
управления содержимым, заголовки жирным текстом без стиля; повреждённый файл, старые форматы .xls и .doc,
файл блокировки Excel «~$» и папка «Результаты».

Данные вымышленные. Ожидаемая карта описана вручную в data/docs_etalon.json (набор «трудный»).

Запуск: python prototype/make_docs_hard.py папка
"""

import sys
from datetime import date
from pathlib import Path

import docx
import openpyxl
from docx.oxml import parse_xml
from openpyxl.styles import Font
from openpyxl.worksheet.table import Table, TableStyleInfo

W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
V = 'xmlns:v="urn:schemas-microsoft-com:vml"'
OLE = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + bytes(504)  # сигнатура старых форматов Office

ORDERS = [
    (1101, date(2026, 11, 2), "Ковалёв Игорь Петрович", "8 910 111-22-01", 5400, True, None),
    (1102, date(2026, 11, 3), "Сидорова Анна Викторовна", "8 910 111-22-02", 12800, True, "срочно"),
    (1103, date(2026, 11, 5), "Громов Олег Сергеевич", "8 910 111-22-03", 3100, False, None),
    (1104, date(2026, 11, 6), "Белова Ирина Андреевна", "8 910 111-22-04", 7650, True, None),
    (1105, date(2026, 11, 9), "Мельников Павел Юрьевич", "8 910 111-22-05", 2200, False, "перезвонить"),
    (1106, date(2026, 11, 10), "Орлова Дарья Ильинична", "8 910 111-22-06", 9900, True, None),
    # после пустой строки: вторая половина месяца
    (1107, date(2026, 11, 16), "Жуков Артём Денисович", "8 910 111-22-07", 4300, True, None),
    (1108, date(2026, 11, 17), "Фомина Елена Олеговна", "8 910 111-22-08", 15600, False, "ждёт запчасть"),
    (1109, date(2026, 11, 19), "Тарасов Николай Ильич", "8 910 111-22-09", 6100, True, None),
    (1110, date(2026, 11, 20), "Киселёва Ольга Петровна", "8 910 111-22-10", 3800, True, None),
]


def orders(path: Path) -> None:
    """Пустая строка посреди таблицы, столбец G без заголовка, скрытый служебный лист."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Заказы"
    ws.append(["Номер заказа", "Дата", "Клиент", "Тел.", "Сумма, руб.", "Оплачен"])
    for cell in ws[1]:
        cell.font = Font(bold=True)
    for n, row in enumerate(ORDERS):
        if n == 6:
            ws.append([])
        ws.append(list(row))
    hidden = wb.create_sheet("Служебный")
    hidden.append(["Параметр", "Значение"])
    for row in (["Ставка нормо-часа", 2200], ["Наценка на запчасти, %", 25], ["Скидка постоянным, %", 5]):
        hidden.append(row)
    hidden.sheet_state = "hidden"
    wb.save(path)


def price_two_rows(path: Path) -> None:
    """Шапка в две строки с объединёнными ячейками."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Прайс"
    ws["A1"], ws["B1"], ws["C1"], ws["E1"] = "Артикул", "Наименование", "Цена, руб.", "Остаток"
    ws["C2"], ws["D2"] = "закупка", "продажа"
    for rng in ("A1:A2", "B1:B2", "C1:D1", "E1:E2"):
        ws.merge_cells(rng)
    for row in (["P-100", "Свеча зажигания NGK", 280, 450, 40], ["P-101", "Ремень ГРМ Gates", 1900, 2900, 6],
                ["P-102", "Помпа Luzar", 1500, 2350, 4], ["P-103", "Термостат Wahler", 900, 1400, 9],
                ["P-104", "Датчик кислорода Bosch", 2600, 3900, 2], ["P-105", "Щётки стеклоочистителя", 500, 800, 15]):
        ws.append(row)
    wb.save(path)


def stock(path: Path) -> None:
    """Название над таблицей, «умная таблица» не с первого столбца, вторая таблица ниже на том же листе."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Остатки"
    ws["B1"] = "Остатки склада на 20.11.2026"
    ws["B1"].font = Font(bold=True, size=13)
    header = ["Код", "Запчасть", "Количество", "Ячейка"]
    for col, text in enumerate(header, start=2):
        ws.cell(row=3, column=col, value=text)
    items = [("S-001", "Масло 5W-40, 4 л", 12, "A-01"), ("S-002", "Фильтр масляный", 30, "A-02"),
             ("S-003", "Колодки передние", 8, "B-01"), ("S-004", "Антифриз G12, 5 л", 6, "B-02"),
             ("S-005", "Лампа H7", 25, "C-01"), ("S-006", "Свеча зажигания", 40, "C-02"),
             ("S-007", "Ремень генератора", 5, "C-03")]
    for r, item in enumerate(items, start=4):
        for c, value in enumerate(item, start=2):
            ws.cell(row=r, column=c, value=value)
    table = Table(displayName="ТаблицаОстатки", ref="B3:E10")
    table.tableStyleInfo = TableStyleInfo(name="TableStyleMedium2", showRowStripes=True)
    ws.add_table(table)
    for col, text in enumerate(["Мастер", "Смена", "Телефон"], start=2):
        ws.cell(row=13, column=col, value=text)
    for r, row in enumerate([("Лебедев Сергей", "1", "8 920 555-10-01"), ("Ершов Максим", "2", "8 920 555-10-02"),
                             ("Носов Денис", "1", "8 920 555-10-03")], start=14):
        for c, value in enumerate(row, start=2):
            ws.cell(row=r, column=c, value=value)
    wb.save(path)


def clients_to(path: Path) -> None:
    """Пояснения над шапкой (шапка в 12-й строке), нестандартные имена столбцов с ПД, пробег текстом."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Список"
    notes = ["Список клиентов для напоминания о плановом ТО", "Составлен: отдел приёмки",
             "Порядок работы со списком:", "1. Позвонить клиенту за неделю до срока ТО",
             "2. Записать результат звонка в журнал", "3. При отказе отметить причину",
             "4. Не передавать список третьим лицам", "Обновляется раз в месяц",
             "Ответственный: старший мастер", "Срок хранения: 1 год", "Версия формы: 3"]
    for n, text in enumerate(notes, start=1):
        ws.cell(row=n, column=1, value=text)
    ws.append(["ФИО", "Моб. тел", "Эл. почта", "Дата рожд.", "Адрес", "Паспорт", "СНИЛС", "Пробег, км", "Госномер"])
    rows = [("Зайцев Роман Олегович", "+7 915 200-31-01", "zaitsev.r@example.ru", date(1985, 3, 14),
             "г. Тула, ул. Ленина, д. 10, кв. 5", "7012 345678", "123-456-789 01", "45 000", "А123ВС71"),
            ("Комарова Вера Ивановна", "+7 915 200-31-02", "komarova.v@example.ru", date(1990, 7, 2),
             "г. Тула, пр. Мира, д. 3, кв. 41", "7015 112233", "234-567-890 12", "82 300", "К456МН71"),
            ("Пахомов Илья Андреевич", "+7 915 200-31-03", "pakhomov.i@example.ru", date(1978, 11, 28),
             "г. Щёкино, ул. Пушкина, д. 7", "7004 998877", "345-678-901 23", "120 500", "Е789ОР71"),
            ("Шилова Марина Сергеевна", "+7 915 200-31-04", "shilova.m@example.ru", date(1995, 1, 19),
             "г. Тула, ул. Металлистов, д. 22, кв. 8", "7019 445566", "456-789-012 34", "15 800", "М321ТХ71")]
    for row in rows:
        ws.append(list(row))
    wb.save(path)


def archive_price(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Прайс"
    ws.append(["Артикул", "Наименование", "Цена"])
    for row in (["A-2025-01", "Масло трансмиссионное 75W-90", 1100], ["A-2025-02", "Фильтр топливный дизельный", 1350],
                ["A-2025-03", "Жидкость ГУР, 1 л", 520]):
        ws.append(row)
    wb.save(path)


def discounts_xlsm(path: Path) -> None:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Скидки"
    ws.append(["Сумма от, руб.", "Скидка, %", "Пример для заказа 20000"])
    for r, (total, pct) in enumerate([(5000, 3), (15000, 5), (30000, 7)], start=2):
        ws.append([total, pct, f"=20000*(1-B{r}/100)"])
    wb.save(path)


def results_file(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    wb = openpyxl.Workbook()
    wb.active.append(["Отчёт", "Сумма"])
    wb.active.append(["Ноябрь", 100])
    wb.save(path)


# ---------------------------------------------------------------- Word

def _bold_heading(d, text: str) -> None:
    run = d.add_paragraph().add_run(text)
    run.bold = True


def contract(path: Path) -> None:
    d = docx.Document()
    d.add_heading("Договор на ремонт автомобиля № {{номер_договора}}", level=1)
    p = d.add_paragraph("Дата: ")
    for part in ("{{", "дата_договора", "}}"):  # так Word часто разбивает поле при правке
        p.add_run(part)
    _bold_heading(d, "1. Предмет договора")
    d.add_paragraph("Исполнитель выполняет ремонт автомобиля {{автомобиль}} заказчика {{клиент}}.")
    p = d.add_paragraph("Пробег при приёмке, км: ")
    p._p.append(parse_xml(f'<w:fldSimple {W} w:instr=" MERGEFIELD Пробег \\* MERGEFORMAT ">'
                          f'<w:r><w:t>«Пробег»</w:t></w:r></w:fldSimple>'))
    p = d.add_paragraph("Срок ремонта: ")
    p._p.append(parse_xml(f'<w:sdt {W}><w:sdtPr><w:alias w:val="Срок ремонта"/><w:tag w:val="срок_ремонта"/>'
                          f'<w:showingPlcHdr/></w:sdtPr><w:sdtContent><w:r><w:t>Введите срок</w:t></w:r>'
                          f'</w:sdtContent></w:sdt>'))
    _bold_heading(d, "2. Стоимость работ")
    t = d.add_table(rows=2, cols=3)
    t.style = "Table Grid"
    for cell, text in zip(t.rows[0].cells, ("Работа", "Нормо-часы", "Стоимость, руб.")):
        cell.text = text
    for cell, text in zip(t.rows[1].cells, ("{{работа}}", "{{часы}}", "{{стоимость}}")):
        cell.text = text
    p = d.add_paragraph()
    p.add_run()._r.append(parse_xml(
        f'<w:pict {W} {V}><v:shape style="width:220pt;height:36pt" type="#_x0000_t202"><v:textbox>'
        f'<w:txbxContent><w:p><w:r><w:t>Гарантия на работы: {{{{гарантия_мес}}}} мес.</w:t></w:r></w:p>'
        f'</w:txbxContent></v:textbox></v:shape></w:pict>'))
    _bold_heading(d, "3. Подписи сторон")
    sides = d.add_table(rows=1, cols=2)
    sides.cell(0, 0).text = "Исполнитель: ООО «Автосервис»"
    customer = sides.cell(0, 1)
    customer.text = "Заказчик"
    nested = customer.add_table(rows=1, cols=2)
    nested.cell(0, 0).text = "Телефон"
    nested.cell(0, 1).text = "{{телефон_клиента}}"
    section = d.sections[0]
    section.header.paragraphs[0].text = "ООО «Автосервис». Договор № {{номер_договора}}"
    section.footer.paragraphs[0].text = "г. {{город}}"
    d.save(path)


def instruction(path: Path) -> None:
    d = docx.Document()
    d.add_heading("Инструкция мастера-приёмщика", level=1)
    d.add_heading("Приём автомобиля", level=2)
    d.add_paragraph("Проверить документы и записать пробег. Диспетчер: 8 (4872) 77-11-22.")
    d.add_heading("Диагностика", level=2)
    d.add_paragraph("Диагностика выполняется до согласования стоимости.")
    t = d.add_table(rows=3, cols=2)
    t.style = "Table Grid"
    for row, (a, b) in zip(t.rows, [("Операция", "Норма, ч"), ("Компьютерная диагностика", "0,5"),
                                    ("Осмотр ходовой", "0,7")]):
        row.cells[0].text, row.cells[1].text = a, b
    d.add_heading("Выдача", level=2)
    d.add_heading("Проверка после ремонта", level=3)
    d.add_paragraph("Перед выдачей мастер проверяет автомобиль на ходу.")
    d.save(path)


def make(folder: Path) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    orders(folder / "Заказы ноябрь.xlsx")
    price_two_rows(folder / "Прайс с двухстрочной шапкой.xlsx")
    stock(folder / "Склад.xlsx")
    clients_to(folder / "Клиенты на ТО.xlsx")
    archive_price(folder / "Архив" / "2025" / "Прайс 2025.xlsx")
    discounts_xlsm(folder / "Расчёт скидок.xlsm")
    contract(folder / "Шаблон договора.docx")
    instruction(folder / "Инструкция мастера.docx")
    results_file(folder / "Результаты" / "Отчёт ноябрь.xlsx")
    (folder / "Сломанный отчёт.xlsx").write_bytes(b"PK\x03\x04" + b"\x00\x13 broken archive " * 20)
    (folder / "~$Заказы ноябрь.xlsx").write_bytes(b"\x06user  " + bytes(154))
    (folder / "Остатки 2019.xls").write_bytes(OLE)
    (folder / "Старый договор.doc").write_bytes(OLE)
    return folder


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit("Укажите папку: python prototype/make_docs_hard.py папка")
    print(make(Path(sys.argv[1])))
