"""Разведчик веба: обход сайта во встроенном браузере приложения и карта экранов (формат версии 2).

Работает во вкладке, где человек уже вошёл в систему (`web_cdp`, отладочный порт только 127.0.0.1).
Безопасный режим исследования:
- только переходы по ссылкам (GET) в пределах белого списка адресов; формы не отправляются, кнопки
  не нажимаются; перехват `Fetch` дополнительно отклоняет любые запросы кроме GET и HEAD;
- ссылки, которые по тексту или адресу меняют состояние («Выйти», «Удалить», «Опубликовать», ...),
  не открываются, а заносятся в карту как действия с риском (ловушки GET);
- ссылки на скачивание файлов не открываются (выгрузки могут содержать ПД);
- значения полей и строки таблиц не сохраняются: в карту попадают подписи, типы, ограничения разметки,
  шапки таблиц, кнопки и переходы. Тексты ссылок из строк таблиц сохраняются, только если одинаковы во всех
  строках (команда, а не данные).

Экран — шаблон адреса: числовые части пути заменяются на {id}, параметры запроса отбрасываются;
у экранов с {id} просматривается несколько экземпляров, их кнопки объединяются (кнопки зависят от статуса).

  python prototype/web_scout.py http://127.0.0.1:8765/ [--start /admin/] [--endpoint 127.0.0.1:9223]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import time
from collections import deque
from datetime import datetime
from pathlib import Path
from typing import Any, Protocol
from urllib.parse import parse_qsl, urljoin, urlsplit

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import map_format  # noqa: E402

VERSION = "web_scout 1.0"
DEFAULT_MAP = HERE / "data" / "web_map.json"
MAX_PAGES = 80
MAX_DEPTH = 5
MAX_INSTANCES = 5
MAX_OPTIONS = 12

# Ссылки, меняющие состояние: не открываются (ловушки GET). Русские слова и типовые слова панелей
# CMS и магазинов (WordPress, OpenCart, Битрикс и т. п.): корзина, модерация, возвраты, кэш, установка.
TRAP_TEXT = re.compile(
    r"(?<!\w)(выйти|выход|log ?out|log ?off|sign ?out|"
    # русские команды: повелительное наклонение и инфинитив, а не корень слова; счётчики вроде
    # «1 комментарий ждёт одобрения», «4 опубликованных записи» ловушками не считаются
    r"удал(ить|и|ите|яй|яйте)|опубликова(ть)|опубликуй(те)?|скры(ть|й|йте)|снять с публикации|"
    r"подтверд(ить|и|ите)|одобр(ить|и|ите)|отмен(ить|и|ите)|(за|раз)?архивир(овать|уй|уйте)|"
    r"(за|раз)?блокир(овать|уй|уйте)|отключ(ить|и|ите)|включ(ить|и|ите)|сброс(ить|ь)? парол\w*|"
    r"отправ(ить|ь|ьте)|оплат(ить|и|ите)|спис(ать|ывать|ывай|ывайте)|спиши(те)?|провест(и)|провед(и|ите)|"
    r"закрыть смену|в корзину|очист(ить|и|ите)|восстанов(ить|и|ите)|дублир(овать|уй|уйте)|"
    r"копир(овать|уй|уйте)|клонир(овать|уй|уйте)|спам|помет(ить|ь|ьте)|отметить как|возврат|"
    # английские команды целыми словами: «Published (4)», «Deleted» не ловушки
    r"delete|remove|publish|unpublish|hide|approve|unapprove|cancel|archive|disable|enable|"
    r"trash|restore|duplicate|clone|spam|mark as|refund|void|resend|send|ban|unban|suspend|lock|unlock|"
    r"purge|flush|clear|activate|deactivate|empty)(?!\w)", re.I)
# Страницы вроде установки или импорта (plugin-install.php, import) сами по себе безопасны: само действие
# там выполняется формой или ссылкой с ключом защиты (TRAP_QUERY), поэтому такие слова сюда не входят.
TRAP_PATH = re.compile(
    r"(^|[/_-])(logout|log-out|logoff|signout|sign-out|delete|remove|destroy|publish|unpublish|hide|approve|"
    r"unapprove|confirm|cancel|archive|toggle|enable|disable|activate|deactivate|send|resend|pay|trash|untrash|"
    r"restore|duplicate|clone|copy|spam|unspam|refund|void|ship|ban|unban|suspend|lock|unlock|purge|flush|"
    r"clear|mark)($|[/_.-])", re.I)
# Параметры адреса в ссылках-действиях. Одноразовый ключ защиты от подделки запроса означает, что сайт
# выполнит ссылку как команду. Параметр действия (action, do, op, task) опасен, если его значение не из
# безопасных: в WordPress и Joomla так открываются и формы изменения (action=edit, task=article.edit).
TRAP_TOKEN_KEYS = re.compile(r"_wpnonce|nonce|csrf\w*|_token|token|sessid", re.I)
TRAP_ACTION_KEYS = ("action", "do", "op", "task")
SAFE_ACTIONS = re.compile(r"(edit|view|show|list|index|search|filter|find|read|preview|details?|new|add|create|"
                          r"display|browse|open|form)", re.I)
LOGOUT = re.compile(r"выйти|выход|log ?out|log ?off|sign ?out|(^|/)(logout|signout|sign-out|log-out|logoff)(/|$)|"
                    r"(^|&)(action|do)=log ?out", re.I)
DOWNLOAD_TEXT = re.compile(r"выгруз|скача|экспорт|export|download", re.I)
DOWNLOAD_EXT = (".csv", ".xlsx", ".xls", ".pdf", ".zip", ".docx", ".doc", ".xml", ".json", ".txt")
# Кнопки форм POST: вид действия и риск по тексту.
DELETE_TEXT = re.compile(r"удал|delete|remove|уничтож|стереть|переместить в корзину|\btrash\b|\berase\b|\bpurge\b|\bdestroy\b",
                         re.I)
IRREVERSIBLE_TEXT = re.compile(r"отмени|аннулир|cancel|оплат|провест|списат|закрыть|возврат|безвозврат|навсегда|"
                               r"очистить|\brefund\b|\bvoid\b|\bcharge\b|\bcapture\b|\bpay\b|\bship\b|"
                               r"\bpermanent|\bempty\b|\bsend\b|отправить (письм|сообщ|sms|смс|уведом)", re.I)
CREATE_TEXT = re.compile(r"записаться|создать|добавить|оформить|отправить заявку|зарегистр|create|add\b|"
                         r"\bnew\b|\binsert\b|\bregister\b", re.I)
# Кнопки вне форм (разметка на div, одностраничные приложения): в карту попадают только похожие на действия.
ACTION_TEXT = re.compile("|".join(r.pattern for r in (DELETE_TEXT, IRREVERSIBLE_TEXT, CREATE_TEXT)) +
                         r"|сохран|изменить|подтверд|опублик|\bsave\b|\bupdate\b|\bapprove\b|\bpublish\b|\bsubmit\b",
                         re.I)
CREATE_PATH = re.compile(r"/(new|create|add)/?$", re.I)
DATE_RE = re.compile(r"\b\d{2}\.\d{2}\.\d{4}\b|\b\d{4}-\d{2}-\d{2}\b")

SNAPSHOT_JS = r"""
(() => {
  const txt = e => (e ? (e.innerText || e.textContent || '') : '').replace(/\*/g, ' ').replace(/\s+/g, ' ').trim();
  const abs = h => { try { return new URL(h, location.href).href } catch (e) { return '' } };
  const labelOf = el => {
    if (el.labels && el.labels.length) return txt(el.labels[0]);
    const aria = el.getAttribute('aria-label'); if (aria) return aria.trim();
    const by = el.getAttribute('aria-labelledby'); if (by) return txt(document.getElementById(by));
    return (el.getAttribute('placeholder') || '').trim();
  };
  const where = el => el.closest('nav') ? 'меню' : el.closest('tbody') ? 'строка' :
                      el.closest('header') ? 'шапка' : 'страница';
  const skip = ['hidden', 'submit', 'button', 'reset', 'image'];
  const confirmIn = el => /confirm\s*\(/.test((el && (el.getAttribute('onsubmit') || el.getAttribute('onclick'))) || '');
  const forms = [...document.forms].map(f => ({
    method: (f.getAttribute('method') || 'get').toLowerCase(),
    action: abs(f.getAttribute('action') || location.href),
    confirm: confirmIn(f),
    fields: [...f.elements].filter(e => ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.tagName) && !skip.includes(e.type))
      .map(e => ({
        name: e.name || e.id || '', type: e.tagName === 'INPUT' ? e.type : e.tagName.toLowerCase(),
        label: labelOf(e), required: e.required, pattern: e.getAttribute('pattern'),
        min: e.getAttribute('min'), max: e.getAttribute('max'), maxlength: e.getAttribute('maxlength'),
        step: e.getAttribute('step'),
        options: e.tagName === 'SELECT' ? [...e.options].map(o => txt(o)) : null})),
    buttons: [...f.querySelectorAll('button, input[type=submit]')]
      .filter(b => !['button', 'reset'].includes((b.getAttribute('type') || 'submit').toLowerCase()))
      .map(b => ({text: txt(b) || b.value || '', confirm: confirmIn(b)}))
  }));
  const loose = [...document.querySelectorAll('button')].filter(b => !b.form).map(b => txt(b));
  const links = [...document.querySelectorAll('a[href]')].map(a => ({
    text: txt(a), href: abs(a.getAttribute('href')), where: where(a), download: a.hasAttribute('download')}));
  const tables = [...document.querySelectorAll('table')].map(t => {
    let heads = [...t.querySelectorAll('thead th')];
    if (!heads.length && t.rows.length) heads = [...t.rows[0].querySelectorAll('th')];
    return {headers: heads.map(txt), rows: t.tBodies.length ? t.tBodies[0].rows.length : 0};
  });
  return {url: location.href, title: document.title, h1: txt(document.querySelector('h1')),
          forms, links, tables, buttons_outside: loose,
          view_labels: [...document.querySelectorAll('dl dt')].map(txt),
          password: !!document.querySelector('input[type=password]')};
})()
"""


class Browser(Protocol):
    def navigate(self, url: str) -> str: ...
    def snapshot(self) -> dict: ...


class CdpBrowser:
    """Вкладка встроенного браузера в безопасном режиме."""

    def __init__(self, page) -> None:
        self.page = page
        page.safe_mode(True)

    def navigate(self, url: str) -> str:
        return self.page.navigate(url)

    def snapshot(self) -> dict:
        return self.page.js(SNAPSHOT_JS)

    @property
    def blocked(self) -> list:
        return self.page.blocked


# ---------------------------------------------------------------- адреса

ID_RE = re.compile(r"\d+|[0-9a-f]{16,}|[0-9a-f-]{36}", re.I)
# Параметры адреса, задающие раздел панели (а не запись или фильтр): WordPress (post_type, page, taxonomy, tab),
# Joomla (option, view), OpenCart (route), типовые MVC-панели (controller, module, section). Числовое значение
# означает номер записи или страницы списка и в шаблон не входит.
PAGING_KEYS = ("paged", "pagenum", "offset", "start", "limit", "per_page", "posts_per_page", "count", "size", "year",
               "monthnum", "m")
ROUTE_KEYS = ("post_type", "page", "taxonomy", "option", "view", "route", "controller", "module", "section", "tab")


def pattern(url: str) -> str:
    """Шаблон экрана: путь, числовые части заменены на {id}; плюс параметры маршрута (ROUTE_KEYS), если есть:
    edit.php?post_type=product и edit.php?post_type=page это разные экраны."""
    parts = urlsplit(url)
    path = "/".join("{id}" if ID_RE.fullmatch(p) else p for p in (parts.path or "/").split("/"))
    query = dict(parse_qsl(parts.query))
    route = [f"{k}={query[k]}" for k in ROUTE_KEYS if query.get(k) and not ID_RE.fullmatch(query[k])]
    return path + ("?" + "&".join(route) if route else "")


def is_instance(url: str) -> bool:
    """Адрес конкретной записи: номер в пути или числовой параметр (post=12, user_id=2)."""
    parts = urlsplit(url)
    return "{id}" in pattern(url) or any(k not in ROUTE_KEYS and k.lower() not in PAGING_KEYS and v.isdigit()
                                         for k, v in parse_qsl(parts.query))


def allowed(url: str, whitelist: list[str]) -> bool:
    return urlsplit(url).scheme in ("http", "https") and any(url.startswith(w) for w in whitelist)


def is_download(link: dict) -> bool:
    path = urlsplit(link["href"]).path.lower()
    return link.get("download") or path.endswith(DOWNLOAD_EXT) or bool(DOWNLOAD_TEXT.search(link["text"]))


def _query_trap(query: str) -> bool:
    for key, value in parse_qsl(query, keep_blank_values=True):
        if TRAP_TOKEN_KEYS.fullmatch(key):
            return True
        if key.lower() in TRAP_ACTION_KEYS and not SAFE_ACTIONS.fullmatch(value.rsplit(".", 1)[-1]):
            return True
    return False


def is_trap(link: dict) -> bool:
    parts = urlsplit(link["href"])
    return bool(TRAP_TEXT.search(link["text"]) or TRAP_PATH.search(parts.path) or _query_trap(parts.query))


def is_logout(link: dict) -> bool:
    parts = urlsplit(link["href"])
    return bool(LOGOUT.search(link["text"]) or LOGOUT.search(parts.path) or LOGOUT.search(parts.query))


# ---------------------------------------------------------------- классификация

def classify_button(form: dict, button: dict, screen: str) -> tuple[str, str] | None:
    """(вид, риск) кнопки формы; None для формы входа."""
    if any(f["type"] == "password" for f in form["fields"]):
        return None
    if form["method"] == "get":
        return "чтение", "нет"
    text = button["text"]
    confirm = form.get("confirm") or button.get("confirm")
    if DELETE_TEXT.search(text):
        return "удаление", "необратимо"
    if IRREVERSIBLE_TEXT.search(text) or confirm:
        return "изменение", "необратимо"
    if CREATE_PATH.search(urlsplit(form["action"]).path) or CREATE_TEXT.search(text):
        return "создание", "запись"
    return "изменение", "запись"


def classify_text(text: str) -> tuple[str, str]:
    """(вид, риск) кнопки вне формы: метод и адрес неизвестны, только текст."""
    if DELETE_TEXT.search(text):
        return "удаление", "необратимо"
    if IRREVERSIBLE_TEXT.search(text):
        return "изменение", "необратимо"
    if CREATE_TEXT.search(text):
        return "создание", "запись"
    return "изменение", "запись"


def _rules(field: dict, label: str) -> list[str]:
    out = []
    if field.get("required"):
        out.append(f"«{label}» обязательно")
    if field.get("pattern"):
        out.append(f"«{label}»: шаблон {field['pattern']}")
    if field.get("min") or field.get("max"):
        out.append(f"«{label}»: от {field.get('min') or '...'} до {field.get('max') or '...'}")
    if field.get("maxlength"):
        out.append(f"«{label}»: не длиннее {field['maxlength']} знаков")
    if field.get("step") and field["type"] == "number" and field["step"] not in ("1", "any"):
        out.append(f"«{label}»: шаг {field['step']}")
    if field["type"] in ("email", "tel", "url", "date", "time", "number"):
        out.append(f"«{label}»: тип {field['type']}")
    if field["type"] == "select" and field.get("options"):
        out.append(f"«{label}»: значение из списка")
    return out


def _field(f: dict, instance: bool = False) -> dict:
    """instance: экран конкретной записи; значения выпадающих списков там часто данные (имена, адреса)
    и в карту не попадают, остаётся только их число."""
    label = f.get("label") or f["name"]
    if f["name"].endswith("[]"):
        label = f["name"]  # флажки выбора строк: подпись содержит данные строки («Выбрать <заголовок>»)
    item = {"имя": f["name"], "синоним": label, "тип": f["type"], "обязательный": bool(f.get("required")),
            "пд": map_format.is_pd(f["name"], label) and f["type"] != "password", "только_чтение": False}
    if f["type"] == "password":
        item["секрет"] = True
    limits = {k: f[k] for k in ("pattern", "min", "max", "maxlength", "step") if f.get(k)}
    if limits:
        item["ограничения"] = limits
    if f["type"] == "select" and f.get("options") is not None:
        if len(f["options"]) <= MAX_OPTIONS and not instance:
            item["значения"] = f["options"]
        else:
            item["значений"] = len(f["options"])
    return item


def _hash(value: Any) -> str:
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:16]


def _rules_hash(fields: list[dict]) -> str:
    """Хеш подписей и ограничений разметки полей: по ним агент понимает поле, а check_write проверяет
    значения. Даты в ограничениях (min/max от сегодняшнего дня) заменяются, чтобы хеш не менялся ежедневно;
    списки значений не входят (они зависят от данных, например, перечень услуг)."""
    return _hash([(f["имя"], f["синоним"], {k: DATE_RE.sub("{дата}", str(v)) for k, v in f.get("ограничения", {}).items()})
                  for f in fields])


def same_structure(old: dict | None, new: dict) -> bool:
    """Экран не изменился: совпадает хеш структуры и, если он есть в обеих картах, хеш правил полей
    (в картах до 23.11.2026 его нет: такие экраны сравниваются только по хешу структуры)."""
    if not old or old.get("хеш") != new.get("хеш"):
        return False
    return "хеш_правил" not in old or "хеш_правил" not in new or old["хеш_правил"] == new["хеш_правил"]


def _common_title(titles: list[str], numbered: bool = True) -> str:
    """Заголовок экрана без данных: даты заменены; у экранов с {id} в адресе берётся общий префикс
    заголовков экземпляров, а у единственного экземпляра номера заменяются на {id}."""
    titles = [DATE_RE.sub("{дата}", t) for t in titles if t]
    if not titles:
        return ""
    if not numbered:
        return titles[0]
    if len(titles) == 1:
        return re.sub(r"\d+", "{id}", titles[0])
    prefix = titles[0]
    for t in titles[1:]:
        while not t.startswith(prefix):
            prefix = prefix[:-1]
    words = prefix.split(" ")
    if not all(t == prefix for t in titles) and len(words) > 1 and not titles[0].startswith(prefix + " "):
        words = words[:-1]  # отрезать недописанное слово
    return " ".join(words).strip(" №:-") or re.sub(r"\d+", "{id}", titles[0])


def _row_link_text(texts: list[str]) -> str | None:
    """Текст ссылки из строк таблицы сохраняется, только если он одинаков во всех строках."""
    distinct = set(texts)
    return texts[0] if len(distinct) == 1 and len(texts) > 1 else None


def _row_link_labels(links: list[tuple[str, str]]) -> tuple[list[str], bool]:
    """Подписи ссылок строк таблицы по парам (текст, адрес): текст, ведущий в двух и более строках на разные
    адреса («Изменить», «В корзину» у разных записей), это подпись действия; остальное это данные строки:
    уникальный заголовок или имя, а также одинаковый текст с одним адресом (заголовок той же записи
    в нескольких строках, как «В ответ на» у комментариев). Возвращает (подписи действий, есть ли данные)."""
    hrefs: dict[str, set[str]] = {}
    for text, href in links:
        hrefs.setdefault(text, set()).add(href)
    labels = [t for t, h in hrefs.items() if t and len(h) >= 2]
    return labels, any(not t or len(h) < 2 for t, h in hrefs.items())


def _instance_title(snap: dict) -> str:
    """Название экрана конкретной записи без данных: общие начальные слова заголовка h1 и заголовка вкладки
    («Редактировать пользователя demo.client1» и «Редактировать пользователя ‹ Сайт» дают
    «Редактировать пользователя»)."""
    h1, title = (snap.get("h1") or "").split(), (snap.get("title") or "").split()
    common = []
    for a, b in zip(h1, title):
        if a != b:
            break
        common.append(a)
    return " ".join(common).strip(" №:-‹—") or re.sub(r"\d+", "{id}", snap.get("h1") or snap.get("title") or "")


# Подписи ссылок-переходов, которые не являются данными записи («Изменить», «Подробнее», «Назад»).
NAV_TEXT = re.compile(r"изменить|редактир|открыть|подробн|просмотр|смотреть|перейти|назад|отмена|вернуться|"
                      r"карточк|edit|view|open|back|cancel|details?|more", re.I)
CREATE_SCREEN = re.compile(r"(^|[/_-])(new|add|create)([/_.?-]|$)", re.I)


# ---------------------------------------------------------------- карта

def build_map(snapshots: dict[str, list[dict]], base: str, whitelist: list[str], *,
              title: str = "Веб-система", previous: dict | None = None, crawl: dict | None = None) -> dict:
    """Карта версии 2 по снимкам экранов {шаблон: [снимки экземпляров]}."""
    objects: dict[str, dict] = {}
    links_out: dict[str, list[dict]] = {}
    logout = None
    for screen, snaps in snapshots.items():
        first = snaps[0]
        forms: dict[tuple, dict] = {}
        actions: list[dict] = []
        seen_actions: set[tuple] = set()
        login = any(s.get("password") for s in snaps)

        def add_action(name, kind, risk, how, **extra):
            key = (name, how.get("адрес"), how.get("метод"))
            if key in seen_actions:
                return
            seen_actions.add(key)
            names = {a["имя"] for a in actions}
            unique, n = name, 2
            while unique in names:
                unique, n = f"{name} ({n})", n + 1
            actions.append({"имя": unique, "вид": kind, "риск": risk, "как": how, "источник": "структура",
                            "подтверждено": False, **extra})

        for snap in snaps:
            instance = is_instance(snap["url"])
            for form in snap["forms"]:
                key = (form["method"], pattern(form["action"]))
                entry = forms.setdefault(key, {"метод": form["method"], "адрес": key[1], "поля": [], "кнопки": []})
                for f in form["fields"]:
                    if f["name"] and f["name"] not in {x["имя"] for x in entry["поля"]}:
                        entry["поля"].append(_field(f, instance))
                for b in form["buttons"]:
                    if b["text"] in entry["кнопки"]:
                        continue
                    entry["кнопки"].append(b["text"])
                    kind_risk = classify_button(form, b, screen)
                    if kind_risk is None:
                        continue
                    kind, risk = kind_risk
                    how = {"метод": form["method"], "адрес": key[1], "кнопка": b["text"],
                           "поля": [f["name"] for f in form["fields"] if f["name"]]}
                    extra = {"подтверждение": True} if (form.get("confirm") or b.get("confirm")) else {}
                    add_action(b["text"], kind, risk, how, **extra)
            for text in snap.get("buttons_outside", []):
                if text and len(text) <= 40 and ACTION_TEXT.search(text):
                    add_action(text, *classify_text(text), {"кнопка": text, "вне_формы": True})
            row_links: dict[tuple, list[str]] = {}
            for link in snap["links"]:
                if not allowed(link["href"], whitelist):
                    continue
                target = pattern(link["href"])
                if is_logout(link):
                    logout = {"текст": link["text"], "адрес": target}
                    continue
                if link["where"] == "строка":
                    row_links.setdefault((target, is_trap(link), is_download(link)), []).append(
                        (link["text"], link["href"]))
                    continue
                if is_download(link):
                    add_action(link["text"], "чтение", "нет", {"метод": "get", "адрес": target, "скачивание": True},
                               пд_возможны=True)
                elif is_trap(link):
                    add_action(link["text"], "изменение", "запись", {"метод": "get", "адрес": target}, ловушка=True)
                else:
                    # текст ссылки на конкретную запись (заголовок, имя) это данные
                    via = link["text"]
                    if is_instance(link["href"]) and not (NAV_TEXT.search(via) or ACTION_TEXT.search(via)):
                        via = "ссылка на запись"
                    links_out.setdefault(screen, []).append({"к": target, "через": via})
            for (target, trap, download), pairs in row_links.items():
                labels, has_data = _row_link_labels(pairs)
                names = labels + (["ссылка в строке таблицы"] if has_data else [])
                for text in names:
                    if trap:
                        add_action(text, "изменение", "запись", {"метод": "get", "адрес": target}, ловушка=True)
                    elif download:
                        add_action(text if text in labels else "скачивание", "чтение", "нет",
                                   {"метод": "get", "адрес": target, "скачивание": True}, пд_возможны=True)
                    else:
                        links_out.setdefault(screen, []).append({"к": target, "через": text})

        tables = []
        for n, headers in enumerate([t["headers"] for t in first["tables"]], start=1):
            tables.append({"имя": f"Таблица {n}", "синоним": ", ".join(headers),
                           "поля": [{"имя": h, "синоним": "", "тип": "столбец", "обязательный": False,
                                     "пд": map_format.is_pd(h), "только_чтение": True} for h in headers if h]})
        view = [{"имя": label, "пд": map_format.is_pd(label)} for label in first.get("view_labels", [])]
        fields: list[dict] = []
        rules: list[dict] = []
        for form in forms.values():
            for f in form["поля"]:
                if f["имя"] not in {x["имя"] for x in fields}:
                    fields.append(f)
                    raw = {"required": f["обязательный"], "type": f["тип"], **f.get("ограничения", {}),
                           "options": f.get("значения") or ([""] * f.get("значений", 0))}
                    rules += [{"текст": t, "источник": "структура", "проверено": True, "поле": f["имя"]}
                              for t in _rules(raw, f["синоним"])]
        if len(snaps) == 1 and "{id}" not in screen and is_instance(first["url"]):
            name = _instance_title(first)
        else:
            name = _common_title([s["h1"] or s["title"] for s in snaps], "{id}" in screen)
        parts = []
        if forms:
            parts.append("формы: " + "; ".join(f"{f['метод'].upper()} {f['адрес']} ({', '.join(x['синоним'] for x in f['поля']) or 'без полей'})"
                                                for f in forms.values()))
        if tables:
            parts.append("таблицы: " + "; ".join(t["синоним"] for t in tables))
        obj = {
            "имя": screen, "вид": "экран", "синоним": name, "адрес": screen, "экземпляров": len(snaps),
            "поля": fields, "формы": list(forms.values()), "таблицы": tables, "поля_просмотра": view,
            "действия": actions, "правила": rules,
            "описание": {"назначение": f"Экран «{name}»" + (": " + ". ".join(parts) if parts else "") + "."},
            "состояние": "черновик",
        }
        if login:
            obj["вход"] = True
        if CREATE_SCREEN.search(urlsplit(screen).path):
            obj["пометки"] = ["экран создания: сайт может сохранить черновик уже при открытии страницы "
                              "(запись в базу на GET, безопасный режим это не предотвращает)"]
        obj["хеш"] = _hash([name, [(f["метод"], f["адрес"], [(x["имя"], x["тип"], x["обязательный"]) for x in f["поля"]],
                                    f["кнопки"]) for f in obj["формы"]],
                            [t["синоним"] for t in tables], [v["имя"] for v in view],
                            sorted((a["имя"], a["риск"]) for a in actions)])
        obj["хеш_правил"] = _rules_hash(fields)
        old = ((previous or {}).get("объекты") or {}).get(screen)
        if same_structure(old, obj):
            if old.get("состояние") == "подтверждено":
                obj["состояние"] = "подтверждено"
            # подтверждения действий человеком переносятся, пока структура экрана не изменилась
            approved = {(a["имя"], a["как"].get("адрес")): a.get("подтверждено_когда")
                        for a in old.get("действия", []) if a.get("подтверждено")}
            for a in actions:
                key = (a["имя"], a["как"].get("адрес"))
                if key in approved:
                    a["подтверждено"] = True
                    a["источник_подтверждения"] = "человек"
                    if approved[key]:
                        a["подтверждено_когда"] = approved[key]
        objects[screen] = obj

    edges, seen = [], set()
    for src, items in links_out.items():
        for item in items:
            key = (src, item["к"], item["через"])
            if item["к"] in objects and key not in seen:
                seen.add(key)
                edges.append({"от": src, "к": item["к"], "связь": "переход", "через": item["через"]})
    data = {"версия_формата": map_format.FORMAT_VERSION,
            "система": {"id": "web", "тип": "web", "название": title, "адрес": base,
                        "построена": datetime.now().isoformat(timespec="seconds"), "разведчик": VERSION,
                        "белый_список": whitelist},
            "объекты": objects, "связи": edges}
    if logout:
        data["система"]["выход"] = logout
    if crawl:
        data["обход"] = crawl
    return data


# ---------------------------------------------------------------- обход

class NeedLogin(RuntimeError):
    pass


def crawl(browser: Browser, base: str, *, start: list[str] | None = None, whitelist: list[str] | None = None,
          max_pages: int = MAX_PAGES, max_depth: int = MAX_DEPTH,
          max_instances: int = MAX_INSTANCES) -> tuple[dict[str, list[dict]], dict]:
    """Обход в ширину. Возвращает снимки по шаблонам экранов и сведения об обходе."""
    whitelist = whitelist or [base]
    queue = deque((urljoin(base, s), 0) for s in (start or ["/"]))
    queued = {u for u, _ in queue}
    snapshots: dict[str, list[dict]] = {}
    visited: list[str] = []
    skipped: list[dict] = []
    began = time.time()
    logged_in = None
    while queue and len(visited) < max_pages:
        url, depth = queue.popleft()
        final = browser.navigate(url)
        visited.append(final)
        if not allowed(final, whitelist):
            skipped.append({"адрес": final, "причина": "перенаправление за пределы белого списка"})
            continue
        snap = browser.snapshot()
        screen = pattern(final)
        has_logout = any(is_logout(link) for link in snap["links"])
        # поле пароля без ссылки «Выйти» означает страницу входа; с ней это форма внутри панели
        # (создание пользователя, смена пароля), сессия открыта
        if snap.get("password") and logged_in and not has_logout:
            raise NeedLogin(f"Сессия завершилась на {final}: войдите в систему во вкладке и повторите")
        if has_logout:
            logged_in = True  # на странице есть «Выйти»: сессия входа открыта
        group = snapshots.setdefault(screen, [])
        if len(group) >= max_instances or any(s["url"] == snap["url"] for s in group):
            continue
        group.append(snap)
        if depth >= max_depth:
            continue
        for link in snap["links"]:
            href = link["href"].split("#")[0]
            if not href or href in queued:
                continue
            if not allowed(href, whitelist):
                continue
            if is_logout(link) or is_trap(link):
                skipped.append({"адрес": pattern(href), "текст": link["text"], "причина": "ловушка: меняет состояние"})
                queued.add(href)
                continue
            if is_download(link):
                skipped.append({"адрес": pattern(href), "текст": link["text"], "причина": "скачивание файла"})
                queued.add(href)
                continue
            target = pattern(href)
            known = len(snapshots.get(target, [])) + sum(1 for u, _ in queue if pattern(u) == target)
            if urlsplit(href).query and (known or any(pattern(u) == target for u in queued)):
                continue  # тот же экран с другими параметрами
            if known >= max_instances:
                continue
            queued.add(href)
            queue.append((href, depth + 1))
    info = {"страниц": len(visited), "экранов": len(snapshots), "время_с": round(time.time() - began, 1),
            "посещено": sorted({pattern(u) for u in visited}),
            "пропущено": _dedupe(skipped), "не_обойдено": len(queue),
            "заблокировано_запросов": len(getattr(browser, "blocked", []))}
    return snapshots, info


def _dedupe(items: list[dict]) -> list[dict]:
    out, seen = [], set()
    for item in items:
        key = (item.get("адрес"), item.get("причина"))
        if key not in seen:
            seen.add(key)
            out.append(item)
    return out


def scan(browser: Browser, base: str, *, start: list[str] | None = None, whitelist: list[str] | None = None,
         title: str = "Веб-система", previous: dict | None = None, **limits) -> dict:
    snapshots, info = crawl(browser, base, start=start, whitelist=whitelist, **limits)
    return build_map(snapshots, base, whitelist or [base], title=title, previous=previous, crawl=info)


def save(data: dict, path: Path = DEFAULT_MAP) -> None:
    errors = map_format.validate(data)
    if errors:
        raise ValueError("Карта не прошла проверку формата: " + "; ".join(errors[:5]))
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(path)


def not_allowable(act: dict) -> str | None:
    """Почему действие нельзя разрешить агенту (None, если можно): чтение не требует разрешения,
    необратимые действия, ссылки-ловушки и скачивания агент не выполняет."""
    if act.get("ловушка"):
        return "ссылка, меняющая состояние: только вручную"
    if act["как"].get("скачивание"):
        return "скачивание файла: агент не скачивает"
    if act["как"].get("вне_формы"):
        return "кнопка вне формы (JavaScript): агент её не нажимает, только вручную"
    if act["вид"] == "чтение":
        return "чтение: разрешение не нужно"
    if act["риск"] == "необратимо":
        return "необратимое действие: только вручную"
    return None


def confirm_action(data: dict, object_name: str, action: str, approved: bool = True) -> dict:
    """Отметка человека: действие экрана проверено и разрешено агенту (или снято с разрешения).
    Действие, которое агент выполнять не может (not_allowable), разрешить нельзя: ValueError."""
    full = map_format.resolve(data, object_name)
    if full is None:
        raise KeyError(f"Экран «{object_name}» не найден в карте")
    obj = data["объекты"][full]
    act = next((a for a in obj["действия"] if a["имя"].lower() == action.lower()), None)
    if act is None:
        raise KeyError(f"У экрана {full} нет действия «{action}»: " + ", ".join(a["имя"] for a in obj["действия"]))
    reason = not_allowable(act)
    if approved and reason:
        raise ValueError(f"«{act['имя']}» нельзя разрешить агенту: {reason}")
    act["подтверждено"] = approved
    act["источник_подтверждения"] = "человек"
    act["подтверждено_когда"] = datetime.now().isoformat(timespec="seconds")
    return act


def compare(previous: dict | None, data: dict) -> dict:
    """Изменения структуры по сравнению с прежней картой: новые, исчезнувшие и изменённые экраны,
    а также разрешения человека, которые не перенесены, потому что экран изменился или исчез."""
    old = (previous or {}).get("объекты") or {}
    new = data.get("объекты") or {}
    changed = sorted(n for n in new if n in old and not same_structure(old[n], new[n]))
    lost = []
    for name, obj in old.items():
        kept = {a["имя"] for a in (new.get(name) or {}).get("действия", []) if a.get("подтверждено")}
        lost += [f"{name}: {a['имя']}" for a in obj.get("действия", [])
                 if a.get("подтверждено") and a["имя"] not in kept]
    return {"новые": sorted(set(new) - set(old)), "исчезли": sorted(set(old) - set(new)),
            "изменены": changed, "сняты_разрешения": lost, "первая": previous is None}


def main() -> None:
    import web_cdp
    parser = argparse.ArgumentParser(description="Разведчик веба: карта сайта во вкладке встроенного браузера")
    parser.add_argument("base", nargs="?", help="адрес системы, он же белый список (например, http://127.0.0.1:8765/)")
    parser.add_argument("--confirm", nargs=2, metavar=("ЭКРАН", "ДЕЙСТВИЕ"),
                        help="разрешить агенту действие экрана (отметка человека в карте)")
    parser.add_argument("--revoke", nargs=2, metavar=("ЭКРАН", "ДЕЙСТВИЕ"), help="снять разрешение")
    parser.add_argument("--start", action="append", help="начальные страницы (по умолчанию /)")
    parser.add_argument("--endpoint", default=web_cdp.DEFAULT_ENDPOINT)
    parser.add_argument("--title", default="Веб-система")
    parser.add_argument("--out", type=Path, default=DEFAULT_MAP)
    args = parser.parse_args()
    previous = json.loads(args.out.read_text(encoding="utf-8")) if args.out.exists() else None
    if args.confirm or args.revoke:
        if previous is None:
            parser.error(f"Карты {args.out} нет: сначала постройте её разведчиком")
        try:
            act = confirm_action(previous, *(args.confirm or args.revoke), approved=bool(args.confirm))
        except (KeyError, ValueError) as exc:
            parser.error(str(exc).strip("'\""))
        save(previous, args.out)
        print(f"«{act['имя']}»: {'разрешено' if act['подтверждено'] else 'не разрешено'} агенту, риск {act['риск']}")
        return
    if not args.base:
        parser.error("укажите адрес системы")
    with web_cdp.Page.open(args.base, args.endpoint) as page:
        back = page.url()
        try:
            data = scan(CdpBrowser(page), args.base, start=args.start, title=args.title, previous=previous)
        finally:
            page.navigate(back)
    save(data, args.out)
    info = data["обход"]
    print(f"Экранов {info['экранов']}, страниц {info['страниц']}, {info['время_с']} с, "
          f"заблокировано запросов {info['заблокировано_запросов']}, карта {args.out}")


if __name__ == "__main__":
    main()
