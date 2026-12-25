"""Главное окно. Само по себе ничего не рисует: расстановку модулей делает выбранная компоновка."""

from PySide6.QtCore import QRect, QSettings, QSize
from PySide6.QtGui import QCursor, QGuiApplication, QKeySequence, QScreen, QShortcut
from PySide6.QtWidgets import QMainWindow, QWidget

from .context import AppContext
from .events import Topics
from .module import AppModule, Command, Slot
from .palette import CommandPalette

PREFERRED_SIZE = (1366, 800)
SCREEN_SHARE = 0.92  # доля доступной области экрана, если окно по умолчанию не помещается
MIN_VISIBLE = 120    # сколько пикселей заголовка окна должно оставаться на каком-нибудь экране


def settings() -> QSettings:
    return QSettings("Единое окно", "desktop")


def fit_rect(size: QSize, area: QRect) -> QRect:
    """Прямоугольник окна не больше области экрана, по центру области."""
    width = min(size.width(), area.width())
    height = min(size.height(), area.height())
    left = area.x() + (area.width() - width) // 2
    top = area.y() + (area.height() - height) // 2
    return QRect(left, top, width, height)


def default_rect(area: QRect) -> QRect:
    """Размер по умолчанию: 1366x800, а на маленьком экране 92 % доступной области."""
    width, height = PREFERRED_SIZE
    if width > area.width() or height > area.height():
        width = int(area.width() * SCREEN_SHARE)
        height = int(area.height() * SCREEN_SHARE)
    return fit_rect(QSize(width, height), area)


def visible_on(rect: QRect, areas: list[QRect]) -> bool:
    """Заголовок окна (верхняя полоса) виден хотя бы на одном экране настолько, чтобы окно можно было взять мышью."""
    title = QRect(rect.x(), rect.y(), rect.width(), 30)
    return any(title.intersected(area).width() >= min(MIN_VISIBLE, rect.width()) for area in areas)


class MainWindow(QMainWindow):
    def __init__(self, ctx: AppContext, modules: list[AppModule]) -> None:
        super().__init__()
        self.ctx = ctx
        self.modules = modules
        self._widgets: dict[str, QWidget] = {}
        self.extra_commands: list[Command] = []  # команды, которые добавляет компоновка
        self.page_stack = None
        self.setWindowTitle("Единое окно · автосервис")
        self.resize(*PREFERRED_SIZE)
        self._screen_hooked = False

        QShortcut(QKeySequence("Ctrl+K"), self, activated=self.open_palette)
        ctx.bus.subscribe(Topics.STATUS, lambda text: self.statusBar().showMessage(str(text), 5000))

    # --- доступ к модулям для компоновок ---
    def widget_for(self, module_id: str) -> QWidget | None:
        if module_id not in self._widgets:
            module = next((m for m in self.modules if m.id == module_id), None)
            if module is None:
                return None
            self._widgets[module_id] = module.create_widget()
        return self._widgets[module_id]

    def modules_in(self, slot: Slot) -> list[AppModule]:
        return [m for m in self.modules if m.slot is slot]

    def install_status_widgets(self) -> None:
        for module in self.modules:
            widget = module.create_status_widget()
            if widget is not None:
                self.statusBar().addPermanentWidget(widget)

    # --- палитра команд ---
    def all_commands(self) -> list[Command]:
        commands = [
            Command(f"Открыть: {m.title}", lambda m=m: self.ctx.bus.publish(Topics.SHOW_PAGE, m.id), "страница")
            for m in self.modules_in(Slot.PAGE)
        ]
        for module in self.modules:
            commands.extend(module.commands())
        commands.extend(self.extra_commands)
        return commands

    def open_palette(self) -> None:
        CommandPalette(self.all_commands(), self).popup_over(self)

    # --- размещение на экранах ---
    def place_on_screen(self) -> None:
        """Восстановить прежнее положение, если тот экран ещё подключён, иначе разместить на экране под курсором."""
        areas = [s.availableGeometry() for s in QGuiApplication.screens()]
        store = settings()
        geometry = store.value("window/geometry")
        maximized = str(store.value("window/maximized", "false")).lower() == "true"
        if geometry is not None and self.restoreGeometry(geometry):
            rect = self.geometry()
            screen = QGuiApplication.screenAt(rect.center())
            if screen is not None and visible_on(self.frameGeometry(), areas):
                area = screen.availableGeometry()
                if rect.width() > area.width() or rect.height() > area.height():
                    self.setGeometry(fit_rect(rect.size(), area))
                self._maximize_later = maximized
                return
        screen = QGuiApplication.screenAt(QCursor.pos()) or QGuiApplication.primaryScreen()
        self.setGeometry(default_rect(screen.availableGeometry()))
        self._maximize_later = maximized

    def show_placed(self) -> None:
        self.place_on_screen()
        if getattr(self, "_maximize_later", False):
            self.showMaximized()
        else:
            self.show()

    def showEvent(self, event) -> None:
        super().showEvent(event)
        handle = self.windowHandle()
        if handle is not None and not self._screen_hooked:
            handle.screenChanged.connect(self._on_screen_changed)
            self._screen_hooked = True

    def _on_screen_changed(self, screen: QScreen | None) -> None:
        """Окно перенесли на другой монитор (или монитор отключили): окно не должно выходить за его рабочую область."""
        if screen is None or self.isMaximized() or self.isFullScreen():
            return
        area = screen.availableGeometry()
        frame = self.frameGeometry()
        if area.contains(frame):
            return
        if frame.width() > area.width() or frame.height() > area.height():
            extra = QSize(frame.width() - self.width(), frame.height() - self.height())
            inner = QSize(area.width() - extra.width(), area.height() - extra.height())
            self.resize(self.size().boundedTo(inner))
            frame = self.frameGeometry()
        # не двигаем окно, которое человек сейчас тянет мышью на стыке мониторов: только если заголовок вне всех экранов
        areas = [s.availableGeometry() for s in QGuiApplication.screens()]
        if not visible_on(frame, areas):
            self.move(fit_rect(frame.size(), area).topLeft())

    def save_placement(self) -> None:
        store = settings()
        store.setValue("window/geometry", self.saveGeometry())
        store.setValue("window/maximized", "true" if self.isMaximized() else "false")

    def closeEvent(self, event) -> None:
        self.save_placement()
        for module in self.modules:
            module.shutdown()
        super().closeEvent(event)
