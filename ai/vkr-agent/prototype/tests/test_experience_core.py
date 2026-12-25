"""Память опыта в ядре: блок к запросу, инструмент remember, сигналы ошибок, успехов и отмен."""

import asyncio
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

import agent_core  # noqa: E402
import connections  # noqa: E402
import experience as ex  # noqa: E402


class FakeTools:
    def __init__(self, precheck=None, result=None):
        self.names = {"site_act", "site_find"}
        self.read_only = {"site_find"}
        self.schemas = [{"type": "function", "function": {"name": n}} for n in sorted(self.names)]
        self.active = ["site", "1c"]
        self.servers = {"site": None, "1c": None}
        self._pre, self._res = precheck, result or {"выполнено": True}

    async def precheck(self, name, args):
        return self._pre

    async def cancel(self, name, args):
        pass

    async def call(self, name, args):
        return self._res


class CoreCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        folder = root / "site"
        shutil.copytree(HERE / "data" / "site_avtodok", folder)
        self.conn = {"id": "site", "название": "Сайт", "тип": "site_files", "папка": str(folder),
                     "карта": str(root / "site_map.json"), "маршрут": "сайт", "включено": True, "сервер": "x.py"}
        reg = root / "connections.json"
        reg.write_text(json.dumps({"подключения": [self.conn], "прочее": {"маршрут": "-", "ответ": "-"}},
                                  ensure_ascii=False), encoding="utf-8")
        real_load = connections.load
        # load(path=PATH): значение по умолчанию зафиксировано при определении, поэтому подменяется сама функция
        self._patch = mock.patch.object(connections, "load", lambda path=reg: real_load(reg))
        self._patch.start()
        self.events = []
        self.answer = True

        async def confirm(name, args, verdict):
            return self.answer

        self.core = agent_core.AgentCore(lambda k, d: self.events.append((k, d)), confirm, use_router=False)
        self.mem = ex.Memory(self.conn)

    def tearDown(self):
        self._patch.stop()
        self.tmp.cleanup()

    def run_tool(self, name, args, tools=None):
        self.core.tools = tools or FakeTools()
        return asyncio.run(self.core._run_tool(name, json.dumps(args, ensure_ascii=False)))


class CoreTest(CoreCase):
    def test_remember_schema_per_system(self):
        self.core.tools = FakeTools()
        names = [s["function"]["name"] for s in self.core._schemas()]
        self.assertIn("site_remember", names)
        self.assertNotIn("1c_remember", names)
        self.assertNotIn("remember", names)

    def test_remember_place(self):
        res = self.run_tool("site_remember", {"вид": "место", "объект": "contacts.html",
                                              "текст": "часы работы: список с «Суббота»", "якорь": "Суббота"})
        self.assertIn("запомнено", res, res)
        self.assertEqual(self.mem.records()[0]["источник"], "запрос")

    def test_remember_bad_anchor(self):
        res = self.run_tool("site_remember", {"вид": "место", "объект": "index.html", "текст": "x",
                                              "якорь": "такого текста нет"})
        self.assertIn("не найден", res["ошибка"])

    def test_recipe_needs_success_in_request(self):
        res = self.run_tool("site_remember", {"вид": "рецепт", "объект": "*", "текст": "год одной пачкой"})
        self.assertIn("ошибка", res)
        self.run_tool("site_act", {"object": "index.html", "action": "заменить фрагмент", "values": {}})
        res = self.run_tool("site_remember", {"вид": "рецепт", "объект": "*", "текст": "год одной пачкой"})
        self.assertIn("запомнено", res, res)

    def test_precheck_error_recorded(self):
        tools = FakeTools(precheck={"ошибка": "Правка не прошла проверку: удалён тег <small>"})
        self.run_tool("site_act", {"object": "prices.html", "action": "заменить фрагмент", "values": {}}, tools)
        rec = self.mem.records()[0]
        self.assertEqual((rec["вид"], rec["объект"]), ("ошибка", "prices.html"))

    def test_reject_recorded(self):
        self.answer = False
        self.run_tool("site_act", {"object": "index.html", "action": "изменить блоки", "values": {}})
        self.assertIn("отменил", self.mem.records()[0]["текст"])

    def test_primary_not_recorded(self):
        tools = FakeTools(precheck={"ошибка": "нет клиента"})
        tools.names.add("create_work_order")
        self.run_tool("create_work_order", {"client": "x"}, tools)
        self.assertEqual(self.mem.records(), [])

    def test_block_prepended(self):
        self.mem.add("ошибка", "prices.html", "год внутри <small> на странице цен", None, "запрос")
        self.core.tools = FakeTools()
        text = self.core._with_experience("обнови год на странице цен")
        self.assertTrue(text.startswith("Что известно о системе «Сайт»"), text)
        self.assertTrue(text.endswith("Запрос пользователя: обнови год на странице цен"))
        self.assertEqual(self.core._shown["site"], ["e1"])
        self.assertEqual(self.core._with_experience("про погоду"), "про погоду")


    def test_memory_off(self):
        """Режим стенда «без памяти»: нет блока опыта, нет site_remember, сигналы не пишутся."""
        self.mem.add("место", "contacts.html", "часы работы: список", "Суббота", "самопроверка")
        core = agent_core.AgentCore(lambda k, d: None, self.core.confirm, use_router=False, memory=False)
        core.tools = FakeTools()
        self.assertEqual(core._with_experience("часы в субботу"), "часы в субботу")
        self.assertNotIn("site_remember", [s["function"]["name"] for s in core._schemas()])
        core._signal("site_act", {"object": "index.html", "action": "заменить фрагмент"}, "error", "отказ")
        self.assertEqual([r["вид"] for r in self.mem.records()], ["место"])


    def test_full_access_named_in_prompt(self):
        """Режим полного доступа сайта назван в промпте: агент не выясняет его чтением карточек."""
        self.assertIn(agent_core.FULL_OFF, agent_core.system_prompt(["site", "1c"]))
        self.assertNotIn("Полный доступ к сайту", agent_core.system_prompt(["1c"]))
        self.assertEqual(agent_core.full_access_note({"тип": "site_files", "полный_доступ": True}), agent_core.FULL_ON)
        self.assertEqual(agent_core.full_access_note({"тип": "docs", "полный_доступ": True}), "")


if __name__ == "__main__":
    unittest.main()
