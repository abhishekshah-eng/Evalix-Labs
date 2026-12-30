"""Adapter registry. One adapter per provider wire protocol."""

from __future__ import annotations

from evalix.modules.inference.adapters.anthropic import AnthropicAdapter
from evalix.modules.inference.adapters.base import InferenceAdapter
from evalix.modules.inference.adapters.bedrock import BedrockAdapter
from evalix.modules.inference.adapters.gemini import GeminiAdapter
from evalix.modules.inference.adapters.openai_compatible import (
    AzureOpenAIAdapter,
    OpenAICompatibleAdapter,
)
from evalix.modules.inference.adapters.vertex import VertexAIAdapter

ADAPTERS: dict[str, type[InferenceAdapter]] = {
    GeminiAdapter.name: GeminiAdapter,
    OpenAICompatibleAdapter.name: OpenAICompatibleAdapter,
    AnthropicAdapter.name: AnthropicAdapter,
    AzureOpenAIAdapter.name: AzureOpenAIAdapter,
    VertexAIAdapter.name: VertexAIAdapter,
    BedrockAdapter.name: BedrockAdapter,
}

__all__ = ["ADAPTERS", "InferenceAdapter"]
