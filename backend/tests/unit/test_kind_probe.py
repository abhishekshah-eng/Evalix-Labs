"""Test-connection requests for models that aren't chat."""

from __future__ import annotations

import io
import wave

import pytest

from evalix.modules.inference.types import InferenceError, KindResponse
from evalix.modules.registry import kind_probe
from evalix.modules.registry.providers import Connection, catalog


def test_probe_sends_the_smallest_input_per_kind() -> None:
    wav = kind_probe.probe("transcription", "openai_compatible").audio
    assert wav is not None and wav[1] == "audio/wav"
    with wave.open(io.BytesIO(wav[0])) as w:
        assert (w.getnchannels(), w.getframerate(), w.getnframes()) == (1, 16000, 16000)
    assert kind_probe.probe("speech", "openai_compatible").settings == {"voice": "alloy"}
    assert kind_probe.probe("speech", "gemini").settings == {"voice": "Kore"}
    assert kind_probe.probe("rerank", "openai_compatible").texts == ["ok", "no"]
    with pytest.raises(InferenceError, match="video"):
        kind_probe.probe("video", "openai_compatible")


def test_summary_describes_the_output() -> None:
    img = kind_probe.summary(KindResponse("image", media=[(b"1234", "image/png")]))
    assert img["ok"] and img["reply"] == "1 image/png file(s), 4 bytes"
    assert kind_probe.summary(KindResponse("embedding", vectors=[[0.1, 0.2]]))["reply"].startswith(
        "1 vector(s) of 2"
    )


def test_connection_kind_defaults_to_chat_and_providers_list_their_kinds() -> None:
    assert Connection(provider="openai", api_key="k", model_id="x").kind == "chat"
    kinds = {p["id"]: p["kinds"] for p in catalog()}
    assert kinds["openai"][:2] == ["chat", "transcription"] and kinds["anthropic"] == ["chat"]
    assert "embedding" in kinds["gemini"]
