"""Cleans a client base: one format for names, phones, emails and cities,
duplicates are merged, broken contacts go to a separate sheet.

Two records are the same client when the phone or the email matches after
cleaning. Contacts are joined, so nothing is lost: if one record has only a
phone and another only an email, the result has both.

Usage:  py dedup.py clients.xlsx [--out clients_clean.xlsx]
"""
import argparse
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

from openpyxl import Workbook, load_workbook

sys.path.append(str(Path(__file__).resolve().parent.parent))
from common import xl  # noqa: E402

CITIES = {
    "москва": "Москва", "мск": "Москва", "санкт-петербург": "Санкт-Петербург", "спб": "Санкт-Петербург", "с-петербург": "Санкт-Петербург", "питер": "Санкт-Петербург",
    "екатеринбург": "Екатеринбург", "екб": "Екатеринбург", "новосибирск": "Новосибирск", "нск": "Новосибирск", "казань": "Казань",
}
SURNAME = re.compile(r"(ов|ова|ев|ева|ёв|ёва|ин|ина|ын|ына|ский|ская|цкий|цкая|ко|ук|юк|ян|их|ых)$", re.I)
EMAIL = re.compile(r"^[\w.+-]+@[\w-]+(\.[\w-]+)*\.[a-z]{2,}$")


def clean_name(v):
    parts = re.sub(r"\s+", " ", str(v or "")).strip().split(" ")
    parts = ["-".join(p.capitalize() for p in w.split("-")) for w in parts]
    if len(parts) == 2 and SURNAME.search(parts[1]) and not SURNAME.search(parts[0]):
        parts.reverse()  # "Анна Иванова" -> "Иванова Анна"
    return " ".join(parts)


def clean_phone(v):
    d = re.sub(r"\D", "", str(v or ""))
    if not d:
        return "", ""
    if len(d) == 11 and d[0] in "78":
        d = d[1:]
    if len(d) != 10:
        return "", f"в телефоне {len(d)} цифр: {str(v).strip()}"
    return f"+7 ({d[:3]}) {d[3:6]}-{d[6:8]}-{d[8:]}", ""


def clean_email(v):
    s = str(v or "").strip().lower().replace(",", ".")
    s = re.sub(r"\.con$", ".com", s)
    if not s:
        return "", ""
    return (s, "") if EMAIL.match(s) else ("", f"почта с ошибкой: {s}")


def clean_city(v):
    s = re.sub(r"^г\.?\s*", "", str(v or "").strip().lower())
    return CITIES.get(s, s.title())


def clean_date(v):
    return v.date() if isinstance(v, datetime) else datetime.strptime(str(v).strip(), "%d.%m.%Y").date()


class Groups:
    """Disjoint sets: joins records that share a phone or an email."""

    def __init__(self, n):
        self.p = list(range(n))

    def find(self, i):
        while self.p[i] != i:
            self.p[i] = self.p[self.p[i]]
            i = self.p[i]
        return i

    def join(self, a, b):
        self.p[self.find(b)] = self.find(a)


def process(raw):
    recs, bad = [], []
    for n, (name, phone, mail, city, date) in enumerate(raw, 2):
        ph, e1 = clean_phone(phone)
        em, e2 = clean_email(mail)
        recs.append({"row": n, "name": clean_name(name), "phone": ph, "mail": em, "city": clean_city(city), "date": clean_date(date), "raw": (name, phone, mail, city)})
        for err in (e1, e2):
            if err:
                bad.append((len(recs) - 1, err))
    g, seen = Groups(len(recs)), {}
    for i, r in enumerate(recs):
        for key in (r["phone"], r["mail"]):
            if key:
                g.join(seen.setdefault(key, i), i)
    sets = defaultdict(list)
    for i, r in enumerate(recs):
        sets[g.find(i)].append(r)
    clean, merged, same = [], [], defaultdict(set)
    for group in sets.values():
        group.sort(key=lambda r: r["date"])
        pick = lambda k: next((r[k] for r in reversed(group) if r[k]), "")  # noqa: E731  the latest filled value
        same[pick("name"), pick("city")].add(pick("phone") or pick("mail"))
        clean.append((pick("name"), pick("phone"), pick("mail"), pick("city"), group[0]["date"], group[-1]["date"], len(group)))
        if len(group) > 1:
            merged.append((clean[-1], group))
    clean.sort()
    # a broken contact may hide a duplicate: show clients with the same name and city
    hint = lambda r: ", ".join(sorted(same[r["name"], r["city"]] - {r["phone"], r["mail"]}))  # noqa: E731
    bad = [(recs[i]["row"], recs[i]["name"], recs[i]["phone"] or "нет", recs[i]["mail"] or "нет", err, hint(recs[i])) for i, err in bad]
    merged.sort(key=lambda m: (-len(m[1]), m[0][0]))
    return recs, clean, merged, bad


def changed(recs):
    c = Counter()
    for r in recs:
        name, phone, mail, city = r["raw"]
        c["Имена и порядок слов"] += r["name"] != name
        c["Телефоны"] += bool(r["phone"]) and r["phone"] != phone
        c["Почта"] += bool(r["mail"]) and r["mail"] != mail
        c["Города"] += r["city"] != city
    return c


def build(recs, clean, merged, bad, out):
    wb = Workbook()
    ws = wb.active
    ws.title = "Чистая база"
    xl.header(ws, 1, ["Фамилия и имя", "Телефон", "Почта", "Город", "Первое обращение", "Последнее", "Записей было"], right=4)
    last = xl.rows(ws, 2, clean, (None, None, None, None, xl.DATE, xl.DATE, xl.INT))
    xl.widths(ws, 26, 21, 30, 19, 15, 13, 12)
    xl.freeze(ws, "A2", last, 7)

    ds = wb.create_sheet("Склеенные дубли")
    xl.header(ds, 1, ["Клиент", "Строка в файле", "Как было: имя", "Телефон", "Почта", "Город"])
    r = 2
    for (name, *_), group in merged:
        for i, x in enumerate(group):
            xl.rows(ds, r, [(name if i == 0 else "", x["row"], *x["raw"])], border=i == len(group) - 1)
            r += 1
    xl.widths(ds, 26, 12, 32, 21, 32, 19)
    ds.freeze_panes = "A2"

    bs = wb.create_sheet("Проверить вручную")
    xl.header(bs, 1, ["Строка в файле", "Клиент", "Телефон", "Почта", "Что не так", "Тёзка в том же городе"], color="B3261E")
    xl.rows(bs, 2, bad)
    xl.widths(bs, 11, 26, 21, 30, 46, 40)
    bs.freeze_panes = "A2"

    ts = wb.create_sheet("Итоги", 0)
    ts.sheet_view.showGridLines = False
    xl.title(ts, "Чистка базы клиентов", f"{len(recs)} строк в исходном файле", col=2)
    xl.kpi(ts, 4, 2, "Клиентов в чистой базе", "=COUNTA('Чистая база'!A:A)-1", xl.INT, span=1)
    xl.kpi(ts, 4, 4, "Лишних записей убрано", "=SUM('Чистая база'!G:G)-COUNT('Чистая база'!G:G)", xl.INT, span=1)
    xl.kpi(ts, 4, 6, "Проверить вручную", "=COUNTA('Проверить вручную'!A:A)-1", xl.INT, span=1)
    fixes = sorted(changed(recs).items(), key=lambda x: -x[1])
    xl.header(ts, 8, ["Что приведено к одному виду", "Исправлено"], col=2, right=1)
    xl.rows(ts, 9, fixes, (None, xl.INT), col=2)
    xl.header(ts, 15, ["Заполнено контактов", "Записей"], col=2, right=1)
    both = sum(1 for c in clean if c[1] and c[2])
    xl.rows(ts, 16, [("И телефон, и почта", both), ("Только телефон", sum(1 for c in clean if c[1] and not c[2])), ("Только почта", sum(1 for c in clean if c[2] and not c[1]))], (None, xl.INT), col=2)
    xl.widths(ts, 3, 32, 14, 28, 3, 28, 3)
    xl.bars(ts, "D8", "Исправлено значений", xl.ref(ts, 3, 8, 3, 12), xl.ref(ts, 2, 9, 2, 12), horizontal=True, size=(14, 6.6), labels=xl.INT_LABEL, gap=45, top=fixes[0][1])
    wb.save(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("file", nargs="?", default="clients.xlsx")
    ap.add_argument("--out", default="clients_clean.xlsx")
    a = ap.parse_args()
    raw = [r[:5] for r in load_workbook(a.file, data_only=True).active.iter_rows(min_row=2, values_only=True) if any(r)]
    recs, clean, merged, bad = process(raw)
    build(recs, clean, merged, bad, a.out)
    print(f"строк в файле:       {len(recs)}")
    print(f"клиентов в базе:     {len(clean)}")
    print(f"дублей склеено:      {len(recs) - len(clean)}")
    print(f"проверить вручную:   {len(bad)}")
    print(f"готово -> {a.out}")


if __name__ == "__main__":
    main()
