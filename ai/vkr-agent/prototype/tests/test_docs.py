"""Этап 1 универсального подключения: файлы Excel и Word (docs_scout, mcp_docs_server) и работа ядра
агента с несколькими MCP-серверами (agent_core.ToolSet)."""

import asyncio
import hashlib
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ["ONEC_BACKEND"] = "stub"
os.environ.setdefault("FAKE_1C_CREATED", str(Path(tempfile.gettempdir()) / "fake_1c_tests_absent.json"))

import docx  # noqa: E402
import openpyxl  # noqa: E402
from mcp.server.mcpserver import MCPServer  # noqa: E402

import agent_core  # noqa: E402
import connector_base  # noqa: E402
import docs_scout as ds  # noqa: E402
import make_docs_demo  # noqa: E402
import map_format as mf  # noqa: E402
import mcp_docs_server  # noqa: E402

PRICE = "Прайс поставщика АвтоДеталь.xlsx/Прайс"
CLIENTS = "Клиенты для обзвона.xlsx/Обзвон"
ACT = "Шаблон акта выполненных работ.docx"
RULES = "Регламент приёмки автомобиля.docx"
ACT_VALUES = {"номер": "31", "дата": "22.11.2026", "клиент": "Кузнецова Анна Викторовна",
              "автомобиль": "Kia Rio, О777ТТ71", "итого": 4600, "мастер": "Петров И.В.",
              "Таблица 1": [{"наименование": "Развал-схождение", "количество": 1, "цена": 3000, "сумма": 3000},
                            {"наименование": "Свеча зажигания", "количество": 4, "цена": 400, "сумма": 1600}]}


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class DocsCase(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.folder = make_docs_demo.make(Path(self._tmp.name) / "docs")
        self.conn = mcp_docs_server.DocsConnector(self.folder, Path(self._tmp.name) / "docs_map.json")
        self.before = {p.name: digest(p) for p in self.folder.iterdir() if p.is_file()}

    def tearDown(self):
        self._tmp.cleanup()

    def assert_sources_unchanged(self):
        self.assertEqual({p.name: digest(p) for p in self.folder.iterdir() if p.is_file()}, self.before)

    def results(self) -> list[Path]:
        out = self.folder / ds.RESULTS
        return sorted(out.iterdir()) if out.exists() else []


class ScoutTest(DocsCase):
    def test_map_is_valid_and_structural(self):
        data = self.conn.map()
        self.assertEqual(mf.validate(data), [])
        self.assertEqual(set(data["объекты"]), {PRICE, "Прайс поставщика АвтоДеталь.xlsx/Условия", CLIENTS, ACT, RULES})
        text = json.dumps(data, ensure_ascii=False)
        for value in ("OIL-5W40-4", "8-900-000-00-00", "Кузнецова"):  # данные в карту не попадают
            self.assertNotIn(value, text)

    def test_excel_sheet_structure(self):
        price = self.conn.map()["объекты"][PRICE]
        self.assertEqual(price["строка_заголовков"], 3)
        self.assertEqual(price["ключ"], "Артикул")
        fields = {f["имя"]: f for f in price["поля"]}
        self.assertEqual(fields["Цена, руб."]["тип"], "число")
        self.assertTrue(fields["Сумма за 10 шт"]["только_чтение"])
        self.assertEqual([a["имя"] for a in price["действия"]], ["прочитать строки", "добавить строки", "изменить строку"])
        clients = self.conn.map()["объекты"][CLIENTS]
        self.assertTrue(next(f for f in clients["поля"] if f["имя"] == "Телефон")["пд"])
        self.assertNotIn("ключ", clients)
        self.assertEqual(self.conn.map()["объекты"]["Прайс поставщика АвтоДеталь.xlsx/Условия"]["поля"], [])

    def test_word_structure(self):
        act = self.conn.map()["объекты"][ACT]
        self.assertEqual(act["вид"], "шаблон Word")
        self.assertEqual([f["имя"] for f in act["поля"]], ["номер", "дата", "клиент", "автомобиль", "итого", "мастер"])
        self.assertEqual([f["имя"] for f in act["таблицы"][0]["поля"]], ["наименование", "количество", "цена", "сумма"])
        rules = self.conn.map()["объекты"][RULES]
        self.assertEqual(rules["вид"], "документ Word")
        self.assertIn("2. Заказ-наряд", rules["разделы"])
        # обычный документ Word: чтение и правка по номерам блоков (план_правка_word.md)
        self.assertEqual([a["имя"] for a in rules["действия"]], ["прочитать текст", "изменить документ"])
        self.assertEqual([a["имя"] for a in act["действия"]],
                         ["прочитать текст", "заполнить шаблон", "изменить документ"])

    def test_search_finds_files(self):
        self.assertEqual(self.conn.search("прайс поставщика")[0]["объект"], PRICE)
        self.assertEqual(self.conn.resolve("акт выполненных работ"), ACT)


class ReadTest(DocsCase):
    def test_read_sheet_with_filter(self):
        result = self.conn.read(PRICE, {"Артикул": "oil-5w40-4"}, ["Наименование", "Цена, руб."])
        self.assertEqual(result["всего"], 1)
        self.assertEqual(result["строки"][0]["Наименование"], "Масло моторное 5W-40, 4 л")
        self.assertIsInstance(result["строки"][0]["Цена, руб."], int)
        self.assertEqual(self.conn.read(PRICE)["всего"], 13)

    def test_personal_data_not_read(self):
        rows = self.conn.read(CLIENTS)["строки"]
        self.assertTrue(rows and all("Телефон" not in r for r in rows))
        self.assertIn("персональными", self.conn.read(CLIENTS, fields=["Телефон"])["ошибка"])
        self.assertEqual(rows[0]["Последний визит"], "2026-05-10")

    def test_word_text_masked(self):
        text = self.conn.read(RULES)["текст"]
        self.assertIn("[телефон скрыт]", text)
        self.assertIn("[e-mail скрыт]", text)
        self.assertNotIn("55-12-34", text)
        self.assertIn("ошибка", self.conn.read(RULES, fields=["x"]))

    def test_mask_keeps_part_numbers_in_cells(self):
        self.assertEqual(ds.mask_pd("0451103316", strict=False), "0451103316")
        self.assertEqual(ds.mask_pd("ИНН 7107123456"), "ИНН [ИНН скрыт]")


class WriteTest(DocsCase):
    def test_append_rows_to_copy(self):
        rows = [{"Артикул": "NEW-1", "Наименование": "Щётка стеклоочистителя", "Цена, руб.": 500,
                 "Наличие, шт": 3, "Срок поставки, дней": 2}]
        result = self.conn.act(PRICE, "добавить строки", {"строки": rows})
        self.assertIn("создан_файл", result, result)
        self.assert_sources_unchanged()
        ws = openpyxl.load_workbook(self.folder / result["создан_файл"])["Прайс"]
        self.assertEqual(ws["A17"].value, "NEW-1")
        self.assertEqual(ws["A16"].value, "FLT-AIR-MANN")

    def test_append_checks(self):
        full = {"Артикул": "X", "Наименование": "Y", "Цена, руб.": 1, "Наличие, шт": 1, "Срок поставки, дней": 1}
        self.assertIn("формулами", self.conn.act(PRICE, "добавить строки", {"строки": [{**full, "Сумма за 10 шт": 5}]})["ошибка"])
        self.assertIn("нет столбцов", self.conn.act(PRICE, "добавить строки", {"строки": [{**full, "Скидка": 5}]})["ошибка"])
        self.assertIn("Не заполнены", self.conn.act(PRICE, "добавить строки", {"строки": [{"Артикул": "X"}]})["ошибка"])
        self.assertIn("персональными", self.conn.act(CLIENTS, "добавить строки", {"строки": [{"Телефон": "1"}]})["ошибка"])
        self.assertEqual(self.results(), [])

    def test_update_row_by_key(self):
        dry = self.conn.act(PRICE, "изменить строку", {"Артикул": "OIL-5W40-4", "Цена, руб.": 1900}, dry_run=True)
        self.assertEqual(dry["было"], {"Цена, руб.": 1800})
        self.assertEqual(self.results(), [])
        result = self.conn.act(PRICE, "изменить строку", {"Артикул": "OIL-5W40-4", "Цена, руб.": 1900})
        self.assert_sources_unchanged()
        ws = openpyxl.load_workbook(self.folder / result["создан_файл"])["Прайс"]
        self.assertEqual(ws["C4"].value, 1900)
        self.assertIn("не найдена", self.conn.act(PRICE, "изменить строку", {"Артикул": "NOPE", "Цена, руб.": 1})["ошибка"])
        self.assertIn("нет действия", self.conn.act(CLIENTS, "изменить строку", {"Клиент": "x"})["ошибка"])

    def test_fill_template(self):
        result = self.conn.act(ACT, "заполнить шаблон", ACT_VALUES)
        self.assertIn("создан_файл", result, result)
        self.assert_sources_unchanged()
        d = docx.Document(self.folder / result["создан_файл"])
        text = "\n".join(p.text for p in d.paragraphs)
        self.assertIn("Акт выполненных работ № 31", text)
        self.assertIn("Итого: 4600 руб.", text)
        self.assertNotIn("{{", text)
        rows = [[c.text for c in r.cells] for r in d.tables[0].rows]
        self.assertEqual(rows[1:], [["Развал-схождение", "1", "3000", "3000"], ["Свеча зажигания", "4", "400", "1600"]])

    def test_fill_template_checks(self):
        partial = {k: v for k, v in ACT_VALUES.items() if k != "мастер"}
        self.assertIn("Не заполнены поля шаблона: мастер", self.conn.act(ACT, "заполнить шаблон", partial)["ошибка"])
        self.assertIn("нет полей", self.conn.act(ACT, "заполнить шаблон", {**ACT_VALUES, "скидка": 1})["ошибка"])
        bad = {**ACT_VALUES, "Таблица 1": [{"название": "x"}]}
        self.assertIn("нет полей", self.conn.act(ACT, "заполнить шаблон", bad)["ошибка"])
        self.assertIn("нет действия", self.conn.act(RULES, "заполнить шаблон", {})["ошибка"])
        self.assertEqual(self.results(), [])

    def test_export_table(self):
        result = ds.export_table(self.folder, "Должники на 22.11.2026", ["Клиент", "Долг"],
                                 [["Васильева Е.С.", 9100], ["Иванов С.П.", 4550]])
        ws = openpyxl.load_workbook(self.folder / result["создан_файл"]).active
        self.assertEqual([c.value for c in ws[1]], ["Клиент", "Долг"])
        self.assertEqual(ws["B3"].value, 4550)
        with self.assertRaises(ds.DocsError):
            ds.export_table(self.folder, "x", ["Клиент", "Телефон"], [])
        with self.assertRaises(ds.DocsError):
            ds.export_table(self.folder, "x", ["Клиент", "Долг"], [["только одно"]])


class FreshnessTest(DocsCase):
    def test_rescan_on_change_keeps_confirmed_state(self):
        data = self.conn.map()
        self.assertEqual(self.conn.freshness().get("последние_изменения"), None)
        data["объекты"][ACT]["состояние"] = "подтверждено"
        self.conn.map_path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        fresh = mcp_docs_server.DocsConnector(self.folder, self.conn.map_path)
        self.assertEqual(fresh.map()["объекты"][ACT]["состояние"], "подтверждено")
        time.sleep(0.05)
        wb = openpyxl.load_workbook(self.folder / "Клиенты для обзвона.xlsx")
        wb.active["F1"] = "Комментарий"
        wb.save(self.folder / "Клиенты для обзвона.xlsx")
        make_docs_demo.regulation(self.folder / "Новый регламент.docx")
        data = fresh.map()
        changes = fresh.freshness()["последние_изменения"]
        self.assertEqual(changes["новые"], ["Новый регламент.docx"])
        self.assertEqual(changes["изменённые"], [CLIENTS])
        self.assertIn("Комментарий", [f["имя"] for f in data["объекты"][CLIENTS]["поля"]])
        self.assertEqual(data["объекты"][ACT]["состояние"], "подтверждено")

    def test_results_folder_and_temp_files_ignored(self):
        self.conn.act(ACT, "заполнить шаблон", ACT_VALUES)
        (self.folder / "~$Шаблон.docx").write_bytes(b"lock")
        names = set(self.conn.map()["объекты"])
        self.assertFalse(any(ds.RESULTS in n or n.startswith("~$") for n in names))


class ServerTest(DocsCase):
    def test_tools_and_check_write(self):
        tools = {t.name: t for t in asyncio.run(mcp_docs_server.server.list_tools())}
        self.assertEqual(set(tools), {"describe_system", "search_system_map", "describe_object", "read", "act",
                                      "export_table", "check_write"})
        self.assertFalse(tools["act"].annotations.read_only_hint)
        self.assertFalse(tools["export_table"].annotations.read_only_hint)
        server = MCPServer(name="t")
        connector_base.register(server, self.conn)

        def call(name, args):
            return json.loads(asyncio.run(server.call_tool(name, args)).content[0].text)

        self.assertIn(PRICE, call("describe_system", {})["обзор"])
        self.assertIn("создан_файл", call("act", {"object": ACT, "action": "заполнить шаблон", "values": ACT_VALUES}))


class FakeTools:
    def __init__(self, names, read_only):
        self.names = set(names)
        self.read_only = set(read_only)
        self.schemas = [{"type": "function", "function": {"name": n, "description": n, "parameters": {}}} for n in names]
        self.calls = []

    async def call(self, name, args):
        self.calls.append((name, args))
        return {"вызван": name}


class ToolSetTest(unittest.TestCase):
    def setUp(self):
        self.onec = FakeTools(["find_client", "create_part", "check_write"], ["find_client", "check_write"])
        self.docs = FakeTools(["read", "act", "check_write"], ["read", "check_write"])
        self.tools = agent_core.ToolSet({"1c": self.onec, "docs": self.docs}, {"docs": "Документы"})

    def test_names_prefixed_and_check_write_hidden(self):
        names = [s["function"]["name"] for s in self.tools.schemas]
        self.assertEqual(names, ["find_client", "create_part", "check_write", "docs_read", "docs_act"])
        self.assertTrue(self.tools.schemas[3]["function"]["description"].startswith("[Документы] "))
        self.assertIn("docs_read", self.tools.read_only)
        self.assertNotIn("docs_act", self.tools.read_only)

    def test_activate_by_route(self):
        self.tools.activate(["1c"])
        self.assertEqual(self.tools.names, {"find_client", "create_part", "check_write"})
        self.tools.activate(["docs", "1c"])
        self.assertEqual([s["function"]["name"] for s in self.tools.schemas][:2], ["docs_read", "docs_act"])
        self.tools.hide({"find_client"})
        self.assertNotIn("find_client", self.tools.names)

    def test_calls_and_precheck_go_to_owner(self):
        asyncio.run(self.tools.call("docs_act", {"object": "x"}))
        self.assertEqual(self.docs.calls, [("act", {"object": "x"})])
        asyncio.run(self.tools.precheck("docs_act", {"a": 1}))
        self.assertEqual(self.docs.calls[-1], ("check_write", {"tool": "act", "args": {"a": 1}}))
        asyncio.run(self.tools.precheck("create_part", {"b": 2}))
        self.assertEqual(self.onec.calls[-1], ("check_write", {"tool": "create_part", "args": {"b": 2}}))
        self.assertIn("ошибка", asyncio.run(self.tools.read("docs_act", {})))

    def test_prompt_and_tool_system(self):
        self.assertEqual(agent_core.system_prompt(["1c"]), agent_core.system_prompt())
        self.assertIn("docs_read", agent_core.system_prompt(["docs", "1c"]))
        self.assertEqual(agent_core.tool_system("docs_act"), "docs")
        self.assertEqual(agent_core.tool_system("create_part"), "1c")


class RunToolTest(unittest.TestCase):
    def test_write_goes_through_owner_precheck_and_confirmation(self):
        docs = FakeTools(["act", "check_write"], ["check_write"])
        confirmed = []

        async def confirm(name, args, verdict):
            confirmed.append(name)
            return True

        core = agent_core.AgentCore(emit=lambda *_: None, confirm=confirm, use_router=False)
        core.tools = agent_core.ToolSet({"1c": FakeTools(["find_client"], ["find_client"]), "docs": docs})
        result = asyncio.run(core._run_tool("docs_act", json.dumps({"object": "x"})))
        self.assertEqual(result["вызван"], "act")
        self.assertEqual(confirmed, ["docs_act"])
        self.assertEqual([c[0] for c in docs.calls], ["check_write", "act"])


class ScriptTools(FakeTools):
    """Сайт, у которого проверка по карте находит в правке скрипт."""

    async def call(self, name, args):
        self.calls.append((name, args))
        if name == "check_write" and args.get("tool") == "act":
            return {"изменения": [{"блок": "price.html", "скрипт": True}]}
        return {"вызван": name}


class ScriptBeforeCardTest(unittest.TestCase):
    def setUp(self):
        self.site = ScriptTools(["act", "check_write"], ["check_write"])
        self.events, self.confirmed = [], []

        async def confirm(name, args, verdict):
            self.confirmed.append(name)
            return True

        self.core = agent_core.AgentCore(emit=lambda k, d: self.events.append((k, d)), confirm=confirm,
                                         use_router=False)
        self.core.tools = agent_core.ToolSet({"1c": FakeTools(["find_client"], ["find_client"]), "site": self.site})

    def run_tool(self, said):
        return asyncio.run(self.core._run_tool("site_act", json.dumps({"object": "price.html"}), said))

    def test_without_explanation_no_card_then_retry_with_it(self):
        first = self.run_tool("")
        self.assertEqual(first["не_выполнено"], agent_core.SCRIPT_FIRST)
        self.assertEqual(self.confirmed, [])
        self.assertEqual(self.site.calls[-1][1]["tool"], "cancel")  # черновик убран
        said = "Добавлю скрипт: он складывает цены отмеченных услуг, в сеть не обращается, ничего не сохраняет."
        second = self.run_tool(said)
        self.assertEqual(second["вызван"], "act")
        kinds = [k for k, _ in self.events]
        self.assertLess(kinds.index("note"), kinds.index("precheck"))  # пояснение до карточки
        self.assertEqual(dict(self.events)["note"]["text"], said)

    def test_second_time_without_explanation_core_note(self):
        self.run_tool(None)
        self.run_tool("Готово")
        self.assertEqual(self.confirmed, ["site_act"])
        self.assertEqual(dict(self.events)["note"]["text"], agent_core.SCRIPT_NOTE)

    def test_explained_at_once_and_no_script_no_note(self):
        self.run_tool("Это JavaScript-скрипт подсчёта суммы.")
        self.assertEqual(self.confirmed, ["site_act"])
        self.assertFalse(agent_core.has_script({"изменения": [{"блок": "h1-1"}]}))
        self.assertTrue(agent_core.mentions_script("JavaScript"))


if __name__ == "__main__":
    unittest.main()
