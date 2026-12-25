"""Живой прогон агента на сценариях с документами Excel и Word (этап 1 универсального подключения).

Агент запускается со всеми включёнными системами реестра и маршрутизатором; записи подтверждаются
автоматически (они создают только новые файлы в prototype/data/docs/Результаты). После каждого
сценария созданный файл проверяется по данным, полученным теми же инструментами 1С.

Запуск:  python prototype/eval_docs_live.py [--no-router]
Требуются DEEPSEEK_API_KEY и запущенный Ollama (без --no-router). Расход: около 60-90 тыс. токенов.
"""

import asyncio
import json
import sys
import time
from datetime import datetime
from pathlib import Path

import docx
import openpyxl

import agent_core
import mcp_docs_server

HERE = Path(__file__).resolve().parent
RESULTS = mcp_docs_server.FOLDER / "Результаты"

SCENARIOS = [
    ("act", "Заполни акт выполненных работ по заказ-наряду 31"),
    ("debtors", "Выгрузи список должников в Excel"),
    ("prices", "Сравни цены на масла и антифриз в прайсе поставщика АвтоДеталь с нашими ценами продажи"),
]


def _norm(text: str) -> str:
    return " ".join(str(text).replace("\xa0", " ").split())


async def check_act(core, new_files: list[Path]) -> list[str]:
    order = (await core.tools.call("get_work_order", {"number": "31"}))["заказ_наряд"]
    docs = [f for f in new_files if f.suffix == ".docx"]
    if len(docs) != 1:
        return [f"ожидался один новый .docx, создано: {[f.name for f in new_files]}"]
    d = docx.Document(docs[0])
    text = _norm("\n".join(p.text for p in d.paragraphs))
    problems = []
    for need in (order["клиент"].split()[0], order.get("марка_модель", ""), order["автомобиль"]):
        if need and _norm(need) not in text:
            problems.append(f"в акте нет «{need}»")
    total = order["сумма"]
    if str(total) not in text and f"{total:,}".replace(",", " ") not in text:
        problems.append(f"в акте нет суммы {total}")
    if "{{" in text:
        problems.append("в акте остались незаполненные поля")
    # пустые строки табличных частей (без наименования, количество 0) в акт не переносятся
    lines = (sum(1 for x in order.get("услуги", []) if x.get("услуга"))
             + sum(1 for x in order.get("запчасти", []) if x.get("запчасть")))
    rows = len(d.tables[0].rows) - 1 if d.tables else 0
    if rows != lines:
        problems.append(f"строк в таблице акта {rows}, а в заказ-наряде позиций {lines}")
    return problems


async def check_debtors(core, new_files: list[Path]) -> list[str]:
    debtors = await core.tools.call("list_debtors", {})
    books = [f for f in new_files if f.suffix == ".xlsx"]
    if len(books) != 1:
        return [f"ожидался один новый .xlsx, создано: {[f.name for f in new_files]}"]
    ws = openpyxl.load_workbook(books[0]).active
    values = [[c.value for c in row] for row in ws.iter_rows()]
    text = json.dumps(values, ensure_ascii=False)
    problems = [f"в файле нет должника «{d['клиент']}»" for d in debtors["должники"]
                if d["клиент"].split()[0] not in text]
    numbers = [v for row in values[1:] for v in row if isinstance(v, (int, float))]
    if not any(abs(n - debtors["итого"]) < 0.01 for n in numbers) and not any(
            abs(sum(v for v in col if isinstance(v, (int, float))) - debtors["итого"]) < 0.01
            for col in zip(*values[1:])):
        problems.append(f"итог долга {debtors['итого']} не найден и не сходится по столбцу")
    return problems


async def check_prices(core, new_files: list[Path], answer: str) -> list[str]:
    stock = await core.tools.call("get_parts_stock", {"part": ""})
    price = await core.tools.call("docs_read", {"object": "Прайс поставщика АвтоДеталь.xlsx/Прайс"})
    ours = {p["артикул"]: p for p in stock.get("запчасти", stock.get("строки", []))}
    problems = []
    plain = answer.replace(" ", "").replace("\xa0", "")
    for row in price["строки"]:
        name = str(row["Наименование"])
        if not any(w in name.lower() for w in ("масло", "антифриз")):
            continue
        our = ours.get(row["Артикул"])
        for value in (row["Цена, руб."], our and our.get("цена")):
            if value is not None and str(value) not in plain and f"{value:,}".replace(",", "") not in plain:
                problems.append(f"в ответе нет цены {value} ({name})")
    if new_files:
        problems.append(f"сравнение не должно создавать файлы, создано: {[f.name for f in new_files]}")
    return problems


async def main(use_router: bool) -> None:
    log: list[dict] = []
    turn: dict = {}

    def emit(kind: str, data: dict) -> None:
        if kind == "route":
            turn["маршрут"] = data["route"]
        elif kind == "tool":
            turn["инструменты"].append({"имя": data["name"], "аргументы": data["args"],
                                        "ошибка": data["result"].get("ошибка") if isinstance(data["result"], dict) else None})
        elif kind == "answer":
            turn["ответ"] = data["text"]
        elif kind == "error":
            turn.setdefault("ошибки", []).append(data["text"])
        elif kind == "review":
            turn.setdefault("проверяющий", []).append(data["verdict"])

    async def confirm(name: str, args: dict, verdict: dict | None) -> bool:
        turn["подтверждения"].append(name)
        return True

    core = agent_core.AgentCore(emit, confirm, use_router=use_router)
    await core.start()
    completions = core.llm.chat.completions
    original = completions.create

    async def counted(*a, **kw):
        response = await original(*a, **kw)
        turn["шагов_llm"] += 1
        turn["токенов"] += getattr(response.usage, "total_tokens", 0) or 0
        return response

    completions.create = counted
    try:
        for key, question in SCENARIOS:
            core.reset()
            before = set(RESULTS.glob("*")) if RESULTS.exists() else set()
            turn = {"сценарий": key, "вопрос": question, "инструменты": [], "подтверждения": [],
                    "шагов_llm": 0, "токенов": 0}
            started = time.perf_counter()
            await core.handle(question)
            turn["секунд"] = round(time.perf_counter() - started, 1)
            new_files = sorted(set(RESULTS.glob("*")) - before) if RESULTS.exists() else []
            turn["созданы_файлы"] = [f.name for f in new_files]
            if key == "act":
                problems = await check_act(core, new_files)
            elif key == "debtors":
                problems = await check_debtors(core, new_files)
            else:
                problems = await check_prices(core, new_files, turn.get("ответ", ""))
            turn["замечания"] = problems
            turn["верно"] = not problems and not turn.get("ошибки")
            log.append(turn)
            print(f"[{'OK ' if turn['верно'] else 'ERR'}] {key}: {turn['секунд']} с, токенов {turn['токенов']}, "
                  f"маршрут {turn.get('маршрут', '-')}, инструменты {[t['имя'] for t in turn['инструменты']]}")
            for p in problems:
                print(f"      {p}")
    finally:
        await core.aclose()
    out = HERE / "data" / f"eval_docs_live_{datetime.now():%Y%m%d_%H%M}.json"
    out.write_text(json.dumps(log, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Верно {sum(t['верно'] for t in log)}/{len(log)}, токенов {sum(t['токенов'] for t in log)}. Результаты: {out}")


if __name__ == "__main__":
    asyncio.run(main(use_router="--no-router" not in sys.argv))
