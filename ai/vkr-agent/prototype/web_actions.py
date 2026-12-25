"""Исполнитель действий веба по карте разведчика (web_scout): чтение экранов и действия записи.

Работает во вкладке встроенного браузера приложения, где человек вошёл в систему (web_cdp).
- `check` проверяет действие по карте без браузера: объект и действие есть в карте, нужные поля заданы,
  значения проходят ограничения разметки (обязательность, шаблон, минимум и максимум, список значений).
  Этот результат видит человек в карточке подтверждения.
- `perform` переходит на экран, заполняет форму действия и нажимает его кнопку. Вкладка остаётся
  в безопасном режиме: пропускается ровно один запрос записи с методом и путём действия, любой другой
  запрос записи отклоняется. Результат: экран после отправки, сообщение и ошибки формы.
- `read_screen` читает таблицу экрана (с отбором по столбцам или по полям формы отбора) или поля
  просмотра карточки. Столбцы и поля с ПД не выдаются, телефоны и e-mail в тексте скрыты.

Подтверждено ли действие человеком и не является ли оно необратимым, проверяет общая основа
(connector_base.Connector.act) до вызова исполнителя.
"""

from __future__ import annotations

import json
import re
from urllib.parse import urlencode, urljoin

import map_format
from docs_scout import mask_pd
from web_scout import pattern

MAX_ROWS = 200

FILL_JS = r"""
((path, method, button, values) => {
  const txt = e => (e.innerText || e.value || '').replace(/\*/g, ' ').replace(/\s+/g, ' ').trim();
  const actionPath = f => new URL(f.getAttribute('action') || location.href, location.href).pathname;
  const forms = [...document.forms].filter(f => actionPath(f) === path &&
                                           (f.getAttribute('method') || 'get').toLowerCase() === method);
  const form = forms.find(f => [...f.querySelectorAll('button, input[type=submit]')].some(b => txt(b) === button));
  if (!form) return {error: `На странице нет формы ${method.toUpperCase()} ${path} с кнопкой «${button}»`};
  const problems = [];
  for (const [name, value] of Object.entries(values)) {
    const el = form.elements.namedItem(name);
    if (!el) { problems.push(`нет поля ${name}`); continue; }
    if (el.type === 'checkbox') {
      el.checked = value === true || ['1', 'true', 'да', 'on'].includes(String(value).toLowerCase());
    } else if (el.tagName === 'SELECT') {
      const v = String(value).trim().toLowerCase();
      const opt = [...el.options].find(o => o.value.toLowerCase() === v) ||
                  [...el.options].find(o => o.text.trim().toLowerCase() === v) ||
                  [...el.options].find(o => o.value && o.text.trim().toLowerCase().startsWith(v));
      if (!opt) { problems.push(`в списке «${name}» нет значения «${value}»`); continue; }
      el.value = opt.value;
    } else {
      el.value = String(value);
    }
    el.dispatchEvent(new Event('input', {bubbles: true}));
    el.dispatchEvent(new Event('change', {bubbles: true}));
  }
  if (problems.length) return {error: problems.join('; ')};
  if (!form.checkValidity()) {
    const bad = [...form.elements].filter(e => e.willValidate && !e.checkValidity())
      .map(e => `${e.labels && e.labels[0] ? txt(e.labels[0]) : e.name}: ${e.validationMessage}`);
    return {error: 'Форма не прошла проверку браузера: ' + bad.join('; ')};
  }
  const b = [...form.querySelectorAll('button, input[type=submit]')].find(b => txt(b) === button);
  setTimeout(() => b.click(), 0);
  return {ok: true};
})
"""

RESULT_JS = r"""
(() => {
  const txt = e => (e.innerText || '').replace(/\s+/g, ' ').trim();
  const label = e => e.labels && e.labels[0] ? txt(e.labels[0]).replace(/\*/g, '').trim() : e.name;
  return {url: location.href, h1: txt(document.querySelector('h1') || document.body).slice(0, 120),
          messages: [...document.querySelectorAll('[role=status], .flash, .alert-success')].map(txt).filter(Boolean),
          errors: [...document.querySelectorAll('[role=alert], .error, .alert-danger')].map(txt).filter(Boolean),
          invalid: [...document.querySelectorAll('[aria-invalid=true]')].map(label),
          password: !!document.querySelector('input[type=password]')};
})()
"""

READ_JS = r"""
(() => {
  const txt = e => (e.innerText || '').replace(/\s+/g, ' ').trim();
  const tables = [...document.querySelectorAll('table')].map(t => {
    let heads = [...t.querySelectorAll('thead th')];
    if (!heads.length && t.rows.length) heads = [...t.rows[0].querySelectorAll('th')];
    const body = t.tBodies.length ? [...t.tBodies[0].rows] : [...t.rows].slice(1);
    return {headers: heads.map(txt), rows: body.map(r => [...r.cells].map(txt))};
  });
  const view = [...document.querySelectorAll('dl dt')].map(dt => [txt(dt), txt(dt.nextElementSibling || dt)]);
  return {url: location.href, tables, view, password: !!document.querySelector('input[type=password]')};
})()
"""


class WebError(RuntimeError):
    pass


def _form(obj: dict, action: dict) -> dict | None:
    how = action["как"]
    return next((f for f in obj.get("формы", []) if f["адрес"] == how.get("адрес") and f["метод"] == how.get("метод")),
                None)


def _truthy(value) -> bool:
    return value is True or str(value).strip().lower() in ("1", "true", "да", "on")


def screen_url(base: str, screen: str, values: dict) -> str:
    """Адрес экземпляра экрана: {id} берётся из values['id']."""
    if "{id}" in screen:
        ident = str(values.get("id", "")).strip()
        if not ident.isdigit():
            raise WebError(f"Для экрана {screen} нужен номер записи: поле id")
        screen = screen.replace("{id}", ident)
    return urljoin(base, screen.lstrip("/"))


def check(base: str, obj: dict, action: dict, values: dict) -> dict:
    """Проверка действия по карте без браузера. Возвращает план действия или {"ошибка": ...}."""
    how = action["как"]
    if how.get("метод") != "post" or action.get("ловушка"):
        return {"ошибка": f"Действие «{action['имя']}» выполняется ссылкой, а не формой: исполнитель его не делает"}
    form = _form(obj, action)
    if form is None:
        return {"ошибка": f"В карте нет формы действия «{action['имя']}»"}
    fields = {f["имя"]: f for f in form["поля"]}
    data = {k: v for k, v in values.items() if k != "id"}
    unknown = [k for k in data if k not in fields]
    if unknown:
        return {"ошибка": f"У действия «{action['имя']}» нет полей: {', '.join(unknown)}",
                "поля": {k: f["синоним"] for k, f in fields.items()}}
    errors = []
    if action["вид"] == "создание":
        missing = [f["синоним"] for k, f in fields.items() if f["обязательный"] and str(data.get(k, "")).strip() == ""]
        if missing:
            errors.append("не заданы обязательные поля: " + ", ".join(missing))
    for key, value in data.items():
        f = fields[key]
        text = str(value).strip()
        limits = f.get("ограничения", {})
        if f["обязательный"] and not text and f["тип"] != "checkbox":
            errors.append(f"«{f['синоним']}» не может быть пустым")
            continue
        if not text:
            continue
        if limits.get("pattern") and not re.fullmatch(limits["pattern"], text):
            errors.append(f"«{f['синоним']}» не подходит под шаблон {limits['pattern']}")
        if limits.get("maxlength") and len(text) > int(limits["maxlength"]):
            errors.append(f"«{f['синоним']}» длиннее {limits['maxlength']} знаков")
        if f["тип"] == "number":
            try:
                number = float(text)
            except ValueError:
                errors.append(f"«{f['синоним']}» должно быть числом")
                continue
            if limits.get("min") and number < float(limits["min"]):
                errors.append(f"«{f['синоним']}» меньше {limits['min']}")
            if limits.get("max") and number > float(limits["max"]):
                errors.append(f"«{f['синоним']}» больше {limits['max']}")
        if f.get("значения"):
            low = text.lower()
            if not any(o.lower() == low or o.lower().startswith(low) for o in f["значения"] if o):
                errors.append(f"«{f['синоним']}»: нет значения «{text}» в списке ({', '.join(o for o in f['значения'] if o)})")
    try:
        url = screen_url(base, obj["имя"], values)
    except WebError as exc:
        errors.append(str(exc))
        url = ""
    if errors:
        return {"ошибка": "; ".join(errors)}
    return {"проверка": "пройдена по карте", "экран": url, "действие": action["имя"], "риск": action["риск"],
            "значения": {fields[k]["синоним"]: v for k, v in data.items()}}


def _ensure_session(page, url: str) -> dict:
    final = page.navigate(url)
    state = page.js(RESULT_JS)
    if state["password"]:
        raise WebError("Нужен вход: войдите в систему во вкладке браузера приложения и повторите")
    if pattern(final) != pattern(url):
        raise WebError(f"Вместо {pattern(url)} открылась страница {pattern(final)}")
    return state


def perform(page, base: str, obj: dict, action: dict, values: dict) -> dict:
    """Выполнить подтверждённое действие: заполнить форму на экране и нажать кнопку."""
    plan = check(base, obj, action, values)
    if "ошибка" in plan:
        return plan
    page.safe_mode(True)
    try:
        _ensure_session(page, plan["экран"])
    except WebError as exc:
        return {"ошибка": str(exc)}
    path = action["как"]["адрес"].replace("{id}", str(values.get("id", "")))
    data = {k: v for k, v in values.items() if k != "id"}
    since = len(page.events)
    page.allow_once("POST", path)
    filled = page.js(f"{FILL_JS}({json.dumps(path)}, 'post', {json.dumps(action['как']['кнопка'])}, "
                     f"{json.dumps(data, ensure_ascii=False)})")
    if filled.get("error"):
        page.clear_allowed()
        return {"ошибка": filled["error"]}
    try:
        page.wait("Page.loadEventFired", since)
    except Exception:  # noqa: BLE001
        page.clear_allowed()
        return {"ошибка": "После нажатия страница не загрузилась", "заблокировано": page.blocked[-3:]}
    page.clear_allowed()
    if ("POST", path) not in page.passed:
        return {"ошибка": "Запрос действия не был отправлен", "заблокировано": page.blocked[-3:]}
    state = page.js(RESULT_JS)
    errors = [mask_pd(e, strict=False) for e in state["errors"] + [f"поле «{x}»" for x in state["invalid"]]]
    return {"выполнено": not errors, "действие": action["имя"], "экран_после": pattern(state["url"]),
            "сообщения": [mask_pd(m, strict=False) for m in state["messages"]], **({"ошибки": errors} if errors else {})}


def read_screen(page, base: str, obj: dict, filter: dict, fields: list[str] | None, limit: int = MAX_ROWS) -> dict:
    """Строки таблицы экрана или поля карточки. ПД не выдаются."""
    filter = dict(filter or {})
    values = {"id": filter.pop("id")} if "id" in filter else {}
    get_form = next((f for f in obj.get("формы", []) if f["метод"] == "get"), None)
    query = {k: filter.pop(k) for k in list(filter) if get_form and k in {x["имя"] for x in get_form["поля"]}}
    try:
        url = screen_url(base, obj["имя"], values)
    except WebError as exc:
        return {"ошибка": str(exc)}
    if query:
        url += "?" + urlencode(query)
    page.safe_mode(True)
    try:
        _ensure_session(page, url)
    except WebError as exc:
        return {"ошибка": str(exc)}
    data = page.js(READ_JS)
    # поля просмотра (dl/dt) отдаются и рядом с таблицей: на одном экране бывают и сводка, и список
    view_part = {}
    if data["view"]:
        view_part["поля"] = {k: mask_pd(v, strict=False) for k, v in data["view"] if not map_format.is_pd(k)}
        hidden_view = [k for k, _ in data["view"] if map_format.is_pd(k)]
        if hidden_view:
            view_part["скрыты_поля_с_пд"] = hidden_view
    if data["tables"]:
        table = data["tables"][0]
        headers = table["headers"]
        pd = {h for h in headers if map_format.is_pd(h)}
        asked = [h for h in (fields or headers) if h in headers and h not in pd]
        unknown = [h for h in [*(fields or []), *filter] if h not in headers]
        if unknown:
            return {"ошибка": f"На экране нет столбцов: {', '.join(unknown)}", "столбцы": headers}
        blocked = [h for h in [*(fields or []), *filter] if h in pd]
        if blocked:
            return {"ошибка": f"Столбцы с персональными данными не выдаются: {', '.join(blocked)}"}
        rows = []
        for cells in table["rows"]:
            row = dict(zip(headers, cells))
            if len(cells) == 1 and len(headers) > 1:
                continue  # строка «нет записей»
            if all(str(v).strip().lower() == str(row.get(k, "")).strip().lower() for k, v in filter.items()):
                rows.append({h: mask_pd(row.get(h, ""), strict=False) for h in asked})
        return {"экран": pattern(data["url"]), "столбцы": asked, "строк": len(rows), "строки": rows[:limit],
                **({"скрыты_столбцы_с_пд": sorted(pd)} if pd else {}),
                **({"обрезано_до": limit} if len(rows) > limit else {}),
                **({} if fields or filter else view_part)}
    if data["view"]:
        view = {k: mask_pd(v, strict=False) for k, v in data["view"] if not map_format.is_pd(k)}
        hidden = [k for k, _ in data["view"] if map_format.is_pd(k)]
        return {"экран": pattern(data["url"]), "поля": view, **({"скрыты_поля_с_пд": hidden} if hidden else {})}
    return {"экран": pattern(data["url"]), "ошибка": "На экране нет таблицы и полей просмотра"}
