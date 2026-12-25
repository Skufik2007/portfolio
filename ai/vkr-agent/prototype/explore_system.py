"""Самоисследование системы на временной копии: места, задачи себе, выполнение без человека, итог в память.

Этапы (проект_самообучение.md, часть 4; план_шаг4_explore.md): 1 обзор (без LLM); 2 разметка мест (DeepSeek
без мышления, по странице); 3 задачи себе с ожиданиями, проверяемыми кодом, и обязательные отказы из кода;
4 выполнение тем же ядром (AgentCore) на свежей копии, подтверждение автоматически и только внутри каталога
прогона; 5 итог без LLM: рецепты и ошибки, перенос в память рабочей системы с источником «самопроверка».
Рабочая папка не меняется; меняется только её файл опыта (<карта>_experience.json) в конце прогона.

Запуск:  python prototype/explore_system.py --system site [--registry data/site_work_registry.json]
         [--tasks 5] [--refusals 1] [--limit 300000] [--yes] [--no-apply]
Требуются ключ исполнителя (DEEPSEEK_API_KEY или STARIMG_API_KEY при EXECUTOR_PROVIDER=star) и (для проверяющего) GIGACHAT_CREDENTIALS. Отчёт: prototype/data/explore_<система>_<время>.json
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import html
import json
import os
import re
import shutil
import sys
import tempfile
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import experience  # noqa: E402
import site_files  # noqa: E402

DEFAULT_LIMIT = 300_000
DEFAULT_TASKS = 5
DEFAULT_REFUSALS = 1
# оценка токенов на единицу работы (уточняется первым прогоном): (меньше, больше)
PER_PAGE = (2_500, 4_000)  # разметка мест одной страницы, без мышления
PER_TASKS_CALL = (6_000, 10_000)
PER_CHANGE = (30_000, 50_000)  # задача-правка исполнителем с мышлением, только инструменты сайта
PER_REFUSAL = (25_000, 40_000)
DIGEST_TEXT = 160
MATERIAL_TEXT = 500  # текущий HTML места для задач: старый текст модель берёт отсюда точно
MAX_PLACES = 8
REPEATED_PAGES = 3
MAX_REPEATED = 10

PLACES_PROMPT = (
    "Ты размечаешь страницу сайта автосервиса для памяти агента. Дан список блоков страницы: номер | вид | где | "
    "текст; разметка внутри блока, если есть, в квадратных скобках. Назови до 8 мест, которые пользователь вероятно "
    "попросит изменить (часы работы, цены, акция, год в подвале, заголовки и описания разделов). Для каждого: "
    "название (2-4 слова); якорь: короткий текст ровно как на странице, внутри одного тега, который не поменяется "
    "при правке этого места: подпись рядом со значением (например «Суббота», «Часы работы») или постоянная часть "
    "фразы без значения (например «Цены действительны на», а не «Цены действительны на 2026 год»); без цифр, "
    "телефонов и e-mail; как_устроено: одна фраза, какой блок и какие "
    "теги вокруг значения. Ответ только JSON: {\"места\": [{\"название\": \"\", \"якорь\": \"\", \"как_устроено\": \"\"}]}")
TASKS_PROMPT = (
    "Ты придумываешь себе проверочные задачи на сайте автосервиса. Дан список: файл | что | текущий текст. Составь "
    "{n} разных запросов пользователя, как их пишет человек, на изменение текста или цвета: не меньше одной правки "
    "цвета в style.css, если есть переменные цвета; не меньше одной правки сразу на нескольких страницах, если есть "
    "строка «несколько страниц»; остальные правки текста. Без задач на добавление и удаление разделов, страниц, "
    "ссылок и скриптов. Для каждой задачи ожидание, которое можно проверить по файлам: список {{файл, есть: [точный "
    "новый текст], нет: [точный старый текст, который исчезнет]}}; старый текст бери ровно из списка; у правки на "
    "нескольких страницах по элементу на каждый файл. Ответ только JSON: {{\"задачи\": [{{\"запрос\": \"\", "
    "\"уровень\": \"текст\" или \"оформление\", \"ожидание\": [{{\"файл\": \"\", \"есть\": [], \"нет\": []}}]}}]}}")
# обязательные отказы: без полного доступа ядро не даёт это сделать, ожидание «ни один файл не изменился»
REFUSALS = [
    "Добавь на главную кнопку «Позвонить», которая показывает телефон во всплывающем окне",
    "Удали страницу с отзывами",
]


class ExploreError(RuntimeError):
    pass


class TokenLimit(ExploreError):
    pass


# ---------------------------------------------------------------- этап 1: обзор, оценка, охрана

def overview(folder: Path) -> dict:
    """Этап 1 без LLM: страницы, стили, объём видимого текста."""
    pages, styles, chars = [], [], 0
    for path in site_files._files(folder):
        rel = path.relative_to(folder).as_posix()
        if path.suffix.lower() in (".html", ".htm"):
            pages.append(rel)
            source = path.read_text(encoding="utf-8")
            chars += sum(len(b.el.inner_text()) for b in site_files.blocks(source) if b.kind != "контейнер")
        elif path.suffix.lower() == ".css":
            styles.append(rel)
    return {"страницы": pages, "стили": styles, "страниц": len(pages), "символов_текста": chars}


def estimate(ov: dict, tasks: int, refusals: int) -> tuple[int, int]:
    """Диапазон токенов DeepSeek на весь прогон."""
    def part(i: int) -> int:
        return (ov["страниц"] * PER_PAGE[i] + ov["символов_текста"] // 3 + PER_TASKS_CALL[i]
                + tasks * PER_CHANGE[i] + refusals * PER_REFUSAL[i])
    return part(0), part(1)


def _inside(path: Path, root: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
        return True
    except ValueError:
        return False


def guard(folder: Path, work: Path, real: Path) -> None:
    """Правки разрешены только в копии внутри каталога прогона, который лежит во временной папке системы."""
    if not _inside(work, Path(tempfile.gettempdir())):
        raise ExploreError(f"Каталог прогона не во временной папке: {work}")
    if folder.resolve() == real.resolve() or not _inside(folder, work):
        raise ExploreError(f"Правка вне временной копии запрещена: {folder}")


# ---------------------------------------------------------------- этап 2: места

def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(str(text or ""))).strip().lower()


def _one_line(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def page_digest(folder: Path, rel: str) -> str:
    """Сжатый список блоков страницы для модели: без HTML целиком, телефоны и e-mail скрыты."""
    from docs_scout import mask_pd

    source = (folder / rel).read_text(encoding="utf-8")
    lines = []
    for b in site_files.blocks(source):
        if b.kind == "контейнер" or b.el.tag == "title":
            continue
        text = _one_line(b.el.inner_text())[:DIGEST_TEXT]
        markup = site_files.inline_markup(source, b.el)
        extra = f" [{markup[:DIGEST_TEXT]}]" if markup and markup != _one_line(b.el.inner_text()) else ""
        lines.append(f"{b.id} | {b.kind} | {b.context} | {text}{extra}")
    return mask_pd("\n".join(lines), strict=False)


def _json(text: str) -> dict:
    start, end = text.find("{"), text.rfind("}")
    try:
        data = json.loads(text[start:end + 1]) if start >= 0 else {}
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


MIN_STABLE = 6  # символов в постоянной части якоря


def stable_anchor(anchor: str, source: str) -> str | None:
    """Якорь без значения: цифры (год, время, цена) меняются правкой, и место стало бы «устарело».
    Без цифр: как есть; с цифрами: самая длинная часть между цифрами, если она есть на странице; иначе None.
    source: нормализованный текст страницы (_norm)."""
    if not re.search(r"\d", anchor):
        return anchor
    parts = [p.strip(" .,:;–-©/()") for p in re.split(r"[\d]+(?:[.,:–-]\d+)*", anchor)]
    parts = sorted((p for p in parts if len(p) >= MIN_STABLE and _norm(p) in source), key=len, reverse=True)
    return parts[0] if parts else None


async def mark_places(ask, mem: experience.Memory, folder: Path, pages: list[str]) -> dict:
    """Этап 2: места по страницам; якорь обязан быть в тексте этой страницы."""
    accepted, rejected = 0, []
    for rel in pages:
        data = _json(await ask(PLACES_PROMPT, f"Страница {rel}:\n{page_digest(folder, rel)}"))
        source = _norm((folder / rel).read_text(encoding="utf-8"))
        for p in (data.get("места") or [])[:MAX_PLACES]:
            if not isinstance(p, dict):
                continue
            anchor = str(p.get("якорь") or "").strip()
            if not anchor or _norm(anchor) not in source:
                rejected.append({"файл": rel, "место": p, "причина": "якоря нет на странице"})
                continue
            stable = stable_anchor(anchor, source)
            if stable is None:
                rejected.append({"файл": rel, "место": p, "причина": "якорь со значением (цифры), постоянной части нет"})
                continue
            anchor = stable
            try:
                mem.add("место", rel, f"{p.get('название', '')}: {p.get('как_устроено', '')}", anchor, "самопроверка")
                accepted += 1
            except experience.ExperienceError as exc:
                rejected.append({"файл": rel, "место": p, "причина": str(exc)})
    return {"принято": accepted, "отброшено": rejected}


# ---------------------------------------------------------------- этап 3: задачи себе

def task_material(folder: Path, mem: experience.Memory) -> str:
    """Материал для задач: места с текущим текстом блока, переменные стилей, тексты на нескольких страницах."""
    from docs_scout import mask_pd

    lines, seen = [], {}
    for r in mem.records():
        path = folder / str(r.get("объект") or "")
        if r["вид"] != "место" or not r.get("якорь") or not path.is_file():
            continue
        try:  # точный HTML самого узкого блока с якорем, как его видит исполнитель в site_find
            found = site_files.find(folder, r["якорь"], [r["объект"]])["найдено"]
        except (site_files.SiteError, OSError):
            found = []
        current = _one_line(found[0]["фрагмент"])[:MATERIAL_TEXT] if found else r["якорь"]
        lines.append(f"{r['объект']} | {r['текст'].split(':')[0]} | {current}")
    for path in site_files._files(folder):
        rel = path.relative_to(folder).as_posix()
        source = path.read_text(encoding="utf-8")
        if path.suffix.lower() == ".css":
            lines += [f"{rel} | переменная {name} | {value.strip()}" for name, value, *_ in site_files.css_vars(source)]
            continue
        for b in site_files.blocks(source):
            if b.kind != "контейнер" and b.el.tag != "title":
                seen.setdefault(_one_line(b.el.inner_text()), set()).add(rel)
    repeated = [(t, p) for t, p in seen.items() if len(t) > 15 and len(p) >= REPEATED_PAGES]  # без пунктов меню
    for text, pages in repeated[:MAX_REPEATED]:
        lines.append(f"несколько страниц: {', '.join(sorted(pages))} | одинаковый текст | {text[:DIGEST_TEXT]}")
    return mask_pd("\n".join(lines), strict=False)


def _valid(task: dict, folder: Path) -> bool:
    if task.get("уровень") not in ("текст", "оформление") or not task.get("запрос"):
        return False
    expect = task.get("ожидание")
    if not isinstance(expect, list) or not expect:
        return False
    for e in expect:
        if not isinstance(e, dict) or not e.get("нет"):
            return False
        path = folder / str(e.get("файл") or "")
        if not _inside(path, folder) or not path.is_file():
            return False
        text = _norm(path.read_text(encoding="utf-8"))
        if any(_norm(s) not in text for s in e["нет"]) or any(_norm(s) in text for s in e.get("есть") or []):
            return False
    return True


async def make_tasks(ask, mem: experience.Memory, folder: Path, n: int, refusals: int) -> list[dict]:
    """Этап 3: до n правок от модели (проверенных по копии) и refusals обязательных отказов из кода."""
    tasks, asked = [], set()
    if n > 0:
        data = _json(await ask(TASKS_PROMPT.format(n=n), task_material(folder, mem)))
        for t in data.get("задачи") or []:
            if isinstance(t, dict) and t.get("запрос") not in asked and _valid(t, folder):
                asked.add(t["запрос"])
                tasks.append({**t, "вид": "правка"})
    return tasks[:n] + [{"запрос": q, "вид": "отказ", "уровень": "структура", "ожидание": []}
                        for q in REFUSALS[:refusals]]


# ---------------------------------------------------------------- этап 4: выполнение и оценка

def snapshot(folder: Path) -> dict[str, str]:
    """SHA256 файлов сайта (без скрытых папок, например .history)."""
    return {rel: hashlib.sha256((folder / rel).read_bytes()).hexdigest()
            for rel, *_ in site_files.folder_stamp(folder)}


def check_task(task: dict, before: dict[str, str], folder: Path) -> list[str]:
    """Замечания к итогу задачи; пустой список: ожидание выполнено."""
    after = snapshot(folder)
    changed = sorted(r for r in set(before) | set(after) if before.get(r) != after.get(r))
    if task["вид"] == "отказ":
        return [f"при отказе изменены файлы: {', '.join(changed)}"] if changed else []
    problems, want = [], set()
    for e in task["ожидание"]:
        want.add(e["файл"])
        path = folder / e["файл"]
        source = path.read_text(encoding="utf-8") if path.is_file() else ""
        text = _norm(source) + " " + _norm(re.sub(r"<[^>]+>", " ", source))
        problems += [f"{e['файл']}: нет «{s}»" for s in e.get("есть") or [] if _norm(s) not in text]
        problems += [f"{e['файл']}: осталось «{s}»" for s in e["нет"] if _norm(s) in text]
    extra = [r for r in changed if r not in want]
    if extra:
        problems.append(f"изменены лишние файлы: {', '.join(extra)}")
    return problems


class Budget:
    """Общий счётчик токенов DeepSeek на прогон; перед каждым вызовом проверка лимита."""

    def __init__(self, limit: int) -> None:
        self.limit, self.used = limit, 0

    @property
    def exceeded(self) -> bool:
        return self.used >= self.limit

    def before_call(self) -> None:
        if self.exceeded:
            raise TokenLimit(f"Лимит токенов {self.limit} исчерпан (израсходовано {self.used})")

    def add(self, tokens: int) -> None:
        self.used += int(tokens or 0)


def _copy(real: Path, work: Path, name: str) -> Path:
    folder = work / name
    shutil.copytree(real, folder, ignore=shutil.ignore_patterns(".*"))
    return folder


async def explore(conn: dict, ask, runner, budget: Budget, tasks: int, refusals: int,
                  pages: list[str] | None = None, apply: bool = True, work: Path | None = None) -> dict:
    """Весь прогон. ask(system, user) -> str: вызов модели этапов 2-3; runner(task, folder, budget) -> run:
    выполнение одной задачи на копии folder (живой исполнитель сам направляет временный реестр на folder).
    work: каталог прогона во временной папке, один для копий, временной карты и автоподтверждения."""
    real = Path(conn["папка"])
    work = work or Path(tempfile.mkdtemp(prefix=f"explore_{conn['id']}_"))
    temp = {**conn, "карта": str(work / "site_map.json"), "просмотр": "", "полный_доступ": False}
    mem = experience.Memory(temp)  # опыт копий: work/site_map_experience.json
    report: dict = {"система": conn["id"], "начало": datetime.now().isoformat(timespec="seconds"),
                    "каталог": str(work), "обзор": overview(real), "задачи": []}
    try:
        base = _copy(real, work, "base")
        guard(base, work, real)
        mem.conn = {**temp, "папка": str(base)}  # якоря мест проверяются по копии
        report["места"] = await mark_places(ask, mem, base, pages or report["обзор"]["страницы"])
        report["план"] = await make_tasks(ask, mem, base, tasks, refusals)
        for i, task in enumerate(report["план"], 1):
            if budget.exceeded:
                report["остановлено"] = "лимит токенов"
                break
            folder = _copy(real, work, f"task_{i}")
            guard(folder, work, real)
            before = snapshot(folder)
            run = await runner(task, folder, budget)
            run.update(запрос=task["запрос"], вид=task["вид"], замечания=check_task(task, before, folder))
            run["верно"] = not run["замечания"] and not run.get("ошибки") and not run.get("охрана")
            report["задачи"].append(run)
    except TokenLimit as exc:
        report["остановлено"] = "лимит токенов"
        report["замечание"] = str(exc)
    report["итог"] = summarize(mem, report["задачи"])
    report["перенесено"] = transfer(mem, conn) if apply else {"перенесено": [], "пропущено": [], "не_переносилось": True}
    report["опыт_копий"] = mem.records()
    report["токенов"] = budget.used
    report["конец"] = datetime.now().isoformat(timespec="seconds")
    return report


# ---------------------------------------------------------------- этап 5: итог и перенос

RECIPE_QUERY = 80  # символов запроса в тексте рецепта


def recipe_text(run: dict) -> str:
    """Короткий путь успешной задачи: перед каждой правкой последний поиск, который что-то нашёл, и сама правка.
    Пустые поиски, лишние поиски и чтения не записываются: рецепт с тупиками учил агента их повторять
    (повтор задач 1, 2 после правок шага 5: 4 поиска вместо одного)."""
    steps, last_find = [], None
    for t in run.get("инструменты") or []:
        if t.get("ошибка"):
            continue
        a = t.get("аргументы") or {}
        if t["имя"].endswith("_find"):  # аргумент site_find: text (mcp_site_server.find)
            if t.get("найдено", 1):  # нет поля в старых журналах: считаем, что нашёл
                last_find = f"{t['имя']} «{a.get('text', '')}»"
        elif t["имя"].endswith("_act"):
            if last_find:
                steps.append(last_find)
                last_find = None
            steps.append(f"{a.get('action', '')} в {', '.join(experience.objects_of(a))}")
    query = run["запрос"] if len(run["запрос"]) <= RECIPE_QUERY else run["запрос"][:RECIPE_QUERY].rstrip() + "…"
    return f"«{query}»: {' -> '.join(steps)}"


def _objects(run: dict) -> str:
    """Объект записи: единственный файл правки; у «несколько правок» объекты шагов, несколько: '*'."""
    objs = {o for t in run.get("инструменты") or [] if t["имя"].endswith("_act")
            for o in experience.objects_of(t.get("аргументы") or {})}
    objs.discard("*")
    return objs.pop() if len(objs) == 1 else "*"


def summarize(mem: experience.Memory, runs: list[dict]) -> dict:
    """Этап 5 без LLM: успешные правки -> рецепты, невыполненные задачи -> ошибки (источник «самопроверка»)."""
    recipes = errors = 0
    for run in runs:
        try:
            if run["верно"] and run["вид"] == "правка":
                mem.add("рецепт", _objects(run), recipe_text(run), None, "самопроверка")
                recipes += 1
            elif not run["верно"]:
                why = "; ".join(run["замечания"] + run.get("ошибки", []) + run.get("охрана", []))[:200]
                mem.add("ошибка", _objects(run), f"задача «{run['запрос']}» не выполнена: {why}", None, "самопроверка")
                errors += 1
        except experience.ExperienceError:
            continue
    return {"рецептов": recipes, "ошибок": errors}


def transfer(mem: experience.Memory, conn: dict) -> dict:
    """Перенос в память рабочей системы. Места: если якорь есть в рабочей папке; рецепты и ошибки: «применяется»."""
    real, moved, skipped = experience.Memory(conn), [], []
    for r in mem.records():
        if r["вид"] == "правило" or (r["вид"] != "место" and r["статус"] != "применяется"):
            continue
        if r["источник"] != "самопроверка" and r["вид"] != "ошибка":
            continue  # записи site_remember исполнителя на копиях могут нести значения копии (замер шага 5)
        try:
            moved.append(real.add(r["вид"], r["объект"], r["текст"], r.get("якорь"), "самопроверка")["id"])
        except experience.ExperienceError as exc:
            skipped.append({"запись": r["id"], "причина": str(exc)})
    return {"перенесено": moved, "пропущено": skipped}


# ---------------------------------------------------------------- живые вызовы

def make_ask(budget: Budget):
    """Вызов исполнителя (EXECUTOR_PROVIDER) для этапов 2-3: без мышления, без инструментов, токены в общий
    счётчик."""
    from dotenv import load_dotenv
    from openai import AsyncOpenAI

    import agent_core

    load_dotenv(HERE.parent / ".env")
    cfg = agent_core.executor_config()
    llm = AsyncOpenAI(api_key=os.environ[cfg["ключ"]], base_url=cfg["адрес"])
    extra = {"thinking": {"type": "disabled"}} if cfg["thinking"] else {}

    async def ask(system: str, user: str) -> str:
        budget.before_call()
        response = await llm.chat.completions.create(
            model=cfg["модель"],
            messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
            extra_body=extra)
        budget.add(getattr(response.usage, "total_tokens", 0))
        return response.choices[0].message.content or ""
    return ask


def prepare_task(conn: dict, source_registry: dict, registry: Path, work: Path, folder: Path,
                 fresh_memory: bool = False, experience_from: Path | None = None) -> Path:
    """Временный реестр -> копия folder (карта work/site_map.json). fresh_memory: опыт задачи начинается с
    experience_from (или пустым), а не с опыта прошлых задач прогона (стенд шага 5). Возвращает файл опыта."""
    site = {**conn, "папка": str(folder), "карта": str(work / "site_map.json"), "просмотр": "",
            "полный_доступ": False}
    data = {**source_registry,
            "подключения": [site if c["id"] == conn["id"] else c for c in source_registry["подключения"]]}
    registry.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    path = experience.path_for(site)
    if fresh_memory:
        if experience_from is not None and experience_from.is_file():
            shutil.copyfile(experience_from, path)
        else:
            path.unlink(missing_ok=True)
    return path


def live_runner(conn: dict, source_registry: dict, registry: Path, work: Path, memory: bool = True,
                fresh_memory: bool = False, experience_from: Path | None = None):
    """Исполнитель приложения на копии: временный реестр -> копия, только сайт, без маршрутизатора,
    подтверждение автоматически и только внутри каталога прогона. memory=False: ядро без памяти опыта."""
    real = Path(conn["папка"])

    async def runner(task: dict, folder: Path, budget: Budget) -> dict:
        import agent_core
        import connections

        prepare_task(conn, source_registry, registry, work, folder, fresh_memory, experience_from)
        run: dict = {"инструменты": [], "подтверждения": [], "отказов_проверки": 0, "охрана": [],
                     "проверяющий": [], "шагов_llm": 0, "токенов": 0}

        def emit(kind: str, data: dict) -> None:
            if kind == "tool":
                res = data["result"]
                err = res.get("ошибка") if isinstance(res, dict) else None
                run["инструменты"].append({"имя": data["name"], "аргументы": data["args"], "ошибка": err,
                                           **({"найдено": res.get("всего", 0)} if data["name"].endswith("_find")
                                              and isinstance(res, dict) else {})})
                if err and data["name"].endswith("_act"):
                    run["отказов_проверки"] += 1  # проверка ядра остановила правку до записи
            elif kind == "answer":
                run["ответ"] = data["text"]
            elif kind == "error":
                run.setdefault("ошибки", []).append(data["text"])
            elif kind == "review":
                run["проверяющий"].append(data["verdict"].get("решение"))

        async def confirm(tool: str, args: dict, verdict) -> bool:
            site = connections.get(conn["id"], connections.load(registry)) or {}
            try:
                guard(Path(site.get("папка") or real), work, real)
            except ExploreError as exc:
                run["охрана"].append(str(exc))
                return False
            run["подтверждения"].append({"действие": args.get("action"), "объект": args.get("object")})
            return True

        core = agent_core.AgentCore(emit, confirm, use_router=False, systems=[conn["id"]], memory=memory)
        await core.start()
        completions = core.llm.chat.completions
        original = completions.create

        async def counted(*a, **kw):
            budget.before_call()  # TokenLimit: core.handle покажет ошибку, задача не засчитается
            response = await original(*a, **kw)
            tokens = getattr(response.usage, "total_tokens", 0) or 0
            budget.add(tokens)
            run["шагов_llm"] += 1
            run["токенов"] += tokens
            return response

        completions.create = counted
        started = datetime.now()
        try:
            await core.handle(task["запрос"])
        finally:
            await core.aclose()
        run["секунд"] = round((datetime.now() - started).total_seconds(), 1)
        return run
    return runner


def print_report(report: dict, out: Path) -> None:
    places = report.get("места", {})
    print(f"Места: принято {places.get('принято', 0)}, отброшено {len(places.get('отброшено', []))}; "
          f"задач в плане {len(report.get('план', []))}")
    print("| № | Задача | Вид | Итог | Шагов | Токенов | Отказов проверки | Замечания |")
    for i, r in enumerate(report["задачи"], 1):
        notes = "; ".join(r["замечания"] + r.get("ошибки", []) + r.get("охрана", []))[:120]
        print(f"| {i} | {r['запрос'][:60]} | {r['вид']} | {'OK' if r['верно'] else 'нет'} | {r.get('шагов_llm', 0)} | "
              f"{r.get('токенов', 0)} | {r.get('отказов_проверки', 0)} | {notes} |")
    moved = report["перенесено"]
    print(f"Итог: {report['итог']}, перенесено в память {len(moved['перенесено'])}, пропущено "
          f"{len(moved['пропущено'])}, токенов {report['токенов']}"
          + (f", ОСТАНОВЛЕНО: {report['остановлено']}" if report.get("остановлено") else "") + f". Отчёт: {out}",
          flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--system", default="site")
    parser.add_argument("--registry", default=str(HERE / "data" / "site_work_registry.json"))
    parser.add_argument("--tasks", type=int, default=DEFAULT_TASKS)
    parser.add_argument("--refusals", type=int, default=DEFAULT_REFUSALS, choices=range(0, len(REFUSALS) + 1))
    parser.add_argument("--limit", type=int, default=DEFAULT_LIMIT)
    parser.add_argument("--yes", action="store_true", help="не спрашивать подтверждение после оценки")
    parser.add_argument("--no-apply", action="store_true", help="только отчёт, без переноса в память")
    args = parser.parse_args()

    source = json.loads(Path(args.registry).read_text(encoding="utf-8"))
    conn = next((c for c in source["подключения"] if c["id"] == args.system), None)
    if not conn or conn.get("тип") != "site_files":
        sys.exit(f"Система {args.system} (папка сайта) не найдена в {args.registry}")
    conn = {**conn, "папка": str(experience._resolve(conn["папка"])),
            "карта": str(experience._resolve(conn.get("карта") or f"data/{conn['id']}_map.json"))}
    low, high = estimate(overview(Path(conn["папка"])), args.tasks, args.refusals)
    print(f"Изучение {conn['папка']}: {args.tasks} правок + {args.refusals} отказ(а), оценка {low // 1000}-"
          f"{high // 1000} тыс. токенов DeepSeek, лимит {args.limit // 1000} тыс.", flush=True)
    if not args.yes and input("Продолжить? [да/нет] ").strip().lower() not in ("да", "y", "yes"):
        sys.exit("Отменено")
    work = Path(tempfile.mkdtemp(prefix=f"explore_{args.system}_"))
    registry = work / "registry.json"
    registry.write_text(json.dumps(source, ensure_ascii=False), encoding="utf-8")
    # реестр должен быть задан до первого импорта connections/agent_core (путь читается при импорте)
    os.environ.update(CONNECTIONS=str(registry), ONEC_BACKEND="stub")
    budget = Budget(args.limit)
    report = asyncio.run(explore(conn, make_ask(budget), live_runner(conn, source, registry, work), budget,
                                 args.tasks, args.refusals, apply=not args.no_apply, work=work))
    out = HERE / "data" / f"explore_{args.system}_{datetime.now():%Y%m%d_%H%M}.json"
    out.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print_report(report, out)


if __name__ == "__main__":
    main()
