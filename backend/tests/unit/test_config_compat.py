"""Configs must fit the model and deployment they run on, and be applied in full."""

from __future__ import annotations

import uuid
from types import SimpleNamespace

from evalix.modules.inference.adapters import ADAPTERS
from evalix.modules.inference_configs.validation import compat_errors
from evalix.modules.registry.capabilities import known_capabilities

PRO = SimpleNamespace(
    id=uuid.uuid4(),
    slug="gemini-2.5-pro",
    display_name="Gemini 2.5 Pro",
    capabilities=known_capabilities("gemini-2.5-pro").model_dump(),
)
GEN = {"temperature": 0, "max_output_tokens": 1024}


def cfg(po=None, params=None, model=None, key="any--v1", source=None):
    return SimpleNamespace(
        model_id=model.id if model else None,
        model=model,
        params=params or GEN,
        provider_options=po or {},
        config_key=key,
        source=source or ("api" if model else "legacy"),  # no model: an old any-model config
    )


def test_vertex_reads_the_gemini_block() -> None:
    po = {"gemini": {"thinking_budget": 512}}
    assert ADAPTERS["vertex_ai"].options_from(po) == {"thinking_budget": 512}
    assert ADAPTERS["vertex_ai"].options_from({"vertex_ai": {"thinking_budget": 1}, **po}) == {
        "thinking_budget": 1
    }
    assert ADAPTERS["azure_openai"].options_from({"openai_compatible": {"x": 1}}) == {"x": 1}
    assert ADAPTERS["gemini"].options_from({"anthropic": {}}) == {}


def test_known_capabilities_by_model_id() -> None:
    assert known_capabilities("publishers/google/models/gemini-2.5-pro").thinking == "required"
    assert known_capabilities("some-new-model").thinking == "none"


def test_fits() -> None:
    assert compat_errors(cfg({"gemini": {"thinking_budget": 1024}}, model=PRO), PRO, "vertex_ai") == []
    assert compat_errors(cfg(), PRO, "gemini") == []  # any-model config with no options


def test_refuses_what_the_model_cannot_do() -> None:
    errs = compat_errors(cfg({"gemini": {"thinking_budget": 0}}), PRO, "vertex_ai")
    assert errs == [
        "provider_options.gemini: thinking cannot be disabled on this model"
        " (thinking_budget: 0 is not allowed)"
    ]
    errs = compat_errors(cfg(params={"max_output_tokens": 100_000}), PRO, "gemini")
    assert errs == ["generation.max_output_tokens: model allows at most 65536"]


def test_refuses_options_the_deployment_would_ignore() -> None:
    errs = compat_errors(cfg({"anthropic": {}}), PRO, "vertex_ai")
    assert errs == ["provider_options has anthropic, which a vertex_ai deployment doesn't read"]


def test_refuses_another_models_config() -> None:
    other = SimpleNamespace(id=uuid.uuid4(), display_name="Gemini 2.5 Flash")
    assert compat_errors(cfg(model=other), PRO, "gemini") == ["made for Gemini 2.5 Flash"]


def test_config_waiting_for_its_model_runs_only_on_that_model() -> None:
    waiting = cfg(key=f"{PRO.slug}--v1", source="api")
    assert compat_errors(waiting, PRO, "gemini") == []
    other = cfg(key="gpt-6.1-terra--v1", source="api")
    assert compat_errors(other, PRO, "gemini") == ["made for gpt-6.1-terra"]
