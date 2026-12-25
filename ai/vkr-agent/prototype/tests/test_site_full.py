"""Полный доступ к сайту-папке (включает человек) и резервные копии всей папки перед каждой правкой."""

import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

import site_files as sf  # noqa: E402
import site_full as fu  # noqa: E402

TEMPLATE = HERE / "data" / "site_demo"


class FullCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.folder = Path(self.tmp.name) / "site"
        shutil.copytree(TEMPLATE, self.folder)
        self.page = self.folder / "index.html"
        self.source = self.page.read_text(encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def names(self, obj):
        return [a["имя"] for a in obj["действия"]]


class MapTest(FullCase):
    def test_actions_only_in_full_mode(self):
        (self.folder / "app.js").write_text("console.log(1)", encoding="utf-8")
        safe = sf.scan_folder(self.folder)["объекты"]
        self.assertIn("заменить фрагмент", self.names(safe["index.html"]))  # фрагмент в любом режиме (шаг 2)
        self.assertNotIn("записать файл целиком", self.names(safe["index.html"]))
        self.assertNotIn("app.js", safe)
        self.assertEqual(self.names(safe[fu.FOLDER_OBJECT]), ["вернуть резервную копию", "несколько правок"])
        full = sf.scan_folder(self.folder, full=True)
        objs = full["объекты"]
        self.assertTrue(full["система"]["полный_доступ"])
        self.assertIn("записать файл целиком", self.names(objs["index.html"]))
        self.assertEqual(self.names(objs["index.html"])[-1], "откатить последнее изменение")
        self.assertIn("app.js", objs)
        self.assertIn("создать файл", self.names(objs[fu.FOLDER_OBJECT]))

    def test_map_cache_follows_flag(self):
        flag = {"on": False}
        cache = sf.MapCache(self.folder, Path(self.tmp.name) / "map.json", full=lambda: flag["on"])
        self.assertNotIn("записать файл целиком", self.names(cache.get()["объекты"]["index.html"]))
        flag["on"] = True
        self.assertIn("записать файл целиком", self.names(cache.get()["объекты"]["index.html"]))


class TextEditTest(FullCase):
    def test_replace_requires_full_and_unique_fragment(self):
        values = {"найти": "<li>Шиномонтаж</li>", "заменить": "<li>Шиномонтаж</li>\n        <li>Покраска</li>"}
        self.assertIn("полного доступа", sf.perform(self.folder, "index.html", "overwrite",
                                                    {"содержимое": "x"})["ошибка"])
        self.assertEqual(self._read_error(), "")  # html целиком читается в любом режиме (шаг 2)
        self.assertIn("несколько раз (4)", sf.perform(self.folder, "index.html", "replace", {"найти": "<li>", "заменить": "x"},
                                          full=True)["ошибка"])
        self.assertIn("не найден", sf.perform(self.folder, "index.html", "replace", {"найти": "нет такого",
                                                                                    "заменить": "x"}, full=True)["ошибка"])
        self.assertEqual(self.page.read_text(encoding="utf-8"), self.source)
        check = sf.perform(self.folder, "index.html", "replace", values, dry_run=True, preview=True, full=True)
        self.assertEqual(check["изменения"][0]["было"], "<li>Шиномонтаж</li>")
        self.assertIn("Покраска", sf.draft_file(self.folder, "index.html").read_text(encoding="utf-8"))
        done = sf.perform(self.folder, "index.html", "replace", values, full=True)
        self.assertTrue(done["выполнено"], done)
        text = self.page.read_text(encoding="utf-8")
        self.assertEqual(text, self.source.replace(values["найти"], values["заменить"]))  # остальное байт в байт
        self.assertTrue(fu.list_backups(self.folder))
        sf.perform(self.folder, "index.html", "undo", {}, full=True)
        self.assertEqual(self.page.read_text(encoding="utf-8"), self.source)

    def _read_error(self):
        try:
            sf.read_page(self.folder, "index.html", ["весь файл"])
        except sf.SiteError as exc:
            return str(exc)
        return ""

    def test_read_whole_and_overwrite_with_script_flag(self):
        whole = sf.read_page(self.folder, "style.css", ["весь файл"], full=True)
        self.assertIn(":root", whole["текст"])
        new = self.source.replace("</body>", "<script>alert(1)</script>\n</body>")
        done = sf.perform(self.folder, "index.html", "overwrite", {"содержимое": new}, full=True)
        self.assertTrue(done["изменения"][0].get("скрипт"))
        self.assertIn("<script>alert(1)</script>", self.page.read_text(encoding="utf-8"))
        several = sf.perform(self.folder, "style.css", "replace",
                             {"замены": [{"найти": "--radius: 12px;", "заменить": "--radius: 20px;"},
                                         {"найти": "--text: #1d2430;", "заменить": "--text: #000000;"}]},
                             full=True)
        self.assertEqual(len(several["изменения"]), 2)


class FolderTest(FullCase):
    def test_create_delete_undo(self):
        self.assertIn("полного доступа", sf.perform(self.folder, fu.FOLDER_OBJECT, "create",
                                                    {"файл": "a.html", "содержимое": "x"})["ошибка"])
        bad = [({"файл": "../x.html", "содержимое": ""}, "Имя файла"), ({"файл": ".hidden.html", "содержимое": ""}, "вне"),
               ({"файл": "run.exe", "содержимое": ""}, "можно только"), ({"файл": "index.html", "содержимое": ""}, "уже есть")]
        for values, text in bad:
            with self.subTest(values=values):
                self.assertIn(text, sf.perform(self.folder, fu.FOLDER_OBJECT, "create", values, full=True)["ошибка"])
        done = sf.perform(self.folder, fu.FOLDER_OBJECT, "create",
                          {"файл": "pages/about.html", "содержимое": "<h1>О нас</h1>"}, full=True)
        self.assertTrue(done["выполнено"], done)
        self.assertTrue((self.folder / "pages" / "about.html").is_file())
        self.assertTrue(sf.perform(self.folder, fu.FOLDER_OBJECT, "delete", {"файл": "team.svg"}, full=True)["выполнено"])
        self.assertFalse((self.folder / "team.svg").exists())
        sf.perform(self.folder, fu.FOLDER_OBJECT, "undo", {}, full=True)  # вернуть удалённый
        self.assertTrue((self.folder / "team.svg").is_file())
        sf.perform(self.folder, fu.FOLDER_OBJECT, "undo", {}, full=True)  # убрать созданный
        self.assertFalse((self.folder / "pages" / "about.html").exists())

    def test_restore_backup(self):
        sf.perform(self.folder, "index.html", "edit", {"h1-1": "Первая правка"})
        sf.perform(self.folder, fu.FOLDER_OBJECT, "create", {"файл": "new.css", "содержимое": "a{}"}, full=True)
        first = fu.list_backups(self.folder)[-1]["копия"]  # до первой правки
        plan = sf.perform(self.folder, fu.FOLDER_OBJECT, "restore", {"копия": first}, dry_run=True)
        changed = {c["блок"] for c in plan["изменения"]}
        self.assertEqual(changed, {"index.html", "new.css"})
        done = sf.perform(self.folder, fu.FOLDER_OBJECT, "restore", {"копия": first})
        self.assertTrue(done["выполнено"], done)
        self.assertEqual(self.page.read_text(encoding="utf-8"), self.source)
        self.assertFalse((self.folder / "new.css").exists())
        # перед возвратом сохранилась копия: можно вернуться обратно
        back = sf.perform(self.folder, fu.FOLDER_OBJECT, "restore", {"копия": done["копия_до_возврата"]})
        self.assertTrue(back["выполнено"])
        self.assertIn("Первая правка", self.page.read_text(encoding="utf-8"))
        self.assertIn("Нет резервной копии", sf.perform(self.folder, fu.FOLDER_OBJECT, "restore",
                                                        {"копия": "../../x"})["ошибка"])

    def test_backups_pruned(self):
        for i in range(fu.KEEP_BACKUPS + 3):
            sf.perform(self.folder, "index.html", "edit", {"h1-1": f"Заголовок {i}"})
        self.assertEqual(len(fu.list_backups(self.folder)), fu.KEEP_BACKUPS)
        # резервные копии не видны просмотру и карте
        self.assertFalse(any(".history" in f for f in sf.scan_folder(self.folder)["объекты"]))


class BatchTest(FullCase):
    """«Несколько правок»: одна карточка на задачу (живой запрос «страница Цены + стили + кнопка в шапке»
    давал три подтверждения)."""

    PAGE = '<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><h1>Цены</h1></body></html>'

    def steps(self):
        return {"правки": [
            {"объект": fu.FOLDER_OBJECT, "действие": "создать файл", "значения": {"файл": "price.html", "содержимое": self.PAGE}},
            {"объект": "price.html", "действие": "заменить фрагмент",
             "значения": {"найти": "<h1>Цены</h1>", "заменить": "<h1>Цены</h1><script>sum()</script>"}},
            {"объект": "style.css", "действие": "изменить стили", "значения": {"--price-bg": "#ffeecc"}},
            {"объект": "index.html", "действие": "заменить фрагмент",
             "значения": {"найти": "Записаться на сервис</a>",
                          "заменить": 'Записаться на сервис</a>\n    <a class="btn" href="price.html">Цены</a>'}},
        ]}

    def test_dry_run_changes_nothing_and_shows_all(self):
        before = fu._snapshot(self.folder)
        check = sf.perform(self.folder, fu.FOLDER_OBJECT, "batch", self.steps(), dry_run=True, preview=True, full=True)
        self.assertEqual(check["проверка"], "пройдена", check)
        self.assertEqual(sorted(check["файлы"]), ["index.html", "price.html", "style.css"])
        self.assertEqual(fu._snapshot(self.folder), before)
        blocks = [c["блок"] for c in check["изменения"]]
        self.assertIn("price.html", blocks)
        self.assertTrue(any(b.startswith("style.css: ") for b in blocks))
        self.assertTrue(any(c.get("скрипт") for c in check["изменения"]))  # правило проверяющего видит скрипт
        draft = sf.draft(self.folder)
        self.assertEqual(draft["файл"], "price.html")  # страница, которую просмотр откроет
        self.assertIn("<script>", sf.draft_file(self.folder, "price.html").read_text(encoding="utf-8"))
        self.assertIn("price.html", sf.draft_file(self.folder, "index.html").read_text(encoding="utf-8"))

    def test_apply_one_backup_and_restore_undoes_all(self):
        before = fu._snapshot(self.folder)
        done = sf.perform(self.folder, fu.FOLDER_OBJECT, "batch", self.steps(), full=True)
        self.assertTrue(done["выполнено"], done)
        self.assertEqual(len(fu.list_backups(self.folder)), 1)  # одна копия на всю пачку
        self.assertIn('href="price.html"', self.page.read_text(encoding="utf-8"))
        self.assertIn("--price-bg: #ffeecc", (self.folder / "style.css").read_text(encoding="utf-8"))
        # откат одного файла запрещён: файлы пачки откатываются вместе
        self.assertIn("вместе", sf.perform(self.folder, "index.html", "undo", {}, full=True)["ошибка"])
        import site_preview
        self.assertEqual(site_preview.earlier_file(self.folder, "index.html").read_text(encoding="utf-8"), self.source)
        back = sf.perform(self.folder, fu.FOLDER_OBJECT, "restore", {"копия": done["резервная_копия"]})
        self.assertTrue(back["выполнено"], back)
        self.assertEqual(fu._snapshot(self.folder), before)

    def test_error_in_any_step_changes_nothing(self):
        steps = self.steps()
        steps["правки"][3]["значения"]["найти"] = "нет такого текста"
        before = fu._snapshot(self.folder)
        result = sf.perform(self.folder, fu.FOLDER_OBJECT, "batch", steps, full=True)
        self.assertIn("Правка 4", result["ошибка"])
        self.assertEqual(fu._snapshot(self.folder), before)
        self.assertEqual(fu.list_backups(self.folder), [])

    def test_safe_mode_and_forbidden_actions(self):
        safe = {"правки": [{"объект": "index.html", "действие": "скрыть блоки", "значения": {"блоки": ["#promo"]}},
                           {"объект": "style.css", "действие": "изменить стили", "значения": {"--accent": "#7d1f35"}}]}
        done = sf.perform(self.folder, fu.FOLDER_OBJECT, "batch", safe)  # без полного доступа
        self.assertTrue(done["выполнено"], done)
        full_only = {"правки": [{"объект": "index.html", "действие": "заменить фрагмент",
                                 "значения": {"найти": "<h1>", "заменить": "<h1 class='x'>"}}]}
        self.assertIn("нельзя менять разметку", sf.perform(self.folder, fu.FOLDER_OBJECT, "batch", full_only)["ошибка"])
        undo = {"правки": [{"объект": "index.html", "действие": "откатить последнее изменение", "значения": {}}]}
        self.assertIn("нельзя собрать", sf.perform(self.folder, fu.FOLDER_OBJECT, "batch", undo, full=True)["ошибка"])


class BatchConnectorTest(FullCase):
    def test_new_file_name_not_resolved_fuzzily(self):
        """Через подключение: новый price.html не подменяется похожим index.html из карты."""
        import mcp_site_server as m
        connector = m.SiteConnector(self.folder, Path(self.tmp.name) / "map.json")
        connector.cache = sf.MapCache(self.folder, Path(self.tmp.name) / "map.json", "site", "t", "", full=lambda: True)
        original = m.full_access
        m.full_access = lambda: True
        try:
            result = connector.act(fu.FOLDER_OBJECT, "несколько правок", BatchTest.steps(BatchTest()))
        finally:
            m.full_access = original
        self.assertTrue(result.get("выполнено"), result)
        self.assertIn("<script>", (self.folder / "price.html").read_text(encoding="utf-8"))


class RegistryAndReviewerTest(unittest.TestCase):
    def test_set_field_and_reviewer_script(self):
        import connections
        import reviewer
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "reg.json"
            path.write_text(json.dumps({"подключения": [{"id": "site", "тип": "site_files"}]}), encoding="utf-8")
            connections.set_field("site", "полный_доступ", True, path)
            self.assertTrue(connections.get("site", connections.load(path))["полный_доступ"])
            with self.assertRaises(KeyError):
                connections.set_field("nope", "x", 1, path)
        facts = {"правка_сайта": {"изменения": [{"блок": "index.html: фрагмент 1", "было": "a", "стало": "<script>",
                                                  "скрипт": True}]}}
        verdict = reviewer.side_effect_rule("site_act", facts, {"решение": "можно", "замечания": []})
        self.assertEqual(verdict["решение"], "с предупреждением")
        self.assertIn("скрипт", verdict["замечания"][0])


if __name__ == "__main__":
    unittest.main()
