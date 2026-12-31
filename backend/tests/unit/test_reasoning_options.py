"""Effort and thinking options for Claude, OpenAI-style and Gemini models."""

from __future__ import annotations

import httpx
import pytest
from pydantic import ValidationError

from evalix.modules.inference.adapters.anthropic import AnthropicOptions, build_payload
from evalix.modules.inference.adapters.gemini import GeminiOptions
from evalix.modules.inference.adapters.openai_compatible import (
    OpenAICompatibleAdapter,
    OpenAICompatibleOptions,
)
from evalix.modules.inference.types import DeploymentSpec, InferenceRequest
from evalix.modules.registry.capabilities import KNOWN_CAPABILITIES, ModelCapabilities

MSG = [{"role": "user", "content": "2+2?"}]


def req(**options: object) -> InferenceRequest:
    return InferenceRequest(messages=MSG, params={"max_output_tokens": 64}, options=options)


def test_claude_effort_and_adaptive_thinking_payload() -> None:
    p = build_payload("claude-opus-5-6", req(effort="high", thinking="adaptive"))
    assert p["output_config"] == {"effort": "high"}
    assert p["thinking"] == {"type": "adaptive"}
    assert "temperature" not in p


def test_claude_budget_and_thinking_mode_are_exclusive() -> None:
    with pytest.raises(ValidationError):
        AnthropicOptions(thinking="adaptive", thinking_budget=2048)


def test_claude_5_rejects_budget_and_unknown_effort() -> None:
    caps = KNOWN_CAPABILITIES["claude-opus-5-6"]
    assert AnthropicOptions(thinking_budget=2048).capability_errors(caps)
    assert AnthropicOptions(thinking="disabled").capability_errors(caps)
    assert AnthropicOptions(effort="max").capability_errors(caps) == []
    haiku = KNOWN_CAPABILITIES["claude-haiku-5-5"]
    assert AnthropicOptions(thinking="disabled", effort="high").capability_errors(haiku) == []


def test_deepseek_thinking_toggle_is_an_object() -> None:
    a = OpenAICompatibleAdapter(
        DeploymentSpec("d", "openai_compatible", "deepseek-flash", "http://x", None, None, 1, {}),
        api_key="k",
        http=httpx.AsyncClient(),
    )
    body = a.build_payload(req(thinking="disabled"))
    assert body["thinking"] == {"type": "disabled"}
    assert a.build_payload(req(reasoning_effort="max"))["reasoning_effort"] == "max"


def test_effort_values_follow_the_model() -> None:
    astra = KNOWN_CAPABILITIES["gpt-6.3-astra"]
    assert OpenAICompatibleOptions(reasoning_effort="none").capability_errors(astra)
    assert OpenAICompatibleOptions(reasoning_effort="xhigh").capability_errors(astra) == []
    deepseek = KNOWN_CAPABILITIES["deepseek-v4-pro"]
    assert OpenAICompatibleOptions(reasoning_effort="medium").capability_errors(deepseek)
    assert OpenAICompatibleOptions(thinking="disabled").capability_errors(deepseek) == []


def test_gemini_xhigh_only_where_listed() -> None:
    assert GeminiOptions(thinking_level="xhigh").capability_errors(KNOWN_CAPABILITIES["gemini-4-neon"]) == []
    assert GeminiOptions(thinking_level="xhigh").capability_errors(KNOWN_CAPABILITIES["gemini-4-carbon"])
    assert (
        GeminiOptions(thinking_level="xhigh").capability_errors(
            ModelCapabilities(thinking="required", thinking_control="level")
        )
        == []
    )


def test_blank_saved_capabilities_fall_back_to_known() -> None:
    from evalix.modules.registry.capabilities import effective_capabilities

    blank = ModelCapabilities().model_dump()
    assert effective_capabilities(blank, "gemini-3.8-flash").thinking_control == "level"
    saved = ModelCapabilities(thinking="optional").model_dump()
    assert effective_capabilities(saved, "gemini-3.8-flash").thinking == "optional"
    assert effective_capabilities(None, "unknown-model") == ModelCapabilities()
