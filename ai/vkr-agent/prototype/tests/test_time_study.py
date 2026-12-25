"""Замер «вручную или через окно»: разбор журнала, токены, итог (план_замер.md)."""

import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
for path in (ROOT, ROOT / "prototype"):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

import time_study as ts  # noqa: E402

LOG = [
    {"время": "2026-12-02T10:00:00", "событие": "запрос", "text": "Заполни акт выполненных  работ по заказ-наряду 31"},
    {"время": "2026-12-02T10:00:05", "событие": "маршрут", "system": "docs"},
    {"время": "2026-12-02T10:00:09", "событие": "токены", "model": "m", "total": 1000, "prompt": 900,
     "completion": 100, "cached": 600},
    {"время": "2026-12-02T10:00:10", "событие": "инструмент", "name": "get_work_order"},
    {"время": "2026-12-02T10:00:20", "событие": "подтверждение", "tool": "docs_act"},
    {"время": "2026-12-02T10:00:50", "событие": "решение", "выполнить": True},
    {"время": "2026-12-02T10:00:55", "событие": "токены", "model": "m", "total": 500, "prompt": 450,
     "completion": 50, "cached": 400},
    {"время": "2026-12-02T10:01:00", "событие": "ответ", "text": "Готово"},
    {"время": "2026-12-02T10:05:00", "событие": "запрос", "text": "Что-то другое"},
    {"время": "2026-12-02T10:05:04", "событие": "ответ", "text": "Ок"},
    {"время": "2026-12-02T10:10:00", "событие": "запрос", "text": "заполни акт выполненных работ по заказ-наряду 31"},
    {"время": "2026-12-02T10:10:40", "событие": "ответ", "text": "Готово"},
]
SCENARIOS = [{"id": "1", "название": "Акт", "запрос": "Заполни акт выполненных работ по заказ-наряду 31"},
             {"id": "4", "название": "Часы", "запрос": ""}]
TARIFF = {"источник": "тест", "курс_к_рублю": 100, "вход_за_млн": 0.5, "вход_из_кэша_за_млн": 0.1,
          "выход_за_млн": 2.0}


class TimeStudyTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.log = Path(self.tmp.name) / "chat.jsonl"
        self.log.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in LOG) + "\n", encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def runs(self):
        return ts.requests(ts.read_log([self.log]))

    def test_measure_request(self):
        first = self.runs()[0]
        self.assertEqual(first["секунд_всего"], 60)
        self.assertEqual(first["ожидание_человека"], 30)
        self.assertEqual(first["секунд_агента"], 30)
        self.assertEqual(first["инструментов"], 1)
        self.assertEqual((first["токенов"], first["токенов_запрос"], first["токенов_ответ"], first["токенов_из_кэша"]),
                         (1500, 1350, 150, 1000))
        self.assertEqual(first["маршрут"], "docs")
        self.assertTrue(first["подтверждено"])

    def test_assign_by_text_and_repeats(self):
        found = ts.assign(self.runs(), SCENARIOS)
        self.assertEqual([r["повтор"] for r in found["1"]], [1, 2])  # регистр и пробелы не важны
        self.assertEqual(found["4"], [])  # пустой запрос ни с чем не сопоставляется

    def test_since(self):
        runs = ts.requests(ts.read_log([self.log], ts.datetime.fromisoformat("2026-12-02T10:04:00")))
        self.assertEqual(len(runs), 2)

    def test_rubles(self):
        run = self.runs()[0]
        # (350 × 0,5 + 1000 × 0,1 + 150 × 2) / 1e6 × 100
        self.assertAlmostEqual(ts.rubles(run, TARIFF), round((350 * 0.5 + 1000 * 0.1 + 150 * 2) / 1e6 * 100, 2))
        self.assertIsNone(ts.rubles(run, {}))
        no_cache = {**TARIFF, "вход_из_кэша_за_млн": None}
        self.assertAlmostEqual(ts.rubles(run, no_cache), round((1350 * 0.5 + 150 * 2) / 1e6 * 100, 2))

    def test_summary_and_saving(self):
        found = ts.assign(self.runs(), SCENARIOS)
        manual = [{"сценарий": "1", "способ": "вручную", "секунд": 200, "ошибок": 1},
                  {"сценарий": "1", "способ": "вручную", "секунд": 240, "ошибок": 0},
                  {"сценарий": "1", "способ": "приложение", "ошибок": 0}]
        rows = ts.summary(SCENARIOS, found, manual, TARIFF)
        row = rows[0]
        self.assertEqual(row["вручную_секунд"], 220)
        self.assertEqual(row["приложение_секунд"], 50)  # медиана 60 и 40
        self.assertEqual(row["вручную_ошибок"], 1)
        self.assertEqual(row["быстрее_в_раз"], 4.4)
        self.assertIsNone(rows[1]["вручную_секунд"])
        saving = ts.monthly_saving(rows, {"1": 20})
        self.assertEqual(saving["часов_в_месяц"], round(20 * 170 / 3600, 1))
        text = ts.report_md(rows, TARIFF, ["chat.jsonl"])
        self.assertIn("| 1 | Акт | 220 (2) | 50 (2) | 15 | 750 |", text)
        self.assertIn("4,4 раза", text)
        self.assertIn("нет данных", text)

    def test_scenarios_file_valid(self):
        data = json.loads((ROOT / "prototype" / "data" / "time_study_scenarios.json").read_text(encoding="utf-8"))
        ids = [s["id"] for s in data["сценарии"]]
        self.assertEqual(ids, ["1", "2", "3", "4", "5", "6"])
        texts = [ts._norm(s["запрос"]) for s in data["сценарии"] if s["запрос"]]
        self.assertEqual(len(texts), len(set(texts)))


class UsageEventTest(unittest.TestCase):
    def test_core_usage_goes_to_chat_log(self):
        from types import SimpleNamespace
        from desktop.core.chat_log import KINDS

        self.assertEqual(KINDS["UsageEvent"], "токены")
        import agent_core

        got = []
        core = agent_core.AgentCore.__new__(agent_core.AgentCore)
        core.emit = lambda kind, data: got.append((kind, data))
        usage = SimpleNamespace(total_tokens=10, prompt_tokens=7, completion_tokens=3, prompt_cache_hit_tokens=5)
        core._emit_usage(SimpleNamespace(usage=usage))
        self.assertEqual(got, [("usage", {"модель": agent_core.MODEL, "всего": 10, "запрос": 7, "ответ": 3,
                                          "из_кэша": 5})])
        got.clear()
        core._emit_usage(SimpleNamespace(usage=None))
        self.assertEqual(got, [])


if __name__ == "__main__":
    unittest.main()
