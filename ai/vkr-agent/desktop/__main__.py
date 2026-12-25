"""Запуск:  python -m desktop

Агент задаётся в config.json (agent.backend: "live" или "demo"):
  live  настоящее ядро prototype/agent_core.py (DeepSeek, MCP-сервер 1С, GigaChat, Ollama)
  demo  заготовленные сценарии без сети и моделей

Ключи:
  --demo-agent       запустить с демо-агентом независимо от config.json
  --say "текст"      отправить сообщение ассистенту после запуска (можно несколько раз)
  --page journal     открыть страницу модуля
  --open URL         открыть адрес во вкладке «Браузера» (можно несколько раз)
  --screenshot a.png сохранить снимок окна через --delay мс и выйти
"""

import argparse
import logging
import os
import sys

# QtWebEngine нужно импортировать до создания QApplication
try:
    import PySide6.QtWebEngineWidgets  # noqa: F401
except ImportError:
    pass

from PySide6.QtCore import Qt, QTimer
from PySide6.QtWidgets import QApplication

from desktop import layouts
from desktop.core.agent import create_agent
from desktop.core.context import AppContext, load_config
from desktop.core.events import EventBus, Topics
from desktop.core.registry import discover
from desktop.core.theme import stylesheet
from desktop.core.window import MainWindow


def create_app() -> QApplication:
    app = QApplication(sys.argv)
    app.setApplicationName("Единое окно")
    app.setStyle("Fusion")
    # тема рассчитана на светлую схему; без этого Fusion берёт тёмную палитру из настроек Windows
    app.styleHints().setColorScheme(Qt.ColorScheme.Light)
    app.setStyleSheet(stylesheet())
    return app


def enable_cdp(browser: dict) -> None:
    """Отладочный порт встроенного браузера для разведчика и исполнителя веба (prototype/web_cdp.py).

    Только 127.0.0.1: с другого компьютера порт недоступен. Любая программа на этом компьютере может
    управлять вкладками, где выполнен вход, поэтому порт выключается пустым browser.cdp_port.
    Переменная должна быть задана до создания QApplication.
    """
    port = browser.get("cdp_port")
    if port and "QTWEBENGINE_REMOTE_DEBUGGING" not in os.environ:
        os.environ["QTWEBENGINE_REMOTE_DEBUGGING"] = f"127.0.0.1:{int(port)}"


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    config = load_config()
    parser = argparse.ArgumentParser(prog="python -m desktop")
    parser.add_argument("--layout", choices=list(layouts.LAYOUTS), default=config.get("layout", "workspace"))
    parser.add_argument("--demo-agent", action="store_true")
    parser.add_argument("--say", action="append", default=[])
    parser.add_argument("--page")
    parser.add_argument("--open", action="append", default=[], metavar="URL",
                        help="открыть адрес во вкладке «Браузера» после запуска (можно несколько раз)")
    parser.add_argument("--screenshot")
    parser.add_argument("--delay", type=int, default=4500, help="мс до снимка")
    args = parser.parse_args()

    enable_cdp(config.get("browser", {}))
    app = create_app()

    bus = EventBus()
    ctx = AppContext(bus=bus, config=config)
    agent_config = {"backend": "demo"} if args.demo_agent else config.get("agent", {})

    modules, errors = discover(enabled=config.get("modules"))
    for module in modules:
        module.setup(ctx)

    window = MainWindow(ctx, modules)
    layouts.build(args.layout, window)
    # агент создаётся после интерфейса, чтобы его первые события (подключение, ошибки) были видны
    agent = create_agent(agent_config, bus)
    ctx.provide("agent", agent)
    # агент подписался на «что открыто» после сборки интерфейса: сообщить ему текущую страницу
    from desktop.layouts.common import PageStack
    stack = window.findChild(PageStack)
    if stack is not None and stack.current_id():
        bus.publish(Topics.VIEW, {"page": stack.current_id()})
    app.aboutToQuit.connect(agent.shutdown)
    window.show_placed()
    for error in errors:
        bus.publish(Topics.STATUS, f"Модуль не загружен: {error}")

    for i, url in enumerate(args.open):
        QTimer.singleShot(100 + i * 50, lambda u=url: bus.publish(Topics.BROWSER_OPEN, {"url": u, "title": None}))
    if args.page:
        QTimer.singleShot(200 + 50 * len(args.open), lambda: bus.publish(Topics.SHOW_PAGE, args.page))
    for i, text in enumerate(args.say):
        QTimer.singleShot(400 + i * 2500, lambda t=text: agent.send(t))
    if args.screenshot:
        def snap() -> None:
            window.grab().save(args.screenshot)
            app.quit()
        QTimer.singleShot(args.delay, snap)

    sys.exit(app.exec())


if __name__ == "__main__":
    main()
