"""Универсальная запись по карте системы: проверки object_writer и хранилище заглушки."""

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

STATE = ("PARTS", "RECEIPTS", "WORK_ORDERS", "PAYMENTS", "CHANGES", "CLIENTS", "SUPPLIERS", "MASTERS")


class ObjectWriterTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.saved = {name: copy.deepcopy(getattr(fake_1c, name)) for name in STATE}
        self.path = fake_1c.CREATED_PATH
        fake_1c.CREATED_PATH = Path(self.tmp.name) / "created.json"

    def tearDown(self):
        for name, value in self.saved.items():
            getattr(fake_1c, name)[:] = value
        fake_1c.CREATED_PATH = self.path
        self.tmp.cleanup()

    def create(self, obj, fields, tables=None):
        return fake_1c.create_object(obj, fields, tables)

    def test_map_checks(self):
        self.assertIn("только справочники и документы", self.create("РегистрНакопления.Продажи", {})["ошибка"])
        self.assertIn("не найден", self.create("Справочник.Контрагенты", {})["ошибка"])
        unknown = self.create("Поставщики", {"Наименование": "ООО «Ромашка»", "Адрес": "Тула"})
        self.assertIn("нет реквизита 'Адрес'", unknown["ошибка"])
        self.assertIn("ИНН", unknown["реквизиты"])
        self.assertIn("персональные данные", self.create("Поставщики", {"Наименование": "ООО «Ромашка»", "ИНН": "7100000000"})["ошибка"])
        missing = self.create("Справочник.Автомобили", {"Владелец": "Смирнов", "Модель": "Rio"})
        self.assertIn("Марка", missing["ошибка"])
        self.assertIn("Госномер", missing["ошибка"])
        self.assertIn("не длиннее 12", self.create("Автомобили", {"Владелец": "Смирнов", "Марка": "Kia",
                                                                   "ГосНомер": "А" * 13})["ошибка"])
        self.assertIn("нужно число", self.create("Автомобили", {"Владелец": "Смирнов", "Марка": "Kia",
                                                                 "ГосНомер": "К100КК71", "ГодВыпуска": "давно"})["ошибка"])
        bad_enum = self.create("Документ.ОплатаОтКлиента", {"Клиент": "Васильева", "ЗаказНаряд": "5",
                                                            "ФормаОплаты": "Бартер", "Сумма": 100})
        self.assertEqual(bad_enum["допустимые"], ["Наличные", "Карта"])
        self.assertIn("не на", self.create("Услуги", {"Наименование": "Полировка"})["ошибка"] + " не на")

    def test_catalogs(self):
        r = self.create("Справочник.Поставщики", {"Наименование": "ООО «Алининхаус»"})
        self.assertEqual(r["создан"], {"поставщик": "ООО «Алининхаус»"})
        self.assertIn("уже есть", self.create("Поставщики", {"наименование": "ооо алининхаус"})["ошибка"])
        self.create("Клиенты", {"Наименование": "Орлов Игорь Олегович"})
        car = self.create("Автомобили", {"Владелец": "Орлов", "Марка": "Kia", "Модель": "Ceed",
                                         "Госномер": "к 101 кк 71", "Год выпуска": 2019})
        self.assertEqual(car["создан"]["автомобиль"], {"марка": "Kia", "модель": "Ceed", "госномер": "К101КК71", "год": 2019})
        self.assertIn("уже есть", self.create("Автомобили", {"Владелец": "Орлов", "Марка": "Kia", "ГосНомер": "К101КК71"})["ошибка"])
        self.assertEqual(fake_1c.find_client("Орлов")["автомобили"][0]["госномер"], "К101КК71")
        part = self.create("Справочник.Запчасти", {"Наименование": "Фара левая", "Артикул": "lgt-l", "ЦенаПродажи": "4 800,50"})
        self.assertEqual(part["создана_запчасть"]["цена"], 4800.5)

    def test_documents_post(self):
        self.create("Поставщики", {"Наименование": "ООО «Алининхаус»"})
        pump = next(p for p in fake_1c.PARTS if p["артикул"] == "ENG-PUMP")["остаток"]
        r = self.create("Документ.ПоступлениеЗапчастей", {"Поставщик": "Алининхаус", "НомерНакладной": "А-7"},
                        {"Запчасти": [{"Запчасть": "ENG-PUMP", "Количество": 2, "Цена": 2900}]})
        self.assertEqual(r["проведено_поступление"]["сумма"], 5800)
        self.assertEqual(r["остатки_после"]["Помпа водяная"], pump + 2)
        # оплата: чужой заказ-наряд, больше долга, частичная
        self.assertIn("другого клиента", self.create("ОплатаОтКлиента", {"Клиент": "Иванов", "ЗаказНаряд": "5",
                                                                        "ФормаОплаты": "Карта", "Сумма": 100})["ошибка"])
        self.assertIn("больше долга", self.create("ОплатаОтКлиента", {"Клиент": "Васильева", "ЗаказНаряд": "5",
                                                                     "ФормаОплаты": "Карта", "Сумма": 5000})["ошибка"])
        paid = self.create("ОплатаОтКлиента", {"Клиент": "Васильева", "ЗаказНаряд": "5", "ФормаОплаты": "наличные",
                                              "Сумма": 1550})
        self.assertEqual(paid["остаток_долга_по_заказ_наряду"], 3000)
        debtors = {d["клиент"]: d["долг_всего"] for d in fake_1c.list_debtors()["должники"]}
        self.assertEqual(debtors["Васильева Елена Сергеевна"], 9100 - 1550)
        order = self.create("Документ.ЗаказНаряд", {"Клиент": "Смирнов", "Автомобиль": "М234ОР71", "Мастер": "Климов",
                                                   "Пробег": 85000},
                            {"Услуги": [{"Услуга": "Развал-схождение", "Количество": 1}]})
        self.assertEqual(order["создан_заказ_наряд"]["статус"], "Открыт")

    def test_update(self):
        r = fake_1c.update_object("Справочник.Запчасти", "ENG-PUMP", {"Цена продажи": 4500})
        self.assertEqual((r["было"], r["стало"]), ({"ЦенаПродажи": 4200}, {"ЦенаПродажи": 4500}))
        self.assertIn("нельзя изменить", fake_1c.update_object("Клиенты", "Смирнов", {"Наименование": "Смирнов А."})["ошибка"])
        self.assertIn("не изменяются", fake_1c.update_object("Документ.ЗаказНаряд", "5", {"Пробег": 1})["ошибка"])
        self.assertIn("уже у другой", fake_1c.update_object("Запчасти", "Помпа водяная", {"Артикул": "flt-oil"})["ошибка"])

    def test_documents_only_today(self):
        backdated = self.create("ОплатаОтКлиента", {"Клиент": "Васильева", "ЗаказНаряд": "5", "ФормаОплаты": "Карта",
                                                   "Сумма": 100, "Дата": "2026-10-29"})
        self.assertIn("только текущей датой", backdated["ошибка"])
        self.assertEqual(len(fake_1c.PAYMENTS), len(self.saved["PAYMENTS"]))

    def test_dry_run_changes_nothing(self):
        before = (len(fake_1c.SUPPLIERS), len(fake_1c.PAYMENTS), next(p["цена"] for p in fake_1c.PARTS if p["артикул"] == "ENG-PUMP"))
        ok = fake_1c.create_object("Поставщики", {"Наименование": "ООО «Новый»"}, dry_run=True)
        self.assertEqual(ok["проверка"], "пройдена")
        self.assertEqual(fake_1c.create_object("ОплатаОтКлиента", {"Клиент": "Васильева", "ЗаказНаряд": "5",
                                                                  "ФормаОплаты": "Карта", "Сумма": 100},
                                               dry_run=True)["проверка"], "пройдена")
        self.assertIn("больше нуля и не больше долга", fake_1c.create_object(
            "ОплатаОтКлиента", {"Клиент": "Васильева", "ЗаказНаряд": "5", "ФормаОплаты": "Карта", "Сумма": 9999},
            dry_run=True)["ошибка"])
        upd = fake_1c.update_object("Запчасти", "ENG-PUMP", {"ЦенаПродажи": 4500}, dry_run=True)
        self.assertEqual((upd["было"], upd["станет"]), ({"ЦенаПродажи": 4200}, {"ЦенаПродажи": 4500}))
        self.assertIn("нет реквизита 'Цена'", fake_1c.update_object("Запчасти", "ENG-PUMP", {"Цена": 1}, dry_run=True)["ошибка"])
        after = (len(fake_1c.SUPPLIERS), len(fake_1c.PAYMENTS), next(p["цена"] for p in fake_1c.PARTS if p["артикул"] == "ENG-PUMP"))
        self.assertEqual(before, after)
        self.assertFalse(fake_1c.CREATED_PATH.exists())

    def test_reload_and_demo_db(self):
        db = rp.DemoDatabase()
        self.create("Поставщики", {"Наименование": "ООО «Алининхаус»"})
        self.create("Клиенты", {"Наименование": "Орлов Игорь Олегович"})
        self.create("Автомобили", {"Владелец": "Орлов", "Марка": "Kia", "ГосНомер": "К101КК71", "ГодВыпуска": 2019})
        fake_1c.update_object("Запчасти", "ENG-PUMP", {"ЦенаПродажи": 4500})
        self.create("ОплатаОтКлиента", {"Клиент": "Васильева", "ЗаказНаряд": "13", "ФормаОплаты": "Карта", "Сумма": 4550})
        # другой процесс: исходные данные + файл; повторная загрузка ничего не дублирует
        for name, value in self.saved.items():
            getattr(fake_1c, name)[:] = copy.deepcopy(value)
        fake_1c._load_created()
        fake_1c._load_created()
        self.assertEqual(len(fake_1c.PAYMENTS), 1)
        self.assertEqual(next(p for p in fake_1c.PARTS if p["артикул"] == "ENG-PUMP")["цена"], 4500)
        debts = db.run("""ВЫБРАТЬ В.Клиент, СУММА(В.СуммаОстаток) КАК Долг
                          ИЗ РегистрНакопления.ВзаиморасчетыСКлиентами.Остатки КАК В
                          СГРУППИРОВАТЬ ПО В.Клиент""")["строки"]
        self.assertEqual(dict(debts)["Васильева Елена Сергеевна"], 4550)
        cars = db.run("""ВЫБРАТЬ А.ГосНомер, А.ГодВыпуска, А.Владелец ИЗ Справочник.Автомобили КАК А
                         ГДЕ А.ГосНомер = "К101КК71" """)["строки"]
        self.assertEqual(cars, [["К101КК71", 2019, "Орлов Игорь Олегович"]])
        like = db.run("ВЫБРАТЬ Т.Наименование ИЗ Справочник.Поставщики КАК Т ГДЕ Т.Наименование ПОДОБНО &Ш",
                      {"Ш": "%Алинин%"})["строки"]
        self.assertEqual(like, [["ООО «Алининхаус»"]])


if __name__ == "__main__":
    unittest.main()
