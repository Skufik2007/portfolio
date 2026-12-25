"""Встроенный браузер с вкладками. Другие модули открывают страницы через сервис «browser»
или событие Topics.BROWSER_OPEN.

Постоянный профиль (browser.profile в config.json): вход в сайты и админ-панели сохраняется между
запусками приложения, поэтому разведчик и исполнитель веба (prototype/web_scout.py, web_actions.py)
работают в уже открытой сессии, а человеку не нужно входить заново (с кодами и капчей) при каждом
запуске. Cookies и данные сайтов лежат в папке пользователя Windows (AppData/Local), а не в проекте;
команда «Браузер: выйти из всех сайтов» удаляет их. Пустой browser.profile включает прежний режим
без сохранения (вход до закрытия приложения)."""

import html
import json
from urllib.parse import urlsplit

from PySide6.QtCore import QStandardPaths, QUrl
from PySide6.QtWidgets import (
    QHBoxLayout, QLabel, QLineEdit, QTabBar, QTabWidget, QToolButton, QVBoxLayout, QWidget,
)

from desktop.core.agent import SYSTEM_TITLES, ConfirmRequest, view_connection
from desktop.core.events import Topics
from desktop.core.module import AppModule, Command, Slot
from desktop.core.theme import TOKENS, icon_font

try:
    from PySide6.QtWebEngineCore import QWebEnginePage, QWebEngineProfile
    from PySide6.QtWebEngineWidgets import QWebEngineView
except ImportError:  # модуль QtWebEngine не установлен
    QWebEngineView = None

PICK_PREFIX = "__site_pick "  # строка консоли от просмотра сайта: Alt + клик по блоку (prototype/site_preview.py)
LOCAL_HOSTS = {"127.0.0.1", "localhost"}


def parse_pick(message: str, source: str) -> str | None:
    """Ссылка на блок из сообщения консоли страницы просмотра; только с локальных адресов (чужая страница
    ничего не подставит в чат), иначе None."""
    if not message.startswith(PICK_PREFIX) or urlsplit(source or "").hostname not in LOCAL_HOSTS:
        return None
    try:
        data = json.loads(message[len(PICK_PREFIX):])
    except ValueError:
        return None
    link = data.get("ссылка") if isinstance(data, dict) else None
    return link if isinstance(link, str) and 0 < len(link) < 300 else None


if QWebEngineView is not None:
    class PickPage(QWebEnginePage):
        """Страница вкладки: ловит Alt + клик по блоку в просмотре сайта (строка консоли с PICK_PREFIX)."""

        def __init__(self, profile, parent, on_pick=None) -> None:
            super().__init__(profile, parent)
            self.on_pick = on_pick

        def javaScriptConsoleMessage(self, level, message, line, source) -> None:
            link = parse_pick(message, source or self.url().toString())
            if link and self.on_pick is not None:
                self.on_pick(link)


def create_profile(settings: dict):
    """Профиль браузера: постоянный с именем из settings['profile'] или временный (по умолчанию Qt)."""
    if QWebEngineView is None:
        return None
    name = (settings.get("profile") or "").strip()
    if not name:
        return QWebEngineProfile.defaultProfile()
    from PySide6.QtWidgets import QApplication
    # родитель QApplication: профиль удаляется после окна и вкладок
    profile = QWebEngineProfile(name, QApplication.instance())
    root = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.AppLocalDataLocation)
    profile.setPersistentStoragePath(f"{root}/browser/{name}")
    profile.setCachePath(f"{root}/browser/{name}/cache")
    policy = (QWebEngineProfile.PersistentCookiesPolicy.ForcePersistentCookies
              if settings.get("keep_session_cookies", True)
              else QWebEngineProfile.PersistentCookiesPolicy.AllowPersistentCookies)
    profile.setPersistentCookiesPolicy(policy)
    return profile


def _placeholder_html(title: str, body: str) -> str:
    t = TOKENS
    return f"""<html><body style="font-family:'Segoe UI';background:{t['bg']};color:{t['text']};
        display:flex;align-items:center;justify-content:center;height:90vh;margin:0">
        <div style="background:{t['surface']};border:1px solid {t['border']};border-radius:12px;
        padding:28px 34px;max-width:460px"><h2 style="margin:0 0 10px;font-weight:600">{html.escape(title)}</h2>
        <p style="color:{t['muted']};line-height:1.5;margin:0">{body}</p></div></body></html>"""


def _start_html(bookmarks: list[dict]) -> str:
    t = TOKENS
    cards = []
    for b in bookmarks:
        status = b.get("note", "")
        cards.append(
            f"<div style='background:{t['surface']};border:1px solid {t['border']};border-radius:10px;"
            f"padding:16px 18px;margin-bottom:12px'><div style='font-weight:600;font-size:15px'>"
            f"{html.escape(b['title'])}</div><div style='color:{t['muted']};margin-top:4px'>"
            f"{html.escape(b.get('url') or 'адрес не задан')}</div>"
            f"<div style='color:{t['muted']};margin-top:6px;font-size:13px'>{html.escape(status)}</div></div>"
        )
    return f"""<html><body style="font-family:'Segoe UI';background:{t['bg']};color:{t['text']};margin:0;
        padding:36px 48px"><h1 style="font-weight:600;font-size:24px;margin:0 0 6px">Рабочие системы</h1>
        <p style="color:{t['muted']};margin:0 0 22px">Откройте систему во вкладке или попросите ассистента.
        Адреса задаются в desktop/config.json.</p>{''.join(cards)}</body></html>"""


DRAFT_SYSTEMS = {"site"}  # системы, где правка до подтверждения показывается черновиком во вкладке


class BrowserTab(QWidget):
    def __init__(self, url: str = "", html_content: str = "", profile=None, on_pick=None) -> None:
        super().__init__()
        layout = QVBoxLayout(self)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(0)

        bar = QWidget()
        bar.setObjectName("browserBar")
        bar_layout = QHBoxLayout(bar)
        bar_layout.setContentsMargins(8, 6, 8, 6)
        self.address = QLineEdit(url, placeholderText="Адрес страницы")
        buttons = {}
        for name, glyph in (("back", ""), ("forward", ""), ("reload", "")):
            button = QToolButton()
            button.setText(glyph)
            button.setFont(icon_font(14))
            bar_layout.addWidget(button)
            buttons[name] = button
        # название подключённой системы по адресу вкладки и пометка черновика правки (предпросмотр)
        self.system = None
        self.system_label = QLabel("")
        self.system_label.setObjectName("tabSystem")
        self.system_label.hide()
        self.draft_label = QLabel("предпросмотр, изменения не применены")
        self.draft_label.setObjectName("tabDraft")
        self.draft_label.hide()
        bar_layout.addWidget(self.system_label)
        bar_layout.addWidget(self.address, 1)
        bar_layout.addWidget(self.draft_label)
        layout.addWidget(bar)

        if QWebEngineView is None:
            self.view = None
            layout.addWidget(QLabel("QtWebEngine не установлен: встроенный браузер недоступен."), 1)
            return
        self.view = QWebEngineView()
        self.view.setPage(PickPage(profile or QWebEngineProfile.defaultProfile(), self.view, on_pick))
        layout.addWidget(self.view, 1)
        buttons["back"].clicked.connect(self.view.back)
        buttons["forward"].clicked.connect(self.view.forward)
        buttons["reload"].clicked.connect(self.view.reload)
        self.address.returnPressed.connect(lambda: self.load(self.address.text()))
        self.view.urlChanged.connect(
            lambda u: self.address.setText(u.toString()) if u.scheme() in ("http", "https") else None
        )
        if url:
            self.load(url)
        else:
            self.view.setHtml(html_content)

    def load(self, url: str) -> None:
        if self.view is None:
            return
        if "://" not in url:
            url = "https://" + url
        self.view.setUrl(QUrl(url))


class BrowserWidget(QTabWidget):
    def __init__(self, bookmarks: list[dict], profile=None, on_url=None, on_pick=None) -> None:
        super().__init__()
        self.profile = profile
        self.on_pick = on_pick
        self.on_url = on_url or (lambda _url: None)
        self.currentChanged.connect(lambda _i: self.on_url(self.current_url()))
        self.setDocumentMode(True)
        self.setMovable(True)
        plus = QToolButton()
        plus.setObjectName("iconButton")
        plus.setText("")
        plus.setFont(icon_font(13))
        plus.clicked.connect(lambda: self.open("", "Новая вкладка"))
        self.setCornerWidget(plus)

        self.addTab(BrowserTab(html_content=_start_html(bookmarks), profile=profile), "Системы")
        for b in bookmarks:
            if b.get("open_on_start"):
                self.open(b.get("url", ""), b["title"], b.get("note", ""))

    def open(self, url: str, title: str | None = None, note: str = "") -> None:
        if url:
            tab = BrowserTab(url=url, profile=self.profile, on_pick=self.on_pick)
        else:
            tab = BrowserTab(profile=self.profile, html_content=_placeholder_html(
                title or "Новая вкладка", html.escape(note) or "Введите адрес в строке выше."))
        if tab.view is not None:
            tab.view.urlChanged.connect(lambda _u, t=tab: t is self.currentWidget() and self.on_url(self.current_url()))
            tab.view.urlChanged.connect(lambda u, t=tab, base=title or url: self._name_tab(t, u.toString(), base))
        index = self.addTab(tab, title or url)
        close = QToolButton()
        close.setObjectName("tabClose")
        close.setText("")
        close.setFont(icon_font(10))
        close.clicked.connect(lambda: self._close(tab))
        self.tabBar().setTabButton(index, QTabBar.ButtonPosition.RightSide, close)
        self.setCurrentIndex(index)

    def _name_tab(self, tab: "BrowserTab", url: str, fallback: str) -> None:
        """Вкладка подключённой системы называется по системе, а не по адресу («Сайт автосервиса · сайт»)."""
        found = view_connection(url) if url.startswith(("http://", "https://")) else None
        index = self.indexOf(tab)
        if index < 0:
            return
        if found is None:
            tab.system = None
            tab.system_label.hide()
            tab.draft_label.hide()
            self.setTabText(index, fallback)
            self.setTabToolTip(index, url)
            return
        system, name = found
        tab.system = system
        short = SYSTEM_TITLES.get(system, system)
        tab.system_label.setText(name)
        tab.system_label.show()
        self.setTabText(index, short)
        self.setTabToolTip(index, f"{name}\n{url}")

    def mark_draft(self, system: str | None) -> None:
        """Пометка «предпросмотр» на вкладках системы, где показан черновик правки (None: снять везде)."""
        for i in range(self.count()):
            tab = self.widget(i)
            label = getattr(tab, "draft_label", None)
            if label is not None:
                label.setVisible(system is not None and getattr(tab, "system", None) == system)

    def current_url(self) -> str:
        tab = self.currentWidget()
        view = getattr(tab, "view", None)
        return view.url().toString() if view is not None else ""

    def _close(self, tab: QWidget) -> None:
        index = self.indexOf(tab)
        if index > 0:  # стартовая вкладка «Системы» не закрывается
            self.removeTab(index)
            tab.deleteLater()


class BrowserModule(AppModule):
    id = "browser"
    title = "Браузер"
    icon = ""
    slot = Slot.PAGE
    order = 20

    def setup(self, ctx) -> None:
        super().setup(ctx)
        self.settings = ctx.section("browser")
        self.bookmarks = self.settings.get("bookmarks", [])
        self.widget: BrowserWidget | None = None
        ctx.provide("browser", self)
        ctx.bus.subscribe(Topics.BROWSER_OPEN, lambda p: self.open(p.get("url", ""), p.get("title")))
        ctx.bus.subscribe(Topics.AGENT_EVENT, self._on_agent)
        ctx.bus.subscribe(Topics.ACTION_RESOLVED, lambda _p: self.widget and self.widget.mark_draft(None))

    def _on_agent(self, event) -> None:
        # черновик правки сайта показан во вкладке, пока человек не решил по карточке подтверждения
        if self.widget is not None and isinstance(event, ConfirmRequest) and event.changes \
                and event.system in DRAFT_SYSTEMS:
            self.widget.mark_draft(event.system)

    def create_widget(self):
        self.widget = BrowserWidget(self.bookmarks, create_profile(self.settings),
                                    on_url=lambda url: self.ctx.bus.publish(Topics.VIEW, {"url": url}),
                                    on_pick=lambda link: self.ctx.bus.publish(Topics.CHAT_INSERT, link))
        return self.widget

    def open(self, url: str, title: str | None = None) -> None:
        if self.widget is not None:
            self.ctx.bus.publish(Topics.SHOW_PAGE, self.id)
            self.widget.open(url, title)

    def clear_sites(self) -> None:
        """Выйти из всех сайтов: удалить cookies, кэш и данные сайтов профиля."""
        if self.widget is None or self.widget.profile is None:
            return
        self.widget.profile.cookieStore().deleteAllCookies()
        self.widget.profile.clearHttpCache()
        self.widget.profile.clearAllVisitedLinks()
        self.ctx.bus.publish(Topics.STATUS, "Браузер: данные сайтов удалены, вход нужно выполнить заново")

    def commands(self):
        return [Command("Браузер: выйти из всех сайтов (удалить cookies)", self.clear_sites, "браузер")] + [
            Command(f"Открыть во вкладке: {b['title']}", lambda b=b: self.widget.open(b.get("url", ""), b["title"],
                                                                                       b.get("note", "")), "браузер")
            for b in self.bookmarks
        ]


def create_module() -> AppModule:
    return BrowserModule()
