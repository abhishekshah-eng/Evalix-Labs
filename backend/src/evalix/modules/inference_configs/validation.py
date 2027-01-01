"""Validate a spec against the model it targets: capabilities + each adapter's option schema."""

from __future__ import annotations

from typing import Any

from pydantic import ValidationError as PydanticValidationError

from evalix.modules.inference.adapters import ADAPTERS
from evalix.modules.inference_configs.domain import GenerationSettings, InferenceConfigSpec
from evalix.modules.registry.capabilities import ModelCapabilities, effective_capabilities


def validate_provider_options(spec: InferenceConfigSpec) -> tuple[InferenceConfigSpec, list[str]]:
    """Schema-level checks that need no database. Returns the spec with normalized options."""
    errors: list[str] = []
    normalized: dict[str, dict] = {}
    for adapter_name, options in spec.provider_options.items():
        adapter = ADAPTERS.get(adapter_name)
        if adapter is None:
            errors.append(
                f"provider_options.{adapter_name}: unknown adapter (available: {', '.join(ADAPTERS)})"
            )
            continue
        try:
            parsed = adapter.options_model.model_validate(options or {})
        except PydanticValidationError as exc:
            for e in exc.errors():
                loc = ".".join(str(p) for p in e["loc"])
                errors.append(
                    f"provider_options.{adapter_name}.{loc}: {e['msg'].removeprefix('Value error, ')}"
                )
            continue
        normalized[adapter_name] = parsed.model_dump(mode="json", exclude_none=True, exclude_defaults=True)
    return spec.model_copy(update={"provider_options": normalized}), errors


def validate_against_capabilities(spec: InferenceConfigSpec, caps: ModelCapabilities) -> list[str]:
    if spec.kind != "chat":  # capability records describe chat models
        return []
    return check_settings(spec.generation, spec.provider_options, caps)


def check_settings(gen: GenerationSettings, provider_options: dict, caps: ModelCapabilities) -> list[str]:
    errors: list[str] = []
    if caps.max_output_tokens and gen.max_output_tokens > caps.max_output_tokens:
        errors.append(f"generation.max_output_tokens: model allows at most {caps.max_output_tokens}")
    if gen.temperature is not None and not caps.supports_temperature:
        errors.append("generation.temperature: this model does not accept a temperature")
    if gen.seed is not None and not caps.supports_seed:
        errors.append("generation.seed: this model does not accept a seed")
    for adapter_name, options in provider_options.items():
        parsed = ADAPTERS[adapter_name].options_model.model_validate(options or {})
        errors += [f"provider_options.{adapter_name}: {e}" for e in parsed.capability_errors(caps)]
    return errors


def compat_errors(config: Any, model: Any, adapter: str) -> list[str]:
    """Why ``config`` can't run on a deployment of ``model`` using ``adapter``; empty when it can.

    Every setting in the config must be one the model accepts, and its provider_options must
    include a block this deployment reads, so nothing in the config is silently ignored.
    """
    if config.model_id is not None and config.model_id != model.id:
        made_for = config.model.display_name if config.model else "another model"
        return [f"made for {made_for}"]
    if (
        config.model_id is None
        and config.source != "legacy"
        and not config.config_key.startswith(f"{model.slug}--")
    ):
        return [f"made for {config.config_key.split('--')[0]}"]
    errors: list[str] = []
    po = config.provider_options or {}
    cls = ADAPTERS.get(adapter)
    if cls is None:
        return [f"unknown adapter {adapter}"]
    if po and not any(k in po for k in cls.option_keys()):
        errors.append(
            f"provider_options has {', '.join(sorted(po))}, which a {adapter} deployment doesn't read"
        )
    if (kind := getattr(config, "kind", "chat")) != "chat":
        return [f"{kind} configs don't run in experiments yet"]
    try:
        gen = GenerationSettings.model_validate(config.params or {})
    except PydanticValidationError as exc:
        return [f"generation: {e['msg']}" for e in exc.errors()]
    known = {k: v for k, v in po.items() if k in ADAPTERS}
    caps = effective_capabilities(model.capabilities, getattr(model, "slug", ""))
    try:
        errors += check_settings(gen, known, caps)
    except PydanticValidationError as exc:
        errors += [f"provider_options: {e['msg']}" for e in exc.errors()]
    return errors
