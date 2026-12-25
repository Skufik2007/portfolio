"""Подключённые системы и компоненты агента: что работает, что заглушка, что не подключено."""

import sys
from pathlib import Path

from PySide6.QtCore import Qt, QTimer
from PySide6.QtWidgets import (
    QCheckBox, QFrame, QGridLayout, QHBoxLayout, QLabel, QLineEdit, QMessageBox, QPushButton, QScrollArea, QVBoxLayout, QWidget,
)

from desktop.core import health
from desktop.core.agent import PROTOTYPE_DIR
from desktop.core.events import Topics
from desktop.core.module import AppModule, Slot
from desktop.core.theme import TOKENS

STATUS = {
    "ok": ("работает", TOKENS["ok"]),
    "stub": ("заглушка", TOKENS["warn_border"]),
    "warn": ("внимание", TOKENS["warn_border"]),
    "bad": ("недоступно", TOKENS["bad"]),
    "off": ("не подключено", TOKENS["idle"]),
}


def _dot(color: str, size: int = 9) -> QLabel:
    dot = QLabel()
    dot.setFixedSize(size, size)
    _paint(dot, color, size)
    return dot


def _paint(dot: QLabel, color: str, size: int = 9) -> None:
    dot.setStyleSheet(f"background:{color};border-radius:{size // 2}px;")


class SystemCard(QFrame):
    """Карточка системы для оператора: название, живой статус, понятное описание; техника под «Подробнее»."""

    def __init__(self, item: dict) -> None:
        super().__init__()
        self.setObjectName("card")
        layout = QVBoxLayout(self)
        layout.setContentsMargins(16, 14, 16, 14)
        layout.setSpacing(6)
        top = QHBoxLayout()
        title = QLabel(item["title"])
        title.setObjectName("panelTitle")
        self.dot = _dot(STATUS["off"][1])
        self.state = QLabel("")
        top.addWidget(title)
        top.addStretch(1)
        top.addWidget(self.dot)
        top.addWidget(self.state)
        layout.addLayout(top)
        about = QLabel(item.get("about") or item.get("note", ""))
        about.setWordWrap(True)
        layout.addWidget(about)
        self.check_text = QLabel("")
        self.check_text.setObjectName("muted")
        self.check_text.setWordWrap(True)
        layout.addWidget(self.check_text)
        self.more = QPushButton("Подробнее")
        self.more.setObjectName("linkButton")
        self.more.setCursor(Qt.CursorShape.PointingHandCursor)
        self.details = QLabel("\n".join(t for t in (item.get("role", ""), item.get("note", "")) if t))
        self.details.setObjectName("muted")
        self.details.setWordWrap(True)
        self.details.setTextInteractionFlags(Qt.TextInteractionFlag.TextSelectableByMouse)
        self.details.hide()
        self.more.clicked.connect(self._flip)
        layout.addWidget(self.more, 0, Qt.AlignmentFlag.AlignLeft)
        layout.addWidget(self.details)
        layout.addStretch(1)
        self.set_result({"status": item.get("status", "off"), "text": "", "time": ""})

    def _flip(self) -> None:
        self.details.setVisible(not self.details.isVisible())
        self.more.setText("Скрыть подробности" if self.details.isVisible() else "Подробнее")

    def set_result(self, result: dict) -> None:
        text, color = STATUS.get(result["status"], STATUS["off"])
        _paint(self.dot, color)
        self.state.setText(text)
        self.status = result["status"]
        self.check_text.setText(f"{result['text']} · проверено в {result['time']}" if result.get("text") else "")
        self.check_text.setVisible(bool(result.get("text")))


class CardGrid(QWidget):
    """Карточки в 2 колонки, на узком окне в 1, без горизонтальной прокрутки."""

    NARROW = 900

    def __init__(self, cards: list[QWidget]) -> None:
        super().__init__()
        self.cards = cards
        self.grid = QGridLayout(self)
        self.grid.setContentsMargins(0, 0, 0, 0)
        self.grid.setSpacing(14)
        self.columns = 0
        self._place(2)

    def _place(self, columns: int) -> None:
        if columns == self.columns:
            return
        self.columns = columns
        for card in self.cards:
            self.grid.removeWidget(card)
        for i, card in enumerate(self.cards):
            self.grid.addWidget(card, i // columns, i % columns)
        for c in range(2):
            self.grid.setColumnStretch(c, 1 if c < columns else 0)

    def resizeEvent(self, event) -> None:
        self._place(1 if event.size().width() < self.NARROW else 2)
        super().resizeEvent(event)


class SystemsModule(AppModule):
    id = "systems"
    title = "Системы"
    icon = ""
    slot = Slot.PAGE
    order = 30

    def setup(self, ctx) -> None:
        super().setup(ctx)
        self.items = ctx.config.get("systems", [])
        self.cards: list[SystemCard] = []
        self.dots: dict[int, QLabel] = {}
        self.ollama_button: QPushButton | None = None
        self.monitor = health.HealthMonitor(ctx.bus, self.items)
        ctx.provide("health", self.monitor)
        ctx.bus.subscribe(health.HEALTH, self._on_health)
        QTimer.singleShot(0, self.monitor.run_now)

    def _on_health(self, results: dict) -> None:
        for i, result in results.items():
            if i < len(self.cards):
                self.cards[i].set_result(result)
            if i in self.dots:
                _paint(self.dots[i], STATUS.get(result["status"], STATUS["off"])[1], 8)
                self.dots[i].setToolTip(f"{result['text']} (проверено в {result['time']})")
        if self.ollama_button is not None:
            down = any(self.items[i].get("check") == "ollama" and r["status"] == "bad" for i, r in results.items())
            self.ollama_button.setVisible(down)
        bad = [self.items[i]["short"] for i, r in results.items() if r["status"] == "bad"]
        if bad:
            self.ctx.bus.publish(Topics.STATUS, "Недоступно: " + ", ".join(bad))

    def _start_ollama(self) -> None:
        self.ctx.bus.publish(Topics.STATUS, health.start_ollama())
        QTimer.singleShot(5000, self.monitor.run_now)

    def create_widget(self):
        page = QWidget()
        page.setObjectName("appRoot")
        outer = QVBoxLayout(page)
        outer.setContentsMargins(0, 0, 0, 0)
        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        scroll.setFrameShape(QFrame.Shape.NoFrame)
        body = QWidget()
        body.setObjectName("appRoot")
        layout = QVBoxLayout(body)
        layout.setContentsMargins(28, 24, 28, 24)
        head_row = QHBoxLayout()
        head = QLabel("Системы и помощники ассистента")
        head.setStyleSheet("font-size:16pt;font-weight:600;")
        head.setWordWrap(True)
        recheck = QPushButton("Проверить сейчас")
        recheck.setObjectName("secondary")
        recheck.clicked.connect(self.monitor.run_now)
        head_row.addWidget(head)
        head_row.addStretch(1)
        head_row.addWidget(recheck)
        sub = QLabel("Состояние проверяется при запуске и раз в минуту. Технические сведения под «Подробнее».")
        sub.setObjectName("muted")
        sub.setWordWrap(True)
        layout.addLayout(head_row)
        layout.addWidget(sub)
        self.cards = [SystemCard(item) for item in self.items]
        layout.addSpacing(10)
        layout.addWidget(CardGrid(self.cards))
        if self.monitor.latest:
            self._on_health(self.monitor.latest)
        rights = self._rights_section()
        if rights is not None:
            layout.addSpacing(18)
            layout.addWidget(rights)
        memory = self._experience_section()
        if memory is not None:
            layout.addSpacing(18)
            layout.addWidget(memory)
        layout.addStretch(1)
        scroll.setWidget(body)
        outer.addWidget(scroll)
        return page

    # --- права агента: полный доступ к сайту-папке и резервные копии ---
    @staticmethod
    def _site_connections() -> list[dict]:
        if str(PROTOTYPE_DIR) not in sys.path:
            sys.path.insert(0, str(PROTOTYPE_DIR))
        try:
            import connections

            return [c for c in connections.connections() if c.get("тип") == "site_files" and c.get("включено", True)]
        except (OSError, ValueError, KeyError):
            return []

    @staticmethod
    def _folder(conn: dict) -> Path:
        folder = Path(conn.get("папка") or "")
        return folder if folder.is_absolute() else PROTOTYPE_DIR / folder

    def _rights_section(self) -> QWidget | None:
        sites = self._site_connections()
        if not sites:
            return None
        box = QFrame()
        box.setObjectName("card")
        layout = QVBoxLayout(box)
        layout.setContentsMargins(16, 14, 16, 14)
        layout.setSpacing(8)
        title = QLabel("Права агента")
        title.setObjectName("panelTitle")
        layout.addWidget(title)
        for conn in sites:
            check = QCheckBox("Полный доступ к файлам сайта")
            check.setToolTip(conn.get("название", conn["id"]))
            check.setChecked(bool(conn.get("полный_доступ")))
            check.toggled.connect(lambda on, c=conn, w=check: self._toggle_full(c, on, w))
            layout.addWidget(check)
            note = QLabel("Без полного доступа агент меняет только блоки страниц и переменные стилей. С ним он видит "
                          "файлы целиком, правит любой фрагмент, создаёт и удаляет файлы, может вставить скрипт. "
                          "Каждую правку вы подтверждаете, перед каждой правкой сохраняется резервная копия всей папки.")
            note.setObjectName("muted")
            note.setWordWrap(True)
            layout.addWidget(note)
            row = QHBoxLayout()
            info = QLabel(self._backups_text(conn))
            info.setWordWrap(True)
            row.addWidget(info, 1)
            button = QPushButton("Вернуть последнюю копию")
            button.setObjectName("secondary")
            button.clicked.connect(lambda _=False, c=conn, i=info: self._restore_last(c, i))
            row.addWidget(button)
            layout.addLayout(row)
        return box

    def _backups_text(self, conn: dict) -> str:
        import site_full

        items = site_full.list_backups(self._folder(conn))
        if not items:
            return "Резервных копий пока нет"
        return f"Резервных копий: {len(items)}, последняя {items[0]['время']} ({items[0]['причина']})"

    def _toggle_full(self, conn: dict, on: bool, check: QCheckBox) -> None:
        import connections

        if on:
            answer = QMessageBox.warning(
                check, "Полный доступ к сайту",
                "Агент получит доступ ко всем файлам сайта: сможет переписать любую часть страницы и стилей, "
                "создать и удалить файлы, вставить скрипт (JavaScript).\n\n"
                "Ошибка ИИ может сломать сайт. Каждую правку вы подтверждаете, а перед каждой правкой "
                "сохраняется резервная копия всей папки: вернуть её можно здесь или попросив агента.\n\n"
                "Включить полный доступ?",
                QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.No, QMessageBox.StandardButton.No)
            if answer != QMessageBox.StandardButton.Yes:
                check.blockSignals(True)
                check.setChecked(False)
                check.blockSignals(False)
                return
        connections.set_field(conn["id"], "полный_доступ", bool(on))
        conn["полный_доступ"] = bool(on)
        self.ctx.bus.publish(Topics.STATUS, f"{conn.get('название', conn['id'])}: полный доступ "
                                            + ("включён" if on else "выключен"))

    def _restore_last(self, conn: dict, info: QLabel) -> None:
        import site_full

        folder = self._folder(conn)
        try:
            plan = site_full.plan_restore(folder, {"копия": "последняя"})
        except Exception as exc:  # нет копий или папки
            QMessageBox.information(info, "Резервная копия", str(exc))
            return
        if plan["без_изменений"]:
            QMessageBox.information(info, "Резервная копия", "Сайт уже совпадает с последней копией.")
            return
        lines = "\n".join(f"• {c['блок']}: {c['стало']}" for c in plan["изменения"][:12])
        answer = QMessageBox.question(info, "Вернуть резервную копию",
                                      f"Вернуть сайт к копии {plan['время']} ({plan['причина']})?\n\n{lines}\n\n"
                                      "Текущее состояние тоже сохранится копией.")
        if answer == QMessageBox.StandardButton.Yes:
            done = site_full.restore(folder, {"копия": plan["копия"]})
            info.setText(self._backups_text(conn))
            self.ctx.bus.publish(Topics.STATUS, f"Сайт возвращён к копии {done.get('время_копии', '')}")

    # --- опыт агента: записи памяти опыта сайтов (prototype/experience.py) ---
    EXPERIENCE_SHOWN = 30

    def _experience_section(self) -> QWidget | None:
        sites = self._site_connections()
        if not sites:
            return None
        box = QFrame()
        box.setObjectName("card")
        layout = QVBoxLayout(box)
        layout.setContentsMargins(16, 14, 16, 14)
        layout.setSpacing(8)
        title = QLabel("Опыт агента")
        title.setObjectName("panelTitle")
        layout.addWidget(title)
        note = QLabel("Что агент узнал о системе: места, рецепты правок, ошибки и правила. Правила, предложенные "
                      "агентом, применяются только после подтверждения здесь.")
        note.setObjectName("muted")
        note.setWordWrap(True)
        layout.addWidget(note)
        self._experience_boxes: dict[str, QVBoxLayout] = {}
        for conn in sites:
            head = QLabel(conn.get("название", conn["id"]))
            head.setStyleSheet("font-weight:600;")
            layout.addWidget(head)
            rows = QVBoxLayout()
            rows.setSpacing(4)
            layout.addLayout(rows)
            self._experience_boxes[conn["id"]] = rows
            self._fill_experience(conn)
            add = QHBoxLayout()
            field = QLineEdit()
            field.setPlaceholderText("Новое правило, например: цены на сайте сверять с прейскурантом 1С")
            add.addWidget(field, 1)
            button = QPushButton("Добавить правило")
            button.setObjectName("secondary")
            button.clicked.connect(lambda _=False, c=conn, f=field: self._add_rule(c, f))
            add.addWidget(button)
            layout.addLayout(add)
        return box

    @staticmethod
    def _memory(conn: dict):
        import experience

        return experience.Memory(conn)

    def _fill_experience(self, conn: dict) -> None:
        rows = self._experience_boxes[conn["id"]]
        while rows.count():
            item = rows.takeAt(0)
            widget = item.widget()
            if widget is not None:
                widget.deleteLater()
        records = list(reversed(self._memory(conn).records()))[: self.EXPERIENCE_SHOWN]
        if not records:
            empty = QLabel("Записей пока нет")
            empty.setObjectName("muted")
            rows.addWidget(empty)
            return
        for rec in records:
            rows.addWidget(self._experience_row(conn, rec))

    def _experience_row(self, conn: dict, rec: dict) -> QWidget:
        row = QWidget()
        column = QVBoxLayout(row)  # текст сверху во всю ширину, состояние и кнопки строкой ниже: узкое окно
        column.setContentsMargins(0, 0, 0, 4)
        column.setSpacing(2)
        where = "все файлы" if rec["объект"] == "*" else rec["объект"]
        text = QLabel(f"[{rec['вид']}, {where}] {rec['текст']}")
        text.setWordWrap(True)
        column.addWidget(text)
        line = QHBoxLayout()
        column.addLayout(line)
        state = QLabel(f"{rec['статус']} · успехов {rec['успехов']}, неудач {rec['неудач']}")
        state.setObjectName("muted")
        state.setWordWrap(True)
        line.addWidget(state, 1)
        buttons = []
        if rec["статус"] == "ждёт человека":
            buttons.append(("Подтвердить", lambda: self._set_status(conn, rec["id"], "применяется")))
        if rec["статус"] != "отклонено":
            buttons.append(("Отклонить", lambda: self._set_status(conn, rec["id"], "отклонено")))
        buttons.append(("Удалить", lambda: self._delete_record(conn, rec, row)))
        for label, handler in buttons:
            button = QPushButton(label)
            button.setObjectName("secondary")
            button.clicked.connect(lambda _=False, h=handler: h())
            line.addWidget(button)
        return row

    def _set_status(self, conn: dict, rec_id: str, status: str) -> None:
        self._memory(conn).set_status(rec_id, status)
        self._fill_experience(conn)

    def _delete_record(self, conn: dict, rec: dict, parent: QWidget, ask: bool = True) -> None:
        if ask:
            answer = QMessageBox.question(parent, "Удалить запись опыта", f"Удалить запись «{rec['текст'][:120]}»?")
            if answer != QMessageBox.StandardButton.Yes:
                return
        self._memory(conn).delete(rec["id"])
        self._fill_experience(conn)

    def _add_rule(self, conn: dict, field: QLineEdit) -> None:
        import experience

        try:
            self._memory(conn).add("правило", "*", field.text(), None, "человек")
        except experience.ExperienceError as exc:
            QMessageBox.information(field, "Правило", str(exc))
            return
        field.clear()
        self._fill_experience(conn)

    def create_status_widget(self):
        box = QWidget()
        layout = QHBoxLayout(box)
        layout.setContentsMargins(0, 0, 8, 0)
        layout.setSpacing(6)
        for i, item in enumerate(self.items):
            if not item.get("in_status_bar"):
                continue
            _, color = STATUS.get(item.get("status", "off"), STATUS["off"])
            self.dots[i] = _dot(color, 8)
            layout.addWidget(self.dots[i], alignment=Qt.AlignmentFlag.AlignVCenter)
            layout.addWidget(QLabel(item["short"]))
            layout.addSpacing(8)
        self.ollama_button = QPushButton("Запустить Ollama")
        self.ollama_button.setObjectName("secondary")
        self.ollama_button.setToolTip("Маршрутизатор недоступен: запустить «ollama serve» скрытым процессом")
        self.ollama_button.clicked.connect(self._start_ollama)
        self.ollama_button.hide()
        layout.addWidget(self.ollama_button)
        if self.monitor.latest:
            self._on_health(self.monitor.latest)
        return box


def create_module() -> AppModule:
    return SystemsModule()
