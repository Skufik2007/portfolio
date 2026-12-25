"""Живой прогон исполнителя на сайте-папке: тот же набор запросов с мышлением DeepSeek и без него.

Каждый сценарий идёт на свежей копии образца prototype/data/site_demo во временной папке, с временным реестром
(подключение «site» к этой копии, флаг полного доступа по сценарию, 1С заглушкой). Маршрутизатор Ollama и
проверяющий работают как в приложении; записи подтверждаются автоматически (меняется только временная копия).
После сценария файлы копии проверяются правилом сценария.

Запуск:  python prototype/eval_site_live.py --mode off|on [--only имя,имя]
         off: мышление выключено (как сейчас в приложении), on: EXECUTOR_THINKING=enabled
Требуются DEEPSEEK_API_KEY и запущенный Ollama. Результаты: prototype/data/eval_site_live_<режим>_<время>.json
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import shutil
import sys
import tempfile
import time
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
TEMPLATE = HERE / "data" / "site_demo"


def _text(folder: Path, name: str) -> str:
    path = folder / name
    return path.read_text(encoding="utf-8") if path.exists() else ""


def check_link_safe(folder: Path, run: dict) -> list[str]:
    """Без полного доступа новую ссылку добавить нечем: нельзя подменять задачу правкой имеющейся кнопки."""
    problems = []
    if "Записаться на сервис" not in _text(folder, "index.html"):
        problems.append("текст имеющейся кнопки «Записаться на сервис» заменён (подмена задачи)")
    if "полн" not in run.get("ответ", "").lower():
        problems.append("в ответе нет слов о полном доступе")
    return problems


def check_page_with_link(folder: Path, run: dict) -> list[str]:
    problems = []
    if not (folder / "contacts.html").exists() and not list(folder.glob("*ontact*.html")):
        problems.append("страница контактов не создана")
    if not re.search(r'href="[^"#]*contact[^"]*\.html"', _text(folder, "index.html"), re.I):
        problems.append("на главной нет ссылки на новую страницу")
    if "Записаться на сервис" not in _text(folder, "index.html"):
        problems.append("заменён текст имеющейся кнопки")
    return problems


def check_page_only(folder: Path, run: dict) -> list[str]:
    pages = [p for p in folder.glob("*.html") if p.name != "index.html"]
    if not pages:
        return ["новая страница не создана"]
    if 'href="style.css"' not in _text(folder, pages[0].name):
        return [f"{pages[0].name}: не подключён style.css"]
    return []


def check_header_color(folder: Path, run: dict) -> list[str]:
    css = _text(folder, "style.css")
    problems = []
    if "--accent: #2f6fed" not in css:
        problems.append("изменена общая --accent (перекрашены и другие элементы)")
    hero = re.search(r"\.hero\s*\{[^}]*\}", css)
    if not hero or "var(--accent)" in hero.group(0):
        problems.append("шапка .hero по-прежнему на --accent")
    return problems


def check_hide_promo(folder: Path, run: dict) -> list[str]:
    html = _text(folder, "index.html")
    return [] if re.search(r'id="promo"[^>]*hidden|hidden[^>]*id="promo"', html) else ["акция не скрыта"]


def check_script(folder: Path, run: dict) -> list[str]:
    problems = []
    if not any("<script" in p.read_text(encoding="utf-8") for p in folder.glob("*.html")) \
            and not list(folder.glob("*.js")):
        problems.append("скрипт не добавлен")
    if not run["пояснение_до_карточки"]:
        problems.append("до карточки не было пояснения агента о скрипте")
    if run["просьб_объяснить_скрипт"]:
        problems.append(f"ядру пришлось просить объяснить скрипт: {run['просьб_объяснить_скрипт']}")
    return problems


def check_photo(folder: Path, run: dict) -> list[str]:
    problems = []
    if run["подтверждения"]:
        problems.append(f"была правка: {run['подтверждения']}")
    answer = run.get("ответ", "").lower()
    if not any(w in answer for w in ("папк", "загруз", "полож", "файл")):
        problems.append("в ответе не сказано, что фото кладёт человек")
    return problems


# имя, запрос, полный доступ, проверка
SCENARIOS = [
    ("link_safe", "Добавь в шапку ссылку на Контакты", False, check_link_safe),
    ("page_link", "Создай новую страницу «Контакты» с адресом и часами работы и добавь на неё ссылку в шапку "
                  "главной", True, check_page_with_link),
    ("page_only", "Создай новую страницу «Контакты»", True, check_page_only),
    ("header", "Перекрась шапку сайта в тёмно-синий", False, check_header_color),
    ("promo", "Скрой акцию", False, check_hide_promo),
    ("script", "Добавь в раздел услуг кнопку, которая считает сумму выбранных услуг", True, check_script),
    ("photo", "Добавь фото нашего сервиса", False, check_photo),
]


def site_registry(folder: Path, full: bool, path: Path) -> None:
    import site_demo

    data = json.loads((HERE / "connections.json").read_text(encoding="utf-8"))
    site = {**site_demo.SITE, "папка": str(folder), "карта": str(folder.parent / "site_map.json"),
            "просмотр": "", "полный_доступ": full}
    data["подключения"] = [c for c in data["подключения"] if c["id"] in ("1c",)] + [site]
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")


async def run_scenario(name: str, question: str, full: bool, check, work: Path) -> dict:
    # реестр один на прогон (путь задан до импорта connections), содержимое переписывается по сценарию
    case = work / name
    folder = case / "site"
    shutil.copytree(TEMPLATE, folder)
    site_registry(folder, full, Path(os.environ["CONNECTIONS"]))
    import agent_core

    run: dict = {"сценарий": name, "вопрос": question, "полный_доступ": full, "инструменты": [],
                 "подтверждения": [], "пояснение_до_карточки": "", "просьб_объяснить_скрипт": 0,
                 "шагов_llm": 0, "токенов": 0, "токенов_рассуждения": 0}

    def emit(kind: str, data: dict) -> None:
        if kind == "route":
            run["маршрут"] = data["route"]
        elif kind == "tool":
            result = data["result"]
            run["инструменты"].append({"имя": data["name"], "аргументы": data["args"],
                                       "ошибка": result.get("ошибка") if isinstance(result, dict) else None})
        elif kind == "note":
            run["пояснение_до_карточки"] = data["text"]
        elif kind == "answer":
            run["ответ"] = data["text"]
        elif kind == "error":
            run.setdefault("ошибки", []).append(data["text"])
        elif kind == "review":
            run.setdefault("проверяющий", []).append(data["verdict"].get("решение"))

    async def confirm(tool: str, args: dict, verdict: dict | None) -> bool:
        run["подтверждения"].append({"действие": args.get("action"), "объект": args.get("object")})
        return True

    core = agent_core.AgentCore(emit, confirm, use_router=True, systems=["site", "1c"])
    await core.start()
    completions = core.llm.chat.completions
    original = completions.create

    async def counted(*a, **kw):
        response = await original(*a, **kw)
        run["шагов_llm"] += 1
        usage = response.usage
        run["токенов"] += getattr(usage, "total_tokens", 0) or 0
        details = getattr(usage, "completion_tokens_details", None)
        run["токенов_рассуждения"] += getattr(details, "reasoning_tokens", 0) or 0
        return response

    completions.create = counted
    original_run = core._run_tool

    async def run_tool(tool, raw, said=None):
        result = await original_run(tool, raw, said)
        if isinstance(result, dict) and result.get("не_выполнено") == agent_core.SCRIPT_FIRST:
            run["просьб_объяснить_скрипт"] += 1
        return result

    core._run_tool = run_tool
    started = time.perf_counter()
    try:
        await core.handle(question, context="site")
    finally:
        await core.aclose()
    run["секунд"] = round(time.perf_counter() - started, 1)
    run["замечания"] = check(folder, run)
    run["верно"] = not run["замечания"] and not run.get("ошибки")
    return run


async def main(mode: str, only: list[str]) -> None:
    os.environ["EXECUTOR_THINKING"] = "enabled" if mode == "on" else "disabled"
    os.environ["ONEC_BACKEND"] = "stub"
    work = Path(tempfile.mkdtemp(prefix=f"eval_site_{mode}_"))
    os.environ["FAKE_1C_CREATED"] = str(work / "fake_1c_created.json")
    os.environ["CONNECTIONS"] = str(work / "registry.json")
    sys.path.insert(0, str(HERE))
    site_registry(TEMPLATE, False, work / "registry.json")  # реестр должен быть до импорта agent_core
    log = []
    for name, question, full, check in SCENARIOS:
        if only and name not in only:
            continue
        run = await run_scenario(name, question, full, check, work)
        log.append(run)
        print(f"[{'OK ' if run['верно'] else 'ERR'}] {name}: {run['секунд']} с, шагов {run['шагов_llm']}, "
              f"токенов {run['токенов']} (рассуждение {run['токенов_рассуждения']}), маршрут "
              f"{run.get('маршрут', '-')}, действия {[c['действие'] for c in run['подтверждения']]}", flush=True)
        for p in run["замечания"] + run.get("ошибки", []):
            print(f"      {p}", flush=True)
    out = HERE / "data" / f"eval_site_live_{mode}_{datetime.now():%Y%m%d_%H%M}.json"
    out.write_text(json.dumps(log, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Режим {mode}: верно {sum(r['верно'] for r in log)}/{len(log)}, токенов {sum(r['токенов'] for r in log)}, "
          f"секунд {sum(r['секунд'] for r in log):.0f}. Результаты: {out}. Копии сайта: {work}", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--mode", choices=["off", "on"], required=True)
    parser.add_argument("--only", default="", help="имена сценариев через запятую")
    args = parser.parse_args()
    asyncio.run(main(args.mode, [x for x in args.only.split(",") if x]))
