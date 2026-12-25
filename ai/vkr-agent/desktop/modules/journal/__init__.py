"""Журнал действий: какие записи в системы агент предлагал и что решил человек.

Пример модуля, который ничего не знает о чате: он только слушает событие Topics.ACTION_RESOLVED.
"""

from datetime import datetime

from PySide6.QtWidgets import QHeaderView, QLabel, QTableWidget, QTableWidgetItem, QVBoxLayout, QWidget

from desktop.core.agent import SYSTEM_TITLES, TOOL_TITLES, describe_args
from desktop.core.events import Topics
from desktop.core.module import AppModule, Slot

COLUMNS = ["Время", "Система", "Действие", "Параметры", "Проверка", "Решение"]


class JournalModule(AppModule):
    id = "journal"
    title = "Журнал"
    icon = ""
    slot = Slot.PAGE
    order = 40

    def setup(self, ctx) -> None:
        super().setup(ctx)
        self.table: QTableWidget | None = None
        ctx.bus.subscribe(Topics.ACTION_RESOLVED, self._on_resolved)

    def create_widget(self):
        page = QWidget()
        page.setObjectName("appRoot")
        layout = QVBoxLayout(page)
        layout.setContentsMargins(28, 24, 28, 24)
        head = QLabel("Журнал действий")
        head.setStyleSheet("font-size:16pt;font-weight:600;")
        sub = QLabel("Каждая запись в систему проходит проверку и подтверждение человеком.")
        sub.setObjectName("muted")
        layout.addWidget(head)
        layout.addWidget(sub)
        self.table = QTableWidget(0, len(COLUMNS))
        self.table.setHorizontalHeaderLabels(COLUMNS)
        self.table.verticalHeader().setVisible(False)
        self.table.setWordWrap(True)
        header = self.table.horizontalHeader()
        header.setSectionResizeMode(QHeaderView.ResizeMode.ResizeToContents)
        header.setSectionResizeMode(3, QHeaderView.ResizeMode.Stretch)
        header.setSectionResizeMode(4, QHeaderView.ResizeMode.Stretch)
        layout.addSpacing(10)
        layout.addWidget(self.table, 1)
        return page

    def _on_resolved(self, payload: dict) -> None:
        if self.table is None:
            return
        request = payload["request"]
        row = self.table.rowCount()
        self.table.insertRow(row)
        if request.verdict is None:
            review = "проверяющий отключён"
        else:
            review = "; ".join([request.verdict, *request.warnings])
        values = [
            datetime.now().strftime("%H:%M:%S"),
            SYSTEM_TITLES.get(request.system, request.system),
            TOOL_TITLES.get(request.tool, request.tool),
            "; ".join(f"{k}: {v}" for k, v in describe_args(request.args, request.tool)),
            review,
            "подтверждено" if payload["approved"] else "отменено",
        ]
        for col, value in enumerate(values):
            item = QTableWidgetItem(value)
            item.setToolTip(value)
            self.table.setItem(row, col, item)
        self.table.resizeRowToContents(row)


def create_module() -> AppModule:
    return JournalModule()
