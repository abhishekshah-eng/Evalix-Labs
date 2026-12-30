"""Merging models.dev and LiteLLM into one catalogue (no network)."""

from __future__ import annotations

from evalix.modules.catalog.sources import litellm_provider, merge, region_group, safe_svg

MODELS_DEV = {
    "amazon-bedrock": {
        "name": "Amazon Bedrock",
        "doc": "https://docs.aws.amazon.com/bedrock/",
        "models": {
            "us.anthropic.claude-x-v1:0": {
                "id": "us.anthropic.claude-x-v1:0",
                "name": "Claude X (US)",
                "release_date": "2026-05-01",
                "modalities": {"input": ["text", "image"], "output": ["text"]},
                "limit": {"context": 200000, "output": 64000},
                "cost": {"input": 3, "output": 15},
                "canonical_model_id": "anthropic/claude-x",
                "temperature": False,
                "structured_output": True,
                "knowledge": "2026-03",
            }
        },
    },
    "anthropic": {
        "name": "Anthropic",
        "models": {
            "claude-x": {
                "id": "claude-x",
                "name": "Claude X",
                "modalities": {"input": ["text"], "output": ["text"]},
                "limit": {"context": 200000, "output": 64000},
                "cost": {"input": 2.5, "output": 15},
                "canonical_model_id": "anthropic/claude-x",
                "tool_call": True,
            }
        },
    },
    "openrouter": {"name": "OpenRouter", "models": {"a/b": {"id": "a/b", "name": "B"}}},
}
LITELLM = {
    "sample_spec": {"litellm_provider": "x", "mode": "chat"},
    "us.anthropic.claude-x-v1:0": {
        "litellm_provider": "bedrock_converse",
        "mode": "chat",
        "input_cost_per_token": 3.3e-06,
        "output_cost_per_token": 1.65e-05,
        "cache_read_input_token_cost": 3.3e-07,
        "cache_creation_input_token_cost": 4.125e-06,
        "max_input_tokens": 190000,
        "supports_pdf_input": True,
    },
    "bedrock/us-east-1/meta.llama-z-v1:0": {
        "litellm_provider": "bedrock",
        "mode": "chat",
        "input_cost_per_token": 1e-06,
    },
    "bedrock/eu-west-1/meta.llama-z-v1:0": {"litellm_provider": "bedrock", "mode": "chat"},
    "bedrock/512-x-512/50-steps/stability.sd-v0": {"litellm_provider": "bedrock", "mode": "image_generation"},
    "vertex_ai/gemini-q": {"litellm_provider": "vertex_ai-language-models", "mode": "chat"},
    "openrouter/a/b": {"litellm_provider": "openrouter", "mode": "chat"},
    "text-embedding-z": {"litellm_provider": "openai", "mode": "embedding", "deprecation_date": "2020-01-01"},
}


def _by_key():
    entries, providers = merge(MODELS_DEV, LITELLM)
    keys = [(e.provider, e.model_id) for e in entries]
    assert len(keys) == len(set(keys))  # no duplicates
    return {k: e for k, e in zip(keys, entries, strict=True)}, providers


def test_one_entry_per_provider_and_model_with_fields_combined() -> None:
    by, _ = _by_key()
    claude = by[("amazon-bedrock", "us.anthropic.claude-x-v1:0")]
    assert claude.name == "Claude X (US)" and str(claude.released) == "2026-05-01"  # models.dev
    assert claude.context_window == 200000  # models.dev wins where both have it
    assert claude.prices["input"] == 3 and claude.prices["cache_write"] == 4.125  # LiteLLM fills gaps
    assert claude.inputs == {"text", "image", "pdf"}
    assert claude.sources == {"models.dev", "litellm"}
    assert claude.region_groups() == ["US"]


def test_regional_copies_become_regions_of_one_entry() -> None:
    by, _ = _by_key()
    llama = by[("amazon-bedrock", "meta.llama-z-v1:0")]
    assert llama.regions == {"us-east-1", "eu-west-1"}
    assert llama.region_groups() == ["Europe", "US"]
    assert llama.prices["input"] == 1.0  # per 1M tokens


def test_skips_openrouter_and_non_model_keys() -> None:
    by, providers = _by_key()
    assert "openrouter" not in providers and not any(p == "openrouter" for p, _ in by)
    assert not any("512-x-512" in m or m == "sample_spec" for _, m in by)


def test_provider_names_are_mapped_and_deprecation_kept() -> None:
    by, _ = _by_key()
    assert ("google-vertex", "gemini-q") in by
    emb = by[("openai", "text-embedding-z")]
    assert emb.kind == "embedding" and emb.deprecated
    assert litellm_provider("fireworks_ai", {"fireworks-ai"}) == "fireworks-ai"
    assert litellm_provider("gemini", set()) == "google"


def test_region_groups() -> None:
    assert region_group("us-gov-west-1") == "US GovCloud"
    assert region_group("apac") == "Asia Pacific"
    assert region_group("global") == "Global"
    assert region_group("sa-east-1") == "South America"


def test_only_plain_svgs_are_kept() -> None:
    ok = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1v1z" fill="url(#g)"/></svg>'
    assert safe_svg(ok) == ok
    for bad in (
        "<svg><script>alert(1)</script></svg>",
        '<svg onload="x()"></svg>',
        '<svg><image href="https://evil.example/x.png"/></svg>',
        "<svg><foreignObject></foreignObject></svg>",
        "<html><svg></svg></html>",
    ):
        assert safe_svg(bad) is None


def test_ids_differing_only_in_case_are_one_model() -> None:
    md = {
        "azure": {
            "name": "Azure",
            "models": {"Codestral-2501": {"id": "Codestral-2501", "name": "Codestral"}},
        }
    }
    ll = {
        "azure/codestral-2501": {"litellm_provider": "azure", "mode": "chat", "input_cost_per_token": 3e-07}
    }
    entries, _ = merge(md, ll)
    assert [(e.model_id, e.prices.get("input")) for e in entries] == [("Codestral-2501", 0.3)]


def test_lab_canonical_id_and_flags_come_from_models_dev() -> None:
    by, _ = _by_key()
    claude = by[("amazon-bedrock", "us.anthropic.claude-x-v1:0")]
    assert claude.canonical_id == "anthropic/claude-x" and claude.lab == "anthropic"
    assert claude.knowledge == "2026-03"
    assert claude.features["temperature"] is False and claude.features["structured_output"] is True
    assert by[("amazon-bedrock", "meta.llama-z-v1:0")].lab is None  # LiteLLM only: no lab is guessed
