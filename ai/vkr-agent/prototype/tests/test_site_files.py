"""Сайт без админ-панели (папка с файлами): разведчик, точечные правки, защита, откат, просмотр."""

import json
import os
import shutil
import sys
import tempfile
import unittest
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

import map_format  # noqa: E402
import site_files as sf  # noqa: E402

TEMPLATE = HERE / "data" / "site_demo"


class SiteCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.folder = Path(self.tmp.name) / "site"
        shutil.copytree(TEMPLATE, self.folder)
        self.page = self.folder / "index.html"
        self.source = self.page.read_text(encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def changed_lines(self):
        before = self.source.splitlines()
        after = self.page.read_text(encoding="utf-8").splitlines()
        self.assertEqual(len(before), len(after))
        return [(a, b) for a, b in zip(before, after) if a != b]


class ScanTest(SiteCase):
    def test_map_is_valid_and_structural(self):
        data = sf.scan_folder(self.folder)
        self.assertEqual(map_format.validate(data), [])
        page = data["объекты"]["index.html"]
        ids = [f["имя"] for f in page["поля"]]
        for expected in ("title-1", "h1-1", "a-1", "#promo", "ul-1", "img-1", "#contacts"):
            self.assertIn(expected, ids)
        self.assertTrue(all(a["подтверждено"] and a["риск"] == "запись" for a in page["действия"]))
        css = data["объекты"]["style.css"]
        self.assertEqual(next(f for f in css["поля"] if f["имя"] == "--accent")["тип"], "цвет")
        self.assertEqual(data["связи"][0]["к"], "style.css")
        # тексты блоков в карту не попадают (кроме заголовков разделов в описании места)
        self.assertNotIn("Замена масла", json.dumps(data, ensure_ascii=False))

    def test_history_is_not_scanned(self):
        sf.perform(self.folder, "index.html", "edit", {"h1-1": "A"})
        self.assertEqual(sorted(sf.scan_folder(self.folder)["объекты"]), ["index.html", "style.css", "папка сайта"])

    def test_read_masks_phone(self):
        sf.perform(self.folder, "index.html", "edit", {"p-4": "Звоните +7 (487) 200-00-00"})
        value = sf.read_page(self.folder, "index.html", ["p-4"])["блоки"][0]["значение"]
        self.assertNotIn("200-00-00", value)


class EditTest(SiteCase):
    def test_only_target_lines_change(self):
        done = sf.perform(self.folder, "index.html", "edit", {"h1-1": "Зимний сервис"})
        self.assertTrue(done["выполнено"], done)
        self.assertEqual(self.changed_lines(), [("    <h1>Автосервис «Мотор»</h1>", "    <h1>Зимний сервис</h1>")])

    def test_markup_is_escaped(self):
        sf.perform(self.folder, "index.html", "edit", {"p-1": "<script>alert(1)</script>"})
        text = self.page.read_text(encoding="utf-8")
        self.assertNotIn("<script>alert", text)
        self.assertIn("&lt;script&gt;alert(1)&lt;/script&gt;", text)

    def test_list_link_image(self):
        done = sf.perform(self.folder, "index.html", "edit", {
            "ul-1": ["Шиномонтаж", "Хранение шин"],
            "a-1": {"текст": "Позвонить", "адрес": "tel:+74872000000"},
            "img-1": {"подпись": "Наши мастера"}})
        self.assertTrue(done["выполнено"], done)
        text = self.page.read_text(encoding="utf-8")
        self.assertIn("        <li>Шиномонтаж</li>\n        <li>Хранение шин</li>\n      </ul>", text)
        self.assertIn('<a class="btn" href="tel:+74872000000">Позвонить</a>', text)
        self.assertIn('alt="Наши мастера"', text)

    def test_rejected_values_do_not_touch_file(self):
        cases = [
            ({"a-1": {"адрес": "javascript:alert(1)"}}, "недопустимый адрес"),
            ({"h1-1": ""}, "пустой текст"),
            ({"h1-1": "x" * (sf.MAX_TEXT + 1)}, "длиннее"),
            ({"zz-9": "x"}, "нет блоков"),
            ({"#contacts": "x"}, "только скрыть"),
            ({"ul-1": []}, "от 1 до"),
        ]
        for values, text in cases:
            with self.subTest(values=values):
                result = sf.perform(self.folder, "index.html", "edit", values)
                self.assertIn(text, result.get("ошибка", ""), result)
        self.assertEqual(self.page.read_text(encoding="utf-8"), self.source)
        self.assertFalse((self.folder / sf.HISTORY).exists())

    def test_path_outside_folder(self):
        outside = Path(self.tmp.name) / "outside.html"
        outside.write_text("<h1>x</h1>", encoding="utf-8")
        self.assertIn("вне папки", sf.perform(self.folder, "../outside.html", "edit", {"h1-1": "A"})["ошибка"])
        self.assertEqual(outside.read_text(encoding="utf-8"), "<h1>x</h1>")
        self.assertIn("вне папки", sf.perform(self.folder, ".history/log.json", "edit", {"h1-1": "A"})["ошибка"])

    def test_hide_show(self):
        sf.perform(self.folder, "index.html", "hide", {"блоки": ["#promo"]})
        self.assertEqual(self.changed_lines(), [('  <div class="promo" id="promo">',
                                                 '  <div class="promo" id="promo" hidden>')])
        sf.perform(self.folder, "index.html", "show", {"блоки": ["#promo"]})
        self.assertEqual(self.page.read_text(encoding="utf-8"), self.source)

    def test_css(self):
        css = self.folder / "style.css"
        before = css.read_text(encoding="utf-8")
        self.assertTrue(sf.perform(self.folder, "style.css", "css", {"--accent": "#7d1f35"})["выполнено"])
        self.assertEqual(css.read_text(encoding="utf-8"), before.replace("--accent: #2f6fed;", "--accent: #7d1f35;"))
        for bad in ("red;} body{display:none", "url(http://x)", "бордовый"):
            with self.subTest(bad=bad):
                self.assertIn("ошибка", sf.perform(self.folder, "style.css", "css", {"--accent": bad}))

    def test_dry_run_shows_before_after_and_keeps_file(self):
        plan = sf.perform(self.folder, "index.html", "edit", {"h1-1": "Новый"}, dry_run=True)
        self.assertEqual(plan["изменения"], [{"блок": "h1-1", "было": "Автосервис «Мотор»", "стало": "Новый"}])
        self.assertEqual(self.page.read_text(encoding="utf-8"), self.source)

    def test_undo_chain(self):
        sf.perform(self.folder, "index.html", "edit", {"h1-1": "A"})
        sf.perform(self.folder, "index.html", "hide", {"блоки": ["#promo"]})
        self.assertTrue(sf.perform(self.folder, "index.html", "undo", {})["выполнено"])
        self.assertTrue(sf.perform(self.folder, "index.html", "undo", {})["выполнено"])
        self.assertEqual(self.page.read_text(encoding="utf-8"), self.source)
        self.assertIn("нет изменений", sf.perform(self.folder, "index.html", "undo", {})["ошибка"])


class ConnectorTest(SiteCase):
    def test_act_through_connector(self):
        os.environ["SITE_FOLDER"] = str(self.folder)
        os.environ["SITE_MAP"] = str(Path(self.tmp.name) / "map.json")
        try:
            import mcp_site_server
            conn = mcp_site_server.SiteConnector(self.folder, Path(self.tmp.name) / "map.json")
        finally:
            os.environ.pop("SITE_FOLDER")
            os.environ.pop("SITE_MAP")
        card = conn.card("index.html")
        self.assertIn("h1-1: заголовок · «заголовок · header.hero»", card)
        self.assertIn("изменить блоки (изменение, риск: запись)", card)
        self.assertEqual(conn.read("index.html", fields=["h1-1"])["блоки"][0]["значение"], "Автосервис «Мотор»")
        self.assertTrue(conn.act("index.html", "изменить блоки", {"h1-1": "Мотор"})["выполнено"])
        self.assertEqual(conn.read("index.html", fields=["h1-1"])["блоки"][0]["значение"], "Мотор")
        self.assertIn("ошибка", conn.act("index.html", "удалить", {}))
        self.assertTrue(conn.act("style.css", "изменить стили", {"accent": "#1f9d61"})["выполнено"])


class PreviewTest(SiteCase):
    def test_serves_with_live_script_and_hides_history(self):
        import site_preview
        sf.perform(self.folder, "index.html", "edit", {"h1-1": "A"})
        server = site_preview.start(self.folder, 0)
        base = f"http://127.0.0.1:{server.server_address[1]}"
        try:
            page = urllib.request.urlopen(base + "/").read().decode("utf-8")
            self.assertIn("/__site/state", page)
            self.assertNotIn("/__site/state", self.page.read_text(encoding="utf-8"))
            state = json.loads(urllib.request.urlopen(base + "/__site/state").read())
            self.assertEqual(state["last"]["изменения"][0]["стало"], "A")
            for path in ("/.history/log.json", "/../connections.json", "/nope.html"):
                with self.subTest(path=path), self.assertRaises(urllib.error.HTTPError):
                    urllib.request.urlopen(base + path)
        finally:
            server.shutdown()
            server.server_close()

    def test_before_view_cookie(self):
        """Кнопка «Как было»: с cookie __site_view=before черновик не показывается, а после правки отдаётся копия
        файла до последнего изменения."""
        import site_preview
        server = site_preview.start(self.folder, 0)
        base = f"http://127.0.0.1:{server.server_address[1]}"

        def get(path, before=False):
            req = urllib.request.Request(base + path, headers={"Cookie": "__site_view=before"} if before else {})
            return urllib.request.urlopen(req).read().decode("utf-8")
        try:
            self.assertIn("Как было", get("/"))  # кнопка в подмешанном скрипте
            sf.perform(self.folder, "index.html", "edit", {"h1-1": "Черновик"}, dry_run=True, preview=True)
            self.assertIn("Черновик", get("/"))
            self.assertNotIn("Черновик", get("/", before=True))
            sf.clear_draft(self.folder)
            sf.perform(self.folder, "style.css", "css", {"--accent": "#1f7a3d"})
            self.assertIn("#1f7a3d", get("/style.css"))
            self.assertIn("#2f6fed", get("/style.css", before=True))  # до последнего изменения
            self.assertIn("<h1>", get("/", before=True))  # страницу последняя правка не трогала: файл как есть
            self.assertIn("#1f7a3d", (self.folder / "style.css").read_text(encoding="utf-8"))  # файлы не менялись
        finally:
            server.shutdown()
            server.server_close()

    def test_preview_follows_other_page(self):
        """Правка другой страницы (живой запрос «создай страницу Контакты»: файл создан, а просмотр остался на
        главной): скрипт просмотра переходит на страницу черновика или последней правки; нет страницы: ссылка
        на главную вместо текста «Не найдено»."""
        import site_preview
        self.assertIn("goTo(draftPage, 'draft')", site_preview.LIVE_JS)
        self.assertIn("goTo(lastPage, 'applied')", site_preview.LIVE_JS)
        server = site_preview.start(self.folder, 0)
        base = f"http://127.0.0.1:{server.server_address[1]}"
        try:
            with self.assertRaises(urllib.error.HTTPError) as err:
                urllib.request.urlopen(base + "/contacts.html")
            body = err.exception.read().decode("utf-8")
            self.assertIn('<a href="/">На главную</a>', body)
            self.assertIn("/__site/state", body)
        finally:
            server.shutdown()
            server.server_close()

    def test_hide_already_hidden_is_noop(self):
        sf.perform(self.folder, "index.html", "hide", {"блоки": ["#promo"]})
        text = self.page.read_text(encoding="utf-8")
        check = sf.perform(self.folder, "index.html", "hide", {"блоки": ["#promo"]}, dry_run=True)
        self.assertTrue(check.get("без_изменений"), check)
        self.assertEqual(check["изменения"], [])
        done = sf.perform(self.folder, "index.html", "hide", {"блоки": ["#promo"]})
        self.assertEqual(done["изменения"], [])
        self.assertEqual(self.page.read_text(encoding="utf-8"), text)
        self.assertEqual(len(json.loads((self.folder / ".history" / "log.json").read_text(encoding="utf-8"))), 1)


class DraftTest(SiteCase):
    """Предпросмотр: черновик до подтверждения, файл сайта не меняется; запись или отказ его убирают."""

    def test_draft_lifecycle_and_preview(self):
        import site_preview
        plan = sf.perform(self.folder, "index.html", "edit", {"h1-1": "Черновик"}, dry_run=True, preview=True)
        self.assertIn("предпросмотр", plan)
        self.assertEqual(self.page.read_text(encoding="utf-8"), self.source)
        self.assertEqual(sf.draft(self.folder)["изменения"][0]["стало"], "Черновик")
        self.assertEqual(sorted(sf.scan_folder(self.folder)["объекты"]), ["index.html", "style.css", "папка сайта"])
        server = site_preview.start(self.folder, 0)
        base = f"http://127.0.0.1:{server.server_address[1]}"
        try:
            self.assertIn("<h1>Черновик</h1>", urllib.request.urlopen(base + "/").read().decode("utf-8"))
            state = json.loads(urllib.request.urlopen(base + "/__site/state").read())
            self.assertEqual(state["draft"]["файл"], "index.html")
            # отказ человека: черновик убран, просмотр снова показывает файл
            self.assertTrue(sf.clear_draft(self.folder))
            self.assertIn("<h1>Автосервис «Мотор»</h1>", urllib.request.urlopen(base + "/").read().decode("utf-8"))
            # принятие: настоящая запись убирает черновик
            sf.perform(self.folder, "index.html", "edit", {"h1-1": "Черновик"}, dry_run=True, preview=True)
            self.assertTrue(sf.perform(self.folder, "index.html", "edit", {"h1-1": "Черновик"})["выполнено"])
            self.assertIsNone(sf.draft(self.folder))
            state = json.loads(urllib.request.urlopen(base + "/__site/state").read())
            self.assertIsNone(state["draft"])
        finally:
            server.shutdown()
            server.server_close()

    def test_css_draft_and_undo_preview(self):
        sf.perform(self.folder, "style.css", "css", {"--accent": "#7d1f35"}, dry_run=True, preview=True)
        self.assertIn("#7d1f35", sf.draft_file(self.folder, "style.css").read_text(encoding="utf-8"))
        self.assertIsNone(sf.draft_file(self.folder, "index.html"))
        sf.perform(self.folder, "index.html", "edit", {"h1-1": "A"})
        plan = sf.perform(self.folder, "index.html", "undo", {}, dry_run=True, preview=True)
        self.assertEqual(plan["изменения"], [{"блок": "h1-1", "было": "A", "стало": "Автосервис «Мотор»"}])
        self.assertIn("<h1>Автосервис «Мотор»</h1>", sf.draft_file(self.folder, "index.html").read_text(encoding="utf-8"))


class FixesTest(SiteCase):
    """Исправления по живым запросам 24.11.2026: картинка без файла, новый раздел, где используется цвет."""

    def test_missing_image_file_is_rejected(self):
        bad = sf.perform(self.folder, "index.html", "edit", {"img-1": {"файл": "placeholder-parts.svg"}})
        self.assertIn("нет в папке сайта", bad["ошибка"])
        self.assertIn("team.svg", bad["ошибка"])
        self.assertEqual(self.page.read_text(encoding="utf-8"), self.source)
        self.assertIn("не картинка", sf.perform(self.folder, "index.html", "edit", {"img-1": {"файл": "style.css"}})["ошибка"])
        self.assertTrue(sf.perform(self.folder, "index.html", "edit", {"img-1": {"файл": "team.svg"}})["выполнено"])

    def test_add_section_with_placeholders(self):
        before = [b.id for b in sf.blocks(self.source)]
        plan = sf.perform(self.folder, "index.html", "add",
                          {"заголовок": "Наши запчасти", "текст": "Фото <скоро>", "картинки": 3, "после": "#about"},
                          dry_run=True, preview=True)
        self.assertEqual(plan["новые_файлы"], ["placeholder.svg"])
        self.assertFalse((self.folder / "placeholder.svg").exists())  # до подтверждения только черновик
        self.assertIsNotNone(sf.draft_file(self.folder, "placeholder.svg"))
        done = sf.perform(self.folder, "index.html", "add",
                          {"заголовок": "Наши запчасти", "текст": "Фото <скоро>", "картинки": 3, "после": "#about"})
        self.assertTrue(done["выполнено"], done)
        self.assertTrue((self.folder / "placeholder.svg").is_file())
        text = self.page.read_text(encoding="utf-8")
        self.assertIn('<section id="razdel-1">', text)
        self.assertIn("Фото &lt;скоро&gt;", text)
        self.assertEqual(text.count('src="placeholder.svg"'), 3)
        self.assertLess(text.index('id="about"'), text.index('id="razdel-1"'))
        self.assertLess(text.index('id="razdel-1"'), text.index('id="contacts"'))
        after = [b.id for b in sf.blocks(text)]
        self.assertEqual([i for i in after if not i.startswith("#razdel-1")], before)  # прежние номера те же
        # заглушку потом можно заменить имеющимся файлом
        self.assertTrue(sf.perform(self.folder, "index.html", "edit", {"#razdel-1-img1": {"файл": "team.svg"}})["выполнено"])
        sf.perform(self.folder, "index.html", "undo", {})
        sf.perform(self.folder, "index.html", "undo", {})
        self.assertEqual(self.page.read_text(encoding="utf-8"), self.source)

    def test_add_section_errors(self):
        cases = [({"текст": "x"}, "заголовок"), ({"заголовок": "x", "после": "h1-1"}, "контейнером"),
                 ({"заголовок": "x", "картинки": 99}, "от 0 до"),
                 ({"заголовок": "x", "картинки": [{"файл": "nope.jpg"}]}, "нет в папке")]
        for values, text in cases:
            with self.subTest(values=values):
                self.assertIn(text, sf.perform(self.folder, "index.html", "add", values).get("ошибка", ""))
        self.assertIn("только на страницу", sf.perform(self.folder, "style.css", "add", {"заголовок": "x"})["ошибка"])
        self.assertEqual(self.page.read_text(encoding="utf-8"), self.source)

    def test_css_usage_in_map_and_report(self):
        css = sf.scan_folder(self.folder)["объекты"]["style.css"]
        accent = next(f for f in css["поля"] if f["имя"] == "--accent")
        self.assertIn(".hero (фон)", accent["используется"])
        self.assertIn("h2 (цвет текста)", accent["используется"])
        self.assertIn(".btn (цвет текста)", accent["используется"])
        self.assertIn("используется: .hero (фон)", accent["синоним"])
        plan = sf.perform(self.folder, "style.css", "css", {"--accent": "#cc2222"}, dry_run=True)
        self.assertIn(".promo (рамка слева)", plan["изменения"][0]["затронет"])

    def test_undo_section_removes_unused_placeholder(self):
        values = {"заголовок": "Наши работы", "картинки": 2}
        done = sf.perform(self.folder, "index.html", "add", values)
        self.assertEqual(sf.last_change(self.folder)["созданные_файлы"], ["placeholder.svg"])
        undo = sf.perform(self.folder, "index.html", "undo", {})
        self.assertEqual(undo["удалённые_файлы"], ["placeholder.svg"], undo)
        self.assertFalse((self.folder / "placeholder.svg").exists())
        kept = self.folder / Path(undo["копия"]).parent / "placeholder.svg"
        self.assertTrue(kept.is_file())  # не стёрт, а перенесён в копию отката
        self.assertEqual(sf.last_change(self.folder)["удалённые_файлы"], ["placeholder.svg"])
        self.assertEqual(self.page.read_text(encoding="utf-8"), self.source)
        self.assertTrue(done["выполнено"])

    def test_undo_keeps_placeholder_in_use_or_edited(self):
        # два раздела с заглушками: откат второго не трогает файл, его использует первый
        sf.perform(self.folder, "index.html", "add", {"заголовок": "Первый", "картинки": 1})
        second = sf.perform(self.folder, "index.html", "add", {"заголовок": "Второй", "картинки": 1})
        self.assertNotIn("созданные_файлы", sf.last_change(self.folder))
        self.assertTrue(second["выполнено"])
        undo = sf.perform(self.folder, "index.html", "undo", {})
        self.assertNotIn("удалённые_файлы", undo)
        self.assertTrue((self.folder / "placeholder.svg").is_file())
        # заглушку изменил человек: после отката первого раздела файл остаётся
        (self.folder / "placeholder.svg").write_text("<svg>своя</svg>", encoding="utf-8")
        undo = sf.perform(self.folder, "index.html", "undo", {})
        self.assertNotIn("удалённые_файлы", undo)
        self.assertTrue((self.folder / "placeholder.svg").is_file())

    def test_reviewer_side_effect_rule(self):
        import reviewer
        facts = {"правка_сайта": {"изменения": [{"переменная": "--accent", "было": "#cc2222", "стало": "#1b3a6b",
                                                  "затронет": [".hero (фон)", "h2 (цвет текста)"]}]}}
        verdict = reviewer.side_effect_rule("site_act", facts, {"решение": "можно", "замечания": []})
        self.assertEqual(verdict["решение"], "с предупреждением")
        self.assertIn(".hero (фон); h2 (цвет текста)", verdict["замечания"][0])
        self.assertIn("--accent", verdict["замечания"][0])
        self.assertEqual(reviewer.side_effect_rule("site_act", facts, {"решение": "нельзя", "замечания": ["x"]})
                         ["решение"], "нельзя")
        self.assertEqual(len(reviewer.side_effect_rule("site_act", facts, {"решение": "недоступен", "замечания": ["сеть"]})
                             ["замечания"]), 2)
        plain = {"правка_сайта": {"изменения": [{"блок": "h1-1", "было": "a", "стало": "b"}]}}
        self.assertEqual(reviewer.side_effect_rule("site_act", plain, {"решение": "можно", "замечания": []})
                         ["решение"], "можно")
        self.assertEqual(reviewer.side_effect_rule("create_part", facts, {"решение": "можно", "замечания": []})
                         ["решение"], "можно")

    def test_bind_own_variable_only_one_element(self):
        css = self.folder / "style.css"
        before = css.read_text(encoding="utf-8")
        values = {"селектор": ".hero", "свойство": "background", "переменная": "--hero-bg", "значение": "#cc2222"}
        plan = sf.perform(self.folder, "style.css", "bind", values, dry_run=True)
        self.assertEqual(plan["изменения"][0], {"переменная": "--hero-bg", "было": "нет переменной", "стало": "#cc2222"})
        self.assertEqual(plan["изменения"][1]["стало"], "var(--hero-bg)")
        self.assertEqual(css.read_text(encoding="utf-8"), before)  # проверка ничего не пишет
        self.assertTrue(sf.perform(self.folder, "style.css", "bind", values)["выполнено"])
        after = css.read_text(encoding="utf-8")
        self.assertIn("--hero-bg: #cc2222;", after)
        usage = sf.var_usage(after)
        self.assertEqual(usage["--hero-bg"], [".hero (фон)"])
        self.assertNotIn(".hero (фон)", usage["--accent"])  # кнопка, акция и заголовки по-прежнему от --accent
        self.assertIn("h2 (цвет текста)", usage["--accent"])
        changed = [(a, b) for a, b in zip(before.splitlines(), after.splitlines()) if a != b]
        self.assertEqual(len(after.splitlines()) - len(before.splitlines()), 1)  # одна новая строка в :root
        self.assertTrue(changed)
        self.assertIn("--hero-bg", sf.scan_css(css, "style.css")["описание"]["назначение"])
        # ошибки: нет селектора, не цветовое свойство, опасное значение, значение для имеющейся переменной
        cases = [({"селектор": ".nope", "свойство": "color", "переменная": "--accent"}, "нет селектора"),
                 ({"селектор": ".hero", "свойство": "padding", "переменная": "--accent"}, "не цветовое"),
                 ({"селектор": ".btn", "свойство": "color", "переменная": "--x1", "значение": "red;}"}, "недопустимое"),
                 ({"селектор": ".btn", "свойство": "color", "переменная": "--accent", "значение": "#000"}, "уже есть"),
                 ({"селектор": ".btn", "свойство": "color", "переменная": "--Bad name", "значение": "#000"}, "Имя")]
        for values, text in cases:
            with self.subTest(values=values):
                self.assertIn(text, sf.perform(self.folder, "style.css", "bind", values).get("ошибка", ""))
        self.assertEqual(css.read_text(encoding="utf-8"), after)
        sf.perform(self.folder, "style.css", "undo", {})
        self.assertEqual(css.read_text(encoding="utf-8"), before)

    def test_css_new_variable(self):
        done = sf.perform(self.folder, "style.css", "css", {"--btn-text": "#ffffff"})
        self.assertEqual(done["изменения"][0]["было"], "нет переменной")
        self.assertIn("--btn-text: #ffffff;", (self.folder / "style.css").read_text(encoding="utf-8"))
        self.assertIn("не похоже на цвет", sf.perform(self.folder, "style.css", "css", {"--new-color": "#zz"})["ошибка"])

    def test_reviewer_side_effect_only_for_shared_variable(self):
        import reviewer
        facts = {"правка_сайта": {"изменения": [{"переменная": "--hero-bg", "было": "нет переменной", "стало": "#c22"},
                                                  {"блок": ".hero (фон)", "было": "var(--accent)", "стало": "var(--hero-bg)",
                                                   "затронет": [".hero"]}]}}
        self.assertEqual(reviewer.side_effect_rule("site_act", facts, {"решение": "можно", "замечания": []})["решение"],
                         "можно")

    def test_reviewer_unknown_decision_with_remarks(self):
        import reviewer
        verdict = reviewer._parse_verdict('{"решение": "неизвестно", "замечания": ["меняет и заголовки"]}')
        self.assertEqual(verdict["решение"], "с предупреждением")
        with self.assertRaises(ValueError):
            reviewer._parse_verdict('{"решение": "неизвестно", "замечания": []}')


class ViewSystemTest(unittest.TestCase):
    """Система по открытой вкладке приложения (подсказка маршрутизатору)."""

    def test_view_system(self):
        sys.path.insert(0, str(HERE.parent))
        from desktop.core.agent import view_system
        import connections
        web = connections.get("web")
        self.assertEqual(view_system("browser", web["адрес"] + "admin/requests"), "web")
        self.assertIsNone(view_system("browser", "https://example.com/"))
        self.assertIsNone(view_system("browser", "data:text/html,start"))
        self.assertEqual(view_system("documents", ""), "docs")
        self.assertEqual(view_system("reports", ""), "1c")
        self.assertIsNone(view_system("journal", ""))


class InlineMarkupTest(unittest.TestCase):
    """Правка текста не сносит оформление (живой случай 25.11.2026: «© 2025» -> «© 2026» убрала <small>)."""

    SOURCE = ('<html><body>\n<p id="wrap"><small>© 2025 АвтоДок</small></p>\n'
              '<p id="mixed"><strong>12 лет</strong> на рынке</p>\n'
              '<p id="plain">Просто текст</p>\n'
              '<p id="attr"><span class="x">Пн</span> 9:00</p>\n'
              '<ul id="hours">\n  <li><span>Суббота</span><strong>9:00 – 20:00</strong></li>\n'
              '  <li><span>Воскресенье</span><strong>10:00 – 18:00</strong></li>\n</ul>\n'
              '<a id="link" href="x.html"><b>Подробнее</b></a>\n</body></html>')

    def edit(self, values):
        edits, report = sf.plan_edits(self.SOURCE, "edit", values)
        return sf._apply(self.SOURCE, edits), report

    def test_wrapper_kept(self):
        new, report = self.edit({"#wrap": "© 2026 АвтоДок"})
        self.assertIn('<p id="wrap"><small>© 2026 АвтоДок</small></p>', new)
        self.assertEqual(report[0]["было"], "© 2025 АвтоДок")
        new, _ = self.edit({"#wrap": "<small>© 2027 АвтоДок</small>"})
        self.assertIn('<p id="wrap"><small>© 2027 АвтоДок</small></p>', new)
        new, _ = self.edit({"#link": {"текст": "Все акции"}})
        self.assertIn('<a id="link" href="x.html"><b>Все акции</b></a>', new)

    def test_mixed_needs_tags(self):
        found = {b.id: b for b in sf.blocks(self.SOURCE)}
        self.assertEqual(sf.block_value(self.SOURCE, found["#mixed"]), "<strong>12 лет</strong> на рынке")
        with self.assertRaises(sf.SiteError) as ctx:
            self.edit({"#mixed": "13 лет на рынке"})
        self.assertIn("<strong>12 лет</strong>", str(ctx.exception))
        new, _ = self.edit({"#mixed": "<strong>13 лет</strong> на рынке"})
        self.assertIn('<p id="mixed"><strong>13 лет</strong> на рынке</p>', new)

    def test_list_items_keep_markup(self):
        found = {b.id: b for b in sf.blocks(self.SOURCE)}
        self.assertEqual(sf.block_value(self.SOURCE, found["#hours"])[0],
                         "<span>Суббота</span><strong>9:00 – 20:00</strong>")
        new, _ = self.edit({"#hours": ["<span>Суббота</span><strong>9:00 – 21:00</strong>",
                                       "<span>Воскресенье</span><strong>10:00 – 18:00</strong>"]})
        self.assertIn("<li><span>Суббота</span><strong>9:00 – 21:00</strong></li>", new)
        with self.assertRaises(sf.SiteError):
            self.edit({"#hours": ["Суббота 9:00 – 21:00", "Воскресенье 10:00 – 18:00"]})

    def test_only_simple_tags(self):
        for bad in ('<strong onclick="x()">13</strong> лет', "<strong>13</strong> <script>x</script>",
                    "<strong>13 лет", "<strong><em>13</em></strong>", '<a href="y">13</a> <b>лет</b>'):
            with self.assertRaises(sf.SiteError, msg=bad):
                self.edit({"#mixed": bad})
        new, _ = self.edit({"#plain": "a < b <script>"})
        self.assertIn("a &lt; b &lt;script&gt;", new)

    def test_mixed_with_attributes_read_only(self):
        found = {b.id: b for b in sf.blocks(self.SOURCE)}
        self.assertFalse(found["#attr"].editable)
        self.assertTrue(found["#mixed"].editable and found["#wrap"].editable and found["#hours"].editable)


class TemplatesTest(unittest.TestCase):
    """Образцы показа: каждый читается разведчиком без ошибок, рабочая копия и карта у каждого свои."""

    def test_templates(self):
        import site_demo
        works = set()
        for name, (source, work) in site_demo.TEMPLATES.items():
            data = sf.scan_folder(source)
            self.assertNotIn("ошибки_чтения", data, name)
            pages = [r for r, o in data["объекты"].items() if o["вид"] == "страница сайта"]
            self.assertIn("index.html", pages, name)
            self.assertIn("style.css", data["объекты"], name)
            works.add(work)
            self.assertEqual(site_demo.map_path(work).parent, work.parent)
        self.assertEqual(len(works), len(site_demo.TEMPLATES))
        self.assertEqual(site_demo.map_path(site_demo.WORK), site_demo.MAP)

    def test_avtodok_pages_and_links(self):
        import site_demo
        source = site_demo.TEMPLATES["avtodok"][0]
        files = {p.relative_to(source).as_posix() for p in source.rglob("*") if p.is_file()}
        pages = sorted(p for p in files if p.endswith(".html"))
        self.assertEqual(len(pages), 7)
        for rel in pages:
            for el in sf.parse((source / rel).read_text(encoding="utf-8")):
                self.assertNotIn(el.tag, ("script", "iframe", "form"), rel)
                for attr in ("href", "src"):
                    value = el.attrs.get(attr) or ""
                    if value and not value.startswith(("#", "mailto:", "tel:")):
                        self.assertNotIn("//", value, f"{rel}: внешний адрес {value}")
                        self.assertIn(value.split("#")[0], files, f"{rel}: нет файла {value}")


if __name__ == "__main__":
    unittest.main()
