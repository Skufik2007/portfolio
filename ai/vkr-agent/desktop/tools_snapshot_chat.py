"""Снимок панели ассистента без окна и сети: заготовленные события (правка сайта), подсказки для сайта.

Запуск:  python desktop/tools_snapshot_chat.py desktop/screenshots/chat_steps_diff.png
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "prototype")]

import os  # noqa: E402

os.environ.setdefault("QT_QPA_FONTDIR", "C:/Windows/Fonts")  # в режиме offscreen шрифты Windows не видны
from PySide6.QtWidgets import QApplication  # noqa: E402

app = QApplication(["snapshot", "-platform", "offscreen"])

from desktop.core.agent import ConfirmRequest, RouteEvent, ToolCallEvent, UserMessage  # noqa: E402
from desktop.core.context import AppContext, load_config  # noqa: E402
from desktop.core.events import EventBus, Topics  # noqa: E402
from desktop.core.theme import stylesheet  # noqa: E402
from desktop.modules.chat.widget import ChatPanel  # noqa: E402


def main(out: str) -> None:
    app.setStyleSheet(stylesheet())
    ctx = AppContext(EventBus(), load_config())
    panel = ChatPanel(ctx)
    panel.resize(470, 820)
    ctx.provide("agent", type("A", (), {"resolve": lambda *a: None})())
    events = [
        UserMessage("Сделай основной цвет сайта зелёным"),
        RouteEvent("site", 1.15),
        ToolCallEvent("site", "site_search_system_map", {"query": "основной цвет"}, "найдено: 1"),
        ToolCallEvent("site", "site_describe_object", {"name": "style.css"}, "объект: style.css"),
        ToolCallEvent("site", "site_read", {"object": "style.css", "fields": ["--accent"]}, "файл: style.css"),
        ConfirmRequest("1", "site", "site_act", {"object": "style.css", "action": "изменить стили",
                                                  "values": {"--accent": "#1f7a3d"}},
                       verdict="с предупреждением",
                       warnings=["--accent меняет не только нужный элемент, затронет: .hero (фон); .btn (цвет "
                                 "текста); .promo (рамка слева); h2 (цвет текста)"],
                       changes=[{"переменная": "--accent", "было": "#1b3a6b", "стало": "#1f7a3d",
                                 "затронет": [".hero (фон)", ".btn (цвет текста)", ".promo (рамка слева)",
                                              "h2 (цвет текста)"]}]),
    ]
    for event in events:
        ctx.bus.publish(Topics.AGENT_EVENT, event)
    app.processEvents()
    # подсказки для сайта: так же, как при открытой вкладке сайта
    panel._show_hints("site")
    panel.show()
    for _ in range(5):
        app.processEvents()
    bar = panel.scroll.verticalScrollBar()
    bar.setValue(bar.maximum())
    app.processEvents()
    panel.grab().save(out)


if __name__ == "__main__":
    main(sys.argv[1])
