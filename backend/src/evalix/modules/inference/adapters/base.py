from __future__ import annotations

import time
from abc import ABC, abstractmethod
from typing import Any, ClassVar

import httpx
from pydantic import BaseModel, ConfigDict

from evalix.modules.inference.types import (
    DeploymentSpec,
    ErrorCode,
    InferenceError,
    InferenceRequest,
    InferenceResponse,
    KindRequest,
    KindResponse,
)
from evalix.modules.registry.capabilities import ModelCapabilities


class ProviderOptions(BaseModel):
    """Provider-specific settings of an inference config (the ``provider_options.<adapter>`` block).

    Subclasses declare their fields (extra keys are rejected) and check them against the
    model's capabilities, e.g. "thinking cannot be disabled on this model".
    """

    model_config = ConfigDict(extra="forbid")

    def capability_errors(self, caps: ModelCapabilities) -> list[str]:
        return []


class NoOptions(ProviderOptions):
    """Adapter without provider-specific options."""


class InferenceAdapter(ABC):
    """Translates the standard InferenceRequest into one provider's wire format and back."""

    name: ClassVar[str]
    requires_api_key: ClassVar[bool] = True
    options_model: ClassVar[type[ProviderOptions]] = NoOptions
    # provider_options block this adapter reads when it has none of its own (Vertex reads `gemini`)
    options_key: ClassVar[str | None] = None

    @classmethod
    def option_keys(cls) -> tuple[str, ...]:
        return (cls.name, cls.options_key) if cls.options_key else (cls.name,)

    @classmethod
    def options_from(cls, provider_options: dict[str, Any] | None) -> dict[str, Any]:
        """This adapter's settings from a config's provider_options."""
        po = provider_options or {}
        return next((po[k] or {} for k in cls.option_keys() if k in po), {})

    def __init__(self, deployment: DeploymentSpec, *, api_key: str | None, http: httpx.AsyncClient) -> None:
        if self.requires_api_key and not api_key:
            raise InferenceError(
                ErrorCode.CONFIG_ERROR,
                f"Missing credential: set env var {deployment.credential_ref or '<credential_ref>'}",
            )
        self.deployment = deployment
        self.api_key = api_key
        self.http = http

    # model kinds besides chat this adapter can call (see run_kind)
    kinds: ClassVar[tuple[str, ...]] = ()

    @abstractmethod
    async def generate(self, request: InferenceRequest) -> InferenceResponse: ...

    async def run_kind(self, request: KindRequest) -> KindResponse:
        """Call a speech, image, embedding, … model. Adapters that serve kinds override it."""
        raise InferenceError(ErrorCode.CONFIG_ERROR, f"{self.name} can't call {request.kind} models yet")

    async def post(self, url: str, headers: dict[str, str], **kw: Any) -> tuple[httpx.Response, int]:
        """POST with the shared timeout and network error handling; returns the response and ms."""
        started = time.perf_counter()
        try:
            resp = await self.http.post(url, headers=headers, **kw)
        except httpx.TimeoutException as exc:
            raise InferenceError(ErrorCode.TIMEOUT, f"Request timed out: {exc}") from exc
        except httpx.TransportError as exc:
            raise InferenceError(ErrorCode.NETWORK_ERROR, f"{type(exc).__name__}: {exc}") from exc
        return resp, int((time.perf_counter() - started) * 1000)


def classify_http_error(status: int, message: str, retry_after: float | None = None) -> InferenceError:
    lowered = message.lower()
    if status == 429:
        return InferenceError(ErrorCode.RATE_LIMITED, message, status_code=status, retry_after=retry_after)
    if status in (401, 403):
        return InferenceError(ErrorCode.AUTH_FAILED, message, status_code=status)
    if status == 404:
        return InferenceError(ErrorCode.MODEL_NOT_FOUND, message, status_code=status)
    if status in (400, 413, 422):
        if "api key" in lowered or "api_key" in lowered:
            return InferenceError(ErrorCode.AUTH_FAILED, message, status_code=status)
        if "context" in lowered or "too long" in lowered or ("token" in lowered and "exceed" in lowered):
            return InferenceError(ErrorCode.CONTEXT_LENGTH_EXCEEDED, message, status_code=status)
        return InferenceError(ErrorCode.INVALID_REQUEST, message, status_code=status)
    if status == 408:
        return InferenceError(ErrorCode.TIMEOUT, message, status_code=status)
    if status >= 500:
        return InferenceError(
            ErrorCode.PROVIDER_UNAVAILABLE, message, status_code=status, retry_after=retry_after
        )
    return InferenceError(ErrorCode.UNKNOWN, message, status_code=status)


def parse_retry_after(value: str | None) -> float | None:
    if not value:
        return None
    try:
        return max(float(value.rstrip("s")), 0.0)
    except ValueError:
        return None
