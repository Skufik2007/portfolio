"""Выбор блока на вкладке сайта Alt + кликом: номер блока, сервер просмотра, приём в приложении (план_выбор_блока.md)."""

import json
import shutil
import sys
import tempfile
import threading
import unittest
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))

import site_files as sf  # noqa: E402
import site_preview  # noqa: E402

AVTODOK = HERE / "data" / "site_avtodok"
SHINNY = HERE / "data" / "site_shinny_dvor"


class PickTest(unittest.TestCase):
    def test_heading_with_id(self):
        got = sf.pick(AVTODOK, "contacts.html", "h1", "Контакты и запись на сервис", 0)
        self.assertEqual((got["блок"], got["вид"]), ("#contacts-title", "заголовок"))

    def test_list_item_gives_list_block(self):
        got = sf.pick(AVTODOK, "contacts.html", "span", "Суббота", 0)
        self.assertEqual(got["блок"], "ul-2")
        self.assertIn("Суббота", got["текст"])

    def test_table_cell(self):
        got = sf.pick(SHINNY, "ceny.html", "td", "Балансировка одного колеса", 0)
        self.assertEqual(got["вид"], "ячейка таблицы")
        self.assertTrue(got["блок"].startswith("td-"))

    def test_repeated_text_uses_nth(self):
        first = sf.pick(AVTODOK, "index.html", "a", "Записаться на сервис", 0)
        second = sf.pick(AVTODOK, "index.html", "a", "Записаться на сервис", 1)
        self.assertNotEqual(first["блок"], second["блок"])

    def test_pd_masked_and_unknown(self):
        got = sf.pick(AVTODOK, "contacts.html", "a", "+7 (000) 000-00-00", 0)
        self.assertNotIn("+7 (000)", got["текст"])
        self.assertIsNone(sf.pick(AVTODOK, "contacts.html", "p", "Такого текста нет", 0))

    def test_image_by_src(self):
        got = sf.pick(AVTODOK, "index.html", "img", "images/hero-garage.svg", 0)
        self.assertEqual(got["вид"], "картинка")
        self.assertIn("hero-garage.svg", got["текст"])

    def test_container_by_id(self):
        got = sf.pick(AVTODOK, "index.html", "section", "", 0, el_id="advantages")
        self.assertEqual((got["блок"], got["вид"]), ("#advantages", "контейнер"))
        self.assertEqual(got["текст"], "Почему выбирают АвтоДок")  # заголовок внутри раздела

    def test_container_by_class_and_nth(self):
        first = sf.pick(AVTODOK, "index.html", "div", "", 0, cls="container")
        second = sf.pick(AVTODOK, "index.html", "div", "", 1, cls="container")
        self.assertEqual((first["блок"], second["блок"]), ("div-6", "div-8"))  # div.container без других классов
        self.assertIsNone(sf.pick(AVTODOK, "index.html", "div", "", 0, cls="нет-такого"))
        self.assertTrue(sf.pick_text(first).startswith("index.html, контейнер div-6 «"))

    def test_link_text(self):
        got = sf.pick(AVTODOK, "index.html", "h1", "Автосервис полного цикла в Туле", 0)
        self.assertEqual(sf.pick_text(got), "index.html, заголовок #hero-title «Автосервис полного цикла в Туле»: ")
        long = dict(got, текст="а" * 100)
        self.assertIn("…»: ", sf.pick_text(long))


class PreviewPickTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.folder = Path(self.tmp.name) / "site"
        shutil.copytree(AVTODOK, self.folder)
        self.server = site_preview.PreviewServer(self.folder, 0)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.tmp.cleanup()

    def get(self, **query):
        url = f"http://127.0.0.1:{self.server.server_address[1]}/__site/pick?" + urllib.parse.urlencode(query)
        with urllib.request.urlopen(url) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def test_endpoint(self):
        got = self.get(file="contacts.html", tag="h1", text="Контакты и запись на сервис", n=0)
        self.assertEqual(got["блок"], "#contacts-title")
        self.assertTrue(got["ссылка"].startswith("contacts.html, заголовок #contacts-title «"))
        self.assertIn("ошибка", self.get(file="contacts.html", tag="p", text="нет такого", n=0))
        self.assertIn("ошибка", self.get(file="../secret.txt", tag="p", text="x", n=0))

    def test_endpoint_container(self):
        got = self.get(file="index.html", tag="section", id="hero", cls="hero", n=0)
        self.assertEqual((got["блок"], got["вид"]), ("#hero", "контейнер"))
        got = self.get(file="index.html", tag="div", id="", cls="container", n=1)
        self.assertEqual(got["блок"], "div-8")

    def test_live_js_has_pick(self):
        self.assertIn("altKey", site_preview.LIVE_JS)
        self.assertIn("__site_pick ", site_preview.LIVE_JS)
        self.assertIn("/__site/pick?", site_preview.LIVE_JS)


class AppPickTest(unittest.TestCase):
    def test_parse_pick(self):
        from desktop.modules.browser import parse_pick

        msg = "__site_pick " + json.dumps({"ссылка": "index.html, заголовок #hero-title «А»: "}, ensure_ascii=False)
        self.assertEqual(parse_pick(msg, "http://127.0.0.1:8767/index.html"), "index.html, заголовок #hero-title «А»: ")
        self.assertIsNone(parse_pick(msg, "https://example.com/"))  # чужая страница ничего не подставит
        self.assertIsNone(parse_pick("__site_pick {битый", "http://127.0.0.1:8767/"))
        self.assertIsNone(parse_pick("обычное сообщение", "http://127.0.0.1:8767/"))

    def test_hint_mentions_block_link(self):
        import site_demo

        self.assertIn("ссылки на блок", site_demo.SITE["подсказка_исполнителю"])


if __name__ == "__main__":
    unittest.main()
