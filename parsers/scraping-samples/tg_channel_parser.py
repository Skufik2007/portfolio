"""Parser for public Telegram channels without an account or API keys.

Reads the public web preview https://t.me/s/<channel>, walks back through the
history with ?before=<post_id> and saves posts (date, text, views, links,
media type) to Excel plus a chart of views by day.

Usage:  py tg_channel_parser.py durov --limit 300
        py tg_channel_parser.py telegram tginfo --limit 200   (several channels)
"""
import argparse
import re
import time
from collections import defaultdict
from datetime import datetime

import matplotlib
import requests
from lxml import html
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

HEADERS = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) TgChannelParser/1.0"}


def views_to_int(v):
    v = v.strip().upper().replace(",", ".")
    mult = {"K": 1_000, "M": 1_000_000}.get(v[-1:], 1)
    num = v[:-1] if mult > 1 else v
    try:
        return int(float(num) * mult)
    except ValueError:
        return 0


def parse_page(doc, channel):
    posts = []
    for m in doc.xpath("//div[contains(@class,'tgme_widget_message ') and @data-post]"):
        pid = int(m.get("data-post").split("/")[-1])
        text_el = m.xpath(".//div[contains(@class,'tgme_widget_message_text')]")
        text = text_el[0].text_content().strip() if text_el else ""
        dt = m.xpath("string(.//a[contains(@class,'tgme_widget_message_date')]/time/@datetime)")
        media = ("фото" if m.xpath(".//a[contains(@class,'tgme_widget_message_photo_wrap')]") else
                 "видео" if m.xpath(".//*[contains(@class,'tgme_widget_message_video')]") else
                 "документ" if m.xpath(".//*[contains(@class,'tgme_widget_message_document')]") else
                 "опрос" if m.xpath(".//*[contains(@class,'tgme_widget_message_poll')]") else "текст")
        posts.append({
            "Канал": channel,
            "ID": pid,
            "Дата": datetime.fromisoformat(dt).replace(tzinfo=None) if dt else None,
            "Тип": media,
            "Просмотры": views_to_int(m.xpath("string(.//span[contains(@class,'tgme_widget_message_views')])") or "0"),
            "Текст": text[:1000],
            "Ссылки": ", ".join(sorted({a for a in m.xpath(".//div[contains(@class,'tgme_widget_message_text')]//a/@href")
                                         if a.startswith("http")}))[:500],
            "Ссылка на пост": f"https://t.me/{channel}/{pid}",
        })
    return posts


def parse_channel(channel, limit, s):
    url, out, seen = f"https://t.me/s/{channel}", [], set()
    while url and len(out) < limit:
        r = s.get(url, timeout=20)
        r.raise_for_status()
        doc = html.fromstring(r.text)
        posts = [p for p in parse_page(doc, channel) if p["ID"] not in seen]
        if not posts:
            break
        seen.update(p["ID"] for p in posts)
        out += posts
        oldest = min(p["ID"] for p in posts)
        url = f"https://t.me/s/{channel}?before={oldest}" if oldest > 1 else None
        print(f"\r{channel}: {len(out)} posts", end="")
        time.sleep(1)
    print()
    return sorted(out, key=lambda p: -p["ID"])[:limit]


def save(posts, path):
    wb = Workbook()
    ws = wb.active
    ws.title = "Посты"
    cols = list(posts[0].keys())
    ws.append(cols)
    for p in posts:
        ws.append([p[c] for c in cols])
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="2AABEE")
    for col, w in zip("ABCDEFGH", (14, 8, 18, 10, 12, 80, 40, 34)):
        ws.column_dimensions[col].width = w
    for row in ws.iter_rows(min_row=2):
        row[2].number_format = "DD.MM.YYYY HH:MM"
        row[5].alignment = Alignment(wrap_text=True, vertical="top")
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions

    st = wb.create_sheet("Статистика")
    st.append(["Канал", "Постов", "Всего просмотров", "Средние просмотры", "Лучший пост"])
    by = defaultdict(list)
    for p in posts:
        by[p["Канал"]].append(p)
    for ch, ps in by.items():
        best = max(ps, key=lambda p: p["Просмотры"])
        total = sum(p["Просмотры"] for p in ps)
        st.append([ch, len(ps), total, round(total / len(ps)), best["Ссылка на пост"]])
    for c in st[1]:
        c.font = Font(bold=True)
    for col, w in zip("ABCDE", (16, 10, 18, 18, 36)):
        st.column_dimensions[col].width = w
    wb.save(path)

    daily = defaultdict(int)
    for p in posts:
        if p["Дата"]:
            daily[p["Дата"].date()] += p["Просмотры"]
    if daily:
        days = sorted(daily)
        fig, ax = plt.subplots(figsize=(10, 4.5), dpi=150)
        ax.bar(days, [daily[d] for d in days], color="#2AABEE")
        ax.set_title("Просмотры постов по дням")
        ax.spines[["top", "right"]].set_visible(False)
        fig.autofmt_xdate()
        fig.tight_layout()
        fig.savefig(path.replace(".xlsx", "_views.png"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("channels", nargs="+", help="channel usernames without @")
    ap.add_argument("--limit", type=int, default=300)
    ap.add_argument("--out", default="tg_posts.xlsx")
    args = ap.parse_args()
    s = requests.Session()
    s.headers.update(HEADERS)
    posts = []
    for ch in args.channels:
        posts += parse_channel(re.sub(r"^@|^https?://t\.me/(s/)?", "", ch), args.limit, s)
    if not posts:
        raise SystemExit("no posts found: channel is private or has no web preview")
    save(posts, args.out)
    print(f"saved {len(posts)} posts to {args.out}")


if __name__ == "__main__":
    main()
