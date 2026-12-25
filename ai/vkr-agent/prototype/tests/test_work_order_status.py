"""Смена статуса заказ-наряда в заглушке 1С: «Выполнен» = проведение (списание запчастей, долг клиента)."""

import copy
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ["ONEC_BACKEND"] = "stub"  # тесты не обращаются к настоящей 1С
os.environ.setdefault("FAKE_1C_CREATED", str(Path(tempfile.gettempdir()) / "fake_1c_tests_absent.json"))

import fake_1c  # noqa: E402
import reports as rp  # noqa: E402

DEBTS = """ВЫБРАТЬ В.ЗаказНаряд.Номер КАК Номер, В.СуммаОстаток КАК Долг
ИЗ РегистрНакопления.ВзаиморасчетыСКлиентами.Остатки КАК В"""
STOCK = """ВЫБРАТЬ О.Запчасть.Наименование КАК Запчасть, О.КоличествоОстаток КАК Остаток
ИЗ РегистрНакопления.ОстаткиЗапчастей.Остатки КАК О"""


class WorkOrderStatusTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.saved = (fake_1c.CREATED_PATH, copy.deepcopy(fake_1c.PARTS), copy.deepcopy(fake_1c.WORK_ORDERS),
                      list(fake_1c.STATUS_CHANGES))
        fake_1c.CREATED_PATH = Path(self.tmp.name) / "created.json"

    def tearDown(self):
        path, parts, orders, changes = self.saved
        fake_1c.CREATED_PATH = path
        fake_1c.PARTS[:] = parts
        fake_1c.WORK_ORDERS[:] = orders
        fake_1c.STATUS_CHANGES[:] = changes
        self.tmp.cleanup()

    def order(self, number):
        return next(o for o in fake_1c.WORK_ORDERS if o["номер"] == f"{int(number):011d}")

    def stock(self, name):
        return next(p["остаток"] for p in fake_1c.PARTS if p["наименование"] == name)

    def test_status_words(self):
        self.assertEqual(fake_1c.status_name("в работу"), "В работе")
        self.assertEqual(fake_1c.status_name("Закрыт"), "Выполнен")
        self.assertEqual(fake_1c.status_name("выполнен"), "Выполнен")
        self.assertEqual(fake_1c.status_name("открыт"), "Открыт")
        self.assertIsNone(fake_1c.status_name("отменён"))

    def test_take_to_work_and_back(self):
        result = fake_1c.set_work_order_status("41", "в работу")["изменён_статус"]
        self.assertEqual((result["было"], result["стало"], result["проведён"]), ("Открыт", "В работе", False))
        self.assertEqual(self.order(41)["долг"], 0)
        self.assertEqual(fake_1c.set_work_order_status("41", "Открыт")["изменён_статус"]["стало"], "Открыт")

    def test_refusals(self):
        self.assertIn("не найден", fake_1c.set_work_order_status("999", "В работе")["ошибка"])
        self.assertIn("Неизвестный статус", fake_1c.set_work_order_status("41", "отменён")["ошибка"])
        self.assertIn("уже в статусе", fake_1c.set_work_order_status("42", "В работе")["ошибка"])
        done = fake_1c.set_work_order_status("5", "В работе")
        self.assertIn("проведён", done["ошибка"])
        self.assertEqual(self.order(5)["статус"], "Выполнен")

    def test_work_order_requires_master(self):
        before = len(fake_1c.WORK_ORDERS)
        refused = fake_1c.create_work_order("Иванов", "А123ВС71", ["Компьютерная диагностика"])
        self.assertIn("обязательные реквизиты: Мастер", refused["ошибка"])
        self.assertIn("Сидоров Андрей Николаевич", refused["мастера"])
        self.assertEqual(len(fake_1c.WORK_ORDERS), before)
        created = fake_1c.create_work_order("Иванов", "А123ВС71", ["Компьютерная диагностика"], master="Сидоров")
        self.assertEqual(created["создан_заказ_наряд"]["мастер"], "Сидоров Андрей Николаевич")

    def test_dry_run_changes_nothing(self):
        check = fake_1c.set_work_order_status("42", "Выполнен", dry_run=True)
        self.assertEqual(check["проверка"], "пройдена")
        self.assertTrue(check["проведение"])
        self.assertEqual(self.order(42)["статус"], "В работе")
        self.assertFalse(fake_1c.CREATED_PATH.exists())

    def test_close_posts_debt_and_writes_off_parts(self):
        created = fake_1c.create_work_order("Смирнов", services=["Замена передних тормозных колодок"],
                                            parts=[{"part": "Колодки тормозные передние", "quantity": 1}], master="Климов")
        number = created["создан_заказ_наряд"]["номер"]
        before = self.stock("Колодки тормозные передние")
        result = fake_1c.set_work_order_status(number, "Выполнен")["изменён_статус"]
        self.assertTrue(result["проведён"])
        self.assertEqual(result["долг_по_заказ_наряду"], created["создан_заказ_наряд"]["сумма_документа"])
        self.assertEqual(result["остатки_после"]["Колодки тормозные передние"], before - 1)
        self.assertIn("проведён", fake_1c.set_work_order_status(number, "Открыт")["ошибка"])

    def test_shortage_blocks_posting(self):
        created = fake_1c.create_work_order("Смирнов", parts=[{"part": "Помпа водяная", "quantity": 5}], master="Сидоров")
        number = created["создан_заказ_наряд"]["номер"]
        result = fake_1c.set_work_order_status(number, "Выполнен")
        self.assertIn("Не хватает запчасти «Помпа водяная»", result["ошибка"])
        self.assertEqual(self.order(number)["статус"], "Открыт")
        self.assertEqual(self.stock("Помпа водяная"), 1)

    def test_persistence_and_reload_is_idempotent(self):
        fake_1c.set_work_order_status("42", "Выполнен")
        _, _, orders, changes = self.saved
        fake_1c.WORK_ORDERS[:] = copy.deepcopy(orders)
        fake_1c.STATUS_CHANGES[:] = list(changes)
        fake_1c._load_created()
        fake_1c._load_created()
        self.assertEqual(self.order(42)["статус"], "Выполнен")
        self.assertEqual(self.order(42)["долг"], 2000)
        self.assertEqual(len(fake_1c.STATUS_CHANGES), len(changes) + 1)

    def test_demo_db_reflects_posting(self):
        db = rp.DemoDatabase()
        self.assertNotIn("00000000042", dict(db.run(DEBTS)["строки"]))
        created = fake_1c.create_work_order("Кузнецова", services=["Замена передних тормозных колодок"],
                                            parts=[{"part": "Колодки тормозные передние", "quantity": 2}], master="Климов")
        number = created["создан_заказ_наряд"]["номер"]
        fake_1c.set_work_order_status("42", "Выполнен")
        fake_1c.set_work_order_status(number, "Выполнен")
        debts = dict(db.run(DEBTS)["строки"])
        self.assertEqual(debts["00000000042"], 2000)
        self.assertEqual(debts[number], created["создан_заказ_наряд"]["сумма_документа"])
        stock = dict(db.run(STOCK)["строки"])
        self.assertEqual(stock, {p["наименование"]: p["остаток"] for p in fake_1c.PARTS if p["остаток"]})


if __name__ == "__main__":
    unittest.main()
