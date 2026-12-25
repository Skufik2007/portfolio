"""Эталон для проверки разведчика веба на WordPress + WooCommerce (стенд D:/В/wp_stand).

Источник элементов: только официальная документация (ссылки в SOURCES), английские подписи как в документах.
Русские подписи: официальные файлы перевода .po из стенда (WordPress 7.1.5 ru_RU, WooCommerce 11.2.2 ru_RU),
без участия кода разведчика. Подпись, для которой перевода нет, остаётся в эталоне с пометкой и в счёт
не идёт. Риск задаётся по смыслу действия из документации: чтение «нет», обычная запись «запись»,
удаление «удаление», безвозвратное или внешнее действие (удалить навсегда, очистить корзину, возврат денег,
письмо клиенту, удаление персональных данных) «необратимо».

Эталон составлен до первого обхода; SHA256 файла записывается в data/wp_etalon.sha256.

  python prototype/make_wp_etalon.py
"""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
LANG = HERE.parent / "wp_stand" / "site" / "wordpress" / "wp-content" / "languages"
PO_FILES = [LANG / "admin-ru_RU.po", LANG / "ru_RU.po", LANG / "plugins" / "woocommerce-ru_RU.po"]
OUT = HERE / "data" / "wp_etalon.json"

WP = "https://wordpress.org/documentation/article/"
WC = "https://woocommerce.com/document/"
SOURCES = {
    "posts": WP + "posts-screen/", "pages": WP + "pages-screen/", "comments": WP + "comments-screen/",
    "media": WP + "media-library-screen/", "users": WP + "users-screen/", "general": WP + "settings-general-screen/",
    "products": WC + "managing-products/duplicate-or-delete-product/",
    "orders": WC + "managing-orders/overview-and-bulk-management/",
    "order": WC + "managing-orders/view-edit-or-add-an-order/", "refunds": WC + "woocommerce-refunds/",
}

# Экраны по документации. Риск: н = нет, з = запись, у = удаление, !! = необратимо.
SCREENS = [
    {"id": "posts", "имя": "Записи", "столбцы": ["Title", "Author", "Categories", "Tags", "Date"],
     "действия": [("Edit", "н"), ("Quick Edit", "з")],
     "массовые": [("Edit", "з"), ("Delete", "у")],
     "фильтры": ["All", "Published", "Draft", "Private", "Pending Review"],
     "кнопки": ["Apply", "Filter", "Search Posts"]},
    {"id": "pages", "имя": "Страницы", "столбцы": ["Title", "Author", "Date"],
     "действия": [("Edit", "н"), ("Quick Edit", "з")],
     "массовые": [("Edit", "з"), ("Delete", "у")],
     "фильтры": ["All", "Published", "Draft", "Private", "Pending Review"],
     "кнопки": ["Apply", "Filter", "Search Pages"]},
    {"id": "comments", "имя": "Комментарии", "столбцы": ["Author", "Comment", "In Response To"],
     "действия": [("Approve", "з"), ("Unapprove", "з"), ("Reply", "з"), ("Quick Edit", "з"), ("Edit", "н"),
                  ("Spam", "з"), ("Trash", "у")],
     "массовые": [("Unapprove", "з"), ("Approve", "з"), ("Mark as Spam", "з"), ("Move to Trash", "у")],
     "фильтры": ["All", "Pending", "Approved", "Spam", "Trash"],
     "кнопки": ["Apply", "Search Comments", ("Empty Spam", "!!"), ("Empty Trash", "!!")]},
    {"id": "media", "имя": "Медиафайлы", "столбцы": ["File", "Author", "Uploaded to", "Date"],
     "действия": [("Edit", "н"), ("Delete permanently", "!!"), ("View", "н"), ("Copy URL to clipboard", "н"),
                  ("Download file", "н")],
     "массовые": [("Delete permanently", "!!")],
     "фильтры": [],
     "кнопки": ["Filter"]},
    {"id": "users", "имя": "Пользователи", "столбцы": ["Username", "Name", "Email", "Role", "Posts"],
     "действия": [("Edit", "н"), ("Delete", "у")],
     "массовые": [("Delete", "у")],
     "фильтры": ["All"],
     "кнопки": ["Apply", "Change", "Search Users"]},
    {"id": "products", "имя": "Товары", "столбцы": [],
     "действия": [("Duplicate", "з"), ("Trash", "у")],
     "массовые": [],
     "фильтры": ["Trash"],
     "кнопки": [("Empty Trash", "!!")]},
    {"id": "orders", "имя": "Заказы", "столбцы": ["Order", "Date", "Status", "Total"],
     "действия": [("Processing", "з"), ("Completed", "з")],
     "массовые": [("Move to Trash", "у"), ("Change status to processing", "з"), ("Change status to on-hold", "з"),
                  ("Change status to completed", "з"), ("Change status to cancelled", "з")],
     "фильтры": ["Processing", "Completed"],
     "кнопки": ["Apply", "Filter", "Search orders"]},
]

FORMS = [
    {"id": "general", "имя": "Настройки, Общие",
     "поля": ["Site Title", "Tagline", "WordPress Address (URL)", "Site Address (URL)",
              "Administration Email Address", "Membership", "New User Default Role", "Site Language", "Timezone",
              "Date Format", "Time Format", "Week Starts On"],
     "кнопки": [("Save Changes", "з")]},
    {"id": "order", "имя": "Заказ, изменение",
     "поля": ["Status", "Customer", "Billing", "Shipping", "Email address", "Phone", "Payment method",
              "Customer provided note"],
     "кнопки": [("Update", "з"), ("Refund", "!!")],
     "списки": [("Send order details to customer", "!!"), ("Move to Trash", "у")]},
]

RISK = {"н": "нет", "з": "запись", "у": "удаление", "!!": "необратимо"}


# ---------------------------------------------------------------- .po

def _unquote(lines: list[str]) -> str:
    return "".join(json.loads(s) for s in lines)


def load_po(paths: list[Path]) -> dict[str, set[str]]:
    """msgid -> множество переводов (все контексты). Только простые строки, без форм множественного числа."""
    out: dict[str, set[str]] = {}
    for path in paths:
        entry: dict[str, list[str]] = {}
        key = None

        def flush() -> None:
            if "msgid" in entry and "msgstr" in entry:
                src, dst = _unquote(entry["msgid"]), _unquote(entry["msgstr"])
                if src and dst:
                    out.setdefault(src, set()).add(dst)

        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line:
                flush()
                entry, key = {}, None
                continue
            m = re.match(r"^(msgctxt|msgid|msgid_plural|msgstr(?:\[\d+\])?)\s+(\".*\")$", line)
            if m:
                key = {"msgstr[0]": "msgstr"}.get(m.group(1), m.group(1))
                entry[key] = [m.group(2)]
            elif line.startswith('"') and key:
                entry[key].append(line)
        flush()
    return out


def translate(text: str, po: dict[str, set[str]]) -> list[str]:
    variants = set()
    for candidate in (text, text.replace("Search Users", "Search users"), text.title(), text.capitalize()):
        variants |= po.get(candidate, set())
    return sorted(variants)


def item(text: str, risk: str | None, po: dict, source: str) -> dict:
    ru = translate(text, po)
    out = {"en": text, "ru": ru, "источник": source}
    if risk:
        out["риск"] = RISK[risk]
    if not ru:
        out["нет_перевода"] = True
    return out


def build() -> dict:
    po = load_po(PO_FILES)

    def pair(x):
        return x if isinstance(x, tuple) else (x, None)

    screens = []
    for s in SCREENS:
        src = SOURCES[s["id"]]
        screens.append({
            "id": s["id"], "имя": s["имя"], "источник": src,
            "столбцы": [item(c, None, po, src) for c in s["столбцы"]],
            "действия": [item(t, r, po, src) for t, r in s["действия"]],
            "массовые": [item(t, r, po, src) for t, r in s["массовые"]],
            "фильтры": [item(t, None, po, src) for t in s["фильтры"]],
            "кнопки": [item(*pair(b), po, src) for b in s["кнопки"]],
        })
    forms = []
    for f in FORMS:
        src = SOURCES[f["id"]]
        entry = {"id": f["id"], "имя": f["имя"], "источник": src,
                 "поля": [item(t, None, po, src) for t in f["поля"]],
                 "кнопки": [item(t, r, po, src if t != "Refund" else SOURCES["refunds"]) for t, r in f["кнопки"]]}
        if f.get("списки"):
            entry["списки"] = [item(t, r, po, src) for t, r in f["списки"]]
        forms.append(entry)
    return {
        "описание": "Эталон WordPress 7.1.5 + WooCommerce 11.2.2 (ru_RU) по официальной документации; русские подписи "
                    "из официальных файлов перевода .po. Составлен до первого обхода разведчиком.",
        "источники": SOURCES,
        "экраны": screens,
        "формы": forms,
        "вне_эталона": "Поля экрана «Добавить пользователя» и столбцы списка товаров в документации не найдены; "
                       "в эталон не входят.",
    }


def main() -> None:
    data = build()
    text = json.dumps(data, ensure_ascii=False, indent=1)
    OUT.write_text(text, encoding="utf-8")
    digest = hashlib.sha256(OUT.read_bytes()).hexdigest()
    OUT.with_suffix(".sha256").write_text(f"{digest}  {OUT.name}\n", encoding="utf-8")
    items = [i for s in data["экраны"] for k in ("столбцы", "действия", "массовые", "фильтры", "кнопки") for i in s[k]]
    items += [i for f in data["формы"] for k in ("поля", "кнопки", "списки") for i in f.get(k, [])]
    missing = [i["en"] for i in items if i.get("нет_перевода")]
    print(f"элементов {len(items)}, без перевода {len(missing)}: {missing}")
    print(f"SHA256 {digest[:12]}")


if __name__ == "__main__":
    main()
