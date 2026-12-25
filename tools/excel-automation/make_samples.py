"""Generates messy input files for all five Excel scripts.

All names, phones and companies are made up. The seed is fixed, so the files
are always the same. Known answers go to _truth.json for the checks.

Usage:  py make_samples.py
"""
import csv
import json
import random
from datetime import date, timedelta
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Font

HERE = Path(__file__).resolve().parent
R = random.Random(7)
truth = {}


def save(path, head, rows, before=(), after=(), sheet="Лист1"):
    wb = Workbook()
    ws = wb.active
    ws.title = sheet
    for r in before:
        ws.append(r)
    ws.append(head)
    for c in ws[ws.max_row]:
        c.font = Font(bold=True)
    for r in list(rows) + list(after):
        ws.append(r)
    for i, h in enumerate(head):
        ws.column_dimensions[chr(65 + i)].width = max(12, min(38, max(len(str(r[i])) for r in [head, *rows[:60]]) + 3))
    path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(path)


# 1. Monthly sales of four branches, every branch keeps its own format -------
GOODS = [("Лампа настольная", 1890, 7), ("Плед шерстяной", 3450, 6), ("Кружка керамическая", 590, 16), ("Чайник эмалированный", 2790, 7),
         ("Полотенце льняное", 890, 12), ("Подушка перьевая", 2190, 8), ("Ваза стеклянная", 1290, 6), ("Корзина плетёная", 1650, 5),
         ("Часы настенные", 2390, 4), ("Свеча ароматная", 740, 14), ("Сковорода чугунная", 3990, 6), ("Набор ножей", 5490, 3)]


def svod():
    out = HERE / "1-svod" / "input"
    spaced = lambda v: f"{v:,.2f}".replace(",", " ").replace(".", ",")  # noqa: E731
    total, count = {}, 0
    for branch, base in (("Казань", 190), ("Самара", 150), ("Пермь", 125), ("Уфа", 165)):
        for month, k in ((9, 1.0), (10, 1.12), (11, 1.38)):
            k *= {"Пермь": {11: .8}, "Уфа": {10: 1.15, 11: 1.12}}.get(branch, {}).get(month, 1)
            rows = []
            for _ in range(round(base * k)):
                name, price, _w = R.choices(GOODS, [g[2] for g in GOODS])[0]
                rows.append((date(2026, month, R.randint(1, 30)), name, R.choices((1, 2, 3, 4), (60, 25, 10, 5))[0], price))
            rows.sort()
            s = sum(q * p for _, _, q, p in rows)
            total[f"{branch} {month}"] = s
            count += len(rows)
            f = out / f"{branch}_2026-{month:02d}"
            if branch == "Казань":
                save(f.with_suffix(".xlsx"), ["Дата", "Товар", "Кол-во", "Цена", "Сумма"], [(d, n, q, p, q * p) for d, n, q, p in rows])
            elif branch == "Самара":  # report title above the table, numbers stored as text
                save(f.with_suffix(".xlsx"), ["Дата продажи", "Наименование", "Количество", "Цена за шт", "Итого"],
                     [(d, n, q, spaced(p), spaced(q * p)) for d, n, q, p in rows], before=[["Отчёт о продажах"], ["Филиал: Самара"], []])
            elif branch == "Пермь":  # other column order, text dates, total row at the end
                save(f.with_suffix(".xlsx"), ["№", "Номенклатура", "Дата", "Шт.", "Цена, руб.", "Сумма, руб."],
                     [(i + 1, n.upper() if i % 9 == 0 else n, d.strftime("%d.%m.%Y"), q, p, q * p) for i, (d, n, q, p) in enumerate(rows)],
                     after=[["", "ИТОГО", "", sum(r[2] for r in rows), "", s]])
            else:  # old accounting program: CSV in cp1251 without a sum column
                f.parent.mkdir(parents=True, exist_ok=True)
                with open(f.with_suffix(".csv"), "w", newline="", encoding="cp1251") as h:
                    w = csv.writer(h, delimiter=";")
                    w.writerow(["Дата", "Товар", "Кол-во", "Цена"])
                    w.writerows([(d.strftime("%d.%m.%Y"), n + "  ", q, f"{p},00") for d, n, q, p in rows])
    truth["svod"] = {"rows": count, "sum": sum(total.values()), "by": total}


# 2. Client base with duplicates ----------------------------------------------
LAT = dict(zip("абвгдеёжзийклмнопрстуфхцчшщъыьэюя", "a b v g d e e zh z i y k l m n o p r s t u f kh ts ch sh sch - y - e yu ya".split()))
lat = lambda s: "".join(LAT.get(c, c) for c in s.lower()).replace("-", "")  # noqa: E731
MALE = "Александр Дмитрий Сергей Андрей Алексей Максим Иван Михаил Павел Роман Олег Егор Никита Артём Кирилл".split()
FEMALE = "Анна Мария Елена Ольга Наталья Екатерина Татьяна Ирина Светлана Дарья Юлия Полина Вера Алина Ксения".split()
SURN = "Иванов Смирнов Кузнецов Попов Васильев Петров Соколов Михайлов Новиков Фёдоров Морозов Волков Алексеев Лебедев Семёнов Егоров Павлов Козлов Степанов Николаев Орлов Андреев Макаров Никитин Захаров Зайцев Соловьёв Борисов Яковлев Григорьев Романов Воробьёв Сергеев Кузьмин Фролов Титов Марков Беляев Гаврилов Денисов".split()
CITY = {"Москва": ["Москва", "москва", "г. Москва", "Мск"], "Санкт-Петербург": ["Санкт-Петербург", "СПб", "спб", "С-Петербург"], "Казань": ["Казань", "казань", "г.Казань"], "Екатеринбург": ["Екатеринбург", "Екб", "екатеринбург"], "Новосибирск": ["Новосибирск", "новосибирск", "Нск"]}
PHONES = [lambda p: f"+7{p}", lambda p: f"8{p}", lambda p: p, lambda p: f"8 ({p[:3]}) {p[3:6]}-{p[6:8]}-{p[8:]}", lambda p: f"+7 {p[:3]} {p[3:6]} {p[6:8]} {p[8:]}", lambda p: f"8-{p[:3]}-{p[3:6]}-{p[6:]}", lambda p: f"7{p}"]


def mess(name):
    k = R.random()
    if k < .16:
        return name.lower()
    if k < .26:
        return name.upper()
    if k < .40:
        return " ".join(reversed(name.split()))
    if k < .52:
        return "  " + name.replace(" ", "   ") + " "
    return name


def dedup():
    people, used = [], set()
    while len(people) < 940:
        f = R.random() < .55
        name = R.choice(SURN) + ("а" if f else "") + " " + R.choice(FEMALE if f else MALE)
        i = len(people) + 1
        if (name, i % 5) in used:
            continue
        used.add((name, i % 5))
        s, n = name.split()
        people.append({"name": name, "phone": f"999{i * 7 % 10000:07d}", "mail": f"{lat(n)[0]}.{lat(s)}{i}@{R.choice(('example.com', 'example.org', 'example.net'))}", "city": R.choices(list(CITY), (38, 24, 14, 13, 11))[0], "date": date(2024, 1, 10) + timedelta(days=R.randint(0, 1030))})
    recs = [dict(p, who=i) for i, p in enumerate(people)]
    for who in R.sample(range(len(people)), 226):  # repeated visits of the same client
        p = dict(people[who], who=who, date=people[who]["date"] + timedelta(days=R.randint(1, 200)))
        k = R.random()
        if k < .3:
            p["mail"] = ""
        elif k < .5:
            p["phone"] = ""
        recs.append(p)
        if R.random() < .14:
            recs.append(dict(p, date=p["date"] + timedelta(days=9)))
    R.shuffle(recs)
    rows, bad = [], 0
    for p in recs:
        phone, mail = R.choice(PHONES)(p["phone"]) if p["phone"] else "", p["mail"]
        first = p["who"] % 41
        if first == 0 and phone and p["mail"]:
            phone, bad = phone[:-3], bad + 1  # lost digits
        elif first == 1 and mail and p["phone"]:
            mail, bad = mail.replace("@", R.choice((" ", ""))), bad + 1
        elif first == 2 and mail:
            mail = mail.rsplit(".", 1)[0] + R.choice((".con", ",com")) if mail.endswith("com") else mail
        if R.random() < .2:
            mail = mail.upper()
        rows.append((mess(p["name"]), phone, mail + (" " if R.random() < .1 else ""), R.choice(CITY[p["city"]]), p["date"].strftime("%d.%m.%Y") if R.random() < .5 else p["date"]))
    save(HERE / "2-dedup" / "clients.xlsx", ["ФИО", "Телефон", "Почта", "Город", "Дата обращения"], rows, sheet="Клиенты")
    truth["dedup"] = {"rows": len(rows), "people": len(people), "broken": bad}


# 3. Orders for invoices --------------------------------------------------------
def scheta():
    firms = ["ООО «Северный ветер»", "ИП Лапин О. Д.", "ООО «Кофейный дом»", "АО «Вектор-Плюс»", "ООО «Зелёный двор»", "ИП Мельник А. С.", "ООО «Старая мельница»", "ООО «Точка сборки»", "ООО «Альбатрос»", "ИП Чайка В. П."]
    items = [("Разработка макета", "шт", 12000), ("Печать буклетов А5", "шт", 38), ("Печать визиток", "шт", 4.5), ("Наклейка круглая 50 мм", "шт", 6.2), ("Баннер 3×6 м", "шт", 7600), ("Доставка по городу", "рейс", 900), ("Монтаж вывески", "услуга", 14500), ("Пакет крафтовый с логотипом", "шт", 31.5)]
    rows, total = [], 0
    for n in range(1, 25):
        f = R.randrange(len(firms))
        d = date(2026, 12, 1) + timedelta(days=(n - 1) * 3 // 4)
        for name, unit, price in R.sample(items, R.randint(1, 5)):
            q = {"шт": R.choice((1, 2)) if price > 1000 else R.choice((100, 200, 300, 500, 1000)), "рейс": R.randint(1, 3), "услуга": 1}[unit]
            rows.append((n, d, firms[f], f"{f:010d}", f"{f + 1}-26", name, q, unit, price))
            total += round(q * price, 2)
    save(HERE / "3-scheta" / "orders.xlsx", ["Заказ", "Дата", "Клиент", "ИНН", "Договор", "Товар или услуга", "Кол-во", "Ед.", "Цена"], rows, sheet="Заказы")
    truth["scheta"] = {"orders": 24, "sum": round(total, 2)}


# 4. Stock and 90 days of sales -------------------------------------------------
def sklad():
    kinds = {"Корм для кошек": (900, 4.2, ["курица", "лосось", "кролик", "индейка", "телятина", "для котят"]), "Корм для собак": (1400, 3.1, ["говядина", "ягнёнок", "утка", "рис", "для щенков"]), "Наполнитель": (560, 3.6, ["древесный", "силикагель", "глиняный", "кукурузный"]),
             "Игрушки": (240, 1.2, ["мяч", "мышь", "канат", "дразнилка", "пищалка", "туннель"]), "Аксессуары": (680, .7, ["миска", "ошейник", "поводок", "лежанка", "когтеточка", "переноска"])}
    supp = {"Корм для кошек": ("ЗооОпт", 6), "Корм для собак": ("ЗооОпт", 6), "Наполнитель": ("Чистый дом", 9), "Игрушки": ("Хвостик", 14), "Аксессуары": ("Хвостик", 14)}
    stock, sales, n = [], [], 0
    for kind, (price, speed, names) in kinds.items():
        for name in names:
            for size in ({"Корм": ["400 г", "1,5 кг", "3 кг", "10 кг"], "Напо": ["5 л", "10 л"]}.get(kind[:4], ["S", "M", "L"])):
                n += 1
                sku = f"ZT-{n:03d}"
                rate = max(0.0, R.gauss(speed, speed * .75)) * R.choice((.3, 1, 1, 1.8))
                if R.random() < .06:
                    rate = 0
                pack = R.choice((6, 10, 12, 20))
                k = {"400 г": .35, "3 кг": 1.8, "10 кг": 4.6, "10 л": 1.8}.get(size, 1)
                stock.append((sku, f"{kind}, {name}, {size}", *supp[kind], pack, round(price * k * R.uniform(.85, 1.2) / 10) * 10, max(0, round(rate * R.choice((0, 2, 5, 12, 25, 60)) + R.randint(0, 6))), R.choice((0, 0, 0, pack))))
                for d in range(90):
                    q = sum(R.random() < rate / 12 for _ in range(12))
                    if q:
                        sales.append((date(2026, 9, 22) + timedelta(days=d), sku, q))
    sales.sort()
    save(HERE / "4-sklad" / "stock.xlsx", ["Артикул", "Товар", "Поставщик", "Срок поставки, дней", "В упаковке", "Закупка, ₽", "Остаток", "В пути"], stock, sheet="Остатки")
    save(HERE / "4-sklad" / "sales_90d.xlsx", ["Дата", "Артикул", "Продано"], sales, sheet="Продажи")
    truth["sklad"] = {"sku": len(stock), "sold": sum(s[2] for s in sales)}


# 5. Two price lists of one supplier -------------------------------------------
def prays():
    groups = {"Краска": (["интерьерная", "фасадная", "для потолка", "по металлу", "для дерева"], ["0,9 л", "2,7 л", "5 л", "10 л"], 420, .09), "Грунтовка": (["глубокая", "адгезионная", "под обои"], ["1 л", "5 л", "10 л"], 260, .04), "Шпатлёвка": (["финишная", "стартовая", "фасадная"], ["5 кг", "15 кг", "25 кг"], 310, -.03),
              "Клей": (["плиточный", "для обоев", "монтажный", "ПВА"], ["0,25 кг", "1 кг", "5 кг", "25 кг"], 190, .06), "Затирка": (["белая", "серая", "графит", "бежевая", "жасмин"], ["1 кг", "2 кг", "5 кг"], 230, .02), "Герметик": (["силиконовый", "акриловый", "битумный"], ["80 мл", "280 мл", "310 мл"], 280, .13), "Инструмент": (["валик", "кисть", "шпатель", "правило", "кювета"], ["150 мм", "200 мм", "250 мм"], 340, 0.0)}
    old, new, n, t = [], [], 0, {"up": 0, "down": 0, "same": 0, "gone": 0, "new": 0}
    for g, (kinds, sizes, base, drift) in groups.items():
        for kind in kinds:
            for j, size in enumerate(sizes):
                n += 1
                code, name, p = f"{1000 + n * 3}", f"{g} {kind} {size}", round(base * (1 + j * .9) * R.uniform(.8, 1.35), 2)
                k = R.random()
                if k < .06:
                    old.append((code, name, g, p)); t["gone"] += 1
                    continue
                if k < .13:
                    new.append((code, name, g, p)); t["new"] += 1
                    continue
                change = 0 if R.random() < .34 else R.gauss(drift, .05)
                p2 = round(p * (1 + change), 2)
                t["same" if p2 == p else "up" if p2 > p else "down"] += 1
                old.append((code, name, g, p))
                new.append((code, name.replace("  ", " ") if R.random() < .8 else name.upper(), g, p2))
    R.shuffle(new)
    save(HERE / "5-prays" / "price_old.xlsx", ["Код", "Наименование", "Группа", "Цена, ₽"], old, before=[["Прайс-лист от 01.11.2026"], []])
    save(HERE / "5-prays" / "price_new.xlsx", ["Группа", "Код товара", "Номенклатура", "Опт, руб."], [(g, c, nm, str(p).replace(".", ",")) for c, nm, g, p in new], before=[["Прайс-лист от 15.12.2026"], ["Цены с НДС"], []])
    truth["prays"] = {**t, "old": len(old), "new_total": len(new)}


for f in (svod, dedup, scheta, sklad, prays):
    f()
(HERE / "_truth.json").write_text(json.dumps(truth, ensure_ascii=False, indent=1), encoding="utf-8")
print(json.dumps({k: {a: b for a, b in v.items() if a != "by"} for k, v in truth.items()}, ensure_ascii=False))
