"""Reading models.dev and LiteLLM's catalogue into one list without duplicates.

Both are public JSON files. A model is identified by (provider, model id), with providers named as
models.dev names them; LiteLLM's names are mapped onto those. Where both sources describe the same
model their fields are combined: names, dates and modalities from models.dev, the rest from
whichever has it. LiteLLM's per-region copies become regions of one entry.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date
from typing import Any

MODELS_DEV_URL = "https://models.dev/api.json"
LITELLM_URL = "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json"
LOGO_URL = "https://models.dev/logos/{provider}.svg"

SKIP_PROVIDERS = {"openrouter"}  # listed live from OpenRouter's own API instead

# LiteLLM provider → models.dev provider, where the names differ
LITELLM_PROVIDER = {
    "bedrock": "amazon-bedrock",
    "bedrock_converse": "amazon-bedrock",
    "bedrock_mantle": "amazon-bedrock",
    "vertex_ai": "google-vertex",
    "vertex_ai-language-models": "google-vertex",
    "vertex_ai-embedding-models": "google-vertex",
    "vertex_ai-video-models": "google-vertex",
    "vertex_ai-image-models": "google-vertex",
    "vertex_ai-anthropic_models": "google-vertex-anthropic",
    "anthropic_google_cloud": "google-vertex-anthropic",
    "gemini": "google",
    "text-completion-openai": "openai",
    "cohere_chat": "cohere",
    "ollama_chat": "ollama",
    "fireworks_ai-embedding-models": "fireworks-ai",
}

_MODE_KIND = {
    "chat": "chat",
    "responses": "chat",
    "completion": "chat",
    "realtime": "chat",
    "embedding": "embedding",
    "image_generation": "image",
    "image_edit": "image",
    "video_generation": "video",
    "audio_speech": "speech",
    "audio_transcription": "transcription",
    "rerank": "rerank",
}
_KIND_OUTPUT = {
    "chat": ["text"],
    "embedding": ["embedding"],
    "image": ["image"],
    "video": ["video"],
    "speech": ["audio"],
    "transcription": ["text"],
    "rerank": ["text"],
}
_REGION = re.compile(r"^(?:[a-z]{2}(?:-gov)?-[a-z]+-\d|us|eu|apac|global)$")
# Bedrock cross-region profile prefix → its scope
_PROFILE = {
    "us-gov": "us-gov",
    "us": "us",
    "eu": "eu",
    "apac": "apac",
    "au": "au",
    "ca": "ca",
    "jp": "jp",
    "in": "in",
    "global": "global",
}
PER_M = 1_000_000


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", s.lower()).removesuffix("ai")


def region_group(code: str) -> str | None:
    """Region code or profile scope → the group shown in filters."""
    c = code.lower()
    if c.startswith("us-gov"):
        return "US GovCloud"
    if c == "global":
        return "Global"
    for prefix, group in (
        ("us", "US"),
        ("ca", "Canada"),
        ("eu", "Europe"),
        ("ap", "Asia Pacific"),
        ("jp", "Asia Pacific"),
        ("au", "Asia Pacific"),
        ("in", "Asia Pacific"),
        ("sa", "South America"),
        ("me", "Middle East"),
        ("il", "Middle East"),
        ("af", "Africa"),
        ("mx", "North America"),
    ):
        if c == prefix or c.startswith(prefix + "-") or (prefix == "ap" and c == "apac"):
            return group
    return None


@dataclass
class Entry:
    provider: str
    model_id: str
    name: str = ""
    family: str | None = None
    kind: str = "chat"
    inputs: set[str] = field(default_factory=set)
    outputs: set[str] = field(default_factory=set)
    released: date | None = None
    context_window: int | None = None
    max_output: int | None = None
    prices: dict[str, float] = field(default_factory=dict)  # USD per 1M tokens unless named per_*
    regions: set[str] = field(default_factory=set)
    features: dict[str, Any] = field(default_factory=dict)
    deprecated: bool = False
    deprecation_date: date | None = None
    sources: set[str] = field(default_factory=set)
    # models.dev's canonical id, e.g. "anthropic/claude-opus-5-6": one model across providers; prefix = lab
    canonical_id: str | None = None
    knowledge: str | None = None  # training cut-off, "2026-10"

    @property
    def lab(self) -> str | None:
        return self.canonical_id.split("/", 1)[0] if self.canonical_id and "/" in self.canonical_id else None

    def region_groups(self) -> list[str]:
        return sorted({g for r in self.regions if (g := region_group(r))})


def _date(v: Any) -> date | None:
    if not isinstance(v, str):
        return None
    m = re.match(r"^(\d{4})-(\d{2})(?:-(\d{2}))?", v)
    if not m:
        return None
    try:
        return date(int(m[1]), int(m[2]), int(m[3] or 1))
    except ValueError:
        return None


def _int(v: Any) -> int | None:
    return int(v) if isinstance(v, int | float) and v > 0 else None


def _num(v: Any) -> float | None:
    return float(v) if isinstance(v, int | float) and not isinstance(v, bool) and v >= 0 else None


def _profile_scope(model_id: str) -> str | None:
    head = model_id.split(".", 1)[0]
    return _PROFILE.get(head) if "." in model_id else None


def from_models_dev(data: dict[str, Any]) -> tuple[dict[tuple[str, str], Entry], dict[str, dict[str, Any]]]:
    """Entries and providers ({id: {name, doc}}) from models.dev's api.json."""
    entries: dict[tuple[str, str], Entry] = {}
    providers: dict[str, dict[str, Any]] = {}
    for pid, p in data.items():
        if not isinstance(p, dict) or pid in SKIP_PROVIDERS:
            continue
        providers[pid] = {"name": p.get("name") or pid, "doc": p.get("doc")}
        for mid, m in (p.get("models") or {}).items():
            if not isinstance(m, dict):
                continue
            mods = m.get("modalities") or {}
            outputs = set(mods.get("output") or [])
            cost = m.get("cost") or {}
            limit = m.get("limit") or {}
            e = Entry(
                provider=pid,
                model_id=str(m.get("id") or mid),
                name=m.get("name") or mid,
                family=m.get("family"),
                kind=_kind_from_outputs(outputs, mid),
                inputs=set(mods.get("input") or []),
                outputs=outputs,
                released=_date(m.get("release_date")),
                context_window=_int(limit.get("context")),
                max_output=_int(limit.get("output")),
                prices={k: v for k, raw in cost.items() if (v := _num(raw)) is not None},
                features={
                    k: m[k]
                    for k in (
                        "reasoning",
                        "tool_call",
                        "open_weights",
                        "structured_output",
                        "temperature",
                        "attachment",
                    )
                    if isinstance(m.get(k), bool)
                },
                deprecated=m.get("status") == "deprecated",
                sources={"models.dev"},
                canonical_id=c if isinstance(c := m.get("canonical_model_id"), str) and "/" in c else None,
                knowledge=k if isinstance(k := m.get("knowledge"), str) else None,
            )
            if (scope := _profile_scope(e.model_id)) and pid == "amazon-bedrock":
                e.regions.add(scope)
            entries[(pid, e.model_id)] = e
    return entries, providers


def _kind_from_outputs(outputs: set[str], model_id: str) -> str:
    if "embedding" in model_id or outputs == {"embedding"}:
        return "embedding"
    if "text" in outputs:
        return "chat"
    for out, kind in (("image", "image"), ("video", "video"), ("audio", "speech")):
        if out in outputs:
            return kind
    return "other"


def litellm_provider(name: str, known: set[str]) -> str:
    """LiteLLM's provider name as a catalogue provider id."""
    if name in LITELLM_PROVIDER:
        return LITELLM_PROVIDER[name]
    if name.startswith("vertex_ai"):
        return "google-vertex"
    by_norm = {_norm(k): k for k in known}
    return by_norm.get(_norm(name)) or name.replace("_", "-")


def _split_key(key: str, provider: str) -> tuple[str, str | None] | None:
    """LiteLLM key → (model id, region). None for keys that aren't one model."""
    parts = key.split("/")
    first = parts[0]
    # "vertex_ai/…" under vertex_ai-language-models, "bedrock/…" under bedrock_converse
    if len(parts) > 1 and (first == provider or provider.startswith((first + "-", first + "_"))):
        parts = parts[1:]
    region = None
    if len(parts) > 1 and _REGION.match(parts[0]):
        region, parts = parts[0], parts[1:]
    if parts and parts[0] in ("invoke", "converse"):
        parts = parts[1:]
    if not parts:
        return None
    mid = "/".join(parts)
    if provider.startswith("bedrock") and "/" in mid:
        return None  # sizes/steps variants of image models, ARNs
    return mid, region


def from_litellm(data: dict[str, Any], known: set[str]) -> dict[tuple[str, str], Entry]:
    entries: dict[tuple[str, str], Entry] = {}
    for key, v in data.items():
        if not isinstance(v, dict) or key == "sample_spec":
            continue
        raw_provider, mode = v.get("litellm_provider"), v.get("mode")
        if not isinstance(raw_provider, str) or (mode not in _MODE_KIND and mode not in ("ocr", "search")):
            continue
        provider = litellm_provider(raw_provider, known)
        if provider in SKIP_PROVIDERS or "*" in key:
            continue
        split = _split_key(key, raw_provider)
        if split is None:
            continue
        mid, region = split
        kind = _MODE_KIND.get(mode, "other")
        inputs = {"text"} if kind != "transcription" else {"audio"}
        for flag, mod in (
            ("supports_vision", "image"),
            ("supports_pdf_input", "pdf"),
            ("supports_audio_input", "audio"),
            ("supports_video_input", "video"),
        ):
            if v.get(flag):
                inputs.add(mod)
        prices: dict[str, float] = {}
        for src, dst, scale in (
            ("input_cost_per_token", "input", PER_M),
            ("output_cost_per_token", "output", PER_M),
            ("cache_read_input_token_cost", "cache_read", PER_M),
            ("cache_creation_input_token_cost", "cache_write", PER_M),
            ("input_cost_per_audio_token", "input_audio", PER_M),
            ("output_cost_per_audio_token", "output_audio", PER_M),
            ("output_cost_per_image", "per_image", 1),
            ("output_cost_per_second", "per_second", 1),
            ("input_cost_per_second", "input_per_second", 1),
        ):
            if (n := _num(v.get(src))) is not None:
                prices[dst] = round(n * scale, 6)
        dep = _date(v.get("deprecation_date"))
        e = Entry(
            provider=provider,
            model_id=mid,
            name=mid,
            kind=kind,
            inputs=inputs,
            outputs=set(_KIND_OUTPUT.get(kind, [])),
            context_window=_int(v.get("max_input_tokens")),
            max_output=_int(v.get("max_output_tokens")),
            prices=prices,
            features={
                k: bool(v[f])
                for k, f in (("reasoning", "supports_reasoning"), ("tool_call", "supports_function_calling"))
                if f in v
            },
            deprecation_date=dep,
            deprecated=bool(dep and dep <= date.today()),
            sources={"litellm"},
        )
        if region:
            e.regions.add(region)
        if provider == "amazon-bedrock" and (scope := _profile_scope(mid)):
            e.regions.add(scope)
        if (prev := entries.get((provider, mid))) is not None:
            _fill(prev, e)
        else:
            entries[(provider, mid)] = e
    return entries


def _fill(into: Entry, other: Entry, prefer_names: bool = False) -> None:
    """Combine ``other`` into ``into``: keep what ``into`` has, take what it lacks."""
    if prefer_names and other.name:
        into.name = other.name
    into.family = into.family or other.family
    into.released = into.released or other.released
    into.context_window = into.context_window or other.context_window
    into.max_output = into.max_output or other.max_output
    into.prices = {**other.prices, **into.prices}
    into.inputs |= other.inputs
    into.outputs = into.outputs or other.outputs
    into.regions |= other.regions
    into.features = {**other.features, **into.features}
    into.deprecated = into.deprecated or other.deprecated
    into.deprecation_date = into.deprecation_date or other.deprecation_date
    into.sources |= other.sources
    into.canonical_id = into.canonical_id or other.canonical_id
    into.knowledge = into.knowledge or other.knowledge


def merge(
    models_dev: dict[str, Any], litellm: dict[str, Any]
) -> tuple[list[Entry], dict[str, dict[str, Any]]]:
    """Both catalogues as one list, one entry per (provider, model id)."""
    md_entries, providers = from_models_dev(models_dev)
    ll_entries = from_litellm(litellm, set(providers))
    # ids differing only in case are one model; models.dev's spelling is kept
    out: dict[tuple[str, str], Entry] = {}
    for e in [*md_entries.values(), *ll_entries.values()]:
        key = (e.provider, e.model_id.lower())
        if key in out:
            _fill(out[key], e)
        else:
            out[key] = e
            providers.setdefault(e.provider, {"name": title_of(e.provider), "doc": None})
    return list(out.values()), providers


def title_of(pid: str) -> str:
    return " ".join(w.upper() if len(w) <= 3 else w.capitalize() for w in re.split(r"[-_]", pid))


_UNSAFE_SVG = re.compile(
    r"<script|javascript:|\bon[a-z]+\s*=|<foreignObject|<iframe|<embed|<object|@import|"
    r"(?:xlink:)?href\s*=\s*[\"'](?!#)|url\(\s*[\"']?(?!#)",
    re.I,
)


def safe_svg(text: str) -> str | None:
    """The logo if it is a plain SVG: no scripts, handlers or references outside itself."""
    t = text.strip()
    if not t.startswith(("<svg", "<?xml")) or "<svg" not in t[:500] or len(t) > 200_000:
        return None
    return None if _UNSAFE_SVG.search(t) else t
