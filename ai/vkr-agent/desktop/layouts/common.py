"""Общие части компоновок: стек страниц и шапка."""

from PySide6.QtCore import Qt
from PySide6.QtWidgets import QHBoxLayout, QLabel, QPushButton, QStackedWidget, QVBoxLayout, QWidget

from desktop.core.events import Topics
from desktop.core.module import Slot


class PageStack(QStackedWidget):
    """Страницы модулей со слотом PAGE. Переключается событием Topics.SHOW_PAGE."""

    def __init__(self, window) -> None:
        super().__init__()
        self.ids: list[str] = []
        self.titles: dict[str, str] = {}
        self.listeners = []
        for module in window.modules_in(Slot.PAGE):
            self.addWidget(window.widget_for(module.id))
            self.ids.append(module.id)
            self.titles[module.id] = module.title
        window.ctx.bus.subscribe(Topics.SHOW_PAGE, self.show_page)
        self._bus = window.ctx.bus
        if self.ids:
            self._bus.publish(Topics.VIEW, {"page": self.ids[0]})

    def current_id(self) -> str | None:
        return self.ids[self.currentIndex()] if self.ids else None

    def show_page(self, module_id: str) -> None:
        if module_id in self.ids:
            self.setCurrentIndex(self.ids.index(module_id))
            self._bus.publish(Topics.VIEW, {"page": module_id})
            for listener in self.listeners:
                listener(module_id)


def palette_button(window, width: int = 260) -> QPushButton:
    button = QPushButton("Поиск команд…        Ctrl+K")
    button.setObjectName("paletteButton")
    button.setFixedWidth(width)
    button.setCursor(Qt.CursorShape.PointingHandCursor)
    button.clicked.connect(window.open_palette)
    return button


class Header(QWidget):
    """Шапка: название приложения и текущей страницы, справа переданные виджеты."""

    def __init__(self, *right_widgets: QWidget) -> None:
        super().__init__()
        self.setObjectName("header")
        self.setAttribute(Qt.WidgetAttribute.WA_StyledBackground)
        layout = QHBoxLayout(self)
        layout.setContentsMargins(20, 10, 16, 10)
        titles = QVBoxLayout()
        titles.setSpacing(0)
        self.title = QLabel("Единое окно")
        self.title.setObjectName("appTitle")
        self.subtitle = QLabel("")
        self.subtitle.setObjectName("appSubtitle")
        titles.addWidget(self.title)
        titles.addWidget(self.subtitle)
        layout.addLayout(titles)
        layout.addStretch(1)
        for widget in right_widgets:
            layout.addWidget(widget)

    def set_page(self, title: str) -> None:
        self.subtitle.setText(f"{title} · 1С «Автосервис» · документы · сайт")
