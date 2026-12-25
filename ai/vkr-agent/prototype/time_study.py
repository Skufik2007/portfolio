"""Замер «вручную или через окно» (план_замер.md): разбор журнала чата и ручных замеров.

Запуск:
    python prototype/time_study.py desktop/logs/chat_2026-12-02.jsonl [ещё журналы] [--since 2026-12-02T10:00]

Запрос в журнале относится к сценарию, если его текст совпадает с полем «запрос» сценария
(data/time_study_scenarios.json) без учёта регистра и лишних пробелов. Повторы считаются по порядку.
Для каждого запроса: полное время от запроса до ответа, сколько карточка ждала решения человека, время работы
агента (полное минус ожидание), число инструментов, токены исполнителя. Ручные замеры берутся из
data/time_study_manual.json. Итог: data/time_study_<дата>.md и .json.

Время в журнале с точностью до секунды. Токены пишет только приложение с учётом «usage» (01.12.2026 и позже).
"""

from __future__ import annotations

import argparse
import json
import re
import statistics
from datetime import datetime
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
SCENARIOS = HERE / "data" / "time_study_scenarios.json"
MANUAL = HERE / "data" / "time_study_manual.json"


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", str(text or "")).strip().lower().replace("ё", "е")


def _time(record: dict) -> datetime:
    return datetime.fromisoformat(record["время"])


def read_log(paths: list[Path], since: datetime | None = None) -> list[dict]:
    records = []
    for path in paths:
        for line in Path(path).read_text(encoding="utf-8").splitlines():
            if line.strip():
                record = json.loads(line)
                if since is None or _time(record) >= since:
                    records.append(record)
    return sorted(records, key=_time)


def requests(records: list[dict]) -> list[dict]:
    """Разбить журнал на запросы: от «запрос» до следующего «запрос»."""
    result: list[dict] = []
    for record in records:
        if record["событие"] == "запрос":
            result.append({"текст": record.get("text", ""), "события": [record]})
        elif result:
            result[-1]["события"].append(record)
    return [measure(r) for r in result]


def measure(req: dict) -> dict:
    events = req["события"]
    start = _time(events[0])
    ends = [_time(e) for e in events if e["событие"] in ("ответ", "ошибка")]
    card = next((_time(e) for e in events if e["событие"] == "подтверждение"), None)
    decision = next((e for e in events if e["событие"] == "решение"), None)
    end = max(ends) if ends else None
    wait = (_time(decision) - card).total_seconds() if card and decision else 0.0
    total = (end - start).total_seconds() if end else None
    usage = [e for e in events if e["событие"] == "токены"]
    route = next((e.get("system") for e in events if e["событие"] == "маршрут"), None)
    return {
        "текст": req["текст"], "начало": events[0]["время"], "маршрут": route,
        "секунд_всего": total, "ожидание_человека": wait,
        "секунд_агента": (total - wait) if total is not None else None,
        "инструментов": sum(1 for e in events if e["событие"] == "инструмент"),
        "подтверждено": bool(decision and decision.get("выполнить")),
        "токенов": sum(int(e.get("total") or 0) for e in usage),
        "токенов_запрос": sum(int(e.get("prompt") or 0) for e in usage),
        "токенов_ответ": sum(int(e.get("completion") or 0) for e in usage),
        "токенов_из_кэша": sum(int(e.get("cached") or 0) for e in usage),
        "вызовов_модели": len(usage),
        "завершён": end is not None,
    }


def rubles(run: dict, tariff: dict) -> float | None:
    """Стоимость запроса по тарифу (цены за миллион токенов в валюте тарифа, курс к рублю)."""
    keys = ("курс_к_рублю", "вход_за_млн", "выход_за_млн")
    if not tariff or any(tariff.get(k) in (None, "") for k in keys):
        return None
    cached = run["токенов_из_кэша"]
    cache_price = tariff.get("вход_из_кэша_за_млн")
    if cache_price in (None, ""):
        cache_price, cached = tariff["вход_за_млн"], 0
    fresh = run["токенов_запрос"] - cached
    cost = (fresh * tariff["вход_за_млн"] + cached * cache_price + run["токенов_ответ"] * tariff["выход_за_млн"]) / 1e6
    return round(cost * tariff["курс_к_рублю"], 2)


def assign(runs: list[dict], scenarios: list[dict]) -> dict[str, list[dict]]:
    by_text = {_norm(s["запрос"]): s["id"] for s in scenarios if s.get("запрос")}
    found: dict[str, list[dict]] = {s["id"]: [] for s in scenarios}
    for run in runs:
        sid = by_text.get(_norm(run["текст"]))
        if sid is not None:
            found[sid].append({**run, "повтор": len(found[sid]) + 1})
    return found


def _median(values: list) -> float | None:
    values = [v for v in values if v is not None]
    return round(statistics.median(values), 1) if values else None


def summary(scenarios: list[dict], found: dict[str, list[dict]], manual: list[dict], tariff: dict) -> list[dict]:
    rows = []
    for s in scenarios:
        app = found.get(s["id"], [])
        hand = [m for m in manual if str(m.get("сценарий")) == s["id"] and m.get("способ") == "вручную"]
        checks = [m for m in manual if str(m.get("сценарий")) == s["id"] and m.get("способ") == "приложение"]
        costs = [rubles(r, tariff) for r in app]
        manual_sec = _median([m.get("секунд") for m in hand])
        app_sec = _median([r["секунд_всего"] for r in app])
        rows.append({
            "сценарий": s["id"], "название": s["название"],
            "вручную_секунд": manual_sec, "вручную_замеров": len([m for m in hand if m.get("секунд") is not None]),
            "вручную_ошибок": sum(int(m.get("ошибок") or 0) for m in hand),
            "приложение_секунд": app_sec, "приложение_прогонов": len(app),
            "ожидание_человека": _median([r["ожидание_человека"] for r in app]),
            "агент_секунд": _median([r["секунд_агента"] for r in app]),
            "приложение_ошибок": sum(int(m.get("ошибок") or 0) for m in checks),
            "токенов": _median([r["токенов"] for r in app]),
            "рублей": _median(costs) if any(c is not None for c in costs) else None,
            "быстрее_в_раз": round(manual_sec / app_sec, 2) if manual_sec and app_sec else None,
        })
    return rows


def monthly_saving(rows: list[dict], per_month: dict[str, int]) -> dict[str, Any]:
    """Экономия в месяц при частоте операций (сколько раз в месяц), когда её назовут на интервью."""
    hours = 0.0
    cost = 0.0
    for row in rows:
        n = per_month.get(row["сценарий"], 0)
        if n and row["вручную_секунд"] is not None and row["приложение_секунд"] is not None:
            hours += n * (row["вручную_секунд"] - row["приложение_секунд"]) / 3600
            cost += n * (row["рублей"] or 0)
    return {"часов_в_месяц": round(hours, 1), "рублей_токены_в_месяц": round(cost, 2)}


def _fmt(value, suffix: str = "") -> str:
    if value is None:
        return "нет данных"
    if isinstance(value, float):
        value = int(value) if value.is_integer() else f"{value:.2f}".rstrip("0").rstrip(".").replace(".", ",")
    return f"{value}{suffix}"


def report_md(rows: list[dict], tariff: dict, sources: list[str]) -> str:
    lines = ["# Замер «вручную или через окно»", "",
             f"Журналы: {', '.join(sources)}. Время по журналу с точностью до секунды. Медианы по повторам.", ""]
    if tariff.get("источник"):
        lines.append(f"Тариф: {tariff['источник']} ({tariff.get('дата', '')}), курс {tariff.get('курс_к_рублю')}.")
        lines.append("")
    lines += ["| № | Сценарий | Вручную, с | Приложение, с | из них ждёт человека, с | Токенов | Рублей | Ошибок вручную / приложение | Вручную / приложение |",
              "|---|---|---|---|---|---|---|---|---|"]
    for r in rows:
        lines.append(f"| {r['сценарий']} | {r['название']} | {_fmt(r['вручную_секунд'])} ({r['вручную_замеров']}) | "
                     f"{_fmt(r['приложение_секунд'])} ({r['приложение_прогонов']}) | {_fmt(r['ожидание_человека'])} | "
                     f"{_fmt(r['токенов'])} | {_fmt(r['рублей'])} | {r['вручную_ошибок']} / {r['приложение_ошибок']} | "
                     f"{_fmt(r['быстрее_в_раз'], ' раза')} |")
    lines += ["", "В скобках число замеров. «Вручную / приложение» больше 1: приложение быстрее."]
    return "\n".join(lines) + "\n"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("logs", nargs="+", type=Path)
    parser.add_argument("--since", type=datetime.fromisoformat)
    parser.add_argument("--scenarios", type=Path, default=SCENARIOS)
    parser.add_argument("--manual", type=Path, default=MANUAL)
    args = parser.parse_args()
    data = json.loads(args.scenarios.read_text(encoding="utf-8"))
    manual = json.loads(args.manual.read_text(encoding="utf-8")).get("замеры", []) if args.manual.exists() else []
    runs = requests(read_log(args.logs, args.since))
    found = assign(runs, data["сценарии"])
    rows = summary(data["сценарии"], found, manual, data.get("тариф") or {})
    stamp = datetime.now().strftime("%Y%m%d_%H%M")
    out = HERE / "data" / f"time_study_{stamp}"
    out.with_suffix(".json").write_text(json.dumps({"итог": rows, "прогоны": found}, ensure_ascii=False, indent=1),
                                        encoding="utf-8")
    out.with_suffix(".md").write_text(report_md(rows, data.get("тариф") or {}, [p.name for p in args.logs]),
                                      encoding="utf-8")
    print(report_md(rows, data.get("тариф") or {}, [p.name for p in args.logs]))
    print(f"Итог: {out.with_suffix('.md')}")


if __name__ == "__main__":
    main()
