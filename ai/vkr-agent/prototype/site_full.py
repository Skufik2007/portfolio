"""Полный доступ агента к сайту-папке и резервные копии всей папки.

Полный доступ включает человек в приложении (страница «Системы», поле «полный_доступ» подключения в реестре).
В этом режиме агенту доступны, кроме безопасных действий site_files:
- «прочитать файл целиком» (чтение с fields=["весь файл"]);
- «заменить фрагмент» (точный текст встречается в файле ровно один раз) и «записать файл целиком»;
- «создать файл» и «удалить файл» (объект «папка сайта»); удалённый файл переносится в .history, не стирается.
Скрипты разрешены, но правка со скриптом помечается («скрипт»), проверяющий получает это как риск.

Перед каждой записью (в любом режиме) копируется вся папка сайта в .history/backups/<время>/,
хранятся последние KEEP_BACKUPS копий; «вернуть резервную копию» возвращает папку к любой из них
(текущее состояние перед этим тоже сохраняется копией).
"""

from __future__ import annotations

import json
import re
import shutil
from datetime import datetime
from pathlib import Path

import site_files as sf

FOLDER_OBJECT = "папка сайта"
FULL_EXT = (".html", ".htm", ".css", ".js", ".svg", ".txt", ".json", ".xml")
MAX_FILE = 400_000
MAX_SHOW = 600
KEEP_BACKUPS = 20
BACKUPS = "backups"
SCRIPT = re.compile(r"<script\b|javascript:|\son[a-z]+\s*=", re.I)

REPLACE_ACTION = {"имя": "заменить фрагмент", "вид": "изменение", "риск": "запись", "источник": "код",
                  "подтверждено": True, "как": {"операция": "replace"}}
FRAGMENT_RULE = {
    "текст": "«заменить фрагмент»: {\"найти\": точный текст из файла, \"заменить\": новый текст}; точный текст "
             "даёт поиск site_find (поле «фрагмент») или чтение ['весь файл']; фрагмент встречается в файле ровно "
             "один раз (иначе больше текста вокруг); несколько замен: {\"замены\": [{\"найти\": ..., \"заменить\": "
             "...}]}. Без полного доступа меняется только текст (теги и атрибуты те же, кроме href/src/alt/title; "
             "теги оформления можно добавить, но не убрать), в стилях только значения; новые теги, правила, "
             "скрипты: полный доступ", "источник": "код", "проверено": True}
FULL_ACTIONS_FILE = [
    {"имя": "записать файл целиком", "вид": "изменение", "риск": "запись", "источник": "код", "подтверждено": True,
     "как": {"операция": "overwrite"}, "режим": "полный доступ"},
]
UNDO = {"имя": "откатить последнее изменение", "вид": "изменение", "риск": "запись", "источник": "код",
        "подтверждено": True, "как": {"операция": "undo"}}
FOLDER_ACTIONS = [
    {"имя": "вернуть резервную копию", "вид": "изменение", "риск": "запись", "источник": "код", "подтверждено": True,
     "как": {"операция": "restore"}},
    {"имя": "несколько правок", "вид": "изменение", "риск": "запись", "источник": "код", "подтверждено": True,
     "как": {"операция": "batch"}},
]
BATCH = "несколько правок"
# действия, которые можно собрать в «несколько правок» (по имени: файл, созданный в этой же пачке, ещё не в карте)
BATCH_OPS = {"изменить блоки": "edit", "добавить раздел": "add", "скрыть блоки": "hide", "показать блоки": "show",
             "изменить стили": "css", "назначить переменную элементу": "bind", "заменить фрагмент": "replace",
             "записать файл целиком": "overwrite", "создать файл": "create"}
MAX_BATCH = 12
FULL_FOLDER_ACTIONS = [
    {"имя": "создать файл", "вид": "создание", "риск": "запись", "источник": "код", "подтверждено": True,
     "как": {"операция": "create"}, "режим": "полный доступ"},
    {"имя": "удалить файл", "вид": "удаление", "риск": "запись", "источник": "код", "подтверждено": True,
     "как": {"операция": "delete"}, "режим": "полный доступ"},
    {"имя": "откатить создание или удаление файла", "вид": "изменение", "риск": "запись", "источник": "код",
     "подтверждено": True, "как": {"операция": "undo"}, "режим": "полный доступ"},
]
FULL_RULES = [
    {"текст": "полный доступ включён человеком: фрагментом можно менять разметку, записывать файл целиком, "
              "создавать и удалять файлы; изменения разметки перечисляются в карточке; безопасные действия "
              "(блоки, стили) предпочтительнее, если их достаточно", "источник": "код", "проверено": True},
    {"текст": "перед каждой правкой вся папка сайта копируется в резервную копию; правка со скриптом "
              "(<script>, on...=, javascript:) помечается как риск", "источник": "код", "проверено": True},
]


# ---------------------------------------------------------------- резервные копии

def _backups_dir(folder: Path) -> Path:
    return folder / sf.HISTORY / BACKUPS


def site_files_all(folder: Path) -> list[Path]:
    """Все файлы сайта (кроме скрытых и .history): то, что копируется и возвращается."""
    return sorted(p for p in folder.rglob("*") if p.is_file()
                  and not any(part.startswith(".") for part in p.relative_to(folder).parts))


def backup_folder(folder: Path, reason: str) -> str:
    """Копия всей папки сайта; возвращает имя копии. Старые копии сверх KEEP_BACKUPS удаляются."""
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    dest = _backups_dir(folder) / stamp
    files = []
    for path in site_files_all(folder):
        rel = path.relative_to(folder).as_posix()
        target = dest / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, target)
        files.append(rel)
    dest.mkdir(parents=True, exist_ok=True)
    meta = {"время": datetime.now().strftime("%d.%m.%Y %H:%M:%S"), "причина": reason, "файлы": files}
    (dest / ".meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    for old in sorted(p for p in _backups_dir(folder).iterdir() if p.is_dir())[:-KEEP_BACKUPS]:
        shutil.rmtree(old, ignore_errors=True)
    return stamp


def list_backups(folder: Path) -> list[dict]:
    root = _backups_dir(folder)
    if not root.is_dir():
        return []
    out = []
    for path in sorted((p for p in root.iterdir() if p.is_dir()), reverse=True):
        meta_path = path / ".meta.json"
        meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
        out.append({"копия": path.name, "время": meta.get("время", ""), "причина": meta.get("причина", ""),
                    "файлов": len(meta.get("файлы", []))})
    return out


def _find_backup(folder: Path, name: str) -> Path:
    items = list_backups(folder)
    if not items:
        raise sf.SiteError("Резервных копий ещё нет")
    if name in ("", "последняя", None):
        name = items[0]["копия"]
    path = _backups_dir(folder) / str(name)
    if not re.fullmatch(r"\d{8}-\d{6}-\d{6}", str(name)) or not path.is_dir():
        raise sf.SiteError(f"Нет резервной копии «{name}»; есть: "
                           + "; ".join(f"{b['копия']} ({b['время']}, {b['причина']})" for b in items[:8]))
    return path


def plan_restore(folder: Path, values: dict) -> dict:
    """Что изменится при возврате копии: файлы будут заменены, добавлены или убраны."""
    path = _find_backup(folder, values.get("копия", ""))
    saved = {p.relative_to(path).as_posix(): p for p in path.rglob("*") if p.is_file() and p.name != ".meta.json"}
    now = {p.relative_to(folder).as_posix(): p for p in site_files_all(folder)}
    changed = [r for r in saved if r in now and saved[r].read_bytes() != now[r].read_bytes()]
    added = [r for r in saved if r not in now]
    removed = [r for r in now if r not in saved]
    meta = json.loads((path / ".meta.json").read_text(encoding="utf-8")) if (path / ".meta.json").exists() else {}
    report = ([{"блок": r, "было": "текущая версия", "стало": "версия из копии"} for r in changed]
              + [{"блок": r, "было": "нет файла", "стало": "вернётся из копии"} for r in added]
              + [{"блок": r, "было": "есть", "стало": "будет убран (сохранится в копии перед возвратом)"} for r in removed])
    return {"копия": path.name, "время": meta.get("время", ""), "причина": meta.get("причина", ""),
            "изменения": report, "без_изменений": not report}


def restore(folder: Path, values: dict) -> dict:
    plan = plan_restore(folder, values)
    if plan["без_изменений"]:
        return {"выполнено": True, "изменения": [], "замечание": "папка уже совпадает с копией"}
    source = _backups_dir(folder) / plan["копия"]
    before = backup_folder(folder, f"перед возвратом копии {plan['копия']}")
    for path in site_files_all(folder):
        rel = path.relative_to(folder).as_posix()
        if not (source / rel).is_file():
            path.unlink()
    for path in source.rglob("*"):
        if path.is_file() and path.name != ".meta.json":
            target = folder / path.relative_to(source)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, target)
    _log(folder, {"файл": FOLDER_OBJECT, "действие": "возврат копии", "копия_папки": plan["копия"],
                  "копия_до_возврата": before, "изменения": plan["изменения"]})
    return {"выполнено": True, "возвращена_копия": plan["копия"], "время_копии": plan["время"],
            "изменения": plan["изменения"], "копия_до_возврата": before}


def _log(folder: Path, entry: dict) -> dict:
    log = sf._log(folder)
    record = {"время": datetime.now().strftime("%d.%m.%Y %H:%M:%S"), **entry}
    log.append(record)
    sf._history_dir(folder).mkdir(parents=True, exist_ok=True)
    (sf._history_dir(folder) / "log.json").write_text(json.dumps(log, ensure_ascii=False, indent=1), encoding="utf-8")
    return record


# ---------------------------------------------------------------- правки полного доступа

def _short(text: str) -> str:
    return text if len(text) <= MAX_SHOW else text[:MAX_SHOW] + f"… (ещё {len(text) - MAX_SHOW} знаков)"


def _check_new_text(rel: str, text: str) -> None:
    if len(text.encode("utf-8")) > MAX_FILE:
        raise sf.SiteError(f"{rel}: файл больше {MAX_FILE // 1000} КБ")
    if "\x00" in text:
        raise sf.SiteError(f"{rel}: двоичные данные не записываются")


def _new_path(folder: Path, name: str) -> tuple[str, Path]:
    rel = str(name or "").strip().replace("\\", "/").lstrip("/")
    if not rel or not re.fullmatch(r"[\w.\-/]+", rel) or ".." in rel.split("/"):
        raise sf.SiteError(f"Имя файла «{name}»: латиница, цифры, точка, дефис, подчёркивание, папки через /")
    path = (folder / rel).resolve()
    root = folder.resolve()
    if root not in path.parents or any(p.startswith(".") for p in path.relative_to(root).parts):
        raise sf.SiteError(f"Файл {rel} вне папки сайта")
    if path.suffix.lower() not in FULL_EXT:
        raise sf.SiteError(f"{rel}: можно только {', '.join(FULL_EXT)}")
    return rel, path


def _script(text: str, rel: str) -> bool:
    return rel.lower().endswith(".js") or bool(SCRIPT.search(text))


def _similar(source: str, find: str, limit: int = 3) -> list[str]:
    """Похожие места файла: строки, ближе всего к первой непустой строке фрагмента."""
    import difflib
    from docs_scout import mask_pd

    probe = next((x.strip() for x in find.splitlines() if x.strip()), find.strip())
    lines = [x.strip() for x in source.splitlines() if x.strip()]
    near = difflib.get_close_matches(probe, lines, n=limit, cutoff=0.4)
    if not near:  # фрагмент длиннее строки или в другой разметке: ищем по видимому тексту
        words = re.sub(r"<[^>]+>", " ", probe).split()
        key = " ".join(words[:4])
        near = [x for x in lines if key and key in " ".join(re.sub(r"<[^>]+>", " ", x).split())][:limit]
    return [mask_pd(_short(x), strict=False) for x in near]


def plan_text(rel: str, source: str, op: str, values: dict) -> tuple[str, list[dict]]:
    """Новый текст файла и «было -> стало» для «заменить фрагмент» и «записать файл целиком»."""
    if op == "overwrite":
        text = values.get("содержимое")
        if not isinstance(text, str):
            raise sf.SiteError("Для «записать файл целиком» нужно {\"содержимое\": \"…новый текст файла…\"}")
        _check_new_text(rel, text)
        return text, [{"блок": f"{rel} целиком", "было": _short(source), "стало": _short(text),
                       **({"скрипт": True} if _script(text, rel) and not _script(source, rel) or rel.endswith(".js")
                          else {})}]
    pairs = values.get("замены") or ([{"найти": values.get("найти"), "заменить": values.get("заменить")}]
                                     if "найти" in values else [])
    if not pairs:
        raise sf.SiteError("Для «заменить фрагмент» нужно {\"найти\": точный текст, \"заменить\": новый текст}")
    text, report = source, []
    for i, pair in enumerate(pairs, 1):
        find, repl = pair.get("найти"), pair.get("заменить")
        if not isinstance(find, str) or not find or not isinstance(repl, str):
            raise sf.SiteError(f"Замена {i}: нужны строки «найти» (непустая) и «заменить»")
        count = text.count(find)
        if count == 0:
            near = _similar(text, find)
            raise sf.SiteError(f"Замена {i}: фрагмент не найден в {rel} (текст должен совпадать точно, с "
                               "пробелами, переносами и тегами)" + (f"; похожие места: {' | '.join(near)}" if near
                                                                    else "; найдите место через site_find"))
        if count > 1:
            raise sf.SiteError(f"Замена {i}: фрагмент встречается в {rel} несколько раз ({count}); возьмите больше текста вокруг")
        text = text.replace(find, repl, 1)
        report.append({"блок": f"{rel}: фрагмент {i}", "было": _short(find), "стало": _short(repl),
                       **({"скрипт": True} if _script(repl, rel) else {})})
    _check_new_text(rel, text)
    return text, report


def read_whole(folder: Path, rel: str) -> dict:
    path = sf._safe_path(folder, rel)
    if path.suffix.lower() not in FULL_EXT:
        raise sf.SiteError(f"{rel}: файл не текстовый")
    text = path.read_text(encoding="utf-8")
    from docs_scout import mask_pd
    return {"файл": rel, "знаков": len(text), "текст": mask_pd(text, strict=False),
            "замечание": "телефоны и e-mail скрыты: для замены фрагмента берите текст без них"}


def batch_steps(values: dict) -> list[dict]:
    """Шаги «несколько правок»: [{"объект": файл или "папка сайта", "действие": имя, "значения": {...}}]."""
    steps = values.get("правки")
    if not isinstance(steps, list) or not steps:
        raise sf.SiteError("Для «несколько правок» нужно {\"правки\": [{\"объект\": \"index.html\", \"действие\": "
                           "\"изменить блоки\", \"значения\": {...}}, ...]}")
    if len(steps) > MAX_BATCH:
        files = {str(s.get("объект")) for s in steps if isinstance(s, dict)}
        raise sf.SiteError(
            f"Не больше {MAX_BATCH} правок за раз, прислано {len(steps)}. Не повторяйте тот же вызов: "
            + (f"объедините правки одного файла в одну (файлов всего {len(files)}: «изменить блоки» принимает "
               "несколько блоков, «заменить фрагмент» принимает {\"замены\": [...]})"
               if len(files) <= MAX_BATCH else "")
            + (" или " if len(files) <= MAX_BATCH else "")
            + f"отправьте первые {MAX_BATCH} правок, а остальные {len(steps) - MAX_BATCH} отдельным вызовом "
              "после выполнения")
    out = []
    for i, step in enumerate(steps, 1):
        if not isinstance(step, dict):
            raise sf.SiteError(f"Правка {i}: нужен объект {{\"объект\", \"действие\", \"значения\"}}")
        name = str(step.get("действие", "")).strip()
        if name not in BATCH_OPS:
            raise sf.SiteError(f"Правка {i}: «{name}» нельзя собрать в «несколько правок»; можно: "
                               + ", ".join(BATCH_OPS) + ". Откат, удаление и возврат копии делаются отдельно")
        values_i = step.get("значения") or {}
        if not isinstance(values_i, dict):
            raise sf.SiteError(f"Правка {i}: «значения» должны быть объектом")
        out.append({"объект": str(step.get("объект", "")).strip(), "действие": name, "операция": BATCH_OPS[name],
                    "значения": values_i})
    return out


def _snapshot(folder: Path) -> dict[str, bytes]:
    return {p.relative_to(folder).as_posix(): p.read_bytes() for p in site_files_all(folder)}


def batch(folder: Path, values: dict, dry_run: bool, preview: bool, full: bool) -> dict:
    """«Несколько правок»: шаги выполняются по очереди на временной копии папки (следующий видит результат
    предыдущего), при ошибке любого шага не меняется ничего. Человек подтверждает всё одной карточкой;
    при записи одна резервная копия всей папки, затем изменённые файлы переносятся в папку сайта."""
    import tempfile

    steps = batch_steps(values)
    before = _snapshot(folder)
    with tempfile.TemporaryDirectory(prefix="site_batch_") as tmp_name:
        tmp = Path(tmp_name)
        for rel, data in before.items():
            (tmp / rel).parent.mkdir(parents=True, exist_ok=True)
            (tmp / rel).write_bytes(data)
        report: list[dict] = []
        for i, step in enumerate(steps, 1):
            obj = FOLDER_OBJECT if step["операция"] == "create" else step["объект"]
            result = sf.perform(tmp, obj, step["операция"], step["значения"], full=full, links=False)
            if "ошибка" in result:
                raise sf.SiteError(f"Правка {i} ({step['объект'] or FOLDER_OBJECT}, «{step['действие']}»): "
                                   f"{result['ошибка']}; ничего не изменено")
            rel = result.get("файл") or step["объект"]
            for change in result.get("изменения") or []:
                if isinstance(change, dict):
                    name = str(change.get("блок") or change.get("переменная") or "")
                    report.append({**change, "блок": name if name.startswith(rel) else f"{rel}: {name}"})
        after = _snapshot(tmp)
    changed = [r for r in after if r in before and after[r] != before[r]]
    added = [r for r in after if r not in before]
    files = changed + added
    import site_verify
    broken = []
    for rel in files:  # ссылки между файлами: после всех шагов (ссылка может вести на файл из следующего шага)
        if rel.lower().endswith((".html", ".htm", ".css")):
            old = before.get(rel, b"").decode("utf-8", "replace")
            new = after[rel].decode("utf-8", "replace")
            broken += [f"{rel}: ссылка на {r}, а такого файла нет"
                       for r in site_verify.broken_refs(rel, old, new, lambda r: r in after)]
    if broken:
        raise sf.SiteError("Правки не прошли проверку: " + "; ".join(broken) + "; ничего не изменено")
    if not files:
        return {"проверка": "пройдена", "файл": FOLDER_OBJECT, "изменения": [], "без_изменений": True} if dry_run \
            else {"выполнено": True, "файл": FOLDER_OBJECT, "изменения": [], "замечание": "значения уже такие"}
    pages = [r for r in files if r.lower().endswith((".html", ".htm"))]
    main = next((s["объект"] for s in steps if s["объект"] in pages), None) or (pages or files)[0]
    if dry_run:
        if preview:
            text = lambda r: after[r].decode("utf-8", "replace")  # noqa: E731
            sf.write_draft(folder, main, text(main), {"действие": BATCH, "изменения": report, "файлы": files},
                           {r: text(r) for r in files if r != main})
        return {"проверка": "пройдена", "файл": FOLDER_OBJECT, "файлы": files, "изменения": report,
                **({"предпросмотр": "черновик показан во вкладке сайта"} if preview else {})}
    backup = backup_folder(folder, f"перед несколькими правками: {', '.join(files)}")
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    copies = {}
    for rel in changed:  # копии прежних версий: для «Как было» в просмотре
        copy = sf._history_dir(folder) / stamp / rel
        copy.parent.mkdir(parents=True, exist_ok=True)
        copy.write_bytes(before[rel])
        copies[rel] = copy.relative_to(folder).as_posix()
    for rel in files:
        target = folder / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp_file = target.with_name(f".{target.name}.tmp")
        tmp_file.write_bytes(after[rel])
        tmp_file.replace(target)
    _log(folder, {"файл": FOLDER_OBJECT, "действие": BATCH, "страница": main, "файлы": files, "новые": added,
                  "копии": copies, "изменения": report, "резервная_копия": backup})
    return {"выполнено": True, "файл": FOLDER_OBJECT, "файлы": files, "изменения": report, "резервная_копия": backup,
            "откат": f"все эти правки отменяются вместе: «вернуть резервную копию» {{\"копия\": \"{backup}\"}}"}


def batch_after(folder: Path, rel: str) -> dict | None:
    """Последние «несколько правок», затронувшие файл rel позже его отдельных правок (откат файла по одному
    тогда вернул бы его не туда)."""
    for record in reversed(sf._log(folder)):
        if record.get("файл") == rel and record.get("действие") != BATCH:
            return None
        if record.get("действие") == BATCH and rel in (record.get("файлы") or []):
            return record
    return None


def folder_op(folder: Path, op: str, values: dict, dry_run: bool, preview: bool, full: bool,
              links: bool = True) -> dict:
    """Действия объекта «папка сайта»: создать, удалить, откатить их, вернуть резервную копию, несколько правок."""
    if op == "batch":
        return batch(folder, values, dry_run, preview, full)
    if op == "restore":
        if dry_run:
            return {"проверка": "пройдена", "файл": FOLDER_OBJECT, **plan_restore(folder, values)}
        return restore(folder, values)
    if not full:
        raise sf.SiteError("Это действие доступно только в режиме полного доступа (включает человек в «Системах»)")
    if op == "create":
        rel, path = _new_path(folder, values.get("файл", ""))
        if path.exists():
            raise sf.SiteError(f"Файл {rel} уже есть: меняйте его действиями файла")
        text = values.get("содержимое", "")
        if not isinstance(text, str):
            raise sf.SiteError("«содержимое» нового файла: текст")
        _check_new_text(rel, text)
        report = [{"блок": rel, "было": "нет файла", "стало": _short(text) or "(пустой файл)",
                   **({"скрипт": True} if _script(text, rel) else {})}]
        import site_verify
        verdict = site_verify.check(folder, rel, None, text, "структура", full, links=links)
        if not verdict.ok:
            raise sf.SiteError("Новый файл не прошёл проверку: " + "; ".join(verdict.errors))
        report = site_verify.with_notes(report, verdict, rel)
        if dry_run:
            if preview:
                sf.write_draft(folder, rel, text, {"действие": "создание файла", "изменения": report})
            return {"проверка": "пройдена", "файл": rel, "изменения": report,
                    **({"предпросмотр": "черновик показан во вкладке сайта"} if preview else {})}
        backup = backup_folder(folder, f"перед созданием {rel}")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8", newline="")
        _log(folder, {"файл": rel, "действие": "создание файла", "изменения": report, "резервная_копия": backup})
        return {"выполнено": True, "файл": rel, "изменения": report, "резервная_копия": backup}
    if op == "delete":
        rel = str(values.get("файл", "")).strip()
        path = sf._safe_path(folder, rel)
        report = [{"блок": rel, "было": "есть", "стало": "удалён (копия в .history)"}]
        if dry_run:
            return {"проверка": "пройдена", "файл": rel, "изменения": report}
        backup = backup_folder(folder, f"перед удалением {rel}")
        keep = sf._history_dir(folder) / datetime.now().strftime("%Y%m%d-%H%M%S-%f") / rel
        keep.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(path), str(keep))
        _log(folder, {"файл": rel, "действие": "удаление файла", "копия": keep.relative_to(folder).as_posix(),
                      "изменения": report, "резервная_копия": backup})
        return {"выполнено": True, "файл": rel, "изменения": report, "резервная_копия": backup}
    if op == "undo":
        last = next((r for r in reversed(sf._log(folder)) if r.get("действие") in ("создание файла", "удаление файла")
                     and not r.get("откачено")), None)
        if last is None:
            raise sf.SiteError("Нет созданных или удалённых файлов, которые можно откатить")
        rel = last["файл"]
        if last["действие"] == "создание файла":
            report = [{"блок": rel, "было": "есть", "стало": "убран (копия в .history)"}]
        else:
            report = [{"блок": rel, "было": "нет файла", "стало": "возвращён"}]
        if dry_run:
            return {"проверка": "пройдена", "файл": rel, "изменения": report}
        backup = backup_folder(folder, f"перед откатом ({last['действие']} {rel})")
        if last["действие"] == "создание файла":
            path = folder / rel
            if path.is_file():
                keep = sf._history_dir(folder) / datetime.now().strftime("%Y%m%d-%H%M%S-%f") / rel
                keep.parent.mkdir(parents=True, exist_ok=True)
                shutil.move(str(path), str(keep))
        else:
            target = folder / rel
            if target.exists():
                raise sf.SiteError(f"Файл {rel} уже снова есть: откат не нужен")
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(folder / last["копия"], target)
        log = sf._log(folder)
        for r in log:
            if r is not None and r.get("время") == last["время"] and r.get("файл") == rel \
                    and r.get("действие") == last["действие"]:
                r["откачено"] = True
        (sf._history_dir(folder) / "log.json").write_text(json.dumps(log, ensure_ascii=False, indent=1),
                                                          encoding="utf-8")
        _log(folder, {"файл": rel, "действие": "откат", "откат_изменения_от": last["время"], "изменения": report,
                      "резервная_копия": backup})
        return {"выполнено": True, "файл": rel, "изменения": report}
    raise sf.SiteError(f"Операция {op} для папки не поддерживается")


def folder_object(folder: Path, full: bool) -> dict:
    files = [p.relative_to(folder).as_posix() for p in site_files_all(folder)]
    backups = list_backups(folder)
    return {"имя": FOLDER_OBJECT, "вид": "папка сайта", "синоним": "все файлы сайта, резервные копии",
            "состояние": "черновик",
            "поля": [{"имя": f, "синоним": "файл сайта", "тип": Path(f).suffix.lstrip(".") or "файл",
                      "обязательный": False, "пд": False, "только_чтение": True} for f in files],
            "действия": [dict(a) for a in FOLDER_ACTIONS + (FULL_FOLDER_ACTIONS if full else [])],
            "правила": [{"текст": "«вернуть резервную копию»: {\"копия\": имя из списка или \"последняя\"}; перед "
                                  "возвратом текущее состояние тоже сохраняется копией", "источник": "код",
                         "проверено": True},
                        {"текст": "«несколько правок»: когда задача требует больше одного действия (несколько файлов "
                                  "или действий), собери их в один вызов, человек подтвердит всё одной карточкой: "
                                  "{\"правки\": [{\"объект\": \"index.html\", \"действие\": \"изменить блоки\", "
                                  "\"значения\": {...}}, {\"объект\": \"папка сайта\", \"действие\": \"создать файл\", "
                                  "\"значения\": {\"файл\": \"price.html\", \"содержимое\": \"…\"}}]}; правки идут по "
                                  "порядку, следующая видит результат предыдущей; можно: " + ", ".join(BATCH_OPS)
                                  + f" (не больше {MAX_BATCH}); при ошибке любой правки не меняется ничего; "
                                  "отменяются вместе возвратом резервной копии из ответа",
                         "источник": "код", "проверено": True},
                        {"текст": "резервные копии: " + ("; ".join(f"{b['копия']} ({b['время']}, {b['причина']})"
                                                                    for b in backups[:10]) or "пока нет"),
                         "источник": "код", "проверено": True}]
                       + ([{"текст": "«создать файл»: {\"файл\": \"about.html\", \"содержимое\": \"…\"}, расширения "
                                     + ", ".join(FULL_EXT) + "; «удалить файл»: {\"файл\": \"old.html\"} (файл "
                                     "переносится в .history)", "источник": "код", "проверено": True}] if full else []),
            "описание": {"назначение": f"Папка сайта: файлов {len(files)}, резервных копий {len(backups)}"
                                       + (" · полный доступ включён" if full else "")},
            "хеш": ""}


def text_object(rel: str) -> dict:
    """Файл, которого нет среди страниц и стилей (скрипт, svg, txt): виден только в полном доступе."""
    return {"имя": rel, "вид": "файл сайта", "синоним": f"файл {rel}", "состояние": "черновик", "поля": [],
            "действия": [dict(a) for a in FULL_ACTIONS_FILE] + [dict(UNDO)], "правила": list(FULL_RULES),
            "описание": {"назначение": f"Файл {rel}: читать целиком и менять как текст (полный доступ)"}, "хеш": ""}
