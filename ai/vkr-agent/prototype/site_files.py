"""Сайт без админ-панели: разведчик и исполнитель для папки со статическими файлами (HTML и CSS).

Разведчик читает файлы, ничего не запуская, и строит карту версии 2:
- страница (*.html) -> блоки: заголовки, абзацы, списки, ссылки и кнопки, картинки, заголовок вкладки,
  контейнеры (section, header, footer, div с id или классом) для «скрыть/показать»;
- файл стилей (*.css) -> переменные :root (цвета, скругления, шрифты).
Номер блока строится по порядку тегов на странице (h1-1, p-3, ul-1, img-1), а у элементов с id по id (#promo).
В карту попадают вид блока и где он стоит (раздел, ближайший заголовок), текст блока выдаёт только чтение.

Исполнитель меняет только указанные блоки, остальной файл остаётся байт в байт: позиции тегов берутся
из разбора html.parser, новый текст экранируется, теги и скрипты вставить нельзя (кроме тегов оформления
<strong>, <small> и т.п. без атрибутов; оформление блока сохраняется, см. render_text), ссылки только http(s),
относительные, #, mailto:, tel:. Перед каждой записью копия файла сохраняется в .history/<время>/,
журнал изменений .history/log.json; «откатить последнее изменение» возвращает копию.
"""

from __future__ import annotations

import hashlib
import html
import json
import os
import re
import shutil
import threading
from dataclasses import dataclass, field
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path

import map_format

HISTORY = ".history"
MAX_TEXT = 1000
MAX_ITEMS = 30
TEXT_TAGS = {"title", "h1", "h2", "h3", "h4", "h5", "h6", "p", "a", "button", "blockquote", "figcaption", "li",
             "td", "th", "dt", "dd", "summary", "caption"}  # ячейки, <dl>, <details>: замер шага 5, «Шинный двор»
LIST_TAGS = {"ul", "ol"}
CONTAINER_TAGS = {"header", "footer", "section", "div", "nav", "aside", "article", "main"}
INLINE_OK = {"b", "i", "strong", "em", "br", "span", "small", "u", "mark", "time"}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}
KIND = {"title": "заголовок вкладки", "h1": "заголовок", "h2": "заголовок раздела", "h3": "подзаголовок",
        "h4": "подзаголовок", "h5": "подзаголовок", "h6": "подзаголовок", "p": "абзац", "a": "ссылка",
        "button": "кнопка", "blockquote": "цитата", "figcaption": "подпись", "ul": "список", "ol": "список",
        "img": "картинка", "td": "ячейка таблицы", "th": "заголовок столбца", "dt": "термин", "dd": "описание",
        "summary": "вопрос", "caption": "подпись таблицы", "meta": "описание для поисковиков и соцсетей"}
# <meta> с текстом для поисковиков и соцсетей: блок «meta-<имя>», меняется атрибут content (только эти имена;
# http-equiv и прочие meta не трогаются)
META_NAMES = ("description", "keywords", "og:title", "og:description", "og:site_name", "twitter:title",
              "twitter:description")


def meta_name(el: "Element") -> str | None:
    """Имя текстового meta (name или property из META_NAMES), иначе None."""
    if el.tag != "meta":
        return None
    name = (el.attrs.get("name") or el.attrs.get("property") or "").strip().lower()
    return name if name in META_NAMES else None
SAFE_URL = re.compile(r"^(https?://|mailto:|tel:|#|/|\./|\.\./|[\w\-./%?=&#]+$)", re.I)
COLOR = re.compile(r"^(#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\)|[a-z]{3,20})$",
                   re.I)


class SiteError(Exception):
    pass


# ---------------------------------------------------------------- разбор HTML с позициями

@dataclass
class Element:
    tag: str
    attrs: dict
    start: int            # начало открывающего тега
    open_end: int         # конец открывающего тега
    close_start: int = -1  # начало закрывающего тега (-1: не закрыт явно)
    close_end: int = -1
    parent: "Element | None" = None
    children: list["Element"] = field(default_factory=list)
    text: list[str] = field(default_factory=list)

    @property
    def closed(self) -> bool:
        return self.close_start >= 0

    def inner_text(self) -> str:
        return re.sub(r"\s+", " ", "".join(self.text)).strip()


class _Parser(HTMLParser):
    def __init__(self, source: str) -> None:
        super().__init__(convert_charrefs=True)
        self.source = source
        self.lines = [0]
        for m in re.finditer("\n", source):
            self.lines.append(m.end())
        self.root = Element("#root", {}, 0, 0)
        self.stack = [self.root]
        self.all: list[Element] = []

    def _offset(self) -> int:
        line, col = self.getpos()
        return self.lines[line - 1] + col

    def handle_starttag(self, tag, attrs):
        start = self._offset()
        raw = self.get_starttag_text() or ""
        el = Element(tag, {k: (v or "") for k, v in attrs}, start, start + len(raw), parent=self.stack[-1])
        self.stack[-1].children.append(el)
        self.all.append(el)
        if tag in VOID:
            el.close_start = el.close_end = el.open_end
        else:
            self.stack.append(el)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if self.stack[-1].tag == tag and tag not in VOID:
            el = self.stack.pop()
            el.close_start = el.close_end = el.open_end

    def handle_endtag(self, tag):
        if not any(e.tag == tag for e in self.stack[1:]):
            return
        start = self._offset()
        end = self.source.find(">", start) + 1
        while self.stack[-1].tag != tag:
            self.stack.pop()  # неявно закрытые (например, <p> без </p>): их не редактируем
        el = self.stack.pop()
        el.close_start, el.close_end = start, end

    def handle_data(self, data):
        for el in self.stack[1:]:
            el.text.append(data)


def parse(source: str) -> list[Element]:
    p = _Parser(source)
    p.feed(source)
    p.close()
    return p.all


# ---------------------------------------------------------------- блоки страницы

@dataclass
class Block:
    id: str
    el: Element
    kind: str
    editable: bool
    context: str

    @property
    def hidden(self) -> bool:
        return "hidden" in self.el.attrs


def row_span(el: Element) -> tuple[int, int] | None:
    """Строка таблицы (<tr>) или пара «термин - описание» <dt>…<dd>: начало и конец в исходном HTML.
    Подпись и значение стоят рядом: поиск по одному из них показывает оба (фрагмент для замены)."""
    parent = el.parent
    if parent is None:
        return None
    if el.tag in ("td", "th") and parent.tag == "tr" and parent.closed:
        return parent.start, parent.close_end
    if el.tag in ("dt", "dd"):
        sibs = [c for c in parent.children if c.tag in ("dt", "dd")]
        i = sibs.index(el)
        dt = el if el.tag == "dt" else next((s for s in reversed(sibs[:i]) if s.tag == "dt"), None)
        if dt is None:
            return None
        j = sibs.index(dt)
        dd = next((s for s in sibs[j + 1:j + 2] if s.tag == "dd"), None)
        end = (dd or dt).close_end
        return (dt.start, end) if end >= 0 else None
    return None


def _row_label(el: Element) -> str:
    """Подпись к ячейке (первая ячейка строки) или к описанию (термин перед ним)."""
    parent = el.parent
    if el.tag in ("td", "th") and parent is not None and parent.tag == "tr":
        first = next((c for c in parent.children if c.tag in ("td", "th")), None)
        return f"строка «{first.inner_text()[:40]}» " if first is not None and first is not el else ""
    if el.tag == "dd" and parent is not None:
        sibs = parent.children
        dt = next((s for s in reversed(sibs[:sibs.index(el)]) if s.tag == "dt"), None)
        return f"к «{dt.inner_text()[:40]}» " if dt is not None else ""
    return ""


def _context(el: Element) -> str:
    """Где стоит блок: ближайший контейнер с id или классом и заголовок этого контейнера; у ячейки таблицы и
    описания <dd> перед этим их подпись."""
    return _row_label(el) + _container(el)


def _container(el: Element) -> str:
    node = el.parent
    while node is not None and node.tag != "#root":
        if node.tag in CONTAINER_TAGS | {"body"} and (node.attrs.get("id") or node.attrs.get("class") or
                                                      node.tag in ("header", "footer", "main")):
            name = node.tag + (f"#{node.attrs['id']}" if node.attrs.get("id") else "") + \
                (f".{node.attrs['class'].split()[0]}" if node.attrs.get("class") else "")
            heading = next((c.inner_text() for c in node.children if c.tag in ("h1", "h2", "h3") and c is not el), "")
            return name + (f" «{heading[:40]}»" if heading else "")
        node = node.parent
    return "страница"


def _outside_text(source: str, el: Element) -> str:
    """Текст блока вне вложенных тегов (без пробелов по краям)."""
    parts, pos = [], el.open_end
    for c in el.children:
        parts.append(source[pos:c.start])
        pos = c.close_end if c.close_end >= 0 else c.open_end
    parts.append(source[pos:el.close_start])
    return "".join(parts).strip()


def inline_kind(source: str, el: Element) -> str:
    """Оформление внутри текстового блока (живой случай 25.11.2026: правка «© 2025» снесла <small>):
    plain: без тегов; wrap: весь текст в одном теге оформления (<small>…</small>), при правке тег остаётся;
    mixed: теги внутри текста (<strong>12 лет</strong> на рынке), новый текст передаётся с теми же тегами."""
    if not el.children:
        return "plain"
    if len(el.children) == 1 and el.children[0].tag != "br" and not _outside_text(source, el):
        return "wrap"
    return "mixed"


def _text_editable(el: Element, source: str = "") -> bool:
    if not el.closed:
        return False
    if not all(c.tag in INLINE_OK and not c.children for c in el.children):
        return False
    # смешанное оформление агент передаёт тегами без атрибутов: теги с атрибутами (class, style) так не вернуть
    return not source or inline_kind(source, el) != "mixed" or not any(c.attrs for c in el.children)


def inline_markup(source: str, el: Element) -> str:
    """Текст блока с простыми тегами оформления (без атрибутов), как его видит и возвращает агент."""
    out, pos = [], el.open_end
    for c in el.children:
        out.append(html.unescape(source[pos:c.start]))
        if c.tag == "br":
            out.append("<br>")
        else:
            out.append(f"<{c.tag}>{c.inner_text()}</{c.tag}>")
        pos = c.close_end if c.close_end >= 0 else c.open_end
    out.append(html.unescape(source[pos:el.close_start]))
    return re.sub(r"\s+", " ", "".join(out)).strip()


def text_value(source: str, el: Element) -> str:
    return inline_markup(source, el) if inline_kind(source, el) == "mixed" else el.inner_text()


def blocks(source: str) -> list[Block]:
    elements = parse(source)
    counters: dict[str, int] = {}
    out: list[Block] = []
    inside_list = set()
    for el in elements:
        if el.tag in LIST_TAGS:
            for c in el.children:
                inside_list.add(id(c))
    for el in elements:
        tag = el.tag
        if id(el) in inside_list and tag == "li":
            continue  # пункт списка меняется вместе со списком
        if meta_name(el):
            out.append(Block("meta-" + meta_name(el).replace(":", "-"), el, KIND["meta"], True, "в заголовке страницы"))
            continue
        if tag in TEXT_TAGS or tag in LIST_TAGS or tag == "img":
            kind = KIND.get(tag, "текст")
            if tag in LIST_TAGS:
                editable = el.closed and all(c.tag == "li" and c.closed and _text_editable(c, source)
                                             for c in el.children)
            elif tag == "img":
                editable = True
            else:
                editable = _text_editable(el, source)
        elif tag in CONTAINER_TAGS and (el.attrs.get("id") or el.attrs.get("class") or tag in ("header", "footer")):
            kind, editable = "контейнер", False
        else:
            continue
        if el.attrs.get("id"):
            block_id = f"#{el.attrs['id']}"
        else:  # номер считается только среди блоков без id: новый раздел с id не сдвигает прежние номера
            counters[tag] = counters.get(tag, 0) + 1
            block_id = f"{tag}-{counters[tag]}"
        out.append(Block(block_id, el, kind, editable, _context(el)))
    return out


def block_value(source: str, b: Block):
    el = b.el
    if el.tag in LIST_TAGS:
        return [text_value(source, c) for c in el.children if c.tag == "li"]
    if el.tag == "img":
        return {"подпись": el.attrs.get("alt", ""), "файл": el.attrs.get("src", "")}
    if el.tag == "meta":
        return el.attrs.get("content", "")
    if el.tag == "a":
        return {"текст": text_value(source, el), "адрес": el.attrs.get("href", "")}
    if b.kind == "контейнер":
        return {"скрыт": b.hidden}
    return text_value(source, el) if b.editable else el.inner_text()


# ---------------------------------------------------------------- CSS

ROOT_BLOCK = re.compile(r":root\s*\{(?P<body>[^}]*)\}", re.S)
VAR = re.compile(r"(?P<name>--[\w-]+)\s*:\s*(?P<value>[^;]+);")
VAR_KIND = (("color|accent|background|bg|text|border", "цвет"), ("radius|size|gap|width|height", "размер"),
            ("font", "шрифт"))


def css_vars(source: str) -> list[tuple[str, str, int, int]]:
    """Переменные :root: (имя, значение, начало значения, конец значения)."""
    out = []
    for block in ROOT_BLOCK.finditer(source):
        base = block.start("body")
        for m in VAR.finditer(block.group("body")):
            out.append((m.group("name"), m.group("value").strip(), base + m.start("value"), base + m.end("value")))
    return out


RULE = re.compile(r"(?P<sel>[^{}]+)\{(?P<body>[^{}]*)\}")
DECL = re.compile(r"(?P<prop>[\w-]+)\s*:\s*(?P<value>[^;]+)")
PROP_RU = {"background": "фон", "background-color": "фон", "color": "цвет текста", "border": "рамка",
           "border-left": "рамка слева", "border-color": "рамка", "border-radius": "скругление",
           "outline": "обводка", "fill": "заливка"}


def var_usage(source: str) -> dict[str, list[str]]:
    """Где используется каждая переменная: «селектор (свойство)», чтобы агент знал, что ещё изменится."""
    clean = re.sub(r"/\*.*?\*/", "", source, flags=re.S)
    usage: dict[str, list[str]] = {}
    for rule in RULE.finditer(clean):
        selector = re.sub(r"\s+", " ", rule.group("sel")).strip()
        if selector == ":root":
            continue
        for decl in DECL.finditer(rule.group("body")):
            for name in re.findall(r"var\(\s*(--[\w-]+)", decl.group("value")):
                prop = decl.group("prop").strip()
                usage.setdefault(name, []).append(f"{selector} ({PROP_RU.get(prop, prop)})")
    return usage


def _var_kind(name: str, value: str) -> str:
    if value.startswith("#") or value.startswith("rgb") or value.startswith("hsl"):
        return "цвет"
    for pattern, kind in VAR_KIND:
        if re.search(pattern, name):
            return kind
    return "значение"


# ---------------------------------------------------------------- карта

def _files(folder: Path) -> list[Path]:
    return sorted(p for p in folder.rglob("*") if p.is_file() and p.suffix.lower() in (".html", ".htm", ".css")
                  and not any(part.startswith(".") for part in p.relative_to(folder).parts))


ACTIONS_PAGE = [
    {"имя": "изменить блоки", "вид": "изменение", "риск": "запись", "источник": "код", "подтверждено": True,
     "как": {"операция": "edit"}},
    {"имя": "добавить раздел", "вид": "создание", "риск": "запись", "источник": "код", "подтверждено": True,
     "как": {"операция": "add"}},
    {"имя": "скрыть блоки", "вид": "изменение", "риск": "запись", "источник": "код", "подтверждено": True,
     "как": {"операция": "hide"}},
    {"имя": "показать блоки", "вид": "изменение", "риск": "запись", "источник": "код", "подтверждено": True,
     "как": {"операция": "show"}},
    {"имя": "откатить последнее изменение", "вид": "изменение", "риск": "запись", "источник": "код",
     "подтверждено": True, "как": {"операция": "undo"}},
]
ACTIONS_CSS = [
    {"имя": "изменить стили", "вид": "изменение", "риск": "запись", "источник": "код", "подтверждено": True,
     "как": {"операция": "css"}},
    {"имя": "назначить переменную элементу", "вид": "изменение", "риск": "запись", "источник": "код",
     "подтверждено": True, "как": {"операция": "bind"}},
    {"имя": "откатить последнее изменение", "вид": "изменение", "риск": "запись", "источник": "код",
     "подтверждено": True, "как": {"операция": "undo"}},
]


def _with_fragment(actions: list[dict]) -> list[dict]:
    """Действия файла + «заменить фрагмент» (в любом режиме) перед «откатить последнее изменение»."""
    import site_full
    return [dict(a) for a in actions[:-1]] + [dict(site_full.REPLACE_ACTION), dict(actions[-1])]


def _fragment_rule() -> dict:
    import site_full
    return dict(site_full.FRAGMENT_RULE)


def scan_page(path: Path, rel: str) -> dict:
    source = path.read_text(encoding="utf-8")
    fields = []
    for b in blocks(source):
        fields.append({"имя": b.id, "синоним": f"{b.kind} · {b.context}", "тип": b.kind, "обязательный": False,
                       "пд": False, "только_чтение": not b.editable,
                       **({"скрыт": True} if b.hidden else {})})
    title = next((b.el.inner_text() for b in blocks(source) if b.el.tag == "title"), rel)
    structure = json.dumps([(f["имя"], f["тип"], f["только_чтение"]) for f in fields], ensure_ascii=False)
    return {"имя": rel, "вид": "страница сайта", "синоним": f"страница {rel}", "состояние": "черновик",
            "поля": fields, "действия": _with_fragment(ACTIONS_PAGE),
            "правила": [_fragment_rule(),
                {"текст": "текст блока без разметки: теги и скрипты не вставляются, символы экранируются; "
                          "допустимы только теги оформления без атрибутов (<strong>, <b>, <em>, <i>, <small>, "
                          "<span>, <u>, <mark>, <br>). Если весь текст блока в одном таком теге, он сохраняется "
                          "сам; если теги внутри текста (значение блока показано с ними), новый текст передаётся "
                          "с теми же тегами", "источник": "код", "проверено": True},
                {"текст": f"текст блока не длиннее {MAX_TEXT} знаков, в списке не больше {MAX_ITEMS} пунктов",
                 "источник": "код", "проверено": True},
                {"текст": "адрес ссылки: http(s)://, относительный путь, #раздел, mailto:, tel:",
                 "источник": "код", "проверено": True},
                {"текст": "блоки только для чтения (с вложенной разметкой) можно лишь скрыть или показать",
                 "источник": "код", "проверено": True},
                {"текст": "картинка: файл, который уже есть в папке сайта, или адрес https://; новые фото кладёт "
                          "в папку человек", "источник": "код", "проверено": True},
                {"текст": f"новый раздел: заголовок, абзац и до {MAX_IMAGES} картинок (файлы из папки или "
                          "заглушки «Фото скоро»), вставляется после раздела-контейнера; другую разметку "
                          "агент не создаёт", "источник": "код", "проверено": True},
            ],
            "описание": {"назначение": f"Страница «{title}»: блоков {len(fields)} "
                                       f"({', '.join(sorted({f['тип'] for f in fields}))})."},
            "хеш": hashlib.sha256(structure.encode()).hexdigest()[:16]}


def scan_css(path: Path, rel: str) -> dict:
    source = path.read_text(encoding="utf-8")
    usage = var_usage(source)
    fields = []
    for name, value, _, _ in css_vars(source):
        used = usage.get(name, [])
        where = f" · используется: {'; '.join(used)}" if used else " · не используется"
        fields.append({"имя": name, "синоним": f"{_var_kind(name, value)} {name}{where}",
                       "тип": _var_kind(name, value), "обязательный": False, "пд": False, "только_чтение": False,
                       "используется": used})
    structure = json.dumps([f["имя"] for f in fields])
    return {"имя": rel, "вид": "стили сайта", "синоним": f"оформление {rel}", "состояние": "черновик",
            "поля": fields, "действия": _with_fragment(ACTIONS_CSS),
            "правила": [{"текст": "цвет: #rrggbb, #rgb, rgb(...), hsl(...) или имя цвета CSS", "источник": "код",
                         "проверено": True}, _fragment_rule(),
                        {"текст": "новая переменная: имя --латиница-и-дефисы, добавляется в :root («изменить стили» "
                                  "с новым именем); «назначить переменную элементу» переводит одно свойство цвета "
                                  "одного селектора на свою переменную, остальные элементы не меняются",
                         "источник": "код", "проверено": True},
                        {"текст": "элементы с цветом: " + ("; ".join(color_rules(source)) or "нет"),
                         "источник": "код", "проверено": True}],
            "описание": {"назначение": f"Оформление сайта: переменные {', '.join(f['имя'] for f in fields)}"
                                       if fields else "Оформление сайта: переменных :root нет"},
            "хеш": hashlib.sha256(structure.encode()).hexdigest()[:16]}


def scan_folder(folder: Path, system_id: str = "site", title: str = "Сайт (папка с файлами)",
                preview: str = "", full: bool = False) -> dict:
    import site_full

    objects, errors = {}, {}
    for path in _files(folder):
        rel = path.relative_to(folder).as_posix()
        try:
            obj = scan_page(path, rel) if path.suffix.lower() in (".html", ".htm") else scan_css(path, rel)
        except (OSError, UnicodeDecodeError, ValueError) as exc:
            errors[rel] = f"{type(exc).__name__}: {exc}"
            continue
        if full:  # полный доступ: файл можно читать целиком и менять как текст
            undo = obj["действия"].pop()  # «откатить последнее изменение» остаётся последним
            obj["действия"] += [dict(a) for a in site_full.FULL_ACTIONS_FILE] + [undo]
            obj["правила"] += [dict(r) for r in site_full.FULL_RULES]
        objects[rel] = obj
    if full:
        for path in site_full.site_files_all(folder):
            rel = path.relative_to(folder).as_posix()
            if rel not in objects and path.suffix.lower() in site_full.FULL_EXT:
                objects[rel] = site_full.text_object(rel)
    objects[site_full.FOLDER_OBJECT] = site_full.folder_object(folder, full)
    links = []
    for rel, obj in objects.items():
        if obj["вид"] == "страница сайта":
            source = (folder / rel).read_text(encoding="utf-8")
            for el in parse(source):
                if el.tag == "link" and el.attrs.get("href") in objects:
                    links.append({"от": rel, "к": el.attrs["href"], "связь": "оформление", "через": "link rel=stylesheet"})
    data = {"версия_формата": map_format.FORMAT_VERSION,
            "система": {"id": system_id, "тип": "site_files", "название": title, "адрес": str(folder),
                        "просмотр": preview, "построена": datetime.now().isoformat(timespec="seconds"),
                        "разведчик": "site_files 1.0", "полный_доступ": full},
            "объекты": objects, "связи": links}
    if errors:
        data["ошибки_чтения"] = errors
    return data


def folder_stamp(folder: Path) -> tuple:
    """Все файлы сайта (кроме скрытых): имя, время изменения, размер."""
    return tuple((p.relative_to(folder).as_posix(), p.stat().st_mtime_ns, p.stat().st_size)
                 for p in sorted(folder.rglob("*")) if p.is_file()
                 and not any(part.startswith(".") for part in p.relative_to(folder).parts))


class MapCache:
    """Карта папки сайта; пересобирается при изменении файлов (в том числе после правок исполнителя)."""

    def __init__(self, folder: Path, map_path: Path, system_id: str = "site", title: str = "Сайт (папка с файлами)",
                 preview: str = "", full=None) -> None:
        self.folder, self.map_path = Path(folder), Path(map_path)
        self.system_id, self.title, self.preview = system_id, title, preview
        self.full = full or (lambda: False)  # включён ли полный доступ (читается из реестра при каждом обращении)
        self._lock = threading.Lock()
        self._data: dict | None = None
        self._stamp = None

    def get(self) -> dict:
        with self._lock:
            if not self.folder.is_dir():
                raise FileNotFoundError(f"Папка сайта не найдена: {self.folder}")
            full = bool(self.full())
            stamp = (folder_stamp(self.folder), full)
            if self._data is None or stamp != self._stamp:
                data = scan_folder(self.folder, self.system_id, self.title, self.preview, full)
                self.map_path.parent.mkdir(parents=True, exist_ok=True)
                tmp = self.map_path.with_name(f"{self.map_path.name}.{os.getpid()}.tmp")
                tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
                tmp.replace(self.map_path)
                self._data, self._stamp = data, stamp
            return self._data


# ---------------------------------------------------------------- чтение

def read_page(folder: Path, rel: str, only: list[str] | None = None, full: bool = False) -> dict:
    from docs_scout import mask_pd
    import site_full

    if only and "весь файл" in [x.strip().lower() for x in only]:  # остальные имена при этом не мешают
        if not full and Path(rel).suffix.lower() not in (".html", ".htm", ".css"):
            raise SiteError("Этот файл целиком читается только в режиме полного доступа "
                            "(включает человек в «Системах»)")
        return site_full.read_whole(folder, rel)
    if rel == site_full.FOLDER_OBJECT:
        return {"файл": rel, "файлы": [p.relative_to(folder).as_posix() for p in site_full.site_files_all(folder)],
                "резервные_копии": site_full.list_backups(folder)[:10]}
    path = _safe_path(folder, rel)
    if path.suffix.lower() not in (".html", ".htm", ".css"):
        if not full:
            raise SiteError(f"{rel}: читается только в режиме полного доступа")
        return site_full.read_whole(folder, rel)
    source = path.read_text(encoding="utf-8")
    if path.suffix.lower() == ".css":
        values = {name: value for name, value, _, _ in css_vars(source) if not only or name in only}
        return {"файл": rel, "переменные": values}
    found = {b.id: b for b in blocks(source)}
    unknown = [x for x in (only or []) if x not in found]
    if unknown:
        return {"ошибка": f"На странице нет блоков: {', '.join(unknown)}", "блоки": list(found)}
    out = []
    for b in found.values():
        if only and b.id not in only:
            continue
        value = block_value(source, b)
        if isinstance(value, str):
            value = mask_pd(value, strict=False)
        elif isinstance(value, list):
            value = [mask_pd(v, strict=False) for v in value]
        out.append({"блок": b.id, "вид": b.kind, "где": b.context, "значение": value,
                    **({"скрыт": True} if b.hidden else {}), **({"только_чтение": True} if not b.editable else {})})
    return {"файл": rel, "блоков": len(out), "блоки": out}


MAX_FOUND = 20


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip().lower()


CSS_COMMENT = re.compile(r"/\*.*?\*/", re.S)


def find(folder: Path, query: str, files: list[str] | None = None) -> dict:
    """Где на сайте текст: файл, блок, место и точный HTML блока (для «заменить фрагмент»).
    HTML: текст блоков (самый вложенный блок с совпадением; контейнеры не берутся), в том числе заголовок вкладки
    <title> и описания meta (description, og:… : видны в поиске и при пересылке ссылки); CSS: правила и комментарии,
    где встречается текст. Телефоны и e-mail скрыты, как при чтении (такой фрагмент для замены не подходит)."""
    from docs_scout import mask_pd
    import site_full

    q = _norm(str(query or ""))
    if not q:
        raise SiteError("Нужен текст для поиска")
    names = files or [p.relative_to(folder).as_posix() for p in _files(folder)]
    found: list[dict] = []
    for rel in names:
        path = _safe_path(folder, rel)
        source = path.read_text(encoding="utf-8")
        if path.suffix.lower() in (".html", ".htm"):
            hits = [b for b in blocks(source) if b.kind != "контейнер"
                    and (q in _norm(b.el.inner_text()) or q in _norm(str(block_value(source, b))))]
            inner = [b for b in hits if not any(o is not b and o.el.start >= b.el.start
                                                and o.el.close_end <= b.el.close_end for o in hits)]
            for b in inner:
                end = b.el.close_end if b.el.close_end >= 0 else b.el.open_end
                start, end = row_span(b.el) or (b.el.start, end)  # у ячейки и термина вся строка
                found.append({"файл": rel, "блок": b.id, "вид": b.kind, "где": b.context,
                              "фрагмент": mask_pd(site_full._short(source[start:end]), strict=False),
                              **({"только_чтение": True} if not b.editable else {})})
        elif path.suffix.lower() == ".css":
            for m in RULE.finditer(source):  # по исходному тексту: фрагмент должен совпадать с файлом точно
                rule = re.sub(r"^(?:\s*/\*.*?\*/)*\s*", "", m.group(0), flags=re.S)  # комментарии перед правилом
                if q in _norm(rule):
                    sel = re.sub(r"\s+", " ", re.sub(r"/\*.*?\*/", "", m.group("sel"), flags=re.S)).strip()
                    found.append({"файл": rel, "блок": sel, "вид": "правило стилей",
                                  "фрагмент": site_full._short(rule.strip())})
            for m in CSS_COMMENT.finditer(source):  # комментарии посетителям не видны, но это тоже упоминание
                if q in _norm(m.group(0)):
                    found.append({"файл": rel, "блок": "комментарий", "вид": "комментарий в стилях",
                                  "где": "посетителям не виден", "фрагмент": site_full._short(m.group(0))})
    total = len(found)
    return {"запрос": query, "всего": total, "найдено": found[:MAX_FOUND],
            **({"замечание": f"показаны первые {MAX_FOUND}"} if total > MAX_FOUND else {}),
            **({"подсказка": "ничего не найдено: попробуйте другое слово или часть фразы"} if not total else {})}


# ---------------------------------------------------------------- исполнитель

PICK_TEXT = 60  # символов текста блока в ссылке для чата


def _box_title(el: Element) -> str:
    """Подпись большого блока: первый заголовок внутри, иначе начало текста."""
    stack = list(el.children)
    while stack:
        node = stack.pop(0)
        if node.tag in ("h1", "h2", "h3", "h4") and node.inner_text():
            return node.inner_text()
        stack.extend(node.children)
    return el.inner_text()


def pick(folder: Path, rel: str, tag: str, text: str, nth: int = 0, cls: str = "", el_id: str = "") -> dict | None:
    """Блок под Alt + кликом в просмотре (план_выбор_блока.md): самые узкие блоки страницы с этим текстом, как в
    site_find (пункт списка -> блок списка); при нескольких сначала с тем же тегом, затем nth-й по порядку.
    Картинка: tag «img», text = src. Большой блок (контейнер: раздел, карточка): по el_id или по классу cls,
    nth-й среди таких же без id. Пока правка не принята, берётся черновик страницы. None: не найдено."""
    from docs_scout import mask_pd

    path = draft_file(folder, rel) or _safe_path(folder, rel)
    if path.suffix.lower() not in (".html", ".htm"):
        return None
    source = path.read_text(encoding="utf-8")
    want = _norm(text)
    if tag in CONTAINER_TAGS:
        boxes = [b for b in blocks(source) if b.kind == "контейнер" and b.el.tag == tag]
        if el_id:
            hits = [b for b in boxes if b.el.attrs.get("id") == el_id]
        else:
            same = " ".join(str(cls).split())
            hits = [b for b in boxes if not b.el.attrs.get("id") and " ".join(b.el.attrs.get("class", "").split()) == same]
        if not hits:
            return None
        b = hits[max(0, min(nth, len(hits) - 1))]
        title = re.sub(r"\s+", " ", _box_title(b.el)).strip()
        return {"файл": rel, "блок": b.id, "вид": b.kind, "где": b.context, "текст": mask_pd(title, strict=False)}
    if not want:
        return None
    if tag == "img":
        hits = [b for b in blocks(source) if b.el.tag == "img" and _norm(b.el.attrs.get("src", "")) == want]
        value = text
    else:
        found = [b for b in blocks(source) if b.kind != "контейнер" and b.el.tag != "title"
                 and want in _norm(b.el.inner_text())]
        inner = [b for b in found if not any(o is not b and o.el.start >= b.el.start
                                             and o.el.close_end <= b.el.close_end for o in found)]
        hits = [b for b in inner if b.el.tag == tag] or inner
        value = None
    if not hits:
        return None
    b = hits[max(0, min(nth, len(hits) - 1))]
    value = value or re.sub(r"\s+", " ", b.el.inner_text()).strip()
    return {"файл": rel, "блок": b.id, "вид": b.kind, "где": b.context, "текст": mask_pd(value, strict=False)}


def pick_text(p: dict) -> str:
    """Ссылка на блок для поля ввода ассистента: «файл, вид блок «текст»: »."""
    text = p["текст"] if len(p["текст"]) <= PICK_TEXT else p["текст"][:PICK_TEXT].rstrip() + "…"
    return f"{p['файл']}, {p['вид']} {p['блок']} «{text}»: "


def _safe_path(folder: Path, rel: str) -> Path:
    path = (folder / rel).resolve()
    root = folder.resolve()
    if root not in path.parents or any(part.startswith(".") for part in path.relative_to(root).parts):
        raise SiteError(f"Файл {rel} вне папки сайта")
    if not path.is_file():
        raise SiteError(f"Нет файла {rel}")
    return path


def _clean_text(value, what: str) -> str:
    if not isinstance(value, (str, int, float)):
        raise SiteError(f"{what}: ожидается текст")
    text = re.sub(r"\s+", " ", str(value)).strip()
    if len(text) > MAX_TEXT:
        raise SiteError(f"{what}: текст длиннее {MAX_TEXT} знаков")
    return text


def _check_url(url: str, what: str) -> str:
    url = str(url).strip()
    if not url or not SAFE_URL.match(url) or re.match(r"^\s*(javascript|data|vbscript):", url, re.I):
        raise SiteError(f"{what}: недопустимый адрес «{url}»")
    return url


def _set_attr(tag_text: str, name: str, value: str | None) -> str:
    """Заменить, добавить (value) или убрать (None) атрибут в тексте открывающего тега."""
    pattern = re.compile(rf'(\s{name})(\s*=\s*("[^"]*"|\'[^\']*\'|[^\s>]+))?(?=[\s/>])', re.I)
    if pattern.search(tag_text):
        if value is None:
            return pattern.sub("", tag_text, count=1)
        return pattern.sub(f' {name}="{html.escape(value, quote=True)}"', tag_text, count=1)
    if value is None:
        return tag_text
    end = len(tag_text) - (2 if tag_text.endswith("/>") else 1)
    attr = f" {name}" if value == "" else f' {name}="{html.escape(value, quote=True)}"'
    return tag_text[:end] + attr + tag_text[end:]


INLINE_NAMES = sorted(INLINE_OK - {"br"})
INLINE_TOKEN = re.compile(r"<(/?)(" + "|".join(INLINE_NAMES) + r")>|<br\s*/?>", re.I)


def _markup_inner(text: str, what: str) -> str:
    """Текст с простыми тегами оформления без атрибутов -> HTML; любой другой тег отклоняется."""
    if re.search(r"<\s*/?\s*[a-zA-Z!]", INLINE_TOKEN.sub("", text)):
        raise SiteError(f"{what}: в тексте можно только теги оформления без атрибутов: "
                        + ", ".join(f"<{n}>" for n in INLINE_NAMES) + ", <br>")
    out, stack, pos = [], [], 0
    for m in INLINE_TOKEN.finditer(text):
        out.append(html.escape(text[pos:m.start()], quote=False))
        pos = m.end()
        if m.group(2) is None:
            out.append("<br>")
            continue
        name = m.group(2).lower()
        if m.group(1):
            if not stack or stack.pop() != name:
                raise SiteError(f"{what}: тег </{name}> не закрывает открытый тег")
        else:
            if stack:
                raise SiteError(f"{what}: теги оформления нельзя вкладывать друг в друга")
            stack.append(name)
        out.append(m.group(0).lower())
    if stack:
        raise SiteError(f"{what}: тег <{stack[-1]}> не закрыт")
    out.append(html.escape(text[pos:], quote=False))
    return "".join(out)


def render_text(source: str, el: Element | None, text: str, what: str) -> str:
    """Новое содержимое текстового блока с сохранением оформления.
    Есть теги в тексте: проверенные теги оформления; весь прежний текст в одном теге (<small>): новый текст
    внутри того же тега; теги внутри прежнего текста, а в новом их нет: отказ (иначе оформление пропадёт)."""
    kind = inline_kind(source, el) if el is not None else "plain"
    if kind == "wrap":
        wrap = el.children[0]
        m = re.fullmatch(rf"<{wrap.tag}>(.*)</{wrap.tag}>", text, re.I | re.S)
        inner = m.group(1).strip() if m else text
        if not INLINE_TOKEN.search(inner):
            return (source[el.open_end:wrap.open_end] + html.escape(inner, quote=False)
                    + source[wrap.close_start:el.close_start])
    if INLINE_TOKEN.search(text):
        return _markup_inner(text, what)
    if kind == "mixed":
        raise SiteError(f"{what}: в тексте блока есть оформление ({inline_markup(source, el)}); передайте новый "
                        "текст с теми же тегами, иначе оформление пропадёт")
    return html.escape(text, quote=False)


def _list_inner(source: str, el: Element, items: list[str], what: str = "список") -> str:
    lis = [c for c in el.children if c.tag == "li"]
    indent = ""
    closing = ""
    if lis:
        before = source[el.open_end:lis[0].start]
        indent = before[before.rfind("\n"):] if "\n" in before else before
        closing = source[lis[-1].close_end:el.close_start]
    return "".join(f"{indent}<li>{render_text(source, lis[i] if i < len(lis) else None, t, f'{what}, пункт {i + 1}')}</li>"
                   for i, t in enumerate(items)) + closing


IMAGE_EXT = (".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif")


def _check_image(folder: Path | None, src, what: str) -> str:
    """Картинка: адрес https:// или файл, который есть в папке сайта (иначе на сайте будет сломанная картинка)."""
    src = _check_url(src, what)
    if re.match(r"^https?://", src, re.I):
        return src
    if folder is not None:
        rel = src.split("?")[0].split("#")[0].lstrip("/")
        path = (folder / rel).resolve()
        root = folder.resolve()
        if root not in path.parents or not path.is_file():
            files = sorted(p.relative_to(folder).as_posix() for p in folder.rglob("*")
                           if p.suffix.lower() in IMAGE_EXT and not any(x.startswith(".") for x in
                                                                         p.relative_to(folder).parts))
            raise SiteError(f"{what}: файла «{src}» нет в папке сайта; есть: {', '.join(files) or 'картинок нет'}. "
                            "Новую картинку сначала нужно положить в папку сайта (это делает человек)")
        if path.suffix.lower() not in IMAGE_EXT:
            raise SiteError(f"{what}: «{src}» не картинка")
    return src


def plan_edits(source: str, op: str, values: dict, folder: Path | None = None) -> tuple[list[tuple[int, int, str]], list[dict]]:
    """Замены (начало, конец, новый текст) и описание «было -> стало» для карточки подтверждения."""
    found = {b.id: b for b in blocks(source)}
    if op in ("hide", "show"):
        ids = values.get("блоки") or [k for k, v in values.items() if v]
        if isinstance(ids, str):
            ids = [ids]
        targets = list(ids)
    else:
        targets = list(values)
    if not targets:
        raise SiteError("Не указаны блоки")
    unknown = [t for t in targets if t not in found]
    if unknown:
        raise SiteError(f"На странице нет блоков: {', '.join(unknown)}; есть: {', '.join(found)}")
    edits, report = [], []
    for block_id in targets:
        b = found[block_id]
        el = b.el
        before = block_value(source, b)
        if op in ("hide", "show"):
            if b.hidden == (op == "hide"):
                continue  # блок уже скрыт (показан): правка не нужна (живой запрос 25.11.2026: «скрыт -> скрыт»)
            tag_text = source[el.start:el.open_end]
            new_tag = _set_attr(tag_text, "hidden", "" if op == "hide" else None)
            if new_tag != tag_text:
                edits.append((el.start, el.open_end, new_tag))
            report.append({"блок": block_id, "было": "скрыт" if b.hidden else "виден",
                           "стало": "скрыт" if op == "hide" else "виден"})
            continue
        if not b.editable:
            raise SiteError(f"Блок {block_id} ({b.kind}) нельзя изменить: внутри вложенная разметка, "
                            "его можно только скрыть или показать")
        value = values[block_id]
        if el.tag in LIST_TAGS:
            items = value.split("\n") if isinstance(value, str) else value
            if not isinstance(items, list):
                raise SiteError(f"{block_id}: ожидается список пунктов")
            items = [_clean_text(i, block_id) for i in items if str(i).strip()]
            if not items or len(items) > MAX_ITEMS:
                raise SiteError(f"{block_id}: в списке должно быть от 1 до {MAX_ITEMS} пунктов")
            edits.append((el.open_end, el.close_start, _list_inner(source, el, items, block_id)))
            report.append({"блок": block_id, "было": before, "стало": items})
        elif el.tag == "meta":
            text = _clean_text(value, block_id)
            if not text:
                raise SiteError(f"{block_id}: пустое описание")
            edits.append((el.start, el.open_end, _set_attr(source[el.start:el.open_end], "content", text)))
            report.append({"блок": block_id, "было": before, "стало": text})
        elif el.tag == "img":
            value = value if isinstance(value, dict) else {"подпись": value}
            tag_text = source[el.start:el.open_end]
            after = dict(before)
            if "подпись" in value:
                after["подпись"] = _clean_text(value["подпись"], f"{block_id}: подпись")
                tag_text = _set_attr(tag_text, "alt", after["подпись"])
            if "файл" in value:
                after["файл"] = _check_image(folder, value["файл"], f"{block_id}: файл")
                tag_text = _set_attr(tag_text, "src", after["файл"])
            edits.append((el.start, el.open_end, tag_text))
            report.append({"блок": block_id, "было": before, "стало": after})
        elif el.tag == "a":
            value = value if isinstance(value, dict) else {"текст": value}
            after = dict(before)
            if "адрес" in value:
                after["адрес"] = _check_url(value["адрес"], f"{block_id}: адрес")
                edits.append((el.start, el.open_end, _set_attr(source[el.start:el.open_end], "href", after["адрес"])))
            if "текст" in value:
                after["текст"] = _clean_text(value["текст"], block_id)
                if not after["текст"]:
                    raise SiteError(f"{block_id}: пустой текст ссылки")
                edits.append((el.open_end, el.close_start, render_text(source, el, after["текст"], block_id)))
            report.append({"блок": block_id, "было": before, "стало": after})
        else:
            text = _clean_text(value, block_id)
            if not text:
                raise SiteError(f"{block_id}: пустой текст; чтобы убрать блок, используйте «скрыть блоки»")
            edits.append((el.open_end, el.close_start, render_text(source, el, text, block_id)))
            report.append({"блок": block_id, "было": before, "стало": text})
    return edits, report


PLACEHOLDER = "placeholder.svg"
PLACEHOLDER_SVG = """<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">
  <rect width="400" height="300" rx="12" fill="#eef1f5" stroke="#c9d0da" stroke-width="2" stroke-dasharray="10 8"/>
  <g fill="none" stroke="#9aa4b2" stroke-width="10" stroke-linejoin="round">
    <rect x="140" y="105" width="120" height="85" rx="10"/><circle cx="200" cy="147" r="24"/>
  </g>
  <text x="200" y="235" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="22" fill="#687385">Фото скоро</text>
</svg>
"""
MAX_IMAGES = 8


def plan_section(source: str, values: dict, folder: Path | None
                 ) -> tuple[list[tuple[int, int, str]], list[dict], list[str], dict[str, str]]:
    """Новый раздел из безопасного шаблона: заголовок, абзац, картинки (файлы из папки или заглушки).
    Вставляется после указанного контейнера (по умолчанию после последнего раздела section)."""
    title = _clean_text(values.get("заголовок", ""), "заголовок раздела")
    if not title:
        raise SiteError("Для нового раздела нужен «заголовок»")
    text = _clean_text(values.get("текст", ""), "текст раздела")
    images = values.get("картинки", 0)
    if isinstance(images, (int, float)) or (isinstance(images, str) and images.strip().isdigit()):
        count = int(images)
        if not 0 <= count <= MAX_IMAGES:
            raise SiteError(f"Заглушек от 0 до {MAX_IMAGES}")
        caption = _clean_text(values.get("подпись", "") or f"{title}: фото скоро", "подпись картинок")
        images = [{"подпись": f"{caption} {i + 1}" if count > 1 else caption, "файл": PLACEHOLDER}
                  for i in range(count)]
    if not isinstance(images, list) or len(images) > MAX_IMAGES:
        raise SiteError(f"«картинки»: число заглушек или список до {MAX_IMAGES} картинок {{подпись, файл}}")
    files: dict[str, str] = {}
    pictures = []
    for i, img in enumerate(images, 1):
        img = img if isinstance(img, dict) else {"файл": img}
        src = img.get("файл") or PLACEHOLDER
        if src == PLACEHOLDER and folder is not None and not (folder / PLACEHOLDER).is_file():
            files[PLACEHOLDER] = PLACEHOLDER_SVG  # заглушку создаёт исполнитель вместе с разделом
        else:
            src = _check_image(folder, src, f"картинка {i}")
        pictures.append((src, _clean_text(img.get("подпись", "") or f"{title} {i}", f"подпись картинки {i}")))

    all_blocks = blocks(source)
    found = {b.id: b for b in all_blocks}
    target_id = values.get("после")
    if target_id:
        if target_id not in found:
            raise SiteError(f"Нет блока «{target_id}»; разделы: "
                            f"{', '.join(b.id for b in all_blocks if b.kind == 'контейнер')}")
        target = found[target_id]
        if target.kind != "контейнер" or not target.el.closed:
            raise SiteError(f"«после» должен быть разделом-контейнером, а «{target_id}» это {target.kind}")
    else:
        sections = [b for b in all_blocks if b.el.tag == "section" and b.el.closed]
        if not sections:
            raise SiteError("На странице нет разделов section: укажите «после» (номер контейнера)")
        target = sections[-1]
    el = target.el
    line_start = source.rfind("\n", 0, el.start) + 1
    indent = re.match(r"[ \t]*", source[line_start:el.start]).group(0)
    existing = {b.el.attrs.get("id") for b in all_blocks}
    n = 1
    while f"razdel-{n}" in existing:
        n += 1
    sid = f"razdel-{n}"
    e = html.escape
    lines = [f'<section id="{sid}">', f'  <h2 id="{sid}-title">{e(title, quote=False)}</h2>']
    if text:
        lines.append(f'  <p id="{sid}-text">{e(text, quote=False)}</p>')
    if pictures:
        lines.append(f'  <div class="gallery" id="{sid}-gallery" style="display:flex;flex-wrap:wrap;gap:12px">')
        for i, (src, alt) in enumerate(pictures, 1):
            lines.append(f'    <img id="{sid}-img{i}" src="{e(src)}" alt="{e(alt)}" style="width:200px;margin:0">')
        lines.append("  </div>")
    lines.append("</section>")
    block = "\n\n" + "\n".join(indent + line for line in lines)
    new_ids = [f"#{sid}", f"#{sid}-title"] + ([f"#{sid}-text"] if text else []) + \
        ([f"#{sid}-gallery"] if pictures else []) + [f"#{sid}-img{i}" for i in range(1, len(pictures) + 1)]
    report = [{"блок": f"#{sid}", "было": "нет раздела",
               "стало": {"заголовок": title, **({"текст": text} if text else {}),
                         **({"картинки": ", ".join(a for _, a in pictures)} if pictures else {})},
               "после": target.id}]
    return [(el.close_end, el.close_end, block)], report, new_ids, files


def plan_css(source: str, values: dict) -> tuple[list[tuple[int, int, str]], list[dict]]:
    found = {name: (value, s, e) for name, value, s, e in css_vars(source)}
    edits, report = [], []
    if not values:
        raise SiteError("Не указаны переменные")
    for name, value in values.items():
        name = name if name.startswith("--") else f"--{name}"
        new = _css_value(name, value)
        if name not in found:
            edits.append(_new_var(source, name, new))
            report.append({"переменная": name, "было": "нет переменной", "стало": new,
                           "затронет": ["пока нигде не используется (новая переменная)"]})
            continue
        if _var_kind(name, found[name][0]) == "цвет" and not COLOR.match(new):
            raise SiteError(f"{name}: «{new}» не похоже на цвет (#rrggbb, rgb(...), имя цвета)")
        edits.append((found[name][1], found[name][2], new))
        report.append({"переменная": name, "было": found[name][0], "стало": new,
                       "затронет": var_usage(source).get(name, [])})
    return edits, report


VAR_NAME = re.compile(r"^--[a-z][a-z0-9-]{1,30}$")
COLOR_PROPS = ("background", "background-color", "color", "border-color", "border-left-color", "outline-color", "fill")


def _css_value(name: str, value) -> str:
    new = str(value).strip()
    if not new or len(new) > 60 or re.search(r"[;{}<>\\]|url\(|expression|@import", new, re.I):
        raise SiteError(f"{name}: недопустимое значение «{new}»")
    return new


def _new_var(source: str, name: str, value: str) -> tuple[int, int, str]:
    """Вставка новой переменной в конец первого блока :root (с отступом как у последней переменной)."""
    if not VAR_NAME.match(name):
        raise SiteError(f"Имя новой переменной «{name}»: нужно --латиница-цифры-дефисы, например --hero-bg")
    if _var_kind(name, value) == "цвет" or value.startswith(("#", "rgb", "hsl")):
        if not COLOR.match(value):
            raise SiteError(f"{name}: «{value}» не похоже на цвет (#rrggbb, rgb(...), имя цвета)")
    block = ROOT_BLOCK.search(source)
    if block is None:
        raise SiteError("В файле стилей нет блока :root для переменных")
    body = block.group("body")
    indent = re.findall(r"\n([ \t]*)--", body)
    pad = indent[-1] if indent else "  "
    pos = block.end("body")
    tail = "" if body.endswith("\n") else "\n"
    return pos, pos, f"{tail}{pad}{name}: {value};\n"


def color_rules(source: str) -> list[str]:
    """Элементы стилей с цветом: «селектор (свойство: значение)» для подсказки агенту."""
    clean = re.sub(r"/\*.*?\*/", "", source, flags=re.S)
    out = []
    for rule in RULE.finditer(clean):
        selector = re.sub(r"\s+", " ", rule.group("sel")).strip()
        if selector == ":root" or selector.startswith("@"):
            continue
        for decl in DECL.finditer(rule.group("body")):
            prop, value = decl.group("prop").strip(), decl.group("value").strip()
            if prop in COLOR_PROPS or (prop.startswith("border") and "var(" in value):
                out.append(f"{selector} ({prop}: {value})")
    return out


def plan_bind(source: str, values: dict) -> tuple[list[tuple[int, int, str]], list[dict]]:
    """Одно свойство цвета одного селектора берёт значение из своей переменной (новой или имеющейся).
    {"селектор": ".hero", "свойство": "background", "переменная": "--hero-bg", "значение": "#cc2222"}:
    в :root добавляется --hero-bg (если её нет), в правиле .hero вместо var(--accent) ставится var(--hero-bg)."""
    selector = re.sub(r"\s+", " ", str(values.get("селектор", ""))).strip()
    prop = str(values.get("свойство", "")).strip().lower()
    name = str(values.get("переменная", "")).strip()
    name = name if name.startswith("--") or not name else f"--{name}"
    if not selector or not prop or not name:
        raise SiteError("Нужны «селектор», «свойство» и «переменная», например "
                        "{\"селектор\": \".hero\", \"свойство\": \"background\", \"переменная\": \"--hero-bg\", "
                        "\"значение\": \"#cc2222\"}")
    if not (prop in COLOR_PROPS or prop in ("border", "border-left", "border-right", "border-top", "border-bottom",
                                            "outline")):
        raise SiteError(f"Свойство «{prop}» не цветовое; можно: {', '.join(COLOR_PROPS)}, border, border-left, outline")
    found = {n: v for n, v, _, _ in css_vars(source)}
    edits, report = [], []
    if name not in found:
        if "значение" not in values:
            raise SiteError(f"Переменной {name} нет: укажите «значение», и она будет создана")
        value = _css_value(name, values["значение"])
        edits.append(_new_var(source, name, value))
        report.append({"переменная": name, "было": "нет переменной", "стало": value})
    elif "значение" in values:
        raise SiteError(f"Переменная {name} уже есть ({found[name]}): её значение меняется действием «изменить стили»")
    target = None
    for rule in RULE.finditer(source):
        sel = re.sub(r"\s+", " ", re.sub(r"/\*.*?\*/", "", rule.group("sel"), flags=re.S)).strip()
        if sel == selector:
            target = rule
            break
    if target is None:
        known = [re.sub(r"\s+", " ", r.group("sel")).strip() for r in RULE.finditer(re.sub(r"/\*.*?\*/", "", source,
                                                                                         flags=re.S))]
        raise SiteError(f"В стилях нет селектора «{selector}»; есть: {', '.join(k for k in known if k != ':root')}")
    body_start = target.start("body")
    decl = next((d for d in DECL.finditer(target.group("body")) if d.group("prop").strip().lower() == prop), None)
    ref = f"var({name})"
    place = f"{selector} ({PROP_RU.get(prop, prop)})"
    if decl is None:
        if prop not in COLOR_PROPS:
            raise SiteError(f"У «{selector}» нет свойства «{prop}»")
        body = target.group("body")
        indent = re.findall(r"\n([ \t]*)\S", body)
        pad = indent[-1] if indent else "  "
        pos = target.end("body")
        sep = "" if body.rstrip().endswith(";") or not body.strip() else ";"
        edits.append((pos, pos, f"{sep}\n{pad}{prop}: {ref};\n" if "\n" in body else f"{sep} {prop}: {ref}; "))
        report.append({"блок": place, "было": "не задано", "стало": ref, "затронет": [selector]})
        return edits, report
    old = decl.group("value").strip()
    start = body_start + decl.start("value")
    end = start + len(decl.group("value").rstrip())
    used = re.search(r"var\(\s*--[\w-]+\s*(,[^)]*)?\)", old)
    if used:
        new_value = old[:used.start()] + ref + old[used.end():]
    elif COLOR.match(old):
        new_value = ref
    elif prop in COLOR_PROPS:
        new_value = ref
    else:
        raise SiteError(f"В «{selector} {{ {prop}: {old} }}» нет цвета, который можно заменить переменной")
    if new_value == old:
        raise SiteError(f"«{selector}» уже использует {ref}")
    edits.append((start, end, new_value))
    report.append({"блок": place, "было": old, "стало": new_value, "затронет": [selector]})
    return edits, report


def _apply(source: str, edits: list[tuple[int, int, str]]) -> str:
    for start, end, text in sorted(edits, key=lambda e: e[0], reverse=True):
        source = source[:start] + text + source[end:]
    return source


def _history_dir(folder: Path) -> Path:
    return folder / HISTORY


def _log(folder: Path) -> list[dict]:
    path = _history_dir(folder) / "log.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else []


def _write_with_history(folder: Path, rel: str, new_source: str, entry: dict) -> dict:
    import site_full

    path = _safe_path(folder, rel)
    entry = {**entry, "резервная_копия": site_full.backup_folder(folder, f"перед правкой {rel} ({entry.get('действие')})")}
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    copy = _history_dir(folder) / stamp / rel
    copy.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(path, copy)
    tmp = path.with_name(f".{path.name}.tmp")
    tmp.write_text(new_source, encoding="utf-8", newline="")
    os.replace(tmp, path)
    log = _log(folder)
    record = {"время": datetime.now().strftime("%d.%m.%Y %H:%M:%S"), "файл": rel,
              "копия": copy.relative_to(folder).as_posix(), **entry}
    log.append(record)
    (_history_dir(folder) / "log.json").write_text(json.dumps(log, ensure_ascii=False, indent=1), encoding="utf-8")
    return record


DRAFT = "draft"


def _draft_dir(folder: Path) -> Path:
    return _history_dir(folder) / DRAFT


def write_draft(folder: Path, rel: str, new_source: str, info: dict, extra: dict[str, str] | None = None) -> None:
    """Черновик правки для предпросмотра: файл сайта не меняется, просмотр показывает черновик вместо него.
    extra: новые файлы правки (заглушки картинок), просмотр отдаёт их, пока черновик не принят."""
    clear_draft(folder)
    for name, content in {rel: new_source, **(extra or {})}.items():
        target = _draft_dir(folder) / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8", newline="")
    meta = {"файл": rel, "время": datetime.now().strftime("%d.%m.%Y %H:%M:%S"), **info,
            **({"новые_файлы": sorted(extra)} if extra else {})}
    (_draft_dir(folder) / "draft.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")


def clear_draft(folder: Path) -> bool:
    path = _draft_dir(folder)
    if path.exists():
        shutil.rmtree(path, ignore_errors=True)
        return True
    return False


def draft(folder: Path) -> dict | None:
    meta = _draft_dir(folder) / "draft.json"
    return json.loads(meta.read_text(encoding="utf-8")) if meta.exists() else None


def draft_file(folder: Path, rel: str) -> Path | None:
    info = draft(folder)
    if info and (info.get("файл") == rel or rel in info.get("новые_файлы", [])):
        path = _draft_dir(folder) / rel
        return path if path.is_file() else None
    return None


def undo_info(folder: Path, rel: str, copy: str) -> dict:
    """Откат ровно одной правки (кнопка «Отменить эту правку» в чате): запись журнала с этой копией.
    Ошибка, если её нет, она уже отменена или после неё файл менялся (в том числе «несколькими правками»)."""
    import site_full

    _safe_path(folder, rel)
    log = _log(folder)
    target = next((r for r in log if r.get("копия") == copy and r.get("файл") == rel), None)
    if target is None:
        raise SiteError(f"В журнале сайта нет этой правки {rel}")
    if target.get("откачено"):
        raise SiteError(f"Правка {rel} от {target['время']} уже отменена")
    last = next((r for r in reversed(log) if r["файл"] == rel and not r.get("откачено")
                 and r.get("действие") not in ("откат", "создание файла", "удаление файла")
                 and r.get("копия")), None)
    group = site_full.batch_after(folder, rel)
    later = group if group is not None else (last if last is not target else None)
    if later is not None:
        raise SiteError(f"После этой правки файл менялся ({later['время']}). Сначала отмените более поздние "
                        "правки или верните резервную копию в «Системах»")
    return {"файл": rel, "время": target["время"],
            "изменения": [{"блок": c.get("блок") or c.get("переменная") or "", "было": c.get("стало", ""),
                           "стало": c.get("было", "")} for c in target.get("изменения") or []
                          if isinstance(c, dict) and "стало" in c]}


def undo_exact(folder: Path, rel: str, copy: str) -> dict:
    """Отменить правку с этой копией; при условиях undo_info обычный «undo» откатывает именно её."""
    undo_info(folder, rel, copy)
    done = perform(folder, rel, "undo", {})
    if "ошибка" in done:
        raise SiteError(done["ошибка"])
    return done


def perform(folder: Path, rel: str, op: str, values: dict, dry_run: bool = False, preview: bool = False,
            full: bool = False, links: bool = True) -> dict:
    """Выполнить действие над файлом сайта (dry_run: только проверка и «было -> стало»;
    dry_run и preview: ещё и черновик для предпросмотра в .history/draft). Настоящая запись убирает черновик.
    Каждая правка проходит проверку разницы site_verify (links=False: ссылки проверяет «несколько правок»
    в конце пачки)."""
    import site_full

    if not dry_run:
        clear_draft(folder)
    try:
        if rel == site_full.FOLDER_OBJECT:
            return site_full.folder_op(folder, op, values, dry_run, preview, full, links)
        path = _safe_path(folder, rel)
        source = path.read_text(encoding="utf-8")
        if op == "undo":
            group = site_full.batch_after(folder, rel)
            if group is not None:
                raise SiteError(f"Последнее изменение {rel} сделано вместе с другими файлами («несколько правок» "
                                f"{group['время']}): они откатываются вместе, «вернуть резервную копию» "
                                f"{{\"копия\": \"{group['резервная_копия']}\"}} у объекта «папка сайта»")
            # откатывается последнее ещё не откаченное изменение (сами откаты не откатываются: это не «повтор»)
            last = next((r for r in reversed(_log(folder)) if r["файл"] == rel and not r.get("откачено")
                         and r.get("действие") not in ("откат", "создание файла", "удаление файла")
                         and r.get("копия")), None)
            if last is None:
                raise SiteError(f"Для {rel} нет изменений, которые можно откатить")
            plan = {"проверка": "пройдена", "файл": rel, "откат": {"время": last["время"],
                                                                   "изменения": last.get("изменения")},
                    "изменения": [{"блок": c.get("блок") or c.get("переменная") or "", "было": c.get("стало", ""),
                                   "стало": c.get("было", "")} for c in last.get("изменения") or []
                                  if isinstance(c, dict) and "стало" in c]}
            if dry_run:
                if preview:
                    write_draft(folder, rel, (folder / last["копия"]).read_text(encoding="utf-8"),
                                {"действие": "откат", "изменения": plan["изменения"]})
                return plan
            old = (folder / last["копия"]).read_text(encoding="utf-8")
            record = _write_with_history(folder, rel, old, {"действие": "откат", "откат_изменения_от": last["время"],
                                                            "изменения": plan["изменения"]})
            removed = _remove_unused_new_files(folder, last, record["копия"])
            log = _log(folder)
            for r in log:
                if r.get("копия") == last["копия"]:
                    r["откачено"] = True
                if removed and r.get("копия") == record["копия"]:
                    r["удалённые_файлы"] = removed
            (_history_dir(folder) / "log.json").write_text(json.dumps(log, ensure_ascii=False, indent=1),
                                                           encoding="utf-8")
            return {"выполнено": True, "файл": rel, "откат_изменения_от": last["время"], "копия": record["копия"],
                    **({"удалённые_файлы": removed} if removed else {})}
        new_files: dict[str, str] = {}
        text_source = None
        if op in ("replace", "overwrite"):
            if op == "overwrite" and not full:
                raise SiteError("Запись файла целиком доступна только в режиме полного доступа "
                                "(включает человек в «Системах»)")
            text_source, report = site_full.plan_text(rel, source, op, values)
            edits = [(0, len(source), text_source)]
        elif op == "css":
            edits, report = plan_css(source, values)
        elif op == "bind":
            edits, report = plan_bind(source, values)
        elif op in ("edit", "hide", "show"):
            edits, report = plan_edits(source, op, values, folder)
        elif op == "add":
            if Path(rel).suffix.lower() not in (".html", ".htm"):
                raise SiteError("Раздел добавляется только на страницу HTML")
            edits, report, new_ids, new_files = plan_section(source, values, folder)
        else:
            raise SiteError(f"Операция {op} не поддерживается")
        new_source = _apply(source, edits)
        if op in ("edit", "hide", "show"):  # страница после правки разбирается так же: блоки те же
            if [b.id for b in blocks(new_source)] != [b.id for b in blocks(source)]:
                raise SiteError("После правки изменилась структура страницы: изменение отменено")
        if op == "add":  # прежние блоки сохранили номера, добавились только новые
            before_ids = [b.id for b in blocks(source)]
            after_ids = [b.id for b in blocks(new_source)]
            if [i for i in after_ids if i not in new_ids] != before_ids or not set(new_ids) <= set(after_ids):
                raise SiteError("Раздел не удалось вставить, не меняя остальных блоков: изменение отменено")
        import site_verify
        verdict = site_verify.check(folder, rel, source, new_source, site_verify.level_for(op, rel, full), full,
                                    frozenset(new_files), links)
        if not verdict.ok:
            raise SiteError("Правка не прошла проверку: " + "; ".join(verdict.errors))
        report = site_verify.with_notes(report, verdict, rel)
        if dry_run:
            if preview and new_source != source:
                write_draft(folder, rel, new_source, {"действие": op, "изменения": report}, new_files)
            return {"проверка": "пройдена", "файл": rel, "изменения": report,
                    **({"новые_файлы": sorted(new_files)} if new_files else {}),
                    **({"без_изменений": True} if new_source == source else {}),
                    **({"предпросмотр": "черновик показан во вкладке сайта"} if preview and new_source != source
                       else {})}
        if new_source == source:
            return {"выполнено": True, "файл": rel, "изменения": [], "замечание": "значения уже такие"}
        created = []
        for name, content in new_files.items():  # заглушки картинок: новые файлы, существующие не трогаются
            target = folder / name
            if not target.exists():
                target.write_text(content, encoding="utf-8")
                created.append(name)
        record = _write_with_history(folder, rel, new_source, {"действие": op, "изменения": report,
                                                               **({"новые_файлы": sorted(new_files)} if new_files
                                                                  else {}),
                                                               **({"созданные_файлы": sorted(created)} if created
                                                                  else {})})
        return {"выполнено": True, "файл": rel, "изменения": report, "копия_до_изменения": record["копия"],
                **({"новые_файлы": sorted(new_files)} if new_files else {})}
    except SiteError as exc:
        return {"ошибка": str(exc)}


def _remove_unused_new_files(folder: Path, change: dict, copy: str) -> list[str]:
    """После отката правки убрать созданные ею заглушки, если на них больше не ссылается ни одна страница
    или стиль и содержимое не менялось. Файл не стирается, а переносится в копию отката в .history.
    Для старых записей журнала без «созданные_файлы» берутся «новые_файлы» (там только заглушки)."""
    names = change.get("созданные_файлы", change.get("новые_файлы")) or []
    texts = [p.read_text(encoding="utf-8", errors="replace") for p in _files(folder)]
    removed = []
    for name in names:
        try:
            target = _safe_path(folder, name)
        except SiteError:
            continue
        if not target.is_file() or name != PLACEHOLDER:
            continue
        if target.read_text(encoding="utf-8", errors="replace") != PLACEHOLDER_SVG:
            continue
        if any(name in text for text in texts):
            continue
        keep = folder / Path(copy).parent / name
        keep.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(target), str(keep))
        removed.append(name)
    return removed


def last_change(folder: Path) -> dict | None:
    log = _log(folder)
    return log[-1] if log else None
