"""The sample inference configs parse, pass the adapters' option checks and are named by their id."""

import re
from pathlib import Path

import pytest

from evalix.modules.inference_configs.parser import parse_spec
from evalix.modules.inference_configs.service import validate_file_name
from evalix.modules.inference_configs.validation import (
    validate_against_capabilities,
    validate_provider_options,
)
from evalix.modules.registry.capabilities import KNOWN_CAPABILITIES

SAMPLES = Path(__file__).parents[2] / "src/evalix/modules/inference_configs/samples"
FILES = sorted(SAMPLES.glob("*.yaml"))
# The adapter each lab's own API goes through.
ADAPTER = {
    "claude": "anthropic",
    "gemini": "gemini",
    "gpt": "openai_compatible",
    "deepseek": "openai_compatible",
}


def test_there_are_samples() -> None:
    assert len(FILES) >= 40


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.stem)
def test_sample_is_valid(path: Path) -> None:
    spec = parse_spec(path.read_text())
    assert validate_file_name(path.name, spec) == []
    assert spec.variant.startswith("sample-")
    assert "sample" in spec.tags

    spec, errors = validate_provider_options(spec)
    assert errors == []
    assert len(spec.provider_options) <= 1
    allowed = ADAPTER.get(spec.model.split("-")[0])
    if allowed:
        assert set(spec.provider_options) <= {allowed}

    caps = KNOWN_CAPABILITIES.get(spec.model)
    if caps:
        assert validate_against_capabilities(spec, caps) == []
        if caps.max_output_tokens:
            assert spec.generation.max_output_tokens <= caps.max_output_tokens


@pytest.mark.parametrize(
    "path", [p for p in FILES if re.match(r"claude-[a-z]+-5", p.name)], ids=lambda p: p.stem
)
def test_claude_samples_use_effort_not_a_budget(path: Path) -> None:
    # Claude 5.x rejects a thinking budget, and temperature with top_p (Anthropic docs, Dec 2026).
    spec = parse_spec(path.read_text())
    assert spec.generation.temperature is None and spec.generation.top_p is None
    opts = spec.provider_options["anthropic"]
    assert "thinking_budget" not in opts and opts["effort"]


async def test_samples_endpoint_lists_every_file() -> None:
    from evalix.modules.inference_configs.router import samples

    out = await samples()
    assert len(out) == len(FILES)
    assert {"file", "id", "model", "name", "yaml"} <= set(out[0])
