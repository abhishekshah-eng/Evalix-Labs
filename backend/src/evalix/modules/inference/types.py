"""Provider-neutral inference contract shared by every adapter (API and GPU pathways)."""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any


class ErrorCode(StrEnum):
    RATE_LIMITED = "RATE_LIMITED"
    QUOTA_EXHAUSTED = "QUOTA_EXHAUSTED"
    AUTH_FAILED = "AUTH_FAILED"
    MODEL_NOT_FOUND = "MODEL_NOT_FOUND"
    INVALID_REQUEST = "INVALID_REQUEST"
    CONTEXT_LENGTH_EXCEEDED = "CONTEXT_LENGTH_EXCEEDED"
    PROVIDER_UNAVAILABLE = "PROVIDER_UNAVAILABLE"
    TIMEOUT = "TIMEOUT"
    NETWORK_ERROR = "NETWORK_ERROR"
    EMPTY_RESPONSE = "EMPTY_RESPONSE"
    PROMPT_RENDER_FAILED = "PROMPT_RENDER_FAILED"
    CONFIG_ERROR = "CONFIG_ERROR"
    UNKNOWN = "UNKNOWN"


# Worth retrying the same request later.
RETRYABLE_CODES = frozenset(
    {ErrorCode.RATE_LIMITED, ErrorCode.PROVIDER_UNAVAILABLE, ErrorCode.TIMEOUT, ErrorCode.NETWORK_ERROR}
)
# Every remaining job of the run would fail the same way → pause the run instead of burning jobs.
RUN_FATAL_CODES = frozenset(
    {ErrorCode.AUTH_FAILED, ErrorCode.QUOTA_EXHAUSTED, ErrorCode.MODEL_NOT_FOUND, ErrorCode.CONFIG_ERROR}
)


class InferenceError(Exception):
    def __init__(
        self,
        code: ErrorCode,
        message: str,
        *,
        status_code: int | None = None,
        retry_after: float | None = None,
        raw: Any = None,
    ) -> None:
        super().__init__(f"{code}: {message}")
        self.code = code
        self.message = message
        self.status_code = status_code
        self.retry_after = retry_after
        self.raw = raw

    @property
    def retryable(self) -> bool:
        return self.code in RETRYABLE_CODES

    @property
    def run_fatal(self) -> bool:
        return self.code in RUN_FATAL_CODES


class FinishReason(StrEnum):
    STOP = "stop"
    LENGTH = "length"
    CONTENT_FILTER = "content_filter"
    OTHER = "other"


@dataclass(slots=True)
class InferenceRequest:
    # [{"role": "system"|"user"|"assistant", "content": "...", "attachments"?: [{sha256, mime, asset_id}]}]
    messages: list[dict[str, Any]]
    params: dict[str, Any]  # common generation settings (temperature, max_output_tokens, ...)
    options: dict[str, Any] = field(default_factory=dict)  # this adapter's provider_options block
    trace_id: str | None = None
    media: dict[str, bytes] = field(default_factory=dict, repr=False)  # attachment bytes by sha256


@dataclass(slots=True)
class Usage:
    input_tokens: int | None = None
    output_tokens: int | None = None
    reasoning_tokens: int | None = None


@dataclass(slots=True)
class InferenceResponse:
    text: str
    finish_reason: FinishReason
    usage: Usage = field(default_factory=Usage)
    latency_ms: int = 0
    provider_request_id: str | None = None
    model_version: str | None = None
    raw: dict[str, Any] | None = None


@dataclass(frozen=True, slots=True)
class DeploymentSpec:
    """Plain snapshot of a Deployment row, safe to cache across sessions."""

    id: str
    adapter: str
    provider_model_id: str
    endpoint_url: str | None
    credential_ref: str | None
    rate_limit_rpm: int | None
    max_concurrency: int
    settings: dict[str, Any]


@dataclass(slots=True)
class KindRequest:
    """One call to a model that isn't chat: speech, images, embeddings, reranking, …"""

    kind: str  # transcription | speech | image | video | embedding | rerank
    settings: dict[str, Any]  # the config's block for this kind
    text: str | None = None  # prompt (image, video), text to speak (speech), query (rerank)
    texts: list[str] = field(default_factory=list)  # inputs to embed, documents to rerank
    audio: tuple[bytes, str] | None = None  # (bytes, mime) to transcribe
    options: dict[str, Any] = field(default_factory=dict)  # this adapter's provider_options block


@dataclass(slots=True)
class KindResponse:
    kind: str
    text: str | None = None  # transcript
    media: list[tuple[bytes, str]] = field(default_factory=list)  # (bytes, mime): audio, images
    vectors: list[list[float]] = field(default_factory=list)
    ranking: list[tuple[int, float]] = field(default_factory=list)  # (document index, score), best first
    latency_ms: int = 0
    model_version: str | None = None
    raw: dict[str, Any] | None = field(default=None, repr=False)
