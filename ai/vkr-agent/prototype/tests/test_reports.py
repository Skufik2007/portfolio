import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
# тесты идут на исходных данных заглушки: созданное агентом в prototype/data не подгружается
os.environ["ONEC_BACKEND"] = "stub"  # тесты не обращаются к настоящей 1С
os.environ.setdefault("FAKE_1C_CREATED", str(Path(tempfile.gettempdir()) / "fake_1c_tests_absent.json"))

import reports as rp  # noqa: E402

RESULT = {
    "колонки": ["Месяц", "Мастер", "Выручка"],
    "строки": [["2026-08-01", "Сидоров", 100], ["2026-08-01", "Климов", 50], ["2026-09-01", "Сидоров", 70.5]],
    "всего_строк": 3,
}


class ReportsTest(unittest.TestCase):
    def test_query_params(self):
        self.assertEqual(rp.query_params("ГДЕ П.Период МЕЖДУ &Начало И &Конец И &начало"), ["Начало", "Конец"])

    def test_column_kinds_and_default_chart(self):
        self.assertEqual(rp.column_kinds(RESULT), {"Месяц": "date", "Мастер": "text", "Выручка": "number"})
        self.assertEqual(rp.default_chart(RESULT), {"x": "Месяц", "group": "Мастер", "value": "Выручка", "kind": "bar"})
        hinted = rp.default_chart(RESULT, {"x": "Мастер", "group": "", "kind": "line", "value": "Нет такой"})
        self.assertEqual(hinted, {"x": "Мастер", "group": "Месяц", "value": "Выручка", "kind": "line"})

    def test_chart_data_pivot(self):
        cats, series = rp.chart_data(RESULT, "Месяц", "Мастер", "Выручка")
        self.assertEqual(cats, ["2026-08-01", "2026-09-01"])
        self.assertEqual(series, {"Сидоров": [100, 70.5], "Климов": [50, 0]})
        cats, series = rp.chart_data(RESULT, "Мастер", "", "Выручка")
        self.assertEqual(series, {"Выручка": [170.5, 50]})

    def test_pretty(self):
        text = "ВЫБРАТЬ К.Наименование ИЗ Справочник.Клиенты КАК К ЛЕВОЕ СОЕДИНЕНИЕ Т КАК Т ПО 1=1 ГДЕ 1=1 УПОРЯДОЧИТЬ ПО К.Код"
        self.assertEqual(rp.pretty(text).splitlines()[1:], [
            "ИЗ Справочник.Клиенты КАК К", "ЛЕВОЕ СОЕДИНЕНИЕ Т КАК Т ПО 1=1", "ГДЕ 1=1", "УПОРЯДОЧИТЬ ПО К.Код"])
        self.assertEqual(rp.pretty('ВЫБРАТЬ 1 ГДЕ Т.Имя = "ИЗ"'), 'ВЫБРАТЬ 1 ГДЕ Т.Имя = "ИЗ"')

    def test_csv(self):
        text = rp.to_csv(RESULT)
        self.assertTrue(text.startswith("Месяц;Мастер;Выручка\r\n"))
        self.assertIn("2026-09-01;Сидоров;70,5", text)

    def test_store_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "reports.json"
            store = rp.ReportStore(path)
            self.assertEqual(len(store.reports), len(rp.EXAMPLES))
            report = rp.Report("Тест", "ВЫБРАТЬ 1", {"Дата": "2026-11-01"})
            store.save(report)
            store.delete(store.reports[0].id)
            again = rp.ReportStore(path)
            self.assertEqual(len(again.reports), len(rp.EXAMPLES))
            self.assertEqual(again.get(report.id).params, {"Дата": "2026-11-01"})

    def test_examples_run_in_demo_db(self):
        db = rp.DemoDatabase()
        for report in rp.EXAMPLES:
            result = db.run(report.query, report.params)
            self.assertGreater(result["всего_строк"], 0, report.title)
        debts = db.run(rp.EXAMPLES[3].query, rp.EXAMPLES[3].params)
        self.assertEqual(sum(r[1] for r in debts["строки"]), 17550)


if __name__ == "__main__":
    unittest.main()
