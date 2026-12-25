"""Parser for a site that shows part of the data only after login (quotes.toscrape.com).

Logs in with a CSRF-protected form, keeps the session cookies, walks all pages,
opens every author profile and saves quotes plus author details to CSV and Excel.

Usage:  py login_parser.py --user demo --password demo
"""
import argparse
import csv
import time

import requests
from lxml import html
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill

BASE = "https://quotes.toscrape.com"


def login(s, user, password):
    doc = html.fromstring(s.get(f"{BASE}/login", timeout=20).text)
    token = doc.xpath("//input[@name='csrf_token']/@value")[0]
    r = s.post(f"{BASE}/login", data={"csrf_token": token, "username": user, "password": password}, timeout=20)
    if "Logout" not in r.text:
        raise SystemExit("login failed")
    print("logged in, cookies:", ", ".join(s.cookies.keys()))


def author_info(s, url, cache):
    if url not in cache:
        d = html.fromstring(s.get(url, timeout=20).text)
        cache[url] = {
            "born": d.xpath("string(//span[@class='author-born-date'])").strip(),
            "place": d.xpath("string(//span[@class='author-born-location'])").strip().removeprefix("in "),
        }
        time.sleep(0.2)
    return cache[url]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--user", required=True)
    ap.add_argument("--password", required=True)
    args = ap.parse_args()

    s = requests.Session()
    s.headers["User-Agent"] = "Mozilla/5.0 LoginParser/1.0"
    login(s, args.user, args.password)

    rows, cache, url = [], {}, f"{BASE}/"
    while url:
        doc = html.fromstring(s.get(url, timeout=20).text)
        for q in doc.xpath("//div[@class='quote']"):
            a_url = BASE + q.xpath("string(.//a[contains(@href,'/author/')]/@href)")
            info = author_info(s, a_url, cache)
            rows.append({
                "Автор": q.xpath("string(.//small[@class='author'])"),
                "Дата рождения": info["born"],
                "Место рождения": info["place"],
                "Цитата": q.xpath("string(.//span[@class='text'])").strip("“”"),
                "Теги": ", ".join(q.xpath(".//a[@class='tag']/text()")),
                "Goodreads (после входа)": q.xpath("string(.//a[contains(@href,'goodreads')]/@href)"),
            })
        nxt = doc.xpath("//li[@class='next']/a/@href")
        url = BASE + nxt[0] if nxt else None
        print(f"\rquotes: {len(rows)}  authors: {len(cache)}", end="")
    print()

    with open("quotes_authors.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=rows[0].keys(), delimiter=";")
        w.writeheader()
        w.writerows(rows)

    wb = Workbook()
    ws = wb.active
    ws.title = "Цитаты и авторы"
    ws.append(list(rows[0].keys()))
    for r in rows:
        ws.append(list(r.values()))
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="7030A0")
    for col, w in zip("ABCDEF", (22, 18, 30, 70, 30, 50)):
        ws.column_dimensions[col].width = w
    ws.freeze_panes = "A2"
    wb.save("quotes_authors.xlsx")
    print(f"saved {len(rows)} rows to quotes_authors.csv / .xlsx")


if __name__ == "__main__":
    main()
