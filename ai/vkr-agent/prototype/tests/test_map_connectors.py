"""Этап 0 универсального подключения: формат карты версии 2, адаптер карты 1С, общая основа MCP-сервера
(connector_base) и реестр подключений (connections)."""

import asyncio
import copy
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ["ONEC_BACKEND"] = "stub"  # тесты не обращаются к настоящей 1С
os.environ.pop("ONEC_ROLE", None)
os.environ.setdefault("FAKE_1C_CREATED", str(Path(tempfile.gettempdir()) / "fake_1c_tests_absent.json"))

from mcp.server.mcpserver import MCPServer  # noqa: E402

import connections  # noqa: E402
import connector_base  # noqa: E402
import map_format as mf  # noqa: E402
import mcp_1c_server  # noqa: E402
import router  # noqa: E402
import system_map as sm  # noqa: E402

V1 = sm.load_map()
V2 = mf.from_onec(V1)


def demo_map() -> dict:
    """Небольшая карта версии 2 не из 1С: так будет выглядеть, например, админ-панель."""
    return {
        "версия_формата": 2,
        "система": {"id": "demo", "тип": "web", "название": "Демо-админка"},
        "объекты": {
            "Заявки": {
                "имя": "Заявки", "вид": "экран", "синоним": "Онлайн-запись", "состояние": "подтверждено",
                "поля": [{"имя": "Клиент", "тип": "строка"}, {"имя": "Телефон", "тип": "строка", "пд": True},
                         {"имя": "Услуга", "тип": "строка", "обязательный": True}],
                "действия": [
                    {"имя": "открыть", "вид": "чтение", "риск": "нет", "источник": "структура", "подтверждено": True},
                    {"имя": "создать заявку", "вид": "создание", "риск": "запись", "источник": "человек",
                     "подтверждено": True},
                    {"имя": "изменить заявку", "вид": "изменение", "риск": "запись", "источник": "llm",
                     "подтверждено": False},
                    {"имя": "удалить заявку", "вид": "удаление", "риск": "необратимо", "источник": "структура",
                     "подтверждено": True},
                ],
                "правила": [{"текст": "Услуга обязательна", "источник": "структура", "проверено": True}],
                "описание": {"назначение": "Заявки клиентов на ремонт с сайта"},
            },
            "Прайс": {"имя": "Прайс", "вид": "экран", "синоним": "Цены услуг", "состояние": "черновик",
                      "поля": [{"имя": "Услуга", "тип": "строка"}, {"имя": "Цена", "тип": "число"}]},
        },
        "связи": [{"от": "Заявки", "к": "Прайс", "связь": "переход", "через": "меню"}],
    }


class DemoConnector(connector_base.Connector):
    id = "demo"
    kind = "web"
    title = "Демо-админка"

    def __init__(self) -> None:
        super().__init__()
        self.data = demo_map()
        self.calls: list[tuple] = []

    def raw_map(self) -> dict:
        return self.data

    def read_rows(self, object_name, filter, fields, limit):
        self.calls.append(("read", object_name, filter, fields, limit))
        return {"строки": [], "поля": fields}

    def run_action(self, object_name, action, values, dry_run=False):
        self.calls.append(("act", object_name, action["имя"], values))
        return {"выполнено": action["имя"]}


class FormatTest(unittest.TestCase):
    def test_onec_map_converts_to_valid_v2(self):
        self.assertEqual(mf.validate(V2), [])
        self.assertEqual(set(V2["объекты"]), set(V1["объекты"]))
        self.assertEqual(V2["система"]["тип"], "1c")

    def test_adapter_does_not_change_v1_map(self):
        before = copy.deepcopy(V1)
        mf.from_onec(V1)
        self.assertEqual(V1, before)

    def test_personal_data_fields_marked(self):
        pd = {f["имя"] for o in V2["объекты"].values() for f in o["поля"] if f["пд"]}
        self.assertEqual(pd, {"VIN", "Телефон", "Email", "ИНН"})

    def test_fields_tables_and_rules_carried_over(self):
        car = V2["объекты"]["Справочник.Автомобили"]
        self.assertTrue(next(f for f in car["поля"] if f["имя"] == "ГосНомер")["обязательный"])
        self.assertTrue(any(r["источник"] == "код" and r["проверено"] for r in car["правила"]))
        order = V2["объекты"]["Документ.ЗаказНаряд"]
        self.assertEqual({t["имя"] for t in order["таблицы"]}, {"Услуги", "Запчасти"})

    def test_rights_inverted_from_roles(self):
        order = V2["объекты"]["Документ.ЗаказНаряд"]
        self.assertIn("проведение", order["права"]["Администратор"])
        for role, rights in order["права"].items():
            self.assertTrue(set(rights) <= set(mf._ONEC_RIGHTS.values()), role)

    def test_onec_actions_point_to_existing_tools(self):
        tools = {t.name for t in asyncio.run(mcp_1c_server.server.list_tools())}
        for obj in V2["объекты"].values():
            for a in obj["действия"]:
                self.assertIn(a["как"]["инструмент"], tools, (obj["имя"], a["имя"]))
                self.assertTrue(a["подтверждено"])
        names = [a["имя"] for a in V2["объекты"]["Документ.ЗаказНаряд"]["действия"]]
        self.assertIn("сменить статус", names)
        self.assertEqual(V2["объекты"]["Отчет.ДолгиКлиентов"]["действия"], [])

    def test_validate_finds_errors(self):
        bad = demo_map()
        bad["версия_формата"] = 1
        bad["объекты"]["Заявки"]["действия"][1]["риск"] = "нет"
        bad["объекты"]["Прайс"]["состояние"] = "готово"
        bad["связи"].append({"от": "Заявки", "к": "Нет", "связь": "переход", "через": ""})
        errors = "\n".join(mf.validate(bad))
        for part in ("версия_формата", "с риском «нет»", "состояние", "нет объекта «Нет»"):
            self.assertIn(part, errors)
        self.assertEqual(mf.validate(demo_map()), [])

    def test_generic_search_close_to_onec_search(self):
        for query in ("остатки запчастей", "оплата", "заказ-наряд", "цены услуг"):
            self.assertEqual(mf.search(V2, query)[0][0], sm.search(V1, query)[0][0], query)

    def test_resolve_and_card(self):
        self.assertEqual(mf.resolve(V2, "Заказ-наряды"), "Документ.ЗаказНаряд")
        self.assertEqual(mf.resolve(demo_map(), "онлайн-запись"), "Заявки")
        card = mf.object_card(demo_map(), "Заявки")
        self.assertIn("Телефон: строка (персональные данные)", card)
        self.assertIn("изменить заявку (изменение, риск: запись, не подтверждено человеком)", card)
        self.assertIn("Ссылается на:", card)

    def test_overview_skips_roles_and_subsystems(self):
        text = mf.overview(V2)
        self.assertNotIn("Роль.Кладовщик", text)
        self.assertIn("Документ.ЗаказНаряд", text)


class ConnectorTest(unittest.TestCase):
    def setUp(self):
        self.conn = DemoConnector()

    def test_read_hides_personal_data(self):
        self.conn.read("Заявки")
        self.assertEqual(self.conn.calls[-1], ("read", "Заявки", {}, ["Клиент", "Услуга"], 200))
        self.assertIn("персональными данными", self.conn.read("Заявки", fields=["Телефон"])["ошибка"])
        self.assertIn("персональными данными", self.conn.read("Заявки", filter={"Телефон": "1"})["ошибка"])
        self.assertIn("нет полей", self.conn.read("Заявки", fields=["Сумма"])["ошибка"])
        self.assertIn("не найден", self.conn.read("Склад")["ошибка"])

    def test_act_only_confirmed_and_reversible(self):
        self.assertEqual(self.conn.act("Заявки", "создать заявку", {"Услуга": "ТО"}), {"выполнено": "создать заявку"})
        self.assertEqual(self.conn.act("Заявки", "создание", {"Услуга": "ТО"}), {"выполнено": "создать заявку"})
        self.assertIn("не подтверждено", self.conn.act("Заявки", "изменить заявку")["ошибка"])
        self.assertIn("Необратимое", self.conn.act("Заявки", "удалить заявку")["ошибка"])
        self.assertIn("read", self.conn.act("Заявки", "открыть")["ошибка"])
        self.assertIn("персональными данными", self.conn.act("Заявки", "создать заявку", {"Телефон": "1"})["ошибка"])
        self.assertIn("нет действия", self.conn.act("Прайс", "создать")["ошибка"])
        self.assertEqual(len([c for c in self.conn.calls if c[0] == "act"]), 2)

    def test_map_cache_follows_rebuild(self):
        self.assertIn("Заявки", self.conn.map()["объекты"])
        self.conn.data = demo_map()
        del self.conn.data["объекты"]["Заявки"]
        self.conn.data["связи"] = []
        self.assertNotIn("Заявки", self.conn.map()["объекты"])

    def test_register_generic_tools(self):
        server = MCPServer(name="demo")
        connector_base.register(server, self.conn)
        tools = {t.name: t for t in asyncio.run(server.list_tools())}
        self.assertEqual(set(tools), {"describe_system", "search_system_map", "describe_object", "read", "act"})
        self.assertTrue(tools["read"].annotations.read_only_hint)
        self.assertFalse(tools["act"].annotations.read_only_hint)

        def call(name, args):
            return json.loads(asyncio.run(server.call_tool(name, args)).content[0].text)

        self.assertIn("Демо-админка", call("describe_system", {})["обзор"])
        self.assertEqual(call("search_system_map", {"query": "онлайн запись"})["найдено"][0]["объект"], "Заявки")
        self.assertEqual(call("describe_object", {"name": "Нет"})["ошибка"], "Объект 'Нет' не найден в карте системы")
        self.assertEqual(call("act", {"object": "Заявки", "action": "создать заявку", "values": {"Услуга": "ТО"}}),
                         {"выполнено": "создать заявку"})

    def test_guard_wraps_every_tool(self):
        seen = []

        def guard(fn):
            seen.append(fn.__name__)
            return fn

        connector_base.register(MCPServer(name="demo"), self.conn, guard)
        self.assertEqual(seen, ["describe_system", "search_system_map", "describe_object", "read", "act"])


class OneCServerTest(unittest.TestCase):
    def test_onec_keeps_its_tools_without_generic_read_act(self):
        names = [t.name for t in asyncio.run(mcp_1c_server.server.list_tools())]
        self.assertEqual(names[3:6], ["describe_system", "search_system_map", "describe_object"])
        self.assertNotIn("read", names)
        self.assertNotIn("act", names)
        self.assertEqual(len(names), 20)

    def test_onec_tool_outputs_match_system_map(self):
        conn = mcp_1c_server.CONNECTOR
        self.assertEqual(conn.overview(), sm.overview(V1))
        self.assertEqual(conn.card("Документ.ЗаказНаряд"), sm.object_card(V1, "Документ.ЗаказНаряд"))
        self.assertEqual(conn.map()["объекты"].keys(), V2["объекты"].keys())


class RegistryTest(unittest.TestCase):
    def test_routes_and_answers(self):
        data = connections.load()
        self.assertEqual(list(connections.routes(data)), ["1c", "bitrix", "docs", "web", "other"])
        self.assertEqual(router.ROUTES, connections.routes(data))
        self.assertTrue(connections.is_connected("1c", data))
        self.assertTrue(connections.is_connected("docs", data))
        self.assertTrue(connections.is_connected("web", data))
        self.assertTrue(connections.server_params("web", data).args[0].endswith("mcp_web_server.py"))
        self.assertFalse(connections.is_connected("bitrix", data))
        self.assertEqual(set(connections.not_connected_answers(data)), {"bitrix", "other"})
        self.assertTrue(connections.server_params("1c", data).args[0].endswith("mcp_1c_server.py"))
        with self.assertRaises(KeyError):
            connections.server_params("bitrix", data)

    def test_new_system_from_registry(self):
        data = connections.load()
        data["подключения"].append({"id": "mail", "тип": "mail", "название": "Почта", "включено": False,
                                    "сервер": None, "маршрут": "письма"})
        self.assertEqual(list(connections.routes(data)), ["1c", "bitrix", "docs", "web", "mail", "other"])
        self.assertIn("«Почта»", connections.not_connected_answers(data)["mail"])

    def test_duplicate_ids_rejected(self):
        data = connections.load()
        data["подключения"].append(dict(data["подключения"][0]))
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "c.json"
            path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            with self.assertRaises(ValueError):
                connections.load(path)


if __name__ == "__main__":
    unittest.main()
