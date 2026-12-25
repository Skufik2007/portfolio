"""Проверка разницы «было/стало» сайта-папки: уровни и общие запреты (проект_самообучение.md, часть 2)."""

import shutil
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

import site_files as sf  # noqa: E402
import site_verify as sv  # noqa: E402

FOOTER = '<footer>\n  <p><small>© 2025 АвтоДок</small></p>\n</footer>'
HOURS = ('<ul id="hours">\n  <li><span>Суббота</span><strong>9:00</strong></li>\n'
         '  <li><span>Воскресенье</span><strong>10:00</strong></li>\n</ul>')


def page(body: str) -> str:
    return f'<html><body>\n<a href="index.html">Главная</a>\n{body}\n</body></html>'


class TextLevelTest(unittest.TestCase):
    def check(self, before, after, level="текст", full=False):
        return sv.check(Path("."), "index.html", page(before), page(after), level, full, links=False)

    def test_small_removed_is_error(self):
        res = self.check(FOOTER, '<footer>\n  <p>© 2026 АвтоДок</p>\n</footer>')
        self.assertFalse(res.ok)
        self.assertIn("<small>", "; ".join(res.errors))

    def test_text_and_allowed_attrs(self):
        res = self.check('<p id="a" class="x">Старый</p><img src="a.svg" alt="А">',
                         '<p id="a" class="x" hidden>Новый текст</p><img src="b.svg" alt="Б">')
        self.assertTrue(res.ok, res.errors)

    def test_class_change_is_error(self):
        self.assertFalse(self.check('<p class="x">Т</p>', '<p class="y">Т</p>').ok)

    def test_inline_added_ok_removed_error(self):
        self.assertTrue(self.check("<p>12 лет на рынке</p>", "<p><strong>13 лет</strong> на рынке</p>").ok)
        self.assertFalse(self.check("<p><strong>12 лет</strong> на рынке</p>", "<p>13 лет на рынке</p>").ok)

    def test_list_items_added_and_removed(self):
        more = HOURS.replace("</ul>", "  <li><span>Пятница</span><strong>9:00</strong></li>\n</ul>")
        self.assertTrue(self.check(HOURS, more).ok)
        self.assertTrue(self.check(more, HOURS).ok)

    def test_new_tag_is_error(self):
        res = self.check("<p>Т</p>", "<p>Т</p><div>новый</div>")
        self.assertFalse(res.ok)
        self.assertIn("<div>", "; ".join(res.errors))


class OtherLevelsTest(unittest.TestCase):
    def check(self, before, after, level, full=False):
        return sv.check(Path("."), "index.html", page(before), page(after), level, full, links=False)

    def test_add_section(self):
        self.assertTrue(self.check("<p>А</p>", '<p>А</p>\n<section id="new"><h2>Новый</h2></section>',
                                   "добавление").ok)
        self.assertFalse(self.check("<p>А</p>", '<p>Б</p>\n<section id="new"><h2>Н</h2></section>',
                                    "добавление").ok)

    def test_structure_notes(self):
        res = self.check(FOOTER, "<footer><p>© 2026</p></footer>", "структура", full=True)
        self.assertTrue(res.ok, res.errors)
        self.assertTrue(any("<small>" in n for n in res.notes), res.notes)

    def test_broken_markup(self):
        self.assertFalse(self.check("<div><p>А</p></div>", "<div><p>А</p>", "структура", full=True).ok)
        old = "<div><p>А</p>"  # огрех был до правки: не мешает
        self.assertTrue(self.check(old, old.replace("А", "Б"), "текст").ok)


CSS = ":root {\n  --accent: #f0821e;\n}\n.hero {\n  background: var(--accent);\n  color: #fff;\n}\n"


class CssTest(unittest.TestCase):
    def check(self, after, level="оформление", full=False, before=CSS):
        return sv.check(Path("."), "style.css", before, after, level, full, links=False)

    def test_values_and_new_props(self):
        self.assertTrue(self.check(CSS.replace("#f0821e", "#2563eb")).ok)
        bound = CSS.replace("--accent: #f0821e;", "--accent: #f0821e;\n  --hero-bg: #111;").replace(
            "var(--accent)", "var(--hero-bg)")
        self.assertTrue(self.check(bound).ok)

    def test_removed_prop_and_new_rule(self):
        self.assertFalse(self.check(CSS.replace("  color: #fff;\n", "")).ok)
        self.assertFalse(self.check(CSS + ".new { color: red; }\n").ok)
        self.assertTrue(self.check(CSS + ".new { color: red; }\n", "структура", full=True).ok)

    def test_new_root_ok(self):
        before = ".hero { color: #fff; }\n"
        self.assertTrue(self.check(":root { --hero-bg: #111; }\n" + before, before=before).ok)


class BansTest(unittest.TestCase):
    def check(self, after, level="текст", full=False, before="<p>А</p>"):
        return sv.check(Path("."), "index.html", page(before), page(after), level, full, links=False)

    def test_script_safe_error_full_note(self):
        bad = '<p>А</p><script>alert(1)</script>'
        self.assertFalse(self.check(bad, "добавление").ok)
        res = self.check('<p>А</p><p onclick="x()">Б</p>', "добавление")
        self.assertFalse(res.ok)
        self.assertIn("скрипт", "; ".join(res.errors))
        res = self.check(bad, "структура", full=True)
        self.assertTrue(res.ok, res.errors)
        self.assertTrue(any("скрипт" in n for n in res.notes))

    def test_external_load(self):
        css = '<p>А</p><link rel="stylesheet" href="https://cdn.example.com/x.css">'
        self.assertFalse(self.check(css, "добавление").ok)
        self.assertTrue(self.check(css, "структура", full=True).ok)
        link = '<p>А <a href="https://example.com">сайт</a></p>'
        self.assertFalse(self.check(link).ok)  # новый тег <a> на уровне «текст»: разметка
        before = '<p><a href="old.html">сайт</a></p>'
        self.assertTrue(self.check(before.replace("old.html", "https://example.com"), before=before).ok)

    def test_external_image_note(self):
        before = '<img src="a.svg" alt="А">'
        res = self.check(before.replace("a.svg", "https://example.com/a.png"), before=before)
        self.assertTrue(res.ok, res.errors)
        self.assertTrue(any("внешн" in n for n in res.notes))

    def test_css_external(self):
        res = sv.check(Path("."), "style.css", CSS, CSS + '@import "https://x.example/a.css";\n', "оформление",
                       False, links=False)
        self.assertFalse(res.ok)


class LinksTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.folder = Path(self.tmp.name)
        (self.folder / "index.html").write_text(page("<p>А</p>"), encoding="utf-8")
        (self.folder / "img").mkdir()
        (self.folder / "img" / "a.svg").write_text("<svg/>", encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def check(self, before, after, extra=frozenset()):
        return sv.check(self.folder, "index.html", page(before), page(after), "структура", True, extra)

    def test_new_broken_link(self):
        res = self.check("<p>А</p>", '<p>А</p><a href="missing.html">x</a>')
        self.assertFalse(res.ok)
        self.assertIn("missing.html", "; ".join(res.errors))

    def test_ok_links(self):
        ok = '<p>А</p><a href="index.html#top">x</a><img src="img/a.svg?v=2" alt=""><a href="mailto:a@b.c">m</a>'
        self.assertTrue(self.check("<p>А</p>", ok).ok)
        self.assertTrue(self.check("<p>А</p>", '<p>А</p><a href="new.html">x</a>', frozenset({"new.html"})).ok)

    def test_old_broken_link_ignored(self):
        old = '<p>А</p><a href="gone.html">x</a>'
        self.assertTrue(self.check(old, old.replace("А", "Б")).ok)


TEMPLATE = HERE / "data" / "site_avtodok"


class AvtodokCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.folder = Path(self.tmp.name) / "site"
        shutil.copytree(TEMPLATE, self.folder)

    def tearDown(self):
        self.tmp.cleanup()

    def footer(self, rel="index.html"):
        source = (self.folder / rel).read_text(encoding="utf-8")
        return next(b.id for b in sf.blocks(source) if "©" in b.el.inner_text() and b.el.tag == "p")


class PerformTest(AvtodokCase):
    def test_edit_keeps_small_and_passes(self):
        block = self.footer()
        res = sf.perform(self.folder, "index.html", "edit", {block: "© 2026 АвтоДок. Тест."})
        self.assertTrue(res.get("выполнено"), res)
        self.assertIn("<small>© 2026 АвтоДок. Тест.</small>", (self.folder / "index.html").read_text(encoding="utf-8"))

    def test_full_replace_reports_structure(self):
        tail = " АвтоДок. Сайт демонстрационный: компания вымышленная, все данные придуманы."
        res = sf.perform(self.folder, "index.html", "replace",
                         {"найти": f"<p><small>© 2025{tail}</small></p>", "заменить": f"<p>© 2026{tail}</p>"},
                         dry_run=True, full=True)
        self.assertEqual(res.get("проверка"), "пройдена", res)
        self.assertTrue(any(c.get("предупреждение") for c in res["изменения"]), res["изменения"])

    def test_create_with_broken_link(self):
        res = sf.perform(self.folder, "папка сайта", "create",
                         {"файл": "faq.html", "содержимое": '<a href="nope.html">x</a>'}, dry_run=True, full=True)
        self.assertIn("nope.html", res.get("ошибка", ""))

    def test_every_text_block_passes_text_level(self):
        for path in sorted(self.folder.glob("*.html")):
            source = path.read_text(encoding="utf-8")
            for b in sf.blocks(source):
                if not b.editable or b.el.tag in ("img", "ul", "ol", "title"):
                    continue
                value = sf.block_value(source, b)
                text = value["текст"] if isinstance(value, dict) else value
                new = text.replace(text[-1], "Ж", 1) if text else "Ж"
                res = sf.perform(self.folder, path.name, "edit",
                                 {b.id: {"текст": new} if b.el.tag == "a" else new}, dry_run=True)
                self.assertNotIn("ошибка", res, f"{path.name} {b.id}: {res}")


CTA = '<a class="btn btn-accent nav-cta" href="contacts.html">Записаться на сервис</a>'


class BatchTest(AvtodokCase):
    def test_link_then_create(self):
        steps = {"правки": [
            {"объект": "index.html", "действие": "заменить фрагмент",
             "значения": {"найти": CTA, "заменить": '<a href="faq.html">FAQ</a> ' + CTA}},
            {"объект": "папка сайта", "действие": "создать файл",
             "значения": {"файл": "faq.html", "содержимое": '<a href="index.html">На главную</a>'}}]}
        res = sf.perform(self.folder, "папка сайта", "batch", steps, dry_run=True, full=True)
        self.assertEqual(res.get("проверка"), "пройдена", res)

    def test_link_to_missing_in_batch(self):
        steps = {"правки": [
            {"объект": "index.html", "действие": "заменить фрагмент",
             "значения": {"найти": CTA, "заменить": '<a href="faq.html">FAQ</a> ' + CTA}}]}
        res = sf.perform(self.folder, "папка сайта", "batch", steps, dry_run=True, full=True)
        self.assertIn("faq.html", res.get("ошибка", ""))


if __name__ == "__main__":
    unittest.main()
