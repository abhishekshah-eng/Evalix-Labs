"""Streaming answers and audio/video parts on OpenAI-style APIs."""

from __future__ import annotations

import json

import httpx
import pytest

from evalix.modules.inference.adapters.openai_compatible import OpenAICompatibleAdapter
from evalix.modules.inference.types import DeploymentSpec, InferenceError, InferenceRequest

DEP = DeploymentSpec("d", "openai_compatible", "omni", "https://api.example/v1", None, None, 1, {})


def adapter(handler) -> OpenAICompatibleAdapter:  # type: ignore[no-untyped-def]
    return OpenAICompatibleAdapter(
        DEP, api_key="k", http=httpx.AsyncClient(transport=httpx.MockTransport(handler))
    )


async def test_streamed_deltas_are_joined_with_usage_from_the_last_chunk() -> None:
    sent: list[dict] = []
    chunks = [
        {"id": "r1", "model": "omni", "choices": [{"delta": {"content": "Hel"}}]},
        {"choices": [{"delta": {"content": "lo"}, "finish_reason": "stop"}]},
        {"choices": [], "usage": {"prompt_tokens": 3, "completion_tokens": 2}},
    ]
    body = "".join(f"data: {json.dumps(c)}\n\n" for c in chunks) + "data: [DONE]\n\n"

    def handler(req: httpx.Request) -> httpx.Response:
        sent.append(json.loads(req.content))
        return httpx.Response(200, text=body, headers={"content-type": "text/event-stream"})

    req = InferenceRequest(messages=[{"role": "user", "content": "hi"}], params={}, options={"stream": True})
    out = await adapter(handler).generate(req)
    assert (out.text, out.usage.output_tokens, out.provider_request_id) == ("Hello", 2, "r1")
    assert sent[0]["stream"] is True and sent[0]["stream_options"] == {"include_usage": True}


def test_audio_and_video_attachments_become_their_own_parts() -> None:
    a = adapter(lambda r: httpx.Response(200))
    att = [{"sha256": "a", "mime": "audio/wav"}, {"sha256": "v", "mime": "video/mp4"}]
    req = InferenceRequest(
        messages=[{"role": "user", "content": "what?", "attachments": att}],
        params={},
        media={"a": b"RIFF", "v": b"MP4"},
    )
    content = a.build_payload(req)["messages"][0]["content"]
    assert content[0] == {"type": "input_audio", "input_audio": {"data": "UklGRg==", "format": "wav"}}
    assert content[1]["type"] == "video_url" and content[1]["video_url"]["url"].startswith(
        "data:video/mp4;base64,"
    )
    bad = InferenceRequest(
        messages=[{"role": "user", "content": "x", "attachments": [{"sha256": "f", "mime": "audio/flac"}]}],
        params={},
        media={"f": b"fLaC"},
    )
    with pytest.raises(InferenceError, match="wav or mp3"):
        a.build_payload(bad)
