"""What a model supports. Inference configs are validated against this."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class ModelCapabilities(BaseModel):
    thinking: Literal["none", "optional", "required"] = Field(
        "none", description="none: no reasoning mode · optional: can be toggled · required: always on"
    )
    thinking_control: Literal["budget", "level"] | None = Field(
        None,
        description="How reasoning is controlled: a token budget (Gemini 2.5) or a named level "
        "(Gemini 3+ thinking level, Claude and OpenAI effort)",
    )
    thinking_budget_range: tuple[int, int] | None = Field(None, description="Allowed positive budgets")
    thinking_levels: list[str] | None = Field(None, description="Levels or effort values the model accepts")
    max_output_tokens: int | None = None
    supports_temperature: bool = True
    supports_seed: bool = True
    vision: bool | None = Field(None, description="Accepts images. Unset: not known, runs are allowed")

    model_config = {"extra": "forbid"}


# Published limits of models we can recognise by id, used when one is added. Others start blank.
KNOWN_CAPABILITIES: dict[str, ModelCapabilities] = {
    "gemini-2.5-pro": ModelCapabilities(
        thinking="required",
        thinking_control="budget",
        thinking_budget_range=(128, 32768),
        max_output_tokens=65536,
        vision=True,
    ),
    "gemini-2.5-flash": ModelCapabilities(
        thinking="optional",
        thinking_control="budget",
        thinking_budget_range=(1, 24576),
        max_output_tokens=65536,
        vision=True,
    ),
    "gemini-2.5-flash-lite": ModelCapabilities(
        thinking="optional",
        thinking_control="budget",
        thinking_budget_range=(512, 24576),
        max_output_tokens=65536,
        vision=True,
    ),
    # Claude 5: effort replaces the thinking budget; temperature is fixed (Anthropic docs, Dec 2026).
    "claude-fable-5-2": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high", "xhigh", "max"],
        max_output_tokens=128000,
        supports_temperature=False,
        supports_seed=False,
        vision=True,
    ),
    "claude-opus-5-6": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high", "xhigh", "max"],
        max_output_tokens=128000,
        supports_temperature=False,
        supports_seed=False,
        vision=True,
    ),
    "claude-sonnet-5-6": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high", "xhigh", "max"],
        max_output_tokens=128000,
        supports_temperature=False,
        supports_seed=False,
        vision=True,
    ),
    "claude-haiku-5-5": ModelCapabilities(
        thinking="optional",
        thinking_control="level",
        thinking_levels=["low", "medium", "high", "xhigh", "max"],
        max_output_tokens=128000,
        supports_temperature=False,
        supports_seed=False,
        vision=True,
    ),
    # Gemini 3+: thinking_level, with no level that turns thinking off (AI Studio docs, Dec 2026).
    "gemini-3.8-flash": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high"],
        max_output_tokens=65536,
        supports_temperature=False,
    ),
    "gemini-4-neon": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high", "xhigh"],
        max_output_tokens=65536,
        supports_temperature=False,
    ),
    "gemini-4-carbon": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high"],
        max_output_tokens=65536,
        supports_temperature=False,
    ),
    "gemini-helium": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["minimal", "low", "medium", "high", "xhigh"],
        max_output_tokens=65536,
        supports_temperature=False,
    ),
    # OpenAI model pages (Dec 2026). Astra always reasons; max is Responses-only, so not listed.
    "gpt-6.3-astra": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high", "xhigh"],
        max_output_tokens=128000,
        supports_temperature=False,
    ),
    "gpt-6.1-terra": ModelCapabilities(
        thinking="optional",
        thinking_control="level",
        thinking_levels=["none", "low", "medium", "high", "xhigh", "max"],
        max_output_tokens=128000,
    ),
    "gpt-6-luna": ModelCapabilities(
        thinking="optional",
        thinking_control="level",
        thinking_levels=["none", "low", "medium", "high", "xhigh", "max"],
        max_output_tokens=128000,
    ),
    # DeepSeek API docs (Dec 2026): thinking on by default, 384K output.
    "deepseek-flash": ModelCapabilities(
        thinking="optional",
        thinking_control="level",
        thinking_levels=["low", "high", "max"],
        max_output_tokens=393216,
    ),
    "deepseek-v4-pro": ModelCapabilities(
        thinking="optional",
        thinking_control="level",
        thinking_levels=["low", "high", "max"],
        max_output_tokens=393216,
    ),
    # Added with the second batch of samples; each value is sourced in that model's sample file.
    "gpt-6.2-sol": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high", "xhigh"],
        max_output_tokens=128000,
        supports_temperature=False,
        vision=True,
    ),
    "gpt-5.4-mini": ModelCapabilities(
        thinking="optional",
        thinking_control="level",
        thinking_levels=["none", "low", "medium", "high", "xhigh"],
        max_output_tokens=128000,
        vision=True,
    ),
    "gemini-3.5-flash-lite": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["minimal", "low", "medium", "high"],
        max_output_tokens=65536,
        supports_temperature=False,
        vision=True,
    ),
    "claude-haiku-4-5-20251001": ModelCapabilities(
        thinking="optional",
        thinking_control="budget",
        max_output_tokens=64000,
        supports_seed=False,
        vision=True,
    ),
    "qwen4-max": ModelCapabilities(
        thinking="optional",
        thinking_control="level",
        thinking_levels=["none", "low", "high", "xhigh"],
        max_output_tokens=262144,
        vision=True,
    ),
    "qwen3.8-flash": ModelCapabilities(
        thinking="optional",
        thinking_control="level",
        thinking_levels=["none", "low", "medium", "xhigh"],
        vision=True,
    ),
    "kimi-k3.1-pro": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "high", "max"],
        max_output_tokens=1048576,
        supports_temperature=False,
        supports_seed=False,
        vision=True,
    ),
    "kimi-k3.2-flash": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high", "xhigh", "max"],
        max_output_tokens=1048576,
        supports_temperature=False,
        supports_seed=False,
        vision=True,
    ),
    "glm-5.4": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "high", "max"],
        max_output_tokens=131072,
        supports_seed=False,
        vision=True,
    ),
    "glm-5.3-flash": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "high", "max"],
        max_output_tokens=131072,
        supports_seed=False,
        vision=True,
    ),
    "minimax-m4": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high", "xhigh", "max"],
        supports_temperature=False,
        supports_seed=False,
        vision=True,
    ),
    "minimax-m3.1-flash": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high", "xhigh", "max"],
        supports_temperature=False,
        supports_seed=False,
        vision=True,
    ),
    "grok-4.7": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high", "xhigh"],
        vision=True,
    ),
    "grok-4.3": ModelCapabilities(
        thinking="optional",
        thinking_control="level",
        thinking_levels=["none", "low", "medium"],
        vision=True,
    ),
    "mistral-large-4-0": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high"],
        vision=True,
    ),
    "mistral-small-2603": ModelCapabilities(
        thinking="optional",
        thinking_control="level",
        thinking_levels=["none", "high"],
        vision=True,
    ),
    "command-a-plus-05-2026": ModelCapabilities(
        thinking="optional",
        thinking_control="level",
        thinking_levels=["none", "high"],
        max_output_tokens=64000,
        vision=True,
    ),
    "command-r7b-12-2024": ModelCapabilities(
        thinking="none",
        max_output_tokens=4000,
        vision=False,
    ),
    "gpt-oss-120b": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high"],
        vision=False,
    ),
    "qwen3.8-27b": ModelCapabilities(
        thinking="optional",
        thinking_control="level",
        thinking_levels=["low", "medium", "xhigh"],
        vision=True,
    ),
    "gemma-4-31b-it": ModelCapabilities(
        thinking="optional",
        vision=True,
    ),
    "nemotron-3.5-lightning-30b-a3b": ModelCapabilities(
        thinking="optional",
        max_output_tokens=32768,
        vision=False,
    ),
    "llama-3.1-8b-instruct": ModelCapabilities(
        thinking="none",
        vision=False,
    ),
    "amazon.nova-2-lite-v1-0": ModelCapabilities(
        thinking="optional",
        supports_seed=False,
        vision=True,
    ),
    "amazon.nova-pro-v1-0": ModelCapabilities(
        thinking="none",
        supports_seed=False,
        vision=True,
    ),
    "meta.llama4-maverick-17b-instruct-v1-0": ModelCapabilities(
        thinking="none",
        supports_seed=False,
        vision=True,
    ),
    "mistral.mistral-large-3-675b-instruct": ModelCapabilities(
        thinking="none",
        supports_seed=False,
        vision=True,
    ),
    # Third batch of samples; each value is sourced in that model's sample file.
    "gpt-6.1-sol": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high", "xhigh"],
        max_output_tokens=128000,
        supports_temperature=False,
        vision=True,
    ),
    "gpt-6.2-astra": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high", "xhigh"],
        max_output_tokens=128000,
        supports_temperature=False,
        vision=True,
    ),
    "claude-opus-5-5": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high", "xhigh", "max"],
        max_output_tokens=128000,
        supports_temperature=False,
        supports_seed=False,
        vision=True,
    ),
    "claude-sonnet-5-5": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high", "xhigh", "max"],
        max_output_tokens=128000,
        supports_temperature=False,
        supports_seed=False,
        vision=True,
    ),
    "gemini-4-hydrogen": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high", "xhigh"],
        max_output_tokens=65536,
        supports_temperature=False,
        vision=True,
    ),
    "gemini-3.6-flash": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["minimal", "low", "medium", "high"],
        max_output_tokens=65536,
        supports_temperature=False,
        vision=True,
    ),
    "grok-4.6": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high", "xhigh"],
        vision=True,
    ),
    "gpt-oss-20b": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high"],
        vision=False,
    ),
    "qwen3-14b": ModelCapabilities(
        thinking="optional",
        vision=False,
    ),
    "deepseek-v3.2": ModelCapabilities(
        thinking="optional",
        vision=False,
    ),
    "nemotron-3-super-120b-a12b": ModelCapabilities(
        thinking="optional",
        vision=False,
    ),
    "amazon.ergo-1.0": ModelCapabilities(
        thinking="required",
        max_output_tokens=131072,
        supports_temperature=False,
        supports_seed=False,
        vision=False,
    ),
    "deepseek.v3.2": ModelCapabilities(
        thinking="none",
        supports_seed=False,
        vision=False,
    ),
    "hy4": ModelCapabilities(
        thinking="optional",
        thinking_control="level",
        thinking_levels=["high"],
        max_output_tokens=65536,
        vision=True,
    ),
    "hy4-flash": ModelCapabilities(
        thinking="optional",
        thinking_control="level",
        thinking_levels=["high"],
        max_output_tokens=65536,
        vision=True,
    ),
    "dola-seed-2-1-turbo-260628": ModelCapabilities(
        thinking="optional",
        thinking_control="level",
        thinking_levels=["none", "low", "high", "max"],
        supports_seed=False,
        vision=True,
    ),
    "ernie-5.5-flash-preview": ModelCapabilities(
        thinking="required",
        vision=False,
    ),
    "glm-5.3": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "high", "max"],
        max_output_tokens=131072,
        supports_seed=False,
        vision=False,
    ),
    "mistral-5-flash": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "high", "max"],
        vision=True,
    ),
    "qwen4-35b-a3b": ModelCapabilities(
        thinking="optional",
        thinking_control="level",
        thinking_levels=["none", "low", "high", "xhigh"],
        vision=True,
    ),
}


def effective_capabilities(stored: dict[str, Any] | None, model_id: str) -> ModelCapabilities:
    """A model's saved capabilities; when they were saved blank, the known ones for its id, if any."""
    caps = ModelCapabilities.model_validate(stored or {})
    return known_capabilities(model_id) if caps == ModelCapabilities() else caps


def known_capabilities(model_id: str) -> ModelCapabilities:
    """Capabilities for a provider model id such as ``gemini-2.5-pro`` or ``publishers/google/models/…``."""
    return KNOWN_CAPABILITIES.get(model_id.rsplit("/", 1)[-1], ModelCapabilities())
