"""Правка документов Word агентом по номерам блоков (план_правка_word.md)."""

import hashlib
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

import docx  # noqa: E402

import docs_scout  # noqa: E402
import docs_word as dw  # noqa: E402

DOC = "Регламент.docx"


def make_doc(path: Path) -> None:
    d = docx.Document()
    d.add_heading("Регламент приёмки", level=1)            # p-1
    p = d.add_paragraph()                                 # p-2: жирное начало
    p.add_run("Важно: ").bold = True
    p.add_run("машину принимает мастер смены.")
    d.add_paragraph("Часы работы: Вс 10:00–18:00.")       # p-3
    d.add_paragraph("Звонить по номеру +7 (487) 200-00-00.")  # p-4: ПД
    d.add_paragraph("Проверить уровень масла", style="List Bullet")  # p-5
    t = d.add_table(rows=3, cols=2)
    for r, (a, b) in enumerate([("Шаг", "Срок"), ("Осмотр", "10 мин"), ("Акт", "5 мин")]):
        t.cell(r, 0).text, t.cell(r, 1).text = a, b
    d.add_paragraph("Конец.")                             # p-6
    d.save(path)


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class WordEditCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.folder = Path(self.tmp.name)
        make_doc(self.folder / DOC)
        self.hash = sha(self.folder / DOC)
        self.obj = docs_scout.scan_docx(self.folder / DOC, DOC)[0]

    def tearDown(self):
        self.tmp.cleanup()

    def edit(self, *edits, **extra):
        return dw.edit_document(self.folder, self.obj, {"правки": list(edits), **extra})

    def result(self, done) -> docx.Document:
        self.assertEqual(sha(self.folder / DOC), self.hash, "исходный файл изменился")
        return docx.Document(self.folder / done["создан_файл"])

    def texts(self, document):
        return [p.text for p in document.paragraphs]


class BlocksTest(WordEditCase):
    def test_action_in_map(self):
        names = [a["имя"] for a in self.obj["действия"]]
        self.assertEqual(names, ["прочитать текст", "изменить документ"])
        self.assertEqual(self.obj["вид"], "документ Word")

    def test_read_blocks(self):
        read = docs_scout.read_document(self.folder, self.obj)
        blocks = {b["блок"]: b for b in read["блоки"]}
        self.assertEqual(blocks["p-1"]["вид"], "заголовок")
        self.assertEqual(blocks["p-5"]["вид"], "пункт списка")
        self.assertEqual(blocks["p-2"]["текст"], "Важно: машину принимает мастер смены.")
        self.assertNotIn("200-00-00", blocks["p-4"]["текст"])
        self.assertEqual(read["таблицы_по_ячейкам"][0]["строки"][1]["t-1:r2c1"], "Осмотр")
        self.assertIn("текст", read)
        self.assertIn("таблицы", read)


class EditTest(WordEditCase):
    def test_replace_fragment_keeps_runs(self):
        done = self.edit({"заменить": "10:00–18:00", "на": "10:00–17:00"})
        d = self.result(done)
        self.assertEqual(d.paragraphs[2].text, "Часы работы: Вс 10:00–17:00.")
        self.assertIn("1 раз", done["изменения"][0]["блок"])

    def test_set_paragraph_keeps_first_run_format(self):
        d = self.result(self.edit({"блок": "p-2", "текст": "Машину принимает старший мастер."}))
        self.assertEqual(d.paragraphs[1].text, "Машину принимает старший мастер.")
        self.assertTrue(d.paragraphs[1].runs[0].bold)

    def test_cell(self):
        d = self.result(self.edit({"блок": "t-1:r2c2", "текст": "15 мин"}))
        self.assertEqual(d.tables[0].cell(1, 1).text, "15 мин")
        self.assertEqual(d.tables[0].cell(1, 0).text, "Осмотр")

    def test_insert_copies_style(self):
        d = self.result(self.edit({"после": "p-5", "текст": "Проверить давление в шинах"}))
        self.assertEqual(d.paragraphs[5].text, "Проверить давление в шинах")
        self.assertEqual(d.paragraphs[5].style.name, d.paragraphs[4].style.name)
        self.assertEqual(len(d.paragraphs), 7)

    def test_delete(self):
        d = self.result(self.edit({"удалить": "p-3"}))
        self.assertNotIn("Часы работы: Вс 10:00–18:00.", self.texts(d))
        self.assertEqual(len(d.paragraphs), 5)

    def test_table_row(self):
        d = self.result(self.edit({"таблица": "t-1", "строка": ["Мойка", "20 мин"]}))
        self.assertEqual([c.text for c in d.tables[0].rows[-1].cells], ["Мойка", "20 мин"])
        self.assertEqual(len(d.tables[0].rows), 4)

    def test_numbers_refer_to_original(self):
        """Удаление p-1 не сдвигает номер p-3 в той же пачке."""
        d = self.result(self.edit({"удалить": "p-1"}, {"блок": "p-3", "текст": "Часы: ежедневно."}))
        self.assertEqual(d.paragraphs[1].text, "Часы: ежедневно.")

    def test_dry_run(self):
        done = self.edit({"блок": "p-3", "текст": "Новые часы."}, {"удалить": "p-4"})
        self.assertIn("создан_файл", done)
        plan = dw.edit_document(self.folder, self.obj, {"правки": [{"блок": "p-6", "текст": "Итог."}]}, dry_run=True)
        self.assertEqual(plan["изменения"], [{"блок": "p-6", "было": "Конец.", "стало": "Итог."}])
        self.assertEqual(len(list((self.folder / docs_scout.RESULTS).iterdir())), 1)  # проверка файл не создала
        removed = next(c for c in done["изменения"] if c["блок"] == "p-4")
        self.assertNotIn("200-00-00", removed["было"])  # ПД в ответе скрыты

    def test_from_result_chains(self):
        self.edit({"блок": "p-3", "текст": "Часы: ежедневно."})
        d = self.result(self.edit({"блок": "p-6", "текст": "Итог."}, из_результата=True))
        self.assertIn("Часы: ежедневно.", self.texts(d))
        self.assertIn("Итог.", self.texts(d))

    def test_errors(self):
        cases = [
            ({"блок": "p-99", "текст": "x"}, "нет абзаца"),
            ({"заменить": "нет такого текста", "на": "x"}, "не найден"),
            ({"блок": "p-4", "текст": "Звоните нам"}, "скрытые данные"),
            ({"блок": "p-3", "текст": "Телефон +7 (487) 111-11-11"}, "персональные данные"),
            ({"блок": "p-3", "текст": "[телефон скрыт]"}, "маска"),
            ({"таблица": "t-1", "строка": ["одно"]}, "2 значений"),
            ({"что-то": 1}, "неизвестная правка"),
        ]
        for edit, text in cases:
            with self.subTest(edit=edit), self.assertRaises(dw.WordError) as err:
                self.edit(edit)
            self.assertIn(text, str(err.exception))
        with self.assertRaises(dw.WordError):
            self.edit({"блок": "p-3", "текст": "x"}, из_результата=True)  # результатов ещё нет
        self.assertEqual(sha(self.folder / DOC), self.hash)

    def test_replace_next_to_pd_allowed(self):
        d = self.result(self.edit({"заменить": "Звонить по номеру", "на": "Звоните по номеру"}))
        self.assertEqual(d.paragraphs[3].text, "Звоните по номеру +7 (487) 200-00-00.")


class RealFilesTest(unittest.TestCase):
    """Документы рабочей папки: правка во временной копии открывается и не трогает остальной текст."""

    def test_real_documents(self):
        source = HERE / "data" / "docs"
        for path in sorted(source.glob("*.docx")):
            with self.subTest(file=path.name), tempfile.TemporaryDirectory() as tmp:
                folder = Path(tmp)
                shutil.copy2(path, folder / path.name)
                obj = docs_scout.scan_docx(folder / path.name, path.name)[0]
                blocks = docs_scout.read_document(folder, obj)["блоки"]
                target = next(b for b in blocks if "скрыт]" not in b["текст"])
                before = [p.text for p in docx.Document(folder / path.name).paragraphs]
                done = dw.edit_document(folder, obj, {"правки": [{"блок": target["блок"], "текст": "ПРОВЕРКА"}]})
                after = [p.text for p in docx.Document(folder / done["создан_файл"]).paragraphs]
                n = int(target["блок"][2:]) - 1
                self.assertEqual(after[n], "ПРОВЕРКА")
                self.assertEqual(after[:n] + after[n + 1:], before[:n] + before[n + 1:])


if __name__ == "__main__":
    unittest.main()
