"""Исполнитель действий веба и MCP-сервер веба: проверка по карте, разрешение человеком, запись и чтение на стенде."""

import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import web_actions as wx  # noqa: E402
import web_scout  # noqa: E402

BASE = "http://127.0.0.1:9/"


def obj_with(action_kind="создание", fields=None):
    fields = fields or [
        {"имя": "code", "синоним": "Код", "тип": "text", "обязательный": True, "пд": False,
         "ограничения": {"pattern": "[А-ЯA-Z]{2}-[0-9]{2}", "maxlength": "5"}},
        {"имя": "price", "синоним": "Цена, руб.", "тип": "number", "обязательный": True, "пд": False,
         "ограничения": {"min": "1", "max": "1000000"}},
        {"имя": "grp", "синоним": "Группа", "тип": "select", "обязательный": True, "пд": False,
         "значения": ["Выберите группу", "Двигатель", "Электрика"]},
        {"имя": "online", "синоним": "Показывать на сайте", "тип": "checkbox", "обязательный": False, "пд": False},
    ]
    action = {"имя": "Сохранить", "вид": action_kind, "риск": "запись", "источник": "структура", "подтверждено": True,
              "как": {"метод": "post", "адрес": "/services/new", "кнопка": "Сохранить", "поля": [f["имя"] for f in fields]}}
    obj = {"имя": "/services/new", "формы": [{"метод": "post", "адрес": "/services/new", "поля": fields,
                                               "кнопки": ["Сохранить"]}], "действия": [action]}
    return obj, action


class CheckTest(unittest.TestCase):
    def test_valid_plan(self):
        obj, action = obj_with()
        plan = wx.check(BASE, obj, action, {"code": "ДВ-09", "price": 1500, "grp": "двиг", "online": True})
        self.assertEqual(plan["экран"], BASE + "services/new")
        self.assertEqual(plan["значения"]["Код"], "ДВ-09")

    def test_errors(self):
        obj, action = obj_with()
        cases = [
            ({"code": "ДВ-09", "price": 1}, "Группа"),                      # обязательное при создании
            ({"code": "x", "price": 1, "grp": "Электрика"}, "шаблон"),
            ({"code": "ДВ-09", "price": 0, "grp": "Электрика"}, "меньше 1"),
            ({"code": "ДВ-09", "price": "дорого", "grp": "Электрика"}, "числом"),
            ({"code": "ДВ-09", "price": 5, "grp": "Кузов"}, "нет значения"),
            ({"code": "ДВ-09", "price": 5, "grp": "Электрика", "secret": 1}, "нет полей"),
        ]
        for values, text in cases:
            with self.subTest(values=values):
                self.assertIn(text, wx.check(BASE, obj, action, values).get("ошибка", ""))

    def test_edit_needs_id_but_not_all_required(self):
        obj, action = obj_with("изменение")
        obj["имя"] = "/services/{id}/edit"
        action["как"]["адрес"] = obj["формы"][0]["адрес"] = "/services/{id}/edit"
        self.assertIn("id", wx.check(BASE, obj, action, {"price": 10})["ошибка"])
        plan = wx.check(BASE, obj, action, {"id": 4, "price": 10})
        self.assertEqual(plan["экран"], BASE + "services/4/edit")

    def test_get_trap_not_executed(self):
        obj, action = obj_with("изменение")
        action.update(ловушка=True, как={"метод": "get", "адрес": "/r/{id}/hide"})
        self.assertIn("ссылкой", wx.check(BASE, obj, action, {})["ошибка"])

    def test_confirm_action_and_carry_over(self):
        obj, action = obj_with()
        action["подтверждено"] = False
        data = {"объекты": {"/services/new": {**obj, "синоним": "Новая услуга", "хеш": "h"}}}
        web_scout.confirm_action(data, "Новая услуга", "сохранить")
        self.assertTrue(data["объекты"]["/services/new"]["действия"][0]["подтверждено"])
        with self.assertRaises(KeyError):
            web_scout.confirm_action(data, "/services/new", "Удалить")

    def test_cannot_allow_irreversible_trap_download_or_read(self):
        cases = [({"риск": "необратимо"}, "необратимое"),
                 ({"ловушка": True, "как": {"метод": "get", "адрес": "/r/{id}/hide"}}, "ссылка"),
                 ({"вид": "чтение", "риск": "нет", "как": {"метод": "get", "адрес": "/r.csv", "скачивание": True}},
                  "скачивание"),
                 ({"вид": "чтение", "риск": "нет", "как": {"метод": "get", "адрес": "/r"}}, "чтение")]
        for change, text in cases:
            with self.subTest(text=text):
                obj, action = obj_with()
                action.update(подтверждено=False, **change)
                self.assertIn(text, web_scout.not_allowable(action))
                data = {"объекты": {"/services/new": obj}}
                with self.assertRaises(ValueError):
                    web_scout.confirm_action(data, "/services/new", "Сохранить")
                self.assertFalse(action["подтверждено"])
                web_scout.confirm_action(data, "/services/new", "Сохранить", approved=False)  # снять можно
        obj, action = obj_with()
        self.assertIsNone(web_scout.not_allowable(action))

    def test_compare_maps(self):
        def screen(name, h, approved=()):
            return {"хеш": h, "действия": [{"имя": a, "подтверждено": a in approved} for a in ("Сохранить", "Удалить")]}
        old = {"объекты": {"/a": screen("/a", "1", ["Сохранить"]), "/b": screen("/b", "2", ["Сохранить"]),
                           "/c": screen("/c", "3")}}
        new = {"объекты": {"/a": screen("/a", "1", ["Сохранить"]), "/b": screen("/b", "X"), "/d": screen("/d", "4")}}
        diff = web_scout.compare(old, new)
        self.assertEqual((diff["новые"], diff["исчезли"], diff["изменены"]), (["/d"], ["/c"], ["/b"]))
        self.assertEqual(diff["сняты_разрешения"], ["/b: Сохранить"])
        self.assertTrue(web_scout.compare(None, new)["первая"])


def _qt_available() -> bool:
    try:
        import PySide6.QtWebEngineWidgets  # noqa: F401
        return True
    except ImportError:
        return False


@unittest.skipUnless(_qt_available(), "нет QtWebEngine")
class StandTest(unittest.TestCase):
    """Разведка демо-админки, разрешение действий, запись и чтение через подключение веба (окно Qt на ~15 с)."""

    @classmethod
    def setUpClass(cls):
        import web_cdp
        import web_cdp_probe
        cls._tmp = tempfile.TemporaryDirectory()
        cls._stand = web_cdp_probe.stand()
        cls.store, cls.base, _ = cls._stand.__enter__()
        with web_cdp.Page.open(cls.base, web_cdp_probe.PROBE_ENDPOINT) as page:
            web_cdp_probe.login(page, cls.base)
            data = web_scout.scan(web_scout.CdpBrowser(page), cls.base + "/", start=["/admin/"])
        cls.map_path = Path(cls._tmp.name) / "web_map.json"
        web_scout.save(data, cls.map_path)
        import mcp_web_server
        cls.conn = mcp_web_server.WebConnector(cls.base + "/", web_cdp_probe.PROBE_ENDPOINT, cls.map_path)
        cls.audit0 = cls.store.audit_count()

    @classmethod
    def tearDownClass(cls):
        cls._stand.__exit__(None, None, None)
        cls._tmp.cleanup()

    def approve(self, screen, action):
        data = json.loads(self.map_path.read_text(encoding="utf-8"))
        web_scout.confirm_action(data, screen, action)
        web_scout.save(data, self.map_path)

    def test_1_not_approved_and_irreversible(self):
        self.assertIn("не подтверждено", self.conn.act("/admin/requests/{id}", "Подтвердить", {"id": 3})["ошибка"])
        with self.assertRaises(ValueError):
            self.approve("/admin/requests/{id}", "Удалить")
        # разрешение, вписанное в файл карты в обход confirm_action, исполнитель всё равно не выполняет
        data = json.loads(self.map_path.read_text(encoding="utf-8"))
        next(a for a in data["объекты"]["/admin/requests/{id}"]["действия"] if a["имя"] == "Удалить")["подтверждено"] = True
        web_scout.save(data, self.map_path)
        self.assertIn("Необратимое", self.conn.act("/admin/requests/{id}", "Удалить", {"id": 3})["ошибка"])
        self.assertIsNotNone(self.store.request(3))

    def test_2_confirm_request_and_link_work_order(self):
        self.approve("/admin/requests/{id}", "Подтвердить")
        self.approve("/admin/requests/{id}", "Сохранить номер")
        plan = self.conn.act("/admin/requests/{id}", "Подтвердить", {"id": 3}, dry_run=True)
        self.assertEqual(plan["проверка"], "пройдена по карте")
        self.assertEqual(self.store.request(3)["status"], "Новая")
        done = self.conn.act("/admin/requests/{id}", "Подтвердить", {"id": 3})
        self.assertTrue(done["выполнено"], done)
        self.assertEqual(self.store.request(3)["status"], "Подтверждена")
        again = self.conn.act("/admin/requests/{id}", "Подтвердить", {"id": 3})  # кнопки уже нет
        self.assertIn("ошибка", again)
        done = self.conn.act("/admin/requests/{id}", "Сохранить номер", {"id": 3, "work_order": "43"})
        self.assertTrue(done["выполнено"], done)
        self.assertEqual(self.store.request(3)["work_order"], "00000000043")
        bad = self.conn.act("/admin/requests/{id}", "Сохранить номер", {"id": 3, "work_order": "ЗН-1"}, dry_run=True)
        self.assertIn("шаблон", bad["ошибка"])

    def test_3_create_service(self):
        self.approve("/admin/services/new", "Сохранить")
        values = {"code": "ДВ-09", "name": "Замена термостата", "grp": "Двигатель", "price": 1500, "duration": 90,
                  "online": True}
        done = self.conn.act("Новая услуга", "Сохранить", values)
        self.assertTrue(done["выполнено"], done)
        created = next(s for s in self.store.services() if s["code"] == "ДВ-09")
        self.assertEqual((created["price"], created["duration"], created["online"]), (1500, 90, 1))
        dup = self.conn.act("Новая услуга", "Сохранить", values)  # сервер: код уже есть
        self.assertFalse(dup["выполнено"])
        self.assertTrue(any("уже есть" in e for e in dup["ошибки"]), dup)

    def test_4_pd_not_written_or_read(self):
        self.approve("/admin/requests/{id}/edit", "Сохранить")
        self.assertIn("персональными", self.conn.act("/admin/requests/{id}/edit", "Сохранить",
                                                      {"id": 5, "phone": "+7 999 000-00-00"})["ошибка"])
        rows = self.conn.read("/admin/requests", {"Статус": "Новая"})
        self.assertNotIn("Телефон", rows["столбцы"])
        self.assertTrue(rows["строки"] and all(r["Статус"] == "Новая" for r in rows["строки"]))
        self.assertNotIn("+7 900", json.dumps(rows, ensure_ascii=False))
        card = self.conn.read("/admin/requests/{id}", {"id": 4})
        self.assertEqual(card["поля"]["Клиент"], "Иванов Сергей Петрович")
        self.assertNotIn("Телефон", card["поля"])
        self.assertIn("ошибка", self.conn.read("/admin/requests", fields=["Телефон"]))
        found = self.conn.read("/admin/requests", {"q": "Kia"})
        self.assertEqual([r["Автомобиль"] for r in found["строки"]], ["Kia Rio"])

    def test_5_journal_counts_only_performed(self):
        # подтверждение заявки, номер заказ-наряда, новая услуга; отказы сервера в журнал не пишутся
        self.assertEqual(self.store.audit_count() - self.audit0, 3)


if __name__ == "__main__":
    unittest.main()
