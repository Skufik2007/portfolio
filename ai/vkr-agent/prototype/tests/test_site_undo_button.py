"""Отмена правки сайта кнопкой в чате: откат ровно своей записи журнала (план_отмена_правки.md)."""

import shutil
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

import site_files as sf  # noqa: E402

TEMPLATE = HERE / "data" / "site_demo"


class UndoExactTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.folder = Path(self.tmp.name) / "site"
        shutil.copytree(TEMPLATE, self.folder)
        self.page = self.folder / "index.html"
        self.css = self.folder / "style.css"
        self.source = self.page.read_text(encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def edit(self, rel="index.html", values=None):
        done = sf.perform(self.folder, rel, "edit", values or {"h1-1": "Зимний сервис"})
        self.assertTrue(done.get("выполнено"), done)
        return done["копия_до_изменения"]

    def test_undo_own_change(self):
        copy = self.edit()
        info = sf.undo_info(self.folder, "index.html", copy)
        self.assertEqual(info["файл"], "index.html")
        self.assertEqual(info["изменения"][0]["стало"], "Автосервис «Мотор»")
        done = sf.undo_exact(self.folder, "index.html", copy)
        self.assertTrue(done["выполнено"], done)
        self.assertEqual(self.page.read_text(encoding="utf-8"), self.source)
        self.assertEqual(sf._log(self.folder)[-1]["действие"], "откат")

    def test_later_change_of_same_file_blocks(self):
        first = self.edit()
        self.edit(values={"h1-1": "Летний сервис"})
        with self.assertRaises(sf.SiteError) as err:
            sf.undo_info(self.folder, "index.html", first)
        self.assertIn("После этой правки файл менялся", str(err.exception))
        self.assertIn("Летний", self.page.read_text(encoding="utf-8"))

    def test_other_file_change_does_not_block(self):
        first = self.edit()
        css_before = self.css.read_text(encoding="utf-8")
        self.assertTrue(sf.perform(self.folder, "style.css", "css", {"--accent": "#123456"})["выполнено"])
        css_after = self.css.read_text(encoding="utf-8")
        self.assertNotEqual(css_before, css_after)
        self.assertTrue(sf.undo_exact(self.folder, "index.html", first)["выполнено"])
        self.assertEqual(self.page.read_text(encoding="utf-8"), self.source)
        self.assertEqual(self.css.read_text(encoding="utf-8"), css_after)

    def test_second_undo_refused(self):
        copy = self.edit()
        sf.undo_exact(self.folder, "index.html", copy)
        with self.assertRaises(sf.SiteError) as err:
            sf.undo_exact(self.folder, "index.html", copy)
        self.assertIn("уже отменена", str(err.exception))

    def test_undone_by_agent_refused(self):
        copy = self.edit()
        self.assertTrue(sf.perform(self.folder, "index.html", "undo", {})["выполнено"])
        with self.assertRaises(sf.SiteError) as err:
            sf.undo_info(self.folder, "index.html", copy)
        self.assertIn("уже отменена", str(err.exception))

    def test_unknown_copy(self):
        with self.assertRaises(sf.SiteError):
            sf.undo_info(self.folder, "index.html", ".history/нет/index.html")


if __name__ == "__main__":
    unittest.main()
