"""Память опыта системы: места, рецепты, ошибки и правила рядом с картой подключения.

Файл <карта>_experience.json (карта сайта пересобирается при каждом изменении, поэтому опыт хранится
отдельно). Модуль не зависит от типа системы; от типа зависит только проверка якоря (anchor_ok).
Описание: проект_самообучение.md, часть 3.

Кто пишет: ядро без LLM (отказ проверки записи, отмена человеком, счётчики успехов), исполнитель
инструментом <система>_remember, человек на странице «Системы». Правила от агента ждут человека.
"""

import difflib
import json
import os
import re
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
KINDS = ("место", "рецепт", "ошибка", "правило")
SOURCES = ("самопроверка", "запрос", "человек")
STATUSES = ("применяется", "ждёт человека", "отклонено", "устарело")
MAX_TEXT = 300
MAX_RECORDS = 200
MAX_ERRORS_PER_OBJECT = 5
CLEARED_AFTER = 3  # ошибка снимается после стольких успешных правок того же объекта
MAX_SELECTED = 8  # было 15: к запросу шли записи только с общими словами (замер шага 5)
WEAK = 0.5  # запись слабее этой доли лучшей не выдаётся
MAX_BLOCK = 4000  # символов, около 1-1,5 тыс. токенов
SAME_TEXT = 0.85  # похожесть текста, при которой запись обновляется, а не добавляется


class ExperienceError(ValueError):
    pass


def _now() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", str(text or "")).strip().lower()


def _resolve(value: str) -> Path:
    path = Path(value)
    return path if path.is_absolute() else HERE / path


def path_for(conn: dict) -> Path:
    """Файл опыта рядом с картой подключения: data/site_map.json -> data/site_map_experience.json."""
    card = _resolve(conn.get("карта") or f"data/{conn['id']}_map.json")
    return card.with_name(f"{card.stem}_experience.json")


def anchor_ok(conn: dict, anchor: str | None) -> bool | None:
    """Есть ли якорь в системе: True/False; None, если якоря нет или для типа проверка не поддерживается."""
    if not anchor or conn.get("тип") != "site_files":
        return None
    import site_files

    folder = _resolve(conn.get("папка") or "")
    want = _norm(anchor)
    for path in site_files._files(folder):
        if want in _norm(path.read_text(encoding="utf-8", errors="replace")):
            return True
    return False


def objects_of(args: dict) -> list[str]:
    """Объекты записи по аргументам act: у «несколько правок» объекты шагов, иначе object."""
    values = args.get("values")
    steps = (values.get("правки") or []) if isinstance(values, dict) else []
    names = [s.get("объект") for s in steps if isinstance(s, dict) and s.get("объект")] or [args.get("object") or "*"]
    return list(dict.fromkeys(names))


class Memory:
    """Опыт одной системы. Запись: id, вид, объект, текст, якорь, источник, статус, успехов, неудач, даты."""

    def __init__(self, conn: dict) -> None:
        self.conn = conn
        self.path = path_for(conn)

    # --- файл
    def records(self) -> list[dict]:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))["записи"]
        except (OSError, ValueError, KeyError):
            return []

    def _save(self, items: list[dict]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_name(f".{self.path.name}.tmp")
        tmp.write_text(json.dumps({"версия": 1, "система": self.conn["id"], "записи": items},
                                  ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(tmp, self.path)

    # --- запись
    def add(self, kind: str, obj: str, text: str, anchor: str | None, source: str) -> dict:
        from docs_scout import mask_pd

        if kind not in KINDS:
            raise ExperienceError(f"Вид записи должен быть одним из: {', '.join(KINDS)}")
        if source not in SOURCES:
            raise ExperienceError(f"Источник должен быть одним из: {', '.join(SOURCES)}")
        text = mask_pd(re.sub(r"\s+", " ", str(text or "")).strip())[:MAX_TEXT]
        if not text:
            raise ExperienceError("Пустой текст записи")
        anchor = (str(anchor).strip() or None) if anchor else None
        if anchor and mask_pd(anchor) != anchor:
            raise ExperienceError("Якорь с персональными данными не сохраняется: возьмите соседний текст")
        if kind == "место" and anchor_ok(self.conn, anchor) is False:
            raise ExperienceError(f"Якорь «{anchor[:80]}» не найден в системе: возьмите точный текст из site_find")
        obj = str(obj or "*").strip() or "*"
        items = self.records()
        same = next((r for r in items if r["вид"] == kind and r["объект"] == obj
                     and difflib.SequenceMatcher(None, _norm(r["текст"]), _norm(text)).ratio() > SAME_TEXT), None)
        if same:
            same.update(текст=text, якорь=anchor or same.get("якорь"), обновлено=_now())
            if kind == "ошибка":
                same["неудач"] += 1
                same["статус"] = "применяется"
            self._save(items)
            return same
        status = "ждёт человека" if kind == "правило" and source != "человек" else "применяется"
        rec = {"id": f"e{max([int(r['id'][1:]) for r in items] or [0]) + 1}", "вид": kind, "объект": obj,
               "текст": text, "якорь": anchor, "источник": source, "статус": status,
               "успехов": 1 if kind == "рецепт" else 0, "неудач": 1 if kind == "ошибка" else 0,
               "создано": _now(), "обновлено": _now()}
        items.append(rec)
        errors = [r for r in items if r["вид"] == "ошибка" and r["объект"] == obj]
        for old in errors[:-MAX_ERRORS_PER_OBJECT]:
            items.remove(old)
        self._save(items[-MAX_RECORDS:])
        return rec

    def set_status(self, rec_id: str, status: str) -> None:
        if status not in STATUSES:
            raise ExperienceError(f"Статус должен быть одним из: {', '.join(STATUSES)}")
        items = self.records()
        for r in items:
            if r["id"] == rec_id:
                r.update(статус=status, обновлено=_now())
        self._save(items)

    def delete(self, rec_id: str) -> None:
        self._save([r for r in self.records() if r["id"] != rec_id])

    # --- выдача агенту
    def select(self, query: str, limit: int = MAX_SELECTED) -> list[dict]:
        """Записи «применяется», подходящие к словам запроса: вес слова 1/(в скольких записях оно есть), записи
        слабее WEAK от лучшей отсекаются; пропавший якорь: «устарело»."""
        from map_format import _words

        from collections import Counter

        q = {w for w in _words(query) if not w.isdigit()}  # числа в запросе это новые значения, не признак места
        items, changed, scored = self.records(), False, []
        words = {r["id"]: set(_words(" ".join([r["текст"], r["объект"], r.get("якорь") or ""])))
                 for r in items if r["статус"] == "применяется"}
        df = Counter(w for ws in words.values() for w in ws)  # в скольких записях встречается слово
        for r in items:
            if r["id"] not in words:
                continue
            score = sum(1 / df[w] for w in words[r["id"]] & q)  # редкие среди записей слова весят больше
            if not score:
                continue
            if anchor_ok(self.conn, r.get("якорь")) is False:
                r.update(статус="устарело", обновлено=_now())
                changed = True
                continue
            scored.append((score, r["обновлено"], r))
        if changed:
            self._save(items)
        # рецепт конкретного объекта выдаётся, только если к запросу подошли и другие записи этого объекта (места,
        # ошибки): иначе рецепт чужой страницы проходил по общим словам («поменяй», «цену») и агент повторял его путь
        # (лучшая запись выдаётся всегда; страница засчитывается только по записям, прошедшим отсечение WEAK)
        scored.sort(key=lambda x: (x[0], x[1]), reverse=True)  # больше вес совпавших слов, при равенстве свежее
        best = scored[0][0] if scored else 0
        kept = [x for x in scored if x[0] >= best * WEAK]
        pages = {r["объект"] for _, _, r in kept if r["вид"] != "рецепт"} | {"*"}
        kept = [x for i, x in enumerate(kept) if i == 0 or x[2]["вид"] != "рецепт" or x[2]["объект"] in pages]
        return [r for _, _, r in kept[:limit]]

    # --- сигналы ядра (без LLM)
    def on_error(self, obj: str, error: str) -> None:
        """Отказ проверки записи или «фрагмент не найден»: ошибка объекта (подсказка на следующий раз)."""
        self.add("ошибка", obj, error, None, "запрос")

    def on_success(self, objects: list[str], shown: list[str]) -> None:
        """Подтверждённая и успешная запись: успех ошибкам этих объектов и показанным рецептам."""
        items = self._bump(objects, shown, "успехов")
        for r in items:
            if r["вид"] == "ошибка" and r["объект"] in objects and r["статус"] == "применяется":
                r["успехов"] += 1
                if r["успехов"] >= CLEARED_AFTER:
                    r["статус"] = "устарело"
        self._save(items)

    def on_reject(self, objects: list[str], action: str, shown: list[str]) -> None:
        """Человек отменил запись: неудача показанным рецептам и ошибка «человек отменил …»."""
        items = self._bump(objects, shown, "неудач")
        for r in items:
            if r["вид"] == "рецепт" and r["неудач"] > r["успехов"]:
                r["статус"] = "ждёт человека"
        self._save(items)
        for obj in objects:
            self.on_error(obj, f"человек отменил «{action}»: уточните запрос или покажите человеку, что меняется")

    def _bump(self, objects: list[str], shown: list[str], key: str) -> list[dict]:
        items = self.records()
        for r in items:
            if r["id"] in shown and r["вид"] == "рецепт" and (r["объект"] == "*" or r["объект"] in objects):
                r[key] += 1
                r["обновлено"] = _now()
        return items


def block(found: dict[str, list[dict]]) -> str:
    """Блок «Что известно о системе» для начала сообщения пользователя; пусто, если записей нет."""
    parts = []
    for title, items in found.items():
        if not items:
            continue
        lines = [f"Что известно о системе «{title}» (опыт прошлых запросов; если не совпадает с тем, что "
                 "видите в системе, верьте системе):"]
        for r in items:
            where = "все файлы" if r["объект"] == "*" else r["объект"]
            lines.append(f"- [{r['вид']}, {where}] {r['текст']}")
        parts.append("\n".join(lines))
    text = "\n\n".join(parts)
    return text[:MAX_BLOCK].rsplit("\n", 1)[0] if len(text) > MAX_BLOCK else text


def card_section(mem: Memory, obj: str) -> str:
    """Раздел «Опыт» карточки объекта: записи «применяется» этого объекта и общие ('*'), последние 10."""
    items = [r for r in mem.records() if r["статус"] == "применяется" and r["объект"] in (obj, "*")]
    if not items:
        return ""
    return "\n".join(["", "**Опыт:**", *(f"- {r['текст']} [{r['вид']}, опыт]" for r in items[-10:])])
