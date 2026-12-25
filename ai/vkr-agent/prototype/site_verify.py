"""Проверка разницы «было/стало» для сайта-папки (проект_самообучение.md, часть 2).

Безопасность правки задаётся тем, что разрешено изменить, а не набором действий:
- «текст»: теги, их порядок и атрибуты те же; меняется текст узлов и атрибуты href, src, alt, title, hidden, datetime
  (и content у текстовых meta: description, keywords, og:…, twitter:…);
  пункты списка добавляются и убираются целиком; теги оформления без атрибутов можно добавить, а убрать только
  вместе с пунктом списка (живой случай 25.11.2026: правка «© 2025» снесла <small>);
- «добавление»: прежняя разметка и текст те же, только вставки (новый раздел);
- «оформление» (CSS): правила те же, свойства не пропадают; меняются значения, добавляются свойства и переменные;
- «структура» (полный доступ): любые изменения, они перечисляются для карточки.
Общие запреты на любом уровне: новые скрипты и загрузка с внешних адресов (при полном доступе замечание),
новые битые ссылки и картинки, больше ошибок разметки, чем было.
"""

from __future__ import annotations

import difflib
import posixpath
import re
from collections import Counter
from dataclasses import dataclass, field
from html.parser import HTMLParser
from pathlib import Path
from typing import Callable

import site_files as sf

LEVELS = ("текст", "добавление", "оформление", "структура")
TEXT_ATTRS = frozenset({"href", "src", "alt", "title", "hidden", "datetime"})  # datetime: <time>, замер шага 5
INLINE = frozenset(sf.INLINE_OK)
MAX_NOTES = 8

EXTERNAL = re.compile(r"^\s*(?:https?:)?//", re.I)
SKIP_REF = re.compile(r"^\s*(?:#|mailto:|tel:|data:|javascript:)", re.I)
LOAD_TAGS = {"script": "src", "link": "href", "iframe": "src", "object": "data", "embed": "src", "frame": "src"}
MEDIA_TAGS = {"img": "src", "source": "src", "video": "src", "audio": "src"}
CSS_URL = re.compile(r"url\(\s*['\"]?([^'\")\s]+)|@import\s+(?:url\()?\s*['\"]?([^'\";)\s]+)", re.I)
CSS_SCRIPT = re.compile(r"expression\s*\(|javascript:|behavior\s*:", re.I)

Item = tuple[str, str, tuple]  # ("start" | "end" | "text", тег или текст, атрибуты)


@dataclass
class Result:
    errors: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return not self.errors


# ---------------------------------------------------------------- HTML

class _Tokens(HTMLParser):
    """Теги и текст по порядку; broken: незакрытые и перепутанные теги."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.items: list[Item] = []
        self.stack: list[str] = []
        self.broken = 0

    def _start(self, tag, attrs) -> None:
        self.items.append(("start", tag, tuple(sorted((k, v or "") for k, v in attrs))))

    def handle_starttag(self, tag, attrs):
        self._start(tag, attrs)
        if tag not in sf.VOID:
            self.stack.append(tag)

    def handle_startendtag(self, tag, attrs):
        self._start(tag, attrs)

    def handle_endtag(self, tag):
        self.items.append(("end", tag, ()))
        if tag in self.stack:
            while self.stack[-1] != tag:
                self.stack.pop()
                self.broken += 1
            self.stack.pop()
        else:
            self.broken += 1

    def handle_data(self, data):
        text = re.sub(r"\s+", " ", data).strip()
        if text:
            self.items.append(("text", text, ()))


def tokens(source: str) -> _Tokens:
    t = _Tokens()
    t.feed(source)
    t.close()
    t.broken += len(t.stack)
    return t


def _skeleton(items: list[Item]) -> list[Item]:
    """Для уровня «текст»: текст узлов и разрешённые атрибуты не сравниваются."""
    out = []
    for kind, name, attrs in items:
        if kind == "text":
            out.append(("text", "", ()))
        elif kind == "start":
            names = {k: (val or "").strip().lower() for k, val in attrs}
            text_meta = name == "meta" and (names.get("name") or names.get("property")) in sf.META_NAMES
            skip = TEXT_ATTRS | {"content"} if text_meta else TEXT_ATTRS  # описание meta меняется как текст
            out.append((kind, name, tuple(a for a in attrs if a[0] not in skip)))
        else:
            out.append((kind, name, attrs))
    return out


def _tag(item: Item) -> str:
    kind, name, attrs = item
    if kind == "text":
        return f"текст «{name[:40]}»"
    a = dict(attrs)
    mark = f"#{a['id']}" if a.get("id") else (f".{a['class'].split()[0]}" if a.get("class") else "")
    return f"<{'/' if kind == 'end' else ''}{name}{mark}>"


def _describe(a_items: list[Item], b_items: list[Item], op: tuple) -> list[str]:
    tag, i1, i2, j1, j2 = op
    old, new = a_items[i1:i2], b_items[j1:j2]
    if tag == "replace" and len(old) == len(new) and all(x[:2] == y[:2] for x, y in zip(old, new)
                                                         if x[0] != "text"):
        out = []
        for x, y in zip(old, new):
            if x == y:
                continue
            if x[0] == "start":
                keys = sorted({k for k, _ in set(x[2]) ^ set(y[2])})
                out.append(f"изменены атрибуты {_tag(x)}: {', '.join(keys)}")
            elif x[0] == "text":
                out.append(f"изменён {_tag(x)}")
        return out
    out = []
    removed = [_tag(x) for x in old if x[0] == "start"]
    added = [_tag(x) for x in new if x[0] == "start"]
    if removed:
        out.append("удалён " + ", ".join(removed[:5]))
    if added:
        out.append("добавлен " + ", ".join(added[:5]))
    if not out:
        out.append("изменён текст или порядок закрывающих тегов")
    return out


def _li_balanced(rng: list[Item]) -> bool:
    starts = sum(1 for k, n, _ in rng if n == "li" and k == "start")
    return starts == sum(1 for k, n, _ in rng if n == "li" and k == "end")


def _allowed_text_change(old: list[Item], new: list[Item]) -> bool:
    if not (_li_balanced(old) and _li_balanced(new)):
        return False
    with_item = any(k == "start" and n == "li" for k, n, _ in old)
    for kind, name, _attrs in old:
        if not (kind == "text" or name == "li" or (name in INLINE and with_item)):
            return False
    for kind, name, attrs in new:
        if not (kind == "text" or (name in INLINE | {"li"} and not attrs)):
            return False
    return True


def _opcodes(a: list, b: list) -> list[tuple]:
    return [op for op in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes() if op[0] != "equal"]


def _html_scripts(items: list[Item]) -> int:
    n = 0
    for kind, name, attrs in items:
        if kind != "start":
            continue
        n += name == "script"
        n += sum(1 for k, v in attrs if re.fullmatch(r"on[a-z]+", k) or v.strip().lower().startswith("javascript:"))
    return n


def _html_external(items: list[Item], tags: dict[str, str], styles: bool = False) -> set[str]:
    out = set()
    for kind, name, attrs in items:
        if kind != "start":
            continue
        a = dict(attrs)
        if name in tags and EXTERNAL.match(a.get(tags[name], "")):
            out.add(a[tags[name]].strip())
        if styles:
            out |= {u for m in CSS_URL.finditer(a.get("style", "")) for u in m.groups() if u and EXTERNAL.match(u)}
    return out


def _bans(res: Result, rel: str, scripts: tuple[int, int], loads: tuple[set, set], media: tuple[set, set],
          level: str) -> None:
    allowed = level == "структура"  # полный доступ: скрипт помечается в карточке, агент поясняет (SCRIPT_FIRST)
    if scripts[1] > scripts[0]:
        (res.notes if allowed else res.errors).append(
            f"{rel}: добавлен скрипт" + ("" if allowed else " (только при полном доступе)"))
    new_loads = sorted(loads[1] - loads[0])
    if new_loads:
        (res.notes if allowed else res.errors).append(
            f"{rel}: загрузка с внешнего адреса {', '.join(new_loads[:3])}"
            + ("" if allowed else " (только при полном доступе)"))
    new_media = sorted(media[1] - media[0])
    if new_media:
        res.notes.append(f"{rel}: картинка или видео с внешнего адреса {', '.join(new_media[:3])}")


def check_html(rel: str, before: str, after: str, level: str, full: bool) -> Result:
    res = Result()
    a, b = tokens(before), tokens(after)
    if level == "текст":
        sa, sb = _skeleton(a.items), _skeleton(b.items)
        bad = [op for op in _opcodes(sa, sb) if not _allowed_text_change(sa[op[1]:op[2]], sb[op[3]:op[4]])]
    elif level == "добавление":
        bad = [op for op in _opcodes(a.items, b.items) if op[0] != "insert"]
    else:
        bad = []
    if bad:
        found = [d for op in bad for d in _describe(a.items, b.items, op)]
        res.errors.append(f"{rel}: на уровне «{level}» нельзя менять разметку: " + "; ".join(found[:MAX_NOTES]))
    if level == "структура":
        found = [d for op in _opcodes(a.items, b.items) for d in _describe(a.items, b.items, op)
                 if not d.startswith("изменён текст")]
        res.notes += [f"{rel}: {d}" for d in found[:MAX_NOTES]]
    if b.broken > a.broken:
        res.errors.append(f"{rel}: после правки незакрытых или перепутанных тегов больше ({a.broken} -> {b.broken})")
    _bans(res, rel, (_html_scripts(a.items), _html_scripts(b.items)),
          (_html_external(a.items, LOAD_TAGS, styles=True), _html_external(b.items, LOAD_TAGS, styles=True)),
          (_html_external(a.items, MEDIA_TAGS), _html_external(b.items, MEDIA_TAGS)), level)
    return res


# ---------------------------------------------------------------- CSS

def _css_rules(source: str) -> list[tuple[str, dict[str, str]]]:
    clean = re.sub(r"/\*.*?\*/", "", source, flags=re.S)
    rules = []
    for m in sf.RULE.finditer(clean):
        sel = re.sub(r"\s+", " ", m.group("sel")).strip()
        decls = {d.group("prop").strip().lower(): d.group("value").strip() for d in sf.DECL.finditer(m.group("body"))}
        rules.append((sel, decls))
    return rules


def _css_external(source: str) -> set[str]:
    return {u for m in CSS_URL.finditer(source) for u in m.groups() if u and EXTERNAL.match(u)}


def check_css(rel: str, before: str, after: str, level: str, full: bool) -> Result:
    res = Result()
    a, b = _css_rules(before), _css_rules(after)
    sel_a = [s for s, _ in a if s != ":root"]  # :root с переменными можно добавить («назначить переменную»)
    sel_b = [s for s, _ in b if s != ":root"]
    if level in ("текст", "добавление"):
        if before != after:
            res.errors.append(f"{rel}: на уровне «{level}» файл стилей не меняется")
    elif level == "оформление":
        if sel_a != sel_b:
            gone = sorted((Counter(sel_a) - Counter(sel_b)).elements())
            new = sorted((Counter(sel_b) - Counter(sel_a)).elements())
            res.errors.append(f"{rel}: на уровне «оформление» правила CSS не добавляются и не удаляются"
                              + (f"; удалены: {', '.join(gone[:5])}" if gone else "")
                              + (f"; добавлены: {', '.join(new[:5])}" if new else ""))
        else:
            props_b: dict[str, set[str]] = {}
            for sel, db in b:
                props_b.setdefault(sel, set()).update(db)
            for sel, da in a:
                lost = sorted(set(da) - props_b.get(sel, set()))
                if lost:
                    res.errors.append(f"{rel}: в правиле {sel} пропали свойства: {', '.join(lost)}")
    else:
        gone = sorted((Counter(s for s, _ in a) - Counter(s for s, _ in b)).elements())
        new = sorted((Counter(s for s, _ in b) - Counter(s for s, _ in a)).elements())
        res.notes += [f"{rel}: удалено правило {s}" for s in gone[:MAX_NOTES]]
        res.notes += [f"{rel}: добавлено правило {s}" for s in new[:MAX_NOTES]]
    _bans(res, rel, (len(CSS_SCRIPT.findall(before)), len(CSS_SCRIPT.findall(after))),
          (_css_external(before), _css_external(after)), (set(), set()), level)
    return res


# ---------------------------------------------------------------- ссылки

def local_refs(rel: str, source: str) -> set[str]:
    """Относительные ссылки и картинки файла как пути от корня сайта."""
    if rel.lower().endswith(".css"):
        raw = {u for m in CSS_URL.finditer(source) for u in m.groups() if u}
    else:
        raw = set()
        for kind, _name, attrs in tokens(source).items:
            if kind == "start":
                raw |= {v for k, v in attrs if k in ("href", "src") and v.strip()}
    out = set()
    for ref in raw:
        if EXTERNAL.match(ref) or SKIP_REF.match(ref):
            continue
        path = ref.split("#")[0].split("?")[0].strip()
        if not path:
            continue
        base = "" if path.startswith("/") else posixpath.dirname(rel)
        out.add(posixpath.normpath(posixpath.join(base, path.lstrip("/"))))
    return out


def broken_refs(rel: str, before: str, after: str, exists: Callable[[str], bool]) -> list[str]:
    """Новые (не было до правки) ссылки на файлы, которых нет."""
    return sorted(r for r in local_refs(rel, after) - local_refs(rel, before)
                  if r.startswith("../") or not exists(r))


# ---------------------------------------------------------------- вход

def level_for(op: str, rel: str = "", full: bool = False) -> str:
    """Уровень по действию и режиму. «Заменить фрагмент»: без полного доступа «текст» (HTML) или «оформление»
    (CSS), с полным доступом «структура»; «записать файл целиком» только при полном доступе."""
    if op in ("replace", "overwrite"):
        if full:
            return "структура"
        return "оформление" if rel.lower().endswith(".css") else "текст"
    if op == "add":
        return "добавление"
    if op in ("css", "bind"):
        return "оформление"
    return "текст"


def check(folder: Path, rel: str, before: str | None, after: str, level: str, full: bool,
          extra_files: frozenset[str] = frozenset(), links: bool = True) -> Result:
    """Проверка одного файла. before None: новый файл."""
    if level not in LEVELS:
        raise ValueError(f"неизвестный уровень {level}")
    before = before or ""
    suffix = Path(rel).suffix.lower()
    if suffix in (".html", ".htm"):
        res = check_html(rel, before, after, level, full)
    elif suffix == ".css":
        res = check_css(rel, before, after, level, full)
    else:
        import site_full
        res = Result()
        if site_full._script(after, rel) and not site_full._script(before, rel):
            res.notes.append(f"{rel}: добавлен скрипт")
    if links and suffix in (".html", ".htm", ".css"):
        exists = lambda r: r in extra_files or (Path(folder) / r).is_file()  # noqa: E731
        res.errors += [f"{rel}: ссылка на {r}, а такого файла нет" for r in broken_refs(rel, before, after, exists)]
    return res


def with_notes(report: list[dict], res: Result, rel: str) -> list[dict]:
    """Замечания проверки в конце списка «было -> стало» (карточка сама показывает их первыми)."""
    return report + [{"блок": f"{rel}: проверка", "было": "", "стало": n, "предупреждение": True} for n in res.notes]
