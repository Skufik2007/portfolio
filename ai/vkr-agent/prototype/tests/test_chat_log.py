"""Журнал чата приложения: события агента и решения человека пишутся в JSONL."""

import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


class ChatLogTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from PySide6.QtWidgets import QApplication  # одно приложение Qt на все тесты, в том числе с виджетами

        cls.app = QApplication.instance() or QApplication(["test", "-platform", "offscreen"])

    def test_events_written(self):
        from desktop.core.agent import (AnswerEvent, BusyEvent, ConfirmRequest, RouteEvent, ToolCallEvent,
                                        UserMessage)
        from desktop.core.chat_log import DETAILS_LIMIT, ChatLog
        from desktop.core.events import EventBus, Topics

        with tempfile.TemporaryDirectory() as tmp:
            bus = EventBus()
            log = ChatLog(bus, context=lambda: "site", directory=Path(tmp))
            request = ConfirmRequest("1", "site", "site_act", {"action": "css"}, verdict="можно",
                                     warnings=["меняет цвет шапки"], changes=[{"было": "a", "стало": "b"}])
            for event in (UserMessage("Сделай синим"), BusyEvent(True, "думает…"), RouteEvent("site", 0.4),
                          ToolCallEvent("site", "site_read", {}, "ок", "x" * (DETAILS_LIMIT + 50)), request,
                          AnswerEvent("Готово")):
                bus.publish(Topics.AGENT_EVENT, event)
            bus.publish(Topics.ACTION_RESOLVED, {"request": request, "approved": False})
            self.app.processEvents()

            lines = [json.loads(s) for s in log.path().read_text(encoding="utf-8").splitlines()]
            kinds = [r["событие"] for r in lines]
            self.assertEqual(kinds, ["запрос", "маршрут", "инструмент", "подтверждение", "ответ", "решение"])
            self.assertEqual(lines[0]["text"], "Сделай синим")
            self.assertEqual(lines[0]["открыто"], "site")
            self.assertTrue(lines[2]["details"].endswith("…"))
            self.assertLessEqual(len(lines[2]["details"]), DETAILS_LIMIT + 1)
            self.assertEqual(lines[3]["verdict"], "можно")
            self.assertEqual(lines[3]["warnings"], ["меняет цвет шапки"])
            self.assertEqual(lines[3]["changes"][0]["стало"], "b")
            self.assertEqual(lines[5], {**lines[5], "tool": "site_act", "выполнить": False})

    def test_info_goes_to_status_and_log(self):
        from desktop.core.agent import InfoEvent, LiveAgent
        from desktop.core.chat_log import ChatLog
        from desktop.core.events import EventBus, Topics

        with tempfile.TemporaryDirectory() as tmp:
            bus = EventBus()
            log = ChatLog(bus, directory=Path(tmp))
            status, events = [], []
            bus.subscribe(Topics.STATUS, status.append)
            bus.subscribe(Topics.AGENT_EVENT, events.append)
            agent = LiveAgent.__new__(LiveAgent)  # без запуска ядра: проверяется только разбор события
            agent.bus = bus
            text = "Ключ 1 AI STAR исчерпан или недоступен (402), переключаюсь на Grace (claude-sonnet-5-5), ключ 1."
            agent._on_core_event("info", {"text": text})
            self.app.processEvents()
            self.assertEqual(status, [text])
            self.assertEqual(events, [InfoEvent(text)])
            lines = [json.loads(s) for s in log.path().read_text(encoding="utf-8").splitlines()]
            self.assertEqual([(r["событие"], r["text"]) for r in lines], [("служебное", text)])


    def test_unwritable_dir_does_not_raise(self):
        from desktop.core.agent import AnswerEvent
        from desktop.core.chat_log import ChatLog
        from desktop.core.events import EventBus, Topics

        with tempfile.TemporaryDirectory() as tmp:
            blocker = Path(tmp) / "file"
            blocker.write_text("x", encoding="utf-8")
            bus = EventBus()
            ChatLog(bus, directory=blocker / "logs")
            bus.publish(Topics.AGENT_EVENT, AnswerEvent("ответ"))
            self.app.processEvents()


if __name__ == "__main__":
    unittest.main()
