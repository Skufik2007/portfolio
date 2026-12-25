"""Показ: агент меняет сайт без админ-панели (папку с файлами), изменения видны во встроенном браузере.

Запуск:  python prototype/site_demo.py                      рабочая копия сайта, просмотр и приложение
         python prototype/site_demo.py --reset              то же, но рабочая копия заново из образца
         python prototype/site_demo.py --template avtodok   другой образец (многостраничный сайт «АвтоДок»)

Что делает:
- рабочая копия сайта создаётся из образца (образец не меняется): «demo» prototype/data/site_demo ->
  prototype/data/site_work, «avtodok» prototype/data/site_avtodok -> prototype/data/site_work_avtodok;
  у каждого образца своя рабочая копия, карта и резервные копии (.history внутри рабочей копии);
- просмотр папки prototype/site_preview.py на 127.0.0.1:8767 (страница обновляется сама после правок);
- временный реестр prototype/data/site_work_registry.json: копия рабочего реестра, где вместо подключения «web»
  (демо-админка) подключение «site» к папке сайта. Рабочий реестр и промпт маршрутизатора для обычного
  запуска не меняются;
- приложение с этим реестром (CONNECTIONS) и заглушкой 1С (ONEC_BACKEND=stub): копия базы 1С через COM
  не открывается; во «Браузере» открывается сайт.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import site_preview

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
DATA = HERE / "data"
# образец -> (папка образца, рабочая копия); карта рабочей копии <рабочая копия>_map.json
TEMPLATES = {
    "demo": (DATA / "site_demo", DATA / "site_work"),
    "avtodok": (DATA / "site_avtodok", DATA / "site_work_avtodok"),
}
TEMPLATE, WORK = TEMPLATES["demo"]
REGISTRY = DATA / "site_work_registry.json"
MAP = DATA / "site_work_map.json"
PREVIEW = f"http://127.0.0.1:{site_preview.DEFAULT_PORT}/"

SITE = {
    "id": "site",
    "тип": "site_files",
    "название": "Сайт автосервиса (папка с файлами)",
    "включено": True,
    "сервер": "mcp_site_server.py",
    "папка": str(WORK),
    "карта": str(MAP),
    "просмотр": PREVIEW,
    "заголовок": "Сайт",
    "маршрут": ("сайт автосервиса (страницы в папке с файлами): тексты и заголовки страниц, шапка, акция, "
                "список услуг на сайте, часы работы и контакты на сайте, кнопки и ссылки, картинки, "
                "цвета и оформление сайта, откат изменений сайта"),
    "подсказка_исполнителю": (
        "Кроме 1С доступен сайт автосервиса без админ-панели: страницы HTML и стили CSS в папке, инструменты "
        "с префиксом site_. Сначала найди место по словам из запроса: site_find (например «© 2025», «Суббота», "
        "«Диагностика ходовой»): он вернёт файл, номер блока и точный HTML. Номера блоков не угадывай. Текст "
        "меняй действием «изменить блоки» по номеру блока или «заменить фрагмент» точным HTML из site_find (в "
        "любом режиме): без полного доступа фрагментом меняется только текст, теги и атрибуты оставляй как есть "
        "(например <small>…</small> сохраняй), иначе ядро откажет и назовёт причину; исправь и повтори. Если "
        "правка на нескольких страницах, найди все места одним site_find и сделай один вызов «несколько правок». "
        "Списки, ссылки и картинки меняй действием "
        "«изменить блоки», убрать или вернуть раздел целиком «скрыть блоки» / «показать блоки», цвета "
        "действием «изменить стили» файла стилей сайта (например style.css или css/main.css; список файлов в "
        "описании системы), цвет задавай кодом #rrggbb; в карточке стилей "
        "видно, где используется переменная: если она меняет не только то, о чём просили, скажи об этом "
        "пользователю до правки. Чтобы перекрасить только один элемент (например шапку .hero), используй "
        "«назначить переменную элементу»: создаётся своя переменная (например --hero-bg), и только этот "
        "элемент берёт цвет из неё; элементы с цветом перечислены в правилах карточки файла стилей. Меняя дату в теге <time>, "
        "поправь и его атрибут datetime (замена фрагмента). "
        "Если человек включил полный доступ (режим назван в конце этой подсказки), фрагментом можно "
        "менять разметку (новые теги, ссылки и кнопки, правила стилей), создавать и удалять файлы (объект "
        "«папка сайта»); безопасные действия предпочтительнее, когда их хватает; если правка "
        "добавляет или меняет скрипт, в том же ответе, где вызываешь site_act, напиши пользователю, что делает "
        "скрипт, обращается ли он к сети и что сохраняет (это видно до карточки подтверждения). "
        "Новую страницу посетитель найдёт только по ссылке: создавая страницу, в том же запросе добавь на неё "
        "ссылку (кнопку в шапке главной заменой фрагмента), если пользователь не отказался; если ты спрашивал о "
        "ссылке и он ответил «да», добавь её, не переспрашивая. "
        "Если для задачи нужно больше одной правки (новая страница, её стили и ссылка; текст и цвет), сначала "
        "прочитай всё нужное, затем вызови один раз site_act с объектом «папка сайта» и действием «несколько "
        "правок» со всеми правками по порядку: человек подтверждает их одной карточкой. Отдельными вызовами "
        "делай только одну правку или откат. "
        "Запрос может начинаться со ссылки на блок вида «contacts.html, заголовок #contacts-title «…»:»: это блок, "
        "который человек выбрал на странице (Alt + клик); работай с ним, место заново не ищи, при необходимости "
        "прочитай этот блок site_read. "
        "В начале запроса может быть блок «Что известно о системе»: это опыт прошлых запросов, сверяй его с "
        "сайтом. Неочевидное, что пригодится в следующий раз (где лежит нужный текст, как сделана правка, почему "
        "ядро отказало), коротко запиши site_remember; рецепт записывай только после успешной правки. "
        "Если нужного нельзя сделать без полного доступа, скажи, что его включают в приложении на "
        "странице «Системы»; если это ясно из самого запроса (скрипт, всплывающее окно, новая кнопка или "
        "страница, удаление страницы), не читай файлы целиком и не открывай карточки ради проверки режима: "
        "ответь сразу и предложи, что можно сделать сейчас (найти место одним site_find можно). Если сайт сломался, объект «папка сайта», действие «вернуть резервную копию». "
        "Новый раздел (заголовок, текст, картинки или заглушки «Фото скоро») "
        "добавляй действием «добавить раздел». Картинка может быть только файлом, который уже есть в папке "
        "сайта: новые фото кладёт человек. Меняй только то, о чём просит пользователь. Если подходящего "
        "действия нет, не подменяй задачу другим действием: скажи, что сделать нельзя, и предложи варианты. "
        "Если правка не понравилась, «откатить последнее изменение». Перед записью пользователь видит "
        "черновик правки во вкладке сайта и подтверждает его."),
    "правило": ("Тексты, заголовки, шапка, акция, услуги, часы работы, кнопки, картинки, цвета и оформление "
                "сайта или страницы сайта относятся к site. Слова «сайт», «на сайте», «страница сайта», «шапка "
                "сайта» решают выбор в пользу site, даже если в запросе есть услуга или цена: это текст на сайте, "
                "а не данные 1С. Без слов о сайте вопросы об услугах, ценах, ТО и заказ-нарядах относятся к 1c."),
}


def map_path(work: Path) -> Path:
    return work.with_name(f"{work.name}_map.json")


def prepare_work(reset: bool = False, template: str = "demo") -> Path:
    source, work = TEMPLATES[template]
    if reset and work.exists():
        shutil.rmtree(work)
    if not work.exists():
        shutil.copytree(source, work)
    return work


def write_registry(work: Path = WORK) -> Path:
    data = json.loads((HERE / "connections.json").read_text(encoding="utf-8"))
    site = {**SITE, "папка": str(work), "карта": str(map_path(work))}
    data["подключения"] = [c for c in data["подключения"] if c["id"] != "web"] + [site]
    REGISTRY.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    return REGISTRY


def port_open(port: int) -> bool:
    with socket.socket() as s:
        s.settimeout(0.3)
        return s.connect_ex(("127.0.0.1", port)) == 0


def preview_folder() -> str | None:
    """Папка, которую показывает уже запущенный просмотр (None, если не ответил)."""
    try:
        with urllib.request.urlopen(PREVIEW + "__site/state", timeout=2) as resp:
            return json.loads(resp.read().decode("utf-8")).get("folder")
    except (OSError, ValueError):
        return None


def start_preview(work: Path = WORK) -> subprocess.Popen | None:
    if port_open(site_preview.DEFAULT_PORT):
        shown = preview_folder()
        if shown and Path(shown).resolve() != work.resolve():
            raise RuntimeError(f"Просмотр на 127.0.0.1:{site_preview.DEFAULT_PORT} уже показывает другую папку "
                               f"({shown}); закройте прежний показ и запустите снова")
        return None
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    proc = subprocess.Popen([sys.executable, str(HERE / "site_preview.py"), str(work)], cwd=str(HERE),
                            creationflags=flags)
    for _ in range(50):
        if port_open(site_preview.DEFAULT_PORT):
            return proc
        time.sleep(0.1)
    proc.kill()
    raise RuntimeError("Просмотр сайта не запустился на 127.0.0.1:8767")


def start_app(registry: Path) -> subprocess.Popen:
    env = dict(os.environ, CONNECTIONS=str(registry), ONEC_BACKEND="stub",
               FAKE_1C_CREATED=str(Path(tempfile.gettempdir()) / "site_demo_fake_1c_created.json"))
    python = Path(sys.executable)
    pythonw = python.with_name("pythonw.exe")
    exe = str(pythonw if pythonw.exists() else python)
    return subprocess.Popen([exe, "-m", "desktop", "--open", PREVIEW, "--page", "browser"], cwd=str(ROOT), env=env)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--reset", action="store_true", help="рабочая копия сайта заново из образца")
    parser.add_argument("--template", choices=sorted(TEMPLATES), default="demo",
                        help="образец сайта: demo (одна страница) или avtodok (7 страниц)")
    args = parser.parse_args()
    work = prepare_work(args.reset, args.template)
    preview = start_preview(work)
    app = start_app(write_registry(work))
    print(f"Сайт {work}, просмотр {PREVIEW}, приложение pid {app.pid}", flush=True)
    app.wait()
    if preview is not None:
        preview.terminate()


if __name__ == "__main__":
    main()
