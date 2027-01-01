"""OpenAI-compatible Chat Completions adapter.

Covers the GPU pathway (vLLM / SGLang servers expose this API) and any OpenAI-style provider.
"""

from __future__ import annotations

import json
import time
from typing import Any, Literal
from urllib.parse import quote

import httpx
from pydantic import Field

from evalix.modules.inference.adapters import dialects
from evalix.modules.inference.adapters.base import (
    InferenceAdapter,
    ProviderOptions,
    classify_http_error,
    parse_retry_after,
)
from evalix.modules.inference.media import b64, data_url, parts
from evalix.modules.inference.types import (
    ErrorCode,
    FinishReason,
    InferenceError,
    InferenceRequest,
    InferenceResponse,
    KindRequest,
    KindResponse,
    Usage,
)
from evalix.modules.registry.capabilities import ModelCapabilities

_AUDIO_FORMAT = {
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/wave": "wav",
    "audio/mpeg": "mp3",
    "audio/mp3": "mp3",
}


def _part(mime: str, data: bytes) -> dict[str, Any]:
    """One attachment as a content part: image_url, input_audio (wav/mp3) or video_url."""
    if mime.startswith("audio/"):
        if mime not in _AUDIO_FORMAT:
            raise InferenceError(
                ErrorCode.INVALID_REQUEST, f"audio must be wav or mp3 for this API, not {mime}"
            )
        return {"type": "input_audio", "input_audio": {"data": b64(data), "format": _AUDIO_FORMAT[mime]}}
    if mime.startswith("video/"):
        return {"type": "video_url", "video_url": {"url": data_url(mime, data)}}
    return {"type": "image_url", "image_url": {"url": data_url(mime, data)}}


def _message(m: dict[str, Any], media: dict[str, bytes]) -> dict[str, Any]:
    images = parts(m, media)
    if not images:
        return {"role": m["role"], "content": m["content"]}
    content: list[dict[str, Any]] = [_part(mime, data) for mime, _, data in images]
    if m["content"]:
        content.append({"type": "text", "text": m["content"]})
    return {"role": m["role"], "content": content}


class OpenAICompatibleOptions(ProviderOptions):
    """``provider_options.openai_compatible`` — OpenAI-style / vLLM / SGLang settings."""

    reasoning_effort: Literal["none", "minimal", "low", "medium", "high", "xhigh", "max"] | None = Field(
        None, description="Values differ by model, e.g. GPT-6.x: none to max · DeepSeek: low, high, max"
    )
    thinking: Literal["enabled", "disabled"] | None = Field(
        None,
        description="Thinking on or off, sent the way the API expects: thinking: {type} (DeepSeek, "
        "Z.ai, Moonshot), enable_thinking (Alibaba, vLLM templates), reasoning.enabled (OpenRouter)",
    )
    thinking_budget: int | None = Field(
        None,
        ge=1,
        description="Thinking token cap: thinking_budget (Alibaba), reasoning.max_tokens (OpenRouter)",
    )
    preserve_thinking: bool | None = Field(
        None,
        description="Keep earlier turns' reasoning as input: preserve_thinking (Alibaba), "
        "thinking.clear_thinking false (Z.ai), thinking.keep all (Moonshot)",
    )
    presence_penalty: float | None = Field(None, ge=-2, le=2)
    frequency_penalty: float | None = Field(None, ge=-2, le=2)
    min_p: float | None = Field(None, ge=0, le=1, description="vLLM sampling extension")
    repetition_penalty: float | None = Field(None, gt=0, description="vLLM sampling extension")
    chat_template_kwargs: dict[str, Any] | None = Field(
        None, description='vLLM chat template args, e.g. {"enable_thinking": false} for Qwen3'
    )
    stream: bool | None = Field(
        None, description="Stream the answer; some models (e.g. Qwen Omni) only answer when streamed"
    )
    extra_body: dict[str, Any] | None = Field(
        None, description="Other request fields, sent as-is (e.g. a provider-only control)"
    )

    def capability_errors(self, caps: ModelCapabilities) -> list[str]:
        errors: list[str] = []
        if caps.thinking == "none" and (self.reasoning_effort or self.thinking == "enabled"):
            errors.append("this model has no reasoning mode; remove reasoning_effort")
        if caps.thinking == "required" and (self.reasoning_effort == "none" or self.thinking == "disabled"):
            errors.append("reasoning cannot be turned off on this model")
        if caps.thinking == "none" and self.thinking_budget:
            errors.append("this model has no reasoning mode; remove thinking_budget")
        effort = self.reasoning_effort
        if caps.thinking_levels and effort and effort not in caps.thinking_levels:
            errors.append(f"reasoning_effort must be one of {caps.thinking_levels}")
        return errors


_FINISH = {
    "stop": FinishReason.STOP,
    "length": FinishReason.LENGTH,
    "content_filter": FinishReason.CONTENT_FILTER,
}


class OpenAICompatibleAdapter(InferenceAdapter):
    name = "openai_compatible"
    requires_api_key = False  # self-hosted vLLM often has no key
    options_model = OpenAICompatibleOptions

    @property
    def token_param(self) -> str:
        """vLLM and most OpenAI-style servers take max_tokens; OpenAI's newer models only take
        max_completion_tokens (set ``settings.max_tokens_param`` on the deployment)."""
        return str(self.deployment.settings.get("max_tokens_param") or "max_tokens")

    kinds = ("transcription", "speech", "image", "embedding", "rerank")

    def url(self, path: str = "chat/completions") -> str:
        if not self.deployment.endpoint_url:
            raise InferenceError(ErrorCode.CONFIG_ERROR, f"{self.name} deployment needs endpoint_url")
        return f"{self.deployment.endpoint_url.rstrip('/')}/{path}"

    def headers(self) -> dict[str, str]:
        h = {"content-type": "application/json"}
        if self.api_key:
            h["authorization"] = f"Bearer {self.api_key}"
        org = self.deployment.settings.get("organization")
        if org:
            h["openai-organization"] = str(org)
        return h

    def build_payload(self, request: InferenceRequest) -> dict[str, Any]:
        p = request.params
        payload: dict[str, Any] = {
            "model": self.deployment.provider_model_id,
            "messages": [_message(m, request.media) for m in request.messages],
            self.token_param: p.get("max_output_tokens", 1024),
        }
        for key in ("temperature", "top_p", "seed"):
            if p.get(key) is not None:
                payload[key] = p[key]
        if p.get("top_k") is not None:
            payload["top_k"] = p["top_k"]  # vLLM extension
        if p.get("stop_sequences"):
            payload["stop"] = p["stop_sequences"]
        opts = {k: v for k, v in request.options.items() if k != "stream"}
        dialects.apply(dialects.dialect(self.deployment), payload, opts)
        return payload

    async def _stream(self, request: InferenceRequest) -> InferenceResponse:
        """Server-sent events: join the content deltas; usage comes in the last chunk."""
        payload = self.build_payload(request) | {"stream": True, "stream_options": {"include_usage": True}}
        text: list[str] = []
        finish, usage, model, rid = "stop", {}, None, None
        started = time.perf_counter()
        try:
            async with self.http.stream("POST", self.url(), json=payload, headers=self.headers()) as resp:
                if resp.status_code != 200:
                    await resp.aread()
                    raise http_error(resp)
                async for line in resp.aiter_lines():
                    if not line.startswith("data:") or line[5:].strip() == "[DONE]":
                        continue
                    chunk = json.loads(line[5:])
                    model, rid = chunk.get("model") or model, chunk.get("id") or rid
                    usage = chunk.get("usage") or usage
                    for choice in chunk.get("choices") or []:
                        text.append((choice.get("delta") or {}).get("content") or "")
                        finish = choice.get("finish_reason") or finish
        except httpx.TimeoutException as exc:
            raise InferenceError(ErrorCode.TIMEOUT, f"Request timed out: {exc}") from exc
        except httpx.TransportError as exc:
            raise InferenceError(ErrorCode.NETWORK_ERROR, f"{type(exc).__name__}: {exc}") from exc
        details = usage.get("completion_tokens_details") or {}
        return InferenceResponse(
            text="".join(text),
            finish_reason=_FINISH.get(finish, FinishReason.OTHER),
            usage=Usage(
                input_tokens=usage.get("prompt_tokens"),
                output_tokens=usage.get("completion_tokens"),
                reasoning_tokens=details.get("reasoning_tokens"),
            ),
            latency_ms=int((time.perf_counter() - started) * 1000),
            provider_request_id=rid,
            model_version=model,
        )

    async def generate(self, request: InferenceRequest) -> InferenceResponse:
        if request.options.get("stream"):
            return await self._stream(request)
        url, headers = self.url(), self.headers()
        started = time.perf_counter()
        try:
            resp = await self.http.post(url, json=self.build_payload(request), headers=headers)
        except httpx.TimeoutException as exc:
            raise InferenceError(ErrorCode.TIMEOUT, f"Request timed out: {exc}") from exc
        except httpx.TransportError as exc:
            raise InferenceError(ErrorCode.NETWORK_ERROR, f"{type(exc).__name__}: {exc}") from exc
        latency_ms = int((time.perf_counter() - started) * 1000)
        if resp.status_code != 200:
            raise http_error(resp)
        body = resp.json()
        choices = body.get("choices") or []
        if not choices:
            raise InferenceError(ErrorCode.EMPTY_RESPONSE, "No choices returned", raw=body)
        choice = choices[0]
        usage = body.get("usage") or {}
        details = usage.get("completion_tokens_details") or {}
        return InferenceResponse(
            text=(choice.get("message") or {}).get("content") or "",
            finish_reason=_FINISH.get(choice.get("finish_reason") or "stop", FinishReason.OTHER),
            usage=Usage(
                input_tokens=usage.get("prompt_tokens"),
                output_tokens=usage.get("completion_tokens"),
                reasoning_tokens=details.get("reasoning_tokens"),
            ),
            latency_ms=latency_ms,
            provider_request_id=body.get("id"),
            model_version=body.get("model"),
            raw=body,
        )

    async def run_kind(self, request: KindRequest) -> KindResponse:
        from evalix.modules.inference.adapters import openai_kinds

        return await openai_kinds.run(self, request)


def http_error(resp: httpx.Response) -> InferenceError:
    try:
        err = resp.json().get("error")
        msg = (err.get("message") if isinstance(err, dict) else err) or resp.text[:500]
    except (ValueError, AttributeError):
        msg = resp.text[:500]
    return classify_http_error(resp.status_code, str(msg), parse_retry_after(resp.headers.get("retry-after")))


class AzureOpenAIAdapter(OpenAICompatibleAdapter):
    """Azure OpenAI: the deployment name is in the URL, the key goes in the api-key header.

    ``endpoint_url`` is the resource endpoint (https://<resource>.openai.azure.com),
    ``provider_model_id`` the Azure deployment name, ``settings.api_version`` the API version.
    """

    options_key = "openai_compatible"

    name = "azure_openai"
    requires_api_key = True

    @property
    def token_param(self) -> str:
        return str(self.deployment.settings.get("max_tokens_param") or "max_completion_tokens")

    kinds = ("transcription", "speech", "image", "embedding")

    def url(self, path: str = "chat/completions") -> str:
        if not self.deployment.endpoint_url:
            raise InferenceError(ErrorCode.CONFIG_ERROR, "Azure deployment needs the resource endpoint")
        version = self.deployment.settings.get("api_version") or AZURE_DEFAULT_API_VERSION
        base = self.deployment.endpoint_url.rstrip("/")
        name = quote(self.deployment.provider_model_id, safe="")
        return f"{base}/openai/deployments/{name}/{path}?api-version={quote(str(version))}"

    def headers(self) -> dict[str, str]:
        return {"content-type": "application/json", "api-key": self.api_key or ""}

    def build_payload(self, request: InferenceRequest) -> dict[str, Any]:
        payload = super().build_payload(request)
        payload.pop("model", None)  # the deployment in the URL decides the model
        return payload


AZURE_DEFAULT_API_VERSION = "2024-10-21"
