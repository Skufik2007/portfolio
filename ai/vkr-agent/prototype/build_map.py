"""Построение карты системы 1С по выгрузке конфигурации.

Запуск:
  python prototype/build_map.py "D:\\6 семестр\\kursovaya\\src"                  GigaChat-3-Ultra
  python prototype/build_map.py "D:\\6 семестр\\kursovaya\\src" --model deepseek  DeepSeek
  python prototype/build_map.py "D:\\6 семестр\\kursovaya\\src" --model local     Ollama, офлайн
  python prototype/build_map.py "D:\\6 семестр\\kursovaya\\src" --no-llm          только структура
  --force  описать заново все объекты, а не только изменённые

Как получаются описания:
1. Структура и проверки берутся из XML и кода без LLM (system_map.py): условие «Если … Тогда»
   и текст ошибки при нём. Это надёжные факты.
2. Модель пишет черновик: назначение, правила, типовые вопросы, опираясь на структуру, проверки и код.
3. Второй проход: модель сверяет каждое правило с кодом и проверками, исправляет перевёрнутые
   и удаляет неподтверждённые.

Модели: gigachat (по умолчанию; обезличенный код остаётся в российской юрисдикции), deepseek
(сопоставимое качество, код уходит за рубеж), local (Ollama, код не покидает компьютер, но 4B-модель
ошибается). Данные базы не читаются никогда, перед любой моделью код обезличивается.
"""

import argparse
import json
import os
import re
import sys
import time
from pathlib import Path

import httpx

import system_map as sm

OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://localhost:11434")
# те же веса qwen3.5:4b, что у маршрутизатора: без модуля зрения, все слои на видеокарте
LOCAL_MODEL = os.environ.get("MAP_MODEL", "dispatcher-qwen3.5-4b")
DEEPSEEK_MODEL = "deepseek-flash"
# Ultra точнее 3-Pro на коде 1С (сравнение 22.11.2026: 3-Pro ошибся с обязательностью телефона клиента)
GIGACHAT_MODEL = os.environ.get("MAP_GIGACHAT_MODEL", "GigaChat-3-Ultra")
SKIP_DESCRIBE = ("Роль.", "Подсистема.")

DRAFT_PROMPT = (
    "Ты аналитик 1С. По структуре объекта конфигурации, найденным в коде проверкам и самому коду опиши объект "
    "для других агентов, которые будут работать с базой. Пиши по-русски, коротко, только то, что следует "
    "из структуры и кода. Ответ строго в JSON с полями:\n"
    "назначение: 1-2 предложения, что хранит или делает объект в учёте;\n"
    "правила: до 5 бизнес-правил (проверки, запреты, что происходит при проведении или записи). "
    "Проверки из раздела «Проверки в коде» передают условие, при котором выдаётся ошибка: правило — это "
    "обратное условие (если ошибка «Автомобиль принадлежит другому клиенту», то правило «автомобиль должен "
    "принадлежать клиенту из документа»). Если правил нет, пустой список;\n"
    "типовые_вопросы: 3-4 вопроса сотрудника, на которые отвечают данные этого объекта."
)
VERIFY_PROMPT = (
    "Ты проверяющий. Тебе дан объект 1С (структура, проверки из кода, код) и черновик описания. "
    "Сверь каждое правило из черновика с кодом и проверками. Правило верное, только если код его подтверждает. "
    "Перевёрнутое правило исправь, неподтверждённое удали, ничего нового не придумывай. "
    "Назначение тоже исправь, если оно противоречит структуре. Верни JSON с теми же полями: "
    "назначение, правила, типовые_вопросы."
)
SCHEMA = {
    "type": "object",
    "properties": {
        "назначение": {"type": "string"},
        "правила": {"type": "array", "items": {"type": "string"}},
        "типовые_вопросы": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["назначение", "правила", "типовые_вопросы"],
}


class LocalLLM:
    def __init__(self) -> None:
        self.name = LOCAL_MODEL
        self.http = httpx.Client(base_url=OLLAMA_URL, timeout=300)

    def json(self, system: str, user: str) -> dict:
        response = self.http.post("/api/chat", json={
            "model": LOCAL_MODEL,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "format": SCHEMA,
            "think": False,
            "stream": False,
            "keep_alive": "10m",  # не выгружать модель между объектами
            "options": {"temperature": 0.1, "num_ctx": 8192},
        })
        response.raise_for_status()
        return json.loads(response.json()["message"]["content"])


class DeepSeekLLM:
    def __init__(self) -> None:
        from dotenv import load_dotenv
        from openai import OpenAI

        load_dotenv(Path(__file__).resolve().parent.parent / ".env")
        api_key = os.environ.get("DEEPSEEK_API_KEY")
        if not api_key:
            sys.exit("Не найден DEEPSEEK_API_KEY (.env)")
        self.name = DEEPSEEK_MODEL
        self.client = OpenAI(api_key=api_key, base_url="https://api.deepseek.com", timeout=120)

    def json(self, system: str, user: str) -> dict:
        response = self.client.chat.completions.create(
            model=DEEPSEEK_MODEL,
            messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
            response_format={"type": "json_object"},
            temperature=0.1,
            extra_body={"thinking": {"type": "disabled"}},
        )
        return json.loads(response.choices[0].message.content)


class GigaChatLLM:
    """GigaChat (Сбер): обезличенный код и метаданные не покидают российскую юрисдикцию."""

    def __init__(self, model: str = GIGACHAT_MODEL) -> None:
        from dotenv import load_dotenv
        from gigachat import GigaChat

        from reviewer import _ssl_context  # тот же сертификат НУЦ Минцифры из папки certs/

        load_dotenv(Path(__file__).resolve().parent.parent / ".env")
        if not os.environ.get("GIGACHAT_CREDENTIALS"):
            sys.exit("Не найден GIGACHAT_CREDENTIALS (.env)")
        self.name = model
        self.client = GigaChat(model=model, ssl_context=_ssl_context(), timeout=120)

    def json(self, system: str, user: str) -> dict:
        from gigachat.models import Chat, Messages, MessagesRole

        response = self.client.chat(Chat(
            messages=[
                Messages(role=MessagesRole.SYSTEM, content=system + " Ответь одним JSON-объектом без пояснений."),
                Messages(role=MessagesRole.USER, content=user),
            ],
            temperature=0.1,
            max_tokens=1500,
        ))
        text = response.choices[0].message.content
        match = re.search(r"\{.*\}", text, re.DOTALL)
        if not match:
            raise ValueError(f"Ответ не похож на JSON: {text[:200]}")
        return json.loads(match.group(0))


LLMS = {"gigachat": GigaChatLLM, "deepseek": lambda: DeepSeekLLM(), "local": lambda: LocalLLM()}


def _clean(result: dict) -> dict:
    return {
        "назначение": str(result.get("назначение", "")).strip(),
        "правила": [str(x).strip() for x in result.get("правила", []) if str(x).strip()][:5],
        "типовые_вопросы": [str(x).strip() for x in result.get("типовые_вопросы", []) if str(x).strip()][:4],
    }


def describe(llm, data: dict, name: str, src: Path) -> dict:
    """Черновик и проверка. Проверки из кода уже лежат в карточке (раздел «Проверки в коде»)."""
    obj = data["объекты"][name]
    previous = obj.pop("описание", None)  # старое описание не должно подсказывать модели
    try:
        card = sm.object_card(data, name)
    finally:
        if previous is not None:
            obj["описание"] = previous
    code = sm.object_code(src, data["объекты"][name], limit=6000)
    context = f"Конфигурация: {data['конфигурация']['синоним']}\n\n{card}"
    if code:
        context += f"\n\nКод модулей (обезличен):\n{code}"
    draft = _clean(llm.json(DRAFT_PROMPT, context))
    verified = _clean(llm.json(
        VERIFY_PROMPT, f"{context}\n\nЧерновик описания:\n{json.dumps(draft, ensure_ascii=False, indent=1)}"))
    if not code:
        verified["правила"] = []  # без модулей правил из кода быть не может: всё, что модель написала, выдумано
    return {**verified, "модель": llm.name, "проверено": True}


def build(src: Path, model: str | None = "gigachat", out: Path = sm.MAP_PATH, force: bool = False,
          log=print) -> dict:
    """model: "gigachat", "deepseek", "local" или None (без LLM: только структура и проверки из кода)."""
    data = sm.parse_configuration(src)
    try:
        old = sm.load_map(out)["объекты"]
    except (FileNotFoundError, ValueError):
        old = {}
    todo = []
    for name, obj in data["объекты"].items():
        prev = old.get(name)
        keep = prev and prev.get("хеш") == obj["хеш"] and prev.get("описание")
        if keep and not (force and model):
            obj["описание"] = prev["описание"]  # объект не менялся: описание переносим
        elif not name.startswith(SKIP_DESCRIBE):
            if keep:
                obj["описание"] = prev["описание"]  # останется, если новое описание не получится
            todo.append(name)
    cached = sum(1 for o in data["объекты"].values() if o.get("описание"))
    checks = sum(len(o.get("проверки", [])) for o in data["объекты"].values())
    log(f"Объектов: {len(data['объекты'])}, связей: {len(data['связи'])}, проверок из кода: {checks}, "
        f"описаний из прошлой карты: {cached}, нужно описать: {len(todo) if model else 0}")

    if model and todo:
        llm = LLMS[model]()
        for i, name in enumerate(todo, 1):
            started = time.perf_counter()
            try:
                data["объекты"][name]["описание"] = describe(llm, data, name, src)
                log(f"  [{i}/{len(todo)}] {name}: {time.perf_counter() - started:.1f} с")
            except Exception as exc:  # одна неудача не должна останавливать сборку
                log(f"  [{i}/{len(todo)}] {name}: не описан ({exc})")
            sm.save_map(data, out)  # сохраняем по ходу, чтобы прерванная сборка не терялась
    sm.save_map(data, out)
    log(f"Карта сохранена: {out}")
    return data


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("src", type=Path, help="папка выгрузки конфигурации (где лежит Configuration.xml)")
    parser.add_argument("--model", choices=list(LLMS), default="gigachat")
    parser.add_argument("--no-llm", action="store_true", help="только структура и проверки, без описаний")
    parser.add_argument("--force", action="store_true", help="описать заново все объекты")
    parser.add_argument("--out", type=Path, default=sm.MAP_PATH)
    args = parser.parse_args()
    if not (args.src / "Configuration.xml").exists():
        sys.exit(f"В {args.src} нет Configuration.xml: это не выгрузка конфигурации")
    build(args.src, model=None if args.no_llm else args.model, out=args.out, force=args.force)


if __name__ == "__main__":
    main()
