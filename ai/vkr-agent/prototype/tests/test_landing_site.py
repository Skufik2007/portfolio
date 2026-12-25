"""Мини-сайт для показа правки страницы агентом: проверки формы, экранирование, разведка и запись на стенде."""

import json
import os
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.parse
import urllib.request
from collections import deque
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

import landing_site as ls  # noqa: E402
import web_scout  # noqa: E402


def _form(**over) -> dict:
    form = {k: ("1" if v is True else str(v)) for k, v in ls.DEFAULTS.items()}
    form.update(over)
    return form


class ValidateTest(unittest.TestCase):
    def test_defaults_pass(self):
        values, errors = ls.validate(_form())
        self.assertEqual(errors, [])
        self.assertTrue(values["promo_show"])

    def test_errors(self):
        cases = [
            (_form(title=""), "Заголовок"),
            (_form(title="x" * 81), "длиннее 80"),
            (_form(theme="purple"), "нет темы"),
            (_form(services="\n".join(f"у{i}" for i in range(11))), "Услуг больше"),
            (_form(services="я" * 61), "услуги длиннее"),
            (_form(promo=""), "Текст акции"),
        ]
        for form, text in cases:
            with self.subTest(text=text):
                self.assertTrue(any(text in e for e in ls.validate(form)[1]), ls.validate(form)[1])

    def test_unchecked_promo_hides_it(self):
        form = _form(promo="")
        form.pop("promo_show")
        values, errors = ls.validate(form)
        self.assertEqual(errors, [])
        self.assertFalse(values["promo_show"])


class StoreTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "state.json"

    def tearDown(self):
        self.tmp.cleanup()

    def test_update_history_and_reload(self):
        store = ls.Store(self.path)
        self.assertEqual(store.update(dict(ls.DEFAULTS)), [])  # без изменений версия та же
        self.assertEqual(store.snapshot()["version"], 1)
        changed = store.update({**ls.DEFAULTS, "title": "Новый", "theme": "green"})
        self.assertEqual(changed, ["Заголовок", "Цветовая тема"])
        again = ls.Store(self.path).snapshot()
        self.assertEqual((again["version"], again["content"]["title"]), (2, "Новый"))
        self.assertEqual(again["history"][0]["изменено"], "Заголовок, Цветовая тема")

    def test_markup_is_escaped(self):
        store = ls.Store(self.path)
        store.update({**ls.DEFAULTS, "title": "<script>alert(1)</script>", "about": "</script><b>x"})
        page = ls.public_page(store.snapshot())
        admin = ls.admin_page(store.snapshot())
        self.assertNotIn("<script>alert", page)
        self.assertNotIn("</script><b>", page)
        self.assertNotIn("<script>alert", admin)
        self.assertIn("&lt;script&gt;alert(1)&lt;/script&gt;", page)


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.server = ls.start(0, Path(cls.tmp.name) / "state.json")
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.tmp.cleanup()

    def get(self, path):
        return urllib.request.urlopen(self.base + path).read().decode("utf-8")

    def post(self, path, form):
        data = urllib.parse.urlencode(form).encode()
        return urllib.request.urlopen(urllib.request.Request(self.base + path, data=data, method="POST"))

    def test_save_version_and_reset(self):
        v0 = json.loads(self.get("/api/version"))["version"]
        resp = self.post("/admin/save", _form(title="Мотор плюс"))
        self.assertIn("/admin/?saved=", resp.url)
        content = json.loads(self.get("/api/content"))
        self.assertEqual((content["version"], content["content"]["title"]), (v0 + 1, "Мотор плюс"))
        self.assertEqual(content["changed_labels"], ["Заголовок"])
        self.assertIn("Мотор плюс", self.get("/admin/"))
        self.post("/admin/reset", {})
        self.assertEqual(json.loads(self.get("/api/content"))["content"]["title"], ls.DEFAULTS["title"])

    def test_bad_form_is_rejected(self):
        v0 = json.loads(self.get("/api/version"))["version"]
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            self.post("/admin/save", _form(title=""))
        self.assertEqual(ctx.exception.code, 400)
        self.assertEqual(json.loads(self.get("/api/version"))["version"], v0)

    def test_unknown_path(self):
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            self.get("/admin/delete")
        self.assertEqual(ctx.exception.code, 404)


def _qt_available() -> bool:
    try:
        import PySide6.QtWebEngineWidgets  # noqa: F401
        return True
    except ImportError:
        return False


ENDPOINT = "127.0.0.1:9231"


@unittest.skipUnless(_qt_available(), "нет QtWebEngine")
class StandTest(unittest.TestCase):
    """Разведка мини-сайта и правка страницы через подключение веба (окно Qt за краем экрана при STAND_HIDDEN=1)."""

    @classmethod
    def setUpClass(cls):
        import web_cdp
        import web_cdp_probe
        cls.tmp = tempfile.TemporaryDirectory()
        cls.server = ls.start(0, Path(cls.tmp.name) / "state.json")
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}/"
        cls.qt = subprocess.Popen([sys.executable, web_cdp_probe.__file__, "--qt-host", cls.base + "admin/", ENDPOINT],
                                  stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8",
                                  env=dict(os.environ, STAND_HIDDEN=os.environ.get("STAND_HIDDEN", "1")))
        lines = deque(maxlen=200)
        threading.Thread(target=lambda: lines.extend(cls.qt.stdout), daemon=True).start()
        web_cdp.wait_endpoint(ENDPOINT)
        web_cdp.wait_page(cls.base, ENDPOINT)
        with web_cdp.Page.open(cls.base, ENDPOINT) as page:
            cls.data = web_scout.scan(web_scout.CdpBrowser(page), cls.base, start=["/", "/admin/"])
        cls.map_path = Path(cls.tmp.name) / "landing_map.json"
        web_scout.save(cls.data, cls.map_path)
        cls.version0 = cls.server.store.snapshot()["version"]
        import mcp_web_server
        cls.conn = mcp_web_server.WebConnector(cls.base, ENDPOINT, cls.map_path)

    @classmethod
    def tearDownClass(cls):
        cls.qt.kill()
        cls.qt.wait()
        cls.qt.stdout.close()
        cls.server.shutdown()
        cls.server.server_close()
        cls.tmp.cleanup()

    def test_1_map(self):
        screens = self.data["объекты"]
        self.assertIn("/admin/", screens)
        self.assertIn("/", screens)
        editor = screens["/admin/"]
        actions = {a["имя"]: a for a in editor["действия"]}
        self.assertEqual((actions["Сохранить"]["вид"], actions["Сохранить"]["риск"]), ("изменение", "запись"))
        self.assertNotEqual(actions["Вернуть исходный вид"]["риск"], "нет")
        names = {f["имя"] for form in editor["формы"] for f in form["поля"]}
        self.assertTrue({"title", "subtitle", "promo_show", "promo", "hours", "theme", "services"} <= names)
        self.assertFalse(any(f["пд"] for form in editor["формы"] for f in form["поля"]))
        # разведка ничего не сохранила
        self.assertEqual(self.server.store.snapshot()["version"], self.version0)

    def test_2_change_title_after_approval(self):
        self.assertIn("не подтверждено", self.conn.act("/admin/", "Сохранить", {"title": "X"})["ошибка"])
        data = json.loads(self.map_path.read_text(encoding="utf-8"))
        web_scout.confirm_action(data, "/admin/", "Сохранить")
        web_scout.save(data, self.map_path)
        done = self.conn.act("/admin/", "Сохранить", {"title": "Автосервис «Мотор»: зимняя резина"})
        self.assertTrue(done["выполнено"], done)
        state = self.server.store.snapshot()
        self.assertEqual(state["content"]["title"], "Автосервис «Мотор»: зимняя резина")
        self.assertEqual(state["content"]["hours"], ls.DEFAULTS["hours"])  # остальные поля не тронуты
        self.assertEqual(state["history"][0]["изменено"], "Заголовок")

    def test_3_theme_and_hide_promo(self):
        done = self.conn.act("/admin/", "Сохранить", {"theme": "Зелёная", "promo_show": False})
        self.assertTrue(done["выполнено"], done)
        content = self.server.store.snapshot()["content"]
        self.assertEqual((content["theme"], content["promo_show"]), ("green", False))
        bad = self.conn.act("/admin/", "Сохранить", {"title": "x" * 81}, dry_run=True)
        self.assertIn("длиннее", bad["ошибка"])

    def test_4_agent_sees_current_values_and_theme_list(self):
        read = self.conn.read("/admin/")
        self.assertEqual(read["поля"]["Цветовая тема"], "Зелёная")
        self.assertEqual(read["поля"]["Заголовок"], "Автосервис «Мотор»: зимняя резина")
        card = self.conn.describe_object("/admin/") if hasattr(self.conn, "describe_object") else None
        import map_format
        card = card or map_format.object_card(self.conn.map(), "/admin/")
        self.assertIn("«Цветовая тема» · значения: Синяя, Зелёная, Оранжевая, Тёмная, Красная, Бордовая", card)


if __name__ == "__main__":
    unittest.main()
