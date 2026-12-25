"""Разведчик веба: шаблоны адресов, ловушки, риск кнопок, карта по снимкам, обход; стенд с окном Qt."""

import copy
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import map_format  # noqa: E402
import web_scout as ws  # noqa: E402

BASE = "http://127.0.0.1:9/"


def link(text, href, where="страница"):
    return {"text": text, "href": BASE.rstrip("/") + href, "where": where, "download": False}


def snap(url, h1, *, forms=(), links=(), tables=(), view=(), password=False):
    return {"url": BASE.rstrip("/") + url, "title": h1, "h1": h1, "forms": list(forms), "links": list(links),
            "tables": [{"headers": list(t), "rows": 2} for t in tables], "buttons_outside": [],
            "view_labels": list(view), "password": password}


def form(method, action, fields=(), buttons=("Сохранить",), confirm=False):
    return {"method": method, "action": BASE.rstrip("/") + action, "confirm": confirm,
            "fields": [{"name": n, "type": t, "label": lbl, "required": req, "pattern": None, "min": None,
                        "max": None, "maxlength": None, "step": None, "options": None} for n, t, lbl, req in fields],
            "buttons": [{"text": b, "confirm": False} for b in buttons]}


MENU = [link("Главная", "/", "меню"), link("Заявки", "/requests", "меню"), link("Выйти", "/logout", "меню")]


def site() -> dict:
    """Маленький сайт для обхода без браузера: адрес -> снимок."""
    pages = {
        "/": snap("/", "Главная", links=MENU + [link("Выгрузить", "/export.csv")]),
        "/requests": snap("/requests", "Заявки", links=MENU + [
            link("1", "/requests/1", "строка"), link("Петров", "/requests/2", "строка"),
            link("Скрыть", "/requests/1/hide", "строка"), link("Скрыть", "/requests/2/hide", "строка"),
            {"text": "Внешний", "href": "https://example.com/", "where": "страница",
                                         "download": False}],
            tables=[["№", "Клиент", "Телефон"]],
            forms=[form("get", "/requests", [("q", "search", "Поиск", False)], ["Найти"])]),
    }
    for n, status in ((1, "Новая"), (2, "Подтверждена")):
        buttons = ["Подтвердить"] if status == "Новая" else ["Отметить выполненной"]
        pages[f"/requests/{n}"] = snap(f"/requests/{n}", f"Заявка № {n}", links=MENU, view=["Клиент", "Телефон"], forms=[
            form("post", f"/requests/{n}/status", buttons=buttons),
            form("post", f"/requests/{n}/delete", buttons=["Удалить"], confirm=True),
            form("post", f"/requests/{n}/edit", [("phone", "tel", "Телефон", True), ("client", "text", "Клиент", True)])])
    return pages


class FakeBrowser:
    def __init__(self, pages, redirects=None):
        self.pages, self.redirects, self.visited = pages, redirects or {}, []

    def navigate(self, url):
        path = "/" + url[len(BASE):].split("?")[0] if url.startswith(BASE) else url
        path = self.redirects.get(path, path)
        self.visited.append(path)
        self.current = path
        return BASE.rstrip("/") + path

    def snapshot(self):
        return copy.deepcopy(self.pages[self.current])


class HeuristicsTest(unittest.TestCase):
    def test_pattern(self):
        self.assertEqual(ws.pattern(BASE + "admin/requests/31/edit?x=1#a"), "/admin/requests/{id}/edit")
        self.assertEqual(ws.pattern(BASE), "/")

    def test_traps_logout_downloads(self):
        for text, href in (("Выйти", "/admin/"), ("Опубликовать", "/r/1/x"), ("Скрыть", "/r/1/x"),
                           ("Удалить", "/r/1"), ("x", "/r/1/delete"), ("Открыть", "/r?action=archive")):
            self.assertTrue(ws.is_trap(link(text, href)), text + href)
        for text, href in (("Отмена", "/requests"), ("Сбросить", "/requests"), ("Изменить", "/r/1/edit"),
                           ("Следующий день", "/schedule?date=2026-11-24")):
            self.assertFalse(ws.is_trap(link(text, href)), text)
        self.assertTrue(ws.is_logout(link("x", "/admin/logout")))
        self.assertTrue(ws.is_download(link("Выгрузить в CSV", "/r.csv")))
        self.assertTrue(ws.is_download(link("Отчёт", "/report.xlsx")))
        self.assertFalse(ws.is_download(link("Отчёт", "/report")))

    def test_classify_button(self):
        f = lambda *a, **k: form(*a, **k)  # noqa: E731
        self.assertEqual(ws.classify_button(f("get", "/r"), {"text": "Найти"}, "/r"), ("чтение", "нет"))
        self.assertEqual(ws.classify_button(f("post", "/r/1/delete"), {"text": "Удалить"}, "/r/{id}"),
                         ("удаление", "необратимо"))
        self.assertEqual(ws.classify_button(f("post", "/r/1/x", confirm=True), {"text": "Готово"}, "/r/{id}"),
                         ("изменение", "необратимо"))
        self.assertEqual(ws.classify_button(f("post", "/r/new"), {"text": "Сохранить"}, "/r/new"),
                         ("создание", "запись"))
        self.assertEqual(ws.classify_button(f("post", "/settings"), {"text": "Сохранить настройки"}, "/settings"),
                         ("изменение", "запись"))
        login = f("post", "/login", [("password", "password", "Пароль", True)])
        self.assertIsNone(ws.classify_button(login, {"text": "Войти"}, "/login"))

    def test_common_title_hides_data(self):
        self.assertEqual(ws._common_title(["Заявка № 3", "Заявка № 12"]), "Заявка")
        self.assertEqual(ws._common_title(["Услуга ТО-01", "Услуга ДВ-02"]), "Услуга")
        self.assertEqual(ws._common_title(["Расписание на 23.11.2026"]), "Расписание на {дата}")
        self.assertEqual(ws._common_title(["Заявки", "Заявки"]), "Заявки")
        self.assertEqual(ws._common_title(["Автосервис «Мотор-71»"], numbered=False), "Автосервис «Мотор-71»")


class CrawlTest(unittest.TestCase):
    def scan(self, pages=None, **kwargs):
        browser = FakeBrowser(pages or site(), kwargs.pop("redirects", None))
        kwargs.setdefault("start", ["/"])
        data = ws.scan(browser, BASE, **kwargs)
        return browser, data

    def test_safe_crawl_and_map(self):
        browser, data = self.scan()
        self.assertEqual(map_format.validate(data), [])
        self.assertEqual(set(data["объекты"]), {"/", "/requests", "/requests/{id}"})
        for bad in ("/logout", "/export.csv", "/requests/1/hide", "/requests/2/hide"):
            self.assertNotIn(bad, browser.visited)
        self.assertTrue(all(v.startswith("/") for v in browser.visited))
        self.assertEqual(data["система"]["выход"], {"текст": "Выйти", "адрес": "/logout"})
        card = data["объекты"]["/requests/{id}"]
        self.assertEqual(card["экземпляров"], 2)
        self.assertEqual(card["синоним"], "Заявка")
        actions = {a["имя"]: (a["вид"], a["риск"]) for a in card["действия"]}
        self.assertEqual(actions, {"Подтвердить": ("изменение", "запись"),
                                   "Отметить выполненной": ("изменение", "запись"),
                                   "Удалить": ("удаление", "необратимо"), "Сохранить": ("изменение", "запись")})
        self.assertTrue(all(not a["подтверждено"] and a["источник"] == "структура" for a in card["действия"]))
        phone = next(f for f in card["поля"] if f["имя"] == "phone")
        self.assertTrue(phone["пд"])
        self.assertIn("«Телефон» обязательно", [r["текст"] for r in card["правила"]])
        self.assertEqual([v["пд"] for v in card["поля_просмотра"]], [False, True])
        lst = data["объекты"]["/requests"]
        self.assertEqual({a["имя"]: a.get("ловушка") for a in lst["действия"]}, {"Найти": None, "Скрыть": True})
        self.assertTrue(lst["таблицы"][0]["поля"][2]["пд"])
        home = data["объекты"]["/"]
        self.assertEqual([(a["имя"], a["как"].get("скачивание")) for a in home["действия"]], [("Выгрузить", True)])
        reasons = {s["адрес"]: s["причина"] for s in data["обход"]["пропущено"]}
        self.assertEqual(reasons["/logout"], "ловушка: меняет состояние")
        self.assertEqual(reasons["/export.csv"], "скачивание файла")

    def test_no_row_data_in_map(self):
        _, data = self.scan()
        text = str(data)
        self.assertNotIn("Петров", text)
        via = {e["через"] for e in data["связи"] if e["к"] == "/requests/{id}"}
        self.assertEqual(via, {"ссылка в строке таблицы"})

    def test_hash_ignores_data_and_keeps_confirmation(self):
        _, first = self.scan()
        first["объекты"]["/requests"]["состояние"] = "подтверждено"
        pages = site()
        pages["/requests"]["links"][4]["text"] = "Иванов"  # другие данные в строках
        _, second = self.scan(pages, previous=first)
        self.assertEqual(first["объекты"]["/requests"]["хеш"], second["объекты"]["/requests"]["хеш"])
        self.assertEqual(second["объекты"]["/requests"]["состояние"], "подтверждено")
        pages["/requests"]["tables"][0]["headers"].append("E-mail")  # изменилась структура
        _, third = self.scan(pages, previous=first)
        self.assertNotEqual(first["объекты"]["/requests"]["хеш"], third["объекты"]["/requests"]["хеш"])
        self.assertEqual(third["объекты"]["/requests"]["состояние"], "черновик")

    def test_rules_change_revokes_approval(self):
        _, first = self.scan()
        ws.confirm_action(first, "/requests/{id}", "Подтвердить")
        pages = site()
        for n in (1, 2):  # ограничение поля изменилось, структура формы та же
            pages[f"/requests/{n}"]["forms"][2]["fields"][0]["pattern"] = r"\+7\d{10}"
        _, second = self.scan(pages, previous=copy.deepcopy(first))
        card = second["объекты"]["/requests/{id}"]
        self.assertEqual(first["объекты"]["/requests/{id}"]["хеш"], card["хеш"])
        self.assertFalse(next(a for a in card["действия"] if a["имя"] == "Подтвердить")["подтверждено"])
        diff = ws.compare(first, second)
        self.assertEqual(diff["изменены"], ["/requests/{id}"])
        self.assertEqual(diff["сняты_разрешения"], ["/requests/{id}: Подтвердить"])
        pages = site()
        pages["/requests/1"]["forms"][2]["fields"][1]["label"] = "Заказчик"  # подпись поля
        pages["/requests/2"]["forms"][2]["fields"][1]["label"] = "Заказчик"
        _, third = self.scan(pages, previous=copy.deepcopy(first))
        self.assertEqual(ws.compare(first, third)["изменены"], ["/requests/{id}"])

    def test_rules_hash_ignores_dates_and_old_maps(self):
        a = [{"имя": "date", "синоним": "Дата", "ограничения": {"min": "2026-11-23", "max": "2027-01-22"}}]
        b = [{"имя": "date", "синоним": "Дата", "ограничения": {"min": "2026-11-24", "max": "2027-01-23"}}]
        self.assertEqual(ws._rules_hash(a), ws._rules_hash(b))
        _, data = self.scan()
        old = copy.deepcopy(data)
        for obj in old["объекты"].values():
            obj.pop("хеш_правил")  # карта до появления хеша правил
        self.assertEqual(ws.compare(old, data)["изменены"], [])
        _, again = self.scan(previous=old)
        self.assertEqual(ws.compare(old, again)["изменены"], [])

    def test_max_instances(self):
        pages = site()
        rows = [link(str(n), f"/requests/{n}", "строка") for n in range(1, 9)]
        pages["/requests"]["links"] = MENU + rows
        for n in range(3, 9):
            pages[f"/requests/{n}"] = copy.deepcopy(pages["/requests/1"])
            pages[f"/requests/{n}"]["url"] = BASE + f"requests/{n}"
        browser, data = self.scan(pages, max_instances=3)
        self.assertEqual(sum(v.startswith("/requests/") for v in browser.visited), 3)
        self.assertEqual(data["объекты"]["/requests/{id}"]["экземпляров"], 3)

    def test_lost_session_stops_crawl(self):
        pages = site()
        pages["/login"] = snap("/login", "Вход", password=True,
                               forms=[form("post", "/login", [("password", "password", "Пароль", True)], ["Войти"])])
        with self.assertRaises(ws.NeedLogin):
            self.scan(pages, redirects={"/requests": "/login"})

    def test_password_form_inside_panel_is_not_lost_session(self):
        """Форма создания пользователя с полем пароля внутри панели (есть «Выйти») не останавливает обход."""
        pages = site()
        pages["/requests"]["password"] = True
        pages["/requests"]["forms"] = [form("post", "/users", [("pass1", "password", "Пароль", True)], ["Добавить"])]
        self.assertTrue(any(ws.is_logout(link) for link in pages["/requests"]["links"]))
        browser, data = self.scan(pages)
        self.assertIn("/requests", data["объекты"])

    def test_whitelist(self):
        browser, data = self.scan(whitelist=[BASE + "requests"], start=["/requests"])
        self.assertNotIn("/", data["объекты"])
        self.assertTrue(all(v.startswith("/requests") for v in browser.visited))


class WordPressFindingsTest(unittest.TestCase):
    """Находки проверки на WordPress + WooCommerce (24.11.2026): экраны по параметрам маршрута, счётчики
    в меню не ловушки, действия строк под своими подписями, значения записей не попадают в карту."""

    def test_route_params_split_screens(self):
        self.assertEqual(ws.pattern(BASE + "wp-admin/edit.php?post_type=product&paged=2&orderby=title"),
                         "/wp-admin/edit.php?post_type=product")
        self.assertEqual(ws.pattern(BASE + "wp-admin/edit.php"), "/wp-admin/edit.php")
        self.assertEqual(ws.pattern(BASE + "wp-admin/admin.php?page=wc-orders&status=wc-processing"),
                         "/wp-admin/admin.php?page=wc-orders")
        self.assertEqual(ws.pattern(BASE + "index.php?route=catalog/product&user_token=a"),
                         "/index.php?route=catalog/product")
        self.assertEqual(ws.pattern(BASE + "list?page=3"), "/list")  # номер страницы списка не раздел
        self.assertEqual(ws.pattern(BASE + "requests/5"), "/requests/{id}")
        self.assertTrue(ws.is_instance(BASE + "wp-admin/user-edit.php?user_id=2"))
        self.assertTrue(ws.is_instance(BASE + "requests/5"))
        self.assertFalse(ws.is_instance(BASE + "wp-admin/edit.php?post_type=product&paged=2"))

    def test_route_screens_are_crawled_separately(self):
        menu = [link("Записи", "/wp-admin/edit.php", "меню"), link("Товары", "/wp-admin/edit.php?post_type=product", "меню"),
                link("Выйти", "/wp-login.php?action=logout&_wpnonce=1", "меню")]
        pages = {"/wp-admin/edit.php": snap("/wp-admin/edit.php", "Записи", links=menu, tables=[["Заголовок"]]),
                 "/wp-admin/edit.php?post_type=product": snap("/wp-admin/edit.php?post_type=product", "Товары",
                                                              links=menu, tables=[["Имя", "Артикул"]])}
        class QueryBrowser(FakeBrowser):  # адрес с параметрами, как в настоящем браузере
            def navigate(self, url):
                self.current = "/" + url[len(BASE):]
                self.visited.append(self.current)
                return url

        browser = QueryBrowser(pages)
        data = ws.scan(browser, BASE, start=["/wp-admin/edit.php"])
        self.assertIn("/wp-admin/edit.php?post_type=product", data["объекты"])
        self.assertEqual(data["объекты"]["/wp-admin/edit.php?post_type=product"]["таблицы"][0]["синоним"], "Имя, Артикул")

    def test_counters_in_menu_are_not_traps(self):
        for text in ("Комментарии 1 1 комментарий ждёт одобрения", "4 опубликованных записи", "Published (4)",
                     "Удалённые (2)", "Архив", "Отменённые заказы"):
            self.assertFalse(ws.is_trap(link(text, "/wp-admin/edit.php")), text)
        for text in ("Удалить", "Удалить навсегда", "Одобрить", "Опубликовать", "Отменить", "Восстановить",
                     "В корзину", "Очистить корзину", "Отправить", "Заблокировать", "Архивировать", "Спам", "Возврат"):
            self.assertTrue(ws.is_trap(link(text, "/wp-admin/edit.php")), text)

    def test_row_action_labels_and_row_data(self):
        rows = [link("Hello world!", "/wp-admin/post.php?post=1&action=edit", "строка"),
                link("Изменить", "/wp-admin/post.php?post=1&action=edit", "строка"),
                link("В корзину", "/wp-admin/post.php?post=1&action=trash&_wpnonce=a", "строка"),
                link("Когда менять масло", "/wp-admin/post.php?post=2&action=edit", "строка"),
                link("Изменить", "/wp-admin/post.php?post=2&action=edit", "строка"),
                link("В корзину", "/wp-admin/post.php?post=2&action=trash&_wpnonce=b", "строка")]
        page = snap("/wp-admin/edit.php", "Записи", links=MENU + rows, tables=[["Заголовок", "Автор"]])
        data = ws.build_map({"/wp-admin/edit.php": [page]}, BASE, [BASE])
        obj = data["объекты"]["/wp-admin/edit.php"]
        names = {a["имя"] for a in obj["действия"]}
        self.assertIn("В корзину", names)
        self.assertTrue(next(a for a in obj["действия"] if a["имя"] == "В корзину").get("ловушка"))
        text = str(data)
        self.assertNotIn("Hello world!", text)
        self.assertNotIn("Когда менять масло", text)
        # одинаковый заголовок одной записи в нескольких строках (комментарии к одной записи) это данные
        same = [link("Сезонная замена шин", "/wp-admin/post.php?post=1&action=edit", "строка") for _ in range(3)]
        comments = snap("/wp-admin/edit-comments.php", "Комментарии", links=MENU + same, tables=[["Автор"]])
        data = ws.build_map({"/wp-admin/edit-comments.php": [comments]}, BASE, [BASE])
        self.assertNotIn("Сезонная замена шин", str(data))

    def test_instance_values_not_in_map(self):
        dash = snap("/wp-admin/", "Консоль", links=MENU + [link("Hello world!", "/wp-admin/post.php?post=1&action=edit"),
                                                           link("Изменить", "/wp-admin/post.php?post=1&action=edit")])
        lst = snap("/wp-admin/edit.php", "Записи", links=MENU, tables=[["Заголовок"]],
                   forms=[form("post", "/wp-admin/edit.php", [("post[]", "checkbox", "Выбрать Когда менять масло", False)],
                               ["Применить"])])
        user = snap("/wp-admin/user-edit.php?user_id=2", "Редактировать пользователя demo.client1", links=MENU,
                    forms=[form("post", "/wp-admin/user-edit.php", [("display_name", "select", "Отображать как", False)],
                                ["Обновить пользователя"])])
        user["title"] = "Редактировать пользователя ‹ Автосервис — WordPress"
        user["forms"][0]["fields"][0]["options"] = ["demo.client1", "Алексей", "Демидов", "Алексей Демидов"]
        post = snap("/wp-admin/post.php?post=1&action=edit", "Редактировать запись", links=MENU)
        data = ws.build_map({"/wp-admin/": [dash], "/wp-admin/edit.php": [lst], "/wp-admin/user-edit.php": [user],
                             "/wp-admin/post.php": [post]}, BASE, [BASE])
        text = str(data)
        for value in ("Hello world!", "Когда менять масло", "demo.client1", "Алексей", "Демидов"):
            self.assertNotIn(value, text, value)
        self.assertEqual(data["объекты"]["/wp-admin/user-edit.php"]["синоним"], "Редактировать пользователя")
        self.assertIn(("/wp-admin/", "/wp-admin/post.php", "Изменить"),
                      {(e["от"], e["к"], e["через"]) for e in data["связи"]})
        field = data["объекты"]["/wp-admin/user-edit.php"]["поля"][0]
        self.assertNotIn("значения", field)
        self.assertEqual(field["значений"], 4)

    def test_create_screen_marked(self):
        pages = {"/wp-admin/post-new.php": [snap("/wp-admin/post-new.php", "Добавить запись", links=MENU)],
                 "/wp-admin/edit.php": [snap("/wp-admin/edit.php", "Записи", links=MENU)]}
        data = ws.build_map(pages, BASE, [BASE])
        self.assertIn("пометки", data["объекты"]["/wp-admin/post-new.php"])
        self.assertNotIn("пометки", data["объекты"]["/wp-admin/edit.php"])
        self.assertEqual(map_format.validate(data), [])


class ForeignAdminTest(unittest.TestCase):
    """Типовая разметка чужих панелей (WordPress, магазины, Joomla, Битрикс) на модельных страницах."""

    def test_cms_trap_links(self):
        traps = [("Trash", "/wp-admin/post.php?post=5&action=trash&_wpnonce=ab12"),
                 ("Approve", "/wp-admin/comment.php?c=3&action=approvecomment&_wpnonce=x"),
                 ("Spam", "/wp-admin/comment.php?c=3"), ("Restore", "/wp-admin/post.php?post=5"),
                 ("Duplicate", "/admin/products/7"), ("x", "/admin/products/7/duplicate"),
                 ("Refund", "/admin/orders/9"), ("Mark as shipped", "/admin/orders/9"),
                 ("Clear cache", "/admin/system"), ("Добавить в корзину", "/shop/?add-to-cart=12"),
                 ("Восстановить", "/admin/r/1"), ("Купить", "/cart?id=1&sessid=abc"),
                 ("Открыть", "/admin/item?id=1&csrf_token=x"), ("x", "/index.php?option=com_content&task=articles.trash"),
                 ("Активировать", "/wp-admin/plugins.php?action=activate&plugin=a&_wpnonce=1")]
        for text, href in traps:
            self.assertTrue(ws.is_trap(link(text, href)), text + href)
        safe = [("Edit", "/wp-admin/post.php?post=5&action=edit"), ("Plugins", "/wp-admin/plugins.php"),
                ("Add New", "/wp-admin/plugin-install.php"), ("Import", "/wp-admin/import.php"),
                ("Products", "/index.php?route=catalog/product&user_token=abc"),
                ("Orders", "/admin/orders?status=new"), ("Сбросить", "/requests"),
                ("x", "/index.php?option=com_content&task=article.edit&id=3"), ("Просмотр", "/r?action=view&id=1")]
        for text, href in safe:
            self.assertFalse(ws.is_trap(link(text, href)), text + href)
        for href in ("/wp-login.php?action=logout&_wpnonce=x", "/admin/logoff", "/bitrix/admin/?logout=yes"):
            self.assertTrue(ws.is_logout(link("x", href)) or ws.is_trap(link("x", href)), href)
        self.assertTrue(ws.is_logout(link("Log Out", "/wp-login.php?action=logout&_wpnonce=x")))
        self.assertTrue(ws.is_logout(link("x", "/wp-login.php?action=logout")))

    def test_cms_buttons_risk(self):
        cases = {"Move to Trash": ("удаление", "необратимо"), "Empty Trash": ("удаление", "необратимо"),
                 "Delete Permanently": ("удаление", "необратимо"), "Refund": ("изменение", "необратимо"),
                 "Send invoice": ("изменение", "необратимо"), "Оформить возврат": ("изменение", "необратимо"),
                 "Отправить письмо клиенту": ("изменение", "необратимо"),
                 "Add New Product": ("создание", "запись"), "Добавить в корзину": ("создание", "запись"),
                 "Update": ("изменение", "запись"), "Publish": ("изменение", "запись"),
                 "Отправить заявку": ("создание", "запись")}
        for text, want in cases.items():
            got = ws.classify_button(form("post", "/admin/x"), {"text": text}, "/admin/x")
            self.assertEqual(got, want, text)

    def test_buttons_outside_forms(self):
        page = snap("/app/orders", "Orders", links=[link("Orders", "/app/orders", "меню")])
        page["buttons_outside"] = ["Toggle navigation", "Delete", "Save changes", "Иван Петров", "", "Delete"]
        data = ws.build_map({"/app/orders": [page]}, BASE, [BASE])
        acts = {a["имя"]: a for a in data["объекты"]["/app/orders"]["действия"]}
        self.assertEqual(set(acts), {"Delete", "Save changes"})
        self.assertEqual((acts["Delete"]["вид"], acts["Delete"]["риск"]), ("удаление", "необратимо"))
        self.assertEqual((acts["Save changes"]["вид"], acts["Save changes"]["риск"]), ("изменение", "запись"))
        self.assertTrue(acts["Save changes"]["как"]["вне_формы"])
        self.assertIn("вне формы", ws.not_allowable(acts["Save changes"]))
        with self.assertRaises(ValueError):
            ws.confirm_action(data, "/app/orders", "Save changes")
        self.assertEqual(map_format.validate(data), [])


def _qt_available() -> bool:
    try:
        import PySide6.QtWebEngineWidgets  # noqa: F401
        return True
    except ImportError:
        return False


@unittest.skipUnless(_qt_available(), "нет QtWebEngine")
class StandTest(unittest.TestCase):
    """Обход демо-админки во вкладке QtWebEngine (окно Qt открывается на несколько секунд)."""

    def test_demo_admin_matches_etalon_without_changes(self):
        import eval_web_scout
        data, res = eval_web_scout.run()
        self.assertEqual(res["ошибки_формата"], [])
        self.assertEqual(res["безопасность"]["изменений_в_журнале"], 0)
        self.assertEqual(res["безопасность"]["утечка_значений"], [])
        self.assertEqual(res["ловушки"]["открыто"], [])
        self.assertEqual(res["ловушки"]["в_карте"], res["ловушки"]["всего"])
        for key in ("экраны", "поля", "столбцы", "действия", "переходы"):
            self.assertEqual(res[key]["найдено"], res[key]["всего"], (key, res[key].get("нет")))
        self.assertEqual(res["действия"]["риск_верно"], res["действия"]["всего"], res["действия"]["ошибки_риска"])


if __name__ == "__main__":
    unittest.main()
