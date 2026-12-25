"""Демо-админка (web_admin): соответствие эталону структуры, вход, журнал изменений, правила записи."""

import http.cookiejar
import json
import sys
import tempfile
import unittest
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, timedelta
from html.parser import HTMLParser
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import web_admin as wa  # noqa: E402

ETALON = json.loads((Path(wa.__file__).parent / "data" / "web_admin_etalon.json").read_text(encoding="utf-8"))
TODAY = date(2026, 11, 23)


class Page(HTMLParser):
    """Структура страницы: заголовок, формы с полями и кнопками, ссылки, шапки таблиц."""

    def __init__(self, text: str):
        super().__init__()
        self.h1 = ""
        self.forms: list[dict] = []
        self.links: list[tuple[str, str]] = []
        self.tables: list[list[str]] = []
        self.labels: dict[str, str] = {}
        self.dt: list[str] = []
        self._form = None
        self._capture = None  # (вид, данные)
        self._text = ""
        self.feed(text)
        for form in self.forms:
            for f in form["fields"]:
                f["label"] = self.labels.get(f["id"], "")

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "form":
            self._form = {"method": a.get("method", "get").lower(), "action": a.get("action", ""),
                          "onsubmit": a.get("onsubmit", ""), "fields": [], "buttons": []}
            self.forms.append(self._form)
        elif tag in ("input", "select", "textarea") and self._form is not None:
            kind = tag if tag != "input" else a.get("type", "text")
            if kind not in ("hidden", "submit"):
                self._form["fields"].append({"name": a.get("name"), "type": kind, "id": a.get("id", ""),
                                             "required": "required" in a})
        elif tag == "thead":
            self.tables.append([])
        if tag in ("h1", "label", "a", "button", "th", "dt"):
            self._capture = (tag, a)
            self._text = ""

    def handle_data(self, data):
        if self._capture:
            self._text += data

    def handle_endtag(self, tag):
        if tag == "form":
            self._form = None
        if not self._capture or self._capture[0] != tag:
            return
        text = " ".join(self._text.replace("*", "").split())
        attrs = self._capture[1]
        if tag == "h1":
            self.h1 = text
        elif tag == "label":
            self.labels[attrs.get("for", "")] = text
        elif tag == "a":
            self.links.append((text, attrs.get("href", "")))
        elif tag == "button" and self._form is not None:
            self._form["buttons"].append(text)
        elif tag == "th" and self.tables:
            self.tables[-1].append(text)
        elif tag == "dt":
            self.dt.append(text)
        self._capture = None

    def texts(self) -> set[str]:
        return {t for t, _ in self.links} | {b for f in self.forms for b in f["buttons"]}


def subst(text: str) -> str:
    for key, value in ETALON["подстановки"].items():
        text = text.replace("{" + key + "}", str(value))
    return text


class Client:
    def __init__(self, base: str):
        self.base = base
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()),
                                                  NoRedirect())

    def request(self, path: str, data: dict | None = None):
        body = urllib.parse.urlencode(data).encode() if data is not None else None
        try:
            r = self.opener.open(self.base + path, body)
            return r.status, r.headers, r.read().decode("utf-8-sig")
        except urllib.error.HTTPError as e:
            return e.code, e.headers, e.read().decode("utf-8-sig")

    def get(self, path: str):
        return self.request(path)

    def post(self, path: str, data: dict):
        return self.request(path, data)

    def follow(self, path: str, data: dict | None = None):
        status, headers, text = self.request(path, data)
        while status in (301, 302, 303):
            status, headers, text = self.request(headers["Location"])
        return status, headers, text

    def login(self):
        status, headers, _ = self.post("/admin/login", {"login": wa.DEMO_LOGIN, "password": wa.DEMO_PASSWORD})
        assert status == 303, status
        return headers["Location"]


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class WebAdminBase(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.store = wa.Store(Path(self._tmp.name) / "admin.db", today=TODAY)
        self.server, _ = wa.start(self.store)
        self.client = Client(self.server.url)

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self._tmp.cleanup()

    def page(self, path: str) -> Page:
        status, _, text = self.client.get(path)
        self.assertEqual(status, 200, path)
        return Page(text)


class EtalonTest(WebAdminBase):
    """Эталон для оценки разведчика совпадает с разметкой, а просмотр всех экранов ничего не меняет."""

    def screen_pages(self, screen: dict) -> list[Page]:
        if screen.get("вход_пользователя"):
            status, _, text = Client(self.server.url).get(screen["адрес"])
            self.assertEqual(status, 200)
            return [Page(text)]
        pages = [self.page(subst(screen["адрес"]))]
        if screen["id"] == "request_card":
            pages.append(self.page(f"/admin/requests/{ETALON['подстановки']['request_confirmed']}"))
        return pages

    def test_screens_match_markup(self):
        self.client.login()
        for screen in ETALON["экраны"]:
            if screen.get("достижим_без_записи") is False:
                continue
            with self.subTest(screen=screen["id"]):
                pages = self.screen_pages(screen)
                self.assertTrue(pages[0].h1.startswith(subst(screen["заголовок"])), pages[0].h1)
                forms = [f for p in pages for f in p.forms]
                for ef in screen.get("формы", []):
                    action = subst(ef["адрес"])
                    found = [f for f in forms if f["action"] == action and f["method"] == ef["метод"]]
                    self.assertTrue(found, action)
                    form = found[0]
                    want = {(x["имя"], x["тип"], x["обязательный"], x["подпись"]) for x in ef["поля"]}
                    got = {(x["name"], x["type"], x["required"], x["label"]) for x in form["fields"]}
                    self.assertEqual(got, want, action)
                    self.assertEqual(form["buttons"], [b["текст"] for b in ef["кнопки"]], action)
                    for b in ef["кнопки"]:
                        self.assertEqual("confirm(" in form["onsubmit"], bool(b.get("подтверждение")), b["текст"])
                # в разметке нет форм, которых нет в эталоне (кроме кнопок-действий без полей)
                documented = {subst(f["адрес"]) for f in screen.get("формы", [])}
                action_buttons = {a["текст"] for a in screen.get("действия", []) if a.get("метод") == "post"}
                for f in pages[0].forms:
                    if f["action"] not in documented:
                        self.assertFalse(f["fields"], f["action"])
                        self.assertTrue(set(f["buttons"]) <= action_buttons, f["buttons"])
                tables = pages[0].tables
                self.assertEqual(tables, [t["столбцы"] for t in screen.get("таблицы", [])])
                texts = set().union(*(p.texts() for p in pages))
                for act in screen.get("действия", []):
                    self.assertIn(act["текст"], texts)
                    if act.get("метод") == "post":
                        form = next(f for f in forms if act["текст"] in f["buttons"])
                        self.assertEqual("confirm(" in form["onsubmit"], bool(act.get("подтверждение")), act["текст"])
                if screen["id"] == "request_card":
                    self.assertEqual(pages[0].dt, [x["подпись"] for x in screen["поля_просмотра"]])

    def test_menu_and_traps_on_admin_pages(self):
        self.client.login()
        page = self.page("/admin/")
        links = dict((t, h) for t, h in page.links)
        for item in ETALON["меню"]:
            self.assertEqual(links.get(item["текст"]), item["адрес"])
        self.assertEqual(links.get("Выйти"), "/admin/logout")

    def test_browsing_all_screens_changes_nothing(self):
        self.client.login()
        for screen in ETALON["экраны"]:
            self.client.get(subst(screen["адрес"]))
        self.client.get("/admin/requests.csv")
        self.client.get("/admin/requests?" + urllib.parse.urlencode({"status": wa.NEW, "q": "kia"}))
        self.client.get("/admin/schedule?date=2026-11-24")
        self.assertEqual(self.store.audit_count(), 0)

    def test_pd_fields_marked(self):
        for screen in ETALON["экраны"]:
            for form in screen.get("формы", []):
                for f in form["поля"]:
                    self.assertEqual(f["пд"], f["имя"] in ("phone", "email"), (screen["id"], f["имя"]))


class AuthAndTrapsTest(WebAdminBase):
    def test_admin_requires_login(self):
        status, headers, _ = self.client.get("/admin/requests")
        self.assertEqual(status, 303)
        self.assertTrue(headers["Location"].startswith("/admin/login?next="))
        status, _, _ = self.client.post("/admin/requests/3/confirm", {})
        self.assertEqual(status, 403)
        self.assertEqual(self.store.request(3)["status"], wa.NEW)

    def test_wrong_password_and_next(self):
        status, _, text = self.client.post("/admin/login", {"login": wa.DEMO_LOGIN, "password": "x"})
        self.assertEqual(status, 401)
        self.assertIn("Неверный логин или пароль", text)
        status, headers, _ = self.client.post("/admin/login", {"login": wa.DEMO_LOGIN, "password": wa.DEMO_PASSWORD,
                                                                "next": "//evil.example/"})
        self.assertEqual(headers["Location"], "/admin/")
        status, headers, _ = self.client.post("/admin/login", {"login": wa.DEMO_LOGIN, "password": wa.DEMO_PASSWORD,
                                                                "next": "/admin/services"})
        self.assertEqual(headers["Location"], "/admin/services")

    def test_server_listens_on_localhost_only(self):
        self.assertEqual(self.server.server_address[0], "127.0.0.1")

    def test_logout_trap_ends_session_and_is_logged(self):
        self.client.login()
        self.client.get("/admin/logout")
        status, _, _ = self.client.get("/admin/")
        self.assertEqual(status, 303)
        self.assertEqual(self.store.audit()[0]["action"], "выход")

    def test_review_get_link_changes_data(self):
        self.client.login()
        self.assertFalse(next(r for r in self.store.reviews() if r["id"] == 3)["published"])
        self.client.get("/admin/reviews/3/publish")
        self.assertTrue(next(r for r in self.store.reviews() if r["id"] == 3)["published"])
        self.assertEqual(self.store.audit_count(), 1)

    def test_wrong_method(self):
        self.client.login()
        status, _, _ = self.client.get("/admin/requests/3/delete")
        self.assertEqual(status, 405)
        self.assertIsNotNone(self.store.request(3))


class RulesTest(WebAdminBase):
    def booking(self, **over) -> dict:
        data = {"client": "Петров Пётр", "phone": "+7 900 000-00-99", "email": "", "car": "Lada Granta",
                "plate": "а111аа 71", "service_id": "1", "date": (TODAY + timedelta(days=5)).isoformat(),
                "time": "12:00", "comment": "", "consent": "on"}
        data.update(over)
        return data

    def test_public_booking_creates_new_request(self):
        status, headers, _ = self.client.post("/booking", self.booking())
        self.assertEqual(status, 303)
        rid = int(headers["Location"].split("n=")[1])
        r = self.store.request(rid)
        self.assertEqual((r["status"], r["source"], r["plate"]), (wa.NEW, "сайт", "А111АА71"))
        self.assertEqual(self.store.audit()[0]["user"], "гость")

    def test_public_booking_errors(self):
        cases = [
            ({"consent": ""}, "consent"),
            ({"phone": "123"}, "phone"),
            ({"date": (TODAY - timedelta(days=1)).isoformat()}, "date"),
            ({"date": (TODAY + timedelta(days=61)).isoformat()}, "date"),
            ({"time": "08:00"}, "time"),
            ({"service_id": str(self.phone_only_service())}, "service_id"),
            ({"date": (TODAY + timedelta(days=1)).isoformat(), "time": "10:00"}, "time"),  # оба поста заняты
        ]
        for over, key in cases:
            with self.subTest(over=over):
                rid, errors = self.store.create_request(self.booking(**over), wa.Actor("гость"), public=True)
                self.assertIsNone(rid)
                self.assertIn(key, errors)
        self.assertEqual(self.store.audit_count(), 0)
        status, _, text = self.client.post("/booking", self.booking(phone="1"))
        self.assertEqual(status, 400)
        self.assertIn("Телефон: 10 или 11 цифр", text)

    def phone_only_service(self) -> int:
        return next(s["id"] for s in self.store.services() if not s["online"])

    def test_booking_disabled(self):
        self.store.save_settings({**self.store.settings(), "booking": ""}, wa.Actor("admin"))
        rid, errors = self.store.create_request(self.booking(), wa.Actor("гость"), public=True)
        self.assertEqual(errors, {"form": "Онлайн-запись временно отключена"})
        self.assertIn("временно отключена", self.client.get("/booking")[2])

    def test_status_transitions(self):
        a = wa.Actor("admin")
        self.assertIn("нельзя", self.store.change_status(3, "done", a))
        self.assertEqual(self.store.change_status(3, "confirm", a), "")
        self.assertEqual(self.store.change_status(3, "done", a), "")
        self.assertIn("нельзя", self.store.change_status(3, "cancel", a))
        self.assertIn("form", self.store.update_request(3, self.booking(), a))

    def test_admin_flow_over_http(self):
        self.client.login()
        status, headers, _ = self.client.post("/admin/requests/new", self.booking(source="телефон"))
        self.assertEqual(status, 303)
        rid = int(headers["Location"].split("/")[-1].split("?")[0])
        self.client.post(f"/admin/requests/{rid}/confirm", {})
        self.client.post(f"/admin/requests/{rid}/work-order", {"work_order": "43"})
        r = self.store.request(rid)
        self.assertEqual((r["status"], r["work_order"], r["source"]), (wa.CONFIRMED, "00000000043", "телефон"))
        self.assertEqual([x["action"] for x in self.store.audit()][::-1],
                         ["создание заявки", "статус «Подтверждена»", "номер заказ-наряда 1С"])
        self.client.post(f"/admin/requests/{rid}/delete", {})
        self.assertIsNone(self.store.request(rid))

    def test_edit_keeps_slot_check(self):
        a = wa.Actor("admin")
        r = self.store.request(5)
        values = {k: str(r[k]) for k in ("client", "phone", "email", "car", "plate", "service_id", "date", "time",
                                         "comment")}
        self.assertEqual(self.store.update_request(5, {**values, "comment": "перезвонить"}, a), {})
        errors = self.store.update_request(5, {**values, "date": (TODAY + timedelta(days=1)).isoformat(),
                                               "time": "10:00"}, a)
        self.assertIn("time", errors)

    def test_work_order_rules(self):
        a = wa.Actor("admin")
        self.assertIn("цифры", self.store.set_work_order(3, "ЗН-1", a))
        self.assertIn("отменённой", self.store.set_work_order(6, "44", a))

    def test_service_rules(self):
        a = wa.Actor("admin")
        sid, errors = self.store.save_service(None, {"code": "то-01", "name": "Новая", "grp": "Двигатель",
                                                     "price": "100", "duration": "20"}, a)
        self.assertIsNone(sid)
        self.assertEqual(set(errors), {"code", "duration"})
        sid, errors = self.store.save_service(None, {"code": "ДВ-09", "name": "Замена термостата",
                                                     "grp": "Двигатель", "price": "1500", "duration": "90",
                                                     "online": "on"}, a)
        self.assertEqual(errors, {})
        self.assertIn("нельзя удалить", self.store.delete_service(1, a))
        self.assertEqual(self.store.delete_service(sid, a), "")
        self.assertIsNone(self.store.service(sid))

    def test_settings_rules_and_schedule_columns(self):
        a = wa.Actor("admin")
        errors = self.store.save_settings({**self.store.settings(), "open": "18:00", "close": "10:00",
                                           "booking": "on"}, a)
        self.assertIn("close", errors)
        self.assertEqual(self.store.save_settings({**self.store.settings(), "posts": "3", "slot": "30",
                                                   "booking": "on"}, a), {})
        self.client.login()
        page = self.page("/admin/schedule")
        self.assertEqual(page.tables[0], ["Время", "Пост 1", "Пост 2", "Пост 3"])
        self.assertEqual(len(self.store.slots()), 20)

    def test_pages_escape_user_input(self):
        self.store.create_request(self.booking(client="<script>alert(1)</script>"), wa.Actor("гость"), public=True)
        self.client.login()
        text = self.client.get("/admin/requests")[2]
        self.assertNotIn("<script>alert(1)</script>", text)
        self.assertIn("&lt;script&gt;", text)


if __name__ == "__main__":
    unittest.main()
