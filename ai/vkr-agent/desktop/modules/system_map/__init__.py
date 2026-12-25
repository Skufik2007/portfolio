"""Карта системы: 1С (дерево объектов конфигурации, карточка объекта, переходы по связям) и веб-система
(экраны сайта, действия с риском и разрешения агенту).

Карта 1С строится скриптом prototype/build_map.py; кнопка «Обновить структуру» пересобирает её
без LLM (описания неизменённых объектов сохраняются).

Карта сайта строится разведчиком prototype/web_scout.py во вкладке встроенного браузера, где человек
уже вошёл в систему (кнопка «Разведать сайт»). Разведчик только открывает ссылки: формы не отправляет,
кнопки не нажимает. Галочка в таблице действий экрана разрешает агенту действие (web_scout.confirm_action);
необратимые действия, ссылки-ловушки и скачивания разрешить нельзя. Каждое выполнение разрешённого
действия всё равно подтверждает человек в чате.
"""

import sys
from pathlib import Path
import threading
from urllib.parse import urlsplit

from PySide6.QtCore import QUrl, Qt
from PySide6.QtGui import QBrush, QColor
from PySide6.QtWidgets import (
    QAbstractItemView, QButtonGroup, QFrame, QHBoxLayout, QHeaderView, QLabel, QLineEdit, QPushButton,
    QSplitter, QStackedWidget, QTableWidget, QTableWidgetItem, QTextBrowser, QTreeWidget, QTreeWidgetItem,
    QVBoxLayout, QWidget,
)

from desktop.core.agent import PROTOTYPE_DIR
from desktop.core.events import Topics
from desktop.core.module import AppModule, Command, Slot

if str(PROTOTYPE_DIR) not in sys.path:
    sys.path.insert(0, str(PROTOTYPE_DIR))
import system_map as sm  # noqa: E402
import web_scout  # noqa: E402

from . import web_view as wv  # noqa: E402

MAP_LOADED = "map.loaded"
WEB_LOADED = "map.web_loaded"
ONEC, WEB = "1c", "web"
WARN_DEFAULT = ("Перед разведкой войдите в админку в модуле «Браузер». Разведчик только открывает ссылки: "
                "формы не отправляет и кнопки не нажимает.")
SHORT_REASON = {"ссылка": "только вручную", "необратимое": "только вручную",
                "скачивание": "не скачивается агентом", "чтение": "доступно для чтения"}


class WebCard(QFrame):
    """Карточка экрана сайта: сведения об экране и таблица действий с галочками разрешения."""

    def __init__(self, page: "MapPage") -> None:
        super().__init__()
        self.page = page
        self.screen: str | None = None
        self.setObjectName("card")
        lay = QVBoxLayout(self)
        lay.setContentsMargins(16, 14, 16, 12)
        lay.setSpacing(8)
        self.head = QLabel()
        self.head.setWordWrap(True)
        self.details = QTextBrowser()
        self.details.setOpenLinks(False)
        self.details.setFrameShape(QFrame.Shape.NoFrame)
        self.details.anchorClicked.connect(page._on_link)
        title = QLabel("Действия")
        title.setObjectName("cardTitle")
        self.table = QTableWidget(0, len(wv.COLUMNS))
        self.table.setHorizontalHeaderLabels(wv.COLUMNS)
        self.table.verticalHeader().setVisible(False)
        self.table.setSelectionMode(QAbstractItemView.SelectionMode.NoSelection)
        self.table.setEditTriggers(QAbstractItemView.EditTrigger.NoEditTriggers)
        self.table.setShowGrid(False)
        header = self.table.horizontalHeader()
        header.setSectionResizeMode(0, QHeaderView.ResizeMode.Stretch)
        for col in (1, 2, 3):
            header.setSectionResizeMode(col, QHeaderView.ResizeMode.ResizeToContents)
        self.table.itemChanged.connect(self._on_item)
        self.note = QLabel("Галочка разрешает агенту предлагать действие. Каждое выполнение всё равно "
                           "подтверждает человек в чате. Необратимые действия, ссылки, меняющие состояние, "
                           "и скачивания агенту не разрешаются.")
        self.note.setObjectName("muted")
        self.note.setWordWrap(True)
        lay.addWidget(self.head)
        lay.addWidget(title)
        self.table.verticalHeader().setDefaultSectionSize(28)
        self.table.setMinimumHeight(120)
        self.details.setMinimumHeight(60)
        lay.addWidget(self.table, 3)
        lay.addWidget(self.note)
        lay.addWidget(self.details, 2)

    def show_screen(self, data: dict, name: str) -> None:
        self.screen = name
        self.head.setText(wv.screen_title_html(data, name))
        self.details.setHtml(wv.screen_html(data, name))
        rows = wv.action_rows(data["объекты"][name])
        self.table.blockSignals(True)
        self.table.setRowCount(len(rows))
        for r, row in enumerate(rows):
            name_item = QTableWidgetItem(row["имя"])
            name_item.setToolTip(row["подсказка"])
            risk = QTableWidgetItem(row["риск"])
            risk.setBackground(QBrush(QColor(row["цвет"][0])))
            risk.setForeground(QBrush(QColor(row["цвет"][1])))
            risk.setTextAlignment(Qt.AlignmentFlag.AlignCenter)
            if row["можно"]:
                allow = QTableWidgetItem("разрешено" if row["разрешено"] else "не разрешено")
                allow.setFlags(Qt.ItemFlag.ItemIsEnabled | Qt.ItemFlag.ItemIsUserCheckable)
                allow.setCheckState(Qt.CheckState.Checked if row["разрешено"] else Qt.CheckState.Unchecked)
                allow.setData(Qt.ItemDataRole.UserRole, row["имя"])
            else:
                key = next((k for k in SHORT_REASON if row["причина"].startswith(k)), "")
                allow = QTableWidgetItem(SHORT_REASON.get(key, "нельзя"))
                allow.setFlags(Qt.ItemFlag.ItemIsEnabled)
                allow.setForeground(QBrush(QColor("#8a93a3")))
                allow.setToolTip(row["причина"])
            who = QTableWidgetItem(row["кем"])
            who.setForeground(QBrush(QColor("#687385")))
            for c, item in enumerate((name_item, risk, allow, who)):
                if c != 2 or not row["можно"]:
                    item.setFlags(item.flags() & ~Qt.ItemFlag.ItemIsSelectable)
                self.table.setItem(r, c, item)
        self.table.blockSignals(False)

    def set_busy(self, busy: bool) -> None:
        self.table.setEnabled(not busy)

    def _on_item(self, item: QTableWidgetItem) -> None:
        action = item.data(Qt.ItemDataRole.UserRole)
        if item.column() != 2 or not action or not self.screen:
            return
        self.page.module.set_allowed(self.screen, action, item.checkState() == Qt.CheckState.Checked)


class MapPage(QWidget):
    def __init__(self, module: "SystemMapModule") -> None:
        super().__init__()
        self.module = module
        self.data: dict | None = None
        self.web: dict | None = None
        self.web_error = ""
        self.web_diff: dict | None = None
        self.current: str | None = None
        self.web_current: str | None = None
        self.mode = ONEC
        self.setObjectName("appRoot")
        root = QVBoxLayout(self)
        root.setContentsMargins(28, 24, 28, 20)
        root.setSpacing(8)

        head = QHBoxLayout()
        titles = QVBoxLayout()
        title = QLabel("Карта системы")
        title.setStyleSheet("font-size:16pt;font-weight:600;")
        self.info = QLabel("")
        self.info.setObjectName("muted")
        self.info.setWordWrap(True)
        titles.addWidget(title)
        titles.addWidget(self.info)
        head.addLayout(titles, 1)
        self.rebuild = QPushButton("Обновить структуру")
        self.rebuild.setObjectName("secondary")
        self.rebuild.clicked.connect(self._on_main_button)
        head.addWidget(self.rebuild, alignment=Qt.AlignmentFlag.AlignTop)
        root.addLayout(head)

        self.segment = QWidget()
        self.segment.setObjectName("segment")
        seg = QHBoxLayout(self.segment)
        seg.setContentsMargins(0, 0, 0, 0)
        seg.setSpacing(0)
        self.modes = QButtonGroup(self)
        for mode, text in ((ONEC, "1С «Автосервис»"), (WEB, "Сайт")):
            button = QPushButton(text)
            button.setCheckable(True)
            button.setChecked(mode == ONEC)
            button.clicked.connect(lambda _=False, m=mode: self.set_mode(m))
            self.modes.addButton(button)
            seg.addWidget(button)
        seg_row = QHBoxLayout()
        seg_row.addWidget(self.segment)
        seg_row.addStretch(1)
        root.addLayout(seg_row)
        self.segment.setVisible(module.web is not None)

        self.warn = QFrame()
        self.warn.setObjectName("warnBox")
        warn_lay = QHBoxLayout(self.warn)
        warn_lay.setContentsMargins(12, 7, 12, 7)
        self.warn_text = QLabel(WARN_DEFAULT)
        self.warn_text.setWordWrap(True)
        warn_lay.addWidget(self.warn_text)
        self.warn.setVisible(False)
        root.addWidget(self.warn)

        splitter = QSplitter(Qt.Orientation.Horizontal)
        left = QWidget()
        left_layout = QVBoxLayout(left)
        left_layout.setContentsMargins(0, 0, 0, 0)
        self.search = QLineEdit(placeholderText="Поиск: «остатки», «оплата», «Клиенты»…")
        self.tree = QTreeWidget()
        self.tree.setHeaderHidden(True)
        left_layout.addWidget(self.search)
        left_layout.addWidget(self.tree, 1)
        self.card = QTextBrowser()
        self.card.setOpenLinks(False)
        self.card.document().setDocumentMargin(14)
        self.card.anchorClicked.connect(self._on_link)
        self.web_card = WebCard(self)
        self.cards = QStackedWidget()
        self.cards.addWidget(self.card)
        self.cards.addWidget(self.web_card)
        splitter.addWidget(left)
        splitter.addWidget(self.cards)
        splitter.setSizes([280, 600])
        splitter.setStretchFactor(1, 1)
        root.addWidget(splitter, 1)

        self.search.textChanged.connect(self._fill)
        self.tree.currentItemChanged.connect(
            lambda item, _prev: self.show_object(item.data(0, Qt.ItemDataRole.UserRole)) if item else None)

    # ------------------------------------------------------------ режим

    def set_mode(self, mode: str) -> None:
        self.mode = mode
        for button in self.modes.buttons():
            button.setChecked(button.text() == ("Сайт" if mode == WEB else "1С «Автосервис»"))
        web = mode == WEB
        self.rebuild.setText("Разведать сайт" if web else "Обновить структуру")
        self.rebuild.setEnabled(not (self.module.scouting if web else self.module.rebuilding))
        self.warn.setVisible(web)
        self.cards.setCurrentWidget(self.web_card if web else self.card)
        self.search.blockSignals(True)
        self.search.clear()
        self.search.blockSignals(False)
        self.search.setPlaceholderText("Поиск: «заявка», «отзывы», «цены»…" if web
                                       else "Поиск: «остатки», «оплата», «Клиенты»…")
        self._update_info()
        self._fill("")
        self.select(self.web_current if web else self.current)

    def _on_main_button(self) -> None:
        if self.mode == WEB:
            self.module.scout()
        else:
            self.module.rebuild()

    def _update_info(self) -> None:
        if self.mode == WEB:
            if self.web is None:
                self.info.setText(self.web_error or "Карта сайта ещё не построена: войдите в админку в модуле "
                                  "«Браузер» и нажмите «Разведать сайт».")
            else:
                self.info.setText(wv.info_line(self.web, self.web_diff))
            warning = wv.login_warning(self.web) if self.web is not None else ""
            self.warn_text.setText(f"{warning}." if warning else WARN_DEFAULT)
            return
        data = self.data
        if data is None:
            return
        conf = data["конфигурация"]
        described = sum(1 for o in data["объекты"].values() if o.get("описание"))
        self.info.setText(
            f"«{conf['синоним']}» · объектов {len(data['объекты'])} · связей {len(data['связи'])} · "
            f"с описанием {described} · построена {data['построена'].replace('T', ' ')}")

    # ------------------------------------------------------------ данные

    def set_data(self, data: dict | None, error: str = "") -> None:
        self.data = data
        if self.mode != ONEC:
            return
        self.rebuild.setEnabled(True)
        if data is None:
            self.info.setText(error)
            self.tree.clear()
            self.card.setMarkdown("")
            return
        self._update_info()
        self._fill(self.search.text())
        self.select(self.current or next((n for n in data["объекты"] if n.startswith("Документ.")), None))

    def set_web(self, data: dict | None, error: str = "", diff: dict | None = None) -> None:
        if data is not None or error:
            self.web, self.web_error = data, error
        if diff is not None:
            self.web_diff = diff
        if self.mode != WEB:
            return
        self.rebuild.setEnabled(not self.module.scouting)
        self.web_card.set_busy(self.module.scouting)
        self._update_info()
        self._fill(self.search.text())
        if self.web is not None:
            first = next(iter(sorted(self.web["объекты"], key=lambda n: (n.count("/"), n))), None)
            self.select(self.web_current if self.web_current in self.web["объекты"] else first)

    def set_web_busy(self, busy: bool) -> None:
        if self.mode == WEB:
            self.rebuild.setEnabled(not busy)
        self.web_card.set_busy(busy)

    # ------------------------------------------------------------ дерево

    def select(self, name: str | None) -> None:
        """Выделяет объект в дереве (если он виден) и показывает его карточку."""
        if not name:
            return
        for i in range(self.tree.topLevelItemCount()):
            top = self.tree.topLevelItem(i)
            items = [top] + [top.child(j) for j in range(top.childCount())]
            for item in items:
                if item.data(0, Qt.ItemDataRole.UserRole) == name:
                    top.setExpanded(True)
                    self.tree.setCurrentItem(item)
                    return
        self.show_object(name)

    def _fill(self, text: str) -> None:
        self.tree.clear()
        if self.mode == WEB:
            self._fill_web(text)
            return
        if self.data is None:
            return
        objects = self.data["объекты"]
        names = [n for n, _ in sm.search(self.data, text, limit=50)] if text.strip() else list(objects)
        for kind in sm.KINDS:
            members = [n for n in names if n.startswith(kind.prefix + ".")]
            if not members:
                continue
            group = QTreeWidgetItem([f"{kind.title} ({len(members)})"])
            group.setFlags(group.flags() & ~Qt.ItemFlag.ItemIsSelectable)
            self.tree.addTopLevelItem(group)
            for name in members:
                obj = objects[name]
                item = QTreeWidgetItem([obj.get("синоним") or name.split(".", 1)[1]])
                item.setToolTip(0, name)
                item.setData(0, Qt.ItemDataRole.UserRole, name)
                group.addChild(item)
            group.setExpanded(bool(text.strip()) or kind.tag in ("Catalog", "Document", "AccumulationRegister"))

    def _web_item(self, name: str) -> QTreeWidgetItem:
        obj = self.web["объекты"][name]
        writes = [a for a in obj.get("действия", []) if a["вид"] != "чтение"]
        allowed = sum(1 for a in writes if a.get("подтверждено"))
        item = QTreeWidgetItem([obj.get("синоним") or name])
        item.setToolTip(0, name + (f" · разрешено {allowed} из {len(writes)}" if writes else ""))
        item.setData(0, Qt.ItemDataRole.UserRole, name)
        return item

    def _fill_web(self, text: str) -> None:
        if self.web is None:
            return
        for title, members in wv.groups(self.web, text):
            if len(members) == 1:
                self.tree.addTopLevelItem(self._web_item(members[0]))
                continue
            group = QTreeWidgetItem([f"{title} ({len(members)})"])
            group.setFlags(group.flags() & ~Qt.ItemFlag.ItemIsSelectable)
            self.tree.addTopLevelItem(group)
            for name in members:
                group.addChild(self._web_item(name))
            group.setExpanded(True)
        skipped = wv.skipped(self.web)
        if skipped and not text.strip():
            group = QTreeWidgetItem([f"Не открывались при разведке ({len(skipped)})"])
            group.setFlags(group.flags() & ~Qt.ItemFlag.ItemIsSelectable)
            group.setForeground(0, QBrush(QColor("#687385")))
            self.tree.addTopLevelItem(group)
            for link in skipped:
                item = QTreeWidgetItem([link.get("текст") or link["адрес"]])
                item.setToolTip(0, f"{link['адрес']}: {link['причина']}")
                item.setForeground(0, QBrush(QColor("#8a93a3")))
                item.setFlags(Qt.ItemFlag.ItemIsEnabled)
                group.addChild(item)

    def show_object(self, name: str | None) -> None:
        if self.mode == WEB:
            if name and self.web is not None and name in self.web["объекты"]:
                self.web_current = name
                self.web_card.show_screen(self.web, name)
            return
        if not name or self.data is None or name not in self.data["объекты"]:
            return
        self.current = name
        self.card.setMarkdown(sm.object_card(self.data, name, links=True))

    def _on_link(self, url: QUrl) -> None:
        text = url.toString()
        if text.startswith("obj:"):
            self.select(text[4:])


class SystemMapModule(AppModule):
    id = "system_map"
    title = "Карта"
    icon = ""
    slot = Slot.PAGE
    order = 35

    def setup(self, ctx) -> None:
        super().setup(ctx)
        self.page: MapPage | None = None
        self.source = ctx.section("system_map").get("source", "")
        self.web = wv.settings()
        self.rebuilding = False
        self.scouting = False
        self._lock = threading.Lock()
        ctx.bus.subscribe(MAP_LOADED, self._on_loaded)
        ctx.bus.subscribe(WEB_LOADED, self._on_web_loaded)

    def create_widget(self):
        self.page = MapPage(self)
        self._load()
        return self.page

    def _load(self) -> None:
        try:
            self._on_loaded({"data": sm.load_map()})
        except (FileNotFoundError, ValueError) as exc:
            self._on_loaded({"error": str(exc)})
        if self.web is not None:
            try:
                self._on_web_loaded({"data": wv.load(self.web["map"])})
            except (OSError, ValueError) as exc:
                self._on_web_loaded({"error": f"Не удалось прочитать карту сайта: {exc}"})

    def _on_loaded(self, payload: dict) -> None:
        self.rebuilding = False
        if self.page is not None:
            self.page.set_data(payload.get("data"), payload.get("error", ""))

    def _on_web_loaded(self, payload: dict) -> None:
        if payload.get("done"):
            self.scouting = False
        if self.page is not None:
            self.page.set_web(payload.get("data"), payload.get("error", ""), payload.get("diff"))

    # ------------------------------------------------------------ 1С

    def rebuild(self) -> None:
        if not self.source:
            self.ctx.bus.publish(Topics.STATUS, "Не задана папка выгрузки: system_map.source в config.json")
            return
        if self.page is not None:
            self.page.rebuild.setEnabled(False)
        self.rebuilding = True
        self.ctx.bus.publish(Topics.STATUS, "Обновление карты системы…")

        def work() -> None:
            import build_map

            try:
                data = build_map.build(Path(self.source), model=None, log=lambda _m: None)
                self.ctx.bus.publish(MAP_LOADED, {"data": data})
                self.ctx.bus.publish(Topics.STATUS, "Карта системы обновлена")
            except Exception as exc:
                self.ctx.bus.publish(MAP_LOADED, {"error": f"Не удалось обновить карту: {exc}"})

        threading.Thread(target=work, name="map-rebuild", daemon=True).start()

    # ------------------------------------------------------------ сайт

    def scout(self) -> None:
        """Разведка сайта во вкладке встроенного браузера, где человек уже вошёл в систему."""
        if self.web is None or self.scouting:
            return
        self.scouting = True
        if self.page is not None:
            self.page.set_web_busy(True)
        web = self.web
        bus = self.ctx.bus
        bus.publish(Topics.STATUS, "Разведка сайта: разведчик открывает страницы во вкладке «Браузера»…")

        def finish(status: str, payload: dict | None = None) -> None:
            bus.publish(WEB_LOADED, {**(payload or {}), "done": True})
            bus.publish(Topics.STATUS, status)

        def work() -> None:
            import web_cdp

            try:
                page = web_cdp.Page.open(web["base"], web["cdp"])
            except Exception:
                bus.publish(Topics.BROWSER_OPEN, {"url": web["base"], "title": web["title"]})
                finish(f"Нет вкладки с сайтом {web['base']}: она открыта в модуле «Браузер». Войдите в админку "
                       "и нажмите «Разведать сайт» ещё раз")
                return
            try:
                with page:
                    back = page.url()
                    if page.js("!!document.querySelector('input[type=password]')"):
                        finish("Во вкладке сайта открыта форма входа: войдите в админку в модуле «Браузер» "
                               "и нажмите «Разведать сайт» ещё раз")
                        return
                    start = list(dict.fromkeys(["/", urlsplit(back).path or "/"]))
                    with self._lock:
                        previous = wv.load(web["map"])
                    try:
                        data = web_scout.scan(web_scout.CdpBrowser(page), web["base"], start=start,
                                              title=web["title"], previous=previous)
                    finally:
                        try:
                            page.navigate(back)
                        except Exception:
                            pass
                diff = web_scout.compare(previous, data)
                with self._lock:
                    web_scout.save(data, web["map"])
                finish(wv.scan_summary(data, diff), {"data": data, "diff": diff})
            except web_scout.NeedLogin as exc:
                finish(str(exc))
            except Exception as exc:
                finish(f"Разведка сайта не удалась: {exc}")

        threading.Thread(target=work, name="web-scout", daemon=True).start()

    def set_allowed(self, screen: str, action: str, approved: bool) -> None:
        """Отметка человека в карте сайта: разрешить действие агенту или снять разрешение."""
        if self.web is None or self.scouting:
            return
        try:
            with self._lock:
                data = wv.load(self.web["map"])
                if data is None:
                    raise FileNotFoundError("карта сайта не построена")
                act = web_scout.confirm_action(data, screen, action, approved)
                web_scout.save(data, self.web["map"])
            status = f"«{act['имя']}» ({screen}): {'разрешено агенту' if approved else 'разрешение снято'}"
            self._on_web_loaded({"data": data})
        except (OSError, KeyError, ValueError) as exc:
            status = f"Разрешение не изменено: {exc}"
            self._load_web_only()
        self.ctx.bus.publish(Topics.STATUS, status)

    def _load_web_only(self) -> None:
        try:
            self._on_web_loaded({"data": wv.load(self.web["map"])})
        except (OSError, ValueError) as exc:
            self._on_web_loaded({"error": f"Не удалось прочитать карту сайта: {exc}"})

    def commands(self):
        out = [Command("Обновить карту системы", self.rebuild, "карта")]
        if self.web is not None:
            out.append(Command("Разведать сайт (карта сайта)", self._scout_from_palette, "карта сайт веб разведка"))
        return out

    def _scout_from_palette(self) -> None:
        if self.page is not None:
            self.page.set_mode(WEB)
        self.ctx.bus.publish(Topics.SHOW_PAGE, self.id)
        self.scout()


def create_module() -> AppModule:
    return SystemMapModule()
