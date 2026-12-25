"""Отчет о продажах по реестру СДЭК.

Берет реестр наложенных платежей СДЭК (xlsx), по каждому заказу запрашивает
у API СДЭК состав (товары, количество, цена), сопоставляет с прайсом,
считает скидки и доставку и сохраняет отчет в формате "СДЭК" от <дата>.

Запуск:
    py otchet.py "сдэк от 29_10_2026.xlsx"           собрать отчет
    py otchet.py --order 10337511043                показать заказ из API как есть
    py otchet.py --test-api                         проверить связь с тестовым API СДЭК
"""
import argparse
import configparser
import csv
import json
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date
from pathlib import Path

import openpyxl
from openpyxl.styles import Alignment, Border, Font, Side

# В собранном exe файлы настроек, прайс и отчеты лежат рядом с exe, а не во временной папке.
HERE = Path(sys.executable).parent if getattr(sys, "frozen", False) else Path(__file__).resolve().parent
API_URL = "https://api.cdek.ru/v2/"
API_URL_TEST = "https://api.edu.cdek.ru/v2/"
# Публичные ключи тестовой среды СДЭК (из открытого SDK, только для проверки связи).
TEST_CLIENT_ID = "wqGwiQx0gg8mLtiEKsUinjVSICCjtTEP"
TEST_CLIENT_SECRET = "RmAmgvSgSl1yirlz9QupbzOJVqhCxcP5"


# ---------- настройки ----------

def load_config():
    cfg = configparser.ConfigParser()
    path = HERE / "config.ini"
    if not path.exists():
        raise RuntimeError("Нет файла config.ini. Скопируйте config.example.ini в config.ini и впишите ключи СДЭК.")
    cfg.read(path, encoding="utf-8")
    return cfg


# ---------- API СДЭК ----------

class Cdek:
    def __init__(self, client_id, client_secret, test=False, cache_dir=None):
        self.base = API_URL_TEST if test else API_URL
        self.client_id = client_id
        self.client_secret = client_secret
        self.cache_dir = cache_dir
        self.token = None

    def _request(self, method, path, params=None, data=None, headers=None):
        # Только чтение: разрешены GET-запросы и получение токена, все остальное запрещено.
        if not (method == "GET" or (method == "POST" and path == "oauth/token")):
            raise RuntimeError(f"Запрос {method} {path} запрещен: скрипт работает только на чтение")
        url = self.base + path
        if params:
            url += "?" + urllib.parse.urlencode(params)
        body = urllib.parse.urlencode(data).encode() if data else None
        req = urllib.request.Request(url, data=body, method=method, headers=headers or {})
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            text = e.read().decode("utf-8", "replace")
            raise RuntimeError(f"СДЭК ответил ошибкой {e.code}: {text[:500]}") from None

    def auth(self):
        resp = self._request(
            "POST", "oauth/token",
            data={"grant_type": "client_credentials",
                  "client_id": self.client_id, "client_secret": self.client_secret},
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )
        self.token = resp["access_token"]

    def order(self, cdek_number):
        """Заказ по номеру СДЭК. Ответы кешируются в папке cache, чтобы не дергать API повторно."""
        cache = self.cache_dir / f"{cdek_number}.json" if self.cache_dir else None
        if cache and cache.exists():
            return json.loads(cache.read_text(encoding="utf-8"))
        if not self.token:
            self.auth()
        resp = self._request("GET", "orders", params={"cdek_number": cdek_number},
                             headers={"Authorization": f"Bearer {self.token}"})
        if cache:
            cache.parent.mkdir(exist_ok=True)
            cache.write_text(json.dumps(resp, ensure_ascii=False, indent=2), encoding="utf-8")
        return resp


def order_items(resp):
    """Позиции заказа: список (название, артикул, количество, оплата за штуку)."""
    entity = resp.get("entity") or {}
    items = []
    for package in entity.get("packages") or []:
        for it in package.get("items") or []:
            pay = (it.get("payment") or {}).get("value")
            if pay is None:
                pay = it.get("cost", 0)
            items.append((it.get("name", ""), it.get("ware_key", ""), int(it.get("amount", 1)), float(pay)))
    return items


# ---------- реестр СДЭК ----------

def read_register(path):
    """Строки реестра: номер заказа СДЭК, номер заказа магазина, платеж покупателя."""
    def cell(c):
        return " ".join(str(c).split()) if c is not None else ""  # убирает лишние и неразрывные пробелы

    need = ("№ заказа", "№ отправления ИМ", "Платеж")
    # Таблица может быть не на первом листе, поэтому смотрим все листы.
    for ws in openpyxl.load_workbook(path, data_only=True).worksheets:
        rows = list(ws.iter_rows(values_only=True))
        head_i = next((i for i, r in enumerate(rows) if "№ заказа" in [cell(c) for c in r]), None)
        if head_i is not None:
            break
    else:
        raise RuntimeError(f"В файле {Path(path).name} нет таблицы реестра СДЭК (не нашел колонку \"№ заказа\"). "
                           f"Выберите реестр наложенных платежей из письма СДЭК, а не готовый отчет.")
    head = [cell(c) for c in rows[head_i]]
    missing = [n for n in need if n not in head]
    if missing:
        raise RuntimeError(f"В реестре {Path(path).name} нет колонок: {', '.join(missing)}")
    col = {name: head.index(name) for name in need}
    orders = []
    for r in rows[head_i + 1:]:
        num = r[col["№ заказа"]]
        if num is None or not str(num).strip().isdigit():
            continue
        orders.append({"cdek": str(num).strip(), "im": str(r[col["№ отправления ИМ"]] or "").strip(),
                       "pay": float(r[col["Платеж"]] or 0)})
    return orders


def date_from_name(path):
    m = re.search(r"(\d{1,2})[._](\d{1,2})[._](\d{2,4})", Path(path).stem)
    if not m:
        return date.today().strftime("%d.%m.%y")
    d, mth, y = m.groups()
    return f"{int(d):02d}.{int(mth):02d}.{y[-2:]}"


# ---------- прайс и сопоставление названий ----------

def norm(s):
    s = str(s).lower().replace("ё", "е")
    return " ".join(re.findall(r"[a-zа-я0-9]+", s))


def read_price(path):
    """Прайс: список (№, название, цена)."""
    ws = openpyxl.load_workbook(path, data_only=True).active
    price = []
    for r in ws.iter_rows(min_row=3, values_only=True):
        if isinstance(r[0], (int, float)) and r[1] and r[3] is not None:
            price.append((int(r[0]), str(r[1]).strip(), float(r[3])))
    return price


def read_aliases(path):
    """Ручные соответствия "название в СДЭК -> № в прайсе" для названий, которые не узнались сами."""
    if not path.exists():
        return {}
    with open(path, encoding="utf-8-sig", newline="") as f:
        return {norm(r["название в СДЭК"]): int(r["№ в прайсе"])
                for r in csv.DictReader(f, delimiter=";") if r.get("№ в прайсе", "").strip()}


def match(name, ware, price, aliases):
    """№ позиции прайса для товара из СДЭК или None."""
    n = norm(name)
    if n in aliases:
        return aliases[n]
    for no, pname, _ in price:
        if norm(pname) == n:
            return no
    # Все слова названия из прайса есть в названии СДЭК; берем самое подробное совпадение.
    words = set(n.split())
    hits = sorted(((len(norm(p).split()), no) for no, p, _ in price if set(norm(p).split()) <= words),
                  reverse=True)
    if hits and (len(hits) == 1 or hits[0][0] > hits[1][0]):
        return hits[0][1]
    # Запасной вариант: артикул вида ФМ012_xxxx, число после ФМ обычно совпадает с № в прайсе.
    # Только запасной: в СДЭК встречается УНАДЕРМ 130 с артикулом ФМ024 (№24 это УНАДЕРМ 70).
    m = re.match(r"ФМ0*(\d+)", str(ware).strip().upper())
    if m and int(m.group(1)) in {no for no, _, _ in price}:
        return int(m.group(1))
    return None


# ---------- расчет ----------

def build(orders, fetch, price, aliases):
    """Строки отчета, сумма платежей, доставка и предупреждения."""
    by_no = {no: (name, p) for no, name, p in price}
    lines = defaultdict(int)       # (№, название, цена по прайсу, оплата за шт) -> количество
    warnings = []
    total_pay = 0.0
    goods = 0.0
    for o in orders:
        if o["pay"] <= 0:
            continue  # оплачен заранее, в отчет СДЭК не входит
        total_pay += o["pay"]
        items = order_items(fetch(o["cdek"]))
        if not items:
            warnings.append(f"Заказ {o['cdek']} (ИМ {o['im']}): в СДЭК нет списка товаров, платеж {fmt(o['pay'])} ушел в доставку")
            continue
        order_goods = 0.0
        for name, ware, qty, unit in items:
            no = match(name, ware, price, aliases)
            if no is None:
                warnings.append(f"Заказ {o['cdek']} (ИМ {o['im']}): не нашел в прайсе \"{name}\" (артикул {ware}), добавьте в aliases.csv")
                lines[("?", name, unit, unit)] += qty
            else:
                pname, list_price = by_no[no]
                if unit > list_price:
                    warnings.append(f"Заказ {o['cdek']}: \"{pname}\" продан дороже прайса ({fmt(unit)} > {fmt(list_price)})")
                lines[(no, pname, list_price, unit)] += qty
            order_goods += unit * qty
        if order_goods > o["pay"] + 0.01:
            warnings.append(f"Заказ {o['cdek']} (ИМ {o['im']}): товаров на {fmt(order_goods)}, а платеж {fmt(o['pay'])}. "
                            f"Возможно, часть оплачена заранее, проверьте")
        goods += order_goods

    rows = []
    for (no, name, list_price, unit), qty in sorted(
            lines.items(), key=lambda kv: (kv[0][0] == "?", kv[0][0] if kv[0][0] != "?" else 0, -kv[0][3])):
        pct = round((1 - unit / list_price) * 100) if list_price else 0
        qty_text = qty if pct <= 0 else f"{qty} ({pct}%)"
        rows.append((no, name, qty_text, list_price, unit * qty))
    return rows, total_pay, total_pay - goods, warnings


# ---------- вывод ----------

def fmt(x):
    x = round(x, 2)
    s = f"{x:,.0f}" if x == int(x) else f"{x:,.2f}"
    return s.replace(",", " ")


def num(x):
    return int(x) if x == int(x) else round(x, 2)


def save_report(path, title_date, rows, total, delivery):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Лист1"
    thin = Side(style="thin")
    box = Border(left=thin, right=thin, top=thin, bottom=thin)
    big = Font(name="Arial", size=14)
    bold = Font(name="Arial", size=12, bold=True)

    ws.merge_cells("A1:E1")
    ws["A1"] = f'"СДЭК"  от {title_date}'
    ws["A1"].font = Font(name="Arial", size=14, bold=True, italic=True)
    ws["A1"].alignment = Alignment(horizontal="center")
    for c, h in zip("ABCDE", ("№", "наименование", "кол.", "цена", "сумма")):
        ws[f"{c}2"] = h
        ws[f"{c}2"].font = bold
        ws[f"{c}2"].alignment = Alignment(horizontal="center")
        ws[f"{c}2"].border = box

    r = 3
    for no, name, qty, list_price, s in rows:
        for c, v in zip("ABCDE", (no, name, qty, num(list_price), num(s))):
            ws[f"{c}{r}"] = v
            ws[f"{c}{r}"].font = big
            ws[f"{c}{r}"].border = box
        ws[f"C{r}"].alignment = Alignment(horizontal="center")
        r += 1
    ws[f"E{r}"] = f"=SUM(E3:E{r - 1})"
    ws[f"E{r}"].font = bold
    ws[f"A{r + 1}"] = f"Доставка :  {fmt(delivery)}"
    ws[f"C{r + 2}"] = f"ИТОГО :  {fmt(total)}"
    ws[f"A{r + 1}"].font = ws[f"C{r + 2}"].font = Font(name="Arial", size=12)

    for c, w in zip("ABCDE", (6, 40, 12, 9, 11)):
        ws.column_dimensions[c].width = w
    path.parent.mkdir(exist_ok=True)
    try:
        wb.save(path)
    except PermissionError:
        raise RuntimeError(f"Не удалось сохранить {path.name}: файл открыт в Excel. Закройте его и повторите.") from None


# ---------- команды ----------

def make_cdek(cfg):
    c = cfg["cdek"]
    if not c.get("client_id") or not c.get("client_secret"):
        raise RuntimeError("В config.ini не заполнены client_id и client_secret СДЭК.")
    return Cdek(c["client_id"], c["client_secret"], test=c.getboolean("test", False),
                cache_dir=HERE / "cache")


def make_report(cfg, register, title_date=None):
    """Собирает отчет по реестру. Возвращает путь к файлу, строки сводки и предупреждения."""
    files = cfg["files"]
    price = read_price(HERE / files.get("price", "прайс.xlsx"))
    aliases = read_aliases(HERE / files.get("aliases", "aliases.csv"))
    orders = read_register(register)
    cdek = make_cdek(cfg)
    title_date = title_date or date_from_name(register)

    rows, total, delivery, warnings = build(orders, cdek.order, price, aliases)
    out = HERE / files.get("out_dir", "отчеты") / f"отчет СДЭК от {title_date}.xlsx"
    save_report(out, title_date, rows, total, delivery)

    paid = sum(1 for o in orders if o["pay"] > 0)
    summary = [f"Заказов в реестре: {len(orders)}, с оплатой при получении: {paid}",
               f"Товары: {fmt(total - delivery)}   Доставка: {fmt(delivery)}   ИТОГО: {fmt(total)}"]
    return out, summary, warnings


def cmd_report(cfg, register, title_date):
    out, summary, warnings = make_report(cfg, register, title_date)
    print("\n".join(summary))
    if warnings:
        print("\nПроверьте вручную:")
        for w in warnings:
            print(" -", w)
    print(f"\nОтчет сохранен: {out}")


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description="Отчет о продажах по реестру СДЭК")
    ap.add_argument("register", nargs="?", help="реестр СДЭК (xlsx)")
    ap.add_argument("--date", help="дата в заголовке, например 29.10.26 (по умолчанию из имени файла)")
    ap.add_argument("--order", help="показать заказ из API СДЭК по номеру СДЭК")
    ap.add_argument("--test-api", action="store_true", help="проверить связь с тестовой средой СДЭК")
    a = ap.parse_args()

    if a.test_api:
        Cdek(TEST_CLIENT_ID, TEST_CLIENT_SECRET, test=True).auth()
        print("Связь с тестовой средой СДЭК есть, авторизация прошла.")
        return
    cfg = load_config()
    if a.order:
        cdek = make_cdek(cfg)
        cdek.cache_dir = None
        resp = cdek.order(a.order)
        print(json.dumps(resp, ensure_ascii=False, indent=2))
        print("\nТовары:", order_items(resp))
        return
    if not a.register:
        ap.error("укажите файл реестра СДЭК")
    cmd_report(cfg, a.register, a.date)


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as e:
        sys.exit(str(e))
