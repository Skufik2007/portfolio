"""Отчёты: запросы на языке 1С, результат таблицей и графиком, сохранение отчётов.

Запросы выполняются локально в демо-базе (prototype/reports.py), без моделей и сети. Запросы, которые агент
выполнил инструментом run_query, попадают в раздел «Запросы агента»; их можно доработать и сохранить.
Отчёты хранятся в desktop/data/reports.json.
"""

import sys
import time
from pathlib import Path

from PySide6.QtCharts import (
    QBarCategoryAxis, QBarSeries, QBarSet, QChart, QChartView, QLineSeries, QValueAxis,
)
from PySide6.QtCore import QMargins, Qt
from PySide6.QtGui import QColor, QFont, QKeySequence, QPainter, QShortcut
from PySide6.QtWidgets import (
    QComboBox, QFileDialog, QHBoxLayout, QHeaderView, QLabel, QLineEdit, QListWidget, QListWidgetItem,
    QMessageBox, QPlainTextEdit, QPushButton, QSplitter, QTableWidget, QTableWidgetItem, QTabWidget,
    QVBoxLayout, QWidget,
)

from desktop.core.agent import PROTOTYPE_DIR, ToolCallEvent, UserMessage
from desktop.core.events import Topics
from desktop.core.flow import FlowLayout
from desktop.core.module import AppModule, Command, Slot
from desktop.core.theme import TOKENS

if str(PROTOTYPE_DIR) not in sys.path:
    sys.path.insert(0, str(PROTOTYPE_DIR))
import query_1c  # noqa: E402
import reports as rp  # noqa: E402

STORE_PATH = Path(__file__).resolve().parents[2] / "data" / "reports.json"
SERIES_COLORS = ["#2f6fed", "#2e9d5b", "#e08a1e", "#8a5cd6", "#d64545", "#1aa3b8", "#687385"]
MAX_CATEGORIES = 40
NONE = "—"


def _fmt(value) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "Да" if value else "Нет"
    if isinstance(value, int):
        return f"{value:,}".replace(",", " ")
    if isinstance(value, float):
        return f"{value:,.2f}".replace(",", " ").replace(".", ",")
    return str(value)


def _short(text: str, limit: int = 22) -> str:
    return text if len(text) <= limit else text[: limit - 1] + "…"


class _Item(QTableWidgetItem):
    """Ячейка, которая сортируется по исходному значению (числа как числа)."""

    def __init__(self, value) -> None:
        super().__init__(_fmt(value))
        self.value = value
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            self.setTextAlignment(Qt.AlignmentFlag.AlignRight | Qt.AlignmentFlag.AlignVCenter)

    def __lt__(self, other) -> bool:
        a, b = self.value, getattr(other, "value", None)
        if isinstance(a, (int, float)) and isinstance(b, (int, float)):
            return a < b
        return str(a or "") < str(b or "")


class ReportsPage(QWidget):
    def __init__(self, module: "ReportsModule") -> None:
        super().__init__()
        self.module = module
        self.report: rp.Report | None = None
        self.result: dict | None = None
        self._filling = False
        self.setObjectName("appRoot")
        root = QVBoxLayout(self)
        root.setContentsMargins(28, 24, 28, 20)
        root.setSpacing(8)

        title = QLabel("Отчёты")
        title.setStyleSheet("font-size:16pt;font-weight:600;")
        sub = QLabel(f"Запросы на языке 1С ({module.db.source}): только чтение, без персональных данных, до 200 строк.")
        sub.setObjectName("muted")
        sub.setWordWrap(True)
        root.addWidget(title)
        root.addWidget(sub)

        splitter = QSplitter(Qt.Orientation.Horizontal)
        root.addWidget(splitter, 1)

        # список отчётов
        left = QWidget()
        left_layout = QVBoxLayout(left)
        left_layout.setContentsMargins(0, 0, 0, 0)
        self.new_button = QPushButton("Новый отчёт")
        self.new_button.setObjectName("secondary")
        self.new_button.clicked.connect(self.new_report)
        self.list = QListWidget()
        self.list.setObjectName("reportList")
        self.list.currentItemChanged.connect(self._on_pick)
        left_layout.addWidget(self.new_button)
        left_layout.addWidget(self.list, 1)
        splitter.addWidget(left)

        # редактор и результат
        right = QSplitter(Qt.Orientation.Vertical)
        editor = QWidget()
        ed = QVBoxLayout(editor)
        ed.setContentsMargins(0, 0, 0, 0)
        self.title = QLineEdit(placeholderText="Название отчёта")
        self.title.setObjectName("reportTitle")
        ed.addWidget(self.title)
        actions = QHBoxLayout()
        self.run_button = QPushButton("Выполнить")
        self.run_button.setObjectName("primary")
        self.run_button.setToolTip("Ctrl+Enter или F5")
        self.run_button.clicked.connect(self.run)
        self.save_button = QPushButton("Сохранить")
        self.save_button.setObjectName("secondary")
        self.save_button.clicked.connect(self.save)
        self.delete_button = QPushButton("Удалить")
        self.delete_button.setObjectName("secondary")
        self.delete_button.clicked.connect(self.delete)
        self.csv_button = QPushButton("CSV")
        self.csv_button.setObjectName("secondary")
        self.csv_button.setToolTip("Сохранить результат в CSV для Excel")
        self.csv_button.clicked.connect(self.export_csv)

        body = QHBoxLayout()
        self.query = QPlainTextEdit()
        self.query.setPlaceholderText("ВЫБРАТЬ … ИЗ … КАК Т")
        mono = QFont("Cascadia Mono")
        mono.setStyleHint(QFont.StyleHint.Monospace)
        mono.setPointSize(10)
        self.query.setFont(mono)
        self.query.setLineWrapMode(QPlainTextEdit.LineWrapMode.NoWrap)
        self.query.textChanged.connect(self._sync_params)
        body.addWidget(self.query, 5)
        self.params = QTableWidget(0, 2)
        self.params.setHorizontalHeaderLabels(["Параметр", "Значение"])
        self.params.verticalHeader().setVisible(False)
        self.params.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        self.params.horizontalHeader().setSectionResizeMode(1, QHeaderView.ResizeMode.Stretch)
        self.params.setToolTip("Даты в виде ГГГГ-ММ-ДД. Пустое значение = параметр не задан.")
        body.addWidget(self.params, 3)
        ed.addLayout(body, 1)
        self.state = QLabel("")
        self.state.setObjectName("muted")
        self.state.setWordWrap(True)
        actions.addWidget(self.run_button)
        actions.addWidget(self.state, 1)
        for b in (self.save_button, self.delete_button, self.csv_button):
            actions.addWidget(b)
        ed.addLayout(actions)
        right.addWidget(editor)

        self.tabs = QTabWidget()
        self.table = QTableWidget()
        self.table.verticalHeader().setVisible(False)
        self.table.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        self.table.setAlternatingRowColors(True)
        self.tabs.addTab(self.table, "Таблица")
        chart_page = QWidget()
        cp = QVBoxLayout(chart_page)
        cp.setContentsMargins(0, 6, 0, 0)
        # настройки графика переносятся на вторую строку на узком мониторе
        controls_box = QWidget()
        controls = FlowLayout(controls_box, spacing=10)
        self.x_box, self.group_box, self.value_box, self.kind_box = QComboBox(), QComboBox(), QComboBox(), QComboBox()
        self.kind_box.addItem("Столбцы", "bar")
        self.kind_box.addItem("Линии", "line")
        for label, box in (("Ось X", self.x_box), ("Разбивка", self.group_box), ("Значение", self.value_box),
                           ("Вид", self.kind_box)):
            pair = QWidget()
            pair_layout = QHBoxLayout(pair)
            pair_layout.setContentsMargins(0, 0, 0, 0)
            caption = QLabel(label)
            caption.setObjectName("muted")
            pair_layout.addWidget(caption)
            pair_layout.addWidget(box)
            controls.addWidget(pair)
            box.currentIndexChanged.connect(self._draw_chart)
        cp.addWidget(controls_box)
        self.chart_view = QChartView()
        self.chart_view.setRenderHint(QPainter.RenderHint.Antialiasing)
        cp.addWidget(self.chart_view, 1)
        self.tabs.addTab(chart_page, "График")
        right.addWidget(self.tabs)
        right.setSizes([300, 420])
        splitter.addWidget(right)
        splitter.setSizes([230, 700])
        splitter.setStretchFactor(1, 1)

        for keys in ("Ctrl+Return", "Ctrl+Enter", "F5"):
            QShortcut(QKeySequence(keys), self, activated=self.run)
        QShortcut(QKeySequence("Ctrl+S"), self, activated=self.save)

    # ---------- список ----------
    def refill(self, select_id: str | None = None) -> None:
        """Перерисовывает список и выделяет отчёт, не открывая его (несохранённые правки не теряются)."""
        select_id = select_id or (self.report.id if self.report else None)
        self.list.blockSignals(True)
        self.list.clear()
        current = None
        for caption, items in (("Сохранённые", self.module.store.reports), ("Запросы агента", self.module.agent_reports)):
            if not items:
                continue
            head = QListWidgetItem(caption.upper())
            head.setFlags(Qt.ItemFlag.NoItemFlags)
            head.setForeground(QColor(TOKENS["muted"]))
            font = head.font()
            font.setPointSize(8)
            font.setBold(True)
            head.setFont(font)
            self.list.addItem(head)
            for report in items:
                item = QListWidgetItem(report.title or "Без названия")
                item.setToolTip(report.query)
                item.setData(Qt.ItemDataRole.UserRole, report.id)
                self.list.addItem(item)
                if report.id == select_id:
                    current = item
        if current is not None:
            self.list.setCurrentItem(current)
        self.list.blockSignals(False)

    def _on_pick(self, item: QListWidgetItem | None, _prev=None) -> None:
        if item is None:
            return
        report = self.module.find(item.data(Qt.ItemDataRole.UserRole))
        if report is not None:
            self.open(report)

    # ---------- редактор ----------
    def open(self, report: rp.Report, run: bool = True) -> None:
        self.report = report
        self._filling = True
        self.title.setText(report.title)
        self.query.setPlainText(report.query)
        self._filling = False
        self._sync_params(values=report.params)
        self.delete_button.setEnabled(True)
        self.result = None
        self._show_result()
        self.state.setText("")
        if run and report.query.strip():
            self.run()

    def new_report(self) -> None:
        self.list.clearSelection()
        self.open(rp.Report("", ""), run=False)
        self.title.setFocus()

    def _param_values(self) -> dict[str, str]:
        out = {}
        for row in range(self.params.rowCount()):
            name = self.params.item(row, 0).text()
            value_item = self.params.item(row, 1)
            out[name] = value_item.text().strip() if value_item else ""
        return out

    def _sync_params(self, values: dict | None = None) -> None:
        """Строки таблицы параметров следуют за &Имя в тексте запроса, введённые значения сохраняются."""
        if self._filling:
            return
        known = {k.upper(): v for k, v in (values if isinstance(values, dict) else self._param_values()).items()}
        names = rp.query_params(self.query.toPlainText())
        if not isinstance(values, dict) and [self.params.item(r, 0).text() for r in range(self.params.rowCount())] == names:
            return
        self.params.setRowCount(len(names))
        for row, name in enumerate(names):
            key = QTableWidgetItem(name)
            key.setFlags(Qt.ItemFlag.ItemIsEnabled)
            self.params.setItem(row, 0, key)
            self.params.setItem(row, 1, QTableWidgetItem(str(known.get(name.upper(), ""))))

    def _collect(self) -> rp.Report:
        base = self.report or rp.Report("", "")
        return rp.Report(
            title=self.title.text().strip() or "Без названия",
            query=self.query.toPlainText().strip(),
            params={k: v for k, v in self._param_values().items() if v},
            chart=self._chart_settings() if self.result else dict(base.chart),
            id=base.id,
            source=base.source,
        )

    # ---------- действия ----------
    def run(self) -> None:
        text = self.query.toPlainText().strip()
        if not text:
            self.state.setText("Введите текст запроса.")
            return
        params = {k: v for k, v in self._param_values().items() if v}
        started = time.perf_counter()
        try:
            result = self.module.db.run(text, params)
        except query_1c.QueryError as exc:
            self._error(str(exc))
            return
        except Exception as exc:  # демо-база не собрана, нет карты и т. п.
            self._error(f"{type(exc).__name__}: {exc}")
            return
        seconds = time.perf_counter() - started
        self.result = result
        info = f"Строк: {result['всего_строк']} · {seconds:.2f} с · {self.module.db.source}"
        if "обрезано" in result:
            info += f" · {result['обрезано']}"
        self.state.setStyleSheet("")
        self.state.setText(info)
        self._show_result()

    def _error(self, text: str) -> None:
        self.result = None
        self._show_result()
        self.state.setStyleSheet(f"color:{TOKENS['bad']};")
        self.state.setText(text)

    def save(self) -> None:
        if not self.query.toPlainText().strip():
            self.state.setText("Нечего сохранять: запрос пустой.")
            return
        report = self._collect()
        if report.source == "агент" and self.module.store.get(report.id) is None:
            self.module.agent_reports = [r for r in self.module.agent_reports if r.id != report.id]
        self.module.store.save(report)
        self.report = report
        self.refill(report.id)
        self.module.ctx.bus.publish(Topics.STATUS, f"Отчёт «{report.title}» сохранён")

    def delete(self) -> None:
        if self.report is None:
            return
        saved = self.module.store.get(self.report.id) is not None
        if saved:
            answer = QMessageBox.question(self, "Удалить отчёт", f"Удалить отчёт «{self.report.title}»?")
            if answer != QMessageBox.StandardButton.Yes:
                return
            self.module.store.delete(self.report.id)
        else:
            self.module.agent_reports = [r for r in self.module.agent_reports if r.id != self.report.id]
        self.report = None
        self.refill()
        self.new_report()

    def export_csv(self) -> None:
        if not self.result:
            self.state.setText("Сначала выполните запрос.")
            return
        name = (self.title.text().strip() or "отчёт").replace("/", "-").replace("\\", "-")
        path, _ = QFileDialog.getSaveFileName(self, "Сохранить CSV", str(Path.home() / f"{name}.csv"), "CSV (*.csv)")
        if path:
            Path(path).write_text(rp.to_csv(self.result), encoding="utf-8-sig")
            self.module.ctx.bus.publish(Topics.STATUS, f"Сохранено: {path}")

    # ---------- результат ----------
    def _show_result(self) -> None:
        result = self.result
        self.table.setSortingEnabled(False)
        self.table.clear()
        if not result:
            self.table.setRowCount(0)
            self.table.setColumnCount(0)
            self._fill_chart_boxes()
            return
        cols = result["колонки"]
        self.table.setColumnCount(len(cols))
        self.table.setHorizontalHeaderLabels(cols)
        self.table.setRowCount(len(result["строки"]))
        for r, row in enumerate(result["строки"]):
            for c, value in enumerate(row):
                self.table.setItem(r, c, _Item(value))
        self.table.resizeColumnsToContents()
        kinds = rp.column_kinds(result)
        text_cols = [i for i, c in enumerate(cols) if kinds[c] == "text"]
        header = self.table.horizontalHeader()
        header.setStretchLastSection(not text_cols)
        for i in range(len(cols)):
            header.setSectionResizeMode(i, QHeaderView.ResizeMode.Interactive)
        if text_cols:
            header.setSectionResizeMode(text_cols[0], QHeaderView.ResizeMode.Stretch)
        self.table.setSortingEnabled(True)
        self._fill_chart_boxes()

    def _fill_chart_boxes(self) -> None:
        boxes = (self.x_box, self.group_box, self.value_box)
        for box in (*boxes, self.kind_box):
            box.blockSignals(True)
        for box in boxes:
            box.clear()
        if self.result:
            kinds = rp.column_kinds(self.result)
            hint = self.report.chart if self.report else {}
            chart = rp.default_chart(self.result, hint)
            labels = [c for c in self.result["колонки"] if kinds[c] != "number"]
            numbers = [c for c in self.result["колонки"] if kinds[c] == "number"]
            self.x_box.addItems(labels)
            self.group_box.addItems([NONE, *labels])
            self.value_box.addItems(numbers)
            self.x_box.setCurrentText(chart["x"])
            self.group_box.setCurrentText(chart["group"] or NONE)
            self.value_box.setCurrentText(chart["value"])
            self.kind_box.setCurrentIndex(max(0, self.kind_box.findData(chart["kind"])))
        for box in (*boxes, self.kind_box):
            box.blockSignals(False)
        self._draw_chart()

    def _chart_settings(self) -> dict[str, str]:
        group = self.group_box.currentText()
        return {"x": self.x_box.currentText(), "group": "" if group == NONE else group,
                "value": self.value_box.currentText(), "kind": self.kind_box.currentData() or "bar"}

    def _draw_chart(self, *_args) -> None:
        chart = QChart()
        chart.setMargins(QMargins(6, 6, 6, 6))
        chart.setBackgroundRoundness(6)
        chart.legend().setAlignment(Qt.AlignmentFlag.AlignBottom)
        self.chart_view.setChart(chart)
        if not self.result:
            chart.setTitle("Выполните запрос, чтобы построить график")
            return
        s = self._chart_settings()
        if s["group"] == s["x"]:
            s["group"] = ""
        categories, series = rp.chart_data(self.result, s["x"], s["group"], s["value"])
        if not categories:
            chart.setTitle("Для графика нужны колонка с подписями и числовая колонка")
            return
        note = ""
        if len(categories) > MAX_CATEGORIES:
            note = f" (первые {MAX_CATEGORIES} из {len(categories)})"
            categories = categories[:MAX_CATEGORIES]
            series = {k: v[:MAX_CATEGORIES] for k, v in series.items()}
        chart.setTitle(f"{s['value']} · {s['x']}{note}")
        axis_x = QBarCategoryAxis()
        axis_x.append([_short(c) for c in categories] if len(set(_short(c) for c in categories)) == len(categories)
                      else categories)
        if len(categories) > 6:
            axis_x.setLabelsAngle(-45)
        axis_y = QValueAxis()
        axis_y.setLabelFormat("%.0f")
        chart.addAxis(axis_x, Qt.AlignmentFlag.AlignBottom)
        chart.addAxis(axis_y, Qt.AlignmentFlag.AlignLeft)
        values = [v for vals in series.values() for v in vals]
        top = max(values + [0])
        bottom = min(values + [0])
        if s["kind"] == "line":
            for i, (name, vals) in enumerate(series.items()):
                line = QLineSeries()
                line.setName(name)
                line.setColor(QColor(SERIES_COLORS[i % len(SERIES_COLORS)]))
                line.setPointsVisible(True)
                for x, v in enumerate(vals):
                    line.append(x, v)
                chart.addSeries(line)
                line.attachAxis(axis_x)
                line.attachAxis(axis_y)
        else:
            bars = QBarSeries()
            for i, (name, vals) in enumerate(series.items()):
                bar_set = QBarSet(name)
                bar_set.setColor(QColor(SERIES_COLORS[i % len(SERIES_COLORS)]))
                bar_set.setBorderColor(QColor(SERIES_COLORS[i % len(SERIES_COLORS)]))
                bar_set.append(vals)
                bars.append(bar_set)
            chart.addSeries(bars)
            bars.attachAxis(axis_x)
            bars.attachAxis(axis_y)
        axis_y.setRange(bottom, top * 1.1 if top > 0 else 1)
        axis_y.applyNiceNumbers()
        chart.legend().setVisible(len(series) > 1)


class ReportsModule(AppModule):
    id = "reports"
    title = "Отчёты"
    icon = ""
    slot = Slot.PAGE
    order = 37

    def setup(self, ctx) -> None:
        super().setup(ctx)
        self.page: ReportsPage | None = None
        self.store = rp.ReportStore(STORE_PATH)
        self.db = rp.open_database()
        self.agent_reports: list[rp.Report] = []
        self._last_question = ""
        ctx.bus.subscribe(Topics.AGENT_EVENT, self._on_agent_event)
        ctx.bus.subscribe(Topics.REPORT_OPEN, self._on_open_request)

    def create_widget(self):
        self.page = ReportsPage(self)
        if self.store.reports:
            # С настоящей 1С (COM) отчёт при запуске приложения не выполняется: каждый сеанс COM
            # меняет файл базы (журнал сеансов), а база проверяется по хешу. Выполняет человек.
            com = isinstance(self.db, rp.ComDatabase)
            self.show(self.store.reports[0], run=not com)
            if com:
                self.page.state.setText("Нажмите «Выполнить», чтобы получить данные из 1С.")
        else:
            self.page.new_report()
        return self.page

    def show(self, report: rp.Report, run: bool = True) -> None:
        if self.page is not None:
            self.page.refill(report.id)
            self.page.open(report, run=run)

    def find(self, report_id: str) -> rp.Report | None:
        return self.store.get(report_id) or next((r for r in self.agent_reports if r.id == report_id), None)

    def _agent_report(self, args: dict) -> rp.Report | None:
        query = str(args.get("query", "")).strip()
        if not query:
            return None
        params = {k: str(v) for k, v in (args.get("parameters") or {}).items()}
        for report in self.agent_reports:
            if report.query == rp.pretty(query) and report.params == params:
                return report
        title = self._last_question or "Запрос агента"
        report = rp.Report(_short(title, 60), rp.pretty(query), params, source="агент")
        self.agent_reports.insert(0, report)
        if self.page is not None:
            self.page.refill()
        return report

    def _on_agent_event(self, event) -> None:
        if isinstance(event, UserMessage):
            self._last_question = event.text
        elif isinstance(event, ToolCallEvent) and event.name == "run_query":
            self._agent_report(event.args)

    def _on_open_request(self, args: dict) -> None:
        report = self._agent_report(args)
        if report is None or self.page is None:
            return
        self.ctx.bus.publish(Topics.SHOW_PAGE, self.id)
        self.show(report)

    def _open_last_agent_query(self) -> None:
        if not self.agent_reports:
            self.ctx.bus.publish(Topics.STATUS, "Агент ещё не выполнял запросов в этой сессии")
            return
        self.ctx.bus.publish(Topics.SHOW_PAGE, self.id)
        self.show(self.agent_reports[0])

    def commands(self):
        return [
            Command("Новый отчёт", lambda: (self.ctx.bus.publish(Topics.SHOW_PAGE, self.id), self.page.new_report()),
                    "отчёты"),
            Command("Открыть последний запрос агента", self._open_last_agent_query, "отчёты"),
        ]


def create_module() -> AppModule:
    return ReportsModule()
