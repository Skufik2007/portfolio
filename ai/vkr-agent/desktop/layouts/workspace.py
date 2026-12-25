"""Рабочее место: тёмная панель навигации слева, страницы модулей в центре,
ассистент в правой боковой панели, которую можно скрыть (Ctrl+J).

Новая страница (модуль со слотом PAGE) сама получает кнопку в навигации."""

from PySide6.QtCore import QSize, Qt
from PySide6.QtGui import QKeySequence, QShortcut
from PySide6.QtWidgets import (
    QButtonGroup, QFrame, QHBoxLayout, QLabel, QSplitter, QToolButton, QVBoxLayout, QWidget,
)

from desktop.core.events import Topics
from desktop.core.module import Command, Slot
from desktop.core.theme import TOKENS, glyph_icon

from .common import Header, PageStack, palette_button


def _rail_button(glyph: str, text: str) -> QToolButton:
    button = QToolButton()
    button.setText(text)
    button.setToolTip(text)
    button.setIcon(glyph_icon(glyph, TOKENS["rail_text"]))
    button.setIconSize(QSize(22, 22))
    button.setToolButtonStyle(Qt.ToolButtonStyle.ToolButtonTextUnderIcon)
    button.setCursor(Qt.CursorShape.PointingHandCursor)
    button.setCheckable(True)
    return button


def rail_groups(modules: list, groups: list | None) -> list[tuple[str, list]]:
    """Кнопки навигации по группам из config.json («groups»: [{"title", "modules"}]); страницы вне групп
    идут последней группой без подписи. Без групп в конфиге одна группа без подписи, как раньше."""
    if not groups:
        return [("", list(modules))]
    by_id = {m.id: m for m in modules}
    result, used = [], set()
    for g in groups:
        items = [by_id[i] for i in g.get("modules", []) if i in by_id and i not in used]
        used.update(m.id for m in items)
        if items:
            result.append((str(g.get("title", "")), items))
    rest = [m for m in modules if m.id not in used]
    if rest:
        result.append(("", rest))
    return result


def build(window) -> None:
    root = QWidget()
    root.setObjectName("appRoot")
    outer = QHBoxLayout(root)
    outer.setContentsMargins(0, 0, 0, 0)
    outer.setSpacing(0)

    stack = PageStack(window)
    assistants = [window.widget_for(m.id) for m in window.modules_in(Slot.ASSISTANT)]

    # навигация
    rail = QWidget()
    rail.setObjectName("rail")
    rail.setAttribute(Qt.WidgetAttribute.WA_StyledBackground)
    rail.setFixedWidth(76)
    rail_layout = QVBoxLayout(rail)
    rail_layout.setContentsMargins(5, 14, 5, 14)  # подпись «Документы» должна помещаться целиком
    rail_layout.setSpacing(6)
    group = QButtonGroup(rail)
    buttons = {}
    for title, modules in rail_groups(window.modules_in(Slot.PAGE), window.ctx.config.get("groups")):
        if title:
            if buttons:
                line = QFrame()
                line.setObjectName("railLine")
                line.setFixedHeight(1)
                rail_layout.addWidget(line)
            caption = QLabel(title)
            caption.setObjectName("railGroup")
            caption.setAlignment(Qt.AlignmentFlag.AlignCenter)
            rail_layout.addWidget(caption)
        for module in modules:
            button = _rail_button(module.icon, module.title)
            button.clicked.connect(lambda _=False, m=module.id: window.ctx.bus.publish(Topics.SHOW_PAGE, m))
            group.addButton(button)
            rail_layout.addWidget(button)
            buttons[module.id] = button
    rail_layout.addStretch(1)
    toggle = _rail_button("", "Ассистент")
    toggle.setChecked(True)
    rail_layout.addWidget(toggle)
    outer.addWidget(rail)

    # шапка и рабочая область
    main = QWidget()
    main_layout = QVBoxLayout(main)
    main_layout.setContentsMargins(0, 0, 0, 0)
    main_layout.setSpacing(0)
    header = Header(palette_button(window, 320))
    main_layout.addWidget(header)
    splitter = QSplitter(Qt.Orientation.Horizontal)
    splitter.setHandleWidth(1)
    splitter.setChildrenCollapsible(False)
    splitter.addWidget(stack)
    for widget in assistants:
        splitter.addWidget(widget)
    splitter.setSizes([830, 470])
    splitter.setStretchFactor(0, 1)
    main_layout.addWidget(splitter, 1)
    outer.addWidget(main, 1)

    def on_page(module_id: str) -> None:
        buttons[module_id].setChecked(True)
        header.set_page(stack.titles[module_id])

    stack.listeners.append(on_page)
    if stack.ids:
        on_page(stack.ids[0])

    def set_assistant(visible: bool) -> None:
        for widget in assistants:
            widget.setVisible(visible)
        toggle.setChecked(visible)

    toggle.toggled.connect(set_assistant)
    QShortcut(QKeySequence("Ctrl+J"), window, activated=lambda: set_assistant(not toggle.isChecked()))
    window.extra_commands.append(
        Command("Показать или скрыть ассистента", lambda: set_assistant(not toggle.isChecked()), "Ctrl+J"))

    window.setCentralWidget(root)
    window.install_status_widgets()
    window.page_stack = stack
