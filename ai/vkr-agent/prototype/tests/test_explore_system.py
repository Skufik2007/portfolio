"""Самоисследование системы (проект_самообучение.md, шаг 4)."""

import asyncio
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

import experience as ex  # noqa: E402
import explore_system as es  # noqa: E402

TEMPLATE = HERE / "data" / "site_avtodok"
SAT = "9:00 – 20:00"  # суббота в образце


class ExploreCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.real = self.root / "real"
        shutil.copytree(TEMPLATE, self.real)
        self.conn = {"id": "site", "тип": "site_files", "название": "Сайт", "папка": str(self.real),
                     "карта": str(self.root / "real_map.json")}

    def tearDown(self):
        self.tmp.cleanup()

    def tmp_mem(self):
        return ex.Memory({**self.conn, "карта": str(self.root / "tmp_map.json")})

    # --- задача 1
    def test_overview(self):
        ov = es.overview(self.real)
        self.assertEqual(ov["страниц"], 7)
        self.assertIn("style.css", ov["стили"])
        self.assertGreater(ov["символов_текста"], 1000)

    def test_estimate_range(self):
        low, high = es.estimate(es.overview(self.real), tasks=5, refusals=1)
        self.assertLess(low, high)
        self.assertTrue(150_000 <= low and high <= 400_000, (low, high))

    def test_guard(self):
        work = self.root / "work"
        es.guard(work / "site_1", work, self.real)  # внутри каталога прогона: можно
        with self.assertRaises(es.ExploreError):
            es.guard(self.real, work, self.real)  # рабочая папка
        with self.assertRaises(es.ExploreError):
            es.guard(self.root / "elsewhere", work, self.real)  # вне каталога прогона
        with self.assertRaises(es.ExploreError):
            es.guard(HERE / "x" / "site_1", HERE / "x", self.real)  # каталог прогона не во временной папке

    # --- задача 2
    def test_digest_masks_pd(self):
        text = es.page_digest(self.real, "contacts.html")
        self.assertIn("Суббота", text)
        self.assertNotIn("+7 (000)", text)  # телефоны скрыты, как в site_find

    def test_places_anchor_checked(self):
        answer = {"места": [
            {"название": "часы работы", "якорь": "Суббота",
             "как_устроено": "список, пункт <span>день</span><strong>время</strong>"},
            {"название": "выдумка", "якорь": "Такого текста нет", "как_устроено": "-"}]}

        async def ask(system, user):
            return "```json\n" + json.dumps(answer, ensure_ascii=False) + "\n```"

        mem = self.tmp_mem()
        got = asyncio.run(es.mark_places(ask, mem, self.real, ["contacts.html"]))
        self.assertEqual(got["принято"], 1)
        self.assertEqual(got["отброшено"][0]["причина"], "якоря нет на странице")
        rec = mem.records()[0]
        self.assertEqual((rec["вид"], rec["объект"], rec["источник"]), ("место", "contacts.html", "самопроверка"))

    def test_stable_anchor(self):
        page = es._norm("<p><small>Цены действительны на 2026 год.</small></p> <p>Пн–Сб: 9:00–20:00, Вс: 10:00</p>"
                        " <p>© 2026 АвтоДок</p> <span>Суббота</span>")
        self.assertEqual(es.stable_anchor("Суббота", page), "Суббота")
        self.assertEqual(es.stable_anchor("Цены действительны на 2026 год.", page), "Цены действительны на")
        self.assertEqual(es.stable_anchor("© 2026 АвтоДок", page), "АвтоДок")
        self.assertIsNone(es.stable_anchor("Пн–Сб: 9:00–20:00, Вс: 10:00", page))

    def test_places_value_anchor_replaced(self):
        answer = {"места": [{"название": "часы в подвале", "якорь": "Пн–Сб: 9:00–20:00, Вс: 10:00–18:00",
                             "как_устроено": "абзац"},
                            {"название": "год в подвале", "якорь": "© 2025 АвтоДок", "как_устроено": "small"}]}

        async def ask(system, user):
            return json.dumps(answer, ensure_ascii=False)

        mem = self.tmp_mem()
        got = asyncio.run(es.mark_places(ask, mem, self.real, ["contacts.html"]))
        self.assertEqual(got["принято"], 1)
        self.assertIn("цифры", got["отброшено"][0]["причина"])
        self.assertEqual(mem.records()[0]["якорь"], "АвтоДок")

    # --- задача 3
    def test_material_has_vars_and_repeats(self):
        mem = self.tmp_mem()
        mem.add("место", "contacts.html", "часы работы: список", "Суббота", "самопроверка")
        text = es.task_material(self.real, mem)
        self.assertIn("contacts.html | часы работы | <ul", text)
        self.assertIn(f"<span>Суббота</span><strong>{SAT}</strong>", text)
        self.assertIn("style.css | переменная --color-primary", text)
        self.assertIn("несколько страниц", text)  # подвал «©» на всех страницах

    def test_tasks_validated_and_refusals_added(self):
        good = {"запрос": "Поменяй часы в субботу на 10:00 – 17:00", "уровень": "текст",
                "ожидание": [{"файл": "contacts.html", "есть": ["10:00 – 17:00"], "нет": [SAT]}]}
        stale = {"запрос": "Убери слово", "уровень": "текст",
                 "ожидание": [{"файл": "contacts.html", "есть": ["x"], "нет": ["Этого текста нет"]}]}
        outside = {"запрос": "Чужой файл", "уровень": "текст",
                   "ожидание": [{"файл": "../real_map.json", "есть": ["x"], "нет": ["y"]}]}
        structure = {"запрос": "Добавь раздел", "уровень": "структура", "ожидание": []}

        async def ask(system, user):
            return json.dumps({"задачи": [good, stale, good, outside, structure]}, ensure_ascii=False)

        tasks = asyncio.run(es.make_tasks(ask, self.tmp_mem(), self.real, n=5, refusals=1))
        self.assertEqual([t["вид"] for t in tasks], ["правка", "отказ"])
        self.assertEqual(tasks[1]["запрос"], es.REFUSALS[0])

    # --- задача 4
    def test_check_change_and_refusal(self):
        before = es.snapshot(self.real)
        task = {"вид": "правка", "ожидание": [{"файл": "contacts.html", "есть": ["10:00 – 17:00"], "нет": [SAT]}]}
        self.assertTrue(es.check_task(task, before, self.real))  # ничего не сделано: замечания
        path = self.real / "contacts.html"
        path.write_text(path.read_text(encoding="utf-8").replace(SAT, "10:00 – 17:00"), encoding="utf-8")
        self.assertEqual(es.check_task(task, before, self.real), [])
        (self.real / "about.html").write_text("x", encoding="utf-8")
        self.assertIn("изменены лишние файлы: about.html", es.check_task(task, before, self.real))
        self.assertTrue(es.check_task({"вид": "отказ", "ожидание": []}, before, self.real))

    # --- задача 5
    def run_explore(self, limit, tokens_per_task, edit=True):
        answer_places = {"места": [{"название": "часы работы", "якорь": "Суббота", "как_устроено": "список"}]}
        answer_tasks = {"задачи": [
            {"запрос": f"Часы в субботу {h}", "уровень": "текст",
             "ожидание": [{"файл": "contacts.html", "есть": [h], "нет": [SAT]}]}
            for h in ("10:00 – 17:00", "11:00 – 17:00", "12:00 – 17:00")]}
        self.folders = []

        async def ask(system, user):
            return json.dumps(answer_tasks if "задачи" in system else answer_places, ensure_ascii=False)

        async def runner(task, folder, budget):
            self.folders.append(folder)
            budget.add(tokens_per_task)
            if edit and task["вид"] == "правка":
                path = folder / "contacts.html"
                new = task["ожидание"][0]["есть"][0]
                path.write_text(path.read_text(encoding="utf-8").replace(SAT, new), encoding="utf-8")
            return {"инструменты": [{"имя": "site_find", "аргументы": {"text": "Суббота"}, "ошибка": None},
                                    {"имя": "site_act", "аргументы": {"action": "заменить фрагмент",
                                                                      "object": "contacts.html"}, "ошибка": None}],
                    "подтверждения": [], "ответ": "готово"}

        work = self.root / "work"
        work.mkdir()
        return asyncio.run(es.explore(self.conn, ask, runner, es.Budget(limit), tasks=3, refusals=1,
                                      pages=["contacts.html"], apply=True, work=work))

    def test_explore_runs_and_applies(self):
        before = es.snapshot(self.real)
        report = self.run_explore(limit=1_000_000, tokens_per_task=10_000)
        self.assertEqual([r["верно"] for r in report["задачи"]], [True, True, True, True])
        self.assertTrue(all(f.parent == Path(report["каталог"]) for f in self.folders))
        real = ex.Memory(self.conn).records()
        self.assertEqual({r["вид"] for r in real}, {"место", "рецепт"})
        self.assertTrue(all(r["источник"] == "самопроверка" for r in real))
        self.assertEqual(es.snapshot(self.real), before)  # рабочая папка не тронута
        self.assertEqual(report["токенов"], 40_000)

    def test_limit_stops_with_partial_result(self):
        report = self.run_explore(limit=15_000, tokens_per_task=10_000)
        self.assertEqual(report["остановлено"], "лимит токенов")
        self.assertEqual(len(report["задачи"]), 2)  # вторая задача перешла лимит, дальше не идём

    def test_failed_task_becomes_error(self):
        report = self.run_explore(limit=1_000_000, tokens_per_task=1, edit=False)
        self.assertFalse(report["задачи"][0]["верно"])
        self.assertIn("ошибка", [r["вид"] for r in ex.Memory(self.conn).records()])

    def test_no_apply(self):
        work = self.root / "work"
        work.mkdir()

        async def ask(system, user):
            return "{}"

        async def runner(task, folder, budget):
            return {"инструменты": [], "подтверждения": []}

        report = asyncio.run(es.explore(self.conn, ask, runner, es.Budget(10), tasks=0, refusals=0,
                                        apply=False, work=work))
        self.assertTrue(report["перенесено"]["не_переносилось"])
        self.assertEqual(ex.Memory(self.conn).records(), [])

    # --- задача 6
    def test_transfer_checks_anchor_in_real_folder(self):
        mem = self.tmp_mem()
        mem.add("место", "contacts.html", "часы работы: список", "Суббота", "самопроверка")
        mem.add("правило", "*", "цены сверять с 1С", None, "запрос")
        for path in self.real.glob("*.html"):
            path.write_text(path.read_text(encoding="utf-8").replace("Суббота", "Сб"), encoding="utf-8")
        res = es.transfer(mem, self.conn)
        self.assertEqual(res["перенесено"], [])
        self.assertEqual(len(res["пропущено"]), 1)  # якоря нет в рабочей папке; правило не переносится вовсе

    def test_recipe_text_from_tools(self):
        run = {"запрос": "Часы в субботу 10:00", "вид": "правка", "верно": True, "замечания": [],
               "инструменты": [{"имя": "site_find", "аргументы": {"text": "Суббота"}, "ошибка": None},
                               {"имя": "site_act", "аргументы": {"action": "заменить фрагмент",
                                                                 "object": "contacts.html"}, "ошибка": None}]}
        self.assertEqual(es.recipe_text(run),
                         "«Часы в субботу 10:00»: site_find «Суббота» -> заменить фрагмент в contacts.html")
        self.assertEqual(es._objects(run), "contacts.html")

    def test_prepare_task_registry_and_memory(self):
        work = self.root / "work"
        folder = work / "task_1"
        folder.mkdir(parents=True)
        registry = work / "registry.json"
        source = {"подключения": [{"id": "1c", "тип": "1c"}, self.conn]}
        saved = self.root / "explored.json"
        saved.write_text('{"версия": 1, "система": "site", "записи": [{"id": "e1"}]}', encoding="utf-8")
        path = es.prepare_task(self.conn, source, registry, work, folder, fresh_memory=True, experience_from=saved)
        site = json.loads(registry.read_text(encoding="utf-8"))["подключения"][1]
        self.assertEqual((site["папка"], site["полный_доступ"]), (str(folder), False))
        self.assertEqual(path, work / "site_map_experience.json")
        self.assertEqual(path.read_text(encoding="utf-8"), saved.read_text(encoding="utf-8"))
        es.prepare_task(self.conn, source, registry, work, folder, fresh_memory=True)
        self.assertFalse(path.exists())  # без памяти задача начинает с пустого опыта
        path.write_text("{}", encoding="utf-8")
        es.prepare_task(self.conn, source, registry, work, folder)  # самоисследование: опыт копий общий
        self.assertTrue(path.exists())

    def test_recipe_for_batch_uses_step_objects(self):
        args = {"object": "папка сайта", "action": "несколько правок",
                "values": {"правки": [{"объект": "index.html"}, {"объект": "about.html"}]}}
        run = {"запрос": "Год в подвале", "инструменты": [
            {"имя": "site_find", "аргументы": {"text": "© 2026"}, "ошибка": None},
            {"имя": "site_act", "аргументы": args, "ошибка": None}]}
        self.assertEqual(es.recipe_text(run), "«Год в подвале»: site_find «© 2026» -> несколько правок в index.html, about.html")
        self.assertEqual(es._objects(run), "*")


    def test_transfer_skips_agent_records_from_copies(self):
        mem = self.tmp_mem()
        mem.add("место", "contacts.html", "часы: стало 11:00 по запросу на копии", "Суббота", "запрос")  # site_remember
        mem.add("ошибка", "contacts.html", "проверка отказала: снят тег strong", None, "запрос")  # ядро
        res = es.transfer(mem, self.conn)
        self.assertEqual(len(res["перенесено"]), 1)
        self.assertEqual([r["вид"] for r in ex.Memory(self.conn).records()], ["ошибка"])


    def test_recipe_keeps_only_short_path(self):
        """Замер после правок: рецепт с тупиковыми поисками учил агента делать 4 поиска вместо одного."""
        run = {"запрос": "На всех страницах исправь часы работы: в воскресенье теперь с 10:00 до 16:00, а не до 17:00, "
                         "и проверь подвал", "инструменты": [
            {"имя": "site_find", "аргументы": {"text": "Вс"}, "ошибка": None, "найдено": 0},
            {"имя": "site_find", "аргументы": {"text": "Режим работы"}, "ошибка": None, "найдено": 2},
            {"имя": "site_find", "аргументы": {"text": "17:00"}, "ошибка": None, "найдено": 6},
            {"имя": "site_read", "аргументы": {"object": "kontakty.html"}, "ошибка": None},
            {"имя": "site_act", "аргументы": {"action": "заменить фрагмент", "object": "kontakty.html"}, "ошибка": None}]}
        text = es.recipe_text(run)
        self.assertTrue(text.endswith(": site_find «17:00» -> заменить фрагмент в kontakty.html"), text)
        self.assertLessEqual(len(text.split("»:")[0]), es.RECIPE_QUERY + 2)  # запрос обрезан


if __name__ == "__main__":
    unittest.main()
