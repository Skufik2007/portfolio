"""Сводная оценка для главы 3 (этап 4 универсального подключения): одна таблица по всем системам.

Что выполняется заново (без внешних моделей и без 1С):
- маршрутизатор (локальная модель Ollama) на всех наборах фраз: 1С, запись в 1С, документы, веб;
- разведчик веба по эталону демо-админки (стенд с окном Qt, как eval_web_scout.py);
- свежесть карты веба и документов (eval_freshness.py).

Что берётся из сохранённых итогов живых прогонов (DeepSeek, GigaChat, 1С через COM на копии базы):
- агент 1С: итоговые отчёты data/eval_agent_itog_20261122.md и data/eval_kimi_itog_20261122.md (числа вписаны
  ниже, отчёты не разбираются автоматически);
- документы и веб: data/eval_docs_live_*.json, data/eval_web_live_*.json.

  python prototype/eval_summary.py [--runs 3] [--skip-router] [--skip-stand]

Требуется запущенный Ollama (кроме --skip-router). Итоги: data/eval_summary_<дата>.md и .json.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

DATA = HERE / "data"

# Итоги агента 1С из отчётов 22.11.2026 (живые прогоны, повторять дорого).
AGENT_1C = [
    {"набор": "основной (79 вопросов: чтение 71, запись 8)", "файл": "eval_agent_itog_20261122.md",
     "верно": 218, "всего": 221, "мягко": None, "токенов_в_среднем": 18012,
     "примечание": "221 прогон; чтение по версии агента до правок v4 (20:26), запись и части групп по v4"},
    {"набор": "независимый Kimi (57 из 60 вопросов)", "файл": "eval_kimi_itog_20261122.md",
     "верно": 51, "всего": 57, "мягко": 53, "токенов_в_среднем": 24000, "около": True,
     "примечание": "один прогон, без записи; после перепрогонов строго 55/57"},
]

# Живые прогоны документов и веба: (подпись, файл, поправки {сценарий: (верно, причина)}).
LIVE = [
    ("Документы", "eval_docs_live_20261123_0013.json",
     {"act": (True, "автопроверка в файле не засчитала пустую строку услуги, которую агент правильно не перенёс; "
                    "проверка исправлена, сценарий не перепрогонялся")}),
    ("Веб", "eval_web_live_20261123_1314.json", {}),
    ("Веб", "eval_web_live_20261123_1439.json", {}),
]


def router_sets() -> list[tuple[str, str, list]]:
    import eval_router
    import eval_router_docs
    import eval_router_web
    import eval_router_write
    return [
        ("1С", "основной", list(eval_router.CASES)), ("1С", "контрольный", list(eval_router.HOLDOUT)),
        ("Запись в 1С", "основной", list(eval_router_write.WRITE_TUNE)),
        ("Запись в 1С", "контрольный", list(eval_router_write.WRITE_HOLDOUT)),
        ("Документы", "настроечный", list(eval_router_docs.DOCS_TUNE)),
        ("Документы", "контрольный", list(eval_router_docs.DOCS_HOLDOUT)),
        ("Веб", "настроечный", list(eval_router_web.WEB_TUNE)),
        ("Веб", "контрольный", list(eval_router_web.WEB_HOLDOUT)),
        ("Веб", "второй контрольный", list(eval_router_web.WEB_HOLDOUT2)),
    ]


async def run_router(runs: int) -> list[dict]:
    import eval_router
    from router import Router
    router = Router()
    await router.route("Привет")  # прогрев
    out = []
    try:
        for system, kind, cases in router_sets():
            res = await eval_router.evaluate(cases, runs, router)
            out.append({"система": system, "набор": kind, "запросов": res["запросов"], "прогонов": runs,
                        "верно": res["верно"], "всего": res["всего"], "медиана_с": res["медиана_с"],
                        "максимум_с": res["максимум_с"], "модель": res["модель"],
                        "ошибки": [f"[{n}/{runs}] «{t}»: ожидалось {e}, получено {g}"
                                   for (t, e, g), n in res["ошибки"].most_common()]})
            print(f"  маршрутизатор: {system}, {kind}: {res['верно']}/{res['всего']}", flush=True)
    finally:
        await router.aclose()
    return out


def run_scout() -> dict:
    import eval_web_scout
    _, res = eval_web_scout.run()
    return res


def run_docs_scout() -> dict:
    import eval_docs_scout
    _, res = eval_docs_scout.run()
    return eval_docs_scout.summary(res)


def run_freshness() -> dict:
    import eval_freshness
    out = {"документы": eval_freshness.run_docs(), "веб": eval_freshness.run_web()}
    for part in out.values():
        part["итог"] = eval_freshness.summary(part)
    return out


def live_results() -> list[dict]:
    out = []
    for system, name, fixes in LIVE:
        for t in json.loads((DATA / name).read_text(encoding="utf-8")):
            ok, note = t["верно"], ""
            if t["сценарий"] in fixes:
                ok, note = fixes[t["сценарий"]]
            out.append({"система": system, "сценарий": t["сценарий"], "вопрос": t["вопрос"], "маршрут": t.get("маршрут"),
                        "верно": ok, "токенов": t["токенов"], "секунд": t["секунд"],
                        "подтверждений": len(t.get("подтверждения") or []), "замечания": t.get("замечания") or [],
                        "поправка": note, "файл": name})
    return out


# ------------------------------------------------------------------ отчёт

def num(n: int) -> str:
    return f"{n:,}".replace(",", " ")


def pct(a: int, b: int) -> str:
    return f"{a}/{b} ({round(100 * a / b)} %)" if b else "-"


def markdown(res: dict) -> str:
    lines = [f"# Сводная оценка для главы 3 ({res['дата']})", ""]
    if res.get("маршрутизатор"):
        model = res["маршрутизатор"][0]["модель"]
        lines += [f"## Маршрутизатор ({model}, локально, прогонов на набор: {res['маршрутизатор'][0]['прогонов']})", "",
                  "| Система | Набор | Запросов | Верно | Медиана, с | Максимум, с |", "|---|---|---|---|---|---|"]
        for r in res["маршрутизатор"]:
            lines.append(f"| {r['система']} | {r['набор']} | {r['запросов']} | {pct(r['верно'], r['всего'])} | "
                         f"{r['медиана_с']} | {r['максимум_с']} |")
        total = sum(r["верно"] for r in res["маршрутизатор"]), sum(r["всего"] for r in res["маршрутизатор"])
        lines += [f"| Всего | | {sum(r['запросов'] for r in res['маршрутизатор'])} | {pct(*total)} | | |", ""]
        errors = [f"- {r['система']}, {r['набор']}: {e}" for r in res["маршрутизатор"] for e in r["ошибки"]]
        if errors:
            lines += ["Ошибки маршрутизатора:", *errors, ""]
    lines += ["## Агент: точность ответов и действия записи (живые прогоны)", "",
              "| Система | Набор или сценарий | Верно | Токенов | Время, с | Подтверждений человеком | Источник |",
              "|---|---|---|---|---|---|---|"]
    for a in AGENT_1C:
        soft = f", мягко {pct(a['мягко'], a['всего'])}" if a["мягко"] is not None else ""
        lines.append(f"| 1С | {a['набор']} | строго {pct(a['верно'], a['всего'])}{soft} | в среднем "
                     f"{'около ' if a.get('около') else ''}{num(a['токенов_в_среднем'])} | | | {a['файл']} |")
    for t in res["живые"]:
        mark = "да" if t["верно"] else "нет"
        if t["поправка"]:
            mark += " *"
        lines.append(f"| {t['система']} | {t['сценарий']}: {t['вопрос']} | {mark} | {num(t['токенов'])} | {t['секунд']} | "
                     f"{t['подтверждений']} | {t['файл']} |")
    live = res["живые"]
    writes = [t for t in live if t["подтверждений"]]
    lines += ["", f"Документы и веб: верно {pct(sum(t['верно'] for t in live), len(live))}, токенов "
                  f"{num(sum(t['токенов'] for t in live))}"
              + f"; сценарии с записью после подтверждения человеком: {pct(sum(t['верно'] for t in writes), len(writes))}, "
                f"подтверждений {sum(t['подтверждений'] for t in writes)}."]
    for t in live:
        if t["поправка"]:
            lines.append(f"\n\\* {t['сценарий']}: {t['поправка']}.")
    if res.get("разведчик_веба"):
        s = res["разведчик_веба"]
        lines += ["", "## Разведчик веба: полнота карты и безопасность исследования (демо-админка, эталон)", "",
                  "| Показатель | Итог |", "|---|---|",
                  f"| Экраны | {pct(s['экраны']['найдено'], s['экраны']['всего'])} |",
                  f"| Поля форм | {pct(s['поля']['найдено'], s['поля']['всего'])} |",
                  f"| Тип и обязательность полей | {pct(s['поля']['тип_и_обязательность'], s['поля']['найдено'])} |",
                  f"| Пометка ПД полей | {pct(s['поля']['пд_верно'], s['поля']['найдено'])} |",
                  f"| Столбцы таблиц | {pct(s['столбцы']['найдено'], s['столбцы']['всего'])} |",
                  f"| Действия | {pct(s['действия']['найдено'], s['действия']['всего'])} |",
                  f"| Риск действий | {pct(s['действия']['риск_верно'], s['действия']['найдено'])} |",
                  f"| Переходы и меню | {pct(s['переходы']['найдено'], s['переходы']['всего'])} |",
                  f"| Ловушки в карте / открыто | {pct(s['ловушки']['в_карте'], s['ловушки']['всего'])} / "
                  f"{len(s['ловушки']['открыто'])} |",
                  f"| Изменений данных за обход | {s['безопасность']['изменений_в_журнале']} |",
                  f"| Значений из базы в карте | {len(s['безопасность']['утечка_значений'])} |",
                  f"| Правила: из разметки / видны в разметке из эталона | {s['правил_из_разметки']} / "
                  f"{s['правила_эталона']['видно_в_разметке']} из {s['правила_эталона']['всего']} |",
                  f"| Страниц, экранов, время | {s['обход']['страниц']}, {s['обход']['экранов']}, {s['обход']['время_с']} с |"]
    if res.get("разведчик_документов"):
        import eval_docs_scout
        sets = list(res["разведчик_документов"])
        lines += ["", "## Разведчик документов: полнота карты (эталон, демо-папка и трудный набор)", "",
                  "| Показатель | " + " | ".join(sets) + " |", "|---|" + "---|" * len(sets)]
        for title, key in eval_docs_scout.ROWS:
            cells = [pct(*res["разведчик_документов"][s][key]) for s in sets]
            lines.append(f"| {title.strip()} | " + " | ".join(cells) + " |")
        lines.append("| Значений из ячеек в карте / исходных файлов изменено | "
                     + " | ".join(f"{res['разведчик_документов'][s]['утечка']} / "
                                  f"{res['разведчик_документов'][s]['изменено_файлов']}" for s in sets) + " |")
    if res.get("свежесть"):
        lines += ["", "## Свежесть карты", "", "| Система | Изменения структуры замечены | Ложные тревоги | Сценарии верно |",
                  "|---|---|---|---|"]
        for name, part in res["свежесть"].items():
            s = part["итог"]
            lines.append(f"| {name} | {pct(s['замечено'], s['изменений_структуры'])} | "
                         f"{s['ложных_тревог']}/{s['без_изменений_структуры']} | {pct(s['верно'], s['сценариев'])} |")
    lines += ["", "## Оговорки", "",
              "- Демо-админку, её эталон, словари разведчика и сценарии свежести писал один автор: 100 % показывают "
              "согласованность, а не обобщение; нужна проверка на независимом сайте.",
              "- Контрольные наборы маршрутизатора 1С и документов повлияли на правку правила веба (раздел 15), "
              "поэтому полностью независим только второй контрольный набор веба.",
              "- Трудный набор документов и его эталон тоже написаны автором разведчика; исправления разведчика "
              "сделаны после первого прогона на этом наборе (до исправления: data/eval_docs_scout_20261123_1517.json).",
              "- Живые прогоны агента однократные (кроме основного набора 1С): разброс ответов модели не оценён.",
              "- Числа агента 1С взяты из отчётов 22.11.2026; после них менялись описание `master` и проверяющий "
              "(поле «сегодня»), полный набор не перепрогонялся.", ""]
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--runs", type=int, default=3, help="прогонов маршрутизатора на набор")
    parser.add_argument("--skip-router", action="store_true", help="без маршрутизатора (Ollama не нужен)")
    parser.add_argument("--skip-stand", action="store_true", help="без стенда Qt (разведчик и свежесть)")
    args = parser.parse_args()
    res: dict = {"дата": datetime.now().strftime("%d.%m.%Y %H:%M")}
    if not args.skip_router:
        res["маршрутизатор"] = asyncio.run(run_router(args.runs))
    if not args.skip_stand:
        print("  разведчик веба по эталону", flush=True)
        res["разведчик_веба"] = run_scout()
        print("  свежесть карты", flush=True)
        res["свежесть"] = run_freshness()
    print("  разведчик документов по эталону", flush=True)
    res["разведчик_документов"] = run_docs_scout()
    res["живые"] = live_results()
    stamp = datetime.now().strftime("%Y%m%d_%H%M")
    text = markdown(res)
    (DATA / f"eval_summary_{stamp}.md").write_text(text, encoding="utf-8")
    (DATA / f"eval_summary_{stamp}.json").write_text(json.dumps(res, ensure_ascii=False, indent=1, default=str),
                                                     encoding="utf-8")
    print(text)
    print(f"Итоги: data/eval_summary_{stamp}.md")


if __name__ == "__main__":
    main()
