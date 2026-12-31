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
    ),
    "gemini-4-neon": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high", "xhigh"],
        max_output_tokens=65536,
    ),
    "gemini-4-carbon": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["low", "medium", "high"],
        max_output_tokens=65536,
    ),
    "gemini-helium": ModelCapabilities(
        thinking="required",
        thinking_control="level",
        thinking_levels=["minimal", "low", "medium", "high", "xhigh"],
        max_output_tokens=65536,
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
}


def effective_capabilities(stored: dict[str, Any] | None, model_id: str) -> ModelCapabilities:
    """A model's saved capabilities; when they were saved blank, the known ones for its id, if any."""
    caps = ModelCapabilities.model_validate(stored or {})
    return known_capabilities(model_id) if caps == ModelCapabilities() else caps


def known_capabilities(model_id: str) -> ModelCapabilities:
    """Capabilities for a provider model id such as ``gemini-2.5-pro`` or ``publishers/google/models/…``."""
    return KNOWN_CAPABILITIES.get(model_id.rsplit("/", 1)[-1], ModelCapabilities())
