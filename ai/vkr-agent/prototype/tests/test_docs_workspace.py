"""Вкладка «Документы»: рабочая папка без Qt (docs_workspace) и общий кэш карты (docs_scout.MapCache)."""

import hashlib
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import docs_scout as ds  # noqa: E402
import docs_workspace as dw  # noqa: E402
import make_docs_demo  # noqa: E402

PRICE = "Прайс поставщика АвтоДеталь.xlsx/Прайс"
CLIENTS = "Клиенты для обзвона.xlsx/Обзвон"
ACT = "Шаблон акта выполненных работ.docx"


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class WorkspaceTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.folder = make_docs_demo.make(self.root / "docs")
        self.ws = dw.Workspace(self.folder, self.root / "docs_map.json")
        self.before = {p.name: digest(p) for p in self.folder.iterdir() if p.is_file()}

    def tearDown(self):
        self._tmp.cleanup()

    def test_files_lists_sources_with_map_objects(self):
        files = {f.rel: f for f in self.ws.files()}
        self.assertIn("Прайс поставщика АвтоДеталь.xlsx", files)
        price = files["Прайс поставщика АвтоДеталь.xlsx"]
        self.assertEqual(price.kind, "excel")
        self.assertFalse(price.result)
        self.assertIn(PRICE, price.objects)
        self.assertEqual(files[ACT].kind, "word")

    def test_sheet_hides_pd_by_default(self):
        obj = self.ws.map()["объекты"][CLIENTS]
        hidden = self.ws.sheet(obj)
        col = hidden["столбцы"].index("Телефон")
        self.assertIn("Телефон", hidden["пд"])
        self.assertTrue(all(r[col] == dw.HIDDEN for r in hidden["строки"]))
        shown = self.ws.sheet(obj, show_pd=True)
        self.assertTrue(all(str(r[col]).startswith("8-900") for r in shown["строки"]))
        self.assertEqual(hidden["всего"], len(hidden["строки"]))

    def test_sheet_values_and_formula_note(self):
        sheet = self.ws.sheet(self.ws.map()["объекты"][PRICE])
        self.assertEqual(sheet["столбцы"][0], "Артикул")
        self.assertIn("FLT-AIR-MANN", [r[0] for r in sheet["строки"]])
        self.assertIn("примечание", sheet)  # столбец «Сумма за 10 шт» с формулой

    def test_document_text(self):
        doc = self.ws.document(self.ws.map()["объекты"][ACT])
        self.assertTrue(doc["абзацы"])
        self.assertTrue(doc["таблицы"])

    def test_fill_template_by_human_allows_pd_and_keeps_source(self):
        obj = dict(self.ws.map()["объекты"][ACT])
        names = [f["имя"] for f in obj["поля"]]
        values = {n: "x" for n in names}
        values["Таблица 1"] = [{"наименование": "Развал-схождение", "количество": "1", "цена": "3000",
                                "сумма": "3000"}]
        # поле с ПД: агенту запрещено, человеку во вкладке можно
        obj["поля"] = obj["поля"] + [{"имя": "телефон", "пд": True}]
        with self.assertRaises(ds.DocsError):
            ds.fill_template(self.folder, obj, {**values, "телефон": "8-900"}, dry_run=True)
        ds.fill_template(self.folder, obj, {**values, "телефон": "8-900"}, dry_run=True, allow_pd=True)
        result = self.ws.fill_template(ACT, values)
        out = self.folder / result["создан_файл"]
        self.assertTrue(out.exists())
        self.assertEqual(out.parent.name, ds.RESULTS)
        self.assertEqual({p.name: digest(p) for p in self.folder.iterdir() if p.is_file()}, self.before)
        # файл результата виден в списке и разбирается на лету
        entry = next(f for f in self.ws.files() if f.rel == result["создан_файл"])
        self.assertTrue(entry.result)
        self.assertTrue(self.ws.objects_of(entry.rel))

    def test_add_files_copies_without_overwrite(self):
        src = self.root / "incoming"
        src.mkdir()
        same = src / "Прайс поставщика АвтоДеталь.xlsx"
        same.write_bytes((self.folder / "Прайс поставщика АвтоДеталь.xlsx").read_bytes())
        (src / "заметка.txt").write_text("x", encoding="utf-8")
        added, skipped = self.ws.add_files([same, src / "заметка.txt"])
        self.assertEqual(added, ["Прайс поставщика АвтоДеталь (2).xlsx"])
        self.assertEqual(skipped, ["заметка.txt"])
        self.assertEqual(digest(self.folder / "Прайс поставщика АвтоДеталь.xlsx"),
                         self.before["Прайс поставщика АвтоДеталь.xlsx"])
        self.assertIn("Прайс поставщика АвтоДеталь (2).xlsx/Прайс", self.ws.map()["объекты"])  # карта пересобрана

    def test_path_outside_folder_refused(self):
        with self.assertRaises(ValueError):
            self.ws.path("../docs_map.json")


class MapCacheTest(unittest.TestCase):
    def test_cache_reuses_map_until_files_change(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = make_docs_demo.make(Path(tmp) / "docs")
            cache = ds.MapCache(folder, Path(tmp) / "map.json")
            first = cache.get()
            self.assertIs(cache.get(), first)
            (folder / "Регламент приёмки автомобиля.docx").unlink()
            second = cache.get()
            self.assertIsNot(second, first)
            self.assertEqual(cache.last_changes["удалённые"], ["Регламент приёмки автомобиля.docx"])
            self.assertFalse(list(Path(tmp).glob("*.tmp")))


if __name__ == "__main__":
    unittest.main()
