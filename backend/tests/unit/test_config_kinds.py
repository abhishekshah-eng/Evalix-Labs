"""Configs for models that aren't chat: one settings block per kind."""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from evalix.modules.inference_configs.domain import InferenceConfigSpec
from evalix.modules.inference_configs.validation import compat_errors


def spec(**kw: object) -> InferenceConfigSpec:
    return InferenceConfigSpec(id="m--s", model="m", name="n", **kw)  # type: ignore[arg-type]


def test_chat_is_the_default_and_keeps_its_checksum_shape() -> None:
    a = spec()
    assert a.kind == "chat" and a.settings()["max_output_tokens"] == 1024
    explicit = spec(kind="chat")
    assert a.content_checksum() == explicit.content_checksum()


def test_each_kind_uses_its_own_block() -> None:
    s = spec(kind="speech", speech={"voice": "alloy", "speed": 1.5})
    assert s.settings() == {"voice": "alloy", "response_format": None, "speed": 1.5, "instructions": None}
    assert spec(kind="image").settings()["size"] is None  # an empty block means defaults
    assert spec(kind="image").content_checksum() != spec(kind="video").content_checksum()


@pytest.mark.parametrize(
    "kw",
    [
        {"kind": "speech"},  # voice is required
        {"kind": "image", "generation": {"max_output_tokens": 5}},
        {"kind": "chat", "image": {}},
        {"kind": "embedding", "rerank": {}},
        {"kind": "embedding", "embedding": {"dimensions": 0}},
        {"kind": "music"},
    ],
)
def test_wrong_blocks_are_rejected(kw: dict) -> None:
    with pytest.raises(ValidationError):
        spec(**kw)


def test_other_kinds_dont_run_in_experiments() -> None:
    cfg = SimpleNamespace(model_id=None, source="api", config_key="m--s", kind="image", provider_options={})
    model = SimpleNamespace(id=1, slug="m", capabilities={})
    assert compat_errors(cfg, model, "openai_compatible") == ["image configs don't run in experiments yet"]
