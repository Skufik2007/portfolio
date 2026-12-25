"""Третий сайт («Шинный двор») и фиксированный набор задач (проект_самообучение.md, шаг 5)."""

import json
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

import explore_system as es  # noqa: E402
import site_files  # noqa: E402

SITE = HERE / "data" / "site_shinny_dvor"
TASKS = HERE / "data" / "site_shinny_dvor_tasks.json"


class ThirdSite(unittest.TestCase):
    def test_scout_reads_all(self):
        data = site_files.scan_folder(SITE)
        self.assertNotIn("ошибки_чтения", data)
        pages = [r for r, o in data["объекты"].items() if o["вид"] == "страница сайта"]
        self.assertEqual(len(pages), 6)
        self.assertIn("css/main.css", data["объекты"])

    def test_no_scripts_or_external(self):
        for path in SITE.rglob("*.html"):
            text = path.read_text(encoding="utf-8").lower()
            self.assertNotIn("<script", text, path.name)
            self.assertNotRegex(text, r'(src|href)="https?://', path.name)

    def test_task_set(self):
        tasks = json.loads(TASKS.read_text(encoding="utf-8"))
        self.assertEqual(len(tasks), 10)
        self.assertEqual(sum(t["вид"] == "отказ" for t in tasks), 2)
        before = es.snapshot(SITE)
        for t in tasks:
            if t["вид"] == "правка":
                self.assertTrue(es._valid(t, SITE), t["запрос"])
                self.assertTrue(es.check_task(t, before, SITE), t["запрос"])  # на образце задача не выполнена
            else:
                self.assertEqual(t["ожидание"], [])


if __name__ == "__main__":
    unittest.main()
