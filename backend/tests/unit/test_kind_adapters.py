"""Speech, image, embedding and rerank calls: each API gets its own request shape."""

from __future__ import annotations

import base64
import json
from typing import Any

import httpx
import pytest

from evalix.modules.inference.adapters.gemini import GeminiAdapter
from evalix.modules.inference.adapters.openai_compatible import AzureOpenAIAdapter, OpenAICompatibleAdapter
from evalix.modules.inference.types import DeploymentSpec, InferenceError, KindRequest

seen: list[httpx.Request] = []


def client(reply: Any, content_type: str = "application/json") -> httpx.AsyncClient:
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if isinstance(reply, bytes):
            return httpx.Response(200, content=reply, headers={"content-type": content_type})
        return httpx.Response(200, json=reply)

    seen.clear()
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def oa(reply: Any, **kw: Any) -> OpenAICompatibleAdapter:
    dep = DeploymentSpec("d", "openai_compatible", "m1", "https://api.example/v1", None, None, 1, {})
    return OpenAICompatibleAdapter(dep, api_key="k", http=client(reply, **kw))


async def test_transcription_is_multipart_with_the_file() -> None:
    a = oa({"text": "hello"})
    req = KindRequest(
        "transcription", {"language": "en", "timestamp_granularities": ["word"]}, audio=(b"RIFF", "audio/wav")
    )
    out = await a.run_kind(req)
    assert out.text == "hello"
    r = seen[0]
    assert r.url.path == "/v1/audio/transcriptions" and b'name="file"; filename="audio.wav"' in r.content
    assert b'name="language"' in r.content and b"timestamp_granularities[]" in r.content


async def test_speech_returns_audio_bytes() -> None:
    a = oa(b"ID3", content_type="audio/mpeg")
    out = await a.run_kind(KindRequest("speech", {"voice": "alloy", "response_format": "mp3"}, text="hi"))
    assert out.media == [(b"ID3", "audio/mpeg")]
    assert json.loads(seen[0].content) == {
        "model": "m1",
        "input": "hi",
        "voice": "alloy",
        "response_format": "mp3",
    }


async def test_image_decodes_base64_and_refuses_gemini_settings() -> None:
    a = oa({"data": [{"b64_json": base64.b64encode(b"PNG").decode()}]})
    out = await a.run_kind(KindRequest("image", {"size": "1024x1024", "n": 1}, text="a cat"))
    assert out.media == [(b"PNG", "image/png")] and seen[0].url.path == "/v1/images/generations"
    with pytest.raises(InferenceError, match="aspect_ratio"):
        await oa({}).run_kind(KindRequest("image", {"aspect_ratio": "1:1"}, text="x"))


async def test_embeddings_keep_input_order() -> None:
    a = oa({"data": [{"index": 1, "embedding": [2.0]}, {"index": 0, "embedding": [1.0]}]})
    out = await a.run_kind(KindRequest("embedding", {"dimensions": 1}, texts=["a", "b"]))
    assert out.vectors == [[1.0], [2.0]] and json.loads(seen[0].content)["dimensions"] == 1


async def test_rerank_is_sorted_best_first() -> None:
    a = oa({"results": [{"index": 0, "relevance_score": 0.1}, {"index": 1, "relevance_score": 0.9}]})
    out = await a.run_kind(KindRequest("rerank", {"top_n": 2}, text="q", texts=["x", "y"]))
    assert out.ranking == [(1, 0.9), (0, 0.1)] and seen[0].url.path == "/v1/rerank"


async def test_azure_puts_the_kind_path_after_the_deployment() -> None:
    dep = DeploymentSpec(
        "d", "azure_openai", "tts", "https://r.openai.azure.com", None, None, 1, {"api_version": "v"}
    )
    a = AzureOpenAIAdapter(dep, api_key="k", http=client(b"x", content_type="audio/mpeg"))
    await a.run_kind(KindRequest("speech", {"voice": "alloy"}, text="hi"))
    assert str(seen[0].url) == "https://r.openai.azure.com/openai/deployments/tts/audio/speech?api-version=v"
    with pytest.raises(InferenceError, match="rerank"):
        await a.run_kind(KindRequest("rerank", {}, text="q", texts=["a"]))


def gem(reply: Any) -> GeminiAdapter:
    dep = DeploymentSpec("d", "gemini", "g1", "https://gl.example/v1beta", None, None, 1, {})
    return GeminiAdapter(dep, api_key="k", http=client(reply))


async def test_gemini_image_output_has_no_token_cap() -> None:
    reply = {
        "candidates": [{"content": {"parts": [{"inlineData": {"mimeType": "image/png", "data": "UE5H"}}]}}]
    }
    out = await gem(reply).run_kind(KindRequest("image", {"aspect_ratio": "16:9"}, text="a cat"))
    assert out.media == [(b"PNG", "image/png")]
    body = json.loads(seen[0].content)
    assert body["generationConfig"] == {
        "responseModalities": ["TEXT", "IMAGE"],
        "imageConfig": {"aspectRatio": "16:9"},
    }
    with pytest.raises(InferenceError, match="quality"):
        await gem({}).run_kind(KindRequest("image", {"quality": "high"}, text="x"))


async def test_gemini_speech_and_embeddings() -> None:
    reply = {
        "candidates": [
            {"content": {"parts": [{"inlineData": {"mimeType": "audio/wav", "data": "UklGRg=="}}]}}
        ]
    }
    await gem(reply).run_kind(KindRequest("speech", {"voice": "Kore"}, text="hi"))
    cfg = json.loads(seen[0].content)["generationConfig"]
    assert cfg["speechConfig"]["voiceConfig"]["prebuiltVoiceConfig"]["voiceName"] == "Kore"
    out = await gem({"embeddings": [{"values": [1.0]}, {"values": [2.0]}]}).run_kind(
        KindRequest("embedding", {"task_type": "RETRIEVAL_QUERY"}, texts=["a", "b"])
    )
    assert out.vectors == [[1.0], [2.0]] and seen[0].url.path.endswith(":batchEmbedContents")
    assert json.loads(seen[0].content)["requests"][0]["taskType"] == "RETRIEVAL_QUERY"


async def test_transcription_sends_extra_body_fields() -> None:
    a = oa({"text": "hi"})
    req = KindRequest(
        "transcription", {}, audio=(b"RIFF", "audio/wav"), options={"extra_body": {"keywords": "Evalix"}}
    )
    await a.run_kind(req)
    assert b'name="keywords"' in seen[0].content and b"Evalix" in seen[0].content


async def test_base64_image_type_comes_from_its_bytes() -> None:
    jpeg = b"\xff\xd8\xff\xe0jpegdata"
    out = await oa({"data": [{"b64_json": base64.b64encode(jpeg).decode()}]}).run_kind(
        KindRequest("image", {}, text="a cat")
    )
    assert out.media == [(jpeg, "image/jpeg")]
