"""Универсальные запросы: язык запросов 1С → SQL демо-базы (demo_db.py).

Агент пишет обычный запрос 1С, опираясь на карту системы. Сейчас запрос переводится в SQL и выполняется
в демо-базе; при подключении к настоящей 1С тот же текст будет выполняться через COM (Новый Запрос)
без изменений.

Поддерживается подмножество языка: ВЫБРАТЬ [РАЗЛИЧНЫЕ] [ПЕРВЫЕ n], ИЗ, соединения (ЛЕВОЕ/ВНУТРЕННЕЕ/ПРАВОЕ/
ПОЛНОЕ СОЕДИНЕНИЕ … ПО), ГДЕ, СГРУППИРОВАТЬ ПО, ИМЕЮЩИЕ, УПОРЯДОЧИТЬ ПО, ОБЪЕДИНИТЬ [ВСЕ], вложенные
запросы, ВЫБОР КОГДА, агрегатные функции, функции дат, ЗНАЧЕНИЕ(...), ССЫЛКА, параметры &Имя,
обращение через точку (Т.Клиент.Наименование), табличные части (Документ.ЗаказНаряд.Услуги),
виртуальные таблицы .Остатки, .Обороты (с периодичностью) и .СрезПоследних.

Не поддерживаются (вернётся понятная ошибка): пакеты через «;», ПОМЕСТИТЬ и временные таблицы, ИТОГИ,
ИЕРАРХИЯ, ДЛЯ ИЗМЕНЕНИЯ, «*».

Безопасность: запрос только читает (соединение с PRAGMA query_only), поля с персональными данными
(PD_FIELDS) запрещены, результат ограничен MAX_ROWS строками.
"""

import re
import sqlite3
from calendar import monthrange
from datetime import datetime, timedelta
from typing import Any

PD_FIELDS = {"Телефон", "Email", "ЭлектроннаяПочта", "ИНН", "VIN", "Паспорт", "АдресПроживания"}
MAX_ROWS = 200


class QueryError(Exception):
    """Ошибка в тексте запроса. Сообщение рассчитано на то, что агент исправит запрос сам."""


# ---------------------------------------------------------------- разбор на лексемы

_TOKEN = re.compile(r"""
    (?P<ws>\s+|//[^\n]*)
  | (?P<str>"(?:[^"]|"")*")
  | (?P<num>\d+(?:\.\d+)?)
  | (?P<param>&[\wА-Яа-яЁё]+)
  | (?P<chain>[A-Za-zА-Яа-яЁё_][\wА-Яа-яЁё]*(?:\.[A-Za-zА-Яа-яЁё_][\wА-Яа-яЁё]*)*)
  | (?P<op><=|>=|<>|[=<>+\-*/(),;.])
""", re.X)


def tokenize(text: str) -> list[tuple[str, str]]:
    tokens, pos = [], 0
    while pos < len(text):
        m = _TOKEN.match(text, pos)
        if not m:
            raise QueryError(f"Непонятный символ в запросе: {text[pos:pos + 20]!r}")
        pos = m.end()
        if m.lastgroup != "ws":
            tokens.append((m.lastgroup, m.group()))
    return tokens


KEYWORDS = {
    "ВЫБРАТЬ": "SELECT", "РАЗЛИЧНЫЕ": "DISTINCT", "ИЗ": "FROM", "ГДЕ": "WHERE", "КАК": "AS", "И": "AND",
    "ИЛИ": "OR", "НЕ": "NOT", "ИМЕЮЩИЕ": "HAVING", "УБЫВ": "DESC", "ВОЗР": "ASC", "ВЫБОР": "CASE",
    "КОГДА": "WHEN", "ТОГДА": "THEN", "ИНАЧЕ": "ELSE", "КОНЕЦ": "END", "ПОДОБНО": "LIKE", "В": "IN",
    "МЕЖДУ": "BETWEEN", "ЕСТЬ": "IS", "NULL": "NULL", "ИСТИНА": "1", "ЛОЖЬ": "0", "ОБЪЕДИНИТЬ": "UNION",
    "ВСЕ": "ALL", "СОЕДИНЕНИЕ": "JOIN", "ЛЕВОЕ": "LEFT", "ПРАВОЕ": "RIGHT", "ВНУТРЕННЕЕ": "INNER",
    "ПОЛНОЕ": "FULL", "ВНЕШНЕЕ": "OUTER", "СГРУППИРОВАТЬ": "GROUP", "УПОРЯДОЧИТЬ": "ORDER",
    "НЕОПРЕДЕЛЕНО": "NULL", "СПЕЦСИМВОЛ": "ESCAPE",
}
ENGLISH = {
    "SELECT": "ВЫБРАТЬ", "DISTINCT": "РАЗЛИЧНЫЕ", "FROM": "ИЗ", "WHERE": "ГДЕ", "AS": "КАК", "AND": "И",
    "OR": "ИЛИ", "NOT": "НЕ", "HAVING": "ИМЕЮЩИЕ", "DESC": "УБЫВ", "ASC": "ВОЗР", "CASE": "ВЫБОР",
    "WHEN": "КОГДА", "THEN": "ТОГДА", "ELSE": "ИНАЧЕ", "END": "КОНЕЦ", "LIKE": "ПОДОБНО", "IN": "В",
    "BETWEEN": "МЕЖДУ", "IS": "ЕСТЬ", "TRUE": "ИСТИНА", "FALSE": "ЛОЖЬ", "UNION": "ОБЪЕДИНИТЬ", "ALL": "ВСЕ",
    "JOIN": "СОЕДИНЕНИЕ", "LEFT": "ЛЕВОЕ", "RIGHT": "ПРАВОЕ", "INNER": "ВНУТРЕННЕЕ", "FULL": "ПОЛНОЕ",
    "OUTER": "ВНЕШНЕЕ", "GROUP": "СГРУППИРОВАТЬ", "ORDER": "УПОРЯДОЧИТЬ", "BY": "ПО", "ON": "ПО",
    "TOP": "ПЕРВЫЕ", "VALUE": "ЗНАЧЕНИЕ", "REFS": "ССЫЛКА",
}
FUNCTIONS = {
    "СУММА": "SUM", "КОЛИЧЕСТВО": "COUNT", "МАКСИМУМ": "MAX", "МИНИМУМ": "MIN", "СРЕДНЕЕ": "AVG",
    "ЕСТЬNULL": "IFNULL", "ПОДСТРОКА": "substr", "ВРЕГ": "upper", "НРЕГ": "lower", "СТРДЛИНА": "length",
    "SUM": "SUM", "COUNT": "COUNT", "MAX": "MAX", "MIN": "MIN", "AVG": "AVG", "ISNULL": "IFNULL",
    "ВЫРАЗИТЬ": None,  # особый случай
}
DATE_FUNCTIONS = {"ГОД", "КВАРТАЛ", "МЕСЯЦ", "ДЕНЬ", "ДЕНЬНЕДЕЛИ", "ДАТАВРЕМЯ", "НАЧАЛОПЕРИОДА",
                  "КОНЕЦПЕРИОДА", "ДОБАВИТЬКДАТЕ", "РАЗНОСТЬДАТ", "ПРЕДСТАВЛЕНИЕ"}
PERIODS = {"ГОД", "КВАРТАЛ", "МЕСЯЦ", "НЕДЕЛЯ", "ДЕНЬ", "ЧАС", "МИНУТА", "СЕКУНДА", "ДЕКАДА", "ПОЛУГОДИЕ"}
UNSUPPORTED = {"ПОМЕСТИТЬ": "временные таблицы (ПОМЕСТИТЬ)", "ИТОГИ": "ИТОГИ", "ИЕРАРХИЯ": "ИЕРАРХИЯ",
               "УНИЧТОЖИТЬ": "УНИЧТОЖИТЬ", "ИЗМЕНЕНИЯ": "ДЛЯ ИЗМЕНЕНИЯ", "АВТОУПОРЯДОЧИВАНИЕ": None}
VIRTUAL = {"Остатки", "Обороты", "СрезПоследних", "СрезПервых", "ОстаткиИОбороты"}


def _q(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _upper(word: str) -> str:
    w = word.upper().replace("Ё", "Е")
    return ENGLISH.get(w, w)


# ---------------------------------------------------------------- функции дат для SQLite

def _dt(value: Any) -> datetime | None:
    if value is None:
        return None
    text = str(value).replace("T", " ")
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d"):
        try:
            return datetime.strptime(text[:19] if " " in text else text[:10], fmt)
        except ValueError:
            continue
    return None


def _fmt(d: datetime) -> str:
    return d.strftime("%Y-%m-%d %H:%M:%S")


def _start(value, period):
    d = _dt(value)
    if d is None:
        return None
    p = str(period).upper()
    if p == "ГОД":
        d = d.replace(month=1, day=1)
    elif p == "ПОЛУГОДИЕ":
        d = d.replace(month=1 if d.month <= 6 else 7, day=1)
    elif p == "КВАРТАЛ":
        d = d.replace(month=(d.month - 1) // 3 * 3 + 1, day=1)
    elif p == "МЕСЯЦ":
        d = d.replace(day=1)
    elif p == "ДЕКАДА":
        d = d.replace(day=min((d.day - 1) // 10 * 10 + 1, 21))
    elif p == "НЕДЕЛЯ":
        d = d - timedelta(days=d.weekday())
    if p == "ЧАС":
        return _fmt(d.replace(minute=0, second=0))
    if p == "МИНУТА":
        return _fmt(d.replace(second=0))
    return _fmt(d.replace(hour=0, minute=0, second=0)) if p != "СЕКУНДА" else _fmt(d)


def _end(value, period):
    start = _dt(_start(value, period))
    if start is None:
        return None
    p = str(period).upper()
    if p == "ГОД":
        nxt = start.replace(year=start.year + 1)
    elif p in ("МЕСЯЦ", "КВАРТАЛ", "ПОЛУГОДИЕ"):
        months = {"МЕСЯЦ": 1, "КВАРТАЛ": 3, "ПОЛУГОДИЕ": 6}[p]
        m = start.month - 1 + months
        nxt = start.replace(year=start.year + m // 12, month=m % 12 + 1)
    elif p == "ДЕКАДА":
        nxt = (start.replace(day=start.day + 10) if start.day < 21
               else start.replace(day=monthrange(start.year, start.month)[1]) + timedelta(days=1))
    else:
        nxt = start + {"НЕДЕЛЯ": timedelta(days=7), "ДЕНЬ": timedelta(days=1), "ЧАС": timedelta(hours=1),
                       "МИНУТА": timedelta(minutes=1)}.get(p, timedelta(seconds=1))
    return _fmt(nxt - timedelta(seconds=1))


def _add(value, period, n):
    d = _dt(value)
    if d is None:
        return None
    p, n = str(period).upper(), int(n)
    if p in ("ГОД", "КВАРТАЛ", "МЕСЯЦ", "ПОЛУГОДИЕ"):
        months = n * {"ГОД": 12, "ПОЛУГОДИЕ": 6, "КВАРТАЛ": 3, "МЕСЯЦ": 1}[p]
        m = d.month - 1 + months
        y, m = d.year + m // 12, m % 12 + 1
        return _fmt(d.replace(year=y, month=m, day=min(d.day, monthrange(y, m)[1])))
    step = {"НЕДЕЛЯ": timedelta(days=7), "ДЕКАДА": timedelta(days=10), "ДЕНЬ": timedelta(days=1),
            "ЧАС": timedelta(hours=1), "МИНУТА": timedelta(minutes=1)}.get(p, timedelta(seconds=1))
    return _fmt(d + step * n)


def _diff(a, b, period):
    x, y = _dt(a), _dt(b)
    if x is None or y is None:
        return None
    p = str(period).upper()
    if p in ("ГОД", "КВАРТАЛ", "МЕСЯЦ"):
        months = (y.year - x.year) * 12 + y.month - x.month
        return months // {"ГОД": 12, "КВАРТАЛ": 3, "МЕСЯЦ": 1}[p]
    seconds = (y - x).total_seconds()
    return int(seconds // {"ДЕНЬ": 86400, "ЧАС": 3600, "МИНУТА": 60}.get(p, 1))


def register_functions(conn: sqlite3.Connection, presentation: dict[str, str]) -> None:
    part = lambda fmt: (lambda v: int(_dt(v).strftime(fmt)) if _dt(v) else None)  # noqa: E731
    conn.create_function("ГОД", 1, part("%Y"), deterministic=True)
    conn.create_function("МЕСЯЦ", 1, part("%m"), deterministic=True)
    conn.create_function("ДЕНЬ", 1, part("%d"), deterministic=True)
    conn.create_function("КВАРТАЛ", 1, lambda v: (_dt(v).month - 1) // 3 + 1 if _dt(v) else None, deterministic=True)
    conn.create_function("ДЕНЬНЕДЕЛИ", 1, lambda v: _dt(v).isoweekday() if _dt(v) else None, deterministic=True)
    conn.create_function("ДАТАВРЕМЯ", -1, lambda *a: _fmt(datetime(*[int(x) for x in a])), deterministic=True)
    conn.create_function("НАЧАЛОПЕРИОДА", 2, _start, deterministic=True)
    conn.create_function("КОНЕЦПЕРИОДА", 2, _end, deterministic=True)
    conn.create_function("ДОБАВИТЬКДАТЕ", 3, _add, deterministic=True)
    conn.create_function("РАЗНОСТЬДАТ", 3, _diff, deterministic=True)
    conn.create_function("ПРЕДСТАВЛЕНИЕ", 1, lambda v: presentation.get(v, v), deterministic=True)


# ---------------------------------------------------------------- трансляция

class _Source:
    def __init__(self, alias: str, sql: str, columns: dict[str, list[str]], title: str) -> None:
        self.alias, self.sql, self.columns, self.title = alias, sql, columns, title


class Translator:
    def __init__(self, tables: dict[str, dict[str, list[str]]]) -> None:
        self.tables = tables
        self.lower = {t.lower().replace("ё", "е"): t for t in tables}

    # --- таблицы и виртуальные таблицы
    def _table(self, chain: str) -> str | None:
        return self.lower.get(chain.lower().replace("ё", "е"))

    def _register_fields(self, table: str) -> tuple[list[str], list[str]]:
        cols = self.tables[table]
        service = {"Период", "Регистратор", "ВидДвижения", "НомерСтроки", "Активность"}
        # измерения и ресурсы различаем по типам: у ресурсов числовой тип
        dims = [c for c, t in cols.items() if c not in service and not (t and t[0].startswith("Число"))]
        res = [c for c, t in cols.items() if c not in service and t and t[0].startswith("Число")]
        return dims, res

    def _virtual(self, table: str, kind: str, args: list[list[tuple[str, str]]], ctx: dict) -> tuple[str, dict]:
        cols = self.tables[table]
        dims, res = self._register_fields(table)
        q_dims = ", ".join(_q(d) for d in dims)
        args = [a for a in args]
        balance = "ВидДвижения" in cols

        def arg_sql(i: int) -> str | None:
            if i < len(args) and args[i]:
                return self._expr(args[i], ctx, base=table)
            return None

        if kind == "Остатки":
            if not balance:
                raise QueryError(f"У регистра {table} нет остатков (это регистр оборотов), используйте .Обороты")
            where = [f"{_q('Период')} < {p}" for p in [arg_sql(0)] if p]
            where += [c for c in [arg_sql(1)] if c]
            sums = ", ".join(f"SUM(CASE WHEN ВидДвижения = 'Приход' THEN {_q(r)} ELSE -{_q(r)} END) AS {_q(r + 'Остаток')}"
                             for r in res)
            sql = (f"SELECT {q_dims}, {sums} FROM {_q(table)}" + (f" WHERE {' AND '.join(where)}" if where else "")
                   + f" GROUP BY {q_dims}")
            return sql, {**{d: cols[d] for d in dims}, **{r + "Остаток": [] for r in res}}
        if kind == "Обороты":
            where = [f"{_q('Период')} >= {p}" for p in [arg_sql(0)] if p]
            where += [f"{_q('Период')} <= {p}" for p in [arg_sql(1)] if p]
            period_cols, period_expr, extra = "", "", {}
            if len(args) > 2 and args[2]:
                period = _upper(args[2][0][1])
                if period == "РЕГИСТРАТОР":
                    period_expr = _q("Регистратор")
                    period_cols, extra = f"{period_expr}, ", {"Регистратор": cols["Регистратор"]}
                elif period in PERIODS:
                    period_expr = f"НАЧАЛОПЕРИОДА({_q('Период')}, '{period}')"
                    period_cols = f"{period_expr} AS {_q('Период')}, "
                    extra = {"Период": []}
                elif period not in ("ПЕРИОД", "АВТО"):
                    raise QueryError(f"Неизвестная периодичность {args[2][0][1]} в .Обороты")
            where += [c for c in [arg_sql(3)] if c]
            if balance:
                sums = ", ".join(
                    f"SUM(CASE WHEN ВидДвижения = 'Приход' THEN {_q(r)} ELSE 0 END) AS {_q(r + 'Приход')}, "
                    f"SUM(CASE WHEN ВидДвижения = 'Расход' THEN {_q(r)} ELSE 0 END) AS {_q(r + 'Расход')}, "
                    f"SUM(CASE WHEN ВидДвижения = 'Приход' THEN {_q(r)} ELSE -{_q(r)} END) AS {_q(r + 'Оборот')}"
                    for r in res)
                out = {k: [] for r in res for k in (r + "Приход", r + "Расход", r + "Оборот")}
            else:
                sums = ", ".join(f"SUM({_q(r)}) AS {_q(r + 'Оборот')}" for r in res)
                out = {r + "Оборот": [] for r in res}
            group = ", ".join(x for x in (period_expr, q_dims) if x)
            sql = (f"SELECT {period_cols}{q_dims}, {sums} FROM {_q(table)}"
                   + (f" WHERE {' AND '.join(where)}" if where else "") + f" GROUP BY {group}")
            return sql, {**extra, **{d: cols[d] for d in dims}, **out}
        if kind in ("СрезПоследних", "СрезПервых"):
            agg = "MAX" if kind == "СрезПоследних" else "MIN"
            p = arg_sql(0)
            cond = arg_sql(1)
            match = " AND ".join(f"t2.{_q(d)} IS t.{_q(d)}" for d in dims) or "1"
            inner = f"SELECT {agg}(t2.{_q('Период')}) FROM {_q(table)} t2 WHERE {match}"
            if p:
                inner += f" AND t2.{_q('Период')} {'<=' if agg == 'MAX' else '>='} {p}"
            sql = f"SELECT t.* FROM {_q(table)} t WHERE t.{_q('Период')} = ({inner})"
            if cond:
                sql = f"SELECT * FROM ({sql}) WHERE {cond}"
            return sql, dict(cols)
        raise QueryError(f"Виртуальная таблица {kind} пока не поддерживается: используйте .Остатки или .Обороты")

    # --- источники в ИЗ и СОЕДИНЕНИЕ
    def _parse_sources(self, tokens: list[tuple[str, str]], ctx: dict) -> tuple[dict[int, tuple[int, str]], list[_Source]]:
        """Находит источники. Возвращает замены диапазонов лексем на SQL и список источников."""
        replace: dict[int, tuple[int, str]] = {}
        sources: list[_Source] = []
        i = 0
        while i < len(tokens):
            kind, text = tokens[i]
            if kind == "chain" and _upper(text) in ("ИЗ", "СОЕДИНЕНИЕ") and i + 1 < len(tokens):
                j = i + 1
                k, chain = tokens[j]
                if k == "op" and chain == "(":
                    # вложенный запрос в ИЗ: его собственные источники разберутся при обходе,
                    # а здесь регистрируем псевдоним и колонки по списку ВЫБРАТЬ
                    depth, end = 0, j
                    while end < len(tokens):
                        if tokens[end] == ("op", "("):
                            depth += 1
                        elif tokens[end] == ("op", ")"):
                            depth -= 1
                            if depth == 0:
                                break
                        end += 1
                    after = end + 1
                    if after < len(tokens) and _upper(tokens[after][1]) == "КАК":
                        after += 1
                    if after < len(tokens) and tokens[after][0] == "chain" and "." not in tokens[after][1]:
                        alias = tokens[after][1]
                        sources.append(_Source(alias, "", self._subquery_columns(tokens[j + 1:end], sources),
                                               f"вложенный запрос {alias}"))
                        replace[after] = (after + 1, _q(alias))
                        if tokens[after - 1][0] == "chain" and _upper(tokens[after - 1][1]) == "КАК":
                            replace[after - 1] = (after + 1, f"AS {_q(alias)}")
                    i += 1
                    continue
                if k != "chain":
                    i += 1
                    continue
                parts = chain.split(".")
                args: list[list[tuple[str, str]]] = []
                end = j + 1
                virtual = None
                if parts[-1] in VIRTUAL and self._table(".".join(parts[:-1])):
                    virtual, table = parts[-1], self._table(".".join(parts[:-1]))
                else:
                    table = self._table(chain)
                if table is None:
                    raise QueryError(f"Нет такой таблицы: {chain}. Посмотрите имена в карте системы "
                                     "(describe_object / search_system_map).")
                if end < len(tokens) and tokens[end] == ("op", "("):
                    depth, cur = 0, []
                    end += 1
                    while end < len(tokens):
                        t = tokens[end]
                        if t == ("op", "(") :
                            depth += 1
                        elif t == ("op", ")"):
                            if depth == 0:
                                break
                            depth -= 1
                        if t == ("op", ",") and depth == 0:
                            args.append(cur)
                            cur = []
                        else:
                            cur.append(t)
                        end += 1
                    args.append(cur)
                    end += 1
                alias = parts[-1] if virtual is None else parts[-2]
                explicit = end < len(tokens) and tokens[end][0] == "chain" and _upper(tokens[end][1]) == "КАК"
                if explicit:
                    end += 1
                # после КАК псевдонимом может быть любое слово (даже «В»), без КАК — только не ключевое
                if (end < len(tokens) and tokens[end][0] == "chain" and "." not in tokens[end][1]
                        and (explicit or (_upper(tokens[end][1]) not in KEYWORDS and _upper(tokens[end][1]) not in
                                          ("ПО", "СГРУППИРОВАТЬ", "УПОРЯДОЧИТЬ", "ПЕРВЫЕ")))):
                    alias = tokens[end][1]
                    end += 1
                if virtual:
                    sql, cols = self._virtual(table, virtual, args, {**ctx, "sources": []})
                    src = _Source(alias, f"({sql})", cols, f"{table}.{virtual}")
                else:
                    src = _Source(alias, _q(table), self.tables[table], table)
                sources.append(src)
                replace[j] = (end, f"{src.sql} AS {_q(alias)}")
                i = end
                continue
            i += 1
        return replace, sources

    def _subquery_columns(self, inner: list[tuple[str, str]], known: list[_Source]) -> dict[str, list[str]]:
        """Колонки вложенного запроса: имена из списка ВЫБРАТЬ, типы — если поле взято прямо из таблицы."""
        start = next((k for k, t in enumerate(inner) if _upper(t[1]) == "ВЫБРАТЬ"), None)
        stop = next((k for k, t in enumerate(inner) if t[0] == "chain" and _upper(t[1]) == "ИЗ"), len(inner))
        if start is None:
            return {}
        items, cur, depth = [], [], 0
        for t in inner[start + 1:stop]:
            if t == ("op", "("):
                depth += 1
            elif t == ("op", ")"):
                depth -= 1
            if t == ("op", ",") and depth == 0:
                items.append(cur)
                cur = []
            else:
                cur.append(t)
        items.append(cur)
        # источники вложенного запроса ещё не разобраны: смотрим таблицы прямо в его ИЗ
        inner_aliases: dict[str, dict[str, list[str]]] = {s.alias: s.columns for s in known}
        for k, t in enumerate(inner):
            if t[0] == "chain" and _upper(t[1]) in ("ИЗ", "СОЕДИНЕНИЕ") and k + 1 < len(inner):
                name = inner[k + 1][1]
                parts = name.split(".")
                table = self._table(name) or (self._table(".".join(parts[:-1])) if parts[-1] in VIRTUAL else None)
                if table is None:
                    continue
                cols = dict(self.tables[table])
                if parts[-1] in VIRTUAL:
                    dims, res = self._register_fields(table)
                    cols.update({r + s: [] for r in res for s in ("Остаток", "Оборот", "Приход", "Расход")})
                    cols["Период"] = []
                j = k + 2
                if j < len(inner) and inner[j] == ("op", "("):  # параметры виртуальной таблицы
                    depth = 0
                    while j < len(inner):
                        depth += {"(": 1, ")": -1}.get(inner[j][1], 0) if inner[j][0] == "op" else 0
                        j += 1
                        if depth == 0:
                            break
                if j < len(inner) and inner[j][0] == "chain" and _upper(inner[j][1]) == "КАК":
                    j += 1
                alias = inner[j][1] if j < len(inner) and inner[j][0] == "chain" else parts[-1]
                inner_aliases[alias] = cols
        columns: dict[str, list[str]] = {}
        for item in items:
            names = [t for t in item if t[0] == "chain"]
            if not names:
                continue
            if len(item) >= 2 and _upper(item[-2][1]) == "КАК":
                name, expr = item[-1][1], item[:-2]
            else:
                name, expr = names[-1][1].split(".")[-1], item
            types: list[str] = []
            if len(expr) == 1 and expr[0][0] == "chain" and "." in expr[0][1]:
                a, *fields = expr[0][1].split(".")
                cols = inner_aliases.get(a, {})
                if len(fields) == 1 and fields[0] in cols:
                    types = cols[fields[0]]
            columns[name] = types
        return columns

    # --- обращение через точку
    def _deref(self, expr: str, types: list[str], fields: list[str], where: str) -> tuple[str, list[str]]:
        for f in fields:
            if f in PD_FIELDS:
                raise QueryError(f"Поле {f} содержит персональные данные и через агента не выдаётся.")
            targets = [t for t in types if t in self.tables]
            if not targets:
                raise QueryError(f"Поле {where} не ссылка, к нему нельзя обращаться через точку (.{f}).")
            options = [(t, self.tables[t][f]) for t in targets if f in self.tables[t]]
            if not options:
                avail = ", ".join(sorted(self.tables[targets[0]]))
                raise QueryError(f"У {targets[0]} нет поля {f}. Есть: {avail}.")
            subs = [f"(SELECT {_q(f)} FROM {_q(t)} WHERE {_q('Ссылка')} = {expr})" for t, _ in options]
            expr = subs[0] if len(subs) == 1 else f"COALESCE({', '.join(subs)})"
            types = [x for _, ts in options for x in ts]
            where = f"{where}.{f}"
        return expr, types

    def _chain(self, chain: str, ctx: dict, base: str | None = None) -> str:
        parts = chain.split(".")
        if parts[0] in ("Перечисление", "Перечисления") and len(parts) == 3:
            return f"'Перечисление.{parts[1]}:{parts[2]}'"
        sources: list[_Source] = ctx["sources"]
        by_alias = {s.alias.lower(): s for s in sources}
        if base is not None:  # условие внутри параметров виртуальной таблицы: поля самого регистра
            cols = self.tables[base]
            if parts[0] in cols:
                expr, _ = self._deref(_q(parts[0]), cols[parts[0]], parts[1:], parts[0])
                return expr
        if parts[0].lower() in by_alias:
            src = by_alias[parts[0].lower()]
            if len(parts) == 1:
                return _q(src.alias)
            field = parts[1]
            if field in PD_FIELDS:
                raise QueryError(f"Поле {field} содержит персональные данные и через агента не выдаётся.")
            if field not in src.columns:
                raise QueryError(f"У {src.title} (псевдоним {src.alias}) нет поля {field}. "
                                 f"Есть: {', '.join(sorted(src.columns))}.")
            expr, _ = self._deref(f"{_q(src.alias)}.{_q(field)}", src.columns[field], parts[2:],
                                  f"{src.alias}.{field}")
            return expr
        owners = [s for s in sources if parts[0] in s.columns]
        if len(owners) == 1:
            if parts[0] in PD_FIELDS:
                raise QueryError(f"Поле {parts[0]} содержит персональные данные и через агента не выдаётся.")
            expr, _ = self._deref(f"{_q(owners[0].alias)}.{_q(parts[0])}", owners[0].columns[parts[0]],
                                  parts[1:], parts[0])
            return expr
        if len(parts) == 1:
            return _q(parts[0])  # псевдоним поля из ВЫБРАТЬ (в УПОРЯДОЧИТЬ ПО и т. п.)
        raise QueryError(f"Не понятно, к какой таблице относится {chain}. Укажите псевдоним: Т.{chain}.")

    def _expr(self, tokens: list[tuple[str, str]], ctx: dict, base: str | None = None) -> str:
        # вложенный фрагмент: замены источников заданы по номерам лексем всего запроса, здесь они не нужны
        out, _ = self._emit(tokens, {**ctx, "replace": {}, "aliases": set()}, base)
        return out

    def _emit(self, tokens: list[tuple[str, str]], ctx: dict, base: str | None = None) -> tuple[str, int | None]:
        out: list[str] = []
        limit = None
        i = 0
        prev_kw = ""
        depth = 0
        select_depth: int | None = None  # глубина скобок, на которой сейчас идёт список ВЫБРАТЬ
        order_by = False
        while i < len(tokens):
            kind, text = tokens[i]
            nxt = tokens[i + 1] if i + 1 < len(tokens) else ("", "")
            if i in ctx.get("replace", {}):
                end, sql = ctx["replace"][i]
                out.append(sql)
                i = end
                continue
            if kind == "str":
                out.append("'" + text[1:-1].replace('""', '"').replace("'", "''") + "'")
            elif kind == "num":
                out.append(text)
            elif kind == "param":
                name = text[1:]
                if name not in ctx["params"]:
                    raise QueryError(f"Не передан параметр &{name}")
                key = f"p{len(ctx['bind'])}"
                ctx["bind"][key] = ctx["params"][name]
                out.append(f":{key}")
            elif kind == "op":
                if text == ";":
                    raise QueryError("Пакеты запросов (несколько запросов через «;») не поддерживаются.")
                if text == "*" and out and out[-1] in ("SELECT", "DISTINCT", ","):
                    raise QueryError("«*» не поддерживается: перечислите нужные поля.")
                if text == "(":
                    depth += 1
                elif text == ")":
                    depth -= 1
                out.append(text)
            elif out and out[-1] == "AS":
                out.append(_q(text))  # псевдоним поля после КАК
            else:
                word = _upper(text)
                if word in UNSUPPORTED:
                    if UNSUPPORTED[word] is None:
                        i += 1
                        continue
                    raise QueryError(f"{UNSUPPORTED[word]} не поддерживается в демо-режиме.")
                if word == "ПЕРВЫЕ" and nxt[0] == "num":
                    limit = int(nxt[1])
                    i += 2
                    continue
                if word == "ДЛЯ" and _upper(nxt[1]) == "ИЗМЕНЕНИЯ":
                    raise QueryError("ДЛЯ ИЗМЕНЕНИЯ не поддерживается: инструмент только читает.")
                if word == "ПО":
                    out.append("BY" if prev_kw in ("GROUP", "ORDER") else "ON")
                    order_by = prev_kw == "ORDER"
                    prev_kw = "BY"
                elif word == "ЗНАЧЕНИЕ" and nxt == ("op", "("):
                    inner = tokens[i + 2][1] if i + 2 < len(tokens) else ""
                    p = inner.split(".")
                    if len(p) != 3:
                        raise QueryError(f"ЗНАЧЕНИЕ({inner}): ожидается Перечисление.Имя.Значение")
                    out.append("NULL" if p[2] == "ПустаяСсылка" else
                               f"'{'Перечисление' if p[0].startswith('Перечислени') else p[0]}.{p[1]}:{p[2]}'")
                    i += 4
                    continue
                elif word == "ССЫЛКА":
                    target = self._table(nxt[1]) or nxt[1]
                    out.append(f"LIKE '{target}:%'")
                    i += 2
                    continue
                elif word == "ВЫРАЗИТЬ" and nxt == ("op", "("):
                    # ВЫРАЗИТЬ(x КАК Тип): в SQLite типы не нужны, оставляем выражение
                    depth, j, inner = 0, i + 2, []
                    while j < len(tokens):
                        t = tokens[j]
                        if t == ("op", "("):
                            depth += 1
                        elif t == ("op", ")"):
                            if depth == 0:
                                break
                            depth -= 1
                        inner.append(t)
                        j += 1
                    cut = next((k for k, t in enumerate(inner) if t[0] == "chain" and _upper(t[1]) == "КАК"), len(inner))
                    out.append("(" + self._expr(inner[:cut], ctx, base) + ")")
                    i = j + 1
                    continue
                elif word in FUNCTIONS and nxt == ("op", "("):
                    out.append(FUNCTIONS[word])
                elif word in DATE_FUNCTIONS and nxt == ("op", "("):
                    out.append(word)
                elif word in PERIODS and nxt != ("op", "(") and "." not in text:
                    out.append(f"'{word}'")
                elif word in KEYWORDS and "." not in text:
                    sql = KEYWORDS[word]
                    out.append(sql)
                    prev_kw = sql if sql not in ("AND", "OR", "NOT", "DESC", "ASC") else prev_kw
                    if sql == "SELECT":
                        select_depth = depth
                    elif sql == "FROM" and depth == select_depth:
                        select_depth = None
                elif prev_kw == "BY" and text in ctx.get("aliases", ()):
                    # как в 1С: ссылки упорядочиваются по представлению, а не по внутреннему ключу
                    out.append(f"ПРЕДСТАВЛЕНИЕ({_q(text)})" if order_by else _q(text))
                elif prev_kw == "BY" and order_by:
                    out.append(f"ПРЕДСТАВЛЕНИЕ({self._chain(text, ctx, base)})")
                else:
                    out.append(self._chain(text, ctx, base))
                    # поле в ВЫБРАТЬ без КАК получает имя последней части, как в 1С
                    ends_item = nxt == ("op", ",") or (nxt[0] == "chain" and _upper(nxt[1]) == "ИЗ") or nxt == ("", "")
                    if select_depth == depth and ends_item and out[-2:-1] != ["AS"]:
                        out.append(f"AS {_q(text.split('.')[-1])}")
            i += 1
        return " ".join(out), limit

    def translate(self, text: str, params: dict | None = None) -> tuple[str, dict]:
        tokens = tokenize(text)
        if not tokens or _upper(tokens[0][1]) != "ВЫБРАТЬ":
            raise QueryError("Запрос должен начинаться с ВЫБРАТЬ: инструмент только читает данные.")
        ctx: dict = {"params": _normalize_params(params or {}), "bind": {}, "replace": {}, "sources": []}
        replace, sources = self._parse_sources(tokens, ctx)
        ctx["replace"], ctx["sources"] = replace, sources
        # псевдонимы полей из ВЫБРАТЬ … КАК Имя: в УПОРЯДОЧИТЬ ПО они важнее одноимённых колонок таблиц
        ctx["aliases"] = {tokens[k + 1][1] for k, t in enumerate(tokens[:-1])
                          if t[0] == "chain" and _upper(t[1]) == "КАК" and tokens[k + 1][0] == "chain"}
        sql, limit = self._emit(tokens, ctx)
        limit = min(limit or MAX_ROWS + 1, MAX_ROWS + 1)
        return f"{sql} LIMIT {limit}", ctx["bind"]


def _normalize_params(params: dict) -> dict:
    """Даты в параметрах приводятся к виду, в котором они хранятся в демо-базе."""
    out = {}
    for k, v in params.items():
        if isinstance(v, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
            v = f"{v} 00:00:00"
        elif isinstance(v, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}", v):
            v = v.replace("T", " ")
        out[k] = v
    return out


_REF = re.compile(r"^(Справочник|Документ|Перечисление)\.[^:]+:\S+$")


def run_query(conn: sqlite3.Connection, tables: dict, presentation: dict[str, str], text: str,
              params: dict | None = None) -> dict:
    """Выполняет запрос 1С в демо-базе. Ссылки в результате заменяются представлениями, как в 1С."""
    sql, bind = Translator(tables).translate(text, params)
    try:
        cur = conn.execute(sql, bind)
    except sqlite3.Error as exc:
        raise QueryError(f"Ошибка выполнения: {exc}. Проверьте поля и синтаксис запроса.") from exc
    columns = [c[0].strip('"') for c in cur.description]
    rows = cur.fetchmany(MAX_ROWS + 1)
    cut = len(rows) > MAX_ROWS
    rows = rows[:MAX_ROWS]

    def show(v):
        if isinstance(v, str) and _REF.match(v):
            return presentation.get(v, v)
        if isinstance(v, float) and v.is_integer():
            return int(v)
        if isinstance(v, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2} 00:00:00", v):
            return v[:10]
        return v

    for name in columns:
        if name in PD_FIELDS:
            raise QueryError(f"Поле {name} содержит персональные данные и через агента не выдаётся.")
    return {
        "колонки": columns,
        "строки": [[show(v) for v in r] for r in rows],
        "всего_строк": len(rows),
        **({"обрезано": f"показаны первые {MAX_ROWS} строк, уточните отбор"} if cut else {}),
    }
