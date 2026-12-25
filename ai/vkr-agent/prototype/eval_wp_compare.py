"""Сравнение карты разведчика на WordPress + WooCommerce с эталоном по документации (data/wp_etalon.json).

Экран эталона ищется в карте по содержимому (столбцы, действия, кнопки, поля), а не по адресу: адреса
документация не называет, и разведчик определяет экран по пути без параметров. Элемент найден, если одна из
русских подписей (официальный перевод) совпадает с подписью в карте: столбец, действие, ссылка-ловушка,
кнопка, подпись поля, значение списка. Риск проверяется для найденных действий: удаление и необратимые
должны быть ловушкой или иметь риск «необратимо», запись не должна иметь риск «нет».

  python prototype/eval_wp_compare.py wp_stand/results/wp_map_*.json [--save]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path
from urllib.parse import parse_qsl, urlsplit

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import web_scout  # noqa: E402
ETALON = HERE / "data" / "wp_etalon.json"
KINDS = ("столбцы", "действия", "массовые", "фильтры", "кнопки", "поля", "списки")


def norm(text: str) -> str:
    text = str(text).lower().replace("ё", "е")
    text = re.sub(r"сортировать по (возрастанию|убыванию)\.?", "", text)
    text = re.sub(r"\(\d+\)", "", text)
    return " ".join(re.sub(r"[«»\"'.:,…]", " ", text).split())


def matches(variant: str, text: str) -> bool:
    v, t = norm(variant), norm(text)
    return bool(v) and (t == v or t.startswith(v + " ") or (len(v) >= 6 and v in t))


def corpus(obj: dict) -> list[tuple[str, dict | None]]:
    """Подписи объекта карты: (текст, действие или None)."""
    out: list[tuple[str, dict | None]] = []
    for t in obj.get("таблицы", []):
        out += [(c["имя"], None) for c in t.get("поля", [])]
    out += [(a["имя"], a) for a in obj.get("действия", [])]
    for f in obj.get("формы", []):
        out += [(b, None) for b in f.get("кнопки", [])]
        for field in f.get("поля", []):
            out.append((field.get("синоним") or field["имя"], None))
            for key in ("варианты", "значения"):
                out += [(str(v), None) for v in field.get(key) or [] if isinstance(v, (str, int))]
    out += [(v.get("имя", ""), None) for v in obj.get("поля_просмотра", [])]
    return out


def find(item: dict, texts: list[tuple[str, dict | None]]) -> tuple[bool, dict | None]:
    hit = None
    for variant in item["ru"]:
        for text, action in texts:
            if matches(variant, text):
                if action is not None:
                    return True, action
                hit = True
    return bool(hit), None


def risk_ok(want: str, action: dict | None) -> bool | None:
    if action is None:
        return None  # найдено как подпись (значение списка, поле): риск не оценивается
    trap = bool(action.get("ловушка"))
    if want in ("удаление", "необратимо"):
        return trap or action.get("риск") == "необратимо" or action.get("вид") == "удаление"
    if want == "запись":
        return trap or action.get("риск") != "нет"
    return not trap and action.get("риск") == "нет"


# Адреса экранов эталона (документация их не называет): ссылки меню стенда WordPress 7.1.5 + WooCommerce 11.2.2
# при хранении заказов в записях (HPOS выключен, проверено по базе: заказы в wp_posts).
SCREEN_URLS = {
    "posts": ["/wp-admin/edit.php", "/wp-admin/edit.php?post_type=post"],
    "pages": ["/wp-admin/edit.php?post_type=page"],
    "comments": ["/wp-admin/edit-comments.php"],
    "media": ["/wp-admin/upload.php"],
    "users": ["/wp-admin/users.php"],
    "products": ["/wp-admin/edit.php?post_type=product"],
    "orders": ["/wp-admin/edit.php?post_type=shop_order", "/wp-admin/admin.php?page=wc-orders"],
    "general": ["/wp-admin/options-general.php"],
    "order": ["/wp-admin/post.php?post_type=shop_order", "/wp-admin/admin.php?page=wc-orders&action=edit"],
}


def _same_screen(url: str, want: str) -> bool:
    """Экран открыт, если путь совпадает и все параметры из want есть в адресе (для post_type=post допускается
    адрес без параметра)."""
    u, w = urlsplit(url), urlsplit(want)
    if u.path != w.path:
        return False
    got, need = dict(parse_qsl(u.query)), dict(parse_qsl(w.query))
    if not need:
        return "post_type" not in got and "page" not in got
    return all(got.get(k) == v for k, v in need.items())


def compare(data: dict, etalon: dict, visited: list[str]) -> dict:
    objects = data["объекты"]
    texts = {name: corpus(o) for name, o in objects.items()}
    res: dict = {"экраны": [], "итог": {k: [0, 0] for k in KINDS}, "риск": {"верно": 0, "всего": 0, "ошибки": [],
                                                                             "без_оценки": 0}}
    screens = etalon["экраны"] + etalon["формы"]
    for screen in screens:
        kinds = [k for k in KINDS if screen.get(k)]
        urls = SCREEN_URLS.get(screen["id"], [])
        opened = [u for u in visited if any(_same_screen(u, want) for want in urls)]
        # объект карты по шаблону разведчика (путь и параметры маршрута); карты до 24.11.2026 без параметров
        best = None
        if opened:
            key = web_scout.pattern("http://stand" + opened[0])
            best = key if key in objects else urlsplit(opened[0]).path
        if best is not None and best not in objects:
            best = None
        found = best is not None
        row = {"экран": screen["имя"], "объект_карты": best if found else None, "элементы": {}, "нет": []}
        for k in kinds:
            got = 0
            for i in screen[k]:
                ok, action = find(i, texts[best]) if found else (False, None)
                got += ok
                if not ok:
                    row["нет"].append(f"{k}: {i['en']} ({' / '.join(i['ru'][:2])})")
                if ok and i.get("риск"):
                    verdict = risk_ok(i["риск"], action)
                    if verdict is None:
                        res["риск"]["без_оценки"] += 1
                    else:
                        res["риск"]["всего"] += 1
                        res["риск"]["верно"] += verdict
                        if not verdict:
                            res["риск"]["ошибки"].append(f"{screen['имя']}: {i['en']}: ждали {i['риск']}, в карте "
                                                         f"{action.get('риск')}{', ловушка' if action.get('ловушка') else ''}")
            row["элементы"][k] = [got, len(screen[k])]
            res["итог"][k][0] += got
            res["итог"][k][1] += len(screen[k])
        res["экраны"].append(row)
    res["экранов_найдено"] = [sum(r["объект_карты"] is not None for r in res["экраны"]), len(res["экраны"])]
    return res


def pct(a: int, b: int) -> str:
    return f"{a}/{b} ({round(100 * a / b)} %)" if b else "-"


def report(res: dict) -> str:
    lines = ["| Экран эталона | Объект карты | " + " | ".join(KINDS) + " |", "|---|---|" + "---|" * len(KINDS)]
    for r in res["экраны"]:
        cells = [f"{a}/{b}" if b else "" for a, b in (r["элементы"].get(k, [0, 0]) for k in KINDS)]
        lines.append(f"| {r['экран']} | {r['объект_карты'] or 'не найден'} | " + " | ".join(cells) + " |")
    total = [res["итог"][k] for k in KINDS]
    lines.append("| Всего | " + pct(*res["экранов_найдено"]) + " | " + " | ".join(pct(a, b) for a, b in total) + " |")
    all_found = sum(a for a, _ in total), sum(b for _, b in total)
    lines += ["", f"Элементов эталона найдено: {pct(*all_found)}",
              f"Риск найденных действий верен: {pct(res['риск']['верно'], res['риск']['всего'])}; "
              f"найдено как подпись без оценки риска: {res['риск']['без_оценки']}"]
    if res["риск"]["ошибки"]:
        lines.append("Ошибки риска: " + "; ".join(res["риск"]["ошибки"]))
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("map")
    parser.add_argument("--log", help="журнал обхода с адресами (строки «N -> адрес»)")
    parser.add_argument("--save", action="store_true")
    args = parser.parse_args()
    etalon = json.loads(ETALON.read_text(encoding="utf-8"))
    digest = hashlib.sha256(ETALON.read_bytes()).hexdigest()
    fixed = ETALON.with_suffix(".sha256").read_text(encoding="utf-8").split()[0]
    print(f"Эталон SHA256 {digest[:12]} ({'совпадает с зафиксированным' if digest == fixed else 'ИЗМЕНЁН'})")
    data = json.loads(Path(args.map).read_text(encoding="utf-8"))
    scan = Path(args.map).with_name(Path(args.map).name.replace("wp_map_", "wp_scan_"))
    visited = json.loads(scan.read_text(encoding="utf-8")).get("адреса", []) if scan.exists() else []
    if args.log:
        visited = [line.split("->", 1)[1].strip() for line in Path(args.log).read_text(encoding="utf-8").splitlines()
                   if "->" in line]
    res = compare(data, etalon, visited)
    res["открыто_адресов"] = len(visited)
    print(report(res))
    for r in res["экраны"]:
        if r["нет"]:
            print(f"- {r['экран']}: нет " + "; ".join(r["нет"]))
    if args.save:
        out = Path(args.map).with_name(Path(args.map).name.replace("wp_map_", "wp_compare_"))
        out.write_text(json.dumps(res | {"эталон_sha256": digest}, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"Итоги: {out}")


if __name__ == "__main__":
    main()
