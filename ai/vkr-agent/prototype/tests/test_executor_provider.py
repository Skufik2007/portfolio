"""Выбор исполнителя: DeepSeek или AI STAR. Без сети."""

import asyncio
import os
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import agent_core  # noqa: E402


class ExecutorConfigTest(unittest.TestCase):
    def test_default_is_deepseek(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            cfg = agent_core.executor_config()
        self.assertEqual(cfg["id"], "deepseek")
        self.assertEqual(cfg["адрес"], "https://api.deepseek.com")
        self.assertEqual(cfg["ключ"], "DEEPSEEK_API_KEY")
        self.assertEqual(cfg["модель"], "deepseek-flash")

    def test_star_and_model_override(self):
        with mock.patch.dict(os.environ, {"EXECUTOR_PROVIDER": " STAR "}, clear=True):
            cfg = agent_core.executor_config()
        self.assertEqual((cfg["id"], cfg["адрес"], cfg["ключ"], cfg["модель"]),
                         ("star", "https://ai.starimg.ru/v1", "STARIMG_API_KEY", "claude-sonnet-5-5"))
        with mock.patch.dict(os.environ, {"EXECUTOR_PROVIDER": "star", "EXECUTOR_MODEL": "claude-haiku-5-5"},
                             clear=True):
            self.assertEqual(agent_core.executor_config()["модель"], "claude-haiku-5-5")

    def test_unknown_provider(self):
        with mock.patch.dict(os.environ, {"EXECUTOR_PROVIDER": "openai"}, clear=True):
            with self.assertRaisesRegex(RuntimeError, "deepseek, star"):
                agent_core.executor_config()

    def test_extra_body_only_for_deepseek(self):
        self.assertEqual(agent_core.executor_extra(agent_core.executor_config("star")), {})
        with mock.patch.object(agent_core, "THINKING", "enabled"), mock.patch.object(agent_core, "EFFORT", "high"):
            self.assertEqual(agent_core.executor_extra(agent_core.executor_config("deepseek")),
                             {"thinking": {"type": "enabled"}, "reasoning_effort": "high"})
        with mock.patch.object(agent_core, "THINKING", "disabled"):
            self.assertEqual(agent_core.executor_extra(agent_core.executor_config("deepseek")),
                             {"thinking": {"type": "disabled"}})


class CachedTokensTest(unittest.TestCase):
    def test_both_formats(self):
        self.assertEqual(agent_core.cached_tokens(SimpleNamespace(prompt_cache_hit_tokens=5)), 5)
        star = SimpleNamespace(prompt_tokens_details=SimpleNamespace(cached_tokens=196))
        self.assertEqual(agent_core.cached_tokens(star), 196)
        self.assertIsNone(agent_core.cached_tokens(SimpleNamespace(prompt_tokens_details=None)))
        self.assertIsNone(agent_core.cached_tokens(SimpleNamespace()))

    def test_usage_event_names_selected_model(self):
        core = agent_core.AgentCore.__new__(agent_core.AgentCore)
        got = []
        core.emit = lambda kind, data: got.append((kind, data))
        core.model = "claude-sonnet-5-5"
        usage = SimpleNamespace(total_tokens=296, prompt_tokens=256, completion_tokens=40,
                                prompt_tokens_details=SimpleNamespace(cached_tokens=196))
        core._emit_usage(SimpleNamespace(usage=usage))
        self.assertEqual(got, [("usage", {"модель": "claude-sonnet-5-5", "всего": 296, "запрос": 256,
                                          "ответ": 40, "из_кэша": 196})])


class StartTest(unittest.TestCase):
    def test_missing_key_names_provider_variable(self):
        core = agent_core.AgentCore(lambda *a: None, lambda *a: True, use_router=False)
        with mock.patch.dict(os.environ, {"EXECUTOR_PROVIDER": "star", "DEEPSEEK_API_KEY": "x"}, clear=True), \
                mock.patch.object(agent_core, "load_dotenv", lambda *a, **k: None):
            with self.assertRaisesRegex(RuntimeError, "ключ исполнителя \\(STARIMG_API_KEY\\)"):
                asyncio.run(core.start())

    def test_ask_sends_selected_model_and_extra(self):
        core = agent_core.AgentCore(lambda *a: None, lambda *a: True, use_router=False)
        seen = {}

        async def create(**kwargs):
            seen.update(kwargs)
            msg = SimpleNamespace(content="Ответ", tool_calls=None)
            return SimpleNamespace(choices=[SimpleNamespace(message=msg)], usage=None)

        core.llm = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
        core.model = "claude-sonnet-5-5"
        core.extra = agent_core.executor_extra(agent_core.executor_config("star"))
        core.tools = SimpleNamespace(schemas=[])
        core.messages.append({"role": "user", "content": "Вопрос"})
        self.assertEqual(asyncio.run(core._ask()), "Ответ")
        self.assertEqual(seen["model"], "claude-sonnet-5-5")
        self.assertEqual(seen["extra_body"], {})


class StepUsageAndLimitTest(unittest.TestCase):
    def _core(self, totals):
        """Ядро с моделью, которая каждый шаг просит инструмент; totals: total_tokens по шагам."""
        events = []
        core = agent_core.AgentCore(lambda kind, data: events.append((kind, data)), None, use_router=False)
        calls = []

        async def create(**kwargs):
            calls.append(kwargs)
            usage = SimpleNamespace(total_tokens=totals[len(calls) - 1], prompt_tokens=totals[len(calls) - 1],
                                    completion_tokens=0)
            if kwargs["tool_choice"] == "none":
                msg = SimpleNamespace(content="Итог", tool_calls=None)
            else:
                call = SimpleNamespace(id=f"c{len(calls)}", function=SimpleNamespace(name="run_query", arguments="{}"))
                msg = SimpleNamespace(content="", tool_calls=[call])
            return SimpleNamespace(choices=[SimpleNamespace(message=msg)], usage=usage)

        async def run_tool(name, raw, said=None):
            return {"строки": []}

        core.llm = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
        core.extra = {}
        core.tools = SimpleNamespace(schemas=[])
        core._run_tool = run_tool
        core.messages.append({"role": "user", "content": "Вопрос"})
        return core, events, calls

    def test_steps_numbered_with_running_total(self):
        core, events, calls = self._core([100, 200, 300, 400, 500, 600, 700, 800])
        with mock.patch.dict(os.environ, {"EXECUTOR_TOKEN_LIMIT": "0"}):
            self.assertEqual(asyncio.run(core._ask()), "Итог")
        usage = [d for k, d in events if k == "usage"]
        self.assertEqual([u["шаг"] for u in usage], list(range(1, 9)))
        self.assertEqual(usage[2]["за_запрос"], 600)
        self.assertEqual(usage[-1]["за_запрос"], 3600)
        self.assertTrue(all(u["символов"] > 0 for u in usage))
        self.assertGreater(usage[-1]["символов"], usage[0]["символов"])  # контекст растёт

    def test_limit_makes_next_step_final(self):
        core, events, calls = self._core([60_000, 60_000, 60_000, 60_000])
        with mock.patch.dict(os.environ, {"EXECUTOR_TOKEN_LIMIT": "100000"}):
            self.assertEqual(asyncio.run(core._ask()), "Итог")
        self.assertEqual(len(calls), 3)  # 60k, 120k >= лимит, затем итоговый шаг без инструментов
        self.assertEqual(calls[-1]["tool_choice"], "none")
        notes = [d["text"] for k, d in events if k == "info"]
        self.assertTrue(any("Лимит токенов на запрос (100 000) достигнут: 120 000" in t for t in notes), notes)

    def test_token_limit_parsing(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            self.assertEqual(agent_core.token_limit(), agent_core.DEFAULT_TOKEN_LIMIT)
        for raw, want in (("0", 0), ("50000", 50000), ("abc", agent_core.DEFAULT_TOKEN_LIMIT), ("-5", 0)):
            with mock.patch.dict(os.environ, {"EXECUTOR_TOKEN_LIMIT": raw}):
                self.assertEqual(agent_core.token_limit(), want)


def _api_error(status: int, text: str):
    import httpx
    from openai import APIStatusError

    request = httpx.Request("POST", "https://example.test/v1/chat/completions")
    return APIStatusError(text, response=httpx.Response(status, request=request), body=None)


class KeyRotationTest(unittest.TestCase):
    def test_keys_in_order_skipping_empty(self):
        cfg = agent_core.executor_config("star")
        env = {"STARIMG_API_KEY": "k1", "STARIMG_API_KEY_2": " ", "STARIMG_API_KEY_3": "k3"}
        with mock.patch.dict(os.environ, env, clear=True):
            self.assertEqual(agent_core.executor_keys(cfg), ["k1", "k3"])
        with mock.patch.dict(os.environ, {}, clear=True):
            self.assertEqual(agent_core.executor_keys(cfg), [])

    def test_exhausted_detection(self):
        for status in (401, 402, 403):
            self.assertTrue(agent_core.key_exhausted(_api_error(status, "x")))
        self.assertTrue(agent_core.key_exhausted(_api_error(429, "Insufficient balance")))
        self.assertFalse(agent_core.key_exhausted(_api_error(429, "slow down")))
        self.assertFalse(agent_core.key_exhausted(_api_error(400, "bad request")))
        # ответ AI STAR при нулевом балансе (журнал чата 14.12.2026)
        self.assertTrue(agent_core.key_exhausted(_api_error(
            422, "Budget has been exceeded! Key=key (sk-...) Current cost: 24.27, Max budget: 0.92")))
        self.assertTrue(agent_core.key_exhausted(_api_error(400, "Insufficient balance")))
        self.assertFalse(agent_core.key_exhausted(_api_error(422, "Unprocessable entity: messages[2]")))
        self.assertFalse(agent_core.key_exhausted(_api_error(400, "maximum context length of tokens exceeded")))
        self.assertFalse(agent_core.key_exhausted(_api_error(500, "quota")))
        self.assertFalse(agent_core.key_exhausted(RuntimeError("quota")))

    def _core(self, errors):
        events = []
        core = agent_core.AgentCore(lambda kind, data: events.append((kind, data)), None, use_router=False)
        star = agent_core.executor_config("star")
        core._creds = [(star, "k1"), (star, "k2")]
        core.executor = star
        used = []

        def client(api_key, base_url):
            async def create(**kwargs):
                used.append(api_key)
                if errors:
                    raise errors.pop(0)
                return "ответ"
            return SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))

        core.llm = client("k1", "")
        return core, events, used, client

    def test_switches_to_next_key_and_repeats_call(self):
        core, events, used, client = self._core([_api_error(402, "no money")])
        with mock.patch.object(agent_core, "AsyncOpenAI", client):
            self.assertEqual(asyncio.run(core._create(model="m")), "ответ")
        self.assertEqual(used, ["k1", "k2"])
        self.assertEqual(core._cred_index, 1)
        self.assertTrue(any("переключаюсь на ключ 2" in d["text"] for k, d in events if k == "info"))

    def test_all_keys_exhausted(self):
        core, events, used, client = self._core([_api_error(402, "no money"), _api_error(429, "quota exceeded")])
        with mock.patch.object(agent_core, "AsyncOpenAI", client):
            with self.assertRaisesRegex(RuntimeError, "Все ключи исполнителя исчерпаны или недоступны \\(AI STAR; ключей: 2\\)"):
                asyncio.run(core._create(model="m"))
        self.assertEqual(used, ["k1", "k2"])

    def test_other_error_does_not_switch(self):
        core, events, used, client = self._core([_api_error(400, "bad request")])
        with mock.patch.object(agent_core, "AsyncOpenAI", client):
            with self.assertRaises(Exception):
                asyncio.run(core._create(model="m"))
        self.assertEqual((used, core._cred_index), (["k1"], 0))

    def test_fallback_provider_changes_model_and_url(self):
        core, events, used, client = self._core([_api_error(402, "no money"), _api_error(401, "bad key")])
        star, grace = agent_core.executor_config("star"), agent_core.executor_config("grace")
        core._creds = [(star, "k1"), (star, "k2"), (grace, "g1")]
        urls = []

        def tracking(api_key, base_url):
            urls.append(base_url)
            return client(api_key, base_url)

        sent = {}

        async def run():
            core.llm = tracking("k1", star["адрес"])
            return await core._create(model="claude-sonnet-5-5", extra_body={})

        with mock.patch.object(agent_core, "AsyncOpenAI", tracking):
            self.assertEqual(asyncio.run(run()), "ответ")
        self.assertEqual(used, ["k1", "k2", "g1"])
        self.assertEqual(urls[-1], "https://graceapi.abrdns.com/v1")
        self.assertEqual(core.executor["id"], "grace")
        notes = [d["text"] for k, d in events if k == "info"]
        self.assertIn("Ключ 1 AI STAR исчерпан или недоступен (402), переключаюсь на ключ 2.", notes)
        self.assertIn("Ключ 2 AI STAR исчерпан или недоступен (401), переключаюсь на Grace (claude-sonnet-5-5), "
                      "ключ 1.", notes)


class ChainTest(unittest.TestCase):
    def test_chain_and_credentials(self):
        env = {"EXECUTOR_PROVIDER": "star", "EXECUTOR_FALLBACK": " grace, star ,grace", "STARIMG_API_KEY": "s1",
               "GRACE_API_KEY": "g1", "EXECUTOR_MODEL": "claude-haiku-5-5"}
        with mock.patch.dict(os.environ, env, clear=True):
            chain = agent_core.executor_chain()
            self.assertEqual([c["id"] for c in chain], ["star", "grace"])
            self.assertEqual([c["модель"] for c in chain], ["claude-haiku-5-5", "claude-sonnet-5-5"])
            self.assertEqual([(c["id"], k) for c, k in agent_core.executor_credentials()],
                             [("star", "s1"), ("grace", "g1")])

    def test_start_uses_fallback_when_main_has_no_key(self):
        core = agent_core.AgentCore(lambda *a: None, lambda *a: True, use_router=False)
        env = {"EXECUTOR_PROVIDER": "star", "EXECUTOR_FALLBACK": "grace"}
        with mock.patch.dict(os.environ, env, clear=True), \
                mock.patch.object(agent_core, "load_dotenv", lambda *a, **k: None):
            with self.assertRaisesRegex(RuntimeError, "STARIMG_API_KEY, GRACE_API_KEY"):
                asyncio.run(core.start())
        self.assertEqual(agent_core.executor_credentials([agent_core.executor_config("grace")]), [])


if __name__ == "__main__":
    unittest.main()
