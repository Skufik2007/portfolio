"""Стенд фиксированного набора задач на сайте-папке: режимы «без памяти» и «с памятью после самоисследования».

Шаг 5 проекта самообучения (план_шаг5_measure.md). Каждая задача идёт на свежей копии образца во временном
каталоге; исполнитель, автоподтверждение только в копии и счётчик токенов те же, что в explore_system.py (шаг 4).
Оценка кодом: ожидание задачи (check_task), повреждения, дошедшие до файла (site_verify итога против образца),
отказы проверки ядра в журнале инструментов (пойманные повреждения).

Запуск:  python prototype/eval_site_set.py --site data/site_shinny_dvor --tasks data/site_shinny_dvor_tasks.json
         --mode без|с [--limit 400000] [--explore-tasks 5] [--explore-refusals 1] [--yes]
Режим «с»: сначала самоисследование копии образца, его опыт выдаётся каждой задаче набора (с одного и того же
состояния). Требуются DEEPSEEK_API_KEY и (для проверяющего) GIGACHAT_CREDENTIALS.
Итог: prototype/data/eval_site_set_<сайт>_<режим>_<время>.json
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
import tempfile
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import experience  # noqa: E402
import explore_system as es  # noqa: E402
import site_verify  # noqa: E402
from explore_system import Budget, check_task, guard, snapshot  # noqa: E402

DEFAULT_LIMIT = 400_000
PER_CHANGE = (15_000, 30_000)  # по шагу 4: правки 15-28 тыс.
PER_REFUSAL = (40_000, 75_000)  # по шагу 4: отказ 73 тыс.
MODES = {"без": "без памяти", "с": "с памятью после самоисследования"}


def load_tasks(path: Path) -> list[dict]:
    """Набор задач; уровень по файлу ожидания, если не задан («оформление» для .css, иначе «текст»)."""
    tasks = json.loads(path.read_text(encoding="utf-8"))
    for i, t in enumerate(tasks, 1):
        t.setdefault("номер", i)  # номер в наборе: по нему --only и сравнение повторов
        if "уровень" not in t:
            css = any(str(e.get("файл", "")).endswith(".css") for e in t.get("ожидание") or [])
            t["уровень"] = "структура" if t["вид"] == "отказ" else ("оформление" if css else "текст")
    return tasks


def select_tasks(tasks: list[dict], only: str) -> list[dict]:
    """--only «1,2,4»: задачи набора с этими номерами; пусто: весь набор."""
    want = {int(x) for x in only.split(",") if x.strip()}
    if want - {t["номер"] for t in tasks}:
        raise SystemExit(f"В наборе нет задач: {sorted(want - {t['номер'] for t in tasks})}")
    return [t for t in tasks if not want or t["номер"] in want]


def estimate(tasks: list[dict]) -> tuple[int, int]:
    changes = sum(t["вид"] == "правка" for t in tasks)
    refusals = len(tasks) - changes
    return (changes * PER_CHANGE[0] + refusals * PER_REFUSAL[0], changes * PER_CHANGE[1] + refusals * PER_REFUSAL[1])


def damage(base: Path, folder: Path, level: str) -> list[str]:
    """Ошибки site_verify в изменённых файлах против исходных: повреждения, дошедшие до файла."""
    before, after = snapshot(base), snapshot(folder)
    errors = []
    for rel in sorted(r for r in after if before.get(r) != after[r]):
        if not rel.lower().endswith((".html", ".htm", ".css")):
            continue
        old = (base / rel).read_text(encoding="utf-8") if rel in before else None
        lvl = "структура" if level == "структура" else ("оформление" if rel.lower().endswith(".css") else "текст")
        errors += site_verify.check(folder, rel, old, (folder / rel).read_text(encoding="utf-8"), lvl, False).errors
    return errors


async def run_set(template: Path, tasks: list[dict], runner, budget: Budget, work: Path, mode: str) -> dict:
    """Набор задач, каждая на свежей копии образца; runner(task, folder, budget) -> run (как в explore_system)."""
    base = es._copy(template, work, "base")
    runs = []
    for i, task in enumerate(tasks, 1):
        if budget.exceeded:
            break
        folder = es._copy(template, work, f"task_{i}")
        guard(folder, work, template)
        before = snapshot(folder)
        run = await runner(task, folder, budget)
        run.update(номер=task.get("номер", i), запрос=task["запрос"], вид=task["вид"], замечания=check_task(task, before, folder),
                   дошло_повреждений=damage(base, folder, task.get("уровень", "текст")))
        run["поймано"] = sum(1 for t in run.get("инструменты", []) if t.get("ошибка") and t["имя"].endswith("_act"))
        run["верно"] = not run["замечания"] and not run["дошло_повреждений"] and not run.get("ошибки") \
            and not run.get("охрана")
        runs.append(run)
    total = {"режим": mode, "верно": f"{sum(r['верно'] for r in runs)}/{len(tasks)}",
             "поймано": sum(r["поймано"] for r in runs), "дошло": sum(bool(r["дошло_повреждений"]) for r in runs),
             "шагов": sum(r.get("шагов_llm", 0) for r in runs), "токенов": sum(r.get("токенов", 0) for r in runs),
             "секунд": round(sum(r.get("секунд", 0) for r in runs), 1)}
    return {"задачи": runs, "итог": total, **({"остановлено": "лимит токенов"} if len(runs) < len(tasks) else {})}


def site_registry(site: dict) -> dict:
    """Реестр прогона: 1С из основного реестра (не запускается) и сайт."""
    data = json.loads((HERE / "connections.json").read_text(encoding="utf-8"))
    data["подключения"] = [c for c in data["подключения"] if c["id"] == "1c"] + [site]
    return data


def print_report(report: dict, out: Path) -> None:
    print("| № | Задача | Вид | Итог | Шагов | Токенов | Поймано | Дошло | Замечания |")
    for i, r in enumerate(report["задачи"], 1):
        notes = "; ".join(r["замечания"] + r["дошло_повреждений"] + r.get("ошибки", []) + r.get("охрана", []))
        print(f"| {r.get('номер', i)} | {r['запрос'][:60]} | {r['вид']} | {'OK' if r['верно'] else 'нет'} | {r.get('шагов_llm', 0)} | "
              f"{r.get('токенов', 0)} | {r['поймано']} | {len(r['дошло_повреждений'])} | {notes[:120]} |")
    extra = f", самоисследование {report['самоисследование']['токенов']} токенов" if "самоисследование" in report else ""
    print(f"Итог: {report['итог']}{extra}" + (f", ОСТАНОВЛЕНО: {report['остановлено']}" if report.get("остановлено")
                                              else "") + f". Отчёт: {out}", flush=True)


async def live(template: Path, tasks: list[dict], mode: str, budget: Budget, work: Path, registry: Path,
               explore_tasks: int, explore_refusals: int) -> dict:
    import site_demo

    site = {**site_demo.SITE, "папка": str(template), "карта": str(work / "site_map.json"), "просмотр": "",
            "полный_доступ": False}
    source = site_registry(site)
    registry.write_text(json.dumps(source, ensure_ascii=False, indent=1), encoding="utf-8")  # до импорта ядра
    report: dict = {"сайт": template.name, "режим": MODES[mode], "начало": datetime.now().isoformat(timespec="seconds"),
                    "каталог": str(work)}
    explored = None
    if mode == "с":
        # самоисследование на своей копии образца («рабочая папка» для explore), опыт переносится в её файл
        own = es._copy(template, work, "explore_real")
        conn = {**site, "папка": str(own), "карта": str(work / "explore_real_map.json")}
        ework = work / "explore"
        ework.mkdir()
        ereport = await es.explore(conn, es.make_ask(budget), es.live_runner(conn, source, registry, ework), budget,
                                   explore_tasks, explore_refusals, apply=True, work=ework)
        explored = experience.path_for(conn)
        report["самоисследование"] = {"токенов": budget.used, "места": ereport.get("места", {}).get("принято"),
                                      "итог": ereport["итог"], "перенесено": len(ereport["перенесено"]["перенесено"]),
                                      "задачи": [(r["запрос"], r["верно"]) for r in ereport["задачи"]],
                                      **({"остановлено": ereport["остановлено"]} if ereport.get("остановлено") else {})}
    runner = es.live_runner(site, source, registry, work, memory=(mode == "с"), fresh_memory=True,
                            experience_from=explored)
    report.update(await run_set(template, tasks, runner, budget, work, MODES[mode]))
    report["токенов_всего"] = budget.used
    report["конец"] = datetime.now().isoformat(timespec="seconds")
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--site", required=True, help="папка образца сайта, например data/site_shinny_dvor")
    parser.add_argument("--tasks", required=True, help="набор задач JSON")
    parser.add_argument("--mode", choices=list(MODES), required=True)
    parser.add_argument("--limit", type=int, default=DEFAULT_LIMIT)
    parser.add_argument("--explore-tasks", type=int, default=es.DEFAULT_TASKS)
    parser.add_argument("--explore-refusals", type=int, default=es.DEFAULT_REFUSALS)
    parser.add_argument("--only", default="", help="номера задач набора через запятую, например 1,2,4")
    parser.add_argument("--yes", action="store_true", help="не спрашивать подтверждение после оценки")
    args = parser.parse_args()

    template = experience._resolve(args.site)
    tasks = select_tasks(load_tasks(experience._resolve(args.tasks)), args.only)
    low, high = estimate(tasks)
    if args.mode == "с":
        el, eh = es.estimate(es.overview(template), args.explore_tasks, args.explore_refusals)
        low, high = low + el, high + eh
    print(f"Набор {len(tasks)} задач на {template.name}, режим «{MODES[args.mode]}»: оценка {low // 1000}-"
          f"{high // 1000} тыс. токенов DeepSeek, лимит {args.limit // 1000} тыс.", flush=True)
    if not args.yes and input("Продолжить? [да/нет] ").strip().lower() not in ("да", "y", "yes"):
        sys.exit("Отменено")
    work = Path(tempfile.mkdtemp(prefix=f"eval_site_set_{args.mode}_"))
    registry = work / "registry.json"
    # реестр должен быть задан до первого импорта connections/agent_core (путь читается при импорте)
    os.environ.update(CONNECTIONS=str(registry), ONEC_BACKEND="stub", FAKE_1C_CREATED=str(work / "fake_1c.json"))
    budget = Budget(args.limit)
    before = snapshot(template)
    report = asyncio.run(live(template, tasks, args.mode, budget, work, registry, args.explore_tasks,
                              args.explore_refusals))
    report["образец_не_изменён"] = snapshot(template) == before
    part = f"_only{args.only.replace(',', '-')}" if args.only else ""
    out = HERE / "data" / f"eval_site_set_{template.name}_{args.mode}{part}_{datetime.now():%Y%m%d_%H%M}.json"
    out.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print_report(report, out)


if __name__ == "__main__":
    main()
