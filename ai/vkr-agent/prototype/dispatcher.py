"""Прототип агента-диспетчера на DeepSeek, который работает с 1С через MCP-сервер. Консольный режим.

Запуск:  python prototype/dispatcher.py
Ключ берётся из переменной окружения DEEPSEEK_API_KEY или из файла .env в корне проекта.

Диспетчер сам запускает MCP-сервер 1С (prototype/mcp_1c_server.py) как дочерний процесс
и получает от него список инструментов. Описания инструментов в коде диспетчера не хранятся:
чтобы подключить новую систему, достаточно добавить её MCP-сервер.

Логика агента находится в agent_core.py; здесь только вывод событий в консоль и вопрос «да/нет».
Настольное приложение (python -m desktop) использует то же ядро.
"""

import asyncio
import json
import sys

from agent_core import AgentCore


def show(kind: str, data: dict) -> None:
    if kind == "info":
        print(data["text"])
    elif kind == "route":
        print(f"  -> Маршрутизатор: {data['route']} ({data['seconds']:.2f} с)")
    elif kind == "tool":
        print(f"  -> 1С (MCP): {data['name']}({json.dumps(data['args'], ensure_ascii=False)})")
    elif kind == "review_start":
        print("  -> Проверяющий (GigaChat) оценивает действие...")
    elif kind == "review":
        verdict = data["verdict"]
        print(f"  [Проверяющий] решение: {verdict['решение']}")
        for remark in verdict["замечания"]:
            print(f"    - {remark}")
    elif kind == "answer":
        print(f"\nАгент: {data['text']}")
    elif kind == "error":
        print(f"\n[Ошибка] {data['text']}")


async def confirm(name: str, args: dict, verdict: dict | None) -> bool:
    print("\n  [Подтверждение] Агент хочет изменить данные в 1С:")
    print(f"  {name}({json.dumps(args, ensure_ascii=False)})")
    answer = await asyncio.to_thread(input, "  Выполнить? (да/нет): ")
    return answer.strip().lower() in {"да", "д", "yes", "y"}


async def main() -> None:
    core = AgentCore(show, confirm)
    try:
        await core.start()
    except RuntimeError as exc:
        sys.exit(str(exc))
    try:
        print("Примеры: 'Сколько передних колодок на складе?', 'Есть ли долги у Васильевой?', "
              "'Оформи заказ-наряд Кузнецовой на замену передних колодок'. Выход: 'выход'.")
        while True:
            try:
                question = (await asyncio.to_thread(input, "\nВы: ")).strip()
            except (EOFError, KeyboardInterrupt):
                break
            if not question:
                continue
            if question.lower() in {"выход", "exit", "quit"}:
                break
            await core.handle(question)
    finally:
        await core.aclose()


if __name__ == "__main__":
    asyncio.run(main())
