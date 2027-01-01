"""Pure domain model of an inference config (no I/O). Shared by the YAML parser, API and sync."""

from __future__ import annotations

import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from evalix.core.hashing import checksum

KEY_SEPARATOR = "--"
VARIANT_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,60}$")
CONFIG_KEY_HELP = "<model-id>--<variant>, e.g. gemini-2.5-flash--thinking-high"


class GenerationSettings(BaseModel):
    """Settings every provider understands. Adapters translate them to their wire format."""

    model_config = ConfigDict(extra="forbid")

    temperature: float | None = Field(None, ge=0, le=2, description="0 = greedy; higher = more varied")
    top_p: float | None = Field(
        None, ge=0, le=1, description="Nucleus sampling: keep the top tokens up to this mass"
    )
    top_k: int | None = Field(None, ge=1, description="Sample only from the k most likely tokens")
    max_output_tokens: int = Field(
        1024, ge=1, le=1_000_000, description="Answer length cap; thinking tokens count toward it"
    )
    stop_sequences: list[str] = Field(
        default_factory=list, max_length=8, description="Stop when any of these is produced"
    )
    seed: int | None = Field(None, description="Fixed seed, where the provider supports one")


ConfigKind = Literal["chat", "transcription", "speech", "image", "video", "embedding", "rerank"]
KINDS: tuple[str, ...] = ConfigKind.__args__  # type: ignore[attr-defined]


class _Settings(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TranscriptionSettings(_Settings):
    """Speech to text (OpenAI-style /audio/transcriptions)."""

    language: str | None = Field(None, max_length=20, description="Spoken language, ISO-639-1 (e.g. en)")
    prompt: str | None = Field(None, description="Text that guides spelling and style")
    response_format: Literal["json", "text", "srt", "verbose_json", "vtt", "diarized_json"] | None = None
    temperature: float | None = Field(None, ge=0, le=1)
    timestamp_granularities: list[Literal["word", "segment"]] | None = Field(
        None, description="Needs response_format verbose_json"
    )


class SpeechSettings(_Settings):
    """Text to speech (OpenAI-style /audio/speech, Gemini audio output)."""

    voice: str = Field(..., min_length=1, max_length=100, description="Voice name, e.g. alloy or Kore")
    response_format: Literal["mp3", "opus", "aac", "flac", "wav", "pcm"] | None = None
    speed: float | None = Field(None, ge=0.25, le=4)
    instructions: str | None = Field(None, description="Tone or style of the voice")


class ImageSettings(_Settings):
    """Image generation (OpenAI-style /images/generations, Gemini image output)."""

    size: str | None = Field(None, max_length=20, description="WIDTHxHEIGHT or auto (OpenAI-style)")
    aspect_ratio: str | None = Field(None, max_length=10, description="e.g. 1:1, 16:9 (Gemini)")
    image_size: Literal["512", "1K", "2K", "4K"] | None = Field(None, description="Gemini output size")
    quality: str | None = Field(None, max_length=20, description="e.g. low, medium, high, auto")
    n: int | None = Field(None, ge=1, le=10, description="Images per prompt")
    output_format: Literal["png", "webp", "jpeg"] | None = None
    background: Literal["transparent", "opaque", "auto"] | None = None
    seed: int | None = None


class VideoSettings(_Settings):
    """Video generation."""

    seconds: int | None = Field(None, ge=1, le=600, description="Clip length")
    size: str | None = Field(None, max_length=20, description="WIDTHxHEIGHT, e.g. 1280x720")
    aspect_ratio: str | None = Field(None, max_length=10)
    resolution: str | None = Field(None, max_length=20, description="e.g. 720p, 1080p")
    seed: int | None = None
    negative_prompt: str | None = None


class EmbeddingSettings(_Settings):
    """Text embeddings (OpenAI-style /embeddings, Gemini embedContent)."""

    dimensions: int | None = Field(None, ge=1, le=65536, description="Output vector length")
    encoding_format: Literal["float", "base64"] | None = None
    task_type: str | None = Field(None, max_length=40, description="Gemini taskType, e.g. RETRIEVAL_QUERY")


class RerankSettings(_Settings):
    """Reranking (Cohere /v2/rerank, vLLM /v1/rerank)."""

    top_n: int | None = Field(None, ge=1, description="Return only the best n documents")
    max_tokens_per_doc: int | None = Field(None, ge=1, description="Longer documents are cut (Cohere)")


KIND_SETTINGS: dict[str, type[BaseModel]] = {
    "transcription": TranscriptionSettings,
    "speech": SpeechSettings,
    "image": ImageSettings,
    "video": VideoSettings,
    "embedding": EmbeddingSettings,
    "rerank": RerankSettings,
}


class InferenceConfigSpec(BaseModel):
    """The content of one YAML config file."""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., description=CONFIG_KEY_HELP)
    model: str = Field(..., description="Model id (slug) in the registry")
    name: str = Field(..., min_length=1, max_length=150)
    description: str = ""
    tags: list[str] = Field(default_factory=list)
    kind: ConfigKind = Field("chat", description="What the model makes: chat text, speech, images…")
    generation: GenerationSettings = Field(default_factory=GenerationSettings)
    transcription: TranscriptionSettings | None = None
    speech: SpeechSettings | None = None
    image: ImageSettings | None = None
    video: VideoSettings | None = None
    embedding: EmbeddingSettings | None = None
    rerank: RerankSettings | None = None
    provider_options: dict[str, dict[str, Any]] = Field(
        default_factory=dict, description="Per-adapter options, e.g. {gemini: {thinking_budget: 1024}}"
    )

    @model_validator(mode="before")
    @classmethod
    def _empty_blocks_mean_defaults(cls, data: Any) -> Any:
        # A block whose lines are all commented out parses as null.
        if isinstance(data, dict):
            blocks = ("generation", "provider_options", *KIND_SETTINGS)
            data = {k: v for k, v in data.items() if not (k in blocks and v is None)}
            kind = data.get("kind", "chat")
            if kind in KIND_SETTINGS and "generation" in data:
                raise ValueError(f"generation is for chat models; {kind} configs use a {kind} block")
            if kind in KIND_SETTINGS and kind not in data:
                data[kind] = {}
            if isinstance(data.get("provider_options"), dict):
                data["provider_options"] = {
                    k: v for k, v in data["provider_options"].items() if v is not None
                }
        return data

    @model_validator(mode="after")
    def _key_follows_convention(self) -> InferenceConfigSpec:
        prefix = f"{self.model}{KEY_SEPARATOR}"
        if not self.id.startswith(prefix):
            raise ValueError(f"id '{self.id}' must start with '{prefix}' ({CONFIG_KEY_HELP})")
        variant = self.id[len(prefix) :]
        if not VARIANT_RE.match(variant):
            raise ValueError(
                f"variant '{variant}' must be lowercase letters, digits and '-' ({CONFIG_KEY_HELP})"
            )
        return self

    @model_validator(mode="after")
    def _one_settings_block(self) -> InferenceConfigSpec:
        extra = [k for k in KIND_SETTINGS if k != self.kind and getattr(self, k) is not None]
        if extra:
            raise ValueError(f"{self.kind} configs can't have a {extra[0]} block")
        return self

    def settings(self) -> dict[str, Any]:
        """The settings of this config's kind, as stored and sent."""
        block = self.generation if self.kind == "chat" else getattr(self, self.kind)
        return block.model_dump(mode="json")

    @property
    def variant(self) -> str:
        return self.id[len(self.model) + len(KEY_SEPARATOR) :]

    def content_checksum(self) -> str:
        """Checksum of the normalized content: comments/formatting changes don't create versions."""
        data = self.model_dump(mode="json")
        if data["kind"] == "chat":  # unchanged for configs written before kinds existed
            for k in ("kind", *KIND_SETTINGS):
                data.pop(k)
        else:
            data.pop("generation")
        return checksum(data)
