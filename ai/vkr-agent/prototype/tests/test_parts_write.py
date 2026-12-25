"""Запись в заглушку 1С: новая запчасть и поступление запчастей, отражение в демо-базе."""

import copy
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
# тесты идут на исходных данных заглушки: созданное агентом в prototype/data не подгружается
os.environ["ONEC_BACKEND"] = "stub"  # тесты не обращаются к настоящей 1С
os.environ.setdefault("FAKE_1C_CREATED", str(Path(tempfile.gettempdir()) / "fake_1c_tests_absent.json"))

import fake_1c  # noqa: E402
import reports as rp  # noqa: E402

STOCK = """ВЫБРАТЬ О.Запчасть.Наименование КАК Запчасть, О.КоличествоОстаток КАК Остаток
ИЗ РегистрНакопления.ОстаткиЗапчастей.Остатки КАК О"""


class PartsWriteTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.saved = (fake_1c.CREATED_PATH, copy.deepcopy(fake_1c.PARTS), list(fake_1c.RECEIPTS),
                      list(fake_1c.WORK_ORDERS))
        fake_1c.CREATED_PATH = Path(self.tmp.name) / "created.json"

    def tearDown(self):
        path, parts, receipts, orders = self.saved
        fake_1c.CREATED_PATH = path
        fake_1c.PARTS[:] = parts
        fake_1c.RECEIPTS[:] = receipts
        fake_1c.WORK_ORDERS[:] = orders
        self.tmp.cleanup()

    def stock(self, name):
        return next(p["остаток"] for p in fake_1c.PARTS if p["наименование"] == name)

    def test_create_part_checks(self):
        self.assertIn("ошибка", fake_1c.create_part("", "X-1", 100))
        self.assertIn("ошибка", fake_1c.create_part("Щётка стеклоочистителя", "WIP-1", 0))
        dup = fake_1c.create_part("Фильтр масляный", "NEW-ART", 500)
        self.assertEqual(dup["найдено"], ["Фильтр масляный"])
        self.assertIn("ошибка", fake_1c.create_part("Совсем новая", "flt-oil", 500))  # артикул без учёта регистра
        ok = fake_1c.create_part("Щётка стеклоочистителя 600 мм", "wip-600", 650.0)
        self.assertEqual(ok["создана_запчасть"]["артикул"], "WIP-600")
        self.assertEqual(ok["создана_запчасть"]["цена"], 650)
        self.assertEqual(self.stock("Щётка стеклоочистителя 600 мм"), 0)

    def test_receipt_checks_and_posting(self):
        line = {"part": "BRK-PAD-F", "quantity": 5, "cost": 1700}
        self.assertIn("ошибка", fake_1c.create_parts_receipt("Неизвестный", [line]))
        self.assertIn("ошибка", fake_1c.create_parts_receipt("Автодеталь", []))
        self.assertIn("ошибка", fake_1c.create_parts_receipt("Автодеталь", [{**line, "quantity": 0}]))
        self.assertIn("ошибка", fake_1c.create_parts_receipt("Автодеталь", [{**line, "cost": -1}]))
        before = self.stock("Колодки тормозные передние")
        result = fake_1c.create_parts_receipt("Автодеталь", [line, {"part": "Лампа H7", "quantity": 2, "cost": 199.5}],
                                              "АТ-1122")
        receipt = result["проведено_поступление"]
        self.assertEqual(receipt["номер"], "00000000002")
        self.assertEqual(receipt["поставщик"], "ООО «Автодеталь-Тула»")
        self.assertEqual(receipt["сумма"], 5 * 1700 + 399)
        self.assertEqual(result["остатки_после"]["Колодки тормозные передние"], before + 5)

    def test_persistence_and_reload_is_idempotent(self):
        fake_1c.create_part("Щётка стеклоочистителя 600 мм", "WIP-600", 650)
        fake_1c.create_parts_receipt("МоторСнаб", [{"part": "WIP-600", "quantity": 4, "cost": 400}])
        # другой процесс: исходные данные + файл
        path, parts, receipts, _ = self.saved
        fake_1c.PARTS[:] = copy.deepcopy(parts)
        fake_1c.RECEIPTS[:] = list(receipts)
        fake_1c._load_created()
        fake_1c._load_created()
        self.assertEqual(self.stock("Щётка стеклоочистителя 600 мм"), 4)
        self.assertEqual(len(fake_1c.RECEIPTS), len(receipts) + 1)

    def test_demo_db_reflects_writes(self):
        db = rp.DemoDatabase()
        before = dict(db.run(STOCK)["строки"])
        fake_1c.create_part("Щётка стеклоочистителя 600 мм", "WIP-600", 650)
        fake_1c.create_parts_receipt("МоторСнаб", [{"part": "WIP-600", "quantity": 4, "cost": 400},
                                                   {"part": "Помпа водяная", "quantity": 3, "cost": 2900}])
        after = dict(db.run(STOCK)["строки"])
        self.assertEqual(after["Щётка стеклоочистителя 600 мм"], 4)
        self.assertEqual(after["Помпа водяная"], before["Помпа водяная"] + 3)
        self.assertEqual(after, {p["наименование"]: p["остаток"] for p in fake_1c.PARTS if p["остаток"]})
        docs = db.run("""ВЫБРАТЬ П.Номер, П.Поставщик, П.СуммаДокумента ИЗ Документ.ПоступлениеЗапчастей КАК П
                         УПОРЯДОЧИТЬ ПО П.Номер""")["строки"]
        self.assertEqual(docs[-1], ["00000000002", "ООО «МоторСнаб»", 4 * 400 + 3 * 2900])


if __name__ == "__main__":
    unittest.main()
