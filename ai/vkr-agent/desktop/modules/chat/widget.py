"""Чат с агентом: лента сообщений, шаги агента, карточка подтверждения записи."""

from PySide6.QtCore import Qt
from PySide6.QtWidgets import (
    QFrame, QHBoxLayout, QLabel, QLineEdit, QMessageBox, QPushButton, QScrollArea, QSizePolicy, QVBoxLayout, QWidget,
)

import html
import json
import re
import sys
from pathlib import Path

from desktop.core.agent import (
    PROTOTYPE_DIR, SYSTEM_TITLES, TOOL_TITLES, AnswerEvent, BusyEvent, ConfirmRequest, ErrorEvent, RouteEvent, ToolCallEvent,
    UserMessage, describe_args, human_step, route_step, view_system,
)
from desktop.core.context import AppContext
from desktop.core.events import Topics
from desktop.core.flow import FlowLayout
from desktop.core.theme import TOKENS, icon_font

MAX_BUBBLE = 520
CARD_WIDTH = 400


def _label(text: str, name: str | None = None, wrap: bool = True) -> QLabel:
    label = QLabel(text)
    label.setWordWrap(wrap)
    label.setTextInteractionFlags(Qt.TextInteractionFlag.TextSelectableByMouse)
    if name:
        label.setObjectName(name)
    return label


def _row(widget: QWidget, align_right: bool = False) -> QWidget:
    row = QWidget()
    layout = QHBoxLayout(row)
    layout.setContentsMargins(0, 0, 0, 0)
    if align_right:
        layout.addStretch(1)
    layout.addWidget(widget)
    if not align_right:
        layout.addStretch(1)
    return row


def _bubble(text: str, user: bool) -> QFrame:
    frame = QFrame()
    frame.setObjectName("bubbleUser" if user else "bubbleAgent")
    frame.setMaximumWidth(MAX_BUBBLE)
    frame.setSizePolicy(QSizePolicy.Policy.Maximum, QSizePolicy.Policy.Preferred)
    layout = QVBoxLayout(frame)
    layout.setContentsMargins(12, 8, 12, 8)
    label = _label(text)
    if not user:  # исполнитель отвечает в Markdown: списки, жирный шрифт
        label.setTextFormat(Qt.TextFormat.MarkdownText)
    # QLabel с переносом сжимается слишком сильно: задаём ширину по длине текста
    natural = label.fontMetrics().horizontalAdvance(text) + 4
    label.setMinimumWidth(min(natural, MAX_BUBBLE - 24, 380))
    layout.addWidget(label)
    return frame


COLOR = re.compile(r"^#(?:[0-9a-fA-F]{3}){1,2}$")


def _value_text(value) -> str:
    if isinstance(value, list):
        return "; ".join(str(v) for v in value)
    if isinstance(value, dict):
        return ", ".join(f"{k}: {v}" for k, v in value.items())
    return str(value)


def _swatch(value) -> str:
    """Квадратик-образец перед кодом цвета (#rrggbb)."""
    text = str(value).strip()
    if not COLOR.match(text):
        return ""
    return (f"<span style='background-color:{text};color:{text}'>&nbsp;&nbsp;&nbsp;&nbsp;</span>&nbsp;")


def args_html(rows: list[tuple[str, str]], new: bool = False) -> str:
    """Параметры действия; new: создаётся новый объект, значения помечены «+»."""
    muted, ok = TOKENS["muted"], TOKENS["ok"]
    cells = [f"<tr><td style='color:{muted};padding-right:12px'>{html.escape(k)}</td>"
             + (f"<td style='color:{ok}'>+ {html.escape(v)}</td></tr>" if new else f"<td>{html.escape(v)}</td></tr>")
             for k, v in rows]
    return f"<table>{''.join(cells)}</table>"


def diff_html(changes: list[dict], limit: int = 12) -> str:
    """«Было -> стало» как сравнение: старое красным и зачёркнуто, новое зелёным, у цветов образец,
    «затронет» отдельной строкой; замечания проверки разницы (предупреждение) первыми одной строкой."""
    muted, bad, ok = TOKENS["muted"], TOKENS["bad"], TOKENS["ok"]
    changes = sorted(changes, key=lambda c: not c.get("предупреждение"))
    rows = []
    for c in changes[:limit]:
        name = str(c.get("блок") or c.get("переменная") or c.get("поле") or "")
        if c.get("предупреждение"):
            rows.append(f"<tr><td style='color:{muted};padding:4px 10px 4px 0'>{html.escape(name)}</td>"
                        f"<td style='padding:4px 0;color:{bad};font-weight:600'>⚠ "
                        f"{html.escape(str(c.get('стало', '')))}</td></tr>")
            continue
        old, new = c.get("было", ""), c["стало"]
        cell = (f"<span style='color:{bad}'>−&nbsp;{_swatch(old)}<s>{html.escape(_value_text(old))}</s></span><br>"
                f"<span style='color:{ok};font-weight:600'>+&nbsp;{_swatch(new)}{html.escape(_value_text(new))}</span>")
        if c.get("скрипт"):
            cell += f"<br><span style='color:{bad};font-weight:600'>⚠ содержит скрипт (JavaScript)</span>"
        if c.get("затронет"):
            cell += (f"<br><span style='color:{muted}'>затронет: </span>"
                     + " · ".join(f"<b>{html.escape(str(t))}</b>" for t in c["затронет"]))
        rows.append(f"<tr><td style='color:{muted};padding:4px 10px 4px 0'>{html.escape(name)}</td>"
                    f"<td style='padding:4px 0'>{cell}</td></tr>")
    more = (f"<div style='color:{muted}'>и ещё {len(changes) - limit}</div>" if len(changes) > limit else "")
    return f"<div style='font-weight:600;margin-bottom:4px'>Было → стало</div><table>{''.join(rows)}</table>{more}"


class ConfirmCard(QFrame):
    """Запись в систему выполняется только после нажатия «Выполнить»."""

    def __init__(self, request: ConfirmRequest, on_decide) -> None:
        super().__init__()
        self.setObjectName("confirmCard")
        self.setMinimumWidth(CARD_WIDTH)
        self.setMaximumWidth(CARD_WIDTH + 60)
        layout = QVBoxLayout(self)
        layout.setContentsMargins(14, 12, 14, 12)
        layout.setSpacing(8)

        system = SYSTEM_TITLES.get(request.system, request.system)
        layout.addWidget(_label(f"Требуется подтверждение · запись в {system}", "cardTitle"))
        layout.addWidget(_label(TOOL_TITLES.get(request.tool, request.tool)))

        # при «было -> стало» значения правки показаны в сравнении, в таблице параметров только что и где
        args = {k: v for k, v in request.args.items() if k != "values"} if request.changes else request.args
        rows = describe_args(args, request.tool)
        if rows:
            table = QLabel(args_html(rows, new=request.tool.startswith("create") and not request.changes))
            table.setTextFormat(Qt.TextFormat.RichText)
            table.setWordWrap(True)
            layout.addWidget(table)

        if request.changes:
            diff = QLabel(diff_html(request.changes))
            diff.setObjectName("diffBox")
            diff.setTextFormat(Qt.TextFormat.RichText)
            diff.setWordWrap(True)
            layout.addWidget(diff)
            if request.system == "site":
                layout.addWidget(_label("Во вкладке сайта правка обведена; кнопка «Как было» внизу страницы "
                                        "показывает сайт без неё.", "muted"))

        if request.verdict is None:
            layout.addWidget(_label("Проверяющий отключён: действие не проверено.", "muted"))
        else:
            warn = QFrame()
            warn.setObjectName("okBox" if request.verdict == "можно" and not request.warnings else "warnBox")
            warn_layout = QVBoxLayout(warn)
            warn_layout.setContentsMargins(10, 8, 10, 8)
            warn_layout.addWidget(_label(f"Проверяющий (GigaChat): {request.verdict}", "cardTitle"))
            for text in request.warnings:
                warn_layout.addWidget(_label(f"• {text}"))
            layout.addWidget(warn)

        buttons = QHBoxLayout()
        self.approve = QPushButton("Выполнить")
        self.approve.setObjectName("primary")
        self.reject = QPushButton("Отменить")
        self.reject.setObjectName("secondary")
        self.result = _label("", "muted")
        buttons.addWidget(self.approve)
        buttons.addWidget(self.reject)
        buttons.addWidget(self.result, 1)
        layout.addLayout(buttons)

        self.approve.clicked.connect(lambda: self._decide(True, on_decide, request.action_id))
        self.reject.clicked.connect(lambda: self._decide(False, on_decide, request.action_id))

    def _decide(self, approved: bool, on_decide, action_id: str) -> None:
        self.approve.setEnabled(False)
        self.reject.setEnabled(False)
        self.result.setText("Подтверждено пользователем" if approved else "Отменено пользователем")
        on_decide(action_id, approved)


def _plural(n: int, one: str, few: str, many: str) -> str:
    if n % 10 == 1 and n % 100 != 11:
        return one
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return few
    return many


class StepsBlock(QFrame):
    """Шаги агента простыми словами; технические вызовы инструментов свёрнуты под «подробнее»."""

    def __init__(self) -> None:
        super().__init__()
        self.setObjectName("steps")
        self.box = QVBoxLayout(self)
        self.box.setContentsMargins(10, 2, 0, 2)
        self.box.setSpacing(3)
        self.tech: list[QLabel] = []
        self.toggle = QPushButton("")
        self.toggle.setObjectName("linkButton")
        self.toggle.setCursor(Qt.CursorShape.PointingHandCursor)
        self.toggle.clicked.connect(self._flip)
        self.toggle.hide()
        self.box.addWidget(self.toggle, 0, Qt.AlignmentFlag.AlignLeft)
        self.open = False

    def _insert(self, widget: QWidget) -> None:
        self.box.insertWidget(self.box.indexOf(self.toggle), widget)

    def add_route(self, text: str) -> None:
        self._insert(_label(f"→ {text}", "stepRoute"))

    def add_step(self, text: str, failed: bool = False) -> QLabel:
        label = _label(("✗ " if failed else "✓ ") + text, "stepFail" if failed else "step")
        self._insert(label)
        return label

    def add_widget(self, widget: QWidget) -> None:
        self._insert(_row(widget))

    def add_tech(self, text: str, details: str = "") -> None:
        line = _label(text, "toolLine")
        if details:
            line.setToolTip(details[:3000])
        line.setVisible(self.open)
        self.tech.append(line)
        self.box.addWidget(line)
        self._update_toggle()

    def _update_toggle(self) -> None:
        n = len(self.tech)
        word = _plural(n, "обращение", "обращения", "обращений")
        self.toggle.setText(("▾ скрыть" if self.open else "▸ подробнее") + f": {n} {word} к системам")
        self.toggle.show()

    def _flip(self) -> None:
        self.open = not self.open
        for line in self.tech:
            line.setVisible(self.open)
        self._update_toggle()


class ChatPanel(QWidget):
    def __init__(self, ctx: AppContext) -> None:
        super().__init__()
        self.ctx = ctx
        self.setObjectName("chat")
        self.setAttribute(Qt.WidgetAttribute.WA_StyledBackground)
        cfg = ctx.section("chat")

        root = QVBoxLayout(self)
        root.setContentsMargins(0, 0, 0, 0)
        root.setSpacing(0)

        header = QWidget()
        header_layout = QHBoxLayout(header)
        header_layout.setContentsMargins(16, 12, 16, 8)
        title = _label("Ассистент", "panelTitle", wrap=False)
        self.state = _label("готов", "chipMuted", wrap=False)
        header_layout.addWidget(title)
        header_layout.addStretch(1)
        header_layout.addWidget(self.state)
        root.addWidget(header)

        self.scroll = QScrollArea()
        self.scroll.setObjectName("chatScroll")
        self.scroll.setWidgetResizable(True)
        self.scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        body = QWidget()
        self.feed = QVBoxLayout(body)
        self.feed.setContentsMargins(16, 4, 16, 12)
        self.feed.setSpacing(8)
        self.feed.addStretch(1)
        self.scroll.setWidget(body)
        bar = self.scroll.verticalScrollBar()
        bar.rangeChanged.connect(lambda _min, maximum: bar.setValue(maximum))
        root.addWidget(self.scroll, 1)

        composer = QWidget()
        composer.setObjectName("composer")
        composer.setAttribute(Qt.WidgetAttribute.WA_StyledBackground)
        comp = QVBoxLayout(composer)
        comp.setContentsMargins(16, 10, 16, 12)
        comp.setSpacing(8)
        self.hints_title = _label("", "muted", wrap=False)
        self.hints_title.setTextFormat(Qt.TextFormat.RichText)
        self.hints_title.hide()
        comp.addWidget(self.hints_title)
        self.hints_box = QWidget()
        self.hints = FlowLayout(self.hints_box)
        comp.addWidget(self.hints_box)
        self._hints_default = list(cfg.get("hints", []))
        self._hints_by_system: dict[str, list[str]] = dict(cfg.get("hints_by_system", {}))
        self._view: dict[str, str] = {"page": "", "url": ""}
        self._hints_for: str | None = "-"
        self._steps: StepsBlock | None = None
        self._busy = False
        self._undo_buttons: list[QPushButton] = []

        line = QHBoxLayout()
        self.input = QLineEdit(placeholderText="Напишите, что нужно сделать в 1С, файлах Excel и Word или на сайте…")
        send = QPushButton("")
        send.setFont(icon_font(16))
        send.setObjectName("primary")
        send.setFixedWidth(44)
        line.addWidget(self.input, 1)
        line.addWidget(send)
        comp.addLayout(line)
        root.addWidget(composer)

        send.clicked.connect(lambda: self._send(self.input.text()))
        self.input.returnPressed.connect(lambda: self._send(self.input.text()))
        ctx.bus.subscribe(Topics.AGENT_EVENT, self._on_event)
        ctx.bus.subscribe(Topics.CHAT_DRAFT, self._draft)
        ctx.bus.subscribe(Topics.CHAT_INSERT, self._insert)
        ctx.bus.subscribe(Topics.VIEW, self._on_view)
        self._show_hints(None)

        greeting = cfg.get("greeting")
        if greeting:
            self._add(_row(_bubble(greeting, user=False)))

    # --- подсказки по открытой системе ---
    def _on_view(self, payload) -> None:
        self._view.update({k: v for k, v in (payload or {}).items() if k in ("page", "url")})
        self._show_hints(view_system(self._view.get("page", ""), self._view.get("url", "")))

    def _show_hints(self, system: str | None) -> None:
        if system not in self._hints_by_system:
            system = None
        if system == self._hints_for:
            return
        self._hints_for = system
        while self.hints.count():
            item = self.hints.takeAt(0)
            if item.widget():
                item.widget().deleteLater()
        texts = self._hints_by_system[system] if system else self._hints_default
        for text in texts:
            button = QPushButton(text)
            button.setObjectName("hint")
            button.setCursor(Qt.CursorShape.PointingHandCursor)
            button.clicked.connect(lambda _=False, t=text: self._send(t))
            self.hints.addWidget(button)
        self.hints.invalidate()
        if system:
            title = html.escape(SYSTEM_TITLES.get(system, system))
            self.hints_title.setText(f"Подсказки для <b>{title}</b> (открыто на экране)")
            self.hints_title.show()
        else:
            self.hints_title.hide()

    # --- лента ---
    def _add(self, widget: QWidget) -> None:
        self.feed.insertWidget(self.feed.count() - 1, widget)

    def clear(self) -> None:
        while self.feed.count() > 1:
            item = self.feed.takeAt(0)
            if item.widget():
                item.widget().deleteLater()
        agent = self.ctx.service("agent")
        if agent is not None:
            agent.reset()

    def _draft(self, text) -> None:
        """Подставляет начало запроса (например, со страницы «Документы»), отправляет пользователь."""
        self.input.setText(str(text))
        self.input.setFocus()
        self.input.end(False)

    def _insert(self, text) -> None:
        """Вставляет текст у курсора (ссылка на блок сайта по Alt + клику), не отправляет и не стирает начатое."""
        self.input.insert(str(text))
        self.input.setFocus()

    def _send(self, text: str) -> None:
        text = text.strip()
        agent = self.ctx.service("agent")
        if not text or agent is None:
            return
        self.input.clear()
        agent.send(text)

    def _steps_block(self) -> StepsBlock:
        if self._steps is None:
            self._steps = StepsBlock()
            self._add(self._steps)
        return self._steps

    def _on_event(self, event) -> None:
        if isinstance(event, UserMessage):
            self._steps = None
            self._add(_row(_bubble(event.text, user=True), align_right=True))
        elif isinstance(event, RouteEvent):
            self._steps_block().add_route(route_step(event.system, event.seconds))
        elif isinstance(event, ToolCallEvent):
            block = self._steps_block()
            text, failed = human_step(event.system, event.name, event.args, event.summary)
            block.add_step(text, failed)
            is_query = event.name == "run_query"
            args = "запрос" if is_query else ", ".join(v for _, v in describe_args(event.args, event.name))
            tech = f"⚙ {SYSTEM_TITLES.get(event.system, event.system)} · {event.name}({args})"
            if event.summary:
                tech += f"  →  {event.summary}"
            block.add_tech(tech, event.details)
            undo = self._undo_target(event)
            if undo is not None:
                button = QPushButton("Отменить эту правку")
                button.setObjectName("linkButton")
                button.setCursor(Qt.CursorShape.PointingHandCursor)
                button.setEnabled(not self._busy)
                button.clicked.connect(lambda _=False, b=button, t=undo: self._undo(b, *t))
                self._undo_buttons.append(button)
                block.add_widget(button)
            if is_query and "ошибка" not in event.summary:
                link = QPushButton("Открыть в «Отчётах»: таблица и график")
                link.setObjectName("linkButton")
                link.setCursor(Qt.CursorShape.PointingHandCursor)
                link.setToolTip(str(event.args.get("query", ""))[:2000])
                link.clicked.connect(lambda _=False, a=dict(event.args): self.ctx.bus.publish(Topics.REPORT_OPEN, a))
                block.add_widget(link)
        elif isinstance(event, ConfirmRequest):
            self._steps = None
            agent = self.ctx.service("agent")
            self._add(_row(ConfirmCard(event, agent.resolve)))
        elif isinstance(event, AnswerEvent):
            self._steps = None
            self._add(_row(_bubble(event.text, user=False)))
        elif isinstance(event, ErrorEvent):
            self._steps = None
            self._add(_row(_bubble(f"Ошибка: {event.text}", user=False)))
        elif isinstance(event, BusyEvent):
            self.state.setText((event.label or "думает…") if event.busy else "готов")
            self._busy = event.busy
            for button in self._undo_buttons:
                button.setEnabled(not event.busy and button.property("done") is not True)

    # --- отмена правки сайта кнопкой (план_отмена_правки.md): без агента и без токенов ---
    @staticmethod
    def _undo_target(event: ToolCallEvent) -> tuple[str, str, str] | None:
        """(система, файл, копия до правки) для выполненной правки файла сайта, иначе None."""
        if event.name.partition("_")[2] != "act" or not event.details:
            return None
        try:
            result = json.loads(event.details)
        except ValueError:
            return None
        if not isinstance(result, dict) or not result.get("выполнено") or not result.get("копия_до_изменения"):
            return None
        return event.system, str(result.get("файл", "")), str(result["копия_до_изменения"])

    @staticmethod
    def _site_folder(system: str) -> Path:
        if str(PROTOTYPE_DIR) not in sys.path:
            sys.path.insert(0, str(PROTOTYPE_DIR))
        import connections

        conn = connections.get(system) or {}
        if conn.get("тип") != "site_files" or not conn.get("папка"):
            raise ValueError(f"Подключение «{system}» не сайт-папка")
        folder = Path(conn["папка"])
        return folder if folder.is_absolute() else PROTOTYPE_DIR / folder

    def _undo(self, button: QPushButton, system: str, rel: str, copy: str) -> None:
        try:
            folder = self._site_folder(system)
            import site_files

            info = site_files.undo_info(folder, rel, copy)
        except Exception as exc:  # нет подключения, папки или правку отменить нельзя
            QMessageBox.information(self, "Отмена правки", str(exc))
            return
        def short(value) -> str:
            text = _value_text(value)
            return text if len(text) <= 80 else text[:79] + "…"

        lines = "\n".join(f"• {c['блок']}: {short(c['было'])} → {short(c['стало'])}" for c in info["изменения"][:12])
        answer = QMessageBox.question(self, "Отмена правки",
                                      f"Отменить правку {rel} от {info['время']}?\n\n{lines}".rstrip())
        if answer != QMessageBox.StandardButton.Yes:
            return
        try:
            site_files.undo_exact(folder, rel, copy)
        except Exception as exc:
            QMessageBox.information(self, "Отмена правки", str(exc))
            return
        button.setProperty("done", True)
        button.setEnabled(False)
        button.setText("Правка отменена")
        self._add(_row(_label(f"✓ Правка отменена: {rel} (от {info['время']})", "step")))
        self.ctx.bus.publish(Topics.STATUS, f"Отменена правка {rel} от {info['время']}")
        request = ConfirmRequest(action_id=f"undo-{copy}", system=system, tool="site_undo",
                                 args={"object": rel, "action": f"отменить правку от {info['время']}"},
                                 verdict="без проверки: отмена человеком", changes=info["изменения"])
        self.ctx.bus.publish(Topics.ACTION_RESOLVED, {"request": request, "approved": True})
