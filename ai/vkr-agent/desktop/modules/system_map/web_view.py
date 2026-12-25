"""Карта веб-системы в модуле «Карта системы»: разделы экранов, карточка экрана, таблица действий,
итог разведки. Без Qt-виджетов, чтобы логику можно было проверить отдельно."""

from __future__ import annotations

import html
import json
from pathlib import Path

from desktop.core.agent import PROTOTYPE_DIR

import connections
import web_scout

# Колонки таблицы действий экрана.
COLUMNS = ("Действие", "Риск", "Разрешено агенту", "Кем отмечено")
RISK_COLORS = {"нет": ("#eef0f3", "#4a5567"), "запись": ("#fff7e3", "#7a5300"), "необратимо": ("#fdeaea", "#a12d2d")}


def settings() -> dict | None:
    """Подключение «web» из реестра: адрес, cdp, путь к карте, название; None, если веб не подключён."""
    try:
        if not connections.is_connected("web"):
            return None
        conn = connections.get("web") or {}
    except (OSError, ValueError, KeyError):
        return None
    return {"base": conn.get("адрес") or "http://127.0.0.1:8765/",
            "cdp": conn.get("cdp") or "127.0.0.1:9223",
            "map": PROTOTYPE_DIR / (conn.get("карта") or "data/web_map.json"),
            "title": conn.get("название") or "Веб-система"}


def load(path: Path) -> dict | None:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None


def section(screen: str) -> str:
    """Раздел экрана: начало адреса до номера записи, не глубже двух частей
    (/admin/requests/{id}/edit -> /admin/requests)."""
    head = []
    for part in (p for p in screen.split("/") if p):
        if part == "{id}" or part in ("new", "edit"):
            break
        head.append(part)
        if len(head) == 2:
            break
    return "/" + "/".join(head)


def _matches(obj: dict, text: str) -> bool:
    words = [obj["имя"], obj.get("синоним", ""), *(a["имя"] for a in obj.get("действия", [])),
             *(f.get("синоним") or f["имя"] for f in obj.get("поля", [])),
             *(t.get("синоним", "") for t in obj.get("таблицы", []))]
    return text.lower() in " ".join(words).lower()


def groups(data: dict, text: str = "") -> list[tuple[str, list[str]]]:
    """Разделы для дерева: [(заголовок, [экраны])]. Заголовок раздела: название его экрана-списка."""
    objects = data["объекты"]
    names = [n for n, o in objects.items() if not text.strip() or _matches(o, text.strip())]
    by_section: dict[str, list[str]] = {}
    for name in sorted(names):
        by_section.setdefault(section(name), []).append(name)
    out = []
    for key, members in by_section.items():
        head = next((n for n in members if n.rstrip("/") == key.rstrip("/") or n == key + "/"), None)
        title = objects[head].get("синоним") if head else key
        out.append((title or key, members))
    return out


def skipped(data: dict) -> list[dict]:
    """Ссылки, которые разведчик не открывал (ловушки, выход, скачивания)."""
    return (data.get("обход") or {}).get("пропущено") or []


def counts(data: dict) -> tuple[int, int, int]:
    """(экранов, действий записи, разрешено агенту)."""
    writes = [a for o in data["объекты"].values() for a in o.get("действия", []) if a["вид"] != "чтение"]
    return len(data["объекты"]), len(writes), sum(1 for a in writes if a.get("подтверждено"))


def info_line(data: dict, diff: dict | None = None) -> str:
    screens, writes, allowed = counts(data)
    system = data["система"]
    line = (f"«{system.get('название')}» · экранов {screens} · действий записи {writes}, разрешено {allowed} · "
            f"построена {system.get('построена', '').replace('T', ' ')}")
    line += " · " + diff_text(diff) if diff else ""
    if login_screens(data):
        line += " · вход не выполнен: закрытые страницы не исследованы"
    return line


def diff_text(diff: dict) -> str:
    if diff.get("первая"):
        return "первая разведка"
    parts = [f"{label} {len(diff[key])}" for key, label in
             (("новые", "новых экранов"), ("исчезли", "исчезло"), ("изменены", "изменено"),
              ("сняты_разрешения", "снято разрешений")) if diff.get(key)]
    return ", ".join(parts) if parts else "структура не менялась"


def login_screens(data: dict) -> list[str]:
    """Экраны с формой входа. Если разведчик дошёл до такой формы, вход во вкладке не выполнен
    (после входа страница входа обычно перенаправляет внутрь), и закрытые страницы не исследованы."""
    return sorted(n for n, o in data["объекты"].items() if o.get("вход"))


def login_warning(data: dict) -> str:
    screens = login_screens(data)
    if not screens:
        return ""
    return (f"Внимание: разведчик дошёл до формы входа ({', '.join(screens)}): вход во вкладке не выполнен, "
            "закрытые страницы не исследованы. Войдите в модуле «Браузер» и разведайте сайт ещё раз")


def scan_summary(data: dict, diff: dict) -> str:
    crawl = data.get("обход") or {}
    text = (f"Разведка завершена: экранов {crawl.get('экранов')}, страниц {crawl.get('страниц')}, "
            f"{crawl.get('время_с')} с, не открывались {len(skipped(data))}; {diff_text(diff)}")
    warning = login_warning(data)
    return f"{warning}. {text}" if warning else text


def screen_title_html(data: dict, name: str) -> str:
    """Название и адрес экрана."""
    obj = data["объекты"][name]
    esc = html.escape
    return (f"<div style='font-size:14pt;font-weight:600'>{esc(obj.get('синоним') or name)}</div>"
            f"<div style='color:#687385'>{esc(name)} · просмотрено экземпляров: {obj.get('экземпляров', 1)}"
            + (" · экран входа" if obj.get("вход") else "") + "</div>")


def screen_html(data: dict, name: str) -> str:
    """Подробности экрана: поля (ПД помечены), таблицы, переходы."""
    obj = data["объекты"][name]
    esc = html.escape
    rows = []

    def chips(items: list[dict], key: str = "синоним") -> str:
        out = []
        for f in items:
            label = esc(f.get(key) or f["имя"])
            if f.get("пд"):
                out.append(f"<span style='color:#a3acb9'>{label} (скрыто от агента)</span>")
            else:
                out.append(label + (" *" if f.get("обязательный") else ""))
        return ", ".join(out)

    if obj.get("поля"):
        rows.append(f"<p><b>Поля форм:</b> {chips(obj['поля'])}</p>")
    if obj.get("поля_просмотра"):
        rows.append(f"<p><b>Поля карточки:</b> {chips(obj['поля_просмотра'], 'имя')}</p>")
    for table in obj.get("таблицы", []):
        rows.append(f"<p><b>{esc(table['имя'])}:</b> {chips(table['поля'], 'имя')}</p>")
    targets = [e for e in data.get("связи", []) if e["от"] == name]
    if targets:
        links = ", ".join(f"<a href='obj:{esc(e['к'])}'>{esc(e['через'])}</a>" for e in targets[:12])
        rows.append(f"<p><b>Переходы:</b> {links}</p>")
    return "".join(rows) or "<p style='color:#687385'>Полей и переходов нет.</p>"


def action_rows(obj: dict) -> list[dict]:
    """Строки таблицы действий: имя, риск, можно ли разрешить, разрешено ли, кем отмечено, подсказка."""
    out = []
    for act in obj.get("действия", []):
        reason = web_scout.not_allowable(act)
        how = act["как"]
        hint = " ".join(x for x in (how.get("метод", "").upper(), how.get("адрес", ""),
                                    f"кнопка «{how['кнопка']}»" if how.get("кнопка") else "") if x)
        if act.get("подтверждено") and act.get("источник_подтверждения") == "человек":
            when = (act.get("подтверждено_когда") or "").replace("T", " ")[:16]
            who = "человек" + (f", {when}" if when else "")
        else:
            who = "разведчик"
        risk = "ссылка" if act.get("ловушка") else ("удаление" if act["вид"] == "удаление" else act["риск"])
        out.append({"имя": act["имя"], "риск": risk, "цвет": RISK_COLORS.get(act["риск"], RISK_COLORS["нет"]),
                    "можно": reason is None, "причина": reason, "разрешено": bool(act.get("подтверждено")),
                    "кем": who, "подсказка": hint})
    return out
