"""Нулевой ответ (подсказка run_query и последний шаг агента), права ролей, цены услуг, свежесть карты."""

import asyncio
import copy
import os
import sys
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ["ONEC_BACKEND"] = "stub"  # тесты не обращаются к настоящей 1С
os.environ.pop("ONEC_ROLE", None)
os.environ.setdefault("FAKE_1C_CREATED", str(Path(tempfile.gettempdir()) / "fake_1c_tests_absent.json"))

import access  # noqa: E402
import agent_core  # noqa: E402
import fake_1c  # noqa: E402
import mcp_1c_server as server  # noqa: E402
import reports as rp  # noqa: E402
import system_map as sm  # noqa: E402

MAP = sm.load_map()
TODAY = date.today()


class ZeroAnswerTest(unittest.TestCase):
    def test_zero_and_null_results_get_hint(self):
        for rows in ([], [[None]], [[0, None]]):
            hint = server._empty_hint({"строки": rows}, {"Начало": "2026-10-01"})
            self.assertIn("это и есть ответ", hint["подсказка"])

    def test_nonzero_and_boolean_results_have_no_hint(self):
        self.assertEqual(server._empty_hint({"строки": [[3]]}, None), {})
        self.assertEqual(server._empty_hint({"строки": [[False]]}, None), {})
        self.assertEqual(server._empty_hint({"строки": [["Иванов", 0]]}, None), {})

    def test_string_parameter_hint_keeps_reference_advice(self):
        hint = server._empty_hint({"строки": []}, {"Мастер": "Климов"})["подсказка"]
        self.assertIn("ПОДОБНО", hint)
        self.assertIn("это и есть ответ", hint)


class FinalStepTest(unittest.TestCase):
    """Модель всё время просит инструменты: последний шаг идёт без них и даёт ответ, а не отказ."""

    def test_last_step_is_answer_without_tools(self):
        calls = []

        async def create(**kwargs):
            calls.append(kwargs)
            if kwargs["tool_choice"] == "none":
                return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(
                    content="За период таких заказ-нарядов не было: 0.", tool_calls=None))])
            call = SimpleNamespace(id=f"c{len(calls)}", function=SimpleNamespace(name="run_query", arguments="{}"))
            return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content="", tool_calls=[call]))])

        async def run_tool(name, raw, said=None):
            return {"строки": []}

        core = agent_core.AgentCore(emit=lambda *_: None, confirm=None, use_router=False)
        core.llm = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
        core.extra = {}
        core.tools = SimpleNamespace(schemas=[])
        core._run_tool = run_tool
        core.messages.append({"role": "user", "content": "Сколько?"})
        answer = asyncio.run(core._ask())
        self.assertEqual(answer, "За период таких заказ-нарядов не было: 0.")
        self.assertEqual(len(calls), agent_core.MAX_STEPS)
        self.assertEqual(calls[-1]["messages"][-1]["content"], agent_core.FINAL_STEP)
        self.assertNotIn(agent_core.FINAL_STEP, [m.get("content") for m in core.messages])

    def test_reasoning_kept_for_next_requests(self):
        """Режим мышления DeepSeek: рассуждение каждого шага уходит в следующие запросы (иначе API даёт 400)."""
        calls = []

        async def create(**kwargs):
            calls.append([dict(m) for m in kwargs["messages"]])
            if len(calls) == 1:
                call = SimpleNamespace(id="c1", function=SimpleNamespace(name="run_query", arguments="{}"))
                return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(
                    content="", reasoning_content="нужен запрос", tool_calls=[call]))])
            return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(
                content="Ответ", reasoning_content="готово", tool_calls=None))])

        async def run_tool(name, raw, said=None):
            return {"строки": []}

        core = agent_core.AgentCore(emit=lambda *_: None, confirm=None, use_router=False)
        core.llm = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
        core.extra = {}
        core.tools = SimpleNamespace(schemas=[])
        core._run_tool = run_tool
        core.messages.append({"role": "user", "content": "Сколько?"})
        self.assertEqual(asyncio.run(core._ask()), "Ответ")
        self.assertEqual(calls[1][2]["reasoning_content"], "нужен запрос")
        self.assertEqual(core.messages[-1]["reasoning_content"], "готово")
        self.assertNotIn("reasoning_content", core.messages[1])  # у вопроса пользователя рассуждения нет


class AccessTest(unittest.TestCase):
    def setUp(self):
        self.store = access.Access(MAP, "Кладовщик")
        self.master = access.Access(MAP, "МастерПриемщик")

    def test_roles_have_no_external_connection(self):
        self.assertFalse(self.store.external_connection)
        self.assertFalse(self.master.external_connection)
        self.assertTrue(access.Access({}, "").full)

    def test_storekeeper(self):
        self.assertIsNone(self.store.denied("get_parts_stock", {}))
        self.assertIsNone(self.store.denied("create_parts_receipt", {}))
        self.assertIsNone(self.store.denied("update_object", {"object": "Справочник.Запчасти"}))
        self.assertIsNotNone(self.store.denied("get_services", {}))
        self.assertIsNotNone(self.store.denied("create_work_order", {}))
        self.assertIsNotNone(self.store.denied("find_client", {}))

    def test_master(self):
        self.assertIsNone(self.master.denied("set_work_order_status", {"status": "Выполнен"}))
        self.assertIsNone(self.master.denied("create_object", {"object": "Документ.ОплатаОтКлиента"}))
        self.assertIsNone(self.master.denied("get_services", {}))
        self.assertIsNotNone(self.master.denied("set_service_price", {"service": "x", "price": 1}))
        self.assertIsNotNone(self.master.denied("update_object", {"object": "Справочник.Запчасти"}))
        self.assertIsNotNone(self.master.denied("create_parts_receipt", {}))

    def test_run_query_tables(self):
        ok = "ВЫБРАТЬ О.Запчасть.Наименование КАК З ИЗ РегистрНакопления.ОстаткиЗапчастей.Остатки КАК О"
        self.assertIsNone(self.store.denied("run_query", {"query": ok}))
        self.assertIsNone(self.store.denied("run_query", {"query": ok + ' ГДЕ О.Запчасть.Наименование <> "Документ.ЗаказНаряд"'}))
        denied = self.store.denied("run_query", {"query": "ВЫБРАТЬ Т.Номер КАК Н ИЗ Документ.ЗаказНаряд КАК Т"})
        self.assertEqual(denied["нет_прав"], [{"объект": "Документ.ЗаказНаряд", "право": "чтение"}])

    def test_unknown_role(self):
        with self.assertRaises(ValueError):
            access.Access(MAP, "Бухгалтер")

    def test_server_tools_and_check_write_respect_role(self):
        saved = server.ACCESS
        server.ACCESS = self.store
        try:
            self.assertIn("Недостаточно прав", server.get_services("")["ошибка"])
            self.assertIn("запчасти", server.get_parts_stock("лампа"))
            checked = server.check_write("create_work_order", {"client": "Иванов"})
            self.assertIn("Недостаточно прав", checked["ошибка"])
        finally:
            server.ACCESS = saved


class ServicePriceTest(unittest.TestCase):
    NAME = "Замена ремня ГРМ"

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.saved = (fake_1c.CREATED_PATH, list(fake_1c.PRICE_CHANGES), copy.deepcopy(fake_1c.WORK_ORDERS))
        fake_1c.CREATED_PATH = Path(self.tmp.name) / "created.json"

    def tearDown(self):
        fake_1c.CREATED_PATH, changes, orders = self.saved
        fake_1c.PRICE_CHANGES[:] = changes
        fake_1c.WORK_ORDERS[:] = orders
        self.tmp.cleanup()

    def price(self):
        return fake_1c.get_services(self.NAME)["услуги"][0]["цена"]

    def test_price_from_today(self):
        old = self.price()
        checked = fake_1c.set_service_price(self.NAME, 7500, dry_run=True)
        self.assertEqual(checked["проверка"], "пройдена")
        self.assertEqual(self.price(), old)
        done = fake_1c.set_service_price(self.NAME, 7500)["изменена_цена"]
        self.assertEqual((done["было"], done["стало"], done["текущая_цена"]), (old, 7500, 7500))
        self.assertEqual(self.price(), 7500)
        self.assertTrue(fake_1c.CREATED_PATH.exists())
        # регистр в демо-базе (run_query) видит новую запись
        result = rp.DemoDatabase().run(
            "ВЫБРАТЬ Ц.Цена КАК Цена ИЗ РегистрСведений.ЦеныУслуг.СрезПоследних(, Услуга.Наименование = &У) КАК Ц",
            {"У": self.NAME})
        self.assertEqual(result["строки"], [[7500]])

    def test_same_day_record_is_replaced(self):
        fake_1c.set_service_price(self.NAME, 7500)
        again = fake_1c.set_service_price(self.NAME, 7600, dry_run=True)
        self.assertTrue(again["заменяется_запись_на_эту_дату"])
        fake_1c.set_service_price(self.NAME, 7600)
        self.assertEqual(self.price(), 7600)

    def test_future_price_does_not_change_current(self):
        old = self.price()
        later = (TODAY + timedelta(days=10)).isoformat()
        done = fake_1c.set_service_price(self.NAME, 8000, later)["изменена_цена"]
        self.assertIn("примечание", done)
        self.assertEqual(self.price(), old)

    def test_refusals(self):
        old = self.price()
        yesterday = (TODAY - timedelta(days=1)).isoformat()
        self.assertIn("задним числом", fake_1c.set_service_price(self.NAME, 9000, yesterday)["ошибка"])
        self.assertIn("уже", fake_1c.set_service_price(self.NAME, old)["ошибка"])
        self.assertIn("больше нуля", fake_1c.set_service_price(self.NAME, 0)["ошибка"])
        self.assertIn("не распознана", fake_1c.set_service_price(self.NAME, 100, "завтра")["ошибка"])
        self.assertIn("варианты", fake_1c.set_service_price("Замена", 100))
        self.assertEqual(fake_1c.PRICE_CHANGES, self.saved[1])

    def test_new_work_order_uses_new_price(self):
        fake_1c.set_service_price(self.NAME, 7500)
        client = next(c for c in fake_1c.CLIENTS if c["автомобили"])
        order = fake_1c.create_work_order(client["наименование"], client["автомобили"][0]["госномер"], [self.NAME],
                                         master="Сидоров")
        rows = order["создан_заказ_наряд"]["услуги"]
        self.assertEqual(rows[0]["цена"], 7500)


class FreshnessTest(unittest.TestCase):
    @staticmethod
    def live_from_map(data):
        live = {}
        for name, obj in data["объекты"].items():
            if name.split(".", 1)[0] not in sm.DATA_PREFIXES:
                continue
            if name.startswith("Перечисление."):
                live[name] = {"значения": [v["имя"] for v in obj.get("значения", [])]}
            elif name.startswith("Регистр"):
                live[name] = {k: [f["имя"] for f in obj.get(k, [])] for k in ("реквизиты", "измерения", "ресурсы")}
            else:
                live[name] = {"реквизиты": [f["имя"] for f in obj.get("реквизиты", [])],
                              "табличные_части": {t["имя"]: [f["имя"] for f in t["реквизиты"]]
                                                  for t in obj.get("табличные_части", [])}}
        return live

    def test_map_matches_live_and_source(self):
        result = sm.freshness(MAP, self.live_from_map(MAP))
        self.assertTrue(result["актуальна"], result)

    def test_live_changes_are_found(self):
        live = self.live_from_map(MAP)
        live["Справочник.Клиенты"]["реквизиты"].append("Скидка")
        live["Документ.ЗаказНаряд"]["табличные_части"]["Услуги"].remove("Цена")
        live["РегистрСведений.Новый"] = {"реквизиты": [], "измерения": [], "ресурсы": []}
        del live["Справочник.Поставщики"]
        diffs = sm.metadata_changes(MAP, live)
        self.assertEqual(len(diffs), 4, diffs)
        self.assertFalse(sm.freshness(MAP, live)["актуальна"])

    def test_source_hash_change_is_found(self):
        data = copy.deepcopy(MAP)
        if sm.source_changes(data) is None:
            self.skipTest("выгрузки конфигурации на этом компьютере нет")
        data["объекты"]["Справочник.Клиенты"]["хеш"] = "0"
        result = sm.freshness(data)
        self.assertFalse(result["актуальна"])
        self.assertEqual(result["выгрузка"], {"изменены": ["Справочник.Клиенты"]})

    def test_missing_source_is_skipped(self):
        data = {**MAP, "источник": str(Path(tempfile.gettempdir()) / "нет_такой_выгрузки")}
        self.assertTrue(sm.freshness(data)["актуальна"])


if __name__ == "__main__":
    unittest.main()
