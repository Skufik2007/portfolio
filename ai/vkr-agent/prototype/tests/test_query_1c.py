"""Проверка транслятора запросов 1С на демо-базе: ответы сверяются с заглушкой fake_1c.

Запуск: python -m unittest discover -s prototype/tests -v
"""

import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
# тесты идут на исходных данных заглушки: созданное агентом в prototype/data не подгружается
os.environ["ONEC_BACKEND"] = "stub"  # тесты не обращаются к настоящей 1С
os.environ.setdefault("FAKE_1C_CREATED", str(Path(tempfile.gettempdir()) / "fake_1c_tests_absent.json"))

import demo_db  # noqa: E402
import fake_1c  # noqa: E402
import query_1c  # noqa: E402
import system_map as sm  # noqa: E402


class QueryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        data = sm.load_map()
        cls.tables = demo_db.schema(data)
        cls.conn = demo_db.build(data)
        cls.pres = demo_db.presentations(cls.conn, cls.tables)
        query_1c.register_functions(cls.conn, cls.pres)

    def run_q(self, text: str, **params) -> dict:
        return query_1c.run_query(self.conn, self.tables, self.pres, text, params)

    def rows(self, text: str, **params) -> list[dict]:
        r = self.run_q(text, **params)
        return [dict(zip(r["колонки"], row)) for row in r["строки"]]

    def test_debts_match_fake(self):
        rows = self.rows("""
            ВЫБРАТЬ В.Клиент, СУММА(В.СуммаОстаток) КАК Долг
            ИЗ РегистрНакопления.ВзаиморасчетыСКлиентами.Остатки КАК В
            СГРУППИРОВАТЬ ПО В.Клиент
            ИМЕЮЩИЕ СУММА(В.СуммаОстаток) > 0
            УПОРЯДОЧИТЬ ПО Долг УБЫВ""")
        expected = {d["клиент"]: d["долг_всего"] for d in fake_1c.list_debtors()["должники"]}
        self.assertEqual({r["Клиент"]: r["Долг"] for r in rows}, expected)
        self.assertEqual(rows[0]["Клиент"], "Васильева Елена Сергеевна")

    def test_stock_matches_fake(self):
        rows = self.rows("""
            ВЫБРАТЬ О.Запчасть.Наименование КАК Запчасть, О.КоличествоОстаток КАК Остаток
            ИЗ РегистрНакопления.ОстаткиЗапчастей.Остатки КАК О""")
        expected = {p["наименование"]: p["остаток"] for p in fake_1c.PARTS if p["остаток"]}  # нулевые остатки регистр не показывает
        self.assertEqual({r["Запчасть"]: r["Остаток"] for r in rows}, expected)

    def test_stock_with_condition_param(self):
        rows = self.rows("""
            ВЫБРАТЬ О.Запчасть, О.КоличествоОстаток
            ИЗ РегистрНакопления.ОстаткиЗапчастей.Остатки(, Запчасть.Артикул = &Артикул) КАК О""",
                         Артикул="ENG-PUMP")
        self.assertEqual(rows, [{"Запчасть": "Помпа водяная", "КоличествоОстаток": 1}])

    def test_balance_on_date(self):
        # до проведения первых заказ-нарядов долгов не было
        rows = self.rows("""
            ВЫБРАТЬ СУММА(В.СуммаОстаток) КАК Итого
            ИЗ РегистрНакопления.ВзаиморасчетыСКлиентами.Остатки(&Дата) КАК В""", Дата="2026-08-10")
        self.assertEqual(rows[0]["Итого"], 4550)

    def test_revenue_by_master_and_month(self):
        rows = self.rows("""
            ВЫБРАТЬ П.Мастер, П.Период, СУММА(П.СуммаОборот) КАК Выручка
            ИЗ РегистрНакопления.Продажи.Обороты(&Начало, &Конец, Месяц) КАК П
            СГРУППИРОВАТЬ ПО П.Мастер, П.Период
            УПОРЯДОЧИТЬ ПО П.Период""", Начало="2026-08-01", Конец="2026-08-31")
        total = sum(r["Выручка"] for r in rows)
        self.assertEqual(total, 4550 * 3 + 3900)
        self.assertTrue(all(r["Период"] == "2026-08-01" for r in rows))

    def test_enum_value_and_dereference(self):
        rows = self.rows("""
            ВЫБРАТЬ З.Номер, З.Клиент.Наименование КАК Клиент, З.Автомобиль.Модель КАК Модель
            ИЗ Документ.ЗаказНаряд КАК З
            ГДЕ З.Статус = ЗНАЧЕНИЕ(Перечисление.СтатусыЗаказНарядов.ВРаботе)""")
        self.assertEqual(rows, [{"Номер": "00000000042", "Клиент": "Новиков Павел Евгеньевич", "Модель": "Qashqai"}])

    def test_tabular_section_join_and_top(self):
        rows = self.rows("""
            ВЫБРАТЬ ПЕРВЫЕ 1 У.Услуга КАК Услуга, КОЛИЧЕСТВО(РАЗЛИЧНЫЕ У.Ссылка) КАК Раз
            ИЗ Документ.ЗаказНаряд.Услуги КАК У
                ВНУТРЕННЕЕ СОЕДИНЕНИЕ Документ.ЗаказНаряд КАК З
                ПО У.Ссылка = З.Ссылка
            ГДЕ З.Статус <> ЗНАЧЕНИЕ(Перечисление.СтатусыЗаказНарядов.Открыт)
            СГРУППИРОВАТЬ ПО У.Услуга
            УПОРЯДОЧИТЬ ПО Раз УБЫВ, Услуга""")
        self.assertEqual(rows, [{"Услуга": "Замена масляного фильтра", "Раз": 3}])

    def test_price_slice_last(self):
        rows = self.rows("""
            ВЫБРАТЬ Ц.Цена
            ИЗ РегистрСведений.ЦеныУслуг.СрезПоследних(&Дата, Услуга.Наименование = "Замена ремня ГРМ") КАК Ц""",
                         Дата="2026-11-22")
        expected = next(s["цена"] for s in fake_1c.SERVICES if s["наименование"] == "Замена ремня ГРМ")
        self.assertEqual(rows, [{"Цена": expected}])
        old = self.rows("""
            ВЫБРАТЬ Ц.Цена
            ИЗ РегистрСведений.ЦеныУслуг.СрезПоследних(&Дата, Услуга.Наименование = "Замена ремня ГРМ") КАК Ц""",
                        Дата="2026-08-01")
        self.assertEqual(old, [{"Цена": 6500}])

    def test_refs_and_date_functions(self):
        rows = self.rows("""
            ВЫБРАТЬ МЕСЯЦ(П.Период) КАК М, СУММА(П.Сумма) КАК С
            ИЗ РегистрНакопления.Продажи КАК П
            ГДЕ П.Номенклатура ССЫЛКА Справочник.Запчасти
              И П.Период МЕЖДУ НАЧАЛОПЕРИОДА(ДАТАВРЕМЯ(2026, 8, 15), МЕСЯЦ) И КОНЕЦПЕРИОДА(ДАТАВРЕМЯ(2026, 8, 15), МЕСЯЦ)
            СГРУППИРОВАТЬ ПО МЕСЯЦ(П.Период)""")
        self.assertEqual(rows, [{"М": 8, "С": (2900 + 450) * 3}])

    def test_turnovers_by_recorder_with_empty_args(self):
        rows = self.rows("""
            ВЫБРАТЬ П.Клиент, СУММА(П.СуммаОборот) КАК Выручка
            ИЗ РегистрНакопления.Продажи.Обороты(, , Регистратор, ) КАК П
            СГРУППИРОВАТЬ ПО П.Клиент
            УПОРЯДОЧИТЬ ПО Выручка УБЫВ""")
        self.assertEqual(rows[0], {"Клиент": "Васильева Елена Сергеевна", "Выручка": 9100})
        docs = self.rows("""
            ВЫБРАТЬ РАЗЛИЧНЫЕ П.Регистратор.Номер КАК Номер
            ИЗ РегистрНакопления.Продажи.Обороты(, , Регистратор) КАК П""")
        self.assertEqual(len(docs), 4)

    def test_subquery_in_from(self):
        rows = self.rows("""
            ВЫБРАТЬ В.Мастер.Наименование КАК Мастер, СУММА(В.Сумма) КАК Выручка
            ИЗ (ВЫБРАТЬ П.Мастер КАК Мастер, П.Сумма КАК Сумма
                ИЗ РегистрНакопления.Продажи КАК П
                ГДЕ П.Номенклатура ССЫЛКА Справочник.Услуги) КАК В
            СГРУППИРОВАТЬ ПО В.Мастер.Наименование
            УПОРЯДОЧИТЬ ПО Выручка УБЫВ""")
        self.assertEqual(rows, [{"Мастер": "Сидоров Андрей Николаевич", "Выручка": 3600},
                                {"Мастер": "Климов Денис Юрьевич", "Выручка": 3900}][::-1])

    def test_personal_data_blocked(self):
        for text in ("ВЫБРАТЬ К.Телефон ИЗ Справочник.Клиенты КАК К",
                     "ВЫБРАТЬ А.Владелец.Email ИЗ Справочник.Автомобили КАК А",
                     "ВЫБРАТЬ А.VIN ИЗ Справочник.Автомобили КАК А"):
            with self.assertRaisesRegex(query_1c.QueryError, "персональные данные"):
                self.run_q(text)

    def test_only_reading(self):
        for text, msg in (("УДАЛИТЬ ИЗ Справочник.Клиенты", "ВЫБРАТЬ"),
                          ("ВЫБРАТЬ К.Наименование ИЗ Справочник.Клиенты КАК К; ВЫБРАТЬ 1", "Пакеты"),
                          ("ВЫБРАТЬ К.Наименование ПОМЕСТИТЬ ВТ ИЗ Справочник.Клиенты КАК К", "ПОМЕСТИТЬ"),
                          ("ВЫБРАТЬ * ИЗ Справочник.Клиенты", "перечислите")):
            with self.assertRaisesRegex(query_1c.QueryError, msg):
                self.run_q(text)
        with self.assertRaises(Exception):
            self.conn.execute('DELETE FROM "Справочник.Клиенты"')

    def test_helpful_errors(self):
        with self.assertRaisesRegex(query_1c.QueryError, "Нет такой таблицы"):
            self.run_q("ВЫБРАТЬ Т.Наименование ИЗ Справочник.Контрагенты КАК Т")
        with self.assertRaisesRegex(query_1c.QueryError, "нет поля Сумма.*Есть:"):
            self.run_q("ВЫБРАТЬ К.Сумма ИЗ Справочник.Клиенты КАК К")
        with self.assertRaisesRegex(query_1c.QueryError, "Не передан параметр"):
            self.run_q("ВЫБРАТЬ К.Наименование ИЗ Справочник.Клиенты КАК К ГДЕ К.Код = &Код")


if __name__ == "__main__":
    unittest.main()
