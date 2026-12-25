"""Живые статусы систем, страница «Системы» для оператора, группы вкладок (план_интерфейс.md, часть А)."""

import json
import socket
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
for path in (ROOT, ROOT / "prototype"):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))


class ChecksTest(unittest.TestCase):
    def test_onec_stub_and_com(self):
        from desktop.core import health

        with mock.patch.dict("os.environ", {"ONEC_BACKEND": "stub"}):
            self.assertEqual(health.check_onec()[0], "stub")
        with tempfile.TemporaryDirectory() as tmp, mock.patch("onec_settings.load") as load:
            load.return_value = {"backend": "com", "connection": f'File="{tmp}";Usr="Админ";'}
            self.assertEqual(health.check_onec()[0], "bad")  # файла базы нет
            (Path(tmp) / "1Cv8.1CD").write_bytes(b"x")
            self.assertEqual(health.check_onec()[0], "ok")
            load.return_value = {"backend": "com", "connection": ""}
            self.assertEqual(health.check_onec()[0], "bad")

    def test_docs_folder(self):
        from desktop.core import health

        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "a.xlsx").write_bytes(b"")
            with mock.patch("connections.get", return_value={"папка": tmp}):
                status, text = health.check_docs()
            self.assertEqual(status, "ok")
            self.assertIn("1", text)
        with mock.patch("connections.get", return_value={"папка": str(Path(tmp) / "нет")}):
            self.assertEqual(health.check_docs()[0], "bad")
        with mock.patch("connections.get", return_value=None):
            self.assertEqual(health.check_docs()[0], "off")

    def test_site_folder_and_preview_port(self):
        from desktop.core import health

        with tempfile.TemporaryDirectory() as tmp:
            conn = [{"id": "site", "тип": "site_files", "папка": tmp}]
            with mock.patch("connections.connections", return_value=conn), \
                    mock.patch.object(health, "port_open", return_value=False):
                self.assertEqual(health.check_site()[0], "warn")
            with mock.patch("connections.connections", return_value=conn), \
                    mock.patch.object(health, "port_open", return_value=True):
                self.assertEqual(health.check_site()[0], "ok")

    def test_port_open(self):
        from desktop.core import health

        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            s.listen(1)
            self.assertTrue(health.port_open(s.getsockname()[1]))

    def test_ollama(self):
        from desktop.core import health
        import router

        class Resp:
            def __init__(self, names):
                self.data = json.dumps({"models": [{"name": n} for n in names]}).encode()

            def read(self, *a):
                return self.data

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

        with mock.patch("urllib.request.urlopen", side_effect=OSError("нет")):
            self.assertEqual(health.check_ollama()[0], "bad")
        with mock.patch("urllib.request.urlopen", return_value=Resp([router.ROUTER_MODEL + ":latest"])):
            self.assertEqual(health.check_ollama()[0], "ok")
        with mock.patch("urllib.request.urlopen", return_value=Resp(["другая"])):
            self.assertEqual(health.check_ollama()[0], "warn")

    def test_keys_only_presence(self):
        from desktop.core import health

        with mock.patch.dict("os.environ", {"DEEPSEEK_API_KEY": "x"}):
            self.assertEqual(health.CHECKS["deepseek"]()[0], "ok")
        with mock.patch.dict("os.environ", {}, clear=True):
            self.assertEqual(health.CHECKS["gigachat"]()[0], "warn")

    def test_executor_follows_provider(self):
        from desktop.core import health

        with mock.patch.dict("os.environ", {"DEEPSEEK_API_KEY": "x"}, clear=True):
            status, text = health.CHECKS["executor"]()
            self.assertEqual(status, "ok")
            self.assertIn("DeepSeek", text)
        with mock.patch.dict("os.environ", {"EXECUTOR_PROVIDER": "star", "DEEPSEEK_API_KEY": "x"}, clear=True):
            status, text = health.CHECKS["executor"]()
            self.assertEqual(status, "warn")  # ключ AI STAR не задан, ключ DeepSeek не в счёт
            self.assertIn("AI STAR, claude-sonnet-5-5", text)
        with mock.patch.dict("os.environ", {"EXECUTOR_PROVIDER": "star", "STARIMG_API_KEY": "x",
                                            "EXECUTOR_MODEL": "claude-haiku-5-5"}, clear=True):
            self.assertEqual(health.CHECKS["executor"](), ("ok", "AI STAR, claude-haiku-5-5: ключ задан "
                                                                 "(сеть не проверялась)"))
        with mock.patch.dict("os.environ", {"EXECUTOR_PROVIDER": "star", "STARIMG_API_KEY": "x",
                                            "STARIMG_API_KEY_2": "y"}, clear=True):
            status, text = health.CHECKS["executor"]()
            self.assertEqual(status, "ok")
            self.assertIn("AI STAR, claude-sonnet-5-5: ключей 2", text)
        with mock.patch.dict("os.environ", {"EXECUTOR_PROVIDER": "star", "EXECUTOR_FALLBACK": "grace",
                                            "GRACE_API_KEY": "g"}, clear=True):
            status, text = health.CHECKS["executor"]()
            self.assertEqual(status, "warn")
            self.assertIn("AI STAR, claude-sonnet-5-5: ключ не найден; запасной Grace, claude-sonnet-5-5: ключей 1",
                          text)
        with mock.patch.dict("os.environ", {"EXECUTOR_PROVIDER": "другой"}, clear=True):
            self.assertEqual(health.check({"check": "executor"})["status"], "bad")

    def test_check_without_field_and_failing_check(self):
        from desktop.core import health

        self.assertEqual(health.check({"status": "off"})["status"], "off")
        with mock.patch.dict(health.CHECKS, {"x": mock.Mock(side_effect=RuntimeError("сбой"))}):
            result = health.check({"check": "x"})
        self.assertEqual(result["status"], "bad")
        self.assertIn("сбой", result["text"])


class WidgetCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from PySide6.QtWidgets import QApplication

        cls.app = QApplication.instance() or QApplication(["test", "-platform", "offscreen"])


class SystemsPageTest(WidgetCase):
    def make(self):
        from desktop.core.context import AppContext
        from desktop.core.events import EventBus
        from desktop.modules.systems import SystemsModule

        items = [{"title": "Маршрутизатор", "short": "Маршрутизатор", "status": "ok", "in_status_bar": True,
                  "check": "ollama", "about": "Локальная модель", "role": "Ollama, техника", "note": ""},
                 {"title": "Битрикс24", "short": "Битрикс24", "status": "off", "about": "CRM"}]
        ctx = AppContext(EventBus(), {"systems": items})
        module = SystemsModule()
        with mock.patch("desktop.core.health.QTimer.singleShot"), \
                mock.patch("desktop.modules.systems.QTimer.singleShot"):
            module.setup(ctx)
        return ctx, module

    def test_cards_and_live_status(self):
        from desktop.core import health

        ctx, module = self.make()
        with mock.patch.object(module, "_site_connections", return_value=[]):
            page = module.create_widget()
        bar = module.create_status_widget()
        card = module.cards[0]
        self.assertTrue(card.details.isHidden())  # техника свёрнута
        self.assertIn("Ollama, техника", card.details.text())
        card.more.click()
        self.assertFalse(card.details.isHidden())
        self.assertTrue(module.ollama_button.isHidden())
        ctx.bus.publish(health.HEALTH, {0: {"status": "bad", "text": "Ollama не отвечает", "time": "10:00:00"},
                                        1: {"status": "off", "text": "", "time": "10:00:00"}})
        self.app.processEvents()
        self.assertEqual(card.state.text(), "недоступно")
        self.assertIn("Ollama не отвечает", card.check_text.text())
        self.assertFalse(module.ollama_button.isHidden())
        self.assertIn("Ollama не отвечает", module.dots[0].toolTip())
        ctx.bus.publish(health.HEALTH, {0: {"status": "ok", "text": "Ollama", "time": "10:01:00"}})
        self.app.processEvents()
        self.assertTrue(module.ollama_button.isHidden())
        page.deleteLater()
        bar.deleteLater()

    def test_start_ollama_button(self):
        from desktop.core import health

        ctx, module = self.make()
        module.create_status_widget()
        with mock.patch.object(health, "start_ollama", return_value="Ollama запускается…") as start, \
                mock.patch("desktop.modules.systems.QTimer.singleShot") as later:
            module._start_ollama()
        start.assert_called_once()
        later.assert_called_once()

    def test_grid_columns(self):
        from PySide6.QtWidgets import QLabel
        from desktop.modules.systems import CardGrid

        grid = CardGrid([QLabel(str(i)) for i in range(3)])
        grid.resize(700, 400)
        grid.show()
        self.app.processEvents()
        self.assertEqual(grid.columns, 1)
        grid.resize(1200, 400)
        self.app.processEvents()
        self.assertEqual(grid.columns, 2)
        grid.close()


class MonitorTest(WidgetCase):
    def test_run_publishes(self):
        import time
        from desktop.core import health
        from desktop.core.events import EventBus

        bus = EventBus()
        got = []
        bus.subscribe(health.HEALTH, got.append)
        monitor = health.HealthMonitor(bus, [{"status": "off"}], interval_ms=10_000_000)
        monitor.run_now()
        monitor.run_now()  # второй вызов во время проверки игнорируется
        for _ in range(50):
            self.app.processEvents()
            if got:
                break
            time.sleep(0.02)
        self.assertEqual(len(got), 1)
        self.assertEqual(got[0][0]["status"], "off")
        self.assertEqual(monitor.latest, got[0])


class RailGroupsTest(unittest.TestCase):
    def test_groups(self):
        from types import SimpleNamespace
        from desktop.layouts.workspace import rail_groups

        mods = [SimpleNamespace(id=i) for i in ("browser", "documents", "system_map", "reports", "systems", "x")]
        groups = [{"title": "Работа", "modules": ["browser", "documents", "reports"]},
                  {"title": "Настройка", "modules": ["system_map", "systems", "нет_такого"]}]
        result = [(t, [m.id for m in ms]) for t, ms in rail_groups(mods, groups)]
        self.assertEqual(result, [("Работа", ["browser", "documents", "reports"]),
                                  ("Настройка", ["system_map", "systems"]), ("", ["x"])])
        self.assertEqual([[m.id for m in ms] for _, ms in rail_groups(mods, None)], [[m.id for m in mods]])

    def test_config_groups_cover_pages(self):
        config = json.loads((ROOT / "desktop" / "config.json").read_text(encoding="utf-8"))
        grouped = [m for g in config["groups"] for m in g["modules"]]
        pages = [m for m in config["modules"] if m != "chat"]
        self.assertEqual(sorted(grouped), sorted(pages))
        self.assertTrue(all(s.get("about") for s in config["systems"]))


if __name__ == "__main__":
    unittest.main()
