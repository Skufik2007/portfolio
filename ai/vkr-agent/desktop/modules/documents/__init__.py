"""Документы: файлы Excel и Word рабочей папки без 1С.

Для предприятий, которые ведут учёт в таблицах и документах: список файлов и листов, просмотр таблиц
и текста, структура из карты разведчика (столбцы, ключ, ПД, поля шаблона), открытие в Excel или Word,
добавление файлов в папку, заполнение шаблона Word вручную и вопрос ассистенту по выбранному файлу.
Работа идёт локально через prototype/docs_workspace.py; исходные файлы не меняются, результаты
сохраняются новыми файлами в подпапку «Результаты». Список обновляется сам при изменении папки
(например, когда агент создал акт или выгрузку).
"""

import html
import os
import sys
from datetime import datetime
from pathlib import Path

from PySide6.QtCore import QFileSystemWatcher, Qt, QTimer
from PySide6.QtWidgets import (
    QAbstractItemView, QCheckBox, QDialog, QDialogButtonBox, QFileDialog, QFormLayout, QHBoxLayout,
    QHeaderView, QLabel, QLineEdit, QMessageBox, QPushButton, QScrollArea, QSplitter, QTableWidget,
    QTableWidgetItem, QTabWidget, QTextBrowser, QTreeWidget, QTreeWidgetItem, QVBoxLayout, QWidget,
)

from desktop.core.agent import PROTOTYPE_DIR
from desktop.core.events import Topics
from desktop.core.flow import FlowLayout
from desktop.core.module import AppModule, Command, Slot

if str(PROTOTYPE_DIR) not in sys.path:
    sys.path.insert(0, str(PROTOTYPE_DIR))
import docs_scout  # noqa: E402
import docs_workspace as dw  # noqa: E402
import map_format  # noqa: E402

ROLE = Qt.ItemDataRole.UserRole  # (путь файла, имя объекта или None)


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


def _size(n: int) -> str:
    return f"{n / 1024:.0f} КБ" if n >= 1024 else f"{n} Б"


class _Cell(QTableWidgetItem):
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


class FillDialog(QDialog):
    """Форма заполнения шаблона Word: поля шаблона и строки его таблиц."""

    def __init__(self, obj: dict, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.obj = obj
        self.setWindowTitle(f"Заполнить шаблон: {obj.get('синоним') or obj['имя']}")
        self.resize(640, 560)
        root = QVBoxLayout(self)
        note = QLabel("Будет создан новый файл в папке «Результаты», шаблон не изменится. "
                      "Данные остаются на этом компьютере.")
        note.setObjectName("muted")
        note.setWordWrap(True)
        root.addWidget(note)

        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        body = QWidget()
        lay = QVBoxLayout(body)
        form = QFormLayout()
        self.inputs: dict[str, QLineEdit] = {}
        for f in obj.get("поля", []):
            edit = QLineEdit()
            label = f["имя"] + (" (ПД)" if f.get("пд") else "")
            form.addRow(label, edit)
            self.inputs[f["имя"]] = edit
        lay.addLayout(form)

        self.tables: dict[str, QTableWidget] = {}
        for t in obj.get("таблицы", []):
            if not t.get("поля"):
                continue
            names = [f["имя"] for f in t["поля"]]
            lay.addWidget(QLabel(f"<b>{html.escape(t['имя'])}</b> {html.escape(t.get('синоним', ''))}"))
            table = QTableWidget(1, len(names))
            table.setHorizontalHeaderLabels(names)
            table.horizontalHeader().setSectionResizeMode(QHeaderView.ResizeMode.Stretch)
            table.setMinimumHeight(150)
            lay.addWidget(table)
            buttons = QHBoxLayout()
            add = QPushButton("Добавить строку")
            add.setObjectName("secondary")
            add.clicked.connect(lambda _=False, tb=table: tb.insertRow(tb.rowCount()))
            remove = QPushButton("Удалить строку")
            remove.setObjectName("secondary")
            remove.clicked.connect(lambda _=False, tb=table: tb.removeRow(
                tb.currentRow() if tb.currentRow() >= 0 else tb.rowCount() - 1) if tb.rowCount() else None)
            buttons.addWidget(add)
            buttons.addWidget(remove)
            buttons.addStretch(1)
            lay.addLayout(buttons)
            self.tables[t["имя"]] = table
        lay.addStretch(1)
        scroll.setWidget(body)
        root.addWidget(scroll, 1)

        self.error = QLabel("")
        self.error.setWordWrap(True)
        self.error.setStyleSheet("color:#d64545;")
        root.addWidget(self.error)
        box = QDialogButtonBox(QDialogButtonBox.StandardButton.Ok | QDialogButtonBox.StandardButton.Cancel)
        box.button(QDialogButtonBox.StandardButton.Ok).setText("Создать документ")
        box.button(QDialogButtonBox.StandardButton.Cancel).setText("Отмена")
        box.accepted.connect(self.accept)
        box.rejected.connect(self.reject)
        root.addWidget(box)

    def values(self) -> dict:
        out: dict = {name: edit.text().strip() for name, edit in self.inputs.items()}
        for name, table in self.tables.items():
            heads = [table.horizontalHeaderItem(c).text() for c in range(table.columnCount())]
            lines = []
            for r in range(table.rowCount()):
                line = {h: (table.item(r, c).text().strip() if table.item(r, c) else "") for c, h in enumerate(heads)}
                if any(line.values()):
                    lines.append(line)
            out[name] = lines
        return out


class DocumentsPage(QWidget):
    def __init__(self, module: "DocumentsModule") -> None:
        super().__init__()
        self.module = module
        self.ws = module.ws
        self.rel: str | None = None
        self.obj_name: str | None = None
        self.obj: dict | None = None
        self.setObjectName("appRoot")
        root = QVBoxLayout(self)
        root.setContentsMargins(28, 24, 28, 20)
        root.setSpacing(8)

        head = QHBoxLayout()
        titles = QVBoxLayout()
        title = QLabel("Документы")
        title.setStyleSheet("font-size:16pt;font-weight:600;")
        self.info = QLabel("")
        self.info.setObjectName("muted")
        self.info.setWordWrap(True)
        titles.addWidget(title)
        titles.addWidget(self.info)
        head.addLayout(titles, 1)
        for text, slot in (("Добавить файлы…", self.add_files), ("Открыть папку", self.open_folder),
                           ("Обновить", self.refresh)):
            button = QPushButton(text)
            button.setObjectName("secondary")
            button.clicked.connect(slot)
            head.addWidget(button, alignment=Qt.AlignmentFlag.AlignTop)
        root.addLayout(head)

        splitter = QSplitter(Qt.Orientation.Horizontal)
        left = QWidget()
        left_layout = QVBoxLayout(left)
        left_layout.setContentsMargins(0, 0, 0, 0)
        self.search = QLineEdit(placeholderText="Поиск файла или листа…")
        self.tree = QTreeWidget()
        self.tree.setHeaderHidden(True)
        left_layout.addWidget(self.search)
        left_layout.addWidget(self.tree, 1)
        left.setMinimumWidth(240)
        splitter.addWidget(left)

        right = QWidget()
        rl = QVBoxLayout(right)
        rl.setContentsMargins(8, 0, 0, 0)
        self.file_title = QLabel("Выберите файл слева")
        self.file_title.setStyleSheet("font-size:12pt;font-weight:600;")
        self.file_title.setWordWrap(True)
        self.file_info = QLabel("")
        self.file_info.setObjectName("muted")
        self.file_info.setWordWrap(True)
        rl.addWidget(self.file_title)
        rl.addWidget(self.file_info)

        # кнопки переносятся на вторую строку на узком мониторе, а не растягивают окно шире экрана
        actions_box = QWidget()
        actions = FlowLayout(actions_box)
        self.open_button = QPushButton("Открыть")
        self.open_button.setObjectName("primary")
        self.open_button.clicked.connect(self.open_file)
        self.fill_button = QPushButton("Заполнить шаблон…")
        self.fill_button.setObjectName("secondary")
        self.fill_button.clicked.connect(self.fill_template)
        self.ask_button = QPushButton("Спросить ассистента")
        self.ask_button.setObjectName("secondary")
        self.ask_button.clicked.connect(self.ask_assistant)
        self.show_pd = QCheckBox("Показать персональные данные")
        self.show_pd.setToolTip("Только на этом компьютере. Ассистенту и моделям персональные данные не передаются.")
        self.show_pd.toggled.connect(lambda _on: self.show_selected())
        for w in (self.open_button, self.fill_button, self.ask_button, self.show_pd):
            actions.addWidget(w)
        rl.addWidget(actions_box)

        self.tabs = QTabWidget()
        data_tab = QWidget()
        dl = QVBoxLayout(data_tab)
        dl.setContentsMargins(0, 6, 0, 0)
        self.filter = QLineEdit(placeholderText="Отбор строк: любой текст из строки…")
        self.filter.textChanged.connect(self._apply_filter)
        self.table = QTableWidget()
        self.table.setEditTriggers(QAbstractItemView.EditTrigger.NoEditTriggers)
        self.table.setSortingEnabled(True)
        self.table.verticalHeader().setVisible(False)
        self.text = QTextBrowser()
        self.text.document().setDocumentMargin(14)
        self.note = QLabel("")
        self.note.setObjectName("muted")
        self.note.setWordWrap(True)
        dl.addWidget(self.filter)
        dl.addWidget(self.table, 1)
        dl.addWidget(self.text, 1)
        dl.addWidget(self.note)
        self.card = QTextBrowser()
        self.card.document().setDocumentMargin(14)
        self.tabs.addTab(data_tab, "Содержимое")
        self.tabs.addTab(self.card, "Структура")
        rl.addWidget(self.tabs, 1)
        splitter.addWidget(right)
        splitter.setSizes([300, 700])
        splitter.setStretchFactor(1, 1)
        root.addWidget(splitter, 1)

        self.search.textChanged.connect(lambda _t: self.refresh())
        self.tree.currentItemChanged.connect(lambda item, _prev: self._on_pick(item))
        self._set_empty()

    # --- список файлов ---
    def refresh(self) -> None:
        keep = (self.rel, self.obj_name)
        try:
            files = self.ws.files()
        except Exception as exc:  # папки нет или файл занят: показываем причину, а не падаем
            self.info.setText(f"Не удалось прочитать рабочую папку: {exc}")
            self.tree.clear()
            return
        data = self.ws.map()
        sources = [f for f in files if not f.result]
        results = [f for f in files if f.result]
        errors = data.get("ошибки_чтения") or {}
        self.info.setText(f"Папка {self.ws.folder} · файлов {len(sources)} · результатов {len(results)}"
                          + (f" · не прочитано {len(errors)}" if errors else ""))
        query = self.search.text().strip().lower()
        self.tree.blockSignals(True)
        self.tree.clear()
        groups = (("Таблицы Excel", [f for f in sources if f.kind == "excel"]),
                  ("Документы Word", [f for f in sources if f.kind == "word"]),
                  ("Результаты", sorted(results, key=lambda f: f.modified, reverse=True)))
        current = None
        for title, members in groups:
            group = QTreeWidgetItem([title])
            group.setFlags(group.flags() & ~Qt.ItemFlag.ItemIsSelectable)
            shown = 0
            for f in members:
                objs = data["объекты"]
                sheets = [n for n in f.objects if objs[n].get("вид") == "лист"]
                names = [Path(f.rel).name] + [objs[n].get("лист", "") for n in sheets]
                if query and not any(query in n.lower() for n in names):
                    continue
                item = QTreeWidgetItem([Path(f.rel).name])
                item.setToolTip(0, f"{f.rel}\n{_size(f.size)}, изменён {f.modified:%d.%m.%Y %H:%M}"
                                + (f"\nНе прочитан: {errors[f.rel]}" if f.rel in errors else ""))
                item.setData(0, ROLE, (f.rel, f.objects[0] if len(f.objects) == 1 else None))
                for n in sheets if len(sheets) > 1 else []:
                    child = QTreeWidgetItem([f"лист «{objs[n]['лист']}»"])
                    child.setData(0, ROLE, (f.rel, n))
                    item.addChild(child)
                    if keep == (f.rel, n):
                        current = child
                group.addChild(item)
                shown += 1
                if keep[0] == f.rel and current is None:
                    current = item
            group.setText(0, f"{title} ({shown})")
            self.tree.addTopLevelItem(group)
            group.setExpanded(True)
        for i in range(self.tree.topLevelItemCount()):
            g = self.tree.topLevelItem(i)
            for j in range(g.childCount()):
                g.child(j).setExpanded(True)
        self.tree.blockSignals(False)
        if current is not None:
            self.tree.setCurrentItem(current)
        else:
            self._set_empty()

    def select_file(self, rel: str) -> None:
        self.rel, self.obj_name = rel, None
        self.refresh()

    def _on_pick(self, item: QTreeWidgetItem | None) -> None:
        data = item.data(0, ROLE) if item else None
        if not data:
            return
        self.rel, self.obj_name = data
        self.show_selected()

    # --- просмотр ---
    def _set_empty(self) -> None:
        self.rel = self.obj_name = None
        self.obj = None
        self.file_title.setText("Выберите файл слева")
        self.file_info.setText("Таблицы Excel и документы Word рабочей папки. Исходные файлы не меняются: "
                               "заполненные шаблоны и выгрузки сохраняются в «Результаты».")
        for w in (self.open_button, self.fill_button, self.ask_button):
            w.setEnabled(False)
        self.table.clear()
        self.table.setRowCount(0)
        self.table.setColumnCount(0)
        self.text.clear()
        self.card.clear()
        self.note.setText("")
        self.filter.setVisible(False)
        self.text.setVisible(False)

    def show_selected(self) -> None:
        if not self.rel:
            return
        try:
            objects = self.ws.objects_of(self.rel)
        except Exception as exc:
            self.file_title.setText(Path(self.rel).name)
            self.file_info.setText(f"Не удалось прочитать файл: {exc}")
            return
        if not objects:
            return
        name = self.obj_name if self.obj_name in objects else next(iter(objects))
        self.obj_name, self.obj = name, objects[name]
        obj = self.obj
        path = self.ws.path(self.rel)
        is_result = docs_scout.RESULTS in Path(self.rel).parts
        self.file_title.setText(Path(self.rel).name + (f" · лист «{obj['лист']}»" if obj.get("лист") else ""))
        state = "результат" if is_result else f"в карте ({obj.get('состояние', '')})"
        self.file_info.setText(f"{obj.get('вид', '')} · {state} · {_size(path.stat().st_size)} · "
                               f"изменён {self._mtime(path)}")
        self.open_button.setEnabled(True)
        self.open_button.setText("Открыть в Excel" if path.suffix.lower() in docs_scout.EXCEL else "Открыть в Word")
        can_fill = not is_result and any(a["имя"] == "заполнить шаблон" for a in obj.get("действия", []))
        self.fill_button.setEnabled(can_fill)
        self.fill_button.setVisible(obj.get("вид") == "шаблон Word" or can_fill)
        self.ask_button.setEnabled(True)
        data = {"объекты": objects, "связи": []}
        self.card.setMarkdown(map_format.object_card(data, name))
        try:
            if obj.get("вид") == "лист":
                self._show_sheet(obj)
            else:
                self._show_document(obj)
        except Exception as exc:
            self.note.setText(f"Не удалось показать содержимое: {exc}")

    @staticmethod
    def _mtime(path: Path) -> str:
        return datetime.fromtimestamp(path.stat().st_mtime).strftime("%d.%m.%Y %H:%M")

    def _show_sheet(self, obj: dict) -> None:
        self.text.setVisible(False)
        self.table.setVisible(True)
        self.filter.setVisible(True)
        sheet = self.ws.sheet(obj, show_pd=self.show_pd.isChecked())
        self.table.setSortingEnabled(False)
        self.table.clear()
        self.table.setColumnCount(len(sheet["столбцы"]))
        self.table.setRowCount(len(sheet["строки"]))
        heads = [c + (" 🔒" if c in sheet["пд"] else "") for c in sheet["столбцы"]]
        self.table.setHorizontalHeaderLabels(heads)
        for r, line in enumerate(sheet["строки"]):
            for c, value in enumerate(line):
                self.table.setItem(r, c, _Cell(value))
        self.table.setSortingEnabled(True)
        self.table.resizeColumnsToContents()
        for c in range(self.table.columnCount()):
            self.table.setColumnWidth(c, min(self.table.columnWidth(c) + 12, 320))
        notes = [f"Строк: {sheet['всего']}" + (f", показано {len(sheet['строки'])}"
                                                if len(sheet["строки"]) < sheet["всего"] else "")]
        if obj.get("ключ"):
            notes.append(f"ключевой столбец «{obj['ключ']}»")
        if sheet["пд"] and not self.show_pd.isChecked():
            notes.append("столбцы с 🔒 содержат персональные данные и скрыты")
        if sheet.get("примечание"):
            notes.append(sheet["примечание"])
        if not sheet["столбцы"]:
            notes = [(obj.get("описание") or {}).get("назначение", "На листе нет таблицы.")]
        self.note.setText("; ".join(notes))
        self._apply_filter(self.filter.text())

    def _show_document(self, obj: dict) -> None:
        self.table.setVisible(False)
        self.filter.setVisible(False)
        self.text.setVisible(True)
        doc = self.ws.document(obj, show_pd=self.show_pd.isChecked())
        parts = []
        for heading, text in doc["абзацы"]:
            safe = html.escape(text)
            parts.append(f"<h3>{safe}</h3>" if heading else f"<p>{safe}</p>")
        for n, rows in enumerate(doc["таблицы"], start=1):
            parts.append(f"<p><b>Таблица {n}</b></p><table border='1' cellspacing='0' cellpadding='4'>")
            for i, row in enumerate(rows):
                tag = "th" if i == 0 else "td"
                parts.append("<tr>" + "".join(f"<{tag}>{html.escape(c)}</{tag}>" for c in row) + "</tr>")
            parts.append("</table>")
        self.text.setHtml("".join(parts) or "<p>Документ пуст.</p>")
        fields = [f["имя"] for f in obj.get("поля", [])]
        note = f"Поля шаблона: {', '.join(fields)}." if fields else ""
        if not self.show_pd.isChecked():
            note += (" " if note else "") + "Телефоны, e-mail, ИНН, паспорт и VIN в тексте скрыты."
        self.note.setText(note)

    def _apply_filter(self, text: str) -> None:
        q = text.strip().lower()
        for r in range(self.table.rowCount()):
            row_text = " ".join(self.table.item(r, c).text().lower() for c in range(self.table.columnCount())
                                if self.table.item(r, c))
            self.table.setRowHidden(r, bool(q) and q not in row_text)

    # --- действия ---
    def open_file(self) -> None:
        if self.rel:
            os.startfile(self.ws.path(self.rel))  # noqa: S606 - файл из рабочей папки, открывает программа Windows

    def open_folder(self) -> None:
        os.startfile(self.ws.folder)  # noqa: S606

    def add_files(self) -> None:
        paths, _ = QFileDialog.getOpenFileNames(self, "Добавить файлы в рабочую папку", "",
                                                "Excel и Word (*.xlsx *.xlsm *.docx)")
        if not paths:
            return
        added, skipped = self.ws.add_files([Path(p) for p in paths])
        msg = f"Добавлено файлов: {len(added)}" + (f", пропущено: {', '.join(skipped)}" if skipped else "")
        self.module.ctx.bus.publish(Topics.STATUS, msg)
        self.rel, self.obj_name = (added[0], None) if added else (self.rel, self.obj_name)
        self.refresh()

    def ask_assistant(self) -> None:
        if not self.obj:
            return
        name = Path(self.rel).name
        sheet = f", лист «{self.obj['лист']}»" if self.obj.get("лист") else ""
        self.module.ctx.bus.publish(Topics.CHAT_DRAFT, f"По файлу «{name}»{sheet}: ")

    def fill_template(self) -> None:
        if not self.obj or self.obj_name is None:
            return
        dialog = FillDialog(self.obj, self)
        while dialog.exec() == QDialog.DialogCode.Accepted:
            values = dialog.values()
            try:
                self.ws.fill_template(self.obj_name, values, dry_run=True)
                result = self.ws.fill_template(self.obj_name, values)
            except docs_scout.DocsError as exc:
                dialog.error.setText(str(exc))
                continue
            created = result["создан_файл"]
            self.module.ctx.bus.publish(Topics.STATUS, f"Создан файл: {created}")
            self.select_file(created)
            if QMessageBox.question(self, "Документ создан", f"Создан файл:\n{created}\n\nОткрыть его в Word?"
                                    ) == QMessageBox.StandardButton.Yes:
                os.startfile(self.ws.path(created))  # noqa: S606
            return


class DocumentsModule(AppModule):
    id = "documents"
    title = "Документы"
    icon = ""
    slot = Slot.PAGE
    order = 32

    def setup(self, ctx) -> None:
        super().setup(ctx)
        self.page: DocumentsPage | None = None
        self.ws = dw.Workspace()
        self.watcher = QFileSystemWatcher()
        self._debounce = QTimer()
        self._debounce.setSingleShot(True)
        self._debounce.setInterval(600)
        self._debounce.timeout.connect(self._on_folder_changed)
        self.watcher.directoryChanged.connect(lambda _p: self._debounce.start())

    def create_widget(self):
        self.page = DocumentsPage(self)
        self._watch()
        self.page.refresh()
        first = next((f for f in self._safe_files() if not f.result), None)
        if first is not None:
            self.page.select_file(first.rel)
        return self.page

    def _safe_files(self) -> list:
        try:
            return self.ws.files()
        except Exception:
            return []

    def _watch(self) -> None:
        dirs = [str(p) for p in (self.ws.folder, self.ws.results) if p.is_dir()]
        known = set(self.watcher.directories())
        new = [d for d in dirs if d not in known]
        if new:
            self.watcher.addPaths(new)

    def _on_folder_changed(self) -> None:
        self._watch()  # папка «Результаты» могла появиться
        if self.page is not None:
            self.page.refresh()

    def commands(self):
        def show() -> None:
            self.ctx.bus.publish(Topics.SHOW_PAGE, self.id)

        def add() -> None:
            show()
            if self.page is not None:
                self.page.add_files()

        return [Command("Документы: добавить файлы в рабочую папку", add, "документы"),
                Command("Документы: открыть рабочую папку", lambda: os.startfile(self.ws.folder), "документы")]


def create_module() -> AppModule:
    return DocumentsModule()
