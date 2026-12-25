"""Поиск по сайту и правка фрагментом в любом режиме (проект_самообучение.md, шаг 2)."""

import shutil
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

import site_files as sf  # noqa: E402
import site_full as fu  # noqa: E402

TEMPLATE = HERE / "data" / "site_avtodok"


class AvtodokCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.folder = Path(self.tmp.name) / "site"
        shutil.copytree(TEMPLATE, self.folder)

    def tearDown(self):
        self.tmp.cleanup()

    def text(self, rel):
        return (self.folder / rel).read_text(encoding="utf-8")


class FindTest(AvtodokCase):
    def test_footer_on_every_page(self):
        res = sf.find(self.folder, "© 2025")
        pages = sorted({m["файл"] for m in res["найдено"]})
        self.assertEqual(len(pages), 7, res)
        for m in res["найдено"]:
            self.assertIn("<small>© 2025", m["фрагмент"])
            self.assertEqual(self.text(m["файл"]).count(m["фрагмент"]), 1, m)  # точный и единственный

    def test_innermost_block_and_list(self):
        res = sf.find(self.folder, "суббота", ["contacts.html"])
        self.assertEqual(len(res["найдено"]), 1, res)
        m = res["найдено"][0]
        self.assertTrue(m["блок"].startswith("ul-"), m)
        self.assertIn("<span>Суббота</span>", m["фрагмент"])

    def test_css(self):
        res = sf.find(self.folder, "--color-accent", ["style.css"])
        self.assertTrue(res["найдено"])
        self.assertTrue(all(m["файл"] == "style.css" for m in res["найдено"]))
        self.assertIn("{", res["найдено"][0]["фрагмент"])
        self.assertEqual(self.text("style.css").count(res["найдено"][0]["фрагмент"]), 1)

    def test_nothing_and_pd(self):
        self.assertEqual(sf.find(self.folder, "такого текста нет")["найдено"], [])
        res = sf.find(self.folder, "Телефон", ["contacts.html"])
        self.assertNotIn("000-00-00", str(res))  # телефоны скрыты, как при чтении


class ToolTest(AvtodokCase):
    def test_tool_registered(self):
        import mcp_site_server as ms

        old = ms.CONNECTOR.folder
        ms.CONNECTOR.folder = self.folder
        try:
            res = ms.find("© 2025")
        finally:
            ms.CONNECTOR.folder = old
        self.assertEqual(res["всего"], 7, res)


TAIL = " АвтоДок. Сайт демонстрационный: компания вымышленная, все данные придуманы."


class SafeFragmentTest(AvtodokCase):
    def test_map_has_fragment_without_full(self):
        objs = sf.scan_folder(self.folder)["объекты"]
        names = [a["имя"] for a in objs["index.html"]["действия"]]
        self.assertIn("заменить фрагмент", names)
        self.assertNotIn("записать файл целиком", names)
        self.assertIn("заменить фрагмент", [a["имя"] for a in objs["style.css"]["действия"]])
        self.assertEqual(names[-1], "откатить последнее изменение")

    def test_text_fragment_safe(self):
        values = {"найти": f"<p><small>© 2025{TAIL}</small></p>", "заменить": f"<p><small>© 2026{TAIL}</small></p>"}
        done = sf.perform(self.folder, "index.html", "replace", values)
        self.assertTrue(done.get("выполнено"), done)
        self.assertIn(f"<small>© 2026{TAIL}</small>", self.text("index.html"))

    def test_markup_change_refused_safe(self):
        values = {"найти": f"<p><small>© 2025{TAIL}</small></p>", "заменить": f"<p>© 2026{TAIL}</p>"}
        res = sf.perform(self.folder, "index.html", "replace", values)
        self.assertIn("<small>", res.get("ошибка", ""))
        self.assertTrue(sf.perform(self.folder, "index.html", "replace", values, full=True).get("выполнено"))

    def test_css_value_safe_rule_refused(self):
        css = self.text("style.css")
        self.assertTrue(sf.perform(self.folder, "style.css", "replace",
                                   {"найти": "--color-accent: #f0821e;", "заменить": "--color-accent: #2563eb;"})
                        .get("выполнено"))
        res = sf.perform(self.folder, "style.css", "replace",
                         {"найти": ":root {", "заменить": ".x { color: red; }\n:root {"})
        self.assertIn("правила CSS", res.get("ошибка", ""))
        self.assertNotIn(".x {", self.text("style.css"))
        self.assertTrue(css)

    def test_overwrite_still_full_only(self):
        res = sf.perform(self.folder, "index.html", "overwrite", {"содержимое": "x"})
        self.assertIn("полного доступа", res.get("ошибка", ""))

    def test_read_whole_safe(self):
        whole = sf.read_page(self.folder, "contacts.html", ["весь файл"])
        self.assertIn("<html", whole["текст"])
        self.assertNotIn("000-00-00", whole["текст"])

    def test_not_found_suggests(self):
        res = sf.perform(self.folder, "prices.html", "replace",
                         {"найти": "<p>Цены действительны на 2025 год.", "заменить": "x"})
        self.assertIn("не найден", res["ошибка"])
        self.assertIn("Цены действительны на 2025 год", res["ошибка"])  # похожее место показано

    def test_batch_fragments_safe(self):
        steps = {"правки": [
            {"объект": p, "действие": "заменить фрагмент",
             "значения": {"найти": f"<small>© 2025{TAIL}</small>", "заменить": f"<small>© 2026{TAIL}</small>"}}
            for p in ("index.html", "about.html")]}
        done = sf.perform(self.folder, fu.FOLDER_OBJECT, "batch", steps)
        self.assertTrue(done.get("выполнено"), done)
        self.assertEqual(len(fu.list_backups(self.folder)), 1)


if __name__ == "__main__":
    unittest.main()
