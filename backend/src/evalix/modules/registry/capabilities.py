"""What a model supports. Inference configs are validated against this."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class ModelCapabilities(BaseModel):
    thinking: Literal["none", "optional", "required"] = Field(
        "none", description="none: no reasoning mode · optional: can be toggled · required: always on"
    )
    thinking_control: Literal["budget", "level"] | None = Field(
        None, description="How reasoning is controlled: a token budget (Gemini 2.5) or a level (Gemini 3)"
    )
    thinking_budget_range: tuple[int, int] | None = Field(None, description="Allowed positive budgets")
    thinking_levels: list[str] | None = None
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
}


def known_capabilities(model_id: str) -> ModelCapabilities:
    """Capabilities for a provider model id such as ``gemini-2.5-pro`` or ``publishers/google/models/…``."""
    return KNOWN_CAPABILITIES.get(model_id.rsplit("/", 1)[-1], ModelCapabilities())
