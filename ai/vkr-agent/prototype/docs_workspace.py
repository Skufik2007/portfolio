"""Рабочая папка документов для вкладки «Документы» приложения (без Qt).

Человек работает с файлами Excel и Word так же, как агент, но без моделей: список файлов и листов,
просмотр таблиц и текста, карточка структуры из той же карты (docs_scout), добавление файлов в папку,
заполнение шаблона Word вручную. Данные не покидают компьютер, поэтому персональные данные можно
показать по явному выбору пользователя; по умолчанию они скрыты, как в ответах агенту.
Исходные файлы не меняются: заполненный шаблон сохраняется новым файлом в подпапку «Результаты».
"""

import os
import shutil
from dataclasses import dataclass, field
from datetime import date, datetime, time
from pathlib import Path
from typing import Any

import docx
import openpyxl
from openpyxl.utils import column_index_from_string

import connections
import docs_scout

HERE = Path(__file__).resolve().parent
HIDDEN = "••••"  # значение столбца с персональными данными, когда они скрыты


def default_paths() -> tuple[Path, Path]:
    """Рабочая папка и файл карты из реестра подключений (или переменных DOCS_FOLDER, DOCS_MAP)."""
    conn = connections.get("docs") or {}
    folder = Path(os.environ.get("DOCS_FOLDER") or HERE / (conn.get("папка") or "data/docs")).resolve()
    map_path = Path(os.environ.get("DOCS_MAP") or HERE / (conn.get("карта") or "data/docs_map.json"))
    return folder, map_path


def display(value: Any) -> Any:
    """Значение ячейки для показа человеку: даты как ДД.ММ.ГГГГ, целые без «.0»."""
    if isinstance(value, datetime):
        return value.strftime("%d.%m.%Y" if value.time() == time() else "%d.%m.%Y %H:%M")
    if isinstance(value, date):
        return value.strftime("%d.%m.%Y")
    if isinstance(value, time):
        return value.strftime("%H:%M")
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return value


@dataclass
class FileEntry:
    rel: str  # путь относительно рабочей папки
    kind: str  # "excel" или "word"
    result: bool  # файл из подпапки «Результаты»
    size: int
    modified: datetime
    objects: list[str] = field(default_factory=list)  # объекты карты (листы или документ)


class Workspace:
    def __init__(self, folder: Path | None = None, map_path: Path | None = None) -> None:
        default_folder, default_map = default_paths()
        self.folder = Path(folder or default_folder).resolve()
        self.map_path = Path(map_path or default_map)
        self.cache = docs_scout.MapCache(self.folder, self.map_path)

    @property
    def results(self) -> Path:
        return self.folder / docs_scout.RESULTS

    def map(self) -> dict:
        return self.cache.get()

    def path(self, rel: str) -> Path:
        """Путь файла внутри рабочей папки; выход за её пределы запрещён."""
        p = (self.folder / rel).resolve()
        if self.folder != p and self.folder not in p.parents:
            raise ValueError(f"Файл вне рабочей папки: {rel}")
        return p

    def files(self) -> list[FileEntry]:
        by_file: dict[str, list[str]] = {}
        for name, obj in self.map()["объекты"].items():
            by_file.setdefault(obj["файл"], []).append(name)
        out = []
        for p in sorted(self.folder.rglob("*")):
            ext = p.suffix.lower()
            if not p.is_file() or p.name.startswith("~$") or ext not in docs_scout.EXCEL + docs_scout.WORD:
                continue
            rel = p.relative_to(self.folder).as_posix()
            st = p.stat()
            out.append(FileEntry(rel, "excel" if ext in docs_scout.EXCEL else "word",
                                 docs_scout.RESULTS in Path(rel).parts, st.st_size,
                                 datetime.fromtimestamp(st.st_mtime), by_file.get(rel, [])))
        return out

    def objects_of(self, rel: str) -> dict[str, dict]:
        """Объекты файла: из карты для исходных файлов, разбором на лету для файлов «Результатов»."""
        found = {n: o for n, o in self.map()["объекты"].items() if o["файл"] == rel}
        if found:
            return found
        path = self.path(rel)
        scan = docs_scout.scan_xlsx if path.suffix.lower() in docs_scout.EXCEL else docs_scout.scan_docx
        return {o["имя"]: o for o in scan(path, rel)}

    def sheet(self, obj: dict, show_pd: bool = False, limit: int = 2000) -> dict:
        """Таблица листа для просмотра: столбцы, строки (списки значений), столбцы с ПД, всего строк."""
        fields = obj.get("поля") or []
        if not fields:
            return {"столбцы": [], "строки": [], "пд": [], "всего": 0}
        wb = openpyxl.load_workbook(self.path(obj["файл"]), data_only=True, read_only=True)
        try:
            cols = [{"имя": f["имя"], "столбец": column_index_from_string(f["столбец"])} for f in fields]
            rows = docs_scout.sheet_rows(wb[obj["лист"]], obj, cols)
        finally:
            wb.close()
        pd = [f["имя"] for f in fields if f.get("пд")]
        out = []
        for r in rows[:limit]:
            line = []
            for f in fields:
                value = display(r.get(f["имя"]))
                if not show_pd and value not in (None, ""):
                    if f["имя"] in pd:
                        value = HIDDEN
                    elif isinstance(value, str):
                        value = docs_scout.mask_pd(value, strict=False)
                line.append(value)
            out.append(line)
        result = {"столбцы": [f["имя"] for f in fields], "строки": out, "пд": pd, "всего": len(rows)}
        if any("формула" in f.get("тип", "") for f in fields):
            result["примечание"] = ("Формулы показаны значениями, сохранёнными в Excel; пусто, если файл "
                                    "не сохранялся в Excel после изменения.")
        return result

    def document(self, obj: dict, show_pd: bool = False) -> dict:
        """Текст документа Word для просмотра: абзацы (заголовок или нет) и таблицы."""
        document = docx.Document(self.path(obj["файл"]))
        mask = (lambda s: s) if show_pd else docs_scout.mask_pd
        paragraphs = [(p.style.name.startswith(("Heading", "Заголовок", "Title")), mask(p.text.strip()))
                      for p in document.paragraphs if p.text.strip()]
        tables = [[[mask(c.text.strip()) for c in row.cells] for row in t.rows] for t in document.tables]
        return {"абзацы": paragraphs, "таблицы": tables}

    def add_files(self, paths: list[Path]) -> tuple[list[str], list[str]]:
        """Копирует файлы в рабочую папку (исходники не трогаются). Возвращает (добавленные, пропущенные)."""
        added, skipped = [], []
        for src in map(Path, paths):
            if not src.is_file() or src.suffix.lower() not in docs_scout.EXCEL + docs_scout.WORD:
                skipped.append(src.name)
                continue
            target = self.folder / src.name
            n = 1
            while target.exists():
                n += 1
                target = self.folder / f"{src.stem} ({n}){src.suffix}"
            shutil.copy2(src, target)
            added.append(target.name)
        return added, skipped

    def fill_template(self, name: str, values: dict, dry_run: bool = False) -> dict:
        """Заполнение шаблона человеком: новый файл в «Результатах», шаблон не меняется."""
        obj = self.map()["объекты"][name]
        return docs_scout.fill_template(self.folder, obj, values, dry_run=dry_run, allow_pd=True)
