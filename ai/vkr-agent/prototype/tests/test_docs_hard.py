"""Разведчик и исполнитель документов на трудном наборе (make_docs_hard): пустая строка внутри таблицы,
защита от записи поверх данных, двухстрочная шапка, шапка ниже 10-й строки, «умная таблица», скрытый лист,
нестандартные имена столбцов с ПД, поля Word в надписи, вложенной таблице, колонтитуле, MERGEFIELD
и элементе управления содержимым."""

import copy
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import docx  # noqa: E402
import openpyxl  # noqa: E402

import docs_scout as ds  # noqa: E402
import make_docs_hard  # noqa: E402
import map_format as mf  # noqa: E402

ORDERS = "Заказы ноябрь.xlsx/Заказы"
STOCK = "Склад.xlsx/Остатки"
PRICE2 = "Прайс с двухстрочной шапкой.xlsx/Прайс"
CLIENTS = "Клиенты на ТО.xlsx/Список"
CONTRACT = "Шаблон договора.docx"


class HardSetTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        cls.folder = make_docs_hard.make(Path(cls._tmp.name) / "docs")
        cls.data = ds.scan_folder(cls.folder)
        cls.objects = cls.data["объекты"]

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def field(self, obj: str, name: str) -> dict:
        return next(f for f in self.objects[obj]["поля"] if f["имя"] == name)

    def test_map_valid(self):
        self.assertEqual(mf.validate(self.data), [])

    def test_rows_after_empty_row(self):
        obj = self.objects[ORDERS]
        self.assertEqual(obj["строк"], 10)
        rows = ds.read_sheet(self.folder, obj, {}, ["Номер заказа"])["строки"]
        self.assertEqual([r["Номер заказа"] for r in rows], list(range(1101, 1111)))

    def test_second_table_below_is_not_continuation(self):
        obj = self.objects[STOCK]
        self.assertEqual((obj["строка_заголовков"], obj["строк"]), (3, 7))
        self.assertEqual(obj["таблица_excel"], {"имя": "ТаблицаОстатки", "диапазон": "B3:E10"})

    def test_append_after_empty_row_does_not_overwrite(self):
        obj = copy.deepcopy(self.objects[ORDERS])  # столбец с ПД агент не заполняет: в проверке его нет
        obj["поля"] = [f for f in obj["поля"] if not f["пд"]]
        new = [{"Номер заказа": 1111 + i, "Дата": "2026-11-21", "Клиент": "Тест", "Сумма, руб.": 1,
                "Оплачен": True} for i in range(2)]
        res = ds.append_rows(self.folder, obj, {"строки": new})
        ws = openpyxl.load_workbook(self.folder / res["создан_файл"])["Заказы"]
        numbers = [ws[f"A{n}"].value for n in range(2, 15)]
        self.assertEqual(numbers, [*range(1101, 1107), None, *range(1107, 1113)])

    def test_append_refuses_to_write_over_data(self):
        obj = self.objects[STOCK]
        one = ds.append_rows(self.folder, obj, {"строки": [{"Код": "S-008", "Запчасть": "Лампа H4", "Количество": 3,
                                                            "Ячейка": "C-04"}]})
        wb = openpyxl.load_workbook(self.folder / one["создан_файл"])
        self.assertEqual(wb["Остатки"]["B11"].value, "S-008")
        self.assertEqual(wb["Остатки"].tables["ТаблицаОстатки"].ref, "B3:E11")
        rows = [{"Код": f"S-1{i}", "Запчасть": "x", "Количество": 1, "Ячейка": "x"} for i in range(4)]
        with self.assertRaisesRegex(ds.DocsError, "заняты строки 13, 14"):
            ds.append_rows(self.folder, obj, {"строки": rows})

    def test_update_row_after_empty_row(self):
        res = ds.update_row(self.folder, self.objects[ORDERS], {"Номер заказа": 1108, "Сумма, руб.": 16000})
        ws = openpyxl.load_workbook(self.folder / res["создан_файл"])["Заказы"]
        self.assertEqual((ws["A10"].value, ws["E10"].value), (1108, 16000))

    def test_two_row_header(self):
        obj = self.objects[PRICE2]
        self.assertEqual([f["имя"] for f in obj["поля"]],
                         ["Артикул", "Наименование", "Цена, руб. закупка", "Цена, руб. продажа", "Остаток"])
        self.assertEqual((obj["строка_заголовков"], obj["строк"], obj.get("ключ")), (2, 6, "Артикул"))

    def test_header_below_row_10_and_pd_names(self):
        obj = self.objects[CLIENTS]
        self.assertEqual(obj["строка_заголовков"], 12)
        pd = {f["имя"] for f in obj["поля"] if f["пд"]}
        self.assertEqual(pd, {"Моб. тел", "Эл. почта", "Дата рожд.", "Адрес", "Паспорт", "СНИЛС"})
        self.assertTrue(self.field(ORDERS, "Тел.")["пд"])

    def test_pd_names_no_false_positives(self):
        for name in ("Автомобиль", "Отель", "Мотор", "Телега", "Номер заказа", "Дата визита"):
            self.assertFalse(mf.is_pd(name), name)

    def test_hidden_sheet_marked(self):
        self.assertTrue(self.objects["Заказы ноябрь.xlsx/Служебный"].get("скрытый"))
        self.assertNotIn("скрытый", self.objects[ORDERS])

    def test_word_fields_everywhere(self):
        obj = self.objects[CONTRACT]
        names = {f["имя"]: f for f in obj["поля"]}
        for name in ("номер_договора", "дата_договора", "город", "гарантия_мес", "телефон_клиента"):
            self.assertIn(name, names)
        self.assertEqual(names["Пробег"]["вид_поля"], "слияние")
        self.assertEqual(names["Срок ремонта"]["вид_поля"], "элемент управления")
        self.assertTrue(names["телефон_клиента"]["пд"])

    def test_fill_all_field_kinds(self):
        obj = self.objects[CONTRACT]
        values = {f["имя"]: f"<{f['имя']}>" for f in obj["поля"] if not f["пд"]}
        values["Таблица 1"] = [{"работа": "Замена масла", "часы": 0.5, "стоимость": 1100}]
        with self.assertRaisesRegex(ds.DocsError, "персональными"):
            ds.fill_template(self.folder, obj, {**values, "телефон_клиента": "1"})
        res = ds.fill_template(self.folder, obj, {**values, "телефон_клиента": "<тел>"}, allow_pd=True)
        document = docx.Document(self.folder / res["создан_файл"])
        xml = "".join(root.xml for root in ds._roots(document))
        self.assertNotIn("{{", xml)
        self.assertNotIn("MERGEFIELD", xml)
        self.assertNotIn("showingPlcHdr", xml)
        for value in [*values.values(), "<тел>"]:
            if isinstance(value, str):
                self.assertIn(value.replace("<", "&lt;").replace(">", "&gt;"), xml)
        self.assertIn("Замена масла", xml)


if __name__ == "__main__":
    unittest.main()
