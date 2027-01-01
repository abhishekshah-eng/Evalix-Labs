"""Anthropic Messages API adapter (api.anthropic.com/v1/messages)."""

from __future__ import annotations

import time
from typing import Any, Literal

import httpx
from pydantic import Field, model_validator

from evalix.modules.inference.adapters.base import (
    InferenceAdapter,
    ProviderOptions,
    classify_http_error,
    parse_retry_after,
)
from evalix.modules.inference.media import b64, parts
from evalix.modules.inference.types import (
    ErrorCode,
    FinishReason,
    InferenceError,
    InferenceRequest,
    InferenceResponse,
    Usage,
)
from evalix.modules.registry.capabilities import ModelCapabilities

DEFAULT_BASE_URL = "https://api.anthropic.com"
API_VERSION = "2023-06-01"


class AnthropicOptions(ProviderOptions):
    """``provider_options.anthropic`` — Claude-specific settings."""

    effort: Literal["low", "medium", "high", "xhigh", "max"] | None = Field(
        None, description="How much work goes into the answer, thinking included (output_config.effort)"
    )
    thinking: Literal["adaptive", "disabled", "between_tools"] | None = Field(
        None,
        description="adaptive: the model decides when to think · disabled: no thinking · "
        "between_tools: no up-front thinking (Claude Sonnet 5.5 only, effort high or lower)",
    )
    thinking_budget: int | None = Field(
        None,
        ge=1024,
        description="Extended thinking token budget, below max_output_tokens. Older models only: "
        "Claude 5 and later reject it",
    )

    @model_validator(mode="after")
    def _one_thinking_mode(self) -> AnthropicOptions:
        if self.thinking_budget is not None and self.thinking is not None:
            raise ValueError("set either thinking or thinking_budget, not both")
        return self

    def capability_errors(self, caps: ModelCapabilities) -> list[str]:
        errors: list[str] = []
        if caps.thinking == "none" and (self.thinking_budget or self.thinking == "adaptive"):
            errors.append("this model has no thinking mode; remove the thinking options")
        if caps.thinking == "required" and self.thinking == "disabled":
            errors.append("thinking cannot be turned off on this model")
        if self.thinking == "between_tools" and self.effort in ("xhigh", "max"):
            errors.append("between_tools works only at effort high or lower")
        if self.thinking_budget and caps.thinking_control == "level":
            errors.append("this model is controlled by effort; it rejects thinking_budget")
        if caps.thinking_levels and self.effort and self.effort not in caps.thinking_levels:
            errors.append(f"effort must be one of {caps.thinking_levels}")
        return errors


_FINISH = {
    "end_turn": FinishReason.STOP,
    "stop_sequence": FinishReason.STOP,
    "max_tokens": FinishReason.LENGTH,
    "refusal": FinishReason.CONTENT_FILTER,
}


def _content(m: dict[str, Any], media: dict[str, bytes]) -> str | list[dict[str, Any]]:
    images = parts(m, media)
    if not images:
        return m["content"]
    blocks: list[dict[str, Any]] = [
        {"type": "image", "source": {"type": "base64", "media_type": mime, "data": b64(data)}}
        for mime, _, data in images
    ]
    if m["content"]:
        blocks.append({"type": "text", "text": m["content"]})
    return blocks


def build_payload(model: str, request: InferenceRequest) -> dict[str, Any]:
    system = [m["content"] for m in request.messages if m["role"] == "system"]
    p = request.params
    payload: dict[str, Any] = {
        "model": model,
        "max_tokens": p.get("max_output_tokens", 1024),
        "messages": [
            {
                "role": "assistant" if m["role"] == "assistant" else "user",
                "content": _content(m, request.media),
            }
            for m in request.messages
            if m["role"] != "system"
        ],
    }
    if system:
        payload["system"] = "\n\n".join(system)
    for key in ("temperature", "top_p", "top_k"):
        if p.get(key) is not None:
            payload[key] = p[key]
    if p.get("stop_sequences"):
        payload["stop_sequences"] = p["stop_sequences"]
    opts = request.options
    if opts.get("thinking_budget"):
        payload["thinking"] = {"type": "enabled", "budget_tokens": opts["thinking_budget"]}
    elif opts.get("thinking"):
        payload["thinking"] = {"type": opts["thinking"]}
    if opts.get("effort"):
        payload["output_config"] = {"effort": opts["effort"]}
    return payload


def parse_response(body: dict[str, Any], latency_ms: int) -> InferenceResponse:
    blocks = body.get("content") or []
    text = "".join(b.get("text", "") for b in blocks if b.get("type") == "text")
    usage = body.get("usage") or {}
    return InferenceResponse(
        text=text,
        finish_reason=_FINISH.get(body.get("stop_reason") or "end_turn", FinishReason.OTHER),
        usage=Usage(input_tokens=usage.get("input_tokens"), output_tokens=usage.get("output_tokens")),
        latency_ms=latency_ms,
        provider_request_id=body.get("id"),
        model_version=body.get("model"),
        raw=body,
    )


class AnthropicAdapter(InferenceAdapter):
    name = "anthropic"
    options_model = AnthropicOptions

    def headers(self) -> dict[str, str]:
        return {
            "x-api-key": self.api_key or "",
            "anthropic-version": API_VERSION,
            "content-type": "application/json",
        }

    async def generate(self, request: InferenceRequest) -> InferenceResponse:
        base = (self.deployment.endpoint_url or DEFAULT_BASE_URL).rstrip("/")
        started = time.perf_counter()
        try:
            resp = await self.http.post(
                f"{base}/v1/messages",
                json=build_payload(self.deployment.provider_model_id, request),
                headers=self.headers(),
            )
        except httpx.TimeoutException as exc:
            raise InferenceError(ErrorCode.TIMEOUT, f"Request timed out: {exc}") from exc
        except httpx.TransportError as exc:
            raise InferenceError(ErrorCode.NETWORK_ERROR, f"{type(exc).__name__}: {exc}") from exc
        latency_ms = int((time.perf_counter() - started) * 1000)
        if resp.status_code != 200:
            try:
                msg = resp.json().get("error", {}).get("message") or resp.text[:500]
            except ValueError:
                msg = resp.text[:500]
            raise classify_http_error(
                resp.status_code, msg, parse_retry_after(resp.headers.get("retry-after"))
            )
        return parse_response(resp.json(), latency_ms)
