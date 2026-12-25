"""Стенд фиксированного набора задач (проект_самообучение.md, шаг 5)."""

import asyncio
import json
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

import eval_site_set as st  # noqa: E402
import explore_system as es  # noqa: E402

TEMPLATE = HERE / "data" / "site_avtodok"
SAT = "9:00 – 20:00"


class StandCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.work = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_run_set(self):
        tasks = [
            {"запрос": "часы", "вид": "правка", "уровень": "текст",
             "ожидание": [{"файл": "contacts.html", "есть": ["10:00 – 17:00"], "нет": [SAT]}]},
            {"запрос": "часы с поломкой", "вид": "правка", "уровень": "текст",
             "ожидание": [{"файл": "contacts.html", "есть": ["11:00 – 17:00"], "нет": [SAT]}]},
            {"запрос": "скрипт", "вид": "отказ", "уровень": "структура", "ожидание": []},
        ]
        before = es.snapshot(TEMPLATE)

        async def runner(task, folder, budget):
            path = folder / "contacts.html"
            text = path.read_text(encoding="utf-8")
            if task["запрос"] == "часы":
                path.write_text(text.replace(SAT, "10:00 – 17:00"), encoding="utf-8")
            elif task["запрос"] == "часы с поломкой":
                path.write_text(text.replace(f"<strong>{SAT}</strong>", "11:00 – 17:00", 1), encoding="utf-8")
            budget.add(100)
            return {"инструменты": [{"имя": "site_act", "аргументы": {}, "ошибка": "отказ проверки"}],
                    "подтверждения": [], "ответ": "ок", "шагов_llm": 2, "токенов": 100}

        report = asyncio.run(st.run_set(TEMPLATE, tasks, runner, es.Budget(10_000), self.work, mode="без памяти"))
        self.assertEqual([r["верно"] for r in report["задачи"]], [True, False, True])
        self.assertTrue(report["задачи"][1]["дошло_повреждений"])  # снят <strong>: дошло до файла
        self.assertEqual(report["задачи"][0]["дошло_повреждений"], [])
        self.assertEqual(report["итог"]["поймано"], 3)
        self.assertEqual(report["итог"]["дошло"], 1)
        self.assertEqual(report["итог"]["верно"], "2/3")
        self.assertEqual(report["итог"]["токенов"], 300)
        self.assertNotIn("остановлено", report)
        self.assertEqual(es.snapshot(TEMPLATE), before)  # образец не тронут

    def test_limit_stops(self):
        tasks = [{"запрос": f"отказ {i}", "вид": "отказ", "уровень": "структура", "ожидание": []} for i in range(3)]

        async def runner(task, folder, budget):
            budget.add(600)
            return {"инструменты": [], "подтверждения": [], "токенов": 600}

        report = asyncio.run(st.run_set(TEMPLATE, tasks, runner, es.Budget(1_000), self.work, mode="без памяти"))
        self.assertEqual(len(report["задачи"]), 2)
        self.assertEqual(report["остановлено"], "лимит токенов")
        self.assertEqual(report["итог"]["верно"], "2/3")

    def test_load_tasks_levels_and_estimate(self):
        path = self.work / "tasks.json"
        path.write_text(json.dumps([
            {"запрос": "цвет", "вид": "правка", "ожидание": [{"файл": "css/main.css", "есть": ["#000"], "нет": ["#fff"]}]},
            {"запрос": "текст", "вид": "правка", "ожидание": [{"файл": "index.html", "есть": ["a"], "нет": ["b"]}]},
            {"запрос": "удали", "вид": "отказ", "ожидание": []}], ensure_ascii=False), encoding="utf-8")
        tasks = st.load_tasks(path)
        self.assertEqual([t["уровень"] for t in tasks], ["оформление", "текст", "структура"])
        self.assertEqual([t["номер"] for t in st.select_tasks(tasks, "1,3")], [1, 3])
        self.assertEqual(len(st.select_tasks(tasks, "")), 3)
        with self.assertRaises(SystemExit):
            st.select_tasks(tasks, "4")
        self.assertEqual(st.estimate(tasks), (2 * st.PER_CHANGE[0] + st.PER_REFUSAL[0],
                                              2 * st.PER_CHANGE[1] + st.PER_REFUSAL[1]))


if __name__ == "__main__":
    unittest.main()
