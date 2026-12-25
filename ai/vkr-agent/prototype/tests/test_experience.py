"""Память опыта (проект_самообучение.md, шаг 3)."""

import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

import experience as ex  # noqa: E402

TEMPLATE = HERE / "data" / "site_avtodok"


class ExpCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.folder = root / "site"
        shutil.copytree(TEMPLATE, self.folder)
        self.conn = {"id": "site", "тип": "site_files", "папка": str(self.folder), "карта": str(root / "site_map.json")}
        self.mem = ex.Memory(self.conn)

    def tearDown(self):
        self.tmp.cleanup()


class StoreTest(ExpCase):
    def test_path_next_to_map(self):
        self.assertEqual(self.mem.path.name, "site_map_experience.json")

    def test_add_and_reload(self):
        rec = self.mem.add("место", "contacts.html", "часы работы: список с «Суббота»", "Суббота", "запрос")
        self.assertEqual(rec["статус"], "применяется")
        again = ex.Memory(self.conn).records()
        self.assertEqual([r["id"] for r in again], [rec["id"]])
        data = json.loads(self.mem.path.read_text(encoding="utf-8"))
        self.assertEqual(data["система"], "site")

    def test_duplicate_updates(self):
        a = self.mem.add("ошибка", "prices.html", "фрагмент не найден: текст внутри <small>", None, "запрос")
        b = self.mem.add("ошибка", "prices.html", "Фрагмент не найден:  текст внутри <small>", None, "запрос")
        self.assertEqual(a["id"], b["id"])
        self.assertEqual(len(self.mem.records()), 1)
        self.assertEqual(self.mem.records()[0]["неудач"], 2)

    def test_pd_masked_and_anchor_with_pd_refused(self):
        rec = self.mem.add("место", "contacts.html", "телефон +7 999 123-45-67 в шапке", None, "запрос")
        self.assertNotIn("123-45-67", rec["текст"])
        with self.assertRaises(ex.ExperienceError):
            self.mem.add("место", "contacts.html", "телефон", "+7 999 123-45-67", "запрос")

    def test_rule_waits_for_human(self):
        rec = self.mem.add("правило", "*", "цены сверять с прейскурантом 1С", None, "запрос")
        self.assertEqual(rec["статус"], "ждёт человека")
        self.assertEqual(self.mem.add("правило", "*", "второе правило", None, "человек")["статус"], "применяется")

    def test_place_needs_existing_anchor(self):
        with self.assertRaises(ex.ExperienceError):
            self.mem.add("место", "index.html", "нет такого", "такого текста на сайте нет", "запрос")

    def test_bad_kind(self):
        with self.assertRaises(ex.ExperienceError):
            self.mem.add("заметка", "*", "x", None, "запрос")

    def test_set_status_and_delete(self):
        rec = self.mem.add("правило", "*", "правило", None, "запрос")
        self.mem.set_status(rec["id"], "применяется")
        self.assertEqual(self.mem.records()[0]["статус"], "применяется")
        self.mem.delete(rec["id"])
        self.assertEqual(self.mem.records(), [])

    def test_errors_per_object_limited(self):
        texts = ["кнопка в шапке", "цена диагностики", "часы работы", "адрес на карте", "отзыв клиента",
                 "срок акции", "меню навигации", "подвал страницы"]
        for t in texts:
            self.mem.add("ошибка", "index.html", t, None, "запрос")
        self.assertEqual(len(self.mem.records()), ex.MAX_ERRORS_PER_OBJECT)


class SelectTest(ExpCase):
    def test_select_by_words_with_limit(self):
        for i in range(20):
            self.mem.add("ошибка", f"p{i}.html", f"суббота ошибка {i}", None, "запрос")
        self.mem.add("ошибка", "index.html", "про цвета кнопок", None, "запрос")
        got = self.mem.select("часы работы в субботу")
        self.assertEqual(len(got), ex.MAX_SELECTED)
        self.assertTrue(all("суббот" in r["текст"] for r in got))

    def test_rare_words_win_and_weak_cut(self):
        """Замер шага 5: к запросу о субботе шли записи о ценах только по общим словам («работы», «абзац»)."""
        hours = self.mem.add("место", "contacts.html", "часы работы: список, суббота в span", "Суббота", "запрос")
        for i, page in enumerate(["prices.html", "about.html", "index.html", "promo.html", "reviews.html"]):
            self.mem.add("ошибка", page, f"абзац {i} в теге small, текст работы мастеров", None, "запрос")
        got = self.mem.select("в субботу поменяйте часы работы")
        self.assertEqual(got[0]["id"], hours["id"])
        self.assertEqual(len(got), 1)  # записи только с частым словом «работы» слабее половины лучшей
        self.mem.add("место", "index.html", "часы в подвале: Пн–Сб 10:00", "АвтоДок", "запрос")
        self.assertEqual(self.mem.select("поставьте 10 17")[:1], [])  # совпадение только по числам не считается

    def test_recipe_of_other_page_not_given(self):
        """Рецепт страницы акций шёл к запросу о таблице цен по общим словам «цену», «поменяй»."""
        self.mem.add("место", "prices.html", "цены услуг: карточки цен", "Цены", "запрос")
        own = self.mem.add("рецепт", "prices.html", "поменяй цену диагностики: site_find -> заменить", None, "запрос")
        other = self.mem.add("рецепт", "promo.html", "поменяй цену полировки в акции: site_find -> изменить", None, "запрос")
        common = self.mem.add("рецепт", "*", "поменяй цену на всех страницах одной пачкой", None, "запрос")
        got = [r["id"] for r in self.mem.select("поменяйте цену балансировки в таблице цен")]
        self.assertIn(own["id"], got)
        self.assertIn(common["id"], got)
        self.assertNotIn(other["id"], got)

    def test_waiting_and_rejected_not_given(self):
        self.mem.add("правило", "*", "суббота: правило агента", None, "запрос")
        rec = self.mem.add("правило", "*", "суббота: правило человека", None, "человек")
        self.assertEqual([r["id"] for r in self.mem.select("суббота")], [rec["id"]])

    def test_lost_anchor_becomes_outdated(self):
        rec = self.mem.add("место", "contacts.html", "суббота в списке часов", "Суббота", "запрос")
        p = self.folder / "contacts.html"
        p.write_text(p.read_text(encoding="utf-8").replace("Суббота", "Сб"), encoding="utf-8")
        self.assertEqual(self.mem.select("суббота"), [])
        self.assertEqual(self.mem.records()[0]["статус"], "устарело")
        self.assertEqual(self.mem.records()[0]["id"], rec["id"])

    def test_block_text(self):
        self.mem.add("рецепт", "*", "смена года: подвал на 7 страницах, поиск «©», одной пачкой", None, "запрос")
        text = ex.block({"Сайт": self.mem.select("обнови год в подвале")})
        self.assertIn("Что известно о системе «Сайт»", text)
        self.assertIn("[рецепт, все файлы]", text)
        self.assertLessEqual(len(text), ex.MAX_BLOCK)
        self.assertEqual(ex.block({"Сайт": []}), "")


class SignalTest(ExpCase):
    def test_error_cleared_after_three_successes(self):
        self.mem.on_error("prices.html", "Правка не прошла проверку: удалён тег <small>")
        for _ in range(ex.CLEARED_AFTER):
            self.mem.on_success(["prices.html"], shown=[])
        self.assertEqual(self.mem.records()[0]["статус"], "устарело")

    def test_reject_counts_against_shown_recipe(self):
        rec = self.mem.add("рецепт", "index.html", "год в подвале одной пачкой", None, "запрос")
        self.mem.on_reject(["index.html"], "заменить фрагмент", shown=[rec["id"]])
        self.mem.on_reject(["index.html"], "заменить фрагмент", shown=[rec["id"]])
        by_id = {r["id"]: r for r in self.mem.records()}
        self.assertEqual(by_id[rec["id"]]["статус"], "ждёт человека")  # неудач 2 > успехов 1
        self.assertTrue(any(r["вид"] == "ошибка" and "отменил" in r["текст"] for r in by_id.values()))

    def test_success_counts_shown_recipe(self):
        rec = self.mem.add("рецепт", "*", "год в подвале", None, "запрос")
        self.mem.on_success(["index.html", "about.html"], shown=[rec["id"]])
        self.assertEqual(self.mem.records()[0]["успехов"], 2)

    def test_objects_of_batch(self):
        args = {"object": "папка сайта", "action": "несколько правок",
                "values": {"правки": [{"объект": "index.html"}, {"объект": "about.html"}, {"объект": "index.html"}]}}
        self.assertEqual(ex.objects_of(args), ["index.html", "about.html"])
        self.assertEqual(ex.objects_of({"object": "style.css"}), ["style.css"])


class CardTest(ExpCase):
    def test_card_section(self):
        self.mem.add("место", "contacts.html", "часы работы в списке", "Суббота", "запрос")
        self.mem.add("правило", "*", "ждущее правило", None, "запрос")
        text = ex.card_section(self.mem, "contacts.html")
        self.assertIn("**Опыт:**", text)
        self.assertIn("часы работы в списке [место, опыт]", text)
        self.assertNotIn("ждущее правило", text)
        self.assertEqual(ex.card_section(self.mem, "about.html"), "")

    def test_site_connector_card(self):
        import mcp_site_server as ms

        conn = ms.SiteConnector(self.folder, Path(self.conn["карта"]))
        self.mem.add("место", "contacts.html", "часы работы в списке", "Суббота", "запрос")
        self.assertIn("**Опыт:**", conn.card("contacts.html"))


if __name__ == "__main__":
    unittest.main()
