"""Заголовок вкладки, описания meta и комментарии стилей: поиск и правка (разбор показа «АвтоДок» 14.12.2026)."""

import shutil
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

import site_files as sf  # noqa: E402
import site_verify  # noqa: E402

PAGE = """<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta http-equiv="refresh" content="600">
  <title>Ромашка — автосервис</title>
  <meta name="description" content="Ромашка: ремонт и ТО">
  <meta property="og:title" content="Ромашка">
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <h1>Добро пожаловать в Ромашку</h1>
  <p>Ромашка работает с 2010 года.</p>
</body>
</html>
"""
CSS = """/* Ромашка: общий файл стилей */
body { color: #222; }
"""


class HeadTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.folder = Path(self.tmp.name) / "site"
        self.folder.mkdir()
        (self.folder / "index.html").write_text(PAGE, encoding="utf-8")
        (self.folder / "style.css").write_text(CSS, encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def test_meta_blocks_only_text_names(self):
        ids = {b.id: b for b in sf.blocks(PAGE)}
        self.assertIn("meta-description", ids)
        self.assertIn("meta-og-title", ids)
        self.assertEqual(sf.block_value(PAGE, ids["meta-description"]), "Ромашка: ремонт и ТО")
        self.assertFalse([i for i in ids if "refresh" in i or "charset" in i])

    def test_find_sees_title_meta_and_css_comment(self):
        found = sf.find(self.folder, "Ромашк")
        where = {(f["файл"], f["блок"]) for f in found["найдено"]}
        for expected in (("index.html", "title-1"), ("index.html", "meta-description"),
                         ("index.html", "meta-og-title"), ("index.html", "h1-1"), ("index.html", "p-1"),
                         ("style.css", "комментарий")):
            self.assertIn(expected, where)
        comment = next(f for f in found["найдено"] if f["блок"] == "комментарий")
        self.assertEqual(comment["фрагмент"], "/* Ромашка: общий файл стилей */")

    def test_edit_title_meta_and_comment(self):
        r = sf.perform(self.folder, "index.html", "edit",
                       {"title-1": "Василёк — автосервис", "meta-description": "Василёк: ремонт и ТО",
                        "meta-og-title": "Василёк"})
        self.assertTrue(r["выполнено"], r)
        text = (self.folder / "index.html").read_text(encoding="utf-8")
        self.assertIn('<meta name="description" content="Василёк: ремонт и ТО">', text)
        self.assertIn('<meta property="og:title" content="Василёк">', text)
        self.assertIn("<title>Василёк — автосервис</title>", text)
        self.assertIn('content="600"', text)  # другие meta не тронуты
        r = sf.perform(self.folder, "style.css", "replace",
                       {"найти": "/* Ромашка: общий файл стилей */", "заменить": "/* Василёк: общий файл стилей */"})
        self.assertTrue(r["выполнено"], r)
        left = sf.find(self.folder, "Ромашк")["найдено"]
        self.assertEqual({f["блок"] for f in left}, {"h1-1", "p-1"})

    def test_empty_meta_refused(self):
        with self.assertRaisesRegex(sf.SiteError, "пустое описание"):
            sf.plan_edits(PAGE, "edit", {"meta-description": "  "})

    def test_verify_text_level_allows_only_text_meta_content(self):
        changed = PAGE.replace('content="Ромашка: ремонт и ТО"', 'content="Новое описание"')
        self.assertEqual(site_verify._skeleton(site_verify.tokens(PAGE).items),
                         site_verify._skeleton(site_verify.tokens(changed).items))
        refresh = PAGE.replace('content="600"', 'content="0; url=https://example.test"')
        self.assertNotEqual(site_verify._skeleton(site_verify.tokens(PAGE).items),
                            site_verify._skeleton(site_verify.tokens(refresh).items))


class BatchLimitTest(unittest.TestCase):
    def test_over_limit_explains_how_to_split(self):
        import site_full
        steps = [{"объект": f"p{i % 3}.html", "действие": "заменить фрагмент",
                  "значения": {"найти": "a", "заменить": "b"}} for i in range(15)]
        with self.assertRaises(sf.SiteError) as ctx:
            site_full.batch_steps({"правки": steps})
        text = str(ctx.exception)
        for part in ("прислано 15", "Не повторяйте", "файлов всего 3", "замены", "первые 12", "остальные 3"):
            self.assertIn(part, text)


if __name__ == "__main__":
    unittest.main()
