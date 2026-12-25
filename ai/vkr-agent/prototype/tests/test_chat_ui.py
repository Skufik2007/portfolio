"""Чат приложения: шаги агента простыми словами, «было -> стало» как сравнение, подсказки по открытой системе."""

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
for path in (ROOT, ROOT / "prototype"):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))
# платформа offscreen передаётся аргументом: переменная окружения попала бы в стенды Qt других тестов


class StepTextTest(unittest.TestCase):
    def test_human_step(self):
        from desktop.core.agent import human_step, route_step

        self.assertEqual(human_step("site", "site_search_system_map", {"query": "цвета"}, "найдено: 1"),
                         ("Поиск в карте системы: цвета", False))
        self.assertEqual(human_step("site", "site_read", {"object": "style.css", "fields": ["--accent"]})[0],
                         "Чтение: style.css: --accent")
        self.assertEqual(human_step("1c", "find_client", {"name": "Васильева"})[0], "Поиск клиента: Васильева")
        self.assertEqual(human_step("1c", "get_parts_stock", {"part": "масло"}, "ошибка: нет связи"),
                         ("Остатки на складе: масло (ошибка: нет связи)", True))
        self.assertEqual(human_step("site", "site_act", {"object": "style.css", "action": "изменить стили"})[0],
                         "Действие выполнено: изменить стили · style.css")
        self.assertEqual(human_step("1c", "create_work_order", {"client": "Васильева"})[0],
                         "Заказ-наряд создан: Васильева")
        self.assertEqual(human_step("1c", "unknown_tool", {})[0], "Обращение: unknown_tool")
        self.assertEqual(route_step("site", 0.42), "Запрос к системе «Сайт (файлы)» · 0.4 с")
        self.assertIn("вне подключённых", route_step("other", 1))


class WidgetCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from PySide6.QtWidgets import QApplication

        cls.app = QApplication.instance() or QApplication(["test", "-platform", "offscreen"])


class DiffTest(WidgetCase):
    def test_diff_html_warning_first(self):
        from desktop.modules.chat.widget import diff_html

        text = diff_html([{"блок": "h1-1", "было": "А", "стало": "Б"},
                          {"блок": "index.html: проверка", "было": "", "стало": "удалён <small>",
                           "предупреждение": True}])
        self.assertLess(text.index("удалён &lt;small&gt;"), text.index("h1-1"))
        self.assertNotIn("<s></s>", text)

    def test_diff_html(self):
        from desktop.modules.chat.widget import args_html, diff_html

        text = diff_html([{"переменная": "--accent", "было": "#1b3a6b", "стало": "#1f7a3d",
                           "затронет": [".hero (фон)", "<h2>"]},
                          {"блок": "h1-1", "было": "Мотор", "стало": "Подшипник"}])
        self.assertIn("<s>#1b3a6b</s>", text)
        self.assertIn("background-color:#1f7a3d", text)  # образец цвета
        self.assertIn("затронет", text)
        self.assertIn("&lt;h2&gt;", text)  # текст экранируется
        self.assertNotIn("background-color:Мотор", text)
        self.assertIn("+&nbsp;Подшипник", text)
        self.assertIn("и ещё 1", diff_html([{"блок": str(i), "было": "a", "стало": "b"} for i in range(13)]))
        self.assertIn("+ Васильева", args_html([("клиент", "Васильева")], new=True))
        self.assertNotIn("+ ", args_html([("клиент", "Васильева")]))


class ChatPanelTest(WidgetCase):
    def make(self):
        from desktop.core.context import AppContext
        from desktop.core.events import EventBus
        from desktop.modules.chat.widget import ChatPanel

        config = {"chat": {"hints": ["общая"], "hints_by_system": {"site": ["сайт 1", "сайт 2"], "1c": ["1С"]}}}
        ctx = AppContext(EventBus(), config)
        return ctx, ChatPanel(ctx)

    def hint_texts(self, panel):
        return [panel.hints.itemAt(i).widget().text() for i in range(panel.hints.count())]

    def test_hints_follow_view(self):
        from desktop.core.events import Topics

        ctx, panel = self.make()
        self.assertEqual(self.hint_texts(panel), ["общая"])
        ctx.bus.publish(Topics.VIEW, {"page": "reports"})
        self.app.processEvents()
        self.assertEqual(self.hint_texts(panel), ["1С"])
        self.assertIn("1С", panel.hints_title.text())
        ctx.bus.publish(Topics.VIEW, {"page": "documents"})  # для документов подсказок нет: общие
        self.app.processEvents()
        self.assertEqual(self.hint_texts(panel), ["общая"])
        self.assertTrue(panel.hints_title.isHidden())

    def test_block_link_inserted_at_cursor(self):
        """Alt + клик по блоку сайта: ссылка вставляется у курсора, начатый текст не стирается, ничего не уходит."""
        from desktop.core.events import Topics

        ctx, panel = self.make()
        panel.input.setText("поменяй ")
        panel.input.end(False)
        before = panel.feed.count()
        ctx.bus.publish(Topics.CHAT_INSERT, "index.html, заголовок #hero-title «А»: ")
        self.app.processEvents()
        self.assertEqual(panel.input.text(), "поменяй index.html, заголовок #hero-title «А»: ")
        self.assertEqual(panel.feed.count(), before)  # в ленту ничего не ушло: запрос не отправлен

    def test_steps_block(self):
        from desktop.core.agent import AnswerEvent, RouteEvent, ToolCallEvent, UserMessage
        from desktop.core.events import Topics
        from desktop.modules.chat.widget import StepsBlock

        ctx, panel = self.make()
        for event in (UserMessage("Сделай зелёным"), RouteEvent("site", 0.5),
                      ToolCallEvent("site", "site_describe_object", {"name": "style.css"}, "объект: style.css"),
                      ToolCallEvent("site", "site_read", {"object": "style.css"}, "ошибка: нет файла"),
                      AnswerEvent("Готово"), UserMessage("ещё"),
                      ToolCallEvent("site", "site_read", {"object": "index.html"}, "")):
            ctx.bus.publish(Topics.AGENT_EVENT, event)
        self.app.processEvents()
        blocks = panel.findChildren(StepsBlock)
        self.assertEqual(len(blocks), 2)  # новый блок на каждый запрос
        first = blocks[0]
        self.assertEqual(len(first.tech), 2)
        self.assertIn("2 обращения", first.toggle.text())
        self.assertTrue(all(line.isHidden() for line in first.tech))  # техника свёрнута
        first.toggle.click()
        self.assertFalse(any(line.isHidden() for line in first.tech))
        self.assertIn("site_read", first.tech[1].text())
        from PySide6.QtWidgets import QLabel

        texts = [w.text() for w in first.findChildren(QLabel)]
        self.assertIn("→ Запрос к системе «Сайт (файлы)» · 0.5 с", texts)
        self.assertIn("✓ Описание объекта: style.css", texts)
        self.assertIn("✗ Чтение: style.css (ошибка: нет файла)", texts)


class UndoButtonTest(WidgetCase):
    """Кнопка «Отменить эту правку» под выполненной правкой сайта (план_отмена_правки.md)."""

    def setUp(self):
        import json
        import shutil
        import tempfile
        from unittest import mock

        import site_files as sf
        from desktop.core.agent import ToolCallEvent
        from desktop.core.context import AppContext
        from desktop.core.events import EventBus, Topics
        from desktop.modules.chat.widget import ChatPanel

        self.tmp = tempfile.TemporaryDirectory()
        self.folder = Path(self.tmp.name) / "site"
        shutil.copytree(ROOT / "prototype" / "data" / "site_demo", self.folder)
        self.source = (self.folder / "index.html").read_text(encoding="utf-8")
        patch = mock.patch.object(ChatPanel, "_site_folder", staticmethod(lambda system: self.folder))
        patch.start()
        self.addCleanup(patch.stop)
        self.ctx = AppContext(EventBus(), {"chat": {}})
        self.panel = ChatPanel(self.ctx)
        self.resolved = []
        self.ctx.bus.subscribe(Topics.ACTION_RESOLVED, self.resolved.append)
        result = sf.perform(self.folder, "index.html", "edit", {"h1-1": "Зимний сервис"})
        self.ctx.bus.publish(Topics.AGENT_EVENT, ToolCallEvent(
            "site", "site_act", {"object": "index.html", "action": "изменить блоки"}, "выполнено: True",
            json.dumps(result, ensure_ascii=False)))
        self.app.processEvents()

    def tearDown(self):
        self.tmp.cleanup()

    def buttons(self):
        from PySide6.QtWidgets import QPushButton

        return [b for b in self.panel.findChildren(QPushButton)
                if b.text() in ("Отменить эту правку", "Правка отменена")]

    def click(self, answer):
        from unittest import mock
        from PySide6.QtWidgets import QMessageBox

        with mock.patch.object(QMessageBox, "question", return_value=answer) as ask, \
                mock.patch.object(QMessageBox, "information") as info:
            self.buttons()[0].click()
        return ask, info

    def test_button_only_for_done_edit(self):
        import json
        from desktop.core.agent import ToolCallEvent
        from desktop.core.events import Topics

        self.assertEqual(len(self.buttons()), 1)
        for details in (json.dumps({"ошибка": "нет блока"}, ensure_ascii=False),
                        json.dumps({"выполнено": True, "файл": "index.html", "изменения": []}, ensure_ascii=False),
                        ""):
            self.ctx.bus.publish(Topics.AGENT_EVENT, ToolCallEvent("site", "site_act", {}, "", details))
        self.ctx.bus.publish(Topics.AGENT_EVENT, ToolCallEvent("site", "site_read", {}, "", '{"выполнено": true, '
                                                              '"копия_до_изменения": "x"}'))
        self.app.processEvents()
        self.assertEqual(len(self.buttons()), 1)

    def test_yes_undoes(self):
        from PySide6.QtWidgets import QMessageBox

        ask, _ = self.click(QMessageBox.StandardButton.Yes)
        self.assertIn("Зимний сервис", ask.call_args.args[2])
        self.assertEqual((self.folder / "index.html").read_text(encoding="utf-8"), self.source)
        button = self.buttons()[0]
        self.assertEqual(button.text(), "Правка отменена")
        self.assertFalse(button.isEnabled())
        self.assertEqual(len(self.resolved), 1)
        self.assertEqual(self.resolved[0]["request"].tool, "site_undo")

    def test_no_keeps_file(self):
        from PySide6.QtWidgets import QMessageBox

        self.click(QMessageBox.StandardButton.No)
        self.assertIn("Зимний сервис", (self.folder / "index.html").read_text(encoding="utf-8"))
        self.assertTrue(self.buttons()[0].isEnabled())
        self.assertEqual(self.resolved, [])

    def test_refused_when_changed_later(self):
        import site_files as sf
        from PySide6.QtWidgets import QMessageBox

        sf.perform(self.folder, "index.html", "edit", {"h1-1": "Летний сервис"})
        ask, info = self.click(QMessageBox.StandardButton.Yes)
        ask.assert_not_called()
        self.assertIn("файл менялся", info.call_args.args[2])
        self.assertIn("Летний", (self.folder / "index.html").read_text(encoding="utf-8"))

    def test_disabled_while_busy(self):
        from desktop.core.agent import BusyEvent
        from desktop.core.events import Topics

        self.ctx.bus.publish(Topics.AGENT_EVENT, BusyEvent(True))
        self.app.processEvents()
        self.assertFalse(self.buttons()[0].isEnabled())
        self.ctx.bus.publish(Topics.AGENT_EVENT, BusyEvent(False))
        self.app.processEvents()
        self.assertTrue(self.buttons()[0].isEnabled())


class SystemsExperienceTest(WidgetCase):
    """Раздел «Опыт агента» на странице «Системы»: подтвердить правило агента, добавить правило человека."""

    def test_confirm_and_add_rule(self):
        import tempfile
        from unittest import mock

        import experience
        from PySide6.QtWidgets import QLineEdit, QPushButton
        from desktop.core.agent import human_step
        from desktop.modules.systems import SystemsModule

        with tempfile.TemporaryDirectory() as tmp:
            conn = {"id": "site", "название": "Сайт", "тип": "site_files", "папка": tmp,
                    "карта": str(Path(tmp) / "site_map.json")}
            mem = experience.Memory(conn)
            rec = mem.add("правило", "*", "цены сверять с прейскурантом 1С", None, "запрос")
            module = SystemsModule()
            with mock.patch.object(SystemsModule, "_site_connections", staticmethod(lambda: [conn])):
                box = module._experience_section()
                confirm = [b for b in box.findChildren(QPushButton) if b.text() == "Подтвердить"]
                self.assertEqual(len(confirm), 1)
                confirm[0].click()
                self.assertEqual(mem.records()[0]["статус"], "применяется")
                field = box.findChild(QLineEdit)
                field.setText("акции согласовывать с маркетингом")
                next(b for b in box.findChildren(QPushButton) if b.text() == "Добавить правило").click()
                added = mem.records()[-1]
                self.assertEqual((added["источник"], added["статус"]), ("человек", "применяется"))
                self.assertNotEqual(added["id"], rec["id"])
        self.assertEqual(human_step("site", "site_remember", {"текст": "часы в списке"})[0],
                         "Запомнено на будущее: часы в списке")


if __name__ == "__main__":
    unittest.main()
