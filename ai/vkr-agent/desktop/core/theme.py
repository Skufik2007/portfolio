"""Оформление: цвета задаются токенами, таблица стилей собирается из них."""

from PySide6.QtCore import QRectF, Qt
from PySide6.QtGui import QColor, QFont, QFontDatabase, QGuiApplication, QIcon, QPainter, QPixmap

TOKENS = {
    "bg": "#f3f4f6",
    "surface": "#ffffff",
    "surface_alt": "#f8f9fb",
    "border": "#dde1e7",
    "text": "#1d2430",
    "muted": "#687385",
    "accent": "#2f6fed",
    "accent_hover": "#255fd0",
    "accent_soft": "#e8effd",
    "warn_bg": "#fff7e3",
    "warn_border": "#efc56b",
    "warn_text": "#7a5300",
    "ok": "#2e9d5b",
    "bad": "#d64545",
    "idle": "#a3acb9",
    "rail": "#1e2532",
    "rail_hover": "#2b3444",
    "rail_text": "#b9c2cf",
}

_ICON_FONTS = ("Segoe Fluent Icons", "Segoe MDL2 Assets")


def icon_font(size: int = 14) -> QFont:
    families = set(QFontDatabase.families())
    for name in _ICON_FONTS:
        if name in families:
            font = QFont(name)
            font.setPixelSize(size)
            return font
    return QFont()


def glyph_icon(glyph: str, color: str, size: int = 22) -> QIcon:
    """Иконка из глифа шрифта Segoe Fluent Icons / MDL2.

    Рисуется в нескольких масштабах: на мониторах с разным масштабом Windows (100 %, 125 %, 150 %, 200 %)
    Qt берёт подходящий вариант, и иконка остаётся чёткой при переносе окна на другой монитор."""
    icon = QIcon()
    for ratio in _icon_ratios():
        pixmap = QPixmap(round(size * ratio), round(size * ratio))
        pixmap.setDevicePixelRatio(ratio)
        pixmap.fill(Qt.GlobalColor.transparent)
        painter = QPainter(pixmap)
        painter.setRenderHint(QPainter.RenderHint.TextAntialiasing)
        painter.setFont(icon_font(size - 4))
        painter.setPen(QColor(color))
        painter.drawText(QRectF(0, 0, size, size), Qt.AlignmentFlag.AlignCenter, glyph)
        painter.end()
        icon.addPixmap(pixmap)
    return icon


def _icon_ratios() -> list[float]:
    ratios = {1.0, 1.25, 1.5, 1.75, 2.0}
    app = QGuiApplication.instance()
    if app is not None:
        ratios.update(round(s.devicePixelRatio(), 2) for s in QGuiApplication.screens())
    return sorted(ratios)


def stylesheet() -> str:
    t = TOKENS
    return f"""
QWidget {{ font-family: "Segoe UI"; font-size: 10pt; color: {t['text']}; }}
QMainWindow, #appRoot {{ background: {t['bg']}; }}

#header {{ background: {t['surface']}; border-bottom: 1px solid {t['border']}; }}
#appTitle {{ font-size: 12pt; font-weight: 600; }}
#appSubtitle {{ color: {t['muted']}; }}

#segment QPushButton {{ border: 1px solid {t['border']}; background: {t['surface']}; padding: 5px 14px;
    border-radius: 0; }}
#segment QPushButton:first {{ border-top-left-radius: 6px; border-bottom-left-radius: 6px; }}
#segment QPushButton:last {{ border-top-right-radius: 6px; border-bottom-right-radius: 6px; }}
#segment QPushButton:checked {{ background: {t['accent_soft']}; color: {t['accent']};
    border-color: {t['accent']}; font-weight: 600; }}

#paletteButton {{ border: 1px solid {t['border']}; border-radius: 6px; padding: 5px 12px;
    background: {t['surface_alt']}; color: {t['muted']}; text-align: left; }}
#paletteButton:hover {{ border-color: {t['accent']}; }}

#rail {{ background: {t['rail']}; }}
#rail QToolButton {{ color: {t['rail_text']}; border: none; border-radius: 8px; padding: 6px 1px;
    min-width: 52px; min-height: 48px; font-size: 8pt; }}
#rail QToolButton:hover {{ background: {t['rail_hover']}; }}
#railGroup {{ color: {t['idle']}; font-size: 7pt; padding: 6px 0 0 0; }}
#railLine {{ background: {t['rail_hover']}; }}
#rail QToolButton:checked {{ background: {t['rail_hover']}; color: #ffffff; }}

#panel {{ background: {t['surface']}; border: 1px solid {t['border']}; border-radius: 10px; }}
#panelTitle {{ font-weight: 600; font-size: 11pt; }}
#muted {{ color: {t['muted']}; }}

#chat {{ background: {t['surface']}; }}
#chatScroll, #chatScroll > QWidget > QWidget {{ background: transparent; border: none; }}
#bubbleUser {{ background: {t['accent']}; border-radius: 12px; }}
#bubbleUser QLabel {{ color: #ffffff; }}
#bubbleAgent {{ background: {t['surface_alt']}; border: 1px solid {t['border']}; border-radius: 12px; }}
#chip {{ background: {t['accent_soft']}; color: {t['accent']}; border-radius: 9px; padding: 2px 10px;
    font-size: 9pt; }}
#chipMuted {{ background: {t['surface_alt']}; color: {t['muted']}; border: 1px solid {t['border']};
    border-radius: 9px; padding: 2px 10px; font-size: 9pt; }}
#toolLine {{ color: {t['muted']}; font-family: "Cascadia Mono", "Consolas"; font-size: 9pt; }}
#steps {{ border: none; border-left: 2px solid {t['border']}; background: transparent; }}
#step {{ color: {t['muted']}; }}
#stepRoute {{ color: {t['accent']}; }}
#stepFail {{ color: {t['bad']}; }}
#diffBox {{ background: {t['surface_alt']}; border: 1px solid {t['border']}; border-radius: 8px; padding: 6px 8px; }}
#tabSystem {{ background: {t['accent_soft']}; color: {t['accent']}; border-radius: 9px; padding: 1px 9px;
    font-size: 9pt; font-weight: 600; }}
#tabDraft {{ color: #c2610c; font-size: 9pt; }}
#confirmCard {{ background: {t['surface']}; border: 1px solid {t['accent']}; border-radius: 12px; }}
#warnBox {{ background: {t['warn_bg']}; border: 1px solid {t['warn_border']}; border-radius: 8px; }}
#warnBox QLabel {{ color: {t['warn_text']}; }}
#okBox {{ background: #e9f6ee; border: 1px solid #9fd4b2; border-radius: 8px; }}
#okBox QLabel {{ color: #1d6b3d; }}
#cardTitle {{ font-weight: 600; }}
#linkButton {{ border: none; background: transparent; color: {t['accent']}; padding: 0 0 2px 0;
    font-size: 9pt; text-align: left; }}
#reportList {{ background: {t['surface']}; border: 1px solid {t['border']}; border-radius: 8px; padding: 4px; }}
#reportList::item {{ padding: 5px 6px; border-radius: 5px; }}
#reportList::item:selected {{ background: {t['accent_soft']}; color: {t['text']}; }}
#reportTitle {{ border: none; border-bottom: 1px solid {t['border']}; background: transparent; font-size: 12pt;
    font-weight: 600; padding: 4px 0; }}
#reportTitle:focus {{ border-bottom-color: {t['accent']}; }}
QPlainTextEdit {{ background: {t['surface']}; border: 1px solid {t['border']}; border-radius: 8px; padding: 4px; }}
#linkButton:hover {{ text-decoration: underline; }}

#composer {{ background: {t['surface']}; border-top: 1px solid {t['border']}; }}
#composer QLineEdit {{ border: 1px solid {t['border']}; border-radius: 8px; padding: 8px 10px;
    background: {t['surface_alt']}; }}
#composer QLineEdit:focus {{ border-color: {t['accent']}; background: {t['surface']}; }}
#hint {{ border: 1px solid {t['border']}; border-radius: 12px; padding: 3px 10px; background: {t['surface']};
    color: {t['muted']}; font-size: 9pt; }}
#hint:hover {{ border-color: {t['accent']}; color: {t['accent']}; }}

QPushButton#primary {{ background: {t['accent']}; color: #ffffff; border: none; border-radius: 7px;
    padding: 7px 16px; font-weight: 600; }}
QPushButton#primary:hover {{ background: {t['accent_hover']}; }}
QPushButton#primary:disabled {{ background: {t['idle']}; }}
QPushButton#secondary {{ background: {t['surface']}; border: 1px solid {t['border']}; border-radius: 7px;
    padding: 7px 16px; }}
QPushButton#secondary:hover {{ border-color: {t['bad']}; color: {t['bad']}; }}
QPushButton#secondary:disabled {{ color: {t['idle']}; }}

QTabWidget::pane {{ border: none; background: {t['surface']}; }}
QTabBar::tab {{ background: transparent; padding: 7px 14px; border: none; color: {t['muted']}; }}
QTabBar::tab:selected {{ color: {t['text']}; border-bottom: 2px solid {t['accent']}; }}
#browserBar {{ background: {t['surface']}; border-bottom: 1px solid {t['border']}; }}
#browserBar QLineEdit {{ border: 1px solid {t['border']}; border-radius: 14px; padding: 4px 12px;
    background: {t['surface_alt']}; }}
#browserBar QToolButton, #iconButton {{ border: none; border-radius: 6px; padding: 4px; }}
#browserBar QToolButton:hover, #iconButton:hover {{ background: {t['bg']}; }}

#card {{ background: {t['surface']}; border: 1px solid {t['border']}; border-radius: 10px; }}
QTableWidget {{ background: {t['surface']}; border: 1px solid {t['border']}; border-radius: 8px;
    gridline-color: {t['border']}; }}
QHeaderView::section {{ background: {t['surface_alt']}; border: none; border-bottom: 1px solid {t['border']};
    padding: 6px; font-weight: 600; }}
QScrollBar:vertical {{ background: transparent; width: 10px; margin: 2px; }}
QScrollBar::handle:vertical {{ background: {t['border']}; border-radius: 3px; min-height: 30px; }}
QScrollBar::handle:vertical:hover {{ background: {t['idle']}; }}
QScrollBar:horizontal {{ background: transparent; height: 10px; margin: 2px; }}
QScrollBar::handle:horizontal {{ background: {t['border']}; border-radius: 3px; min-width: 30px; }}
QScrollBar::add-line, QScrollBar::sub-line {{ width: 0; height: 0; }}
QScrollBar::add-page, QScrollBar::sub-page {{ background: transparent; }}
#tabClose {{ border: none; border-radius: 4px; padding: 1px; color: {t['muted']}; }}
#tabClose:hover {{ background: {t['bg']}; color: {t['bad']}; }}
QStatusBar {{ background: {t['surface']}; border-top: 1px solid {t['border']}; color: {t['muted']}; }}
QSplitter::handle {{ background: {t['border']}; }}

#palette {{ background: {t['surface']}; border: 1px solid {t['border']}; border-radius: 12px; }}
#palette QLineEdit {{ border: none; border-bottom: 1px solid {t['border']}; padding: 12px; font-size: 11pt; }}
#palette QListWidget {{ border: none; padding: 4px; }}
#palette QListWidget::item {{ padding: 8px; border-radius: 6px; }}
#palette QListWidget::item:selected {{ background: {t['accent_soft']}; color: {t['text']}; }}
"""
