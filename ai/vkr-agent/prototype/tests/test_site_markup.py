"""Разметка третьего сайта: ячейки таблиц, термины <dl>, <summary>, <time>, «весь файл» (правки по замеру шага 5)."""

import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

import site_files as sf  # noqa: E402
import site_verify  # noqa: E402

SHINNY = HERE / "data" / "site_shinny_dvor"
NEW_KINDS = {"ячейка таблицы", "заголовок столбца", "термин", "описание", "вопрос", "подпись таблицы"}


class MarkupTest(unittest.TestCase):
    def test_table_cell_found_with_row(self):
        res = sf.find(SHINNY, "600 ₽", ["ceny.html"])
        self.assertEqual(res["всего"], 2)  # «600 ₽» и «1 600 ₽»
        hit = next(h for h in res["найдено"] if ">600 ₽</td>" in h["фрагмент"])
        self.assertEqual(hit["вид"], "ячейка таблицы")
        self.assertTrue(hit["фрагмент"].startswith("<tr"), hit["фрагмент"])  # вся строка: подпись и цена рядом
        self.assertIn("600 ₽</td>", hit["фрагмент"])
        self.assertIn("строка «", hit["где"])

    def test_row_fragment_is_exact_source(self):
        for hit in sf.find(SHINNY, "600 ₽", ["ceny.html"])["найдено"]:
            self.assertIn(hit["фрагмент"], (SHINNY / "ceny.html").read_text(encoding="utf-8"))

    def test_dl_term_found_with_value(self):
        hit = sf.find(SHINNY, "Суббота", ["kontakty.html"])["найдено"][0]
        self.assertEqual(hit["вид"], "термин")
        self.assertIn('<dd class="hours__time">10:00–19:00</dd>', hit["фрагмент"])
        dd = next(h for h in sf.find(SHINNY, "10:00–19:00", ["kontakty.html"])["найдено"] if h["вид"] == "описание")
        self.assertIn("к «Суббота»", dd["где"])

    def test_summary_is_block(self):
        kinds = {b.kind for b in sf.blocks((SHINNY / "uslugi.html").read_text(encoding="utf-8"))}
        self.assertIn("вопрос", kinds)

    def test_old_templates_have_no_new_blocks(self):
        # у «АвтоДок» и демо нет таблиц, <dl> и <details>: номера их блоков не меняются (счётчик по тегу)
        for site in ("site_avtodok", "site_demo"):
            for path in (HERE / "data" / site).glob("*.html"):
                kinds = {b.kind for b in sf.blocks(path.read_text(encoding="utf-8"))}
                self.assertFalse(kinds & NEW_KINDS, path)

    def test_time_paragraph_editable(self):
        hit = sf.find(SHINNY, "до 28 февраля 2026 года", ["akcii.html"])["найдено"][0]
        self.assertNotIn("только_чтение", hit)

    def test_time_datetime_allowed_on_text_level(self):
        old = '<p><time datetime="2026-02-28">до 28 февраля 2026 года</time></p>'
        new = '<p><time datetime="2026-03-31">до 31 марта 2026 года</time></p>'
        self.assertEqual(site_verify.check_html("a.html", old, new, "текст", False).errors, [])
        broken = '<p>до 31 марта 2026 года</p>'
        self.assertTrue(site_verify.check_html("a.html", old, broken, "текст", False).errors)

    def test_whole_file_with_block_names(self):
        res = sf.read_page(SHINNY, "kontakty.html", ["p-6", "весь файл"])
        self.assertNotIn("ошибка", res)
        self.assertEqual(res, sf.read_page(SHINNY, "kontakty.html", ["весь файл"]))


    def test_hint_not_tied_to_avtodok(self):
        import site_demo

        hint = site_demo.SITE["подсказка_исполнителю"]
        self.assertNotIn("(style.css)", hint)
        self.assertIn("css/main.css", hint)
        self.assertIn("datetime", hint)


if __name__ == "__main__":
    unittest.main()
