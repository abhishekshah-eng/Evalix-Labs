"""Each OpenAI-compatible API gets the config's controls in its own field names."""

from __future__ import annotations

from typing import Any

import httpx
import pytest

from evalix.modules.inference.adapters import dialects
from evalix.modules.inference.adapters.anthropic import AnthropicOptions
from evalix.modules.inference.adapters.openai_compatible import OpenAICompatibleAdapter
from evalix.modules.inference.types import DeploymentSpec, InferenceError, InferenceRequest
from evalix.modules.registry.capabilities import ModelCapabilities


def dep(url: str = "http://x/v1", **settings: Any) -> DeploymentSpec:
    return DeploymentSpec("d", "openai_compatible", "m", url, None, None, 1, settings)


def body(d: DeploymentSpec, params: dict[str, Any] | None = None, **options: Any) -> dict[str, Any]:
    a = OpenAICompatibleAdapter(d, api_key="k", http=httpx.AsyncClient())
    msgs = [{"role": "user", "content": "hi"}]
    req = InferenceRequest(messages=msgs, params={"max_output_tokens": 8, **(params or {})}, options=options)
    return a.build_payload(req)


def test_dialect_from_setting_host_engine_and_provider() -> None:
    assert dialects.dialect(dep(api_dialect="zai")) == "zai"
    assert dialects.dialect(dep("https://dashscope-intl.aliyuncs.com/compatible-mode/v1")) == "alibaba"
    assert dialects.dialect(dep("https://api.mistral.ai/v1", provider="self_hosted")) == "mistral"
    assert dialects.dialect(dep(engine="vLLM")) == "vllm"
    assert dialects.dialect(dep(provider="moonshot")) == "moonshot"
    assert dialects.dialect(dep(provider="deepseek")) == "openai"


def test_alibaba_thinking_fields_are_top_level() -> None:
    b = body(dep(provider="alibaba"), thinking="disabled", thinking_budget=500, preserve_thinking=True)
    assert (b["enable_thinking"], b["thinking_budget"], b["preserve_thinking"]) == (False, 500, True)
    assert "thinking" not in b


def test_openrouter_uses_the_reasoning_object() -> None:
    assert body(dep(provider="openrouter"), reasoning_effort="high")["reasoning"] == {"effort": "high"}
    b = body(dep(provider="openrouter"), thinking="disabled")
    assert b["reasoning"] == {"enabled": False} and "thinking" not in b
    assert body(dep(provider="openrouter"), thinking_budget=900)["reasoning"] == {"max_tokens": 900}
    with pytest.raises(InferenceError):
        body(dep(provider="openrouter"), reasoning_effort="low", thinking_budget=900)


def test_vllm_thinking_goes_through_the_chat_template() -> None:
    b = body(dep(engine="SGLang"), thinking="disabled")
    assert b["chat_template_kwargs"] == {"enable_thinking": False} and "thinking" not in b
    kwargs = {"enable_thinking": True, "x": 1}
    own = body(dep(engine="vLLM"), thinking="disabled", chat_template_kwargs=kwargs)
    assert own["chat_template_kwargs"] == {"enable_thinking": True, "x": 1}


def test_preserved_thinking_per_lab() -> None:
    assert body(dep(provider="zai"), thinking="enabled", preserve_thinking=True)["thinking"] == {
        "type": "enabled",
        "clear_thinking": False,
    }
    assert body(dep(provider="moonshot"), preserve_thinking=True)["thinking"] == {"keep": "all"}
    with pytest.raises(InferenceError, match="preserve_thinking"):
        body(dep(), preserve_thinking=True)


def test_mistral_seed_is_random_seed() -> None:
    b = body(dep("https://api.mistral.ai/v1"), {"seed": 7})
    assert b["random_seed"] == 7 and "seed" not in b
    assert body(dep(), {"seed": 7})["seed"] == 7


def test_extra_body_is_sent_but_cannot_replace_the_request() -> None:
    assert body(dep(), extra_body={"reasoning_format": "deepseek"})["reasoning_format"] == "deepseek"
    with pytest.raises(InferenceError, match="model"):
        body(dep(), extra_body={"model": "other"})


def test_unknown_controls_are_refused_not_dropped() -> None:
    with pytest.raises(InferenceError, match="thinking_budget"):
        body(dep(), thinking_budget=100)


def test_claude_between_tools_needs_high_or_lower_effort() -> None:
    caps = ModelCapabilities(thinking="optional", thinking_control="level")
    assert AnthropicOptions(thinking="between_tools", effort="max").capability_errors(caps)
    assert AnthropicOptions(thinking="between_tools", effort="high").capability_errors(caps) == []
