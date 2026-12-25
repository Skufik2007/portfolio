"""Палитра команд (Ctrl+K): единая точка входа ко всем функциям всех модулей."""

from PySide6.QtCore import Qt
from PySide6.QtWidgets import QDialog, QLineEdit, QListWidget, QListWidgetItem, QVBoxLayout, QFrame

from .module import Command


class CommandPalette(QDialog):
    def __init__(self, commands: list[Command], parent=None) -> None:
        super().__init__(parent, Qt.WindowType.FramelessWindowHint | Qt.WindowType.Popup)
        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground)
        self.commands = commands
        self.resize(520, 360)

        frame = QFrame(self)
        frame.setObjectName("palette")
        outer = QVBoxLayout(self)
        outer.setContentsMargins(0, 0, 0, 0)
        outer.addWidget(frame)
        layout = QVBoxLayout(frame)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(0)

        self.search = QLineEdit(placeholderText="Найти команду…")
        self.list = QListWidget()
        layout.addWidget(self.search)
        layout.addWidget(self.list)

        self.search.textChanged.connect(self._fill)
        self.search.returnPressed.connect(self._run_current)
        self.list.itemActivated.connect(lambda _: self._run_current())
        self._fill("")

    def _fill(self, text: str) -> None:
        self.list.clear()
        needle = text.lower().strip()
        for cmd in self.commands:
            if needle and needle not in cmd.title.lower() and needle not in cmd.hint.lower():
                continue
            label = f"{cmd.title}    {cmd.hint}" if cmd.hint else cmd.title
            item = QListWidgetItem(label)
            item.setData(Qt.ItemDataRole.UserRole, cmd)
            self.list.addItem(item)
        if self.list.count():
            self.list.setCurrentRow(0)

    def keyPressEvent(self, event) -> None:
        if event.key() in (Qt.Key.Key_Down, Qt.Key.Key_Up):
            self.list.keyPressEvent(event)
            return
        super().keyPressEvent(event)

    def _run_current(self) -> None:
        item = self.list.currentItem()
        if item is None:
            return
        cmd: Command = item.data(Qt.ItemDataRole.UserRole)
        self.accept()
        cmd.run()

    def popup_over(self, widget) -> None:
        center = widget.mapToGlobal(widget.rect().center())
        screen = widget.screen()
        area = screen.availableGeometry() if screen is not None else None
        if area is not None:
            self.resize(min(self.width(), area.width() - 40), min(self.height(), area.height() - 40))
        x = center.x() - self.width() // 2
        y = widget.mapToGlobal(widget.rect().topLeft()).y() + 70
        if area is not None:  # палитра открывается на том мониторе, где окно, и не выходит за его край
            x = max(area.left(), min(x, area.right() - self.width()))
            y = max(area.top(), min(y, area.bottom() - self.height()))
        self.move(x, y)
        self.search.setFocus()
        self.exec()
